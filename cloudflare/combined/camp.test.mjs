import { JSDOM } from 'jsdom';
import { staffSummary } from './staffSummary.ts';
import { actionGrantTests } from './action-grants.test.mjs';
import './inboundStaffing.test.mjs';
import { publish } from './build.mjs';
import { editions, selection } from './editions.ts';
import { recoveryTests } from './recovery.test.mjs';
import './calendar.test.mjs';
import './readiness.test.mjs';
// Run with node --test cloudflare/combined/camp.test.mjs from the repository root.
// Test the actual WebAssembly exports including refused commands with no UI present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const temp = mkdtempSync(join(tmpdir(), 'kvell-camp-'));
function compile() {
    try {
        const path = join(temp, 'camp.wasm');
        execFileSync(
            'rustc',
            [
                '--edition',
                '2024',
                '--crate-type',
                'cdylib',
                '--target',
                'wasm32-unknown-unknown',
                '-C',
                'opt-level=s',
                '-C',
                'strip=symbols',
                'door/examples/camp.rs',
                '-o',
                path,
            ],
            { cwd: 'core/engine' },
        );
        return new WebAssembly.Module(readFileSync(path));
    } finally {
        rmSync(temp, { recursive: true, force: true });
    }
}
const module = compile();
actionGrantTests(module);
recoveryTests(module);
function camp() {
    const { change, camp_read: read } = new WebAssembly.Instance(module).exports;
    assert.equal(change(1), 0);
    assert.equal(change(2), 0);
    return { change, read };
}
test('new jobs stay separate until an owner confirms, even with a candidate ID', () => {
    const { change, read } = camp();
    assert.equal(read(6), 0);
    assert.equal(change(4, 0, 1), 5);
    assert.equal(change(13, 0, 1), 0);
    assert.equal(change(4, 0, 0), 8);
    assert.equal(read(6), 0);
    assert.equal(change(4, 0, 1), 0);
    assert.equal(change(4, 0, 1), 8);
    assert.equal(read(6), 1);
});
test('stale and conflicting assignments leave no record, while removal works', () => {
    const { change, read } = camp();
    change(13, 0, 1);
    change(4, 0, 1);
    assert.equal(change(3, 0, 1, 0), 3);
    assert.equal(change(14, 0, 1), 3);
    assert.equal(read(10), 0);
    change(6);
    assert.equal(change(3, 0, 1, 2), 4);
    assert.equal(change(3, 0, 1, 0), 0);
    change(5);
    assert.equal(change(3, 0, 0, 0), 0);
    assert.equal(read(9, 0, 0), 0);
});
test('resuming recovery requires every link and cannot bypass authorization', () => {
    const { change, read } = camp();
    change(13, 0, 1);
    change(2);
    change(4, 0, 1);
    change(4, 1, 1);
    assert.equal(change(7), 0);
    change(8, 0, 1);
    change(13);
    assert.equal(change(8, 1, 1), 5);
    assert.equal(change(9), 5);
    assert.equal(change(3, 0, 1, 1), 2);
    change(13, 0, 1);
    assert.equal(change(9), 6);
    assert.equal(read(5, 0), 0);
    assert.equal(read(5, 1), 1);
    change(8, 1, 1);
    assert.equal(change(9), 0);
    assert.equal(change(3, 0, 1, 1), 3);
});
test('new work invalidates review and disabling keeps assignments and history', () => {
    const { change, read } = camp();
    assert.equal(change(10), 5);
    change(13, 0, 1);
    assert.equal(change(11), 6);
    change(10);
    change(3, 0, 1, 4);
    assert.equal(change(11), 6);
    change(10);
    assert.equal(change(11), 0);
    assert.equal(change(3, 0, 0, 4), 2);
    assert.equal(change(2), 2);
    assert.equal(read(10), 1);
    assert.equal(read(11, 0, 2), 1);
    change(12);
    assert.equal(read(9, 0, 4), 1);
});

test('every day invalidates an old shutdown review and survives a restart while closed',async()=>{
    const {trackEngine}=await import('./staffingState.ts');
    const seed=()=>{
        const engine=new WebAssembly.Instance(module).exports;
        for(const op of [1,2])assert.equal(engine.change(op,0,0,0),0);
        return engine;
    };
    for(let day=0;day<40;day++){
        const journal=[];
        const {change}=trackEngine(seed(),journal);
        assert.equal(change(13,0,1,0),0);
        assert.equal(change(10,0,0,0),0);
        assert.equal(change(3,0,1,day),0);
        assert.equal(change(11,0,0,0),6);
        assert.equal(change(10,0,0,0),0);
        assert.equal(change(11,0,0,0),0);
        const closed=trackEngine(seed(),structuredClone(journal));
        assert.equal(closed.change(12,0,0,0),5);
        assert.equal(closed.change(3,0,0,day),2);
        assert.equal(closed.camp_read(10,0,0),1);
        assert.deepEqual([0,1,2].map(key=>closed.camp_read(11,0,key)),[0,day,1]);
        assert.equal(closed.change(13,0,1,0),0);
        assert.equal(closed.change(12,0,0,0),0);
        assert.equal(closed.camp_read(9,0,day),1);
    }
});

test('whole weeks are atomic and a late summer change invalidates a prior review', () => {
    const { change, read } = camp();
    change(13, 0, 1);
    change(4, 0, 1);
    change(6);
    assert.equal(change(15, 0, 1, 35), 4);
    assert.equal(read(10), 0);
    change(10);
    assert.equal(change(3, 0, 1, 39), 0);
    assert.equal(change(11), 6);
    assert.equal(read(9, 0, 0), 0);
    assert.equal(read(9, 0, 39), 1);
});

test('clearing a day or a week never cancels time off implicitly', () => {
    const { change, read } = camp();
    const off = 0xffffffff;
    assert.equal(change(15, 0, 1, 0), 0);
    assert.equal(change(3, 0, off, 1), 0);
    assert.equal(change(15, 0, 0, 0), 0);
    assert.equal(read(9, 0, 0), 0);
    assert.equal(read(9, 0, 1) >>> 0, off);
    assert.equal(change(3, 0, 0, 1), 7);
    assert.equal(read(9, 0, 1) >>> 0, off);
    assert.equal(change(16, 0, 0, 1), 0);
    assert.equal(read(9, 0, 1), 0);
    assert.notEqual(change(16, 0, 0, 1), 0);
});
test('season availability blocks day and week moves, even after clearing time off', () => {
    const {change, read} = camp();
    assert.equal(change(17, 0, 129), 0);
    assert.equal(read(12,0,0), 1);
    assert.equal(read(12,0,5), 0);
    assert.equal(change(3,0,1,5), 9);
    assert.equal(change(15,0,1,5), 9);
    assert.equal(change(3,0,4294967295,5), 9);
    assert.equal(change(16,0,0,5), 9);
    assert.equal(read(9,0,5), 0);
    assert.equal(change(15,0,1,35), 0);
    assert.equal(read(9,0,39), 1);
    assert.notEqual(change(17,0,1), 0);
    assert.notEqual(change(17,0,256), 0);
});
test('coverage counts only people assigned on that day, with two as baseline and three preferred', () => {
    const {change, read} = camp();
    for(let i=0;i<3;i++) {
        assert.equal(read(13,1,0),i);
        assert.equal(read(14,1,0), i<2 ? 1 : 0);
        assert.equal(change(2,0,1),0);
        assert.equal(change(3,i,1,0),0);
    }
    assert.equal(read(13,1,0),3);
    assert.equal(read(15,1,0),1);
    assert.equal(change(3,0,4294967295,0),0);
    assert.equal(read(15,1,0),0);
    assert.equal(read(14,1,0),0);
    assert.equal(read(13,1,1),0);
});

test('call-out restores the actual day and replacement cannot export a gap', () => {
    const {change,read} = camp();
    change(1);
    change(3,0,2,0);
    change(3,0,0xffffffff,0);
    assert.equal(read(16,0,0),2);
    for(let i=1;i<=3;i++){
        change(2);
        change(3,i,1,0);
    }
    assert.equal(change(19,3,2,0),0);
    assert.notEqual(change(19,2,2,0),0);
    assert.equal(read(13,1,0),2);
    assert.equal(change(18,0,0,0),0);
    assert.equal(read(9,0,0),2);
    assert.equal(read(9,3,1),0);
});

test('stale or conflicting staff do not inflate counts or silently return from leave', () => {
    const { change, read } = camp();
    change(3,0,1,2);
    change(13,0,1);
    change(4,0,1);
    assert.equal(read(13,1,2),0);
    change(3,0,0xffffffff,2);
    assert.equal(change(18,0,0,2),3);
    change(6,0);
    assert.equal(change(18,0,0,2),4);
    assert.equal(read(9,0,2)>>>0,0xffffffff);
    assert.equal(change(16,0,0,2),0);
    assert.equal(read(9,0,2),0);
});

import { reserve } from './room.ts';

