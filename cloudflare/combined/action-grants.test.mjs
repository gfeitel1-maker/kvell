import { memoryDoor } from '../../core/door/memoryDoor.js';
import table from '../../core/door/cases/staticresources/KvellAccessDoorCases.json' with {type:'json'};
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { departmentRequest } from './storage.ts';
import { trackEngine } from './staffingState.ts';

export function actionGrantTests(module) {
    for (const department of ['front-desk','security','fitness','facilities']) {
        test('ACT-7 delegated post assignment in '+department, async () => {
            const night=department==='security'||department==='facilities';
            const first=department==='front-desk'?'2026-12-29':'2026-12-28';
            const value={
                version:1,department,first,camp:'Example',start:night?'18:00':'08:00',end:night?'26:00':'18:00',breaks:0,
                units:['North'],groups:[{name:'Lobby',unit:0},{name:'Restricted',unit:0}],
                staff:[{name:'A',role:'On call'},{name:'B',role:'Trainer'}],
                commands:[],log:[],requests:[],absenceDetails:[],approvals:[],dutyLog:[],messages:[],conversations:[],
                ...(department==='fitness'?{fitness:{sessions:[],training:[{person:1,start:'10:00',end:'11:00',days:[0]}]}}:{}),
            };
            const assignment={person:1,target:1,date:first,start:night?'23:00':'11:00',end:night?'25:00':'12:00'};
            const body={revision:2,assignment};
            let doc={revision:1,value}, permitted=true, available=true, commits=0;
            const original=structuredClone(doc);
            const grant={
                kind:'assign-post',department,actor:'Director',load:async()=>doc,
                allows:async action=>permitted && action.person===1,
                seed(){
                    const raw=new WebAssembly.Instance(module).exports;
                    const ops=[[1],[1],[27,2,0],[2],[2]];
                    if(night)ops.unshift([28,1080,1560]);
                    for(const op of ops)assert.equal(raw.change(...op),0);
                    return raw;
                },
                async commitIfAvailable(action,expected,next){
                    commits++;
                    assert.deepEqual(action,assignment);
                    assert.equal(expected,doc.revision);
                    if(!available)return false;
                    doc={revision:expected+1,value:next};
                    return true;
                },
            };
            const origin='https://example.invalid';
            const call=(data,id=department,auth=grant)=>departmentRequest(new Request(origin+'/api/kvell/v1/departments/'+id,
                data?{method:'PUT',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)}:{}),async()=>auth);
            const move=patch=>call({...body,assignment:{...assignment,...patch}});
            assert.equal((await call()).status,403);
            assert.equal((await call(body,department,{...grant,commit:async()=>true})).status,403);
            for(const id of ['camp','eclc',department==='security'?'fitness':'security'])assert.equal((await call(body,id)).status,403);
            assert.equal((await call(body,'eclc',{...grant,department:'eclc'})).status,403);
            assert.equal((await call({revision:2,value})).status,403);
            assert.equal((await call(body,department,{...grant,kind:'remove-post'})).status,403);
            assert.equal((await call(body,department,{...grant,actor:'  '})).status,403);
            assert.equal((await move({person:0})).status,403);
            assert.equal((await call({...body,actor:'Owner'})).status,400);
            for(const patch of [{target:0},{date:'2026-12-27'},{target:3},{date:'2026-02-30'},{start:'9:00'},{end:assignment.start},
                {end:'48:00'},{role:'Owner'},{start:undefined},{start:'00:00'}])assert.equal((await move(patch)).status,400);
            permitted=false;
            assert.equal((await call(body)).status,403);
            permitted=true;
            assert.equal((await move({target:2})).status,409);
            if(department==='fitness')assert.equal((await move({start:'10:59'})).status,409);
            if(department==='front-desk'){
                const tour={...assignment,person:0,start:'15:40',end:'16:00'};
                assert.equal((await call({revision:2,assignment:tour},department,{...grant,allows:async()=>true})).status,409);
            }
            const absent=grant.seed();
            assert.equal(absent.change(3,1,0xffffffff,0),0);
            assert.equal((await call(body,department,{...grant,seed:()=>absent})).status,409);
            assert.equal(commits,0);
            available=false;
            assert.equal((await call(body)).status,409);
            assert.deepEqual(doc,original);
            available=true;
            const saved=await call(body);
            assert.equal(saved.status,200);
            assert.deepEqual(await saved.json(),{revision:2});
            assert.equal((await call(body)).status,409);
            assert.equal((await call({...body,revision:3})).status,409);
            assert.equal(commits,2);
            const reloaded=await (await call(undefined,department,{load:grant.load,commit:async()=>false})).json();
            assert.equal(reloaded.value.log[0].by,'Director');
            assert.equal(reloaded.value.conversations[0].baseline.place,'Unassigned');
            const engine=trackEngine(grant.seed(),reloaded.value.commands);
            assert.equal(engine.camp_read(9,1,0),1);
            assert.equal(engine.camp_read(30,1,0),night?1380:660);
            assert.equal(engine.camp_read(31,1,0),night?1500:720);
            assert.equal(engine.camp_read(9,1,1),0);
        });
    }

    for (const program of [false,true]) test('ACT-7 ACCESS-54 ECLC delegates cover one '+(program?'program':'room')+' through the authorized Door', async () => {
        const base=table.bases['Holly, Ana at both'];
        const assignment={teacherId:'t1',...(program?{programId:'p1'}:{roomId:'r1'}),date:'2026-12-28',start:'09:00',end:'10:00'};
        const body={revision:2,assignment};
        let revision=1,available=true,saved,attempts=0;
        const grant={
            kind:'assign-school-cover',actor:'lee',location:'kids',
            allows:async action=>action.teacherId==='t1',
            async transact(action,expected,apply){
                attempts++;
                if(revision!==expected)return false;
                const {records,users,state}=structuredClone(base);
                records.programs=[{Id:'p1',Name:'Music',Center__c:'kids'}];
                const door=memoryDoor(records,{me:null,users,saved:state});
                if(!apply(door,door.now()) || !available)return false;
                saved=structuredClone({records:door.records,history:door.history,state:door.state()});
                revision++;
                return true;
            },
        };
        const origin='https://example.invalid';
        const call=(data,auth=grant,id='eclc')=>departmentRequest(new Request(origin+'/api/kvell/v1/departments/'+id,
            data?{method:'PUT',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)}:{}),async()=>auth);
        const move=patch=>call({...body,assignment:{...assignment,...patch}});
        assert.equal((await call()).status,403);
        assert.equal((await call(body,grant,'camp')).status,403);
        assert.equal((await call(body,{...grant,transact:undefined})).status,403);
        assert.equal((await call(body,{...grant,load:async()=>null,commit:async()=>true})).status,403);
        const owner={load:async()=>null,commit:async()=>true};
        assert.equal((await call(undefined,{...owner,allows:grant.allows})).status,403);
        assert.equal((await call(undefined,{...owner,kind:undefined})).status,403);
        assert.equal((await call({revision:2,value:base.records})).status,403);
        assert.equal((await move({teacherId:'t4'})).status,403);
        for(const patch of [{roomId:'r1',programId:'p1'},{roomId:undefined,programId:undefined},{roomId:''},{teacherId:null},{date:'2026-02-30'},
            {start:'09:03'},{end:'24:00'},{end:'09:00'},{steps:[]},{location:'camp'},{by:'lee'},{seen:'2026-12-28'}]){
            assert.equal((await move(patch)).status,400);
        }
        assert.equal(attempts,0);
        assert.equal((await call(body,{...grant,actor:'dana'})).status,409);
        assert.equal((await move({roomId:'r2',programId:undefined})).status,409);
        assert.equal((await move({roomId:undefined,programId:'missing'})).status,409);
        assert.equal((await call(body,{...grant,transact:async()=>true})).status,409);
        available=false;
        assert.equal((await call(body)).status,409);
        assert.equal(saved,undefined);
        available=true;
        const result=await call(body);
        assert.equal(result.status,200);
        assert.deepEqual(await result.json(),{revision:2});
        assert.equal((await call(body)).status,409);
        assert.equal(revision,2);
        const reopened=memoryDoor(saved.records,{me:null,users:base.users,saved:{...saved.state,history:saved.history}});
        assert.equal(reopened.history[0].byId,'lee');
        assert.equal(reopened.records.covers.length,1);
        assert.deepEqual(reopened.records.covers[0],{Teacher__c:'t1',...(program?{Program__c:'p1'}:{Room__c:'r1'}),Date__c:'2026-12-28',
            Start_Time__c:'09:00:00.000Z',End_Time__c:'10:00:00.000Z',Id:'new-1'});
    });
}

