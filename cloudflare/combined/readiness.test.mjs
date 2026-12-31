import test from 'node:test';
import assert from 'node:assert/strict';
import {poolDay,poolWeek,projectSchool,sharedStaffing, checkCampPlan, campFloats, placeFloat, saveSchool} from './shared.ts';

import { reserve, times } from './room.ts';
import worker, { StaffingRoom } from './worker.ts';
const shift={day:0,person:0,start:0,end:4,department:0,place:1};

const monday='2027-01-04';
const available=()=>campFloats(monday,'08:00','16:00').length;

// Exercise the dialog handlers with synthetic controls and a deferred transport.
function dialog(t){
    const fields=new Map();
    function field(name){
        if(!fields.has(name))fields.set(name,{
            value:'',disabled:false,append(){},options:[],replaceChildren(...items){this.options=items;},
            querySelectorAll:selector=>selector.split(',').map(s=>field(s.slice(1))),
            elements:{namedItem:field},close(){this.closed=true;},showModal(){this.closed=false;},
        });
        return fields.get(name);
    }
    let expire;
    const requests=[];
    const globals={
        document:{createElement:()=>({append(){}}),getElementById:field,querySelector:s=>field(s.slice(1)),querySelectorAll:selector=>selector==='#invites input'?[...fields.keys()].filter(k=>k.startsWith('invite-')).map(field):[]},
        Option:class {constructor(text,value){this.text=text;this.value=value;}},
        window:{setTimeout:callback=>{expire=callback;},clearTimeout:()=>{expire=undefined;}},
    };
    Object.assign(globalThis,globals);
    t.after(()=>{for(const name of Object.keys(globals))delete globalThis[name];});
    t.mock.method(globalThis,'fetch',(_,init)=>new Promise(resolve=>requests.push({resolve,body:JSON.parse(init.body)})));
    const open=sharedStaffing(()=>monday,()=>0,()=>{});
    open();
    const schedule={monday,expires:Date.now()+60000,revision:0,department:-1,codes:['owner','camp','school','desk','fitness','facilities','security'],rows:[]};
    function reply(data=schedule,status=200){
        requests.shift().resolve({ok:status===200,status,json:async()=>data});
    }
    return {field,requests,schedule,reply,open,expire:()=>expire()};
}

