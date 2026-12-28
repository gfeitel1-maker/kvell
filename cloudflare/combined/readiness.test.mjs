import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedStaffing, checkCampPlan, campFloats} from './shared.ts';

const monday='2027-01-04';
const available=()=>campFloats(monday,'08:00','16:00').length;

// Exercise the dialog handlers with synthetic controls and a deferred transport.
function dialog(t){
    const fields=new Map();
    function field(name){
        if(!fields.has(name))fields.set(name,{
            value:'',disabled:false,options:[],replaceChildren(...items){this.options=items;},
            querySelectorAll:selector=>selector.split(',').map(s=>field(s.slice(1))),
            elements:{namedItem:field},close(){this.closed=true;},showModal(){this.closed=false;},
        });
        return fields.get(name);
    }
    let expire;
    const requests=[];
    const globals={
        document:{getElementById:field,querySelector:s=>field(s.slice(1)),querySelectorAll:()=>[field('invite-0'),field('invite-1')]},
        Option:class {constructor(text,value){this.text=text;this.value=value;}},
        window:{setTimeout:callback=>{expire=callback;},clearTimeout:()=>{expire=undefined;}},
    };
    Object.assign(globalThis,globals);
    t.after(()=>{for(const name of Object.keys(globals))delete globalThis[name];});
    t.mock.method(globalThis,'fetch',(_,init)=>new Promise(resolve=>requests.push({resolve,body:JSON.parse(init.body)})));
    sharedStaffing(()=>monday,()=>0,()=>{})();
    const schedule={monday,expires:Date.now()+60000,revision:0,department:-1,codes:['owner','camp','school'],rows:[]};
    function reply(data=schedule,status=200){
        requests.shift().resolve({ok:status===200,status,json:async()=>data});
    }
    return {field,requests,schedule,reply,expire:()=>expire()};
}

test('expiry during refresh clears the form and ignores the late reply',async t=>{
    const {field,reply,expire}=dialog(t);
    const create=field('room-create').onclick();
    reply();
    await create;
    assert.equal(available(),3);
    const refresh=field('refresh-room').onclick();
    assert.equal(available(),0);
    assert.equal(await checkCampPlan(),false);
    for(const id of ['refresh-room','room-leave','room-create','room-join','join-code'])assert.equal(field(id).disabled,true);
    field('room-leave').onclick();
    field('room-close').onclick();
    assert.equal(field('staffing').closed,true);
    expire();
    reply();
    await refresh;
    assert.equal(field('booking').hidden,true);
    assert.equal(field('room-active').hidden,true);
    assert.equal(field('room-create').disabled,false);
    assert.equal(field('invite-0').value,'');
    assert.equal(available(),0);
    assert.match(field('room-status').textContent,/expired/);
});

test('an expired reply never makes booking available',async t=>{
    const {field,reply,schedule}=dialog(t);
    const create=field('room-create').onclick();
    reply({...schedule,expires:Date.now()-1});
    await create;
    assert.equal(field('booking').hidden,true);
    assert.equal(field('room-code').value,'');
});

test('failed refresh blocks output until recovery and checks the current revision',async t=>{
    const {field,reply,schedule,requests}=dialog(t);
    const create=field('room-create').onclick();
    reply();
    await create;
    const first=checkCampPlan();
    const refresh=field('refresh-room').onclick();
    reply();
    reply({},409);
    assert.equal(await first,false);
    await refresh;
    assert.equal(await checkCampPlan(),false);
    assert.equal(field('booking').hidden,true);
    const retry=field('refresh-room').onclick();
    assert.deepEqual(requests[0].body,{room:'owner'});
    reply();
    await retry;
    assert.equal(field('booking').hidden,false);
    const stale=checkCampPlan();
    reply({...schedule,revision:1});
    assert.equal(await stale,false);
    const fresh=checkCampPlan();
    reply();
    assert.equal(await fresh,true);
    field('room-leave').onclick();
    assert.equal(field('booking').hidden,true);
    assert.equal(checkCampPlan(),undefined);
});

test('late refresh cannot unlock controls while a replacement room is opening',async t=>{
    const {field,reply,schedule,expire}=dialog(t);
    const create=field('room-create').onclick();
    reply();
    await create;
    const refresh=field('refresh-room').onclick();
    expire();
    const replacement=field('room-create').onclick();
    reply({},410);
    await refresh;
    assert.equal(field('room-create').disabled,true);
    assert.equal(await checkCampPlan(),false);
    reply({...schedule,codes:['new-owner','new-camp','new-school']});
    await replacement;
    assert.equal(field('room-code').value,'new-owner');
    assert.equal(available(),3);
    field('room-leave').onclick();
});
