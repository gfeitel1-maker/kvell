import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {departmentRequest,sqliteDepartment} from '../cloudflare/combined/storage.ts';
import {sleep,startChrome} from '../skills/tools/browser.mjs';

export async function verifyBlank(scratch) {
    const site=join(scratch,'installed');
    const departments=['eclc','camp','front-desk','security','fitness','facilities'];
    const record={version:1,target:'test',host:'local',mode:'installed',storage:'authenticated',
        departments,capabilities:['editor'],history:[{revision:'test',action:'setup',evidence:'local'}],
        seasons:{camp:{first:'2027-06-02',weeks:3}}};
    execFileSync(process.execPath,['cloudflare/combined/build.mjs',site,'--record'],{input:JSON.stringify(record)});
    const files=new Set(readdirSync(site,{recursive:true}));
    const db=new DatabaseSync(':memory:');
    const chrome=await startChrome({width:1280,height:850,port:0,profile:join(scratch,'fresh-profile')});
    const {js,send,on}=chrome;
    const origin='https://install.invalid';
    const errors=[];
    const mime={html:'text/html',css:'text/css',js:'text/javascript',wasm:'application/wasm',svg:'image/svg+xml',ico:'image/x-icon'};
    async function answer(request){
        const url=new URL(request.url);
        if(url.origin!==origin)throw Error('Unexpected origin');
        if(url.pathname.startsWith('/api/kvell/v1/departments/')){
            return departmentRequest(new Request(url,{method:request.method,headers:request.headers,body:request.postData}),
                async id=>departments.includes(id)?sqliteDepartment(db,id):null);
        }
        if(url.pathname==='/api/kvell/v1/organization')return new Response(null,{status:403});
        const path=url.pathname.slice(1)+(url.pathname.endsWith('/')?'index.html':'');
        if(!files.has(path))throw Error('Unexpected file '+path);
        return new Response(readFileSync(join(site,path)),{headers:{'Content-Type':mime[path.split('.').pop()]}});
    }
    async function wait(expr){
        for(let i=0;i<100;i++){
            if(errors.length)throw errors[0];
            if(await js('return Boolean('+expr+')'))return;
            await sleep(75);
        }
        throw Error('Missing '+expr);
    }
    try{
        on('Fetch.requestPaused',async({requestId,request})=>{
            try{
                const response=await answer(request);
                await send('Fetch.fulfillRequest',{requestId,responseCode:response.status,
                    responseHeaders:Array.from(response.headers,([name,value])=>({name,value})),
                    body:Buffer.from(await response.arrayBuffer()).toString('base64')});
            }catch(error){errors.push(error);await send('Fetch.failRequest',{requestId,errorReason:'Failed'});}
        });
        await send('Fetch.enable');
        await send('Emulation.setTimezoneOverride',{timezoneId:'UTC'});
        for(const id of departments){
            const store=sqliteDepartment(db,id);
            const url=origin+'/'+id+'/?center=demo';
            await send('Page.navigate',{url});
            const school=id==='eclc';
            const start=school?'Start by hand':'Setup';
            const button=label=>"deep(document,'button').find(e=>e.getClientRects().length && e.textContent.trim()==="+JSON.stringify(label)+")";
            await wait('location.href==='+JSON.stringify(url)+' && '+button(start));
            assert.equal(await store.load(),null);
            await js(button(start)+'.click()');
            const inputs="deep(document,'input').filter(e=>e.getClientRects().length && e.type==='text')";
            await wait(inputs+'.length>='+ (school?3:1));
            await js("const fields="+inputs+";"+JSON.stringify(school?['New School','8:30 AM','4:30 PM']:['New Center'])+
                ".forEach((v,i)=>{const f=fields[i];f.focus();f.value=v;for(const type of ['input','change'])f.dispatchEvent(new Event(type,{bubbles:true}));f.blur()})");
            if(school){
                await js("const zone=deep(document,'select[data-field=timeZone]')[0];zone.value='America/New_York';zone.dispatchEvent(new Event('change',{bubbles:true}))");
                await js(button('Save')+'.click()');
            }
            await wait("document.getElementById('installation-status')?.textContent==='Saved'");
            const {value}=await store.load();
            if(school){
                assert.equal(value.records.teachers.length,0);
                assert.equal(value.records.rooms.length,0);
            }else{
                assert.equal(value.camp,'New Center');
                for(const key of ['units','groups','staff','requests','messages','conversations','absenceDetails','approvals','dutyLog'])
                    assert.deepEqual(value[key],[],id+' '+key);
                assert.ok(value.commands.every(([op])=>op==='desk_hours'));
                if(id==='camp')assert.deepEqual([value.first,value.weeks],['2027-06-02',3]);
            }
            await send('Page.navigate',{url:'about:blank'});
            await wait("location.href==='about:blank'");
            await send('Page.navigate',{url});
            await wait("document.getElementById('installation-status')?.textContent==='Saved'");
            if(!school){
                await wait(button('Setup'));
                await js(button('Setup')+'.click()');
                await wait(inputs+"[0]?.value==='New Center'");
            }
            console.log('Blank save and reopen passed',id);
        }
        assert.deepEqual(errors,[]);
    }finally{db.close();await chrome.close();}
}
