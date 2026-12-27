import { reserve } from './room.ts';
import type { Command, Schedule } from './room.ts';

type Store = {
    get<T>(key:string):Promise<T|undefined>;
    put(key:string,value:Schedule):Promise<void>;
    setAlarm(time:number):Promise<void>;
    deleteAll():Promise<void>;
};
type Context = { storage:Store; blockConcurrencyWhile<T>(run:()=>Promise<T>):Promise<T> };
type Env = { ROOMS:{idFromName(key:string):unknown;get(id:unknown):{fetch(r:Request):Promise<Response>}} };
const reply=(status:number,data:unknown=null)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export class StaffingRoom {
    context:Context;
    constructor(context:Context){ this.context=context; }
    async alarm(){ await this.context.storage.deleteAll(); }
    async fetch(req:Request) {
        const input=await req.json() as {create?:string;command?:Command};
        return this.context.blockConcurrencyWhile(async()=>{
            const db=this.context.storage;
            const current=await db.get<Schedule>('schedule');
            const now=Date.now();
            if(input.create && !current){
                const state={expires:now+30*60000,revision:0,rows:[],monday:input.create};
                await db.setAlarm(state.expires);
                await db.put('schedule',state);
                return reply(201,state);
            }
            if(!current||current.expires<=now)return reply(410);
            if(!input.command)return reply(200,current);
            const next=reserve(current,input.command,now);
            if(typeof next==='number')return reply(next);
            await db.put('schedule',next);
            return reply(200,next);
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
        const key=create?crypto.randomUUID():input.room;
        if(typeof key!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.test(key))return reply(400);
        const stub=env.ROOMS.get(env.ROOMS.idFromName(key));
        const result=await stub.fetch(new Request(req.url,{method:'POST',body:JSON.stringify(create?{create}:{command:input.command})}));
        return create && result.ok ? reply(201,{room:key,state:await result.json()}):result;
    }
};
