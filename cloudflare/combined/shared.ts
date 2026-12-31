import { seasonFrom } from './calendar.ts';
import { clockSpan, unbooked, wallTime } from './staffPlan.ts';
import { project, timeIndices, qualified, openDay, schoolRooms, departments, locations, people, times } from './room.ts';
import type { Command, VisibleSchedule } from './room.ts';

import type { Records } from 'kvell/types';
import type { Reservation, Shift } from './room.ts';

const floatIds=people.map((_,i)=>'shared-float-'+i);
export const floatIndex=(id:string)=>floatIds.indexOf(id);
let currentRoom:VisibleSchedule|undefined;
let calendar:string[]=[];
// Only an explicit output action checks the room. No refresh, form reset or
// writes while the director is editing. Local installations stay synchronous.
export let needsCampCheck:()=>boolean=()=>false;
export let checkCampPlan:()=>Promise<boolean>|undefined=()=>undefined;
let send:(command:Command)=>Promise<boolean>;
const ready=(room:VisibleSchedule|undefined):room is VisibleSchedule=>Boolean(room && room.expires>Date.now());
const allowed=(department:number)=>ready(currentRoom) &&
    (currentRoom.department<0||currentRoom.department===department);
function roomDays(monday:string){
    const days=seasonFrom(Date.parse(monday));
    return days.concat(days.filter(d=>d.getUTCDay()===5).map(d=>new Date(+d+86400000)));
}
function dates(){
    return currentRoom ? calendar : [];
}
const floats=people.map((name,i)=>({id:floatIds[i],personName:name,name:name+' (shared)',role:'float',active:true,qualifiedLead:false}));
const shifts=(department?:number):Reservation[]=>currentRoom?.rows.filter((r):r is Reservation=>'department' in r&&(department===undefined||r.department===department))??[];
// Full and partial placements come from the same dated snapshot. Hidden bookings
// block a person without disclosing their department or destination.
export function poolDay(department:number|undefined,date:string,start:string,end:string){
    const day=dates().indexOf(date);
    if(department===undefined||!allowed(department)||!openDay(department,day))return {staff:[],partial:[]};
    const rows=currentRoom!.rows.flatMap(row=>{
        const span=project(row,day,end>'24:00');
        return span && span.start<end && start<span.end ? [{row,...span}] : [];
    });
    const staff=floats.flatMap((teacher,person)=>{
        if(!qualified(department,person))return [];
        const hit=rows.find(r=>r.row.person===person);
        if(!hit)return [{...teacher,group:0}];
        const r=hit.row;
        return 'department' in r&&r.department===department&&hit.start<=start&&hit.end>=end?
            [{...teacher,group:r.place+1}]:[];
    });
    const partial=rows.flatMap(({row:r,start:from,end:until})=>
        'department' in r&&r.department===department&&(from>start||until<end)?
            [{person:r.person,name:people[r.person],group:r.place,start:from,end:until,window:clockSpan(from,until)}]:[]);
    return {staff,partial};
}
export const campFloats=(date:string,start:string,end:string)=>poolDay(0,date,start,end).staff;
function bookingHours(row:Pick<Shift,'day'|'start'|'end'>){
    const span=project(row,row.day,true)!;
    return clockSpan(span.start,span.end);
}
export function bookings(department:number|undefined){
    if(department===undefined||!allowed(department))return [];
    const calendar=dates();
    return shifts(department).map(r=>({date:calendar[r.day],name:people[r.person]+' (shared)',
        group:r.place,hours:bookingHours(r)}));
}
export function poolWeek(department:number|undefined,monday:string,week:string[],groups:{name:string}[],start:string,end:string){
    if(department===undefined||!ready(currentRoom)||currentRoom.department!==-1)return {windows:[],shifts:[]};
    const calendar=dates(),all=shifts();
    const windows=week.filter(date=>calendar.includes(date)).map(date=>({date,staff:people.flatMap((name,person)=>qualified(department,person)?[{
        name,windows:unbooked(start,end,all.flatMap(b=>{
            const span=b.person===person&&project(b,calendar.indexOf(date),end>'24:00');
            return span?[span]:[];
        })),
    }]:[])}));
    // Include the other departments' Monday and Saturday in the owner view.
    const next=new Date(Date.parse(monday)+7*86400000).toISOString().slice(0,10);
    const rows=all.filter(r=>calendar[r.day]>=monday&&calendar[r.day]<next)
        .sort((a,b)=>calendar[a.day].localeCompare(calendar[b.day])||a.person-b.person||times[a.start].localeCompare(times[b.start]))
        .map(r=>({date:calendar[r.day],name:people[r.person],hours:bookingHours(r),
            department:departments[r.department],place:r.department===department?groups[r.place].name:locations[r.department][r.place]}));
    return {windows,shifts:rows};
}
export async function placeFloat(department:number,person:number,date:string,start:string,end:string,group:number){
    const day=dates().indexOf(date);
    if(group&&!qualified(department,person,group-1))return false;
    const candidate=poolDay(department,date,start,end).staff.find(t=>floatIndex(t.id)===person);
    if(!currentRoom||!candidate||group>locations[department].length)return false;
    end=wallTime(end);
    if(candidate.group&&!group){
        const row=shifts(department).find(r=>r.person===person&&r.day===day&&times[r.start]===start&&times[r.end]===end);
        return row?send({revision:currentRoom.revision,release:row.id}):false;
    }
    if(candidate.group||!group||!times.includes(start)||!times.includes(end))return false;
    return send({revision:currentRoom.revision,book:{department,person,day,start:times.indexOf(start),end:times.indexOf(end),place:group-1}});
}
export function projectSchool(data:Records):Records{
    if(!allowed(1))return data;
    const days=dates();
    const teachers=floats.map(t=>({...t,firstDay:days[0],inactiveFrom:new Date(Date.parse(days[39])+86400000).toISOString().slice(0,10)}));
    const blocks=teachers.flatMap(t=>[1,2,3,4,5].map(weekday=>({teacherId:t.id,id:t.id+'-'+weekday,weekday,kind:'onShift' as const,start:'07:30',end:'17:30'})));
    const covers=shifts(1).map(r=>({teacherId:floatIds[r.person],id:'shared-cover-'+r.id,date:days[r.day],roomId:schoolRooms[r.place],start:times[r.start],end:times[r.end]}));
    const unavailable=currentRoom!.rows.flatMap(r=>'department' in r&&r.department===1?[]:
        days.slice(0,40).flatMap((date,day)=>{
            const span=project(r,day);
            if(!span||span.end<='07:30'||span.start>='17:30')return [];
            return [{teacherId:floatIds[r.person],date,start:span.start<'07:30'?'07:30':span.start,
                end:span.end>'17:30'?'17:30':span.end}];
        }));
    return {...data,teachers:[...(data.teachers??[]),...teachers],usualBlocks:[...(data.usualBlocks??[]),...blocks],
        covers:[...(data.covers??[]),...covers],notHere:[...(data.notHere??[]),...unavailable]};
}
type BoardChange={type:string;kind?:string;id?:string;cover?:{teacherId:string;roomId:string;date:string;start:string;end:string;standsInFor?:string}};
function referencesFixture(value:unknown):boolean{
    if(typeof value==='string')return floatIndex(value)>=0||/^shared-cover-\d+$/.test(value);
    return Boolean(value&&typeof value==='object'&&Object.values(value).some(referencesFixture));
}
export function saveSchool(change:BoardChange){
    const cover=change.cover;
    const blocked={ok:false,message:'Check Shared staffing and refresh before assigning.'};
    if(!referencesFixture(change))return;
    if(!currentRoom||!allowed(1))return blocked;
    const revision=currentRoom.revision;
    const result=(ok:boolean)=>ok?{ok}:blocked;
    if(change.type==='removeRecord'&&change.kind==='cover'){
        const row=shifts(1).find(r=>'shared-cover-'+r.id===change.id);
        if(row)return send({revision,release:row.id}).then(result);
    }
    if(change.type!=='addCover'||!cover||cover.standsInFor)return blocked;
    const book:Shift={department:1,day:dates().indexOf(cover.date),person:floatIndex(cover.teacherId),
        place:schoolRooms.indexOf(cover.roomId),start:times.indexOf(cover.start),end:times.indexOf(cover.end)};
    if(Object.values(book).includes(-1))return blocked;
    return send({revision,book}).then(result);
}