const state={expires:90000,revision:0,monday:'2026-12-28',rows:[]};
const shift={day:0,person:0,start:0,end:4,department:0,place:1};
const book=(s,patch={})=>reserve(s,{book:{...shift,...patch},revision:s.revision},123);
test('shared staffing checks both departments, boundaries and retries',()=>{
    const initial=book(state);
    for (const department of [0,1]) {
        for (const [start,end] of [[0,1],[0,4],[1,3],[3,6],[0,9]])
            assert.equal(book(initial,{start,end,department}),409);
        for (const change of [{start:4,end:5},{person:2},{day:39}])
            assert.equal(book(initial,{...change,department}).rows.length,2);
    }
    assert.equal(reserve(initial,{book:shift,revision:0},123),409);
    assert.equal(reserve(initial,{release:1,revision:0},123),409);
    assert.equal(reserve(initial,{release:1,revision:1},90000),410);
    const free=reserve(initial,{release:1,revision:1},124);
    assert.equal(free.rows.length,0);
    assert.equal(book(free,{department:1}).rows.length,1);
    assert.equal(initial.rows.length,1);
});
test('Front Desk shares real dates and keeps Saturday separate from weekdays',()=>{
    const desk={department:2,day:1};
    const saved=book(state,desk);
    assert.equal(saved.rows.length,1);
    for(const department of [0,1,2]){
        assert.equal(book(saved,{department,day:1}),409);
        assert.equal(book(saved,{department,day:1,start:4,end:6}).rows.length,2);
    }
    assert.equal(book(saved,{...desk,day:40}).rows.length,2);
    assert.equal(book(saved,{...desk,day:47}).rows.length,2);
    for(const day of [0,5,35,48])assert.equal(book(state,{...desk,day}),400);
    for(const department of [0,1])assert.equal(book(state,{department,day:40}),400);
    assert.equal(book(state,{...desk,place:2}),400);
    assert.equal(book(state,{...desk,department:6}),400);
});
test('only bounded synthetic shifts enter storage',()=>{
    for(const patch of [{start:-1},{end:0},{end:10},{department:2},{place:14},{place:10,department:1},
        {day:40},{person:0.1},{person:'0'},{person:3},{note:'extra'}])assert.equal(book(state,patch),400);
});
test('Board times retain legacy indices and compare by clock across departments',async()=>{
    const {times}=await import('./room.ts');
    const book={person:0,day:0,department:0,place:0,start:times.indexOf('08:30'),end:times.indexOf('16:30')};
    const next=reserve({revision:0,expires:200,rows:[]},{revision:0,book},1);
    const school={...book,department:1,place:9,end:9};
    assert.equal(reserve(next,{revision:1,book:{...school,start:8}},1),409);
    assert.equal(reserve(next,{revision:1,book:{...school,start:book.end}},1).rows.length,2);
});

test('A local job with a matching name stays local, detached shared records fail closed',async()=>{
    const {floatIndex,saveSchool,projectSchool}=await import('./shared.ts');
    const local={teacherId:'t-001',name:'Alex River',roomId:'room-05'};
    assert.equal(floatIndex(local.teacherId),-1);
    assert.equal(saveSchool({type:'addCover',cover:local}),undefined);
    assert.equal(saveSchool({type:'addCover',cover:{...local,teacherId:'shared-float-0'}}).ok,false);
    assert.equal(saveSchool({type:'removeRecord',kind:'cover',id:'shared-cover-1'}).ok,false);
    assert.deepEqual(projectSchool({teachers:[local]}),{teachers:[local]});
});

test('assignment targets are fixed before seeding and drive the actual staffing engine', () => {
    const { change, camp_read: read } = new WebAssembly.Instance(module).exports;
    for (const [min, ideal] of [[0,1],[3,2],[1,65536]]) assert.notEqual(change(20,min,ideal),0);
    assert.equal(change(20,1,2),0);
    assert.notEqual(change(20,2,3),0);
    assert.equal(change(1),0);
    assert.equal(change(1),0);
    for (let i=0; i<2; i++) {
        assert.equal(change(2),0);
        assert.equal(change(3,i,1,0),0);
        assert.equal(read(14,1,0),0);
        assert.equal(read(15,1,0),i);
        if (!i) assert.notEqual(change(19,i,2,0),0);
    }
    assert.equal(change(19,1,2,0),0);
    assert.equal(read(13,1,0),1);
    assert.equal(read(13,2,0),1);
    assert.notEqual(camp().change(20,1,2),0);
});

test('only the built-in seed can share identities, and invalid profile data fails closed', async () => {
    const { assignmentProfile, campProfile } = await import('./department.ts');
    assert.equal(assignmentProfile(campProfile).shared, true);
    assert.equal(assignmentProfile({...campProfile}).shared, false);
    for (const fields of [{minimum:0},{minimum:1.5},{ideal:1},{ideal:65536},{imports:'yes'},{words:{}},{name:'<script>'}])
        assert.throws(() => assignmentProfile({...campProfile,...fields}));
});

test('show shared-dependent relief for review without promising an unsafe local move', async () => {
    const { reliefDecision } = await import('./department.ts');
    for (const minimum of [1,2,4]) {
        assert.equal(reliefDecision(minimum,minimum,1),'review');
        assert.equal(reliefDecision(minimum,minimum,0),'blocked');
        assert.equal(reliefDecision(minimum,minimum-1,1),'blocked');
        assert.equal(reliefDecision(minimum,minimum+1,0),'assign');
    }
});

test('season edits remove only reviewed placements, preserve absences and leave new weeks unassigned',()=>{
    const {change,read}=camp();
    assert.equal(change(1),0);
    assert.equal(change(17,0,255),0);
    assert.equal(change(3,0,1,0),0);
    assert.equal(change(3,0,2,5),0);
    assert.equal(change(3,0,2,6),0);
    assert.equal(change(3,0,0xffffffff,6),0);
    const before=read(10);
    assert.equal(change(21,0,2,254),6);
    assert.equal(change(22,0,2,252),7);
    assert.equal(read(8),0);
    assert.equal(read(10),before);
    assert.equal(read(9,0,0),1);
    assert.equal(change(22,0,2,254),0);
    assert.equal(read(8),2);
    assert.equal(read(12,0,0),0);
    assert.equal(read(9,0,0),0);
    assert.equal(read(9,0,5),2);
    assert.equal(read(9,0,6)>>>0,0xffffffff);
    assert.equal(change(3,0,2,0),9);
    assert.equal(change(21,0,2,255),0);
    assert.equal(read(9,0,0),0);
    assert.equal(change(18,0,0,6),0);
    assert.equal(read(9,0,6),2);
});
test('staff creation and week changes fail atomically for invalid, closed and stale edits',()=>{
    const {change,read}=camp();
    for (const mask of [0,256]) assert.notEqual(change(21,1,1,mask),0);
    assert.equal(change(21,1,2,128),1);
    assert.equal(read(12,1,0),0);
    assert.equal(change(21,1,1,128),0);
    assert.equal(read(12,1,0),0);
    assert.equal(read(12,1,39),1);
    assert.equal(read(9,1,39),0);
    assert.equal(change(13,0,1),0);
    assert.equal(change(4,1,1),0);
    assert.equal(change(22,1,0,255),3);
    assert.equal(read(8,1),1);
    assert.equal(change(7),0);
    assert.equal(change(21,2,1,128),2);
});

function dutyFixture(){
    const {change,read}=camp();
    for(let i=1;i<6;i++)assert.equal(change(2),0);
    for(const i of [0,1]){
        assert.equal(change(23,i,1),0);
        assert.equal(change(3,i,0xffffffff,1),0);
    }
    for(const i of [2,3,4]) assert.equal(change(3,i,1,1),0);
    return {change,read};
}
test('one-day duty withdraws a spare exactly once and cancellation restores the original team',()=>{
    const {change,read}=dutyFixture();
    assert.notEqual(change(24,0,2,0),0);
    assert.equal(change(24,0,2,1),0);
    assert.equal(read(17,0,1),3);
    assert.equal(read(18,2,1),1);
    assert.equal(read(9,2,1),0);
    assert.equal(read(13,1,1),2);
    assert.equal(read(17,0,2),0);
    assert.notEqual(change(24,1,3,1),0);
    assert.notEqual(change(24,1,2,1),0);
    assert.notEqual(change(24,0,5,1),0);
    assert.notEqual(change(15,2,1,0),0);
    assert.equal(read(9,2,0),0);
    assert.notEqual(change(21,2,0,254),0);
    assert.equal(change(18,0,0,1),0);
    assert.equal(read(17,0,1),0);
    assert.equal(read(9,2,1),1);
    assert.equal(read(13,1,1),3);
});
test('a second absence, unavailable week or stale link cannot silently supply duty cover',()=>{
    const {change,read}=dutyFixture();
    assert.equal(change(24,0,2,1),0);
    assert.equal(change(3,2,0xffffffff,1),0);
    assert.equal(read(17,0,1),0);
    assert.equal(change(18,2,0,1),0);
    assert.equal(read(9,2,1),1);
    assert.equal(change(21,5,0,254),0);
    assert.notEqual(change(24,0,5,1),0);
    assert.equal(change(21,5,0,255),0);
    assert.equal(change(24,0,5,1),0);
    assert.equal(change(25,0,0,1),0);
    assert.equal(read(18,5,1),0);
    assert.equal(change(24,0,5,1),0);
    assert.equal(change(13,0,1),0);
    assert.equal(change(4,5,1),0);
    assert.equal(read(17,0,1),0);
    assert.notEqual(change(24,0,5,1),0);
    assert.notEqual(change(24,0,5,40),0);
});

test('the duty picker and command use the same current local minimum',()=>{
    const {change,read}=dutyFixture();
    assert.equal(read(19,2,1),1);
    assert.equal(change(24,0,2,1),0);
    for(const i of [0,1,2,3,4]) {
        assert.equal(read(19,i,1),0);
        assert.notEqual(change(24,1,i,1),0);
    }
    assert.equal(read(19,5,1),1);
    assert.equal(change(24,1,5,1),0);
    assert.notEqual(change(17,5,1),0);
    assert.equal(change(25,0,0,1),0);
    assert.equal(read(19,3,1),1);
    assert.equal(read(19,3,40),0);
    assert.equal(change(13,0,1),0);
    assert.equal(change(7),0);
    assert.equal(read(19,3,1),0);
    assert.notEqual(change(24,0,3,1),0);
});

test('a recipient has one pending change per day and a new update after sending',async()=>{
    const { nextNotice }=await import('./assignmentMessages.ts');
    const a={place:'Acorns',hours:'08:30–16:30'}, b={...a,place:'Maples'}, c={...a,place:'Archery'};
    const first=nextNotice(a,b);
    assert.equal(first.kind,'new');
    const second=nextNotice(b,c,first);
    assert.deepEqual(second.baseline,a);
    assert.equal(second.kind,'new');
    assert.equal(nextNotice(c,a,second).action,'discard');
    assert.equal(nextNotice(c,a,{...second,edited:true}).action,'review');
    const sent=nextNotice(c,a,{...second,status:'sent'});
    assert.equal(sent.kind,'update');
    assert.deepEqual(sent.baseline,c);
    assert.equal(nextNotice(a,c,sent).action,'discard');
    assert.equal(nextNotice(a,a,sent).action,'same');
});
test('no stale cover instructions when a substitute goes off or the director edited the draft',async()=>{
    const {nextNotice}=await import('./assignmentMessages.ts');
    const a={place:'Acorns',hours:'8–4'}, b={...a,place:'Maples'}, off={place:'Time off',hours:'',away:true};
    const first=nextNotice(a,b);
    assert.equal(nextNotice(b,off,first).action,'discard');
    assert.equal(nextNotice(b,off,{...first,edited:true}).action,'review');
    assert.equal(nextNotice(b,off,{...first,status:'sent'}).kind,'update');
    assert.equal(nextNotice(b,{...b,hours:'9–5'},{...first,edited:true}).action,'review');
    assert.equal(nextNotice(b,a,{...first,status:'discarded'}).action,'draft');
});

