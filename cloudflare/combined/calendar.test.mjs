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
