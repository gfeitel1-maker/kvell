// The shared Setup selector sends a quarter-hour index, not a time slot.
export function breakPolicy(index:number,open:string,close:string){
    const minutes=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3));
    if(!Number.isInteger(index)||index<0||index>4||index*15>=minutes(close)-minutes(open))return undefined;
    return index ? index*15+'-minute break · time not assigned' : 'No breaks';
}

type Day = {
    center:string; date:string; hours:string; breakLabel:string; minimum:number; rooms:string;
    groups:{name:string; people:string[]; count:number}[];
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
    const short=day.groups.filter(g=>g.count<day.minimum).map(g=>
        g.name+' · '+(day.minimum-g.count)+' short of '+day.minimum+' · '+day.hours);
    return {
        all:['Assignments · '+day.date,title,...assignments].join('\n'),
        summary:['Day summary · '+day.date,title,'Absent: '+(day.absent.join(', ')||'None'),
            ...short.length?short:['All '+day.rooms+' meet the minimum of '+day.minimum+'.'],
            ...day.unassigned.length?['Unassigned: '+day.unassigned.join(', ')]:[],
            ...assignments].join('\n'),
    };
}
