// Installation-only port. The host authenticates the caller and selects a store
// scoped to that installation. No provider tokens or tenant selectors in the UI.
import { readState, restoreThreads } from './staffingState.ts';
import { installedSelection } from './editions.ts';

declare global { interface ImportMeta { readonly kvellInstalled: boolean } }

type Document = { revision: number; value: unknown };
export type DepartmentStore = {
    load(): Promise<Document | null>;
    // Compare and increment in ONE durable transaction. False means stale.
    commit(expected: number, value: unknown): Promise<boolean>;
};
const root = '/api/kvell/v1/departments/';
const limit = 2 * 1024 * 1024;
const bytes = (text:string) => new TextEncoder().encode(text).length;
function valid(doc: Document) {
    return doc && Number.isSafeInteger(doc.revision) && doc.revision > 0 &&
        doc.revision < Number.MAX_SAFE_INTEGER && doc.value !== null &&
        typeof doc.value === 'object' && !Array.isArray(doc.value);
}
function compatible(id:string, value:unknown) {
    try {
        if (id !== 'eclc') {
            restoreThreads(readState(value,id));
            return true;
        }
        const school = value as {version:number;state:Record<string,unknown>;records:Record<string,unknown>;history:unknown[]};
        const {state,records} = school;
        return school.version === 1 && Array.isArray(school.history) && !('access' in state || 'joined' in state) &&
            [state['time'],state['n'],state['idLast']].every(Number.isSafeInteger) &&
            [state['touched'],state['chosen'],state['removed']].every(Array.isArray) &&
            school.history.every(h => {
                const entry = h as {id:string;at:string;records:unknown[]};
                return typeof entry?.id === 'string' && Number.isFinite(Date.parse(entry.at)) && Array.isArray(entry.records);
            }) &&
            ['centers','rooms','teachers','covers','absences','messages'].every(key => Array.isArray(records[key])) &&
            Object.values(records).every(rows => Array.isArray(rows) && rows.every(row => typeof row?.Id === 'string'));
    } catch { return false; }
}

const response = (status:number, data:unknown = null) =>
    Response.json(data, {status, headers:{'Cache-Control':'no-store'}});

export async function departmentRequest(request:Request,
    authorize:(id:string, write:boolean)=>Promise<DepartmentStore | null>) {
    const url = new URL(request.url);
    const id = url.pathname.slice(root.length);
    if (!url.pathname.startsWith(root) || url.search) return response(404);
    try { installedSelection([id]); } catch { return response(404); }
    const write = request.method === 'PUT';
    if (!write && request.method !== 'GET') return response(405);
    if ((write || request.headers.has('Origin')) && request.headers.get('Origin') !== url.origin) return response(403);
    try {
        const store = await authorize(id, write);
        if (!store) return response(403);
        if (!write) {
            const doc = await store.load();
            if (doc === null) return response(200, {revision:0, value:null});
            if (!valid(doc) || !compatible(id,doc.value) || bytes(JSON.stringify(doc)) > limit) return response(500);
            return response(200, doc);
        }
        if (request.headers.get('Content-Type') !== 'application/json') return response(415);
        if (Number(request.headers.get('Content-Length')) > limit) return response(413);
        const raw = await request.text();
        if (bytes(raw) > limit) return response(413);
        let doc:Document;
        try { doc = JSON.parse(raw); } catch { return response(400); }
        if (!valid(doc) || !compatible(id,doc.value)) return response(400);
        if (!await store.commit(doc.revision - 1, doc.value)) return response(409);
        return response(200, {revision:doc.revision});
    } catch { return response(503); }
}

// A concrete reference adapter for synchronous SQLite connections. Supply a
// private database per installation, outside the web root.
type Database = {
    exec(sql:string):unknown;
    prepare(sql:string):{
        get(...args:(string|number)[]):unknown;
        run(...args:(string|number)[]):{changes:number|bigint};
    };
};
export function sqliteDepartment(db:Database, id:string):DepartmentStore {
    installedSelection([id]);
    db.exec('CREATE TABLE IF NOT EXISTS kvell_departments (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, body TEXT NOT NULL)');
    return {
        async load() {
            const row = db.prepare('SELECT revision, body FROM kvell_departments WHERE id=?').get(id) as
                {revision:number;body:string}|undefined;
            return row ? {revision:row.revision,value:JSON.parse(row.body)} : null;
        },
        async commit(expected,value) {
            const body = JSON.stringify(value);
            const result = expected === 0 ?
                db.prepare('INSERT INTO kvell_departments VALUES (?,1,?) ON CONFLICT(id) DO NOTHING').run(id,body) :
                db.prepare('UPDATE kvell_departments SET revision=revision+1, body=? WHERE id=? AND revision=?').run(body,id,expected);
            return Number(result.changes) === 1;
        },
    };
}

export async function openStorage(id:string) {
    installedSelection([id]);
    const status = document.getElementById('installation-status')!;
    const notice = document.getElementById('notice');
    let failed = false;
    let busy = false;
    function stop(conflict = false) {
        if (failed) return;
        failed = true;
        busy = false;
        const warning = document.createElement('p');
        warning.className = 'page-note';
        warning.setAttribute('role','alert');
        warning.textContent = conflict ? 'Another session saved first. Your last changes were not saved. ' :
            'Storage could not be verified. Check your connection and confirm the last change. ';
        const reload = document.createElement('a');
        reload.href = '';
        reload.textContent = 'Reload saved data';
        warning.append(reload);
        document.body.replaceChildren(warning);
    }
    async function call(body?:string) {
        const result = await fetch(root + id, {
            credentials:'same-origin', cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000),
            ...(body ? {method:'PUT',headers:{'Content-Type':'application/json'},body} : {}),
        });
        if (result.status === 409) stop(true);
        if (result.status !== 200) throw new Error('Storage unavailable');
        return result.json();
    }
    window.addEventListener('unhandledrejection', () => stop());
    window.addEventListener('error', () => stop());
    window.addEventListener('beforeunload', event => {
        if (busy) { event.preventDefault(); event.returnValue = true; }
    });
    try {
        const doc:Document = await call();
        if (!valid(doc) && !(doc?.revision === 0 && doc.value === null)) throw new Error('Invalid installation');
        let revision = doc.revision;
        let last = JSON.stringify(doc.value);
        let pending:Promise<void> = Promise.resolve();
        status.textContent = revision ? 'Saved' : 'Ready';
        return {
            value:doc.value,
            save(value: unknown) {
                if (failed) throw new Error('Reload required');
                try {
                    const next = JSON.stringify(value);
                    if (next === last) return;
                    const candidate = { revision: ++revision, value };
                    const body = JSON.stringify(candidate);
                    if (!valid(candidate) || bytes(body) > limit) throw new Error('Invalid document');
                    last = next;
                    busy = true;
                    status.textContent = 'Saving…';
                    if (notice) notice.hidden = true;
                    pending = pending.then(async () => {
                        const result = await call(body);
                        if (result?.revision !== candidate.revision) throw new Error('Unverified save');
                        if (revision === candidate.revision) {
                            busy = false;
                            status.textContent = 'Saved';
                            if (notice) notice.hidden = false;
                        }
                    });
                    void pending.catch(() => stop());
                } catch (error) { stop(); throw error; }
            },
            // DOM event listeners have no caller to handle a rejected save.
            // stop() owns recovery. Only a confirmed save can resume the editor.
            confirmed: () => pending.then(() => !failed, () => false),
            flush: () => pending,
        };
    } catch (error) { stop(); throw error; }
}