test('canceling a second absence does not invent a message for a duty that was never sent',async()=>{
    const {nextNotice}=await import('./assignmentMessages.ts');
    const regular={place:'Acorns',hours:'8–4'}, duty={...regular,place:'Archery'}, off={place:'Time off',hours:'',away:true};
    const initial=nextNotice(regular,duty);
    const away=nextNotice(duty,off,initial);
    assert.equal(away.action,'discard');
    const back=nextNotice(off,regular,{...away,status:'discarded'});
    assert.equal(back.action,'discard');
    const again=nextNotice(regular,duty,{...away,status:'discarded'});
    assert.equal(again.action,'draft');
    assert.equal(nextNotice(duty,regular,again).action,'discard');
});

const dates=['2026-07-09','2026-07-10','2026-07-13'];
const pending={id:'r',teacherId:'1',status:'new'};
const accepted={...pending,status:'accepted',startDate:dates[0],endDate:dates[2]};
const request=record=>({type:'saveRecord',kind:'request',record});
const absence=date=>({type:'saveRecord',kind:'absence',record:{date,teacherId:'1',requestId:'r'}});
const leaveState={dates,requests:[pending],absences:[],available:(i,d)=>i===0&&d>=0&&d<3};
test('full-day request batches validate every day before saving and preserve overlapping records',async()=>{
    const {planLeave}=await import('./seasonalLeave.ts');
    const batch=[...dates.map(absence),request(accepted)];
    assert.throws(()=>planLeave(batch,{...leaveState,available:(_,d)=>d<2}),/working week/i);
    assert.throws(()=>planLeave([...batch,absence(dates[0])],leaveState));
    assert.throws(()=>planLeave([absence(dates[0]),request(accepted)],leaveState));
    assert.throws(()=>planLeave([request({...accepted,startDate:'2025-12-31'})],leaveState),/season/i);
    assert.throws(()=>planLeave([request({...accepted,start:'08:00'})],leaveState),/full day/i);
    const existing={id:'old',teacherId:'1',date:dates[0]};
    const plan=planLeave(batch.slice(1),{...leaveState,absences:[existing]});
    assert.equal(plan.absences.length,3);
    assert.deepEqual(plan.absences[0],existing);
    assert.equal(plan.requests[0].status,'accepted');
    assert.equal(leaveState.requests[0].status,'new');
    assert.deepEqual(leaveState.absences,[]);
    assert.equal(planLeave([request(accepted)],{...leaveState,absences:plan.absences}).absences.length,3);
});
test('a replacement or cancellation only removes the earlier request’s own dates',async()=>{
    const {planLeave}=await import('./seasonalLeave.ts');
    const old={...accepted,id:'old'};
    const current={...pending,replacesId:'old'};
    const linked={id:'linked',teacherId:'1',date:dates[0],requestId:'old'};
    const separate={id:'separate',teacherId:'1',date:dates[1]};
    const before={...leaveState,requests:[old,current],absences:[linked,separate]};
    const cancel=[{type:'removeRecord',kind:'absence',id:'linked'},request({id:'old',status:'replaced'}),request({...current,status:'accepted'})];
    assert.throws(()=>planLeave([{...cancel[0],id:'separate'},...cancel.slice(1)],before));
    assert.throws(()=>planLeave(cancel.slice(1),before));
    const plan=planLeave(cancel,before);
    assert.deepEqual(plan.absences,[separate]);
    assert.deepEqual(plan.requests.map(r=>r.status),['replaced','accepted']);
    const revised=planLeave([cancel[1],request({...current,status:'accepted',startDate:dates[0]})],before);
    assert.equal(revised.absences[0].requestId,'r');
});

test('moving time off and marking the original day off again preserves both identities',async()=>{
    const {planLeave,absenceDetail}=await import('./seasonalLeave.ts');
    const map=new Map();
    const seeded=absenceDetail(map,'0-0');
    assert.equal(absenceDetail(map,'0-0').id,seeded.id);
    const first={teacherId:'1',date:dates[0],...seeded};
    const move={type:'saveRecord',kind:'absence',record:{...first,date:dates[1]}};
    const moved=planLeave([move],{...leaveState,absences:[first]});
    map.delete('0-0');
    const fresh={teacherId:'1',date:dates[0],...absenceDetail(map,'0-0')};
    assert.notEqual(first.id,fresh.id);
    const result=planLeave([{type:'removeRecord',kind:'absence',id:first.id}],
        {...leaveState,absences:[fresh,...moved.absences]});
    assert.deepEqual(result.absences,[fresh]);
});
test('a request cannot remove another person’s leave after reassignment',async()=>{
    const {planLeave}=await import('./seasonalLeave.ts');
    const linked={teacherId:'1',date:dates[0],requestId:'old',id:'a'};
    const before={...leaveState,available:()=>true,absences:[linked],
        requests:[{...accepted,id:'old'},{...pending,replacesId:'old'}]};
    assert.throws(()=>planLeave([{type:'saveRecord',kind:'absence',
        record:{id:'a',teacherId:'2',date:dates[0]}}],before));
    assert.throws(()=>planLeave([{type:'removeRecord',kind:'absence',id:'a'},
        request({id:'old',status:'replaced'}),request({...pending,status:'accepted'})],
        {...before,absences:[{...linked,teacherId:'2'}]}));
});

const columns = {room:'group',roles:['Counselor','Unit head'],groups:['Unassigned','Acorns','Maples']};
test('staff paste maps labeled columns, optional home and unique case matches',async()=>{
    const {staffRows}=await import('./staffRows.ts');
    const expected=[{name:'Lee',role:'Unit head',group:1},{name:'Jo',role:'Counselor',group:0}];
    assert.deepEqual(staffRows('GROUP\tName\tJob / role\r\nacorns\tLee\tunit HEAD\r\n\tJo\tCounselor',columns),expected);
    assert.deepEqual(staffRows('Lee\tUnit head\tAcorns\nJo\tCounselor',columns),expected);
    assert.equal(staffRows('Role\tName\nCounselor\tJo',columns)[0].group,0);
    assert.equal(staffRows('Team\tName\tJob\nMaples\tJo\tCounselor',{...columns,room:'team'})[0].group,2);
    assert.equal(staffRows('Jo\tCounselor\tACORNS',{...columns,groups:['Unassigned','Acorns','acorns']})[0].group,-1);
});
test('staff paste refuses unexpected headers and cells before preview',async()=>{
    const {staffRows}=await import('./staffRows.ts');
    for(const paste of ['Name\tJob\tDay\nLee\tCounselor\tFriday','Name\tRole\tRole\nLee\tCounselor\tCounselor',
        'Name\tRole\nLee\tCounselor\tMaples','Name\tGroup\nLee\tAcorns','Name\tRole\n\tCounselor',
        'Lee\tCounselor\n'.repeat(101),'Lee\tCounselor\t'+'a'.repeat(24000)])
        assert.throws(()=>staffRows(paste,columns));
});

test('a time off cancellation belongs to Absences once, even when restored unassigned',async()=>{
    const {placementHistory}=await import('./staffHistory.ts');
    const move=placementHistory();
    const event=(id,day,to)=>move(id,day,'Alex','Tuesday',to);
    assert.equal(event(1,2,null).area,'Absences');
    assert.equal(event(1,3,'Pines').area,'Schedules');
    assert.equal(event(2,2,'Pines').area,'Schedules');
    assert.equal(event(1,2,'Unassigned').area,'Absences');
    assert.equal(event(1,2,'Acorns').area,'Schedules');
});
test('history names decisions without copying private request text',async()=>{
    const {requestHistory}=await import('./staffHistory.ts');
    const label=status=>requestHistory(pending,{...accepted,status,text:'private'},'Alex',d=>d);
    assert.equal(label('notApproved'),'Declined request, Alex · 2026-07-09 – 2026-07-13');
    assert.equal(label('accepted'),'Accepted request, Alex · 2026-07-09 – 2026-07-13');
});

test('daily plan shares assignments but limits absence names to the summary',async()=>{
    const {staffPlan}=await import('./staffPlan.ts');
    const day={center:'Workshop',rooms:'teams',date:'Tue',hours:'08:00–15:00',breakLabel:'30-minute break',minimum:1,
        groups:[{name:'Blue',people:['Ray'],count:1}],duties:[{label:'Art (cover)',name:'Kim'}],
        uncovered:[],absent:['Sky'],unassigned:['Sam']};
    const {all,summary}=staffPlan(day);
    assert.doesNotMatch(all,/Sky|Sam/);
    assert.match(summary,/Absent: Sky/);
    assert.match(summary,/Unassigned: Sam/);
    assert.match(summary,/All teams meet the minimum of 1/);
    for(const text of [all,summary]){
        assert.match(text,/Blue: Ray/);
        assert.equal(text.split("30-minute break").length,2);
        assert.match(text,/Art \(cover\): Kim/);
    }
    assert.match(staffPlan({...day,minimum:2}).summary,/Blue · 1 short of 2 · 08:00–15:00/);
});

test('future review skips elapsed and empty days without shifting the week',async()=>{
    const {futureWork}=await import('./futureWork.ts');
    const dates=['2026-07-06','2026-07-07','2026-07-08','2026-07-09','2026-07-10','2026-07-13'];
    const placements=day=>day===4?[]:[{name:'Pat',assignment:'Art'}];
    const work=futureWork(dates,dates[3],placements);
    assert.deepEqual(work.map(w=>[w.week,w.days.map(d=>d.day)]),[[1,[3]],[2,[5]]]);
    assert.deepEqual(futureWork(dates,'2026-07-14',placements),[]);
});

