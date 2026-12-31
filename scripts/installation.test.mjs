import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

async function exercise(directory,run,step) {
    const {DatabaseSync} = await import('node:sqlite');
    const {recoveryHost} = await import('../cloudflare/combined/recovery.ts');
    const {sqliteDepartment} = await import('../cloudflare/combined/storage.ts');
    const {join:path} = await import('node:path');
    assert.ok(['camp','restore'].includes(run));
    assert.ok(['begin','open','restart','unchanged'].includes(step));
    const control = new DatabaseSync(path(directory,run+'.control'));
    const db = new DatabaseSync(path(directory,run+'.data'));
    const gate = recoveryHost(control,run);
    const owner = {run,owner:true};
    const reviewer = {run,reviewer:true};
    const call = (session,body) => gate.serve(new Request('https://local.invalid/api/kvell/v1/departments/camp',
        body ? {method:'PUT',headers:{Origin:'https://local.invalid','Content-Type':'application/json'},body:JSON.stringify(body)} : {}),
        session,async id=>sqliteDepartment(db,id));
    const value = {version:1,department:'camp',first:'2026-12-28',camp:'Test',start:'08:30',end:'16:30',breaks:0,
        units:['North'],groups:[{name:'Oak',unit:0}],staff:[{name:'Lee',role:'Counselor'}],
        commands:[],log:[],requests:[],absenceDetails:[],approvals:[],dutyLog:[],messages:[],conversations:[]};
    const doc = {revision:1,value};
    try {
        if (step==='begin') {
            assert.ok(gate.start(owner,[]));
            assert.equal(gate.reopen(owner),null);
            assert.equal((await call('old',doc)).status,403);
            assert.ok(gate.verifyEmpty(reviewer));
            return;
        }
        if (step==='open') {
            assert.equal(gate.active(owner),null);
            assert.equal((await call('old')).status,403);
            assert.ok(gate.reopen(owner));
        }
        const session=gate.active(owner);
        assert.ok(session);
        if (step==='open' && run==='camp') assert.equal((await call(session,doc)).status,200);
        assert.deepEqual(await (await call(session)).json(),doc);
        assert.equal((await call(session,doc)).status,409);
        if (run==='restore') assert.equal((await call(session,{revision:2,value:{...value,camp:'Restored'}})).status,200);
    } finally { db.close(); control.close(); }
}

if (process.argv[2] === 'drill') {
    await exercise(...process.argv.slice(3));
} else {
    const guide = readFileSync('OWNER.md','utf8');
    const record = JSON.parse(guide.split('```json\n')[1].split('\n```')[0]);
    const run = input => spawnSync(process.execPath, ['scripts/installation.mjs'], {input: JSON.stringify(input), encoding:'utf8'});
    test('owner record distinguishes a saved installation from a demo', () => {
        const result = run(record);
        assert.equal(result.status,0,result.stderr);
        assert.match(result.stdout,/--install camp\b/);
        assert.match(run({...record,seasons:{camp:{first:'2027-06-02',weeks:3}}}).stdout,/--record/);
        for(const s of [{camp:{first:'2027-02-30',weeks:2}},{camp:{first:'2027-01-01',weeks:0}},
            {security:{first:'2027-01-01',weeks:2}},{camp:{first:'2027-01-01',weeks:9}}]){
            assert.equal(run({...record,seasons:s}).status,1);
        }
        const preview = run({...record,mode:'preview',storage:'temporary'});
        assert.equal(preview.status,0);
        assert.match(preview.stdout,/--only camp\b/);
        for (const edit of [{storage:'temporary'},{departments:[]},{departments:['camp','camp']},
            {departments:['missing']},{version:2},{capabilities:[]},{capabilities:['editor','editor']},{token:'private-marker'},{history:[]},
            {mode:'preview'},{target:'../other'},{history:[{revision:'invalid'}]}]) {
            const bad=run({...record,...edit});
            assert.equal(bad.status,1);
            assert.doesNotMatch(bad.stderr+bad.stdout,/private-marker/);
        }
    });

    test('ambiguous declarations and invented access are refused', () => {
        for (const bad of [
            '{"departments":["fitness"],'+JSON.stringify(record).slice(1),
            JSON.stringify(record).replace('"action":','"act\\u0069on":"verify","action":'),
            JSON.stringify({...record, capabilities:['unlimited-admin']})
        ]) {
            const result=spawnSync(process.execPath,['scripts/installation.mjs'],{input:bad});
            assert.equal(result.status,1);
        }
    });

    test('Camp persists across processes and a restored copy needs its own release', async t => {
        const {mkdtempSync,copyFileSync,rmSync} = await import('node:fs');
        const {join} = await import('node:path');
        const {tmpdir} = await import('node:os');
        const dir = mkdtempSync(join(tmpdir(),'owner-drill-'));
        t.after(()=>rmSync(dir,{recursive:true,force:true}));
        const drive=(run,step)=>{
            const result=spawnSync(process.execPath,['scripts/installation.test.mjs','drill',dir,run,step],{encoding:'utf8'});
            assert.equal(result.status,0,result.stderr);
        };
        drive('camp','begin');
        drive('camp','open');
        drive('camp','restart');
        copyFileSync(join(dir,'camp.data'),join(dir,'restore.data'));
        drive('restore','begin');
        drive('restore','open');
        drive('camp','unchanged');
    });
}
