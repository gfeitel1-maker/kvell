import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {sqliteOrganization} from './organization.ts';
import {supervision} from './supervision.ts';

const date='2026-12-30';
const directory={departments:['camp','eclc','fitness','security'],people:[{id:'p',name:'Sam'},{id:'q',name:'Sam'}]};
const entry=(department,access)=>({department,access,positions:['Director'],person:'p'});
const schedule={heading:'Camp',date,rows:[{label:'Maples',names:['Robin']}]};

async function start(t){
    const db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const store=sqliteOrganization(db);
    await store.commit(0,[entry('camp','edit'),entry('eclc','view'),entry('fitness','assign'),
        entry('security','none'),{...entry('security','edit'),person:'q'}],'owner');
    return {store,viewer:supervision(directory,store,'p')};
}

test('supervisors see only schedule fields for readable departments',async t=>{
    const {viewer}=await start(t);
    const result=await viewer.schedules(date,async department=>{
        if(department==='camp')return {...schedule,notes:'private',rows:[{...schedule.rows[0],email:'private'}]};
        if(department==='eclc')return {heading:'School',date,rows:[]};
        throw new Error('Unauthorized schedule requested');
    });
    assert.deepEqual(result,{revision:1,schedules:[
        {department:'camp',schedule},{department:'eclc',schedule:{heading:'School',date,rows:[]}}
    ]});
});

test('revocation during a read discards the whole response and refresh drops removed departments',async t=>{
    const {store,viewer}=await start(t);
    const pending=await viewer.schedules(date,async department=>{
        if(department==='camp')await store.commit(1,[],'owner');
        return schedule;
    });
    assert.equal(pending,null);
    assert.deepEqual(await viewer.schedules(date,async()=>schedule),{revision:2,schedules:[]});
});

test('a missing schedule or wrong date never substitutes stale assignments',async t=>{
    const {viewer}=await start(t);
    assert.equal(await viewer.schedules(date,async()=>null),null);
    assert.equal(await viewer.schedules(date,async()=>({...schedule,date:'2026-12-29'})),null);
});

test('assign and edit permit guarded writes while view, positions and other identities grant nothing',async t=>{
    const {store,viewer}=await start(t);
    const deny=async()=>assert.fail('Unauthorized save');
    for(const department of ['eclc','security','unknown'])assert.equal(await viewer.assign(department,1,deny),403);
    for(const department of ['fitness','camp']){
        assert.equal(await viewer.assign(department,1,async revision=>revision===1),200);
        assert.equal(await viewer.assign(department,1,async()=>false),409);
    }
    await store.commit(1,[entry('camp','view')],'owner');
    assert.equal(await viewer.assign('camp',1,deny),409);
    assert.equal(await viewer.assign('camp',2,deny),403);
});

test('duplicate grants fail closed and a revoked in-flight booking cannot commit',async t=>{
    const {store,viewer}=await start(t);
    assert.equal(await viewer.assign('camp',1,async expected=>{
        await store.commit(1,[entry('camp','edit'),entry('camp','assign')],'owner');
        return (await store.load()).revision===expected;
    }),409);
    assert.deepEqual(await viewer.schedules(date,async()=>schedule),{revision:2,schedules:[]});
    assert.equal(await viewer.assign('camp',2,async()=>true),403);
});