test('break length must fit the day and never implies scheduled relief',async()=>{
    const {breakPolicy}=await import('./staffPlan.ts');
    for(const index of [-1,1.5,5,NaN,Infinity])assert.equal(breakPolicy(index,'09:30','16:30'),undefined);
    assert.equal(breakPolicy(0,'09:30','09:31'),'No breaks');
    for(const index of [1,2,3,4]){
        assert.equal(breakPolicy(index,'09:30','16:30'),index*15+'-minute break · time not assigned');
    }
    assert.equal(breakPolicy(2,'09:45','10:15'),undefined);
    assert.equal(breakPolicy(2,'09:45','10:14'),undefined);
    assert.ok(breakPolicy(2,'09:45','10:16'));
});

test('staff requests stay on the saved job and protect existing time off',async()=>{
    const {staffRequest,planLeave}=await import('./seasonalLeave.ts');
    const dates=['2027-01-04','2027-01-05','2027-01-06'];
    const season={dates,requests:[],absences:[],available:(_,d)=>d!==2};
    const email='staff0@example.invalid';
    const input={email,kind:'other',wholeDay:true,firstDay:dates[0],lastDay:dates[1],note:'',extra:''};
    const send=(patch={},data=season)=>staffRequest({...input,...patch},0,email,dates[0],data);
    for(const change of [{email:'staff1@example.invalid'},{wholeDay:false},{extra:'bot'},{firstDay:'2026-12-01'},{lastDay:dates[2]}])
        assert.throws(()=>send(change));
    const record=send();
    assert.equal(record.teacherId,'1');
    const saved=planLeave([{type:'saveRecord',kind:'request',record}],season);
    assert.equal(saved.requests.length,1);
    assert.equal(saved.absences.length,0);
    assert.throws(()=>send({}, {...season,...saved}),/overlap/);
    assert.throws(()=>send({}, {...season,absences:[{teacherId:'1',date:dates[1]}]}),/overlap/);
});

test('approval includes existing time off without adopting or reviving it',async()=>{
    const {approvedDays}=await import('./seasonalLeave.ts');
    const q={id:'q',teacherId:'1',startDate:'2027-01-04',endDate:'2027-01-05'};
    const manual={id:'manual',date:q.startDate,teacherId:'1'};
    const owned={id:'owned',date:q.endDate,teacherId:'1',requestId:'q'};
    const snapshot=approvedDays(q,[manual,owned,{...manual,id:'other',teacherId:'2'},{...owned,date:'2027-01-06'}]);
    assert.deepEqual([...snapshot],[[q.startDate,'manual'],[q.endDate,'owned']]);
    assert.equal(manual.requestId,undefined);
    manual.id='replacement';
    assert.notEqual(snapshot.get(q.startDate),manual.id);
    assert.deepEqual([...approvedDays(q,[owned])],[[q.endDate,'owned']]);
});

test('staff decisions separate canceled dates, including replacement records',async()=>{
    const {decisionRanges}=await import('./seasonalLeave.ts');
    const days=['2027-01-08','2027-01-11','2027-01-12','2027-01-13'];
    const saved=new Map(days.map(d=>[d,d]));
    const current=new Map(saved);
    current.delete(days[2]);
    current.set(days[3],'replacement');
    assert.deepEqual(decisionRanges(days,saved,d=>current.get(d)),[
        {first:days[0],last:days[1],active:true},{first:days[2],last:days[3],active:false},
    ]);
    assert.equal(decisionRanges(days,saved,d=>d).length,1);
    assert.equal(decisionRanges(days,saved,()=>undefined)[0].active,false);
});

test('a shared handoff closes only its exact staffing gap',async()=>{
    const {coverageIntervals}=await import('./staffPlan.ts');
    const morning={start:'09:00',end:'12:00'}, afternoon={start:'12:00',end:'17:00'};
    const check=shifts=>coverageIntervals('08:30','16:30',1,2,shifts);
    assert.deepEqual(check([morning]).under,[{start:'08:30',end:'09:00',short:1},{start:'12:00',end:'16:30',short:1}]);
    assert.deepEqual(check([morning,afternoon]).under,[{start:'08:30',end:'09:00',short:1}]);
    assert.equal(check([{...morning,start:'08:00'},afternoon]).lowest,2);
    assert.equal(check([{start:'07:30',end:'08:30'}]).lowest,1);
});

test('pool windows subtract both departments and never extend beyond opening hours',async()=>{
    const {unbooked}=await import('./staffPlan.ts');
    const gaps=rows=>unbooked('08:30','16:30',rows);
    assert.deepEqual(gaps([]),['8:30 AM–4:30 PM']);
    assert.deepEqual(gaps([{start:'12:00',end:'16:00'},{start:'09:00',end:'12:00'}]),['8:30 AM–9:00 AM','4:00 PM–4:30 PM']);
    assert.deepEqual(gaps([{start:'07:00',end:'18:00'}]),[]);
});

test('post coverage splits changes in demand, tours and relief at exact boundaries', async () => {
    const {coverageIntervals, staffPlan}=await import('./staffPlan.ts');
    const check=shifts=>coverageIntervals('15:00','17:00',1,2,shifts,{start:'16:00',need:3});
    const staff=[{start:'15:00',end:'15:45',person:1},{start:'16:15',end:'17:00',person:1},
        {start:'16:00',end:'17:00',person:2}];
    const result=check(staff);
    assert.deepEqual(result.under,[
        {start:'15:45',end:'16:00',short:1,need:2},
        {start:'16:00',end:'16:15',short:1,need:3},
    ]);
    const relief={start:'15:45',end:'16:00',person:3};
    assert.deepEqual(check([...staff,relief,relief]).under,result.under.slice(1));
    assert.equal(check([...staff,relief,relief]).staffing[0].have,2);
    assert.deepEqual(check([...staff,{...relief,end:'16:15'}]).under,[]);
    const {summary}=staffPlan({center:'Desk',date:'Sat',hours:'15:00–17:00',minimum:2,rooms:'posts',
        groups:[{name:'Welcome',people:[],count:1,gaps:result.under}],duties:[],absent:[],unassigned:[],uncovered:[]});
    assert.match(summary,/1 short of 3 · 4:00 PM–4:15 PM/);
});

test('desk edits cross the WASM boundary atomically and stay scoped to the post and day',()=>{
    const {change, camp_read:read, desk_shift:shift, desk_need:need, desk_hours:hours}=new WebAssembly.Instance(module).exports;
    const act=(op,id=0,v=0,d=0)=>assert.equal(change(op,id,v,d),0);
    act(1);act(1);act(2);act(2);
    const snapshot=()=>[read(9,0,4),read(30,0,4),read(31,0,4)];
    assert.equal(shift(0,4,1,960,975,510,990),0);
    assert.deepEqual(snapshot(),[1,960,975]);
    assert.equal(read(9,0,3),0);
    assert.equal(read(9,0,9),0);
    for(const [g,a,b] of [[1,500,960],[1,900,991],[2,960,975],[1,960,960],[1,975,960],[0,960,975]])
        assert.notEqual(shift(0,4,g,a,b,510,990),0);
    assert.deepEqual(snapshot(),[1,960,975]);
    act(3,0,0xffffffff,4);
    assert.notEqual(shift(0,4,1,900,960,510,990),0);
    assert.notEqual(hours(510,970),0);
    act(18,0,0,4);
    assert.deepEqual(snapshot(),[1,960,975]);
    act(3,0,2,4);
    assert.deepEqual(snapshot(),[2,960,975]);
    act(3,0,0,4);
    assert.deepEqual(snapshot(),[0,0,0]);
    assert.equal(hours(510,970),0);
    assert.equal(need(2,3,750,1),0);
    assert.notEqual(need(2,0,750,3),0);
    for(const [g,expected] of [[1,[0,0,0]],[2,[3,750,1]]])
        assert.deepEqual([32,33,34].map(key=>read(key,g,0)),expected);
});

test('desk attendance clips tours to the scheduled shift and counts distinct jobs',async()=>{
    const {postPresence,coverageIntervals}=await import('./staffPlan.ts');
    const tour={person:0,start:'15:45',end:'16:15',label:'Tour'};
    const block=(person,start,end)=>postPresence(person,{start,end},tour);
    assert.deepEqual(block(0,'15:50','16:10').spans,[]);
    assert.equal(block(0,'08:30','15:45').note,'');
    assert.equal(block(1,'15:55','16:05').note,'');
    const shifts=[block(0,'08:30','16:30'),block(1,'08:30','16:30'),block(2,'16:00','16:30'),block(3,'15:45','16:10')];
    assert.deepEqual(coverageIntervals('08:30','16:30',0,2,shifts.flatMap(s=>s.spans),{start:'16:00',need:3}).under,
        [{start:'16:10',end:'16:15',short:1,need:3}]);
});

test('restricted posts check every assignment path, including extra shifts and handoffs',()=>{
    const {change, camp_read:read, desk_leg:leg, desk_split:split, desk_shift:shift, desk_read:segment} = new WebAssembly.Instance(module).exports;
    assert.equal(change(1),0);
    assert.equal(change(1),0);
    assert.equal(change(27,2,0),0); // No grants until listed. IDs here are one-based.
    assert.equal(change(27,2,2),0);
    assert.equal(change(2,0,2),11);
    assert.equal(change(2,0,1),0);
    assert.equal(change(17,0,255),0);
    assert.equal(change(27,2,1),1); // Cannot add a grant once staffing starts.
    assert.equal(read(35,0,2),0);
    assert.equal(read(35,0,1),1);
    assert.equal(change(3,0,2,0),11);
    assert.equal(change(15,0,2,0),11);
    assert.equal(change(14,0,2),11);
    assert.equal(change(21,0,2,255),11);
    assert.equal(read(8,0),1);
    assert.equal(split(0,0,0,2,720,480,960),11);
    assert.equal(segment(0,0,1,0),0);
    assert.equal(shift(0,0,1,480,720,480,960),0);
    assert.equal(leg(0,0,1,2,720,960,480,960),11);
    assert.equal(change(3,0,0,0),0);
    assert.equal(shift(0,0,2,480,960,480,960),11);
    assert.equal(read(9,0,0),0);
    assert.equal(change(2,0,2),0);
    assert.equal(change(17,1,255),0);
    assert.equal(read(35,1,2),1);
    assert.equal(split(1,0,0,1,720,480,960),0);
    assert.equal(change(21,2,2,255),11);
    assert.equal(change(21,2,1,255),0);
    assert.equal(read(35,2,2),0);
});