test('reject mixed host permissions before reading or applying an action', async()=>{
    const origin='https://example.invalid';
    let calls=0;
    const touched=()=>{ calls++; return null; };
    const actor='Director';
    const delegate={actor,allows:touched};
    const group={...delegate,kind:'assign-group',load:touched,seed:touched,commitIfAvailable:touched};
    const school={...delegate,kind:'assign-school-cover',location:'one',transact:touched};
    const owner={load:touched,commit:touched};
    for(const [id,grant] of [
        ['camp',{...group,department:'security'}],
        ['camp',{...group,transact:touched}],
        ['security',{...group,kind:'assign-post',department:'security',location:'one'}],
        ...['load','seed','commitIfAvailable','department'].map(key=>['eclc',{...school,[key]:touched}]),
        ...['actor','seed','location','department'].map(key=>['camp',{...owner,[key]:touched}]),
    ]){
        const init=grant.kind ? {method:'PUT',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({revision:2,assignment:{}})} : {};
        const result=await departmentRequest(new Request(origin+'/api/kvell/v1/departments/'+id,init),async()=>grant);
        assert.equal(result.status,403,Object.keys(grant).join(','));
    }
    assert.equal(calls,0);
});

test('installed access follows the authenticated department and never upgrades a schedule to a document', async()=>{
    const origin='https://example.invalid';
    let reads=0;
    const owner={load:async()=>{reads++;return null;},commit:async()=>true};
    const view={kind:'view-schedule',department:'camp',schedule:async()=>({
        heading:'Camp',date:'2026-12-30',rows:[{label:'Maples',names:['Zoe'],private:'omit'}],messages:['omit']
    })};
    const call=(id,grant,method='HEAD',schedule=false)=>departmentRequest(new Request(
        origin+'/api/kvell/v1/departments/'+id,{method,headers:{Origin:origin,...(schedule?{'X-Kvell-View':'schedule'}:{})}}
    ),async()=>grant);
    for(const [id,grant,mode] of [['camp',view,'schedule'],['fitness',owner,'editor']]){
        const result=await call(id,grant);
        assert.equal(result.status,200);
        assert.equal(result.headers.get('X-Kvell-Access'),mode);
        assert.equal(await result.text(),'');
        assert.equal(result.headers.get('Cache-Control'),'no-store');
    }
    for(const grant of [null,{...view,commit:owner.commit},{...view,load:owner.load},{...view,department:'security'}])
        assert.equal((await call('camp',grant)).status,403);
    assert.equal((await call('camp',view,'PUT')).status,403);
    assert.equal((await call('camp',view,'GET')).status,403);
    assert.equal((await call('camp',owner,'GET',true)).status,403);
    assert.equal(reads,0);
    assert.deepEqual(await (await call('camp',view,'GET',true)).json(),
        {heading:'Camp',date:'2026-12-30',rows:[{label:'Maples',names:['Zoe']}]});
});

