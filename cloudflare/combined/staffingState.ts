// Durable records for the independent assignment host only. Replay accepted
// operations on a fresh engine so transient memory and access never become data.
import type { Absence, LeaveRequest, Message } from 'kvell/types';
import type { Assignment } from './assignmentMessages.ts';
import { validateFitness, type Fitness } from './fitness.ts';
import { seasonFrom, validClock } from './calendar.ts';
import { breakPolicy, clockSpan } from './staffPlan.ts';

export type Staff = { name:string; role:string; activity?:string; rotation?:number; headOf?:number };
export type Entry = {day:string;id:string;area:string;label:string;at:number;by:string};
type Thread = {i:number;d:number;last:Assignment;baseline:Assignment;notice?:string};
export type Conversation = Omit<Thread,'notice'> & {notice?:Message};
const arity = {change:4,desk_hours:2,desk_need:4,desk_leg:8,desk_shift:7,desk_split:7};
type Operation = keyof typeof arity;
export type Command = [Operation,...number[]];
export type StaffingState = {
    fitness?: Fitness;
    version:1|2; weeks?:number; department:string; first:string; commands:Command[];
    camp:string; start:string; end:string; breaks:number;
    units:string[]; groups:{name:string;unit:number}[]; staff:Staff[]; log:Entry[];
    requests:LeaveRequest[]; messages:Message[]; conversations:Thread[];
    dutyLog:[string,{holder:number;sub:number;d:number;label:string}][];
    absenceDetails:[string,Pick<Absence,'id'|'reason'|'requestId'>][];
    approvals:[string,[string,string][]][];
};

function check(ok:unknown):asserts ok {
    if (!ok) throw new Error('The saved staffing records could not be verified. Restore a compatible backup.');
}
const text = (s:unknown) => typeof s==='string' && Boolean(s.trim());
const index = (n:number, length:number) => Number.isInteger(n) && n>=0 && n<length;
const date = (s:string) => text(s) && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s+'T00:00Z').toISOString().slice(0,10)===s;
function rows(items:{id:string}[]) {
    check(Array.isArray(items) && items.every(item=>text(item?.id)) && new Set(items.map(item=>item.id)).size===items.length);
}
function pairs(items:[string,unknown][]) {
    check(Array.isArray(items) && items.every(row=>Array.isArray(row) && row.length===2 && text(row[0])) && new Map(items).size===items.length);
}

export function readState(value:unknown, department:string):StaffingState {
    const s=value as StaffingState;
    check((s?.version===1 || s?.version===2) && s.department===department && date(s.first) && Array.isArray(s.commands));
    const clean=s.version===2;
    if(clean)check(typeof s.weeks==='number' && index(s.weeks-1,8));
    else check(s.weeks===undefined && new Date(s.first).getUTCDay()===(department==='front-desk'?2:1));
    check(new Date(s.first).getUTCFullYear()>=100);
    seasonFrom(Date.parse(s.first),s.weeks);
    check(text(s.camp) && validClock(s.start) && text(s.end) && /^[0-4]\d:[0-5]\d$/.test(s.end) &&
        breakPolicy(s.breaks,s.start,s.end));
    check(Array.isArray(s.units) && (clean || s.units.length) && s.units.every(text));
    const unit=(n:number)=>index(n,s.units.length);
    check(Array.isArray(s.groups) && (clean || s.groups.length) && s.groups.every(g=>text(g.name)&&unit(g.unit)));
    check(Array.isArray(s.staff) && (clean || s.staff.length) && s.staff.every(p=>text(p.name)&&text(p.role)&&
        (p.activity===undefined||text(p.activity)) && (p.headOf===undefined||unit(p.headOf))));
    if (s.fitness !== undefined) {
        check(department==='fitness');
        s.fitness=validateFitness(s.fitness, s.start, s.end, s.staff);
        if(clean && s.fitness.sessions.length)check(s.fitness.assignment && s.fitness.assignment.post<=s.groups.length);
        if(!clean)check(!s.fitness.assignment);
    }
    rows(s.log);
    check(s.log.every(e=>date(e.day)&&[e.area,e.label,e.by].every(text)&&Number.isSafeInteger(e.at)));
    rows(s.requests);
    rows(s.messages);
    for(const row of [...s.requests,...s.messages]){
        check(!row.teacherId || index(Number(row.teacherId)-1,s.staff.length));
        check(Object.values(row).every(v=>v==null||typeof v==='string'||typeof v==='boolean'));
    }
    pairs(s.approvals);
    for(const [id,days] of s.approvals){
        pairs(days);
        check(s.requests.some(r=>r.id===id) && days.every(([day,key])=>date(day)&&text(key)));
    }
    const slots=(s.weeks ?? 8)*5;
    pairs(s.absenceDetails);
    for(const [key,a] of s.absenceDetails){
        const [i,d]=key.split('-').map(Number);
        check(key===i+'-'+d && index(i,s.staff.length) && index(d,slots) && text(a.id) && (a.reason==null||typeof a.reason==='string'));
    }
    pairs(s.dutyLog);
    for(const [key,m] of s.dutyLog)check(key===m.holder+':'+m.d && index(m.holder,s.staff.length) &&
        index(m.sub,s.staff.length) && index(m.d,slots) && text(m.label));
    s.commands.forEach(validateCommand);
    if(clean){
        let jobs=0, groups=0;
        for(const [key,op,i] of s.commands){
            if(key!=='change')continue;
            if(op===1)groups++;
            if(op===2 || ((op===21 || op===22) && i===jobs))jobs++;
        }
        check(groups===s.groups.length && jobs===s.staff.length);
    }
    check(Array.isArray(s.conversations));
    return s;
}

