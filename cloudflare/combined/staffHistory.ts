import type { LeaveRequest } from 'kvell/types';

// Replay only committed moves, including the initial roster. The same destination
// can mean a new assignment or a return from time off.
export function placementHistory(){
    const away=new Set<string>();
    return (person:number,day:number,name:string,date:string,destination:string|null)=>{
        const key=person+':'+day;
        const detail=name+' · '+date;
        if(destination===null){
            away.add(key);
            return {area:'Absences',label:'Added time off, '+detail};
        }
        const restored=away.delete(key);
        return {
            area:restored?'Absences':'Schedules',
            label:(restored?'Canceled time off':'Changed assignment')+', '+detail+' · '+destination,
        };
    };
}

// Only disclose the decision and roster details. Never include the original note.
export function requestHistory(before:LeaveRequest|undefined,after:LeaveRequest,name:string,date:(value:string)=>string){
    const action=!before?'Added request':before.status===after.status?'Edited request':
        after.status==='notApproved'?'Declined request':
        after.status==='accepted'?(after.startDate?'Accepted request':'Canceled earlier request'):
        after.status==='replaced'?'Replaced request':
        after.status==='setAside'?'Set aside request':'Reopened request';
    const first=after.startDate;
    const last=after.endDate;
    const period=first?date(first)+(last && last!==first?' – '+date(last):''):'';
    return action+', '+[name,period].filter(Boolean).join(' · ');
}
