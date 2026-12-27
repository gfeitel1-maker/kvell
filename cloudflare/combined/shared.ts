import { departments, locations, people, times } from './room.ts';
import type { Command, VisibleSchedule } from './room.ts';

export function sharedStaffing(monday:()=>string, department:()=>number) {
    const dialog=document.querySelector<HTMLDialogElement>('#staffing')!;
    const status=document.getElementById('room-status')!;
    const list=document.getElementById('reservations')!;
    const form=document.querySelector<HTMLFormElement>('#booking')!;
    const key=document.querySelector<HTMLInputElement>('#join-code')!;
    const access=document.getElementById('room-access')!;
    const code=document.querySelector<HTMLInputElement>('#room-code')!;
    const refresh=document.querySelector<HTMLButtonElement>('#refresh-room')!;
    let room='',state:VisibleSchedule|undefined,pending=false;
    let timer:number|undefined;
    function clearRoom(){
        window.clearTimeout(timer);
        state=undefined;
        code.value=key.value=room='';
        for(const field of document.querySelectorAll<HTMLInputElement>('#invites input'))field.value='';
        list.replaceChildren();
        access.hidden=false;
        document.getElementById('room-active')!.hidden=true;
    }
    const picker=(name:string,labels:string[])=>{
        const select=form.elements.namedItem(name) as HTMLSelectElement;
        select.replaceChildren(...labels.map((label,i)=>new Option(label,String(i))));
        return select;
    };
    const team=picker('department',Array.from(departments));
    const person=picker('person',people);
    const start=picker('start',times.slice(0,-1));
    const end=picker('end',times);
    end.value='8';
    const place=()=>picker('place',locations[+team.value]);
    team.onchange=place;
    function draw(current:VisibleSchedule) {
        const dates=Array.from({length:40},(_,i)=>{
            const date=new Date(current.monday);
            date.setUTCDate(date.getUTCDate()+7*Math.floor(i/5)+i%5);
            return date.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
        });
        const chosen=(form.elements.namedItem('day') as HTMLSelectElement).value;
        picker('day',dates).value=chosen||'0';
        team.disabled=current.department>=0;
        if(team.disabled && +team.value!==current.department){
            team.value=String(current.department);
            place();
        }
        const invites=document.getElementById('invites')!;
        invites.hidden=!current.codes;
        for(const i of [0,1]){
            const field=document.querySelector<HTMLInputElement>('#invite-'+i)!;
            field.value=current.codes?.[i+1]??'';
        }
        list.replaceChildren();
        list.textContent=current.rows.length?'':'No shared assignments.';
        for(const row of current.rows){
            const line=document.createElement('div');
            line.className='kv-row row';
            if(!('department' in row)){
                line.textContent=[people[row.person],dates[row.day],'Not available '+times[row.start]+'–'+times[row.end]].join(' · ');
                list.append(line);
                continue;
            }
            line.textContent=[people[row.person],dates[row.day],times[row.start]+'–'+times[row.end],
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
        timer=window.setTimeout(()=>{
            clearRoom();
            status.textContent='This room expired. Create another room to continue.';
        },Math.max(0,current.expires-Date.now()));
    }
    async function request(input:{create?:string;command?:Command}={}) {
        if(pending)return;
        pending=true;
        const before=state;
        state=undefined;
        form.hidden=true;
        list.replaceChildren();
        refresh.disabled=true;
        status.textContent='Checking shared staffing…';
        try {
            const response=await fetch('/api/staffing',{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({...input,room}),signal:AbortSignal.timeout(10000)});
            if(response.status===403 && !input.command){
                clearRoom();
                status.textContent='Check the invitation code.';
                return;
            }
            if(response.status===410){
                clearRoom();
                status.textContent='Room expired or unavailable. Create a room or check the code.';
                return;
            }
            if(!response.ok){
                status.textContent=response.status===409?'Conflict. Another assignment overlaps or the schedule changed. Refresh before assigning.':
                    response.status===400?'Check the room code or assignment.':'Could not save. Refresh to check current assignments.';
                if(!before&&!code.value)room='';
                return;
            }
            const result=await response.json();
            if(input.create)room=result.codes[0];
            const current:VisibleSchedule=result;
            draw(current);
            state=current;
            status.textContent=input.command?('book' in input.command?'Assignment saved.':'Assignment released.'):'Shared schedule refreshed.';
        } catch {
            status.textContent='Connection interrupted. Refresh and check the schedule before trying again.';
        } finally {
            pending=false;
            refresh.disabled=false;
            form.hidden=!state;
            access.hidden=Boolean(room);
            document.getElementById('room-active')!.hidden=!room;
        }
    }
    form.onsubmit=e=>{
        e.preventDefault();
        if(!state)return;
        if(+end.value<=+start.value){status.textContent='Choose an end after the start.';return;}
        const value=(name:string)=>Number(new FormData(form).get(name));
        void request({command:{revision:state.revision,book:{person:+person.value,day:value('day'),start:+start.value,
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
        clearRoom();
        status.textContent='Left this room.';
    };
    return ()=>{
        team.disabled=false;
        team.value=String(department());
        place();
        dialog.showModal();
        if(room)void request();
    };
}