test('expiry during refresh clears the form and ignores the late reply',async t=>{
    const {field,reply,expire}=dialog(t);
    const create=field('room-create').onclick();
    reply();
    await create;
    assert.equal(available(),3);
    assert.equal(field('invite-3').value,'fitness');
    assert.equal(field('invite-4').value,'facilities');
    assert.equal(field('invite-5').value,'security');
    field('department').value='5';
    field('department').onchange();
    assert.deepEqual(field('person').options.map(o=>[o.text,o.value]),[['Cam Harper','1']]);
    assert.deepEqual(field('place').options.map(o=>o.text),['Main entrance','Visitor gate']);
    field('place').value='1';
    field('place').onchange();
    assert.deepEqual(field('person').options.map(o=>[o.text,o.value]),[['Jess Lake','2']]);
    assert(field('start').options.some(o=>o.text==='22:00'));
    field('department').value='3';
    field('department').onchange();
    assert.deepEqual(field('place').options.map(o=>o.text),['Fitness desk','Gym floor']);
    assert.equal(field('day').options.length,40);
    assert(!field('start').options.some(o=>o.text==='22:00'));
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
    assert.equal(field('invite-3').value,'');
    assert.equal(field('invite-4').value,'');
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

test('unverified plans block bookings from both boards until the room refreshes',async t=>{
    const {field,reply,schedule,requests,open}=dialog(t);
    const create=field('room-create').onclick();
    reply();
    await create;
    const cover={type:'addCover',cover:{teacherId:'shared-float-0',roomId:'room-05',date:monday,start:'08:00',end:'12:00'}};
    const place=()=>placeFloat(0,0,monday,'08:00','12:00',1);
    for(const status of [503,200]){
        const check=checkCampPlan();
        reply({...schedule,revision:1},status);
        assert.equal(await check,false);
        const camp=place();
        const school=saveSchool(cover);
        assert.equal(requests.length,0);
        assert.equal(await camp,false);
        assert.equal((await school).ok,false);
        const refresh=field('refresh-room').onclick();
        reply();
        await refresh;
    }
    const afterRefresh=saveSchool(cover);
    assert.equal(requests[0].body.command.book.department,1);
    reply({},409);
    assert.equal((await afterRefresh).ok,false);
    field('room-close').onclick();
    open();
    assert.deepEqual(requests[0].body,{room:'owner'});
    reply({},503);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(await place(),false);
    assert.equal(requests.length,0);
    const fresh=field('refresh-room').onclick();
    reply();
    await fresh;
    const before=checkCampPlan();
    const update=field('refresh-room').onclick();
    requests.reverse();
    reply({...schedule,revision:2});
    await update;
    reply({},503);
    assert.equal(await before,false);
    const booking=place();
    assert.equal(requests[0].body.command.revision,2);
    reply({},409);
    assert.equal(await booking,false);
    assert.equal(available(),0);
    field('room-leave').onclick();
});

test('every shared boundary allows adjacency and refuses overlap or a stale retry',()=>{
    const state={monday,revision:1,expires:100,rows:[{...shift,day:1,start:1,end:3,id:1}]};
    assert.equal(times.length,288);
    for(const department of [0,1,2,3,4]){
        for(const [start,from] of times.entries())for(const [end,to] of times.entries()){
            if(from>=to)continue;
            const book={...shift,department,day:1,place:0,start,end};
            assert.equal(reserve(state,{revision:0,book},1),409);
            const next=reserve(state,{revision:1,book},1);
            if(from<'07:00'||to>'18:00')assert.equal(next,400);
            else if(from<'11:00' && to>'09:00')assert.equal(next,409);
            else assert.equal(next.rows.length,2);
        }
    }
    assert.equal(state.rows.length,1);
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

test('two requests see one serialized schedule, a fresh instance reads it, alarm removes it',async()=>{
    let stored,tail=Promise.resolve();
    const context={blockConcurrencyWhile:run=>tail=tail.then(run),storage:{
        get:async()=>structuredClone(stored),put:async(_,s)=>{stored=structuredClone(s);},
        deleteAll:async()=>{stored=undefined;},setAlarm:async()=>{}
    }};
    let room=new StaffingRoom(context);
    const env={ROOMS:{idFromName:key=>key,get:()=>room}};
    const origin='https://example.invalid';
    const call=(data,source=origin)=>{
        const body=JSON.stringify(data);
        return worker.fetch(new Request(origin+'/api/staffing',{method:'POST',body,
            headers:{'Content-Length':String(body.length),'Content-Type':'application/json',Origin:source}}),env);
    };
    const monday=new Date();
    monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
    const create={create:monday.toISOString().slice(0,10)};
    assert.equal((await call(create,'https://outside.invalid')).status,403);
    const {codes}=await (await call(create)).json();
    assert.equal(codes.length,7);
    const access={room:codes[0]};
    // An active room from before Security keeps all of its original invitations.
    stored.keys.pop();
    const legacy=await (await call(access)).json();
    assert.deepEqual(legacy.codes.slice(0,6),codes.slice(0,6));
    assert.equal(legacy.codes.length,7);
    room=new StaffingRoom(context);
    assert.deepEqual((await (await call(access)).json()).codes,legacy.codes);
    const fitness={room:legacy.codes[4]};
    const outcomes=await Promise.all([0,1].map(department=>call({...access,command:{revision:0,book:{...shift,department}}})));
    assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
    room=new StaffingRoom(context);
    assert.equal((await (await call(access)).json()).rows.length,1);
    const other=stored.rows[0].department===0?2:1;
    const restricted={room:codes[other]};
    const view=await (await call(restricted)).json();
    assert.deepEqual(Object.keys(view.rows[0]).sort(),['day','end','person','start']);
    assert(!view.codes && !view.keys);
    assert.equal((await call({...restricted,command:{revision:1,release:1}})).status,403);
    assert.equal((await call({...restricted,command:{revision:1,book:stored.rows[0]}})).status,403);
    const mixed={revision:1,release:1,book:{...shift,department:other-1}};
    assert.equal((await call({...restricted,command:mixed})).status,400);
    assert.equal(stored.rows.length,1);
    const desk={room:codes[3]};
    const held=await (await call(desk)).json();
    assert.equal(held.department,2);
    assert.deepEqual(Object.keys(held.rows[0]).sort(),['day','end','person','start']);
    assert.equal((await call({...desk,command:{revision:1,release:1}})).status,403);
    assert.equal((await call({...desk,command:{revision:1,book:shift}})).status,403);
    const fitnessView=await (await call(fitness)).json();
    assert.equal(fitnessView.department,3);
    assert(!fitnessView.codes && !fitnessView.keys);
    assert.deepEqual(fitnessView.rows,held.rows);
    const request=command=>call({...fitness,command}).then(response=>response.status);
    assert.equal(await request({revision:1,release:1}),403);
    assert.equal(await request({revision:1,book:shift}),403);
    const book=patch=>request({revision:1,book:{...shift,department:3,...patch}});
    assert.equal(await book({}),409);
    assert.equal(await book({day:40}),400);
    assert.equal(await book({place:2}),400);
    const facilities={room:legacy.codes[5]};
    const facilitiesBook=place=>call({...facilities,command:{revision:1,book:{...shift,department:4,place}}});
    assert.equal((await facilitiesBook(0)).status,409);
    assert.equal((await facilitiesBook(1)).status,400);
    assert.equal((await call({...facilities,command:{revision:1,book:shift}})).status,403);
    const security={room:legacy.codes[6]};
    stored.delegate={key:crypto.randomUUID(),scope:Array(5).fill('edit')};
    const prior={room:codes[0].split('.')[0]+'.'+stored.delegate.key};
    const entrance={...shift,department:5,place:0,person:1,day:1};
    const attempt=(access,patch)=>call({...access,command:{revision:1,book:{...entrance,...patch}}});
    assert.equal((await attempt(security,{person:0})).status,400);
    assert.equal((await attempt(access,{person:2})).status,400);
    assert.equal((await attempt(security,{place:1})).status,400);
    assert.equal((await attempt(facilities,{})).status,403);
    assert.equal((await attempt(prior,{})).status,403);
    const tuesday={...shift,day:1,place:0,person:1};
    const race=await Promise.all([5,4,2,1,0].map(department=>call({room:legacy.codes[department+1],command:{revision:1,book:{...tuesday,department}}})));
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409,409,409,409]);
    assert.equal(stored.rows.length,2);
    room=new StaffingRoom(context);
    const winner=stored.rows[1].department;
    const loser=(winner+1)%3;
    const retry=(revision,start,end)=>call({room:codes[loser+1],command:{revision,book:{...tuesday,department:loser,start,end}}});
    const masked=await (await call({room:codes[loser+1]})).json();
    assert.deepEqual(Object.keys(masked.rows.find(r=>r.day===1)).sort(),['day','end','person','start']);
    const release={revision:2,release:stored.rows[1].id};
    assert.equal((await call({room:codes[loser+1],command:release})).status,403);
    assert.equal((await call({room:legacy.codes[winner+1],command:release})).status,200);
    assert.equal((await retry(2,0,4)).status,409);
    assert.equal((await retry(3,0,4)).status,200);
    assert.equal((await retry(4,3,5)).status,409);
    assert.equal((await retry(4,4,5)).status,200);
    room=new StaffingRoom(context);
    const restored=await (await call(access)).json();
    assert.deepEqual(restored.rows.filter(r=>r.day===1).map(r=>[r.start,r.end]),[[0,4],[4,5]]);
    for(const [revision,day,place] of [[5,0,0],[6,39,1]]){
        assert.equal(await request({revision,book:{...shift,person:1,department:3,day,place}}),200);
    }
    room=new StaffingRoom(context);
    const front=await (await call(desk)).json();
    assert.deepEqual(front.rows.at(-1),{day:39,person:1,start:0,end:4});
    assert.equal((await call({...desk,command:{revision:7,release:7}})).status,403);
    assert.equal(await request({revision:7,release:7}),200);
    const scope=['view','assign','none','edit','none','view'];
    const issue={revision:8,scope};
    assert.equal((await call({...desk,command:issue})).status,403);
    const issued=await call({...access,command:issue});
    assert.equal(issued.status,200);
    const delegated={room:(await issued.json()).invite};
    const scoped=await (await call(delegated)).json();
    assert(!scoped.codes && !scoped.delegate);
    assert(scoped.rows.every(r=>[0,3].includes(r.department)));
    assert(!(await (await call(access)).text()).includes(delegated.room.split('.')[1]));
    assert.equal((await call({...delegated,command:{revision:9,scope}})).status,403);
    assert.equal((await call({...delegated,command:{revision:9,book:shift}})).status,403);
    assert.equal((await call({...delegated,command:{revision:9,book:entrance}})).status,403);
    const assigned=await call({...delegated,command:{revision:9,book:{...shift,person:2,department:1,day:3}}});
    assert.equal(assigned.status,200);
    assert(!(await assigned.json()).rows.some(r=>r.department===1));
    assert.equal((await call({...delegated,command:{revision:10,release:10}})).status,403);
    assert.equal((await call({...access,command:{revision:9,scope}})).status,409);
    assert.equal((await call({...access,command:{revision:10,scope:[]}})).status,400);
    assert.equal((await call({...access,command:{revision:10,scope:scope.map(()=>'none')}})).status,200);
    assert.equal((await call(delegated)).status,403);
    assert.equal((await call({...delegated,command:{revision:11,book:shift}})).status,403);
    await room.alarm();
    assert.equal((await call(access)).status,410);
});

import { release } from '../../scripts/combined-release.mjs';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function preview(t) {
    const root = mkdtempSync(join(tmpdir(), 'combined-'));
    t.after(() => rmSync(root, {recursive:true, force:true}));
    writeFileSync(join(root,'index.html'),'previous');
    const target = {
        revision:'a'.repeat(40), previous:root, destination:join(root,'candidate'),
        origin:'https://kvell-combined.example.workers.dev', account:'b'.repeat(32),
        current:'01234567-89ab-cdef-0123-456789abcdef',
    };
    const next = 'fedcba98-7654-3210-fedc-ba9876543210';
    const events = [], calls = [], reads = [];
    const responses = new Map([['/', 'home'], ['/camp','camp'], ['/front-desk','desk'],
        ['/security/','security'], ['/security/test.wasm','binary']]);
    let active = target.current;
    const io = {
        git: command => command === 'rev-parse' ? target.revision : '',
        build(out) {
            mkdirSync(join(out,'security'), {recursive:true});
            for (const [file, body] of Object.entries({
                '_headers':'rules','security/_headers':'rules','index.html':'home','camp.html':'camp',
                'front-desk.html':'desk','security/index.html':'security','security/test.wasm':'binary',
            })) writeFileSync(join(out,file),body);
        },
        wrangler(...args) {
            calls.push(args);
            if (args[0] === 'deploy') {
                active = next;
                return target.origin + '\nCurrent Version ID: ' + next;
            }
            return JSON.stringify({versions:[{version_id:active, percentage:100}]});
        },
        request(url, options) {
            if (active === target.current) return new Response('previous');
            reads.push([url,options]);
            return new Response(responses.get(new URL(url).pathname));
        },
        pause: () => {}, record: event => events.push(event),
    };
    return {target, io, events, calls, reads, next};
}

test('one deploy waits for two fresh complete sweeps after a stale binary', async t => {
    const {target, io, events, calls, reads, next} = preview(t);
    const request = io.request;
    io.request = (...args) => {
        const response = request(...args);
        return reads.length > 5 && reads.length <= 10 && args[0].endsWith('.wasm') ? new Response('stale') : response;
    };
    await release(target,io);
    assert.deepEqual(calls.filter(([action]) => action === 'deploy'), [['deploy','--assets',target.destination]]);
    assert.deepEqual(events.filter(e => e.total).map(e => e.matches), [5,4,5,5]);
    assert.deepEqual(events.at(-1), {verified:next, revision:target.revision, sweeps:[3,4], files:5});
    assert.equal(reads.length,20);
    for (const [url,options] of reads) {
        assert.equal(new URL(url).origin,target.origin);
        assert.equal(options.redirect,'error');
        assert.equal(options.cache,'no-store');
        assert(options.signal instanceof AbortSignal);
    }
});

test('errors and non-200 bodies cannot open the gate or repeat deployment', async t => {
    const {target,io,calls,events} = preview(t);
    const request = io.request;
    io.request = (...args) => {
        if (args[0].endsWith('/camp')) return new Response('camp',{status:403});
        if (args[0].endsWith('/security/')) throw new Error('timeout');
        return request(...args);
    };
    await assert.rejects(release(target,io), /did not match twice/);
    assert.deepEqual(events.filter(e => e.total).map(e => e.matches), Array(6).fill(3));
    assert.equal(calls.filter(([action]) => action === 'deploy').length,1);
    assert(!events.some(e => e.verified));
});

test('wrong target or stale active release stops before deployment', async t => {
    const {target,io,calls} = preview(t);
    await assert.rejects(release({...target,origin:target.origin + '/other'},io), /origin/);
    await assert.rejects(release({...target,revision:'b'.repeat(40)},io), /revision/);
    await assert.rejects(release({...target,current:'11111111-1111-1111-1111-111111111111'},io), /active/);
    assert.deepEqual(calls,[['deployments','status','--json']]);
});

test('previous site mismatch prevents the write even with valid deployment status', async t => {
    const {target,io,calls} = preview(t);
    io.request = () => new Response('different site');
    await assert.rejects(release(target,io), /Previous build/);
    assert.deepEqual(calls,[['deployments','status','--json']]);
});

test('unexpected Wrangler receipt blocks all post-deploy reads', async t => {
    const {target,io,reads} = preview(t);
    const command = io.wrangler;
    io.wrangler = (...args) => command(...args).replace(target.origin, 'https://other.example.workers.dev');
    await assert.rejects(release(target,io), /Unconfirmed deployment/);
    assert.equal(reads.length,0);
});

test('overnight busy time follows calendar dates and hides the destination',async t=>{
    const {field,reply,schedule}=dialog(t);
    const create=field('room-create').onclick();
    const gate={day:0,start:times.indexOf('22:00'),end:times.indexOf('09:00'),person:2};
    reply({...schedule,rows:[gate,{...gate,day:4}]});
    await create;
    const free=(team,date,start)=>poolDay(team,date,start,'10:00').staff.some(p=>p.personName==='Jess Lake');
    assert(!free(0,'2027-01-05','08:00'));
    assert(free(0,'2027-01-05','09:00'));
    assert(!free(2,'2027-01-09','08:00'));
    assert(free(2,'2027-01-09','09:00'));
    assert(free(0,'2027-01-11','08:00'));
    const school=projectSchool({}).notHere.find(r=>r.date==='2027-01-05');
    assert.equal(school.end,'09:00');
    assert(!('department' in school));
    const refresh=field('refresh-room').onclick();
    reply({...schedule,rows:[{...gate,department:5,place:1,id:1}]});
    await refresh;
    const full=poolDay(5,monday,'22:00','33:00');
    assert.equal(full.staff.find(p=>p.personName==='Jess Lake').group,2);
    const weekly=poolWeek(0,monday,['2027-01-05'],[],'08:00','10:00');
    assert.match(weekly.windows[0].staff[2].windows[0],/9:00/);
    assert.match(weekly.shifts[0].hours,/next day/);
    field("room-leave").onclick();
});
