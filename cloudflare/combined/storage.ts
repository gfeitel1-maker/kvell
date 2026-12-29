// Installation-only port. The host authenticates the caller and selects a store
// scoped to that installation. No provider tokens or tenant selectors in the UI.
import { seasonFrom } from './calendar.ts';
import { clock } from '../../core/screens/lwc/kvellDateTime/kvellDateTime.ts';
import { wallTime } from './staffPlan.ts';
import { readState, restoreThreads, trackEngine, type StaffingState } from './staffingState.ts';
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

type GroupPlacement = Readonly<{person:number; target:number; date:string}>;
// Opt in only from an authenticated host. Never return a full DepartmentStore
// for a delegate. This grant cannot read through HTTP or replace a document.
export type GroupGrant = {
    kind:'assign-group';
    actor:string;
    allows(action:GroupPlacement):Promise<boolean>;
    load:DepartmentStore['load'];
    // Fresh Rust instance seeded exactly as this installation, before replay.
    seed():Parameters<typeof trackEngine>[0] & {camp_read(key:number,i:number,d:number):number};
    // Recheck authorization and cross-department availability in the same
    // transaction as the revision comparison. Refuse stale or unavailable data.
    commitIfAvailable(action:GroupPlacement,expected:number,value:StaffingState):Promise<boolean>;
};

async function placeGroup(grant:GroupGrant, body:unknown) {
    if (!body || typeof body!=='object' || !('assignment' in body)) return response(403);
    if (!('revision' in body) || Object.keys(body).length!==2) return response(400);
    const {revision,assignment}=body;
    if (typeof revision!=='number' || !Number.isSafeInteger(revision) || revision<2 || revision>=Number.MAX_SAFE_INTEGER ||
        !assignment || typeof assignment!=='object' || Object.keys(assignment).length!==3 ||
        !('person' in assignment) || !('target' in assignment) || !('date' in assignment)) return response(400);
    const {person,target,date}=assignment;
    if (typeof person!=='number' || !Number.isSafeInteger(person) || person<0 ||
        typeof target!=='number' || !Number.isSafeInteger(target) || target<1 ||
        typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return response(400);
    const action=Object.freeze({person,target,date});
    if (!grant.actor.trim() || await grant.allows(action)!==true) return response(403);
    const current=await grant.load();
    if (!current || current.revision!==revision-1) return response(409);
    if (!valid(current)) return response(500);
    // Replay in isolation. Even a failed commit must leave a live store untouched.
    const state=readState(structuredClone(current.value),'camp');
    const slot=seasonFrom(Date.parse(state.first)).findIndex(day=>day.toISOString().slice(0,10)===date);
    if (slot<0 || !state.staff[person] || !state.groups[target-1]) return response(400);
    const staff=state.staff[person];
    if (staff.role!=='Counselor' || staff.activity || staff.headOf!==undefined) return response(403);
    const engine=trackEngine(grant.seed(),state.commands);
    const previous=engine.camp_read(9,person,slot)>>>0;
    if (previous===target || engine.change(3,person,target,slot)!==0) return response(409);
    if (!state.conversations.some(t=>t.i===person && t.d===slot)) {
        const before={place:state.groups[previous-1]?.name ?? 'Unassigned',
            hours:clock(state.start)+'–'+clock(wallTime(state.end))+(state.end>='24:00'?' next day':'')};
        state.conversations.push({i:person,d:slot,baseline:before,last:before});
    }
    const at=Date.now();
    state.log.unshift({id:'event-'+state.log.length,area:'Schedules',by:grant.actor,at,
        day:new Date(at).toISOString().slice(0,10),
        label:'Changed assignment, '+state.staff[person].name+' · '+date+' · '+state.groups[target-1].name});
    if (!compatible('camp',state)) return response(500);
    if (bytes(JSON.stringify({revision,value:state}))>limit) return response(413);
    if (await grant.commitIfAvailable(action,revision-1,state)!==true) return response(409);
    return response(200,{revision});
}

export async function departmentRequest(request:Request,
    authorize:(id:string, write:boolean)=>Promise<DepartmentStore | GroupGrant | null>) {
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
        if ('kind' in store) {
            if (store.kind!=='assign-group' || id!=='camp' || !write) return response(403);
        } else if (!write) {
            const doc = await store.load();
            if (doc === null) return response(200, {revision:0, value:null});
            if (!valid(doc) || !compatible(id,doc.value) || bytes(JSON.stringify(doc)) > limit) return response(500);
            return response(200, doc);
        }
        if (request.headers.get('Content-Type') !== 'application/json') return response(415);
        if (Number(request.headers.get('Content-Length')) > limit) return response(413);
        const raw = await request.text();
        if (bytes(raw) > limit) return response(413);
        let doc:unknown;
        try { doc = JSON.parse(raw); } catch { return response(400); }
        if ('kind' in store) return await placeGroup(store,doc);
        if (!doc || typeof doc!=='object' || !('revision' in doc) || typeof doc.revision!=='number' ||
            !('value' in doc) || !valid({revision:doc.revision,value:doc.value}) || !compatible(id,doc.value)) return response(400);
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
