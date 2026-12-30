import {installedSelection} from './editions.ts';
import type {Access,Entry,Organization} from './organization.ts';

const url='/api/kvell/v1/organization';
const options={credentials:'same-origin',cache:'no-store',redirect:'error'} as const;
const levels:Record<Access,string>={none:'No access',view:'View schedule',assign:'Assign only',edit:'Full department editor'};

function element<K extends keyof HTMLElementTagNameMap>(tag:K,cls:string,text=''){
    const node=document.createElement(tag);
    node.className=cls;
    node.textContent=text;
    return node;
}
function field(label:string,control:HTMLElement){
    const wrapper=element('label','kv-field');
    wrapper.append(element('span','',label),control);
    return wrapper;
}

export async function offerAdministration(){
    const link=document.querySelector<HTMLAnchorElement>('[data-organization]');
    if(!link)return;
    try{
        const response=await fetch(url,{...options,method:'HEAD',signal:AbortSignal.timeout(10000)});
        if(response.status===204)link.hidden=false;
    }catch{return;}
}

export async function editOrganization(preview?:(body?:string)=>Promise<Response>,schedule?:typeof import('./previewSchedule.ts').previewSchedule){
    const main=element('main','kv-panel-card');
    const back=element('a','kv-link kv-link_back','Back to Kvell');
    back.href=preview?location.pathname:'./';
    const status=element('p','kv-small-muted','Checking access…');
    status.setAttribute('role','status');
    main.append(back,element('h1','kv-title','Organization and permissions'),status);
    document.body.replaceChildren(main);
    const response=await (preview?preview():fetch(url,{...options,signal:AbortSignal.timeout(15000)}));
    if(!response.ok)throw new Error();
    const data:Organization=await response.json();
    const departments=installedSelection(data.departments);
    const people=element('select','kv-select');
    for(const {name,id} of data.people)people.add(new Option(name+' · '+id,id));
    if(!people.length){status.textContent='No people in the directory.';return;}
    const form=element('form','kv-form');
    main.append(field('Person',people),form);
    if(preview)main.append(element('footer','kv-small-muted','Fictional people only · Permission changes reset on reload.'));
    const shared=schedule?.(data,people,form);
    const save=element('button','kv-button','Save changes');
    const cancel=element('button','kv-button kv-button_secondary','Cancel');
    cancel.type='button';
    const actions=element('div','kv-actions');
    actions.append(save,cancel);
    let read: (()=>Entry)[]=[];
    function render(){
        people.disabled=false;
        save.disabled=true;
        cancel.disabled=false;
        status.textContent='';
        form.replaceChildren();
        const person=people.value;
        read=Array.from(departments,([department,name])=>{
            const current=data.entries.find(e=>e.person===person && e.department===department);
            const section=element('fieldset','kv-fieldset kv-box');
            const jobs=element('textarea','kv-input');
            jobs.value=current?.positions.join('\n')??'';
            jobs.rows=2;
            jobs.placeholder='One position per line';
            const access=element('select','kv-select');
            for(const [value,label] of Object.entries(levels))access.add(new Option(label,value));
            access.value=current?.access??'none';
            const fields=element('div','kv-form');
            fields.append(field('Positions',jobs),field('Access',access));
            section.append(element('legend','kv-title',name),fields);
            form.append(section);
            return ()=>({person,department,positions:jobs.value.split('\n').map(s=>s.trim()).filter(Boolean),access:access.value as Access});
        });
        form.append(actions);
        shared?.reset();
        if(shared)form.before(shared.panel);
    }
    people.onchange=render;
    cancel.onclick=render;
    form.oninput=event=>{if(shared?.panel.contains(event.target as Node))return;if(shared)shared.panel.hidden=true;people.disabled=true;save.disabled=false;status.textContent='Unsaved changes';};
    form.onsubmit=async event=>{
        event.preventDefault();
        if(save.disabled)return;
        const person=people.value;
        const entries=read.map(row=>row()).filter(e=>e.positions.length||e.access!=='none');
        const body=JSON.stringify({person,entries,revision:data.revision});
        save.disabled=cancel.disabled=true;
        form.inert=true;
        status.textContent='Saving…';
        try{
            try{await shared?.revoke();}
            catch{
                form.inert=save.disabled=cancel.disabled=false;
                status.textContent='Could not refresh shared access. Check the connection and save again.';
                status.scrollIntoView({block:'nearest'});
                return;
            }
            const result=await (preview?preview(body):fetch(url,{...options,method:'PUT',body,headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)}));
            if(result.status===400){
                form.inert=false;
                cancel.disabled=false;
                status.textContent='Check for duplicate or overly long positions.';
                status.scrollIntoView({block:'nearest'});
                return;
            }
            if(result.status===409){
                status.textContent='Access changed elsewhere. Reload before editing.';
                status.scrollIntoView({block:'nearest'});
                return;
            }
            if(!result.ok || (await result.json()).revision!==data.revision+1)throw new Error();
            data.revision++;
            data.entries=data.entries.filter(e=>e.person!==person).concat(entries);
            render();
            form.inert=false;
            status.textContent='Saved changes for '+people.selectedOptions[0].text;
        }catch{status.textContent='Save could not be confirmed. Reload to check access.';}
        status.scrollIntoView({block:'nearest'});
    };
    render();
}
