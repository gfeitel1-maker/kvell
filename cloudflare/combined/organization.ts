import {installedSelection} from './editions.ts';
import type {Database} from './storage.ts';

export type Access = 'none'|'view'|'assign'|'edit';
export type Entry = {person:string;department:string;positions:string[];access:Access};
type Directory = {departments:string[];people:{id:string;name:string}[]};
type Snapshot = {revision:number;entries:Entry[]};
export type Organization = Snapshot & Directory;
type Store = {
    load():Promise<Snapshot>;
    commit(expected:number,entries:Entry[],actor:string):Promise<boolean>;
};
export type Administration = Directory & {actor:string;store:Store};

const text=(v:unknown):v is string=>typeof v==='string' && !!v.trim() && v.length<=160;
function validDirectory(directory:Directory){
    installedSelection(directory.departments);
    const ids=directory.people.map(p=>p.id);
    if(new Set(ids).size!==ids.length || directory.people.some(p=>!text(p.id)||!text(p.name)))throw new Error('Invalid directory');
}

export async function departmentAccess(directory:Directory,store:Store,person:string,id:string):Promise<Access>{
    validDirectory(directory);
    if(!directory.people.some(p=>p.id===person)||!directory.departments.includes(id))return 'none';
    const {entries}=await store.load();
    const matches=entries.filter(e=>e.person===person && e.department===id);
    return matches.length===1 && validEntry(matches[0]) ? matches[0].access : 'none';
}

function validEntry(e:Entry){
    return e && Object.keys(e).length===4 && text(e.person) && text(e.department) &&
        ['none','view','assign','edit'].includes(e.access) && Array.isArray(e.positions) &&
        e.positions.length<=20 && e.positions.every(p=>text(p)&&p===p.trim()&&!/[\r\n]/.test(p)) && new Set(e.positions).size===e.positions.length;
}
type Change=Snapshot & {person:string};
function validChange(change:Change,admin:Administration){
    return change && Object.keys(change).length===3 && Number.isSafeInteger(change.revision) && change.revision>=0 &&
        admin.people.some(p=>p.id===change.person) && Array.isArray(change.entries) &&
        change.entries.every(e=>validEntry(e) && e.person===change.person && admin.departments.includes(e.department)) &&
        new Set(change.entries.map(e=>e.department)).size===change.entries.length;
}

const reply=(status:number,value?:unknown)=>new Response(value===undefined?null:JSON.stringify(value),
        {status,headers:{'Cache-Control':'no-store','Content-Type':'application/json'}});

export async function savePositions(admin:Administration,{revision,entries}:Snapshot,body:string){
    const {store,departments}=admin;
    let change:Change;
    try{change=JSON.parse(body);}catch{return reply(400);}
    if(!validChange(change,admin))return reply(400);
    if(change.revision!==revision)return reply(409);
    const next=entries.filter(e=>e.person!==change.person || !departments.includes(e.department)).concat(change.entries);
    if(await store.commit(revision,next,admin.actor)!==true)return reply(409);
    return reply(200,{revision:revision+1});
}

export async function organizationRequest(request:Request,authorize:()=>Promise<Administration|null>){
    const url=new URL(request.url);
    if(url.pathname!=='/api/kvell/v1/organization'||url.search)return reply(404);
    if(!['GET','HEAD','PUT'].includes(request.method))return reply(405);
    const write=request.method==='PUT';
    if((write||request.headers.has('Origin'))&&request.headers.get('Origin')!==url.origin)return reply(403);
    try{
        const admin=await authorize();
        if(!admin || !text(admin.actor))return reply(403);
        if(request.method==='HEAD')return reply(204);
        validDirectory(admin);
        const {store,people,departments}=admin;
        const {revision,entries}=await store.load();
        if(!write)return reply(200,{revision,departments,people:people.map(({id,name})=>({id,name})),
            entries:entries.filter(e=>departments.includes(e.department)&&people.some(p=>p.id===e.person))});
        if(request.headers.get('Content-Type')!=='application/json')return reply(415);
        if(Number(request.headers.get('Content-Length'))>65536)return reply(413);
        const body=await request.text();
        if(new TextEncoder().encode(body).length>65536)return reply(413);
        return await savePositions(admin,{revision,entries},body);
    }catch{return reply(503);}
}

export function sqliteOrganization(db:Database){
    db.exec('CREATE TABLE IF NOT EXISTS kvell_access (revision INTEGER PRIMARY KEY, body TEXT NOT NULL, actor TEXT NOT NULL, changed TEXT DEFAULT CURRENT_TIMESTAMP)');
    return {
        async load(){
            const row=db.prepare('SELECT * FROM kvell_access ORDER BY revision DESC LIMIT 1').get() as
                {revision:number;body:string;actor:string}|undefined;
            return row ? {revision:row.revision,entries:JSON.parse(row.body) as Entry[],actor:row.actor} : {revision:0,entries:[]};
        },
        async commit(expected:number,entries:Entry[],actor:string){
            return Number(db.prepare('INSERT INTO kvell_access(revision,body,actor) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(revision),0) FROM kvell_access)=?')
                .run(expected+1,JSON.stringify(entries),actor,expected).changes)===1;
        }
    };
}

type Authorization=Parameters<typeof import('./storage.ts').departmentRequest>[1];
type Grant=NonNullable<Awaited<ReturnType<Authorization>>>;
export function organizationAuthorization(directory:Directory,store:Store,person:string,
    grant:(department:string,level:Exclude<Access,'none'>)=>Promise<Grant|null>):Authorization {
    return async(id,write)=>{
        const level=await departmentAccess(directory,store,person,id);
        if(level==='none'||(level==='assign'&&!write)||(level==='view'&&write))return null;
        const result=await grant(id,level);
        if(!result)return null;
        if(level==='edit')return result.kind===undefined?result:null;
        if(level==='view')return result.kind==='view-schedule'?result:null;
        return result.kind==='assign-group'||result.kind==='assign-post'||result.kind==='assign-school-cover'?result:null;
    };
}
