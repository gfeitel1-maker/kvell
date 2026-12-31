import type {Access,Organization} from './organization.ts';
import {canReadSchedule,canAssign} from './supervision.ts';
import {qualified,project,timeIndices,departments,locations,openDay,people,times,type Schedule,type Command} from './room.ts';
import {clockSpan} from './staffPlan.ts';

type View=Schedule & {scope:Access[]};
const ids:Record<typeof departments[number],string>={
    Camp:'camp',ECLC:'eclc','Front Desk':'front-desk',Fitness:'fitness',Facilities:'facilities',Security:'security'
};
async function request<T>(body:object):Promise<T>{
    const result=await fetch('/api/staffing',{method:'POST',body:JSON.stringify(body),credentials:'omit',
        headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!result.ok)throw Object.assign(new Error(result.status===409?'Schedule changed or person unavailable. Refresh before assigning.':
        result.status===403?'Access changed. Open the schedule again.':'Room unavailable. Check the owner code or start a new room.'),{status:result.status});
    return result.json();
}

export function previewSchedule(data:Organization,person:HTMLSelectElement,form:HTMLFormElement){
    const panel=document.createElement('section');
    panel.className='kv-panel-card';
    const heading=document.createElement('h2');
    heading.className='kv-title';
    const status=document.createElement('p');
    status.setAttribute('role','status');
    const code=document.createElement('input');
    code.className='kv-input';
    code.type='password';
    code.autocomplete='off';
    code.placeholder='Existing room owner code (optional)';
    code.setAttribute('aria-label',code.placeholder);
    const content=document.createElement('div');
    let room='',invite='',day=1;
    function button(label:string,run:()=>Promise<void>){
        const item=document.createElement('button');
        item.type='button';
        item.className='kv-button kv-button_secondary';
        item.textContent=label;
        item.onclick=async()=>{
            panel.inert=form.inert=person.disabled=true;
            status.textContent='Loading…';
            try{await run();}
            catch(error){
                content.replaceChildren();
                status.textContent=error instanceof Error?error.message:'Refresh the schedule.';
            }finally{panel.inert=form.inert=person.disabled=false;}
        };
        return item;
    }
    async function rotate(scope:Access[]){
        const current=await request<Schedule>({room});
        if(!('codes' in current))throw Object.assign(new Error('Use a room owner code.'),{status:403});
        const result=await request<{invite:string}>({room,command:{revision:current.revision,scope}});
        invite=result.invite;
    }
    const open=button('Try shared staffing',async()=>{
        if(!room){
            const monday=new Date();
            monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
            room=code.value.trim()||(await request<{codes:string[]}>({create:monday.toISOString().slice(0,10)})).codes[0];
        }
        try{
            await rotate(departments.map(name=>data.entries.find(e=>e.person===person.value&&e.department===ids[name])?.access??'none'));
        }catch(error){
            if(error instanceof Error && 'status' in error && (error.status===410 ||
                (!invite && (error.status===403||error.status===400)))){
                room=invite=code.value='';
                code.hidden=false;
            }
            throw error;
        }
        code.hidden=true;
        await refresh();
    });
    const note=document.createElement('p');
    note.className='kv-small-muted';
    note.textContent='Bookings are shared until the room expires (30 minutes from creation). Leave the code blank for a new room.';
    panel.append(heading,note,code,open,status,content);
    async function refresh(command?:Command){
        const view=await request<View>({room:invite,command});
        const {revision,scope}=view;
        const date=new Date(view.monday);
        date.setUTCDate(date.getUTCDate()+day+Math.floor(day/6));
        status.textContent=(command?'Saved · ':'')+date.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'UTC'});
        const week=document.createElement('select');
        week.className='kv-select';
        week.setAttribute('aria-label','Week');
        for(let i=0;i<8;i++)week.add(new Option('Week '+(i+1),String(i)));
        week.value=String(Math.floor(day/6));
        const actions=document.createElement('div');
        actions.className='kv-actions';
        const prev=button('Previous day',async()=>{day--;await refresh();});
        const next=button('Next day',async()=>{day++;await refresh();});
        prev.disabled=day===0;
        next.disabled=day===47;
        const update=button('Refresh',()=>refresh());
        week.onchange=()=>{day=Number(week.value)*6+day%6;update.click();};
        actions.append(week,prev,update,next);
        content.replaceChildren(actions);
        if(scope.every(level=>level==='none'))content.append('No shared departments.');
        for(const [i,level] of scope.entries()){
            if(level==='none')continue;
            const section=document.createElement('fieldset');
            section.className='kv-fieldset kv-box';
            const title=document.createElement('legend');
            title.textContent=departments[i];
            section.append(title);
            content.append(section);
            const slot=day%6===5?40+Math.floor(day/6):day-Math.floor(day/6);
            if(!openDay(i,slot)){section.append('Closed');continue;}
            const rows=view.rows.filter(r=>r.department===i&&r.day===slot);
            if(canReadSchedule(level)){
                if(!rows.length)section.append('No shared assignments');
                for(const row of rows){
                    const line=document.createElement('div');
                    line.className='kv-actions';
                    const span=project(row,slot,true);
                    if(!span)throw new Error("Refresh the schedule.");
                    line.textContent=[locations[i][row.place],people[row.person],clockSpan(span.start,span.end)].join(' · ');
                    if(level==='edit')line.append(button('Release',()=>refresh({revision,release:row.id})));
                    section.append(line);
                }
            }else section.append('Assign only');
            if(!canAssign(level))continue;
            const fields=document.createElement('div');
            fields.className='kv-fields';
            function select(label:string,items:string[],indices=items.map((_,index)=>index),initial=indices[0]){
                const input=document.createElement('select');
                input.className='kv-select';
                input.setAttribute('aria-label',label);
                for(const index of indices)input.add(new Option(items[index],String(index)));
                input.value=String(initial);
                const field=document.createElement('label');
                field.className='kv-field';
                field.append(label,input);
                fields.append(field);
                return input;
            }
            const security=departments[i]==='Security';
            const eligible=(place:number)=>people.map((_,index)=>index).filter(index=>qualified(i,index,place));
            const who=select('Person',people,eligible(0)),place=select('Location',locations[i]);
            if(security){
                fields.prepend(place.parentElement!);
                place.onchange=()=>{
                    who.replaceChildren(...eligible(+place.value).map(index=>new Option(people[index],String(index))));
                };
            }
            const indices=timeIndices(i);
            const start=select('Start',times,indices,0),end=select('End',times,indices,4);
            if(security){
                const timing=document.createElement('p');
                timing.className='kv-small-muted';
                timing.setAttribute('role','status');
                start.onchange=end.onchange=()=>{
                    timing.textContent=times[+start.value]>times[+end.value]?'Ends next day.':'';
                };
                fields.append(timing);
            }
            section.append(fields,button('Assign',async()=>{
                if(start.value===end.value||(!security&&times[+start.value]>times[+end.value])){
                    status.textContent=security?'Choose different start and end times.':'Choose an end after the start.';
                    return;
                }
                await refresh({revision,book:{day:slot,department:i,person:+who.value,place:+place.value,start:+start.value,end:+end.value}});
            }));
        }
    }
    function reset(){
        heading.textContent='Shared staffing · '+person.selectedOptions[0].text;
        content.replaceChildren();
        status.textContent='';
        panel.hidden=false;
    }
    async function revoke(){
        if(!invite)return;
        try{await rotate(departments.map(()=>'none'));}
        catch(error){
            if(!(error instanceof Error && 'status' in error && error.status===410))throw error;
            room=code.value='';
            code.hidden=false;
        }
        invite='';
    }
    return {panel,reset,revoke};
}
