type Day = {
    center:string; date:string; hours:string; minimum:number; rooms:string;
    groups:{name:string; people:string[]; count:number}[];
    duties:{label:string; name:string}[];
    uncovered:string[]; absent:string[]; unassigned:string[];
};

// Only the day summary includes absence names. Neither format receives notes.
export function staffPlan(day:Day){
    const title=day.center+' · '+day.hours;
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
