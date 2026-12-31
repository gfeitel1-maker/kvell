import test from 'node:test';
import assert from 'node:assert/strict';
import { departmentCalendar } from './calendar.ts';
import { assignmentProfile, campProfile } from './department.ts';

const shifted = [2, 3, 4, 5, 6];

test('Camp keeps Monday through Friday and starts next week on Saturday', () => {
    const profile = assignmentProfile(campProfile);
    assert.deepEqual(profile.weekdays, [1, 2, 3, 4, 5]);
    const season = departmentCalendar(profile.weekdays, new Date(2026, 11, 26));
    assert.equal(season.firstDay, 0);
    assert.equal(season.weekRange(0), 'Dec 28–Jan 1');
    assert.equal(season.seasonDates[39], '2027-02-19');
    assert.equal(season.weekdayName(3), 'Thursday');
});

test('Saturday belongs to the current shifted week, Sunday and Monday roll forward', () => {
    const profile = assignmentProfile({ ...campProfile, weekdays: shifted });
    assert.equal(profile.shared, false);
    const calendar = day => departmentCalendar(profile.weekdays, new Date(2026, 11, day, 23, 59));
    const season = calendar(26);
    assert.equal(season.firstDay, 4);
    assert.equal(profile.weekdays[season.firstDay], 6);
    assert.equal(season.weekdayName(3), 'Friday');
    assert.deepEqual(season.weekDays(0), ['Tue 22', 'Wed 23', 'Thu 24', 'Fri 25', 'Sat 26']);
    assert.equal(season.weekRange(1), 'Dec 29–Jan 2');
    for (const day of [27, 28, 29]) {
        const next = calendar(day);
        assert.equal(next.firstDay, 0);
        assert.deepEqual(next.weekDates(0), ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    }
});

test('all forty engine slots follow the open weekdays through the March time change', () => {
    for (const weekdays of [[1, 2, 3, 4, 5], shifted]) {
        const season = departmentCalendar(weekdays, new Date(2026, 2, 4));
        assert.equal(season.seasonDates[season.firstDay], '2026-03-04');
        assert.equal(new Set(season.seasonDates).size, 40);
        assert.equal(season.lastSlot(7), 39);
        season.seasonDates.forEach((date, i) => {
            const w = Math.floor(i / 5), d = i % 5;
            assert.equal(season.slot(w, d), i);
            assert.equal(season.weekOf(i), w);
            assert.equal(season.dayOf(i), d);
            assert.equal(new Date(date).getUTCDay(), weekdays[d]);
            assert.equal(season.weekDates(w)[d], date);
        });
    }
});

test('unsupported or malformed schedules fail before installation', () => {
    for (const weekdays of [null, '12345', [], [1, 2, 3, 4], [1, 2, 3, 4, 6],
        [1, 2, 2, 4, 5], [2, 3, 4, 5, '6'], [0, 1, 2, 3, 4], [1, 2, 3, 4, 5, 6]]) {
        assert.throws(() => assignmentProfile({ ...campProfile, weekdays }), /Invalid assignment weekdays/);
    }
});

test('Friday coverage continues into Saturday without leaking extended hours into the daily grid or plan', async () => {
    const { gridWindows, clockSpan, staffPlan, coverageIntervals, gridSpans } = await import('./staffPlan.ts');
    const staffing = coverageIntervals('22:00','30:00',0,1,[{start:'23:00',end:'25:30'}]);
    const windows = gridWindows('22:00','30:00');
    assert.deepEqual(windows.map(w => gridSpans(staffing.staffing,w)), [
        [{start:'22:00',end:'23:00',have:0,need:1},{start:'23:00',end:'24:00',have:1,need:1}],
        [{start:'00:00',end:'01:30',have:1,need:1},{start:'01:30',end:'06:00',have:0,need:1}],
    ]);
    assert.equal(gridWindows('22:00','24:00').length,1);
    assert.equal(gridWindows('08:30','16:30').length,1);
    assert.equal(clockSpan('22:00','30:00'),'10:00 PM–6:00 AM next day');
    assert.equal(clockSpan('24:30','25:30'),'12:30 AM–1:30 AM next day');
    const summary = staffPlan({center:'Campus',date:'Fri, Jan 1',hours:'10:00 PM–6:00 AM next day',
        groups:[{name:'Gate',people:[],gaps:staffing.under}], minimum:1, duties:[], uncovered:[],absent:[],unassigned:[]}).summary;
    assert.match(summary,/1:30 AM–6:00 AM next day/);
    assert.doesNotMatch(summary,/25:30|30:00/);
});

test('Overnight shifts count patrol only where it overlaps each date', async () => {
    const { postPresence } = await import('./staffPlan.ts');
    const patrol={person:0,start:'15:45',end:'16:15',label:'Patrol'};
    const shift={start:'16:00',end:'39:55'};
    assert.deepEqual(postPresence(0,shift,patrol).spans,[{person:0,start:'16:15',end:'39:45'}]);
    assert.deepEqual(postPresence(1,shift,patrol).spans,[{person:1,...shift}]);
});

test('The shift editor shows the next day and submits ordinary wall times for handoffs and relief', async () => {
    const { deskEditor } = await import('./deskEditor.ts');
    const pending=new Map();
    const initial=deskEditor({
        day:4,open:'22:00',close:'30:00',spares:()=>[{id:6,name:'Ivy'}],eligible:()=>true,
        posts:[{id:2,name:'Gate',base:1,at:'25:00',peak:2,
            people:[{id:3,index:1,name:'Kai',start:'24:30',end:'30:00'}],
            gaps:[{start:'25:00',end:'26:30',short:1}]}],
    },pending);
    assert.doesNotMatch(initial,/data-action="(?:shift|split|remove):/);
    assert.match(initial,/Kai/);
    assert.deepEqual([...pending.keys()],['3:2:4:1']);
    const html=initial+pending.get('3:2:4:1')();
    const fields=Array.from(html.matchAll(/<input [^>]*name="([^"]+)" value="([^"]*)"/g), ([,key,value])=>[key,value]);
    assert.match(html,/class="kv-field"/);
    assert.match(html,/12:30 AM–6:00 AM next day/);
    assert.match(html,/1:00 AM–2:30 AM next day/);
    assert.ok(fields.some(([key,value])=>key==='at'&&value==='01:00'));
    assert.ok(fields.some(([key,value])=>key==='start'&&value==='00:30'));
    assert.ok(fields.some(([key,value])=>key==='end'&&value==='02:30'));
    assert.ok(fields.every(([,value])=>!value.includes(':')||value<'24:00'));
});

test('Staffing restores the original service dates and one live message per conversation', async () => {
    const { readState, restoreThreads } = await import('./staffingState.ts');
    const state = {
        version:1, department:'security', first:'2026-12-28', camp:'Security', start:'22:00', end:'30:00', breaks:0,
        units:['Campus'], groups:[{name:'Gate',unit:0}], staff:[{name:'Lee',role:'Officer'}],
        commands:[], log:[], requests:[], absenceDetails:[], approvals:[], dutyLog:[],
        messages:[{id:'one',teacherId:'1',date:'2027-01-01',status:'draft'}],
        conversations:[{i:0,d:4,last:{place:'Gate',hours:''},baseline:{place:'',hours:''},notice:'one'}],
    };
    const saved = readState(structuredClone(state),'security');
    assert.equal(departmentCalendar([1,2,3,4,5], new Date(saved.first+'T12:00:00')).seasonDates[4], '2027-01-01');
    const threads = restoreThreads(saved);
    threads.get('0:4').notice.status='sent';
    assert.equal(saved.messages[0].status,'sent');
    for (const bad of [null, {version:2}, {department:'camp'}, {first:'2026-02-30'}, {groups:[{name:'x',unit:2}]},
        {breaks:7}, {messages:[]}, {staff:[]}, {log:[null]}]) {
        assert.throws(()=>restoreThreads(readState(bad && {...state,...bad}, 'security')));
    }
});

test('Only successful staffing mutations replay, and restoration never opens as owner', async () => {
    const { trackEngine } = await import('./staffingState.ts');
    const calls=[];
    const raw={change:(op,i,v,d)=>{calls.push([op,i,v,d]);return i===99 ? 1:0;},desk_hours:()=>0,camp_read:()=>42};
    const commands=[];
    const engine=trackEngine(raw,commands);
    engine.change(3,99,1,0);
    engine.change(3,0,4294967295,0);
    engine.desk_hours(1320,1800);
    engine.change(13,0,1,0);
    engine.change(10,0,0,0);
    assert.equal(engine.camp_read(),42);
    assert.deepEqual(commands,[['change',3,0,4294967295,0],['desk_hours',1320,1800]]);
    engine.change(11,0,0,0);
    assert.deepEqual(commands.slice(2),[['change',13,0,1,0],['change',10,0,0,0],['change',11,0,0,0]]);
    calls.length=0;
    trackEngine(raw,commands);
    assert.deepEqual(calls,[[3,0,4294967295,0],[13,0,1,0],[10,0,0,0],[11,0,0,0],[13,0,0,0]]);
    for (const invalid of [['change',3,99,1,0],['change',3,-1,0,0],['change',3],['change',20,1,1,0],
        ['toString'], ['camp_read',1,0,0], ['desk_hours',-1,6]]) {
        assert.throws(()=>trackEngine(raw,[invalid]));
    }
});

const defaults = {
    sessions:[{ label:'Strength class', start:'10:00', end:'11:00', days:[0,1,2,3,4] }],
    training:[{ person:1, start:'09:00', end:'10:00', days:[0,1,2,3,4] }],
};

import { fitnessForm, readFitness, validateFitness } from './fitness.ts';

const fitnessTeam = [{name:'A', role:'Attendant'}, {name:'B', role:'Trainer'}, {name:'C', role:'Trainer'}];
const checkedFitness = value => validateFitness(value, '08:00', '18:00', fitnessTeam);

test('Fitness keeps class days independent of training days and can turn training off', () => {
    const data = new FormData();
    for (const [key,value] of Object.entries({
        classLabel:' Ride & Stretch ', sessionStart:'08:00', sessionEnd:'08:45',
        trainer:'2', awayStart:'17:00', awayEnd:'18:00',
    })) data.set(key,value);
    data.append('sessionDay','0');
    data.append('sessionDay','4');
    data.append('awayDay','2');
    const saved = checkedFitness(readFitness(data));
    assert.deepEqual(saved, {
        sessions:[{label:'Ride & Stretch', start:'08:00', end:'08:45', days:[0,4]}],
        training:[{person:2, start:'17:00', end:'18:00', days:[2]}],
    });
    const html = fitnessForm(saved, fitnessTeam);
    assert.match(html,/Ride &amp; Stretch/);
    assert.equal(html.match(/ checked/g)?.length,3);
    data.delete('awayDay');
    assert.deepEqual(checkedFitness(readFitness(data)), {...saved,training:[{...saved.training[0],days:[]}]});
});

test('Fitness rejects invalid times, weekdays and trainer choices without changing defaults', () => {
    for (const patch of [{start:'07:59'}, {end:'18:01'}, {start:'10:60'}, {end:'10:00'},
        {days:[1,1]}, {days:[5]}, {days:['0']}, {label:' '}]) {
        assert.throws(() => checkedFitness({...defaults,sessions:[{...defaults.sessions[0],...patch}]}));
    }
    for (const person of [0,3,'1']) {
        assert.throws(() => checkedFitness({...defaults,training:[{...defaults.training[0],person}]}));
    }
    assert.deepEqual(checkedFitness(defaults),defaults);
});

test('a former trainer may have a disabled block but cannot be scheduled', () => {
    const migrated = {...defaults,training:[{...defaults.training[0],days:[]}]};
    const staff = [{name:'A',role:'Attendant'},{name:'B',role:'Attendant'}];
    assert.deepEqual(validateFitness(migrated,'10:00','16:00',staff),migrated);
    assert.throws(()=>validateFitness(defaults,'08:00','16:00',staff),/trainer/);
});

test('legacy Fitness upgrades both collections and rejects partial or excessive schedules', () => {
    const session = defaults.sessions[0], away = defaults.training[0];
    assert.deepEqual(checkedFitness({session,away}),defaults);
    assert.throws(() => checkedFitness({sessions:[],away}));
    assert.throws(() => checkedFitness({...defaults,training:Array(33).fill({...away,days:[]})}));
    assert.deepEqual(checkedFitness({sessions:[],training:[]}),{sessions:[],training:[]});
});

test('Fitness shares a studio, separates trainers and permits adjoining or alternate days', () => {
    const first = {...defaults.sessions[0],days:[1,3]};
    const trainer = defaults.training[0];
    const plan = {
        sessions:[first,{...first,days:[0,2]},{...first,start:'11:00',end:'12:00'}],
        training:[trainer,{...trainer,person:2},{...trainer,start:'10:00',end:'11:00'}],
    };
    assert.deepEqual(checkedFitness(plan),plan);
    assert.throws(() => checkedFitness({...plan,sessions:[first,{...first,start:'10:59',end:'12:00',days:[3]}]}),/overlaps.*Thursday/);
    assert.throws(() => checkedFitness({...plan,training:[trainer,{...trainer,start:'08:00',end:'11:00'}]}),/overlaps.*Monday/);
});

test('additional recurring Fitness rows keep their own days and trainer', () => {
    const data = new FormData();
    for (const [key,value] of Object.entries({
        classLabel:'Spin',sessionStart:'09:00',sessionEnd:'10:00',sessionDay:'3',
        classLabel1:'Cycle',sessionStart1:'09:00',sessionEnd1:'10:00',sessionDay1:'1',
        trainer:'1',awayStart:'11:00',awayEnd:'12:00',awayDay:'1',
        trainer1:'2',awayStart1:'11:00',awayEnd1:'12:00',awayDay1:'1',
    })) data.set(key,value);
    const saved = checkedFitness(readFitness(data));
    assert.deepEqual(saved.sessions.map(s=>[s.label,s.days]),[['Spin',[3]],['Cycle',[1]]]);
    assert.deepEqual(saved.training.map(s=>s.person),[1,2]);
});

test('Coverage agrees with a minute-by-minute roster at every boundary', async () => {
    const { coverageIntervals } = await import('./staffPlan.ts');
    const clock = n => '09:' + String(n).padStart(2,'0');
    // Fixed examples in minutes after 09:00. Local and shared IDs use opposite signs.
    for (const shifts of [
        [], [[0,0,30]], [[1,5,20]], [[1,0,15],[2,15,30]], [[1,0,15],[1,10,25]],
        [[0,3,18],[0,7,16],[-1,3,18]], [[1,0,30],[2,10,20]], [[0,10,10],[2,25,5]],
        [[2,0,5],[3,25,30]], [[2,0,30],[2,10,15],[-3,10,26],[1,16,18]],
    ]) {
        const actual = coverageIntervals(clock(5),clock(25),1,2,
            shifts.map(([person,a,b])=>({person,start:clock(a),end:clock(b)})),{start:clock(15),need:3});
        const counts=[];
        for(let minute=5;minute<25;minute++){
            const present=new Set();
            for(const [person,a,b] of shifts)if(a<=minute && minute<b)present.add(person);
            const have=1+present.size, need=minute<15?2:3;
            const here=s=>s.start<=clock(minute) && clock(minute)<s.end;
            counts.push(have);
            assert.deepEqual(actual.staffing.filter(here).map(s=>[s.have,s.need]),[[have,need]]);
            assert.deepEqual(actual.under.filter(here).map(s=>s.short),have<need?[need-have]:[]);
        }
        assert.equal(actual.lowest,Math.min(...counts));
    }
});

test('Coverage looks up relief only for gaps and checks each choice once per post', async () => {
    const { deskEditor }=await import('./deskEditor.ts');
    const calls=[], checks=[];
    const post={name:'Gate',base:1,at:'12:00',peak:2,people:[]};
    const html=deskEditor({day:0,open:'08:00',close:'16:00',
        spares:id=>{calls.push(id);return [{id:4,name:'Kai'},{id:5,name:'Lou'}];},
        eligible:(id,g)=>{checks.push([id,g]);return id===4;},
        posts:[{...post,id:1,gaps:[]},{...post,id:2,gaps:[
            {start:'09:00',end:'10:00',short:1},{start:'13:00',end:'14:00',short:1}]}]},new Map());
    assert.deepEqual(calls,[2]);
    assert.deepEqual(checks,[[4,2],[5,2]]);
    assert.equal(html.match(/disabled[^>]*>Lou/g)?.length,2);
    assert.equal(html.match(/data-action="relieve:2:0:[01]"/g)?.length,2);
});

test('An overnight handoff needs a different cleared post, while an extra shift may reuse the post', async () => {
    const { deskEditor } = await import('./deskEditor.ts');
    const shift = {id:3,index:0,name:'Kai',start:'22:00',end:'26:00'};
    const posts = ['Gate','Lobby','Lab'].map((name,i) => ({
        id:i+1,name,base:1,at:'25:00',peak:2,gaps:[],people:i===0?[shift]:[],
    }));
    function editor(cleared) {
        const pending = new Map();
        deskEditor({day:4,open:'22:00',close:'30:00',posts,spares:()=>[],
            eligible:(id,post)=>id===3 && cleared.includes(post)}, pending);
        return pending.get('3:1:4:0')();
    }
    const html = editor([1,2]);
    const enabled = action => Array.from(
        html.match(new RegExp('data-action="'+action+':[^"]+"[^>]*>(.*?)</form>'))[1]
            .matchAll(/<option value="[1-9]\d*"(?![^>]*disabled)[^>]*>([^<]+)<\/option>/g), match=>match[1]);
    assert.deepEqual(enabled('split'),['Lobby']);
    assert.deepEqual(enabled('leg'),['Gate','Lobby']);
    const restricted = editor([1]);
    assert.doesNotMatch(restricted,/data-action="split:/);
    assert.match(restricted,/data-action="leg:/);
});

test('A gap offers the adjacent cleared shift at that post, without changing it', async () => {
    const { deskEditor } = await import('./deskEditor.ts');
    const shift = {id:3,index:1,name:'Lee & Co',start:'24:00',end:'30:00'};
    const gap = {start:'22:00',end:'24:00',short:1};
    function render(person, cleared=true, available=true, opening=gap) {
        const pending = new Map();
        const html = deskEditor({day:4,open:'22:00',close:'30:00',
            posts:[{id:1,name:'Gate',base:1,at:'25:00',peak:2,people:[person],gaps:[opening]}],
            spares:()=>[{id:2,name:'Pat'}],eligible:id=>id===3 && cleared,
            canExtend:(id,span)=>id===3 && span===opening && available},pending);
        return {html, pending};
    }
    const {html,pending}=render(shift);
    assert.match(html,/No unassigned staff cleared for this post/);
    assert.match(html,/data-edit-shift="3:1:4:1"[^>]*>Edit Lee &amp; Co/);
    assert.match(html,/data-shift-label="3:1:4:1"/);
    assert.match(pending.get('3:1:4:1')(),/data-action="shift:3:1:4:1".*value="00:00".*value="06:00"/);
    assert.match(render({...shift,start:'22:00',end:'24:00'},true,true,{...gap,start:'24:00',end:'30:00'}).html,/data-edit-shift/);
    for(const result of [render(shift,false),render(shift,true,false),render({...shift,start:'25:00'})])
        assert.doesNotMatch(result.html,/data-edit-shift/);
});

test('a saved season keeps its dates, week numbers and labels across a Sunday and a year boundary', () => {
    const options = {first:'2026-12-31', weeks:2};
    for (const local of [new Date(2026, 1, 1), new Date(2028, 5, 1)]) {
        const season = departmentCalendar([4,5,6,7,1], local, options);
        assert.deepEqual(season.seasonWeeks, [0,1]);
        assert.deepEqual(season.weekDates(0), ['2026-12-31','2027-01-01','2027-01-02','2027-01-03','2027-01-04']);
        assert.equal(season.weekdayName(3), 'Sunday');
        assert.equal(season.seasonDates[season.lastSlot(1)], '2027-01-11');
        assert.equal(season.seasonDates.length, 10);
    }
});

test('all seven start days support one through eight five-day weeks', () => {
    for (let start = 1; start <= 7; start++) {
        const weekdays = Array.from({length:5}, (_, d) => (start - 1 + d) % 7 + 1);
        const profile = assignmentProfile({...campProfile, weekdays});
        for (let weeks = 1; weeks <= 8; weeks++) {
            const season = departmentCalendar(profile.weekdays, new Date(2026, 2, start + 1), {weeks});
            assert.equal(season.seasonDates.length, weeks * 5);
            assert.equal(season.seasonDates[0], '2026-03-0' + (start + 1));
            season.seasonDates.forEach((date,i) => assert.equal(new Date(date).getUTCDay() || 7, weekdays[i%5]));
        }
    }
});

test('an invalid or misaligned season fails instead of moving saved dates', () => {
    const calendar = options => departmentCalendar([1,2,3,4,5], undefined, options);
    for (const first of [null, '', '2026-12-29','2026-02-30','2026-12-28T00:00:00Z','9999-12-27','0001-01-01'])
        assert.throws(() => calendar({first}), /Invalid assignment season/);
    for (const weeks of [null, 0, 1.5, 9, '4'])
        assert.throws(() => calendar({weeks}), /Invalid assignment season/);
    assert.equal(calendar({first:'2026-12-28', weeks:1}).seasonDates[4], '2027-01-01');
});