test('Security clearance is independent of display labels, headcount edits and absence recovery',async()=>{
    const {localProfile}=await import('./department.ts');
    assert.deepEqual(localProfile('camp').restrictions,[]);
    assert.deepEqual(localProfile('front-desk').restrictions,[]);
    const security=localProfile('security');
    assert.deepEqual(security.restrictions,[{post:2,jobs:[4,5,6,7]}]);
    const {change,camp_read:read,desk_need:need}=new WebAssembly.Instance(module).exports;
    assert.equal(change(1),0);
    assert.equal(change(1),0);
    assert.equal(change(27,3,0),1);
    for(const {post,jobs} of security.restrictions){
        assert.equal(change(27,post,0),0);
        for(const id of jobs)assert.equal(change(27,post,id),0);
    }
    assert.equal(need(2,1,720,2),0);
    for(let i=0;i<8;i++){
        assert.equal(change(2,0,0),0);
        const allowed=i>=3 && i<=6;
        assert.equal(read(35,i,2),Number(allowed));
        assert.equal(change(3,i,2,0),allowed?0:11);
    }
    assert.equal(change(3,3,0xffffffff,0),0);
    assert.equal(change(18,3,0,0),0);
    assert.equal(read(9,3,0),2);
    assert.equal(change(3,0,2,0),11);
});

test('Security uses one start date across midnight, including split shifts and absence recovery', async()=>{
    const {change, desk_hours:hours, desk_leg:leg, desk_shift:shift, desk_split:split, desk_read:read}=new WebAssembly.Instance(module).exports;
    const night=[1320,1800]; // 22:00 to 06:00 on the following date.
    assert.equal(hours(...night),1); // Existing daytime installations stay daytime only.
    assert.equal(change(28,1320,2760),1);
    assert.equal(change(28,510,990),0);
    assert.equal(change(1),0);
    assert.equal(change(1),0);
    assert.equal(change(2),0);
    assert.equal(change(28,...night),1);
    assert.equal(shift(0,0,1,...night,...night),1);
    assert.equal(hours(...night),0);
    for(const range of [[1320,360],[1320,1320],[1320,2760],[1440,1800],[0,0xffffffff]])
        assert.equal(hours(...range),1);
    assert.equal(shift(0,0,1,...night,...night),0);
    assert.equal(split(0,0,0,2,1440,...night),0);
    const plan=()=>[0,1].map(i=>[0,1,2].map(key=>read(0,0,i,key)));
    const expected=[[1,1320,1440],[2,1440,1800]];
    assert.deepEqual(plan(),expected);
    assert.equal(leg(0,0,1,2,1439,1740,...night),1);
    assert.equal(shift(0,1,1,60,120,0,360),1); // Cannot supply a different window for tomorrow.
    assert.equal(shift(0,1,1,60,120,...night),1);
    assert.equal(shift(0,1,1,1500,1560,...night),0);
    assert.equal(change(3,0,0xffffffff,0),0);
    assert.equal(read(0,0,1,0),0);
    assert.equal(read(0,1,0,1),1500);
    assert.equal(hours(1320,1799),1);
    assert.equal(change(18,0,0,0),0);
    assert.deepEqual(plan(),expected);
    const {localProfile,serviceMinute}=await import('./department.ts');
    assert.equal(localProfile('security').overnight,true);
    for(const id of ['camp','front-desk'])assert.equal(localProfile(id).overnight,false);
    assert.deepEqual([1320,1439,0,360].map(t=>serviceMinute(t,1320)),[1320,1439,1440,1800]);
});

test('only owners can change clearance and every restorable assignment protects its grant',()=>{
    const {change,camp_read:read,desk_split:split}=new WebAssembly.Instance(module).exports;
    const clearance=(grant)=>change(29,0,2,grant);
    for(const args of [[1],[1],[27,2],[2],[2]])assert.equal(change(...args),0);
    assert.equal(clearance(1),5);
    assert.equal(change(13,0,1),0);
    for(const args of [[29,0,1,1],[29,2,2,1],[29,0,3,1],[29,0,2,2]])assert.equal(change(...args),1);
    assert.equal(read(35,0,2),0);
    assert.equal(clearance(1),0);
    assert.equal(clearance(1),0);
    assert.equal(read(35,0,2),1);
    assert.equal(read(35,1,2),0);
    assert.equal(change(14,0,2),0);
    assert.equal(clearance(0),11);
    assert.equal(change(14,0,1),0);
    assert.equal(change(3,0,2,39),0);
    assert.equal(clearance(0),11);
    assert.equal(change(3,0,0xffffffff,39),0);
    assert.equal(clearance(0),11);
    assert.equal(change(18,0,0,39),0);
    assert.equal(change(3,0,1,39),0);
    assert.equal(split(0,39,0,2,720,510,990),0);
    assert.equal(change(3,0,0xffffffff,39),0);
    assert.equal(clearance(0),11);
    assert.equal(change(16,0,0,39),0);
    assert.equal(change(10),0);
    assert.equal(clearance(0),0);
    assert.equal(read(4),0);
    assert.equal(read(35,0,2),0);
    assert.equal(change(3,0,2,39),11);
    assert.equal(change(10),0);
    assert.equal(change(11),0);
    assert.equal(clearance(1),2);
    assert.equal(read(35,0,2),0);
});

test('old and new documents load their own startup files across one rollout', t => {
    const files = ['camp.js', 'camp.wasm', 'kvellRules.wasm'];
    function build(changed, previous, standalone = false, edition = '') {
        const out = mkdtempSync(join(tmpdir(), 'kvell-release-'));
        t.after(() => rmSync(out, {recursive:true, force:true}));
        for (const name of files) writeFileSync(join(out, name), name === changed ? 'new' : name);
        const template = readFileSync('cloudflare/combined/camp.html', 'utf8');
        const page = publish(out, edition ? template.replace('<html lang="en">', '<html lang="en" data-edition="'+edition+'">') : template,
            standalone, previous, edition);
        writeFileSync(join(out, 'index.html'), page);
        return {out, src: page.match(/src="(\/[^"]*camp\.js)"/)[1]};
    }
    const first = build();
    function checkVersion(src) {
        const [root, folder, file, ...extra] = src.split('/');
        assert.match(folder, /^v-[a-f0-9]{64}$/);
        assert.deepEqual([root, file, ...extra], ['', 'camp.js']);
    }
    checkVersion(first.src);
    assert.equal(build().src, first.src);
    for (const changed of files) {
        const next = build(changed, first.out);
        checkVersion(next.src);
        assert.notEqual(first.src, next.src);
        for (const name of files) {
            for (const src of [first.src, next.src]) {
                const path = new URL(name, 'https://example.invalid' + src).pathname;
                assert.equal(readFileSync(join(next.out, path), 'utf8'), src === next.src && name === changed ? 'new' : name);
            }
        }
        const third = build(changed, next.out);
        assert.deepEqual(readdirSync(third.out).sort(), ['index.html', next.src.split('/')[1]]);
    }
    const slug = 'arts-lab';
    assert.equal(editions.has(slug),false);
    editions.set(slug,'Arts Lab');
    try {
        const old = build(undefined,undefined,false,slug);
        const next = build('camp.js',old.out,false,slug);
        const [,directory,version,asset,...rest]=old.src.split('/');
        assert.deepEqual([directory,asset,rest],[slug,'camp.js',[]]);
        assert.match(version,/^v-[a-f0-9]{64}$/);
        assert.notEqual(next.src,old.src);
        for (const name of files) {
            assert.equal(readFileSync(join(next.out,old.src.split('/')[2],name),'utf8'),name);
        }
        const entry = join(old.out,'index.html');
        const wrong = readFileSync(entry,'utf8').replace('src="/arts-lab/','src="/security/');
        writeFileSync(entry,wrong+'<img src="/arts-lab/icon.svg">');
        assert.throws(()=>build('camp.js',old.out,false,slug),/previous/i);
    } finally {
        editions.delete(slug);
    }
    assert.throws(()=>build(undefined,undefined,false,slug),/edition/i);
    editions.set('../camp','Unsafe');
    try {
        assert.throws(()=>build(undefined,undefined,false,'../camp'),/edition/i);
    } finally {
        editions.delete('../camp');
    }
    const legacy = build(undefined, undefined, true);
    assert.equal(legacy.src, '/camp.js');
    const migrated = build('camp.js', legacy.out);
    assert.equal(readFileSync(join(migrated.out, 'camp.js'), 'utf8'), 'camp.js');
    const linked = mkdtempSync(join(tmpdir(), 'kvell-link-'));
    t.after(() => rmSync(linked, {recursive:true, force:true}));
    writeFileSync(join(linked, 'index.html'), readFileSync(join(first.out, 'index.html')));
    const dir = first.src.split('/')[1];
    symlinkSync(join(first.out, dir), join(linked, dir), 'junction');
    assert.throws(() => build('camp.js', linked), /directory/i);
    writeFileSync(join(first.out, first.src), 'unexpected');
    assert.throws(() => build('camp.js', first.out), /previous/i);
});

test('only selected departments appear in owner order with no implicit dependency', () => {
    const ids = ['security', 'camp', 'eclc', 'front-desk', 'fitness', 'facilities'];
    for (let mask = 1; mask < (1 << ids.length); mask++) {
        const chosen = ids.filter((_, i) => mask & (1 << i));
        assert.deepEqual([...selection(chosen).keys()], chosen);
    }
    for (const invalid of [[], ['camp', 'camp'], ['unknown'], ['../camp'], ['eclc', '']]) {
        assert.throws(() => selection(invalid));
    }
});

