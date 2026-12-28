// The shared Setup selector sends a quarter-hour index, not a time slot.
export function breakPolicy(index:number,open:string,close:string){
    const minutes=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3));
    if(!Number.isInteger(index)||index<0||index>4||index*15>=minutes(close)-minutes(open))return undefined;
    return index ? index*15+'-minute break · time not assigned' : 'No breaks';
}

type Span={start:string;end:string};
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
        g.gaps.map(s=>g.name+' · '+s.short+' short of '+(s.need??day.minimum)+' · '+s.start+'–'+s.end):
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
    return coverageIntervals(start,end,0,1,bookings).under.map(s=>s.start+'–'+s.end);
}

// An assignment stays visible while a timed duty removes only its overlap from post coverage.
export function postPresence(person:number, shift:Span, away:Span & {person:number;label:string}) {
    const start=shift.start>away.start?shift.start:away.start;
    const end=shift.end<away.end?shift.end:away.end;
    if(person!==away.person || start>=end)return {spans:[{person,...shift}],note:''};
    const spans=[{person,start:shift.start,end:start},{person,start:end,end:shift.end}].filter(s=>s.start<s.end);
    return {spans,note:away.label+' '+start+'–'+end};
}
