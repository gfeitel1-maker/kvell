import { clock } from '../../core/screens/lwc/kvellDateTime/kvellDateTime.ts';

// The shared Setup selector sends a quarter-hour index, not a time slot.
export function breakPolicy(index:number,open:string,close:string){
    const minutes=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3));
    if(!Number.isInteger(index)||index<0||index>4||index*15>=minutes(close)-minutes(open))return undefined;
    return index ? index*15+'-minute break · time not assigned' : 'No breaks';
}

type Span={start:string;end:string};
// The scheduling engine anchors times to opening day. Keep 24:00 as a grid closing boundary.
export function wallTime(time:string){
    return time<'24:00' ? time : String(Number(time.slice(0,2))-24).padStart(2,'0')+time.slice(2);
}
export function shiftClock(time:string){
    return clock(wallTime(time))+(time>='24:00'?' next day':'');
}
export function clockSpan(start:string,end:string){
    return clock(wallTime(start))+'–'+shiftClock(end);
}
export function gridWindows(start:string,end:string){
    return end>'24:00' ? [{start,end:'24:00'},{start:'24:00',end}] : [{start,end}];
}
function overlaps(s:Span,window:Span) { return s.start<window.end && window.start<s.end; }

export function gridPeople(window:Span, local:readonly (Span & {id:number;name:string})[],
    full:readonly {personName:string}[], partial:readonly (Span & {person:number;name:string})[]) {
    const people = new Map<number,string>();
    for (const s of local) if (overlaps(s,window)) people.set(s.id,s.name);
    const shared = new Map<number,string>();
    for (const s of partial) if (overlaps(s,window)) shared.set(s.person,s.name);
    return [
        ...Array.from(people,([id,name])=>({id:String(id+1),name})),
        ...full.map(({personName:name})=>({name})),
        ...Array.from(shared.values(),name=>({name})),
    ];
}

export function gridSpans<T extends Span>(spans:readonly T[],window:Span){
    const display=window.start==='24:00'?wallTime:(v:string)=>v;
    return spans.filter(s=>overlaps(s,window)).map(s=>({...s,
        start:display(s.start<window.start?window.start:s.start),
        end:display(s.end>window.end?window.end:s.end),
    }));
}
export function coverageIntervals(start:string,end:string,base:number,minimum:number,shifts:readonly (Span & {person?:number})[],peak?:{start:string;need:number}){
    const within=shifts.filter(s=>s.start<end && start<s.end && s.start<s.end);
    const edges=[...new Set([start,end,...(peak && start<peak.start && peak.start<end ? [peak.start]:[]),...within.flatMap(s=>[s.start,s.end]).filter(t=>start<t&&t<end)])].sort();
    const staffing:(Span & {need:number;have:number})[]=[];
    for(const [i,from] of edges.slice(0,-1).entries()){
        const need=peak && from>=peak.start ? peak.need : minimum;
        const active=within.filter(s=>s.start<=from&&from<s.end);
        const have=base+new Set(active.map(s=>s.person??s)).size;
        const prior=staffing.at(-1);
        if(prior?.have===have && prior.need===need)prior.end=edges[i+1];
        else staffing.push({start:from,end:edges[i+1],need,have});
    }
    const under=staffing.flatMap(s=>s.have<s.need?[{start:s.start,end:s.end,short:s.need-s.have,...(peak?{need:s.need}:{})}]:[]);
    return {staffing,under,lowest:Math.min(...staffing.map(s=>s.have))};
}

type Day = {
    center:string; date:string; hours:string; breakLabel:string; minimum:number; rooms:string; variable?:boolean;
    groups:{name:string; people:string[]; count:number; gaps?:(Span & {short:number;need?:number})[]}[];
    duties:{label:string; name:string}[];
    uncovered:string[]; absent:string[]; unassigned:string[];
};

// Only the day summary includes absence names. Neither format receives notes.
export function staffPlan(day:Day){
    const title=day.center+' · '+day.hours+' · '+day.breakLabel;
    const assignments=[
        ...day.groups.map(g=>g.name+': '+(g.people.join(', ')||'No assignment')),
        ...day.duties.map(d=>d.label+': '+d.name),
        ...day.uncovered,
    ];
    const short=day.groups.flatMap(g=>g.gaps?
        g.gaps.map(s=>g.name+' · '+s.short+' short of '+(s.need??day.minimum)+' · '+clockSpan(s.start,s.end)):
        g.count<day.minimum?[g.name+' · '+(day.minimum-g.count)+' short of '+day.minimum+' · '+day.hours]:[]);
    return {
        all:['Assignments · '+day.date,title,...assignments].join('\n'),
        summary:['Day summary · '+day.date,title,'Absent: '+(day.absent.join(', ')||'None'),
            ...short.length?short:[day.variable?'All '+day.rooms+' meet coverage targets.':'All '+day.rooms+' meet the minimum of '+day.minimum+'.'],
            ...day.unassigned.length?['Unassigned: '+day.unassigned.join(', ')]:[],
            ...assignments].join('\n'),
    };
}

export function unbooked(start:string,end:string,bookings:readonly Span[]){
    return coverageIntervals(start,end,0,1,bookings).under.map(s=>clockSpan(s.start,s.end));
}

// An assignment stays visible while a timed duty removes only its overlap from post coverage.
export function postPresence(person:number, shift:Span, ...blocks:(Span & {person:number;label:string})[]) {
    let spans=[{person,...shift}];
    const notes:string[]=[];
    for(const away of blocks)if(person===away.person){
        const tomorrow=(time:string)=>String(Number(time.slice(0,2))+24)+time.slice(2);
        const windows=shift.end>'24:00'?[away,{start:tomorrow(away.start),end:tomorrow(away.end)}]:[away];
        for(const window of windows){
            const start=shift.start>window.start?shift.start:window.start;
            const end=shift.end<window.end?shift.end:window.end;
            if(start>=end)continue;
            notes.push(away.label+' '+clockSpan(start,end));
            spans=spans.flatMap(s=>s.start>=end||s.end<=start?[s]:[{...s,end:start},{...s,start:end}]).filter(s=>s.start<s.end);
        }
    }
    return {spans,note:notes.join(', ')};
}
