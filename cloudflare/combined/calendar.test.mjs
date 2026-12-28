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
    assert.equal(clockSpan('22:00','30:00'),'22:00–06:00 next day');
    assert.equal(clockSpan('24:30','25:30'),'00:30–01:30 next day');
    const summary = staffPlan({center:'Campus',date:'Fri, Jan 1',hours:'22:00–06:00 next day',
        groups:[{name:'Gate',people:[],gaps:staffing.under}], minimum:1, duties:[], uncovered:[],absent:[],unassigned:[]}).summary;
    assert.match(summary,/01:30–06:00 next day/);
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
    const fields=[];
    const html=deskEditor({
        day:4,open:'22:00',close:'30:00',spares:[{id:6,name:'Ivy'}],eligible:()=>true,
        posts:[{id:2,name:'Gate',base:1,at:'25:00',peak:2,
            people:[{id:3,index:1,name:'Kai',start:'24:30',end:'30:00'}],
            gaps:[{start:'25:00',end:'26:30',short:1}]}],
    },{
        row:(label,value)=>label+value, expand:(title,detail,body)=>title+detail+body,
        field:(_,key,value)=>{fields.push([key,value]);return '';},
        select:()=>'',form:(action,body)=>action+body,esc:s=>s,
    });
    assert.match(html,/00:30–06:00 next day/);
    assert.match(html,/01:00–02:30 next day/);
    assert.ok(fields.some(([key,value])=>key==='at'&&value==='01:00'));
    assert.ok(fields.some(([key,value])=>key==='start'&&value==='00:30'));
    assert.ok(fields.some(([key,value])=>key==='end'&&value==='02:30'));
    assert.ok(fields.every(([,value])=>!value.includes(':')||value<'24:00'));
});
