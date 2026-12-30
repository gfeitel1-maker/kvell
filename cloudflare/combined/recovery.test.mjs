import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { departmentRequest, sqliteDepartment } from './storage.ts';

const first = '2026-12-28';
const initial = {revision:1, value:{
    version:1, department:'camp', first, camp:'Test', start:'08:30', end:'16:30', breaks:0,
    units:['North'], groups:[{name:'Oak',unit:0},{name:'Pine',unit:0}], staff:[{name:'Lee',role:'Counselor'}],
    commands:[], log:[], requests:[], absenceDetails:[], approvals:[], dutyLog:[], messages:[], conversations:[]
}};
const move = (revision,target) => ({revision,assignment:{person:0,target,date:first}});

async function installation(path,module,serve=departmentRequest) {
    const sessions = new Map();
    const owner = randomUUID();
    const directors = [randomUUID(),randomUUID()];
    directors.forEach((key,i) => sessions.set('session='+key,'Director '+(i+1)));
    const controls = { beforeCommit:async()=>{}, loseReply:false };
    // A synchronous SQLite lock wait would block the first writer's commit
    // continuation on this event loop. Queue transactions after both reads.
    let writer = Promise.resolve();
    const server = createServer(async (req,res) => {
        const db = new DatabaseSync(path);
        try {
            const body = [];
            for await (const chunk of req) body.push(chunk);
            const request = new Request(origin+req.url,{
                method:req.method, headers:req.headers, body:body.length ? Buffer.concat(body) : undefined
            });
            const key = req.headers.cookie;
            const result = await serve(request,async id => {
                if (id !== 'camp') return null;
                const store = sqliteDepartment(db,id);
                if (key === 'session='+owner) return store;
                const actor = sessions.get(key);
                if (!actor) return null;
                return {
                    kind:'assign-group', actor, load:store.load,
                    allows:async action => action.person===0 && action.date===first,
                    seed(){
                        const raw = new WebAssembly.Instance(module).exports;
                        for (const op of [1,1,2]) assert.equal(raw.change(op,0,0,0),0);
                        return raw;
                    },
                    async commitIfAvailable(action,expected,value){
                        await controls.beforeCommit();
                        const result = writer.then(async()=>{
                            db.exec('BEGIN IMMEDIATE');
                            try {
                                const saved = sessions.get(key)===actor &&
                                    !db.prepare('SELECT 1 FROM busy WHERE person=? AND day=?').get(action.person,action.date) &&
                                    await store.commit(expected,value);
                                db.exec('COMMIT');
                                return saved;
                            } catch (error) {
                                db.exec('ROLLBACK');
                                throw error;
                            }
                        });
                        writer = result.catch(()=>{});
                        return result;
                    }
                };
            });
            if (controls.loseReply && result.status===200) {
                controls.loseReply = false;
                res.destroy();
                return;
            }
            res.writeHead(result.status,Object.fromEntries(result.headers));
            res.end(await result.text());
        } finally {
            db.close();
        }
    });
    const sql = statement => {
        const db = new DatabaseSync(path);
        try { db.exec(statement); } finally { db.close(); }
    };
    sql('CREATE TABLE IF NOT EXISTS busy (person INTEGER, day TEXT)');
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin = 'http://127.0.0.1:'+server.address().port;
    const call = (key,body,id='camp') => fetch(origin+'/api/kvell/v1/departments/'+id,{
        redirect:'error', signal:AbortSignal.timeout(5000),
        headers:{Origin:origin,'Content-Type':'application/json',Cookie:'session='+key},
        ...(body ? {method:'PUT',body:JSON.stringify(body)} : {})
    });
    return {
        owner,directors,controls,call,sql,
        revoke:key=>sessions.delete('session='+key),
        read:async()=>{
            const result = await call(owner);
            assert.equal(result.status,200);
            assert.equal(result.headers.get('cache-control'),'no-store');
            return result.json();
        },
        close:async()=>{
            const closed = once(server,'close');
            server.close();
            server.closeAllConnections();
            await closed;
        }
    };
}

