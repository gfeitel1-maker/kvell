import type { Absence, LeaveRequest } from 'kvell/types';

export type LeaveEdit =
    | { type:'removeRecord'; kind:'absence'; id:string }
    | { type:'saveRecord'; kind:'request'; record:LeaveRequest }
    | { type:'saveRecord'; kind:'absence'; record:Omit<Absence,'id'> & {id?:string} };

type Season = {
    dates:readonly string[];
    requests:readonly LeaveRequest[];
    absences:readonly Absence[];
    available:(person:number,day:number)=>boolean;
};

const invalid=():never=>{throw new Error('The request has changed. Check the dates and try again.');};
const whole=(record:LeaveRequest | Partial<Absence>)=>{
    if(record.start || record.end)throw new Error('Choose a full day. Partial days are unavailable for seasonal assignments.');
};

export function absenceDetail(details:Map<string,Pick<Absence,'id'|'reason'|'requestId'>>,key:string){
    const current=details.get(key);
    if(current)return current;
    const created={id:'leave-'+crypto.randomUUID()};
    details.set(key,created);
    return created;
}

// The shared editor plans the request. Validate its complete result against
// the seasonal roster before the first change to the assignment engine.
export function planLeave(edits:LeaveEdit[],season:Season){
    const {dates,available}=season;
    const requests=season.requests.map(r=>({...r}));
    const absences=season.absences.map(a=>({...a}));
    const decisions=edits.flatMap(e=>e.kind==='request' && e.record.status==='accepted'?[e.record]:[]);
    if(new Set(absences.map(a=>a.id)).size!==absences.length)invalid();
    if(!edits.length || decisions.length>1)invalid();
    const decision=decisions[0];
    const original=requests.find(r=>r.id===decision?.id);
    const earlier=original?.replacesId;
    const days=new Set<string>();
    const check=(teacher:string,date:string)=>{
        const d=dates.indexOf(date);
        if(d<0)throw new Error('Choose an open day in the current season.');
        const person=Number(teacher)-1;
        if(String(person+1)!==teacher||!Number.isInteger(person)||person<0||!available(person,d))
            throw new Error(date+' is outside this person’s working weeks. Check Staff or change the dates.');
    };
    if(decision){
        whole(decision);
        const first=decision.startDate, last=decision.endDate||first;
        if(!original || !decision.teacherId)invalid();
        if(first && last){
            if(first<dates[0] || last>dates[dates.length-1] || last<first)
                throw new Error('Choose dates within this season.');
            for(const date of dates)if(date>=first && date<=last){
                check(decision.teacherId!,date);
                days.add(date);
            }
            if(!days.size)invalid();
        }else if(!earlier || last)invalid();
        if(earlier && !requests.some(r=>r.id===earlier && r.status==='accepted' && r.teacherId===decision.teacherId))invalid();
    }
    const touched=new Set<string>();
    for(const e of edits){
        if(e.kind==='request'){
            const r=e.record;
            if(!r.id && r.status==='new' && r.text?.trim()){
                if(edits.length!==1)invalid();
                const used=new Set(requests.flatMap(item=>[item.id,item.replacesId]));
                for(const absence of absences)used.add(absence.requestId);
                let next=requests.length+1;
                while(used.has('request'+next))next++;
                requests.push({...r,id:'request'+next});
                continue;
            }
            const old=requests.find(item=>item.id===r.id)??invalid();
            if(touched.has(old.id))invalid();
            touched.add(old.id);
            if(r.status==='replaced'){
                if(!earlier||old.id!==earlier)invalid();
            }else{
                if(!['new','setAside'].includes(old.status??''))invalid();
                if(r.status && !['new','setAside','accepted','notApproved'].includes(r.status))invalid();
                if(edits.length>1 && r!==decision)invalid();
            }
            Object.assign(old,r);
            continue;
        }
        if(e.type==='removeRecord'){
            const n=absences.findIndex(a=>a.id===e.id);
            if(n<0 || (edits.length>1 && (!earlier || absences[n].teacherId!==decision?.teacherId || absences[n].requestId!==earlier || days.has(absences[n].date))))invalid();
            absences.splice(n,1);
            continue;
        }
        const a=e.record;
        whole(a);
        check(a.teacherId,a.date);
        if(decision){
            if(a.id || a.teacherId!==decision.teacherId || !days.has(a.date) || a.requestId!==decision.id)invalid();
        }else if(a.requestId || edits.length!==1)invalid();
        const n=a.id?absences.findIndex(old=>old.id===a.id):-1;
        if(a.id && n<0)invalid();
        if(n>=0 && absences[n].requestId && absences[n].teacherId!==a.teacherId)invalid();
        if(absences.some((old,k)=>n!==k && old.teacherId===a.teacherId && old.date===a.date))
            throw new Error('Time off is already recorded for '+a.date+'.');
        if(n>=0)Object.assign(absences[n],a);
        else absences.push({...a,id:'leave-'+crypto.randomUUID()});
    }
    if(decision){
        if(earlier){
            if(!touched.has(earlier))invalid();
            for(const a of absences)if(a.requestId===earlier){
                if(a.teacherId!==decision.teacherId || !days.has(a.date))invalid();
                a.requestId=decision.id;
            }
        }
        for(const date of days)if(!absences.some(a=>a.teacherId===decision.teacherId && a.date===date))invalid();
    }
    return {requests,absences};
}

export type StaffRequest={email:string;kind:string;firstDay:string;lastDay:string;wholeDay:boolean;note:string;extra:string};
export function staffRequest(r:StaffRequest,person:number,email:string,today:string,season:Season):LeaveRequest{
    if(r.extra || r.email.trim().toLowerCase()!==email)throw new Error('Use the example address shown for this person.');
    if(!r.wholeDay)throw new Error('Choose full days for seasonal assignments.');
    const first=r.firstDay,last=r.lastDay||first,teacherId=String(person+1);
    if(first<today || last<first || !season.dates.includes(first)||!season.dates.includes(last))
        throw new Error('Choose working days from today through the end of the season.');
    const days=season.dates.filter(d=>d>=first&&d<=last);
    if(days.some(d=>!season.available(person,season.dates.indexOf(d))))throw new Error('Choose dates in your working weeks.');
    if(season.absences.some(a=>a.teacherId===teacherId && days.includes(a.date)) ||
        season.requests.some(q=>q.teacherId===teacherId && ['new','setAside'].includes(q.status??'') &&
        q.startDate && q.startDate<=last && (q.endDate||q.startDate)>=first))
        throw new Error('These dates overlap existing time off or a pending request.');
    return {id:'',teacherId,source:'form',from:email,status:'new',kind:r.kind,startDate:first,endDate:last,
        text:r.note.trim()||'Full-day time off',checked:true};
}

// Capture what satisfied the decision without transferring cancellation rights.
export function approvedDays(q:LeaveRequest,absences:readonly Absence[]){
    const first=q.startDate,last=q.endDate||first;
    return new Map(absences.filter(a=>a.teacherId===q.teacherId && first && last && a.date>=first && a.date<=last)
        .map(a=>[a.date,a.id]));
}

// Consecutive working dates share one line, even across a weekend.
export function decisionRanges(dates:readonly string[],approved:ReadonlyMap<string,string>,current:(date:string)=>string|undefined){
    const ranges:{first:string;last:string;active:boolean}[]=[];
    for(const date of dates){
        const active=approved.has(date)&&current(date)===approved.get(date);
        const prior=ranges.at(-1);
        if(prior?.active===active)prior.last=date;
        else ranges.push({first:date,last:date,active});
    }
    return ranges;
}