function restoreAssignment(a:Assignment){
    if(a.hours || a.away || !a.place.includes(' · '))return a;
    const place=a.place.replace(/( · |(?: · |, )[A-Za-z]+ )(\d\d:\d\d)–(\d\d:\d\d)(?=(?: next day)?(?:$|, | · ))/g,
        (span,prefix,start,end)=>validClock(start)&&validClock(end)?prefix+clockSpan(start,end):span);
    return {...a,place};
}

export function restoreThreads(s:StaffingState) {
    const messages=new Map(s.messages.map(m=>[m.id,m]));
    const threads=new Map<string,Conversation>();
    for (const t of s.conversations) {
        const key=t.i+':'+t.d;
        check(!threads.has(key) && index(t.i,s.staff.length) && index(t.d,40));
        for(const a of [t.last,t.baseline])check(typeof a.hours==='string' && typeof a.place==='string');
        const notice=t.notice===undefined ? undefined : messages.get(t.notice);
        check(t.notice===undefined || notice?.teacherId===String(t.i+1));
        threads.set(key,{...t,last:restoreAssignment(t.last),baseline:restoreAssignment(t.baseline),notice});
    }
    return threads;
}

function validateCommand(command:Command) {
    check(Array.isArray(command));
    const [key,...args]=command;
    check(typeof key==='string' && Object.hasOwn(arity,key) && args.length===arity[key] &&
        args.every(n=>index(n,2**32)));
    // Seed-only setup and simulated cross-department links never belong to independent edits.
    if(key==='change')check([1,2,3,7,8,9,10,11,12,13,14,15,16,18,19,21,22,23,24,25,26,29].includes(args[0]));
}

type Mutators = Record<Operation,(...args:number[])=>number>;
export function trackEngine<T extends Mutators>(raw:T, commands:Command[]):T {
    for(const command of commands){
        validateCommand(command);
        const [key,...args]=command;
        check(raw[key](...args)===0);
    }
    if(commands.length)check(raw.change(13,0,0,0)===0);
    const engine={...raw};
    const writes:Mutators=engine;
    // Avoid writing a revision for a role switch or an unfinished review.
    // Include their prerequisites only when an owner operation actually succeeds.
    let access:Command|undefined, review:Command|undefined;
    for(const key of Object.keys(arity) as Operation[]){
        writes[key]=(...args)=>{
            const result=raw[key](...args);
            if(result)return result;
            const command:Command=[key,...args];
            if(key==='change' && args[0]===13){
                access=command;
                review=undefined;
            }else if(key==='change' && args[0]===10)review=command;
            else {
                if(access)commands.push(access);
                if(review && key==='change' && args[0]===11){
                    commands.push(review);
                    review=undefined;
                }
                access=undefined;
                commands.push(command);
            }
            return result;
        };
    }
    return engine;
}
