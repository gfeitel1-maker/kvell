import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {checkRuns} from './department-check.mjs';

test('a department needs its own executed passing regression',()=>{
    const proof='cloudflare/combined/example.test.mjs';
    const record={pool:['post scheduling','swim clearance',proof,'Pool only']};
    const pass={type:'test:pass',data:{name:'Pool only for cleared jobs',file:resolve(proof)}};
    checkRuns(record,[pass]);
    for(const value of [{skip:true},{todo:true},{file:resolve('other.test.mjs')},{name:'Other Pool only'}])
        assert.throws(()=>checkRuns(record,[{...pass,data:{...pass.data,...value}}]),/pool/);
    for(const type of ['test:start','test:fail','test:diagnostic'])
        assert.throws(()=>checkRuns(record,[{...pass,type}]),/pool/);
    assert.throws(()=>checkRuns(record,[]),/pool/);
});
