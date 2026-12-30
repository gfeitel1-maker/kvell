import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {checkRuns} from './department-check.mjs';

const proof='cloudflare/combined/example.test.mjs';
const record={pool:['post scheduling','swim clearance',proof,['Pool room','Pool program']]};
const pass=(name,extras={})=>({type:'test:pass',data:{name,file:resolve(proof),details:{type:'test'},...extras}});
const room=pass('Pool room');
const program=pass('Pool program');

test('both registered regressions must execute exactly once',()=>{
    for(const events of [[],[room],[room,room],[room,program,program],[room,pass('Pool program backup')]])
        assert.throws(()=>checkRuns(record,events),/pool/);
    checkRuns(record,[program,room]);
});

test('a skipped program, suite or wrong file cannot use the room result',()=>{
    for(const value of [{skip:true},{todo:true},{skip:''},{todo:''},{details:{type:'suite'}},{file:resolve('other.test.mjs')}])
        assert.throws(()=>checkRuns(record,[room,pass('Pool program',value)]),/pool/);
    for(const type of ['test:start','test:fail','test:diagnostic'])
        assert.throws(()=>checkRuns(record,[room,{...program,type}]),/pool/);
    checkRuns(record,[room,program]);
});
