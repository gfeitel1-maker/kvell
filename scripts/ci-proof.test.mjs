import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reusableRun } from './ci-proof.mjs';

const repo = 'owner/kvell';
const sha = '1'.repeat(40);
const tree = '2'.repeat(40);
const before = '3'.repeat(40);
const head = '4'.repeat(40);
const merge = '5'.repeat(40);
const now = Date.parse('2026-12-29T17:30:00Z');
const request = {repo, sha, tree, before, now};
const names = ['Verify merged tree', 'Lint, tests and build', 'Rust engine', 'Screens (1 of 2)', 'Screens (2 of 2)', 'Words on a strange sheet', 'Screen check'];
const origin = {full_name:repo};
const pr = {number:9, merged_at:'2026-12-29T17:28:00Z', merge_commit_sha:sha, head:{sha:head, repo:origin}, base:{ref:'main', repo:origin}};
const run = {id:21, run_attempt:1, path:'.github/workflows/ci.yml', status:'completed', conclusion:'success', event:'pull_request',
    head_sha:head, head_repository:origin, display_title:'CI ' + merge, created_at:'2026-12-29T16:00:00Z', updated_at:'2026-12-29T16:09:00Z',
    pull_requests:[{number:9, head:{sha:head}, base:{sha:before, ref:'main'}}]};
const proof = {
    ['commits/' + sha + '/pulls']:[pr],
    ['actions/workflows/ci.yml/runs?event=pull_request&head_sha=' + head]:{workflow_runs:[run]},
    ['git/commits/' + merge]:{sha:merge, tree:{sha:tree}, parents:[{sha:before},{sha:head}]},
    'actions/runs/21/attempts/1/jobs':{total_count:7, jobs:names.map(name=>({name, conclusion:'success'}))}
};
const check = (change, input = request) => {
    const answers = structuredClone(proof);
    change(answers['commits/' + sha + '/pulls'][0], answers['actions/workflows/ci.yml/runs?event=pull_request&head_sha=' + head].workflow_runs[0], answers['git/commits/' + merge], answers['actions/runs/21/attempts/1/jobs']);
    return reusableRun(input, async key=>answers[key]);
};

test('only a successful PR testing the exact merged tree qualifies', async () => {
    assert.equal(await check(()=>{}),21);
    for (const mutate of [
        p=>p.merged_at=null, p=>p.merge_commit_sha=before, p=>p.base.ref='other', p=>p.head.repo={full_name:'fork/kvell'},
        (p,r)=>r.event='workflow_dispatch', (p,r)=>r.path='other.yml', (p,r)=>r.conclusion='failure',
        (p,r)=>r.head_sha=tree, (p,r)=>r.pull_requests=[], (p,r)=>r.pull_requests[0].number++,
        (p,r)=>r.display_title='CI not-a-commit', (p,r)=>r.created_at='2026-12-27T18:00:00Z',
        (p,r)=>r.updated_at='2026-12-29T17:29:00Z', (p,r,m)=>m.tree.sha=head,
        (p,r,m)=>m.parents.reverse(), (p,r,m)=>m.parents[0].sha=tree, (p,r,m)=>m.parents[1].sha=tree,
        (p,r,m,j)=>j.jobs.pop(), (p,r,m,j)=>j.jobs[0].name='Rust engine', (p,r,m,j)=>j.jobs[4].conclusion='skipped'
    ]) assert.equal(await check(mutate),null,String(mutate));
    assert.equal(await reusableRun(request,()=>{throw Error('unavailable');}),null);
    assert.equal(await reusableRun(request,async()=>({})),null);
    assert.equal(await check((_p,r)=>r.run_attempt=2),null);
    assert.equal(await check((_p,r)=>r.pull_requests[0].base.ref='other'),null);
    assert.equal(await check((_p,r)=>r.pull_requests.push({})),null);
    assert.equal(await check((_p,_r,_m,j)=>j.total_count++),null);
});

test('PRs always run all jobs and the main fast path needs positive proof', () => {
    const ci = readFileSync('.github/workflows/ci.yml','utf8');
    assert.match(ci,/run-name: CI \$\{\{ github.sha \}\}/);
    assert.equal(ci.match(/needs: proof/g)?.length,4);
    assert.equal(ci.match(/if: always\(\) && !cancelled\(\) && \(github.event_name != 'push' \|\| needs.proof.result != 'success' \|\| needs.proof.outputs.reuse != 'true'\)/g)?.length,4);
    assert.match(ci,/if: matrix.part == 2\s+run: npx sfdx-lwc-jest .*wordsFit/);
    assert.doesNotMatch(ci,/run: npm run -s windows:build/);
    assert.ok(ci.indexOf('run: npm run -s build:all') < ci.indexOf('windows/server.test.mjs'));
    assert.match(ci,/github.event_name == 'push' && needs.proof.result == 'success' && needs.proof.outputs.reuse == 'true'/);
    assert.doesNotMatch(ci,/workflow_dispatch|: write/);
});

test('the standalone preview produces evidence without accepting changes or passing a required job', () => {
    const preview = readFileSync('.github/workflows/screen-preview.yml','utf8');
    assert.match(preview,/on:\n {2}workflow_dispatch:\npermissions:\n {2}contents: read/);
    assert.match(preview,/runs-on: ubuntu-26\.04/);
    assert.match(preview,/run: bash scripts\/ci-chrome.sh/);
    assert.match(preview,/test ! -e .screen-check\/report.txt/);
    assert.match(preview,/git rev-parse HEAD > .screen-check\/commit.txt/);
    assert.match(preview,/if-no-files-found: error/);
    assert.doesNotMatch(preview,/--accept|: write|name: Screen check|pull_request|git push/);
});

test('an empty run association requires independent confirmation from the tested head', async () => {
    const runKey='actions/workflows/ci.yml/runs?event=pull_request&head_sha='+head;
    const association={...pr,created_at:'2026-12-29T15:55:00Z',head:{...pr.head,ref:'review'},base:{...pr.base,sha:before}};
    const attempt=async (matches,original=association)=>reusableRun(request,async key=>{
        if(key==='commits/'+sha+'/pulls')return [original];
        if(key===runKey)return {workflow_runs:[{...run,pull_requests:[],head_branch:'review'}]};
        if(key==='commits/'+head+'/pulls')return matches;
        return proof[key];
    });
    assert.equal(await attempt([association]),21);
    const late={...association,created_at:'2026-12-29T17:00:00Z'};
    assert.equal(await attempt([late],late),null);
    assert.equal(await attempt([association],{...association,base:{...association.base,sha:tree}}),null);
    assert.equal(await attempt([association],{...association,head:{...association.head,ref:'other'}}),null);
    for(const matches of [[],[association,association],...[
        {number:10},{merge_commit_sha:head},{merged_at:null},
        {head:{...association.head,ref:'another'}},{head:{...association.head,sha:sha}},
        {head:{...association.head,repo:{full_name:'other/repo'}}},
        {base:{...association.base,sha:head}},{base:{...association.base,ref:'other'}},
        {base:{...association.base,repo:{full_name:'other/repo'}}}
    ].map(change=>[{...association,...change}])])assert.equal(await attempt(matches),null);
});
