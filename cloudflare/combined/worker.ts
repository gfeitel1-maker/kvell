import type {Access} from './organization.ts';
import {canReadSchedule,canAssign} from './supervision.ts';
import { departments, reserve } from './room.ts';
import type { Command, Schedule } from './room.ts';

type Stored=Schedule & {keys:string[];delegate?:{key:string;scope:Access[]}};
type Store = {
    get<T>(key:string):Promise<T|undefined>;
    put(key:string,value:Stored):Promise<void>;
    setAlarm(time:number):Promise<void>;
    deleteAll():Promise<void>;
};
type Context = { storage:Store; blockConcurrencyWhile<T>(run:()=>Promise<T>):Promise<T> };
type Env = { ROOMS:{idFromName(key:string):unknown;get(id:unknown):{fetch(r:Request):Promise<Response>}} };
const reply=(status:number,data:unknown=null)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function present(state:Stored,role:number,room:string,status=200){
    const {keys,rows,revision,expires,monday}=state;
    const base={revision,expires,monday};
    if(role<0){
        const scope=state.delegate!.scope;
        return reply(status,{...base,scope,department:-2,rows:rows.filter(r=>canReadSchedule(scope[r.department]))});
    }
    const visible=rows.map(row=>{
        if(!role||row.department===role-1)return row;
        const {person,day,start,end}=row;
        return {person,day,start,end};
    });
    return reply(status,{...base,rows:visible,department:role-1,
        ...(role===0?{codes:keys.map(key=>room+'.'+key)}:{})});
}
export class StaffingRoom {
    context:Context;
    constructor(context:Context){ this.context=context; }
    async alarm(){ await this.context.storage.deleteAll(); }
    async fetch(req:Request) {
        const input=await req.json() as {create?:string;command?:Command|{revision:number;scope:Access[]};access?:string;room:string};
        return this.context.blockConcurrencyWhile(async()=>{
            const db=this.context.storage;
            const current=await db.get<Stored>('schedule');
            const now=Date.now();
            if(input.create && !current){
                const state={keys:Array.from({length:departments.length+1},()=>crypto.randomUUID()),expires:now+30*60000,revision:0,rows:[],monday:input.create};
                await db.setAlarm(state.expires);
                await db.put('schedule',state);
                return present(state,0,input.room,201);
            }
            if(!current||current.expires<=now)return reply(410);
            const role=current.keys.indexOf(input.access??'');
            if(role<0 && (!current.delegate || current.delegate.key!==input.access))return reply(403);
            if(!input.command){
                // An owner refresh can extend an unexpired room without rotating
                // existing invitations, changing the schedule or extending its life.
                if(role===0 && current.keys.length<departments.length+1){
                    while(current.keys.length<departments.length+1)current.keys.push(crypto.randomUUID());
                    await db.put('schedule',current);
                }
                return present(current,role,input.room);
            }
            const command=input.command;
            const fields=Object.keys(command).sort().join();
            if('scope' in command){
                if(role!==0)return reply(403);
                const {scope,revision}=command;
                if(fields!=='revision,scope'||!Array.isArray(scope)||scope.length!==departments.length||
                    !scope.every(level=>['none','view','assign','edit'].includes(level)))return reply(400);
                if(revision!==current.revision)return reply(409);
                const key=crypto.randomUUID();
                await db.put('schedule',{...current,revision:revision+1,delegate:{key,scope}});
                return reply(200,{invite:input.room+'.'+key});
            }
            if(fields!=='book,revision' && fields!=='release,revision')return reply(400);
            if(role!==0){
                const destination='book' in command ? command.book?.department :
                    current.rows.find(row=>row.id===command.release)?.department;
                if(role>0 && destination!==role-1)return reply(403);
                if(role<0){
                    if(destination===undefined || !Number.isInteger(destination))return reply(403);
                    const level=current.delegate!.scope[destination];
                    if(!canAssign(level)||('release' in command && level!=='edit'))return reply(403);
                }
            }
            const next=reserve(current,command,now);
            if(typeof next==='number')return reply(next);
            const saved={...next,keys:current.keys};
            await db.put('schedule',saved);
            return present(saved,role,input.room);
        });
    }
}
export default {
    async fetch(req:Request,env:Env){
        const url=new URL(req.url);
        if(url.pathname!=='/api/staffing'||req.method!=='POST'||req.headers.get('Origin')!==url.origin ||
           req.headers.get('Content-Type')!=='application/json')return reply(403);
        if(Number(req.headers.get('Content-Length')??Infinity)>1024)return reply(413);
        const input=await req.json().catch(()=>null) as {room?:string;create?:string;command?:Command}|null;
        if(!input||typeof input!=='object')return reply(400);
        const create=input.create;
        if(create!==undefined){
            if(typeof create!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(create))return reply(400);
            const monday=new Date(create);
            if(monday.getUTCDay()!==1||Math.abs(+monday-Date.now())>8*86400000)return reply(400);
        }
        if(input.command && typeof input.command!=='object')return reply(400);
        const [key,access]=create?[crypto.randomUUID()]:typeof input.room==='string'?input.room.split('.'):[];
        if(!create && (!access||access.length!==36||input.room!==key+'.'+access))return reply(400);
        if(typeof key!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(key))return reply(400);
        const stub=env.ROOMS.get(env.ROOMS.idFromName(key));
        return stub.fetch(new Request(req.url,{method:'POST',body:JSON.stringify({room:key,access,create,command:input.command})}));

    }
};