export function recoveryTests(module) {
    test('a restored host gates delegated assignments without upgrading director access', async t=>{
        const { recoveryHost } = await import('./recovery.ts');
        const dir = mkdtempSync(join(tmpdir(),'kvell-grants-'));
        const control = new DatabaseSync(':memory:');
        const gate = recoveryHost(control,'restore');
        let session = 'previous';
        const server = await installation(join(dir,'camp.db'),module,
            (req,authorize)=>gate.serve(req,session,authorize));
        t.after(async()=>{
            await server.close();
            control.close();
            rmSync(dir,{recursive:true,force:true});
        });
        const {call,owner,directors:[director]} = server;
        const actor = {run:'restore',owner:true};
        assert.ok(gate.start(actor,[]));
        assert.equal((await call(director,move(2,1))).status,403);
        assert.ok(gate.verifyEmpty({run:'restore',reviewer:true}));
        session = gate.reopen(actor);
        assert.equal((await call(owner,initial)).status,200);
        assert.equal((await call(director)).status,403);
        assert.equal((await call(director,move(2,1))).status,200);
        assert.equal((await server.read()).revision,2);
        assert.ok(await gate.retire(actor));
        assert.equal((await call(director,move(3,2))).status,403);
    });

    test('authenticated directors compete, recover a dropped reply and restore Camp on a separate host', async t => {
        const dir = mkdtempSync(join(tmpdir(),'kvell-recovery-'));
        const path = join(dir,'camp.db');
        const backup = join(dir,'restored.db');
        let host;
        t.after(async()=>{
            await host?.close();
            rmSync(dir,{recursive:true,force:true});
        });
        host = await installation(path,module);
        const {owner,directors,call,controls} = host;
        assert.equal((await call(owner,initial)).status,200);
        const moves = [move(2,1),move(2,2)];
        assert.equal((await call(randomUUID(),moves[0])).status,403);
        assert.equal((await call(directors[0])).status,403);
        assert.equal((await call(directors[0],moves[0],'security')).status,403);
        assert.equal((await call(directors[0],{...initial,revision:2})).status,403);
        assert.equal((await call(directors[0],{...moves[0],actor:'Owner'})).status,400);
        assert.deepEqual(await host.read(),initial);

        const both = Promise.withResolvers();
        let arrived = 0;
        controls.beforeCommit = async()=>{
            if (++arrived===2) both.resolve();
            await both.promise;
        };
        const replies = await Promise.all(directors.map((key,i)=>call(key,moves[i])));
        assert.equal(arrived,2);
        assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
        const winner = replies.findIndex(r=>r.ok);
        const loser = 1-winner;
        assert.deepEqual(await replies[winner].json(),{revision:2});
        const saved = await host.read();
        assert.equal(saved.revision,2);
        assert.deepEqual(saved.value.commands,[['change',3,0,winner+1,0]]);
        assert.deepEqual(saved.value.log.map(e=>e.by),['Director '+(winner+1)]);
        assert.equal((await call(directors[loser],moves[loser])).status,409);

        const retry = move(saved.revision+1,loser+1);
        controls.beforeCommit = async()=>host.revoke(directors[winner]);
        assert.equal((await call(directors[winner],retry)).status,409);
        assert.equal((await call(directors[winner],retry)).status,403);
        controls.beforeCommit = async()=>host.sql("INSERT INTO busy VALUES (0,'2026-12-28')");
        assert.equal((await call(directors[loser],retry)).status,409);
        assert.deepEqual(await host.read(),saved);
        host.sql('DELETE FROM busy');
        controls.beforeCommit = async()=>{};
        controls.loseReply = true;
        await assert.rejects(call(directors[loser],retry),{name:'TypeError'});
        assert.equal(controls.loseReply,false);
        await host.close();
        host = undefined;
        copyFileSync(path,backup);

        host = await installation(path,module);
        assert.equal((await host.call(owner)).status,403);
        assert.equal((await host.call(directors[loser],retry)).status,403);
        assert.equal((await host.call(host.directors[loser],retry)).status,409);
        const recovered = await host.read();
        assert.equal(recovered.revision,3);
        assert.deepEqual(recovered.value.commands,[...saved.value.commands,['change',3,0,loser+1,0]]);
        assert.deepEqual(recovered.value.log.map(e=>e.by),['Director '+(loser+1),'Director '+(winner+1)]);
        assert.deepEqual(recovered.value.conversations,saved.value.conversations);
        const restored = await installation(backup,module);
        try {
            assert.equal((await restored.call(host.owner)).status,403);
            assert.deepEqual(await restored.read(),recovered);
            assert.equal((await restored.call(restored.directors[0],move(4,winner+1))).status,200);
            assert.equal((await restored.read()).revision,4);
            assert.deepEqual(await host.read(),recovered);
        } finally {
            await restored.close();
        }
    });
}

const origin = 'https://example.test';
function request(id, body) {
    return new Request(origin+'/api/kvell/v1/departments/'+id, body && {
        method:'PUT', headers:{Origin:origin,'Content-Type':'application/json'}, body:JSON.stringify(body)
    });
}

test('restored installation starts closed even to a valid owner', async t=>{
    const db = new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const authorize = async id=>sqliteDepartment(db,id);
    const { recoveryHost } = await import('./recovery.ts');
    const host = recoveryHost(db,'restore-1');
    for (const id of ['camp','eclc','front-desk','security','fitness','facilities']) {
        assert.equal((await host.serve(request(id),'restore-1',authorize)).status,403);
        assert.equal((await host.serve(request(id,initial),'restore-1',authorize)).status,403);
    }
});

