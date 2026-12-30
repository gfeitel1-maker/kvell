import {editOrganization,offerAdministration} from './organizationEditor.ts';
import { shortDateYear } from '../../core/screens/lwc/kvellDateTime/kvellDateTime.ts';
import { staffSummary } from './staffSummary.ts';
import { publicSchedule } from './scheduleView.ts';

const endpoint=(id:string)=>'/api/kvell/v1/departments/'+id;
const options={credentials:'same-origin',cache:'no-store',redirect:'error'} as const;
async function access(id:string){
    const result=await fetch(endpoint(id),{...options,method:'HEAD',signal:AbortSignal.timeout(15000)});
    if(result.status===403)return null;
    const mode=result.headers.get('X-Kvell-Access');
    if(!result.ok || (mode!=='editor' && mode!=='schedule'))throw new Error();
    return mode;
}

async function open(){
    if(document.querySelector('[data-organization]')){
        if(location.search==='?organization')return editOrganization();
        await offerAdministration();
    }
    const entry=document.querySelector<HTMLScriptElement>('script[data-editor]');
    if(!entry){
        const menu=document.querySelector('nav')!;
        const links=Array.from(document.querySelector('template')!.content.querySelectorAll('a'));

        const modes=await Promise.all(links.map(link=>access(link.dataset['department']!)));
        links.forEach((link,i)=>{
            if(!modes[i])return;
            if(modes[i]==='schedule')link.append(' · View only');
            menu.append(link);
        });
        document.getElementById('status')!.textContent=menu.childElementCount?'':'No departments available.';
        return;
    }
    const id=entry.dataset['department']!;
    const mode=await access(id);
    if(mode==='editor'){
        const script=document.createElement('script');
        script.type='module';
        script.src=entry.dataset['editor']!;
        script.integrity=entry.integrity;
        if(entry.dataset['engine'])script.dataset['engine']=entry.dataset['engine'];
        entry.replaceWith(script);
        return;
    }
    const administration=document.querySelector<HTMLAnchorElement>('[data-organization]:not([hidden])');
    if(!mode){
        if(administration)return editOrganization();
        throw new Error();
    }
    const result=await fetch(endpoint(id),{...options,headers:{'X-Kvell-View':'schedule'},signal:AbortSignal.timeout(15000)});
    if(!result.ok)throw new Error();
    const {heading,date,rows}=publicSchedule(await result.json());
    const main=document.createElement('main');
    main.className='kv-panel-card';
    const title=document.createElement('h1');
    title.className='kv-title';
    title.textContent=heading;
    main.append(title);
    main.insertAdjacentHTML('beforeend',staffSummary({kind:'day',metadata:[shortDateYear(date),'View only'],rows}));
    if(!rows.length)main.append('No assignments.');
    const back=document.querySelector('header a');
    if(back){
        back.className='kv-link kv-link_back';
        main.prepend(back);
    }
    if(administration)main.prepend(administration);
    document.body.replaceChildren(main);
}

window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
export const ready=open().catch(()=>{
    const status=document.createElement('p');
    status.setAttribute('role','alert');
    status.textContent='Access could not be verified. Reload to try again.';
    document.body.replaceChildren(status);
});