export function sharedStaffing(monday:()=>string, department:()=>number,changed:()=>void) {
    const dialog=document.querySelector<HTMLDialogElement>('#staffing')!;
    const status=document.getElementById('room-status')!;
    const list=document.getElementById('reservations')!;
    const form=document.querySelector<HTMLFormElement>('#booking')!;
    const key=document.querySelector<HTMLInputElement>('#join-code')!;
    const access=document.getElementById('room-access')!;
    const code=document.querySelector<HTMLInputElement>('#room-code')!;
    const refresh=document.querySelector<HTMLButtonElement>('#refresh-room')!;
    const roomControls=[refresh,key,...dialog.querySelectorAll<HTMLButtonElement>('#room-create,#room-join,#room-leave')];
    let room='',pending:object|undefined;
    let bookingBlocked=false;
    let timer:number|undefined;
    function controls(){
        for(const control of roomControls)control.disabled=Boolean(pending);
        form.hidden=!ready(currentRoom);
        access.hidden=Boolean(room);
        document.getElementById('room-active')!.hidden=!room;
    }
    function clearRoom(message:string){
        window.clearTimeout(timer);
        pending=undefined;
        currentRoom=undefined;
        code.value=key.value=room='';
        for(const field of document.querySelectorAll<HTMLInputElement>('#invites input'))field.value='';
        list.replaceChildren();
        controls();
        status.textContent=message;
        changed();
    }
    const expire=()=>clearRoom('This room expired. Create another room to continue.');
    const picker=(name:string,labels:string[])=>{
        const select=form.elements.namedItem(name) as HTMLSelectElement;
        select.replaceChildren(...labels.map((label,i)=>new Option(label,String(i))));
        return select;
    };
    const team=picker('department',Array.from(departments));
    const person=picker('person',people);
    const start=picker('start',times);
    const end=picker('end',times);
    const timing=document.getElementById('booking-timing')!;
    function showTiming(){
        timing.textContent=departments[+team.value]==='Security'&&times[+start.value]>times[+end.value]?'Ends next day.':'';
    }
    start.onchange=end.onchange=showTiming;
    start.value='0';
    end.value='8';
    let labels:string[]=[],listed=-1;
    const place=()=>{
        const id=+team.value;
        if(listed!==id){
            const post=picker('place',locations[id]);
            post.value='0';
            const eligible=()=>person.replaceChildren(...people.flatMap((name,i)=>qualified(id,i,+post.value)?[new Option(name,String(i))]:[]));
            post.onchange=eligible;
            eligible();
            const indices=timeIndices(id);
            for(const field of [start,end]){
                const selected=field.value;
                field.replaceChildren(...indices.map(i=>new Option(times[i],String(i))));
                field.value=indices.includes(+selected)?selected:field===start?'0':'8';
            }
            showTiming();
            listed=id;
        }
        const day=form.elements.namedItem('day') as HTMLSelectElement;
        const selected=day.value;
        const options=labels.flatMap((label,i)=>openDay(id,i)?[new Option(label,String(i))]:[]);
        if(id===2)options.sort((a,b)=>calendar[+a.value].localeCompare(calendar[+b.value]));
        day.replaceChildren(...options);
        day.value=options.find(o=>o.value===selected)?.value??options[0]?.value??'';
    };
    team.onchange=place;
    function draw(current:VisibleSchedule) {
        const days=roomDays(current.monday);
        calendar=days.map(date=>date.toISOString().slice(0,10));
        labels=days.map(date=>date.toLocaleDateString('en-US',
            {weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}));
        team.disabled=current.department>=0;
        if(team.disabled)team.value=String(current.department);
        place();
        const invites=document.getElementById('invites')!;
        invites.hidden=!current.codes;
        for(const i of departments.keys()){
            const field=document.querySelector<HTMLInputElement>('#invite-'+i)!;
            field.value=current.codes?.[i+1]??'';
        }
        list.replaceChildren();
        list.textContent=current.rows.length?'':'No shared assignments.';
        for(const row of current.rows){
            const line=document.createElement('div');
            line.className='kv-row row';
            if(!('department' in row)){
                line.textContent=[people[row.person],labels[row.day],'Not available '+bookingHours(row)].join(' · ');
                list.append(line);
                continue;
            }
            line.textContent=[people[row.person],labels[row.day],bookingHours(row),
                departments[row.department],locations[row.department][row.place]].join(' · ');
            const release=document.createElement('button');
            release.className='kv-button kv-button_secondary';
            release.textContent='Release';
            release.onclick=()=>request({command:{release:row.id,revision:current.revision}});
            line.append(release);
            list.append(line);
        }
        document.getElementById('room-expiry')!.textContent='Expires '+new Date(current.expires).toLocaleTimeString();
        code.value=room;
        window.clearTimeout(timer);
        timer=window.setTimeout(expire,Math.max(0,current.expires-Date.now()));
    }
    async function request(input:{create?:string;command?:Command}={}) {
        if(pending)return false;
        if(currentRoom&&!ready(currentRoom)){
            expire();
            return false;
        }
        if(input.command && (input.command.revision!==currentRoom?.revision ||
            (bookingBlocked && 'book' in input.command)))return false;
        // Expiry invalidates this request even if the response is already decoding.
        pending=input;
        currentRoom=undefined;
        controls();
        list.replaceChildren();
        status.textContent='Checking shared staffing…';
        try {
            const response=await fetch('/api/staffing',{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({...input,room}),signal:AbortSignal.timeout(10000)});
            if(pending!==input)return false;
            if(response.status===403 && !input.command){
                clearRoom('Check the invitation code.');
                return false;
            }
            if(response.status===410){
                clearRoom('Room expired or unavailable. Create a room or check the code.');
                return false;
            }
            if(!response.ok){
                status.textContent=response.status===409?'Conflict. Another assignment overlaps or the schedule changed. Refresh before assigning.':
                    response.status===400?'Check the room code or assignment.':'Could not save. Refresh to check current assignments.';
                if(!code.value)room='';
                return false;
            }
            const current:VisibleSchedule=await response.json();
            if(pending!==input)return false;
            if(!ready(current)){
                expire();
                return false;
            }
            if(input.create)room=current.codes![0];
            draw(current);
            currentRoom=current;
            bookingBlocked=false;
            status.textContent=input.command?('book' in input.command?'Assignment saved.':'Assignment released.'):'Shared schedule refreshed.';
            return true;
        } catch {
            if(pending===input)status.textContent='Connection interrupted. Refresh and check the schedule before trying again.';
            return false;
        } finally {
            if(pending===input){
                pending=undefined;
                controls();
                changed();
            }
        }
    }
    needsCampCheck=()=>Boolean(pending || (room && currentRoom?.department!==1));
    checkCampPlan=()=>{
        if(!needsCampCheck())return undefined;
        if(!ready(currentRoom))return Promise.resolve(false);
        const snapshot=currentRoom;
        return fetch('/api/staffing',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({room}),signal:AbortSignal.timeout(10000)})
            .then(async response=>{
                if(!response.ok)return false;
                const latest:VisibleSchedule=await response.json();
                return currentRoom===snapshot && ready(snapshot) &&
                    latest.expires===snapshot.expires && latest.monday===snapshot.monday &&
                    latest.department===snapshot.department && latest.revision===snapshot.revision;
            }).catch(()=>false).then(verified=>{
                if(!verified && currentRoom===snapshot)bookingBlocked=true;
                return verified;
            });
    };
    send=command=>request({command});
    form.onsubmit=e=>{
        e.preventDefault();
        if(!ready(currentRoom))return;
        if(start.value===end.value||(departments[+team.value]!=='Security'&&times[+end.value]<times[+start.value])){status.textContent='Choose an end after the start.';return;}
        const value=(name:string)=>Number(new FormData(form).get(name));
        void request({command:{revision:currentRoom.revision,book:{person:+person.value,day:value('day'),start:+start.value,
            end:+end.value,department:+team.value,place:value('place')}}});
    };
    refresh.onclick=()=>request();
    document.getElementById('room-create')!.onclick=()=>request({create:monday()});
    document.getElementById('room-join')!.onclick=()=>{
        if(pending)return;
        room=key.value.trim();
        void request();
    };
    document.getElementById('room-close')!.onclick=()=>dialog.close();
    document.getElementById('room-leave')!.onclick=()=>{
        if(pending)return;
        clearRoom('Left this room.');
    };
    return ()=>{
        team.disabled=false;
        team.value=String(department());
        dialog.showModal();
        if(room)void request();
    };
}
