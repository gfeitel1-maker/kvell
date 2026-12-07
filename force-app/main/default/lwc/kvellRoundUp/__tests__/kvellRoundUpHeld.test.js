import { roundUp } from 'c/kvellRoundUp';
import { changedRooms, daySheet } from 'c/kvellPrintDay';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

// Every name here is invented (preview/testCenters).
const held = (range, center = {}) => {
    const data = smallCenter();
    return { ...data, center: { ...data.center, ...center }, range };
};

describe('ACT-2 Today and the printed day plan only a day whose records are held', () => {
    test.each([
        // what is held, today's note, the day summary, the rooms with changes
        ['today held', { from: MONDAY, to: MONDAY }, {}, '', 'sheet', []],
        ['today not held', { from: TUESDAY, to: TUESDAY }, {}, 'Loading…', null, []],
        ['opening hours that are not times', { from: MONDAY, to: MONDAY }, { openTime: '7am' }, "Today can't be worked out: check the center's opening hours in Setup.", null, []]
    ])('ACT-2 %s', (_, range, center, note, sheet, changed) => {
        const data = held(range, center);
        expect(roundUp({ data, today: MONDAY }).todayNote).toBe(note);
        const day = daySheet(data, MONDAY);
        if (sheet) expect(day).toMatchObject({ closed: false });
        else expect(day).toBeNull();
        expect(changedRooms(data, MONDAY)).toEqual(changed);
    });

    test('ACT-2 a calendar day outside the records held says it is not loaded yet, never a plan without them', () => {
        const data = held({ from: MONDAY, to: MONDAY });
        const week = roundUp({ data, today: MONDAY, calendar: true }).week;
        expect(week.find((d) => d.date === MONDAY).facts.map((f) => f.text)).not.toContain('Not loaded yet');
        expect(week.find((d) => d.date === TUESDAY).facts.map((f) => f.text)).toEqual(['Not loaded yet']);
    });
});