test('owner storage works across providers and preserves the first simultaneous save', async t => {
    const { departmentRequest, sqliteDepartment } = await import('./storage.ts');
    const { DatabaseSync } = await import('node:sqlite');
    const dir = mkdtempSync(join(tmpdir(), 'kvell-owner-'));
    const path = join(dir, 'departments.db');
    let db = new DatabaseSync(path);
    t.after(() => { db.close(); rmSync(dir, {recursive:true,force:true}); });
    const origin = 'https://center.invalid';
    const open = async id => sqliteDepartment(db,id);
    const call = (id, value, auth = open, from = origin) => departmentRequest(new Request(
        origin + '/api/kvell/v1/departments/' + id, value ? {
            method:'PUT', headers:{Origin:from,'Content-Type':'application/json'}, body:JSON.stringify(value)
        } : {}), auth);
    const first = {revision:1, value:{
        version:1, department:'camp', first:'2026-12-28', camp:'Test', start:'08:30', end:'16:30', breaks:0,
        units:['North'], groups:[{name:'Acorns',unit:0}], staff:[{name:'Lee',role:'Counselor'}],
        commands:[], log:[], requests:[], absenceDetails:[], approvals:[], dutyLog:[], messages:[], conversations:[]
    }};
    const blank={...first.value,version:2,department:'fitness',weeks:2,staff:[],groups:[],units:[]};
    assert.equal((await call('fitness',{revision:1,value:blank})).status,200);
    for(const edit of [{weeks:3},{first:'2027-01-04'}]){
        assert.equal((await call('fitness',{revision:2,value:{...blank,...edit}})).status,409);
    }
    assert.deepEqual((await (await call('fitness')).json()).value,blank);
    const denied = async () => null;
    assert.equal((await call('camp', null, denied)).status,403);
    assert.equal((await call('camp', first, denied)).status,403);
    assert.equal((await call('camp', first, open, 'https://other.invalid')).status,403);
    assert.equal((await call('missing')).status,404);
    assert.equal((await call('camp', {revision:1,value:null})).status,400);
    assert.equal((await call('camp', {revision:1,value:{text:'x'.repeat(2097152)}})).status,413);
    for (const id of ['security','front-desk','camp','facilities']) {
        assert.deepEqual(await (await call(id)).json(),{revision:0,value:null});
        const doc = {...first,value:{...first.value,department:id}};
        if(id==='front-desk'){
            assert.equal((await call(id,doc)).status,400);
            doc.value.first='2026-12-29';
        }
        const results = await Promise.all([call(id,doc),call(id,doc)]);
        assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    }
    db.close();
    db = new DatabaseSync(path);
    const second = {revision:2,value:{...first.value,camp:'New'}};
    for (const value of [{name:'broken'}, {...first.value,department:'security'}, {...first.value,commands:[['invalid']]}]) {
        assert.equal((await call('camp',{revision:2,value})).status,400);
    }
    assert.equal((await call('eclc',first)).status,400);
    assert.deepEqual(await (await call('camp')).json(),first);
    assert.equal((await call('camp',second)).status,200);
    assert.equal((await call('camp',first)).status,409);
    assert.deepEqual(await (await call('camp')).json(),second);
    assert.deepEqual((await (await call('security')).json()).value,{...first.value,department:'security'});
    assert.equal((await call('camp',second,async()=>{throw Error('offline');})).status,503);
    let row = null;
    const alternative = async () => ({
        load:async()=>row,
        commit:async(expected,value)=>{
            if (expected !== (row?.revision ?? 0)) return false;
            row = {revision:expected + 1,value};
            return true;
        }
    });
    assert.equal((await call('camp',first,alternative)).status,200);
    assert.deepEqual(await (await call('camp',null,alternative)).json(),first);
});

test('owner review survives an intervening hours check before disable and restart', async () => {
    const {trackEngine} = await import('./staffingState.ts');
    const fresh = () => {
        const raw = new WebAssembly.Instance(module).exports;
        assert.equal(raw.change(20,2,3,0),0);
        return raw;
    };
    const journal = [];
    const engine = trackEngine(fresh(),journal);
    assert.equal(engine.change(13,0,1,0),0);
    assert.equal(engine.change(10,0,0,0),0);
    assert.equal(engine.desk_hours(510,1020),0);
    assert.equal(engine.change(11,0,0,0),0);
    const reopened = trackEngine(fresh(),journal);
    assert.equal(reopened.camp_read(2,0,0),1);
    assert.equal(reopened.camp_read(3,0,0),0);
});

test('a losing editor sees recovery once and never reports queued saves as successful', async t => {
    const { openStorage } = await import('./storage.ts');
    const status = {}, warnings = [];
    const original = globalThis.fetch;
    t.after(() => {
        globalThis.fetch = original;
        delete globalThis.window;
        delete globalThis.document;
    });
    globalThis.window = { addEventListener() {} };
    globalThis.document = {
        getElementById: id => id === 'installation-status' ? status : null,
        createElement: () => ({setAttribute() {}, append() {}}),
        body: { replaceChildren: warning => warnings.push(warning) }
    };
    let writes = 0;
    globalThis.fetch = async (_, options) => {
        if (!options.body) return Response.json({revision:0,value:null});
        writes++;
        return writes === 1 ? Response.json({revision:1}) : new Response(null,{status:409});
    };
    const editor = await openStorage('camp');
    editor.save({name:'First'});
    assert.equal(await editor.confirmed(), true);
    editor.save({name:'Stale'});
    editor.save({name:'Queued'});
    assert.equal(await editor.confirmed(), false);
    assert.equal(writes, 2);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].textContent, /Another session saved first/);
    assert.throws(() => editor.save({name:'Retry'}), /Reload required/);
});

test('department examples keep stable job order, weekly rotations and independent editable lists', async () => {
    const {localProfile} = await import('./department.ts');
    const {jobs, groups} = localProfile('camp').example;
    assert.equal(groups.length, 14);
    assert.equal(jobs.length, 61);
    assert.deepEqual(jobs.slice(0,3).map(j=>j.weeks), [255,119,221]);
    for (let i=0; i<14; i++) {
        const team = jobs.slice(i*3,i*3+3);
        assert.ok(team.every(j => j.home === i+1));
        for (let w=0; w<8; w++) assert.ok(team.filter(j => j.weeks & (1<<w)).length >= 2);
        assert.ok(jobs[42+i].person.activity);
    }
    assert.deepEqual(jobs.slice(56).map(j=>j.person.headOf), [0,1,2,3,4]);
    for (const id of ['front-desk','security']) {
        const example = localProfile(id).example;
        assert.deepEqual(example.jobs.map(j=>j.home), [1,1,1,2,2,2,0]);
        example.groups[0].name = 'Edited';
        assert.notEqual(localProfile(id).example.groups[0].name, 'Edited');
    }
});

test('Fitness desk, gym and class share a schedule without double counting a trainer', async () => {
    const {localProfile} = await import('./department.ts');
    const {postPresence, coverageIntervals} = await import('./staffPlan.ts');
    const {example, posts, restrictions, shared} = localProfile('fitness');
    assert.equal(shared, false);
    assert.deepEqual(example.groups.map(g=>g.name), ['Fitness desk','Gym floor','Studio A']);
    assert.deepEqual(example.jobs.map(j=>j.home), [1,2,2,3,0,0]);
    assert.equal(example.jobs[posts.away.person].person.role,'Trainer');
    assert.deepEqual(restrictions,[{post:3,jobs:[4,6]}]);
    const spans = postPresence(1,{start:'08:30',end:'16:30'},posts.away).spans;
    assert.deepEqual(spans.map(s=>[s.start,s.end]),[['08:30','09:00'],['10:00','16:30']]);
    const {start,end,need} = posts.session;
    assert.deepEqual(coverageIntervals(start,end,0,need,[]).under,[{start,end,short:1}]);
    assert.deepEqual(coverageIntervals(start,end,0,need,[{person:5,start,end}]).under,[]);
});


test('Facilities permits a qualified overnight shift and refuses an uncleared replacement', async()=>{
    const {localProfile}=await import('./department.ts');
    const profile=localProfile('facilities');
    assert.deepEqual(profile.example.groups.map(g=>g.name),['Workshop','Plant room','Grounds']);
    assert.deepEqual([profile.shared,profile.room,profile.canImport],[false,undefined,false]);
    const {change,desk_hours:hours,desk_shift:shift}=new WebAssembly.Instance(module).exports;
    if (profile.overnight) assert.equal(change(28,510,990),0);
    for (const group of profile.example.groups) assert.equal(change(1),0,group.name);
    for (const {post,jobs} of profile.restrictions) {
        assert.equal(change(27,post,0),0);
        for (const id of jobs) assert.equal(change(27,post,id),0);
    }
    for (const {home} of profile.example.jobs) assert.equal(change(2,0,home),0);
    assert.equal(hours(1320,1800),0);
    assert.equal(shift(0,0,2,1440,1800,1320,1800),11);
    assert.equal(shift(0,0,1,1440,1800,1320,1800),0);
    assert.equal(shift(1,0,2,1440,1800,1320,1800),0);
});

test('a custom profile cannot select sharing or bypass post validation', async()=>{
    const {assignmentProfile,campProfile}=await import('./department.ts');
    const config={...campProfile,imports:'disabled',posts:[['North'],['South']],
        overnight:true,restrictions:[{post:1,jobs:[1,3]}],shared:true,room:0};
    const local=assignmentProfile(JSON.parse(JSON.stringify(config)));
    assert.deepEqual([local.room,local.shared,local.overnight],[undefined,false,true]);
    assert.deepEqual(local.example.groups,[{name:'North',unit:0},{name:'South',unit:1}]);
    assert.deepEqual(local.restrictions,[{post:1,jobs:[1,3]}]);
    for (const invalid of [{posts:[]},{posts:[[]]},{posts:[['<bad>']]},{posts:[['A','A']]},
        {overnight:'true'},{imports:'allowed'},{restrictions:[{post:0,jobs:[1]}]},
        {restrictions:[{post:1,jobs:[2]}]},{restrictions:[{post:1,jobs:[1,5]}]},
        {restrictions:[{post:1,jobs:[1]},{post:1,jobs:[1,2]}]}])
        assert.throws(()=>assignmentProfile({...config,...invalid}));
});

