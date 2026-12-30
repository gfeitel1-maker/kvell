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
            const reloaded=await (await call(undefined,department,{load:grant.load})).json();
            assert.equal(reloaded.value.log[0].by,'Director');
            assert.equal(reloaded.value.conversations[0].baseline.place,'Unassigned');
            const engine=trackEngine(grant.seed(),reloaded.value.commands);
            assert.equal(engine.camp_read(9,1,0),1);
            assert.equal(engine.camp_read(30,1,0),night?1380:660);
            assert.equal(engine.camp_read(31,1,0),night?1500:720);
            assert.equal(engine.camp_read(9,1,1),0);
        });
    }
}
