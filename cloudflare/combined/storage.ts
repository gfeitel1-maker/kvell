// Installation-only port. The host authenticates the caller and selects a store
// scoped to that installation. No provider tokens or tenant selectors in the UI.
import { publicSchedule, type ScheduleGrant } from './scheduleView.ts';
import { applySchoolCover, assignmentFor, matchesDepartment, placePost, type ActionGrant } from './action-grants.ts';
export type { GroupGrant, PostGrant, SchoolGrant } from './action-grants.ts';
import { campPlacement } from './department.ts';
import { seasonFrom } from './calendar.ts';
import { clockSpan } from './staffPlan.ts';
import { readState, restoreThreads, trackEngine } from './staffingState.ts';
import { installedSelection } from './editions.ts';

declare global { interface ImportMeta { readonly kvellInstalled: boolean } }

type Document = { revision: number; value: unknown };
export type DepartmentStore = {
    kind?:never;
    actor?:never;
    department?:never;
    location?:never;
    allows?:never;
    seed?:never;
    transact?:never;
    commitIfAvailable?:never;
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

async function placeAssignment(id:string,grant:ActionGrant,body:unknown) {
    if (!body || typeof body!=='object' || !('assignment' in body)) return response(403);
    if (!('revision' in body) || Object.keys(body).length!==2) return response(400);
    const {revision,assignment}=body;
    if (typeof revision!=='number' || !Number.isSafeInteger(revision) || revision<2 || revision>=Number.MAX_SAFE_INTEGER) return response(400);
    if (grant.kind==='assign-school-cover') {
        const status=await applySchoolCover(grant,assignment,revision-1);
        return response(status,status===200 ? {revision} : null);
    }
    const request=assignmentFor(grant,assignment);
    if (!request) return response(400);
    const {person,target,date}=request.action;
    if (await request.allows()!==true) return response(403);
    const current=await grant.load();
    if (!current || current.revision!==revision-1) return response(409);
    if (!valid(current)) return response(500);
    // Replay in isolation. Even a failed commit must leave a live store untouched.
    const state=readState(structuredClone(current.value),id);
    const slot=seasonFrom(Date.parse(state.first),state.weeks).findIndex(day=>day.toISOString().slice(0,10)===date);
    if (slot<0 || !state.staff[person] || !state.groups[target-1]) return response(400);
    const staff=state.staff[person];
    if ((id==='camp' && !campPlacement(staff.role).relief) || staff.activity || staff.headOf!==undefined) return response(403);
    const engine=trackEngine(grant.seed(),state.commands);
    const previous=engine.camp_read(9,person,slot)>>>0;
    if (request.kind==='assign-post') {
        const refusal=placePost(engine,state,slot,request.action);
        if (refusal) return response(refusal);
    } else if (previous===target || engine.change(3,person,target,slot)!==0) return response(409);
    if (!state.conversations.some(t=>t.i===person && t.d===slot)) {
        const before={place:state.groups[previous-1]?.name ?? 'Unassigned',
            hours:clockSpan(state.start,state.end)};
        state.conversations.push({i:person,d:slot,baseline:before,last:before});
    }
    const at=Date.now();
    state.log.unshift({id:'event-'+state.log.length,area:'Schedules',by:grant.actor,at,
        day:new Date(at).toISOString().slice(0,10),
        label:'Changed assignment, '+state.staff[person].name+' · '+date+' · '+state.groups[target-1].name+
            (request.kind==='assign-post'?' · '+clockSpan(request.action.start,request.action.end):'')});
    if (!compatible(id,state)) return response(500);
    if (bytes(JSON.stringify({revision,value:state}))>limit) return response(413);
    if (await request.commit(revision-1,state)!==true) return response(409);
    return response(200,{revision});
}

export async function departmentRequest(request:Request,
    authorize:(id:string, write:boolean)=>Promise<DepartmentStore | ActionGrant | ScheduleGrant | null>) {
    const url = new URL(request.url);
    const id = url.pathname.slice(root.length);
    if (!url.pathname.startsWith(root) || url.search) return response(404);
    try { installedSelection([id]); } catch { return response(404); }
    const write = request.method === 'PUT';
    const probe=request.method==='HEAD';
    if (!write && !probe && request.method !== 'GET') return response(405);
    if ((write || request.headers.has('Origin')) && request.headers.get('Origin') !== url.origin) return response(403);
    try {
        const store = await authorize(id, write);
        if (!store) return response(403);
        const access=(mode:'editor'|'schedule')=>new Response(null,{headers:{'Cache-Control':'no-store','X-Kvell-Access':mode}});
        const view=request.headers.get('X-Kvell-View');
        if(store.kind==='view-schedule'){
            if(write || store.department!==id || typeof store.schedule!=='function' ||
                ['commit','load','allows','transact','seed','commitIfAvailable'].some(key=>key in store)) return response(403);
            if(probe)return access('schedule');
            if(view!=='schedule')return response(403);
            const schedule=publicSchedule(await store.schedule());
            return bytes(JSON.stringify(schedule))>limit ? response(413) : response(200,schedule);
        }
        if(view!==null || 'schedule' in store)return response(403);
        if (store.kind===undefined && ('kind' in store || 'allows' in store || 'transact' in store ||
            'seed' in store || 'actor' in store || 'location' in store || 'department' in store ||
            'commitIfAvailable' in store || typeof store.commit!=='function')) return response(403);
        if (store.kind!==undefined) {
            if (!write || !matchesDepartment(store,id)) return response(403);
        } else if (!write) {
            if(typeof store.load!=='function')return response(403);
            if(probe)return access('editor');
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
        if (store.kind!==undefined) return await placeAssignment(id,store,doc);
        if (!doc || typeof doc!=='object' || !('revision' in doc) || typeof doc.revision!=='number' ||
            !('value' in doc) || !valid({revision:doc.revision,value:doc.value}) || !compatible(id,doc.value)) return response(400);
        if(id!=='eclc' && doc.revision>1){
            const previous=await store.load();
            if(!previous || previous.revision!==doc.revision-1)return response(409);
            const prior=readState(previous.value,id);
            const next=readState(doc.value,id);
            if(prior.version!==next.version || prior.first!==next.first || prior.weeks!==next.weeks)return response(409);
        }
        if (!await store.commit(doc.revision - 1, doc.value)) return response(409);
        return response(200, {revision:doc.revision});
    } catch { return response(503); }
}

// A concrete reference adapter for synchronous SQLite connections. Supply a
// private database per installation, outside the web root.
export type Database = {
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