test('local examples cannot open installed storage or reserve a shared shift', async()=>{
    const {departmentRequest,sqliteDepartment,openStorage}=await import('./storage.ts');
    const {installedSelection}=await import('./editions.ts');
    assert.throws(()=>installedSelection(['camp','maintenance-lab']),/Choose each/);
    assert.throws(()=>sqliteDepartment({},'maintenance-lab'),/Choose each/);
    await assert.rejects(openStorage('maintenance-lab'),/Choose each/);
    let calls=0;
    for (const method of ['GET','PUT']) {
        const request=new Request('https://example.invalid/api/kvell/v1/departments/maintenance-lab',
            {method,headers:{Origin:'https://example.invalid'}});
        const result=await departmentRequest(request,async()=>{calls++;return null;});
        assert.equal(result.status,404);
    }
    assert.equal(calls,0);
    const state={revision:0,expires:100,rows:[],monday:'2027-01-04'};
    const attempt=department=>reserve(state,{revision:0,book:{department,person:0,place:0,start:0,end:1,day:0}},1);
    assert.equal(attempt(5),400);
    assert.equal(attempt(0).rows.length,1);
});

test('a delegated Camp placement grants neither department reads nor other writes', async t => {
    const {departmentRequest,sqliteDepartment}=await import('./storage.ts');
    const {DatabaseSync}=await import('node:sqlite');
    const dir=mkdtempSync(join(tmpdir(),'kvell-placement-'));
    const path=join(dir,'camp.db');
    let db=new DatabaseSync(path);
    t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
    const store=()=>sqliteDepartment(db,'camp');
    const owner=async()=>store();
    const origin='https://center.invalid';
    const call=(grant,body,id='camp')=>departmentRequest(new Request(origin+'/api/kvell/v1/departments/'+id,
        body ? {method:'PUT',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)} : {}),grant);
    const read=async()=> (await call(owner)).json();
    const seed={revision:1,value:{
        version:1,department:'camp',first:'2026-12-28',camp:'Test',start:'08:30',end:'16:30',breaks:0,
        units:['North'],groups:[{name:'Acorns',unit:0},{name:'Oak',unit:0}],staff:[{name:'Lee',role:'Counselor'}],
        commands:[],log:[],requests:[],absenceDetails:[],approvals:[],dutyLog:[],messages:[],conversations:[]
    }};
    const move={revision:2,assignment:{person:0,target:1,date:'2026-12-28'}};
    let available=true,fail='',arrived=0;
    const both=Promise.withResolvers();
    const delegate=async()=>({
        kind:'assign-group',actor:'Synthetic director',load:()=>store().load(),
        allows:async action=>action.person===0 && action.date===move.assignment.date,
        seed(){
            const raw=new WebAssembly.Instance(module).exports;
            for(const op of [1,1,2])assert.equal(raw.change(op,0,0,0),0);
            return raw;
        },
        async commitIfAvailable(action,expected,value){
            if(!available)return false;
            if(fail==='before')throw Error('offline');
            if(expected===1){
                if(++arrived===2)both.resolve();
                await both.promise;
            }
            const saved=await store().commit(expected,value);
            if(fail==='after')throw Error('lost response');
            return saved;
        },
    });
    const { campPlacement } = await import('./department.ts');
    for (const [role, otherRole, relief] of [
        ['Counselor', false, true],
        ['Counselor in training', false, false],
        ['Unit head', true, false],
        ['Specialist', true, false],
        ['Director', true, false],
        ['Unknown', true, false],
    ]) {
        assert.deepEqual(campPlacement(role), { otherRole, relief }, role);
        const grant = await delegate();
        const value = { ...seed.value, staff: [{ name: 'Lee', role }] };
        const response = await call(async () => ({
            ...grant, load: async () => ({ revision: 1, value }), commitIfAvailable: async () => true,
        }), move);
        assert.equal(response.status, relief ? 200 : 403, role);
    }
    assert.equal((await call(owner,seed)).status,200);
    assert.equal((await call(delegate)).status,403);
    assert.equal((await call(delegate,move,'security')).status,403);
    assert.equal((await call(delegate,{revision:2,value:{...seed.value,camp:'Other'}})).status,403);
    for(const body of [{...move,value:seed.value},{...move,role:'Owner'},
        {...move,assignment:{...move.assignment,commands:[['change',13,0,1,0]]}},
        {...move,assignment:{...move.assignment,target:0}},
        {...move,assignment:{...move.assignment,person:0.5}}]){
        assert.equal((await call(delegate,body)).status,400);
    }
    assert.equal((await call(delegate,{...move,assignment:{...move.assignment,date:'2026-12-29'}})).status,403);
    const absent=async()=>{
        const grant=await delegate();
        const raw=grant.seed();
        assert.equal(raw.change(3,0,0xffffffff,0),0);
        return {...grant,seed:()=>raw};
    };
    assert.equal((await call(absent,move)).status,409);
    available=false;
    assert.equal((await call(delegate,move)).status,409);
    available=true;
    fail='before';
    assert.equal((await call(delegate,move)).status,503);
    assert.deepEqual(await read(),seed);
    fail='';
    const moves=[move,{...move,assignment:{...move.assignment,target:2}}];
    const results=await Promise.all(moves.map(body=>call(delegate,body)));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    const winner=results.findIndex(r=>r.status===200);
    assert.deepEqual(await results[winner].json(),{revision:2});
    const saved=await read();
    assert.deepEqual(saved.value.commands,[['change',3,0,winner+1,0]]);
    assert.equal(saved.value.log[0].by,'Synthetic director');
    assert.deepEqual(saved.value.conversations[0].baseline,{place:'Unassigned',hours:'8:30 AM–4:30 PM'});
    assert.deepEqual(saved.value,{...seed.value,commands:saved.value.commands,log:saved.value.log,conversations:saved.value.conversations});
    const retry={...moves[1-winner],revision:3};
    fail='after';
    assert.equal((await call(delegate,retry)).status,503);
    db.close();
    db=new DatabaseSync(path);
    fail='';
    assert.equal((await call(delegate,retry)).status,409);
    const recovered=await read();
    assert.equal(recovered.revision,3);
    assert.deepEqual(recovered.value.commands,[...saved.value.commands,['change',3,0,2-winner,0]]);
    assert.equal(recovered.value.log.length,2);
    assert.equal((await call(owner,{revision:4,value:{...recovered.value,camp:'Renamed'}})).status,200);
    assert.equal((await read()).value.camp,'Renamed');
});

test('Every department has an architecture review and a regression check', async () => {
    const {editions,localExamples}=await import('./editions.ts');
    const reviews=JSON.parse(readFileSync('docs/engineering/department-reviews.json','utf8'));
    const ids=['eclc',...editions.keys(),...localExamples.map(profile=>profile.id)];
    const check=(names,records)=>{
        assert.deepEqual(Object.keys(records).sort(),[...names].sort(),
            'Run Improve Codebase Architecture and the bug regression loop in docs/engineering/department-template.md');
        for(const id of names){
            const [shared,exception,proof,scenarios]=records[id];
            assert(shared?.trim() && exception?.trim() && shared!==exception,id);
            assert.match(proof,/^(?:scripts|core|cloudflare)\/[a-zA-Z0-9_/-]+(?:\.test|\/verify)\.m?[jt]s$/);
            assert(Array.isArray(scenarios) && scenarios.length && scenarios.every(name=>typeof name==='string' && name.trim()),
                'Missing regression scenario for '+id);
            assert.equal(new Set(scenarios).size,scenarios.length,'Duplicate regression scenario for '+id);
        }
    };
    check(ids,reviews);
    assert.throws(()=>check(ids,{...reviews,camp:[...reviews.camp.slice(0,3),[]]}),/Missing regression scenario/);
    assert.throws(()=>check([...ids,'unreviewed'],reviews),/Improve Codebase Architecture/);
    assert.throws(()=>check(ids,{...reviews,camp:['shared','',reviews.camp[2]]}));
});

test('a new time off request after a sparse restore can be decided without changing its neighbor',async()=>{
    const {planLeave}=await import('./seasonalLeave.ts');
    const restored={...pending,id:'request2',text:'Prior request'};
    const added=planLeave([request({...pending,id:'',text:'New request'})],{...leaveState,requests:[restored]});
    const latest=added.requests[1];
    const decided=planLeave([request({...latest,status:'notApproved'})],{...leaveState,...added});
    assert.deepEqual(decided.requests[0],restored);
    assert.equal(decided.requests[1].status,'notApproved');
    assert.notEqual(latest.id,restored.id);
});

test('restored references cannot acquire a new time off decision',async()=>{
    const {planLeave}=await import('./seasonalLeave.ts');
    const prior={...pending,id:'request2',replacesId:'request3'};
    const recorded={id:'a',teacherId:'1',date:dates[0],requestId:'request4'};
    const state={...leaveState,requests:[prior],absences:[recorded]};
    const added=planLeave([request({...pending,id:'',text:'New request'})],state);
    const latest=added.requests[1];
    const approved={...latest,status:'accepted',startDate:dates[1],endDate:dates[1]};
    const decided=planLeave([request(approved),{type:'saveRecord',kind:'absence',
        record:{teacherId:'1',date:dates[1],requestId:latest.id}}],{...state,...added});
    assert.deepEqual(decided.absences[0],recorded);
    assert.deepEqual(decided.requests[0],prior);
    assert.notEqual(latest.id,prior.replacesId);
    assert.notEqual(latest.id,recorded.requestId);
});

test('daily rows pair assignments with names and keep imported text literal', () => {
    const view = JSDOM.fragment(staffSummary({
        kind:'day', metadata:['Camp & Club','Wed 30'], rows:[
            {label:'A <B>', names:['Sam <Lee>', 'Jo (shared) 9:00 AM–12:00 PM']},
            {label:'Pines', names:[]}
        ]
    }));
    assert.equal(view.querySelector('p:not(.sr)').textContent, 'Camp & Club · Wed 30');
    assert.equal(view.querySelectorAll('.kv-staff-value br').length,1);
    assert.deepEqual([...view.querySelectorAll('.kv-staff-row')].map(row =>
        [...row.children].map(cell=>cell.textContent)), [
        ['A <B>', 'Sam <Lee>\nJo (shared) 9:00 AM–12:00 PM'],
        ['Pines', 'No assignment']
    ]);
    assert.equal(view.querySelector('details'), null);
});

