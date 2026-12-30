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

async function installation(path,module) {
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
            const result = await departmentRequest(request,async id => {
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
