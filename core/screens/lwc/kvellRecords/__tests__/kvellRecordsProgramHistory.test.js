import { describeChange } from 'c/kvellChangeWords';

// How the history names changes to special programs (D106). Every name here is invented.
const data = {
    words: {},
    programs: [
        { id: 'p1', name: 'Saturday Family Gym', active: true },
        { id: 'p2', name: 'Story Hour', active: false },
        { id: 'p3', name: 'Open House', active: true }
    ],
    programDays: [{ id: 'd1', programId: 'p1', date: '2026-12-12', repeatUntil: '2026-12-19' }]
};
const save = (record) => ({ type: 'saveRecord', kind: 'program', record });

describe('special programs in the history', () => {
    test('HIST-17 a change to a special program is named as one, and making it inactive or active again says so', () => {
        expect(describeChange(save({ id: 'p1', start: '09:30' }), data)).toEqual({ label: 'Changed the special program Saturday Family Gym', area: 'Setup', action: 'Changed' });
        expect(describeChange(save({ id: 'p1', active: false }), data).label).toBe('Made the special program Saturday Family Gym inactive');
        expect(describeChange(save({ id: 'p2', active: true }), data).label).toBe('Made the special program Story Hour active again');
        // Saving the same active state is a plain change.
        expect(describeChange(save({ id: 'p1', active: true, name: 'Family Gym' }), data).label).toBe('Changed the special program Family Gym');
        expect(describeChange(save({ id: 'p1' }), { ...data, words: { program: 'event' } }).label).toBe('Changed the event Saturday Family Gym');
    });

    test('HIST-18 removing a special program is named with the days that go with it', () => {
        expect(describeChange({ type: 'removeRecord', kind: 'program', id: 'p1' }, data)).toEqual({ label: 'Removed the special program Saturday Family Gym and every day it was placed on', area: 'Setup', action: 'Removed' });
        expect(describeChange({ type: 'removeRecord', kind: 'program', id: 'p3' }, data).label).toBe('Removed the special program Open House');
    });
});