test('weekly groups disclose daily assignments behind staff counts', () => {
    const view = JSDOM.fragment(staffSummary({
        kind:'week', metadata:['Camp','Dec 28–Jan 1'], units:[{
            label:'East <Unit>', groups:[
                {label:'Oaks', count:2, days:[{label:'Mon 28', names:['Joe','Pat']}]},
                {label:'Pines', count:0, days:[{label:'Mon 28', names:[]}]}
            ]
        }]
    }));
    assert.equal(view.querySelector('h3').textContent, 'East <Unit>');
    assert.deepEqual([...view.querySelectorAll('details > summary')].map(row =>
        [...row.children].map(cell=>cell.textContent)), [['Oaks','2 staff'],['Pines','0 staff']]);
    assert.deepEqual([...view.querySelectorAll('details div.kv-staff-row')].map(row =>
        [...row.children].map(cell=>cell.textContent)), [['Mon 28','Joe\nPat'],['Mon 28','No assignment']]);
});

test('post and job identities survive every order and area boundary', async()=>{
    const { localExamples } = await import('./editions.ts');
    const { localAssignment } = await import('./department.ts');
    const base = localExamples[0];
    const workshop = {id:'shop',name:'Workshop'};
    const plant = {id:'plant',name:'Plant room',jobs:['plant','grounds','relief-1']};
    const grounds = {id:'grounds',name:'Grounds'};
    const all = [workshop,plant,grounds];
    const compile = (posts)=>localAssignment({...base,posts});
    for(const first of all){
        const rest=all.filter(p=>p!==first);
        for(const pair of [rest,rest.toReversed()]){
            const order=[first,...pair];
            const result=compile([[first],pair]);
            const [rule]=result.restrictions;
            assert.equal(result.example.groups[rule.post-1].name,'Plant room');
            assert.deepEqual(rule.jobs.map(i=>order[i-1]?.id ?? 'relief-'+(i-order.length)),plant.jobs);
            assert.equal(result.shared,false);
        }
    }
    for(const change of [{id:'shop'},{id:'relief-1'},{jobs:['plant','unknown']},{jobs:['plant','plant']},
        {jobs:['plant','relief-2']},{jobs:['shop']},{jobs:[2]},{id:''}]){
        assert.throws(()=>compile([[workshop,{...plant,...change},grounds]]));
    }
    assert.throws(()=>localAssignment({...base,restrictions:[{post:2,jobs:[2]}]}));
    assert.throws(()=>compile([['Plant room']]));
});

test('coverage counts each job once per window and keeps namesakes and shared staff distinct', async()=>{
    const {gridPeople,gridWindows}=await import('./staffPlan.ts');
    const [evening,morning]=gridWindows('22:00','30:00');
    const person={name:'Sam',start:'22:00',end:'24:00'};
    const local=[{...person,id:0},{...person,id:1},{...person,id:1,start:'24:00',end:'25:00'}];
    const shared=[{...person,person:0},{...person,person:0,start:'23:00'}];
    const roster=window=>gridPeople(window,local,[{personName:'Lee'}],shared);
    assert.deepEqual(roster(evening),[{id:'1',name:'Sam'},{id:'2',name:'Sam'},{name:'Lee'},{name:'Sam'}]);
    assert.deepEqual(roster(morning),[{id:'2',name:'Sam'},{name:'Lee'}]);
});

test('Coverage crosses months at the nearest open date without wrapping the season', async () => {
    const { departmentCalendar } = await import('./calendar.ts');
    const { adjacent, seasonDates } = departmentCalendar([2,3,4,5,6], new Date(2026,11,29));
    assert.equal(adjacent(0,'month',-1),-1);
    assert.equal(seasonDates[adjacent(0,'month',1)],'2027-01-01');
    assert.equal(seasonDates[adjacent(4,'month',-1)],'2026-12-31');
    assert.equal(seasonDates[adjacent(4,'week',1)],'2027-01-09');
    assert.equal(seasonDates[adjacent(4,'rooms',1)],'2027-01-05');
    assert.equal(adjacent(39,'month',1),-1);
});
import './organization.test.mjs';

test('Restoring an overnight post does not draft a change for a clock format alone', async()=>{
    const {restoreThreads}=await import('./staffingState.ts');
    const {nextNotice}=await import('./assignmentMessages.ts');
    const old={place:'Gate · 22:00–06:00 next day · Patrol 00:15–00:45 next day',hours:''};
    const state={messages:[],staff:[{}],conversations:[{i:0,d:0,last:old,baseline:old}]};
    const thread=restoreThreads(state).get('0:0');
    const now={hours:'',place:'Gate · 10:00 PM–6:00 AM next day · Patrol 12:15 AM–12:45 AM next day'};
    assert.equal(nextNotice(thread.last,now).action,'same');
    assert.equal(nextNotice(thread.last,{...now,place:now.place.replace('6:00','6:15')}).action,'draft');
    assert.equal(thread.baseline.place,now.place);
    assert.match(old.place,/22:00–06:00/);
});
import './supervision.test.mjs';

test('Security requires shared entrance clearance independently of scheduling permissions',()=>{
    const entrance={day:1,department:5,person:1,place:0};
    const assigned=book(state,entrance);
    assert.equal(assigned.rows.length,1);
    for(const patch of [{person:0},{person:2},{place:1},{day:40},{qualified:true}])
        assert.equal(book(state,{...entrance,...patch}),400);
    assert.equal(book(assigned,{...entrance,department:0}),409);
    assert.equal(book(assigned,{...entrance,department:0,start:4,end:5}).rows.length,2);
});

test('shared Visitor gate needs its own clearance and preserves daytime department boundaries',async()=>{
    const {times,qualified,timeIndices,overnightQualified}=await import('./room.ts');
    const gate={day:1,department:5,person:2,place:1};
    assert.equal(book(state,gate).rows.length,1);
    for(const patch of [{person:0},{person:1},{place:0},{place:2},{overnight:true}])
        assert.equal(book(state,{...gate,...patch}),400);
    assert.deepEqual([0,1,2].map(p=>[qualified(5,p),qualified(5,p,0),qualified(5,p,1),overnightQualified(p)]),
        [[false,false,false,false],[true,true,false,true],[true,false,true,true]]);
    assert.equal(times[132],'18:00');
    assert.equal(times[10],'07:00');
    assert.equal(times.length,288);
    assert.equal(new Set(times).size,288);
    assert.deepEqual(timeIndices(5).map(i=>times[i]),Array.from({length:288},(_,i)=>new Date(i*300000).toISOString().slice(11,16)));
    for(const department of [0,1,2,3,4]){
        const other={...gate,department,place:0,start:10,end:132};
        assert.equal(book(state,other).rows.length,1);
        assert.equal(timeIndices(department).length,133);
        for(const patch of [{start:times.indexOf('06:55')},{end:times.indexOf('18:05')},{start:4,end:0}])
            assert.equal(book(state,{...other,...patch}),400);
    }
});

test('shared night watch blocks both dates in either order, releases atomically and never spills into Monday',async()=>{
    const {times,project}=await import('./room.ts');
    const hours=(start,end)=>({start:times.indexOf(start),end:times.indexOf(end)});
    for(const [person,place] of [[1,0],[2,1]]){
        const night={person,place,department:5,day:4,...hours('23:55','08:05')};
        const desk={person,place:0,department:2,day:40,...hours('08:00','09:00')};
        const saved=book(state,night);
        assert.equal(saved.rows.length,1);
        assert.equal(book(state,{...night,end:night.start}),400);
        assert.equal(book(state,{...night,person:0}),400);
        assert.equal(book(saved,desk),409);
        assert.equal(book(book(state,desk),night),409);
        assert.equal(book(saved,{...desk,start:night.end}).rows.length,2);
        assert.equal(book(saved,{...night,day:5,...hours('07:00','09:00')}).rows.length,2);
        assert.equal(book(saved,{...night,...hours('23:50','00:00')}),409);
        assert.equal(reserve(saved,{release:1,revision:0},124),409);
        assert.deepEqual(saved.rows,[{...night,id:1}]);
        assert.equal(book(reserve(saved,{release:1,revision:1},125),desk).rows.length,1);
        assert.deepEqual(project(night,4),{start:'23:55',end:'24:00'});
        assert.deepEqual(project(night,4,true),{start:'23:55',end:'32:05'});
        assert.deepEqual(project(night,40),{start:'00:00',end:'08:05'});
        assert.deepEqual(project(desk,4,true),{start:'32:00',end:'33:00'});
        assert.equal(project(night,5),undefined);
        assert.equal(project({...night,end:times.indexOf('00:00')},40),undefined);
        assert.equal(book(book(state,{...night,day:0}),{...desk,day:1}),409);
        assert.equal(book(book(state,{...night,day:39}),{...desk,day:47}),409);
    }
});

test('new installed staffing starts with no fixture jobs or groups and keeps a partial setup',async()=>{
    const {readState}=await import('./staffingState.ts');
    for(const department of editions.keys()){
        const state={version:2,department,first:'2027-06-02',weeks:3,camp:'Center',start:'08:30',end:'16:30',breaks:0,
            commands:[],units:[],groups:[],staff:[],log:[],requests:[],messages:[],conversations:[],dutyLog:[],absenceDetails:[],approvals:[]};
        assert.deepEqual(readState(state,department),state);
        assert.throws(()=>readState({...state,version:1},department));
        assert.throws(()=>readState({...state,weeks:0},department));
        assert.throws(()=>readState({...state,weeks:9},department));
        assert.throws(()=>readState({...state,first:'9999-12-31'},department));
        const partial={...state,units:['North']};
        assert.deepEqual(readState(partial,department),partial);
    }
});
test('an owner-created restricted post never inherits a fixture clearance',()=>{
    const {change,camp_read:read}=new WebAssembly.Instance(module).exports;
    assert.equal(change(1,0,1,0),0);
    assert.equal(change(21,0,0,7),0);
    assert.equal(read(35,0,1),0);
});