test('the installed menu filters access and the schedule never boots an editor',async t=>{
    const {JSDOM}=await import('jsdom');
    const original=globalThis.fetch;
    t.after(()=>{globalThis.fetch=original;delete globalThis.window;delete globalThis.document;});
    for(const [key,body] of [
        ['menu','<p id="status"></p><nav></nav><template><a data-department="camp">Camp</a><a data-department="fitness">Fitness</a></template>'],
        ['schedule','<script data-editor="camp.js" data-department="camp"></script>'],
        ['unavailable','<script data-editor="camp.js" data-department="camp"></script>']
    ]){
        const {window}=new JSDOM('<body>'+body+'</body>');
        Object.assign(globalThis,{window,document:window.document});
        const calls=[];
        globalThis.fetch=async(path,options)=>{
            calls.push(options.method??'GET');
            if(key==='unavailable')return new Response(null,{status:503});
            if(path.endsWith('/fitness'))return new Response(null,{status:403});
            if(options.method==='HEAD')return new Response(null,{headers:{'X-Kvell-Access':'schedule'}});
            return Response.json({heading:'Camp',date:'2026-12-30',rows:[{label:'Maples',names:['<Sam>']}]});
        };
        const {ready}=await import('./installedAccess.ts?'+key);
        await ready;
        assert.equal(window.document.querySelector('script[src]'),null);
        assert.deepEqual(calls,key==='menu'?['HEAD','HEAD']:key==='schedule'?['HEAD','GET']:['HEAD']);
        if(key==='menu')assert.equal(window.document.querySelector('nav').textContent,'Camp · View only');
        if(key==='schedule')assert.match(window.document.body.textContent,/Dec 30, 2026 · View only.*<Sam>/);
        if(key==='unavailable')assert.ok(window.document.querySelector('[role="alert"]'));
        window.close();
    }
});