test('restricted link review resumes after interruption and needs a separate owner release', async t=>{
    const { recoveryHost } = await import('./recovery.ts');
    const dir = mkdtempSync(join(tmpdir(),'kvell-links-'));
    const path = join(dir,'control.sqlite');
    const data = new DatabaseSync(':memory:');
    let control = new DatabaseSync(path);
    t.after(()=>{ control.close(); data.close(); rmSync(dir,{recursive:true,force:true}); });
    const authorize = async id=>sqliteDepartment(data,id);
    const owner = {run:'copy',owner:true};
    const reviewer = {run:'copy',reviewer:true};
    let host = recoveryHost(control,'copy');
    const read = session=>host.serve(request('camp'),session,authorize);
    assert.equal(await host.start(reviewer,['job-A','job-B']),false);
    assert.equal(await host.start(owner,['job-A','job-B']),true);
    assert.equal(await host.start(owner,[]),false);
    assert.equal(await host.pending(owner),null);
    assert.equal(await host.confirm(owner,'job-A'),false);
    assert.equal(await host.confirm(reviewer,'Lee'),false);
    assert.equal(await host.confirm(reviewer,'job-A'),true);
    control.close();
    control = new DatabaseSync(path);
    host = recoveryHost(control,'copy');
    assert.deepEqual(await host.pending(reviewer),['job-B']);
    assert.equal(await host.reopen(owner),null);
    assert.equal(await host.confirm({...reviewer,run:'old'},'job-B'),false);
    assert.equal(await host.confirm(reviewer,'job-B'),true);
    assert.equal(await host.reopen(reviewer),null);
    assert.equal((await read('copy')).status,403);
    const session = await host.reopen(owner);
    assert.ok(session);
    assert.equal(await host.reopen(owner),null);
    assert.equal((await read('old')).status,403);
    assert.equal((await host.serve(request('camp',initial),session,authorize)).status,200);
    assert.deepEqual(await (await read(session)).json(),initial);
    assert.equal((await host.serve(request('camp'),session,async()=>null)).status,403);
    assert.equal((await recoveryHost(control,'new-copy').serve(request('camp'),session,authorize)).status,403);
});

test('retirement blocks paused authorization and fences queued requests before a new restore', async t=>{
    const { recoveryHost } = await import('./recovery.ts');
    const db = new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const host = recoveryHost(db,'one');
    const owner = {run:'one',owner:true};
    const authorize = async id=>sqliteDepartment(db,id);
    assert.ok(host.start(owner,['inventory']));
    assert.ok(host.confirm({run:'one',reviewer:true},'inventory'));
    const session = host.reopen(owner);
    assert.equal(host.active(owner),session);
    assert.equal((await host.serve(request('camp',initial),session,authorize)).status,200);
    const entered = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const save = host.serve(request('camp',{...initial,revision:2}),session,async id=>{
        entered.resolve();
        await finish.promise;
        return authorize(id);
    });
    await entered.promise;
    const stop = host.retire(owner);
    const late = host.serve(request('camp',{...initial,revision:2}),session,authorize);
    finish.resolve();
    assert.equal((await save).status,403);
    assert.ok(await stop);
    assert.equal((await late).status,403);
    assert.equal(host.active(owner),null);
    assert.equal((await host.serve(request('camp'),session,authorize)).status,403);
    const copy = new DatabaseSync(':memory:');
    t.after(()=>copy.close());
    const next = recoveryHost(copy,'two');
    const second = {...owner,run:'two'};
    assert.ok(next.start(second,['inventory']));
    assert.ok(next.confirm({run:'two',reviewer:true},'inventory'));
    const fresh = next.reopen(second);
    assert.equal((await next.serve(request('camp',{...initial,revision:2}),session,authorize)).status,403);
    assert.deepEqual(await (await next.serve(request('camp'),fresh,authorize)).json(),initial);
});

test('even a verified empty inventory requires restricted review before release', async t=>{
    const { recoveryHost } = await import('./recovery.ts');
    const db = new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const host = recoveryHost(db,'empty');
    const owner = {run:'empty',owner:true};
    assert.ok(host.start(owner,[]));
    assert.equal(host.reopen(owner),null);
    assert.equal(host.verifyEmpty(owner),false);
    assert.ok(host.verifyEmpty({run:'empty',reviewer:true}));
    assert.ok(host.reopen(owner));
});

test('every interrupted subset of link confirmations stays closed until the last review', async t=>{
    const {recoveryHost}=await import('./recovery.ts');
    const inventory=['job-A','job-B','job-C','job-D'];
    for(let mask=0;mask<16;mask++){
        const db=new DatabaseSync(':memory:');
        t.after(()=>db.close());
        const run='restore-'+mask, owner={run,owner:true}, reviewer={run,reviewer:true};
        const host=recoveryHost(db,run);
        assert.ok(host.start(owner,inventory));
        const pending=inventory.filter((_,i)=>!(mask & (1<<i)));
        for(const id of inventory)if(!pending.includes(id))assert.ok(host.confirm(reviewer,id));
        const resumed=recoveryHost(db,run);
        assert.deepEqual(resumed.pending(reviewer),pending);
        assert.equal(resumed.verifyEmpty(reviewer),false);
        for(const id of pending){
            assert.equal(resumed.confirm({...reviewer,run:'previous'},id),false);
            assert.equal(resumed.reopen(owner),null);
            assert.ok(resumed.confirm(reviewer,id));
            assert.equal(resumed.confirm(reviewer,id),false);
        }
        assert.ok(resumed.reopen(owner));
        assert.equal(host.reopen(owner),null);
    }
});
