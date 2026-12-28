import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { StaffingRoom } from './worker.ts';
const shift={day:0,person:0,start:0,end:4,department:0,place:1};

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
    assert.equal(codes.length,4);
    const access={room:codes[0]};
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
    const tuesday={...shift,day:1};
    const race=await Promise.all([2,1,0].map(department=>call({room:codes[department+1],command:{revision:1,book:{...tuesday,department}}})));
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409,409]);
    assert.equal(stored.rows.length,2);
    room=new StaffingRoom(context);
    const winner=stored.rows[1].department;
    const loser=(winner+1)%3;
    const retry=(revision,start,end)=>call({room:codes[loser+1],command:{revision,book:{...tuesday,department:loser,start,end}}});
    const masked=await (await call({room:codes[loser+1]})).json();
    assert.deepEqual(Object.keys(masked.rows.find(r=>r.day===1)).sort(),['day','end','person','start']);
    const release={revision:2,release:stored.rows[1].id};
    assert.equal((await call({room:codes[loser+1],command:release})).status,403);
    assert.equal((await call({room:codes[winner+1],command:release})).status,200);
    assert.equal((await retry(2,0,4)).status,409);
    assert.equal((await retry(3,0,4)).status,200);
    assert.equal((await retry(4,3,5)).status,409);
    assert.equal((await retry(4,4,5)).status,200);
    room=new StaffingRoom(context);
    const restored=await (await call(access)).json();
    assert.deepEqual(restored.rows.filter(r=>r.day===1).map(r=>[r.start,r.end]),[[0,4],[4,5]]);
    await room.alarm();
    assert.equal((await call(access)).status,410);
});
