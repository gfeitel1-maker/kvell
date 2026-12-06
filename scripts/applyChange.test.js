/**
 * The preview's stand-in for saving (preview/applyChange.js): each change kvellApp sends lands in
 * the local center data the way Salesforce would hold it after a save and a reload.
 */
import { applyChange } from '../preview/applyChange';
import { smallCenter, MONDAY } from '../preview/testCenters';

describe('preview saves', () => {
    test('a cover, a new record and an edited one; the input is never changed', () => {
        const data = smallCenter();
        const covered = applyChange(data, { type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' } }, 'n1');
        expect(covered.covers).toEqual([{ id: 'n1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]);
        expect(data.covers).toEqual([]);
        const added = applyChange(data, { type: 'saveRecord', kind: 'teacher', record: { name: 'Eve New', role: 'assistant', active: true } }, 'n2');
        expect(added.teachers.at(-1)).toEqual({ id: 'n2', name: 'Eve New', role: 'assistant', active: true });
        const edited = applyChange(added, { type: 'saveRecord', kind: 'room', record: { id: 'r-pre', childCount: 12, ageGroupIds: ['tod'] } }, 'n3');
        expect(edited.rooms.find((r) => r.id === 'r-pre')).toMatchObject({ name: 'Pre-K', childCount: 12, ageGroupIds: ['tod'] });
        const kept = applyChange(data, { type: 'saveRecord', kind: 'absence', record: { id: 'a-given', teacherId: 't-ben', date: MONDAY } }, 'n4');
        expect(kept.absences[0].id).toBe('a-given');
    });

    test('the center and its special days, words included; removing records', () => {
        const data = smallCenter();
        const settings = applyChange(data, { type: 'saveRecord', kind: 'center', record: { openTime: '08:00', words: { room: 'class' } } }, 'x');
        expect([settings.center.openTime, settings.words, settings.center.specialDays]).toEqual(['08:00', { room: 'class' }, []]);
        expect(applyChange(data, { type: 'saveRecord', kind: 'center', record: { openTime: '08:00' } }, 'x').words).toBe(data.words);
        const day = applyChange(data, { type: 'saveRecord', kind: 'specialDay', record: { label: 'Trip', date: MONDAY, closed: true, roomIds: ['r-pre'] } }, 's1');
        expect(day.center.specialDays).toEqual([{ id: 's1', label: 'Trip', date: MONDAY, closed: true, roomIds: ['r-pre'] }]);
        expect(applyChange(day, { type: 'removeRecord', kind: 'specialDay', id: 's1' }, 'x').center.specialDays).toEqual([]);
        expect(applyChange(data, { type: 'removeRecord', kind: 'usualBlock', id: 'b1' }, 'x').usualBlocks.map((b) => b.id)).toEqual(['b2', 'b3', 'b4']);
        const requests = applyChange({ ...data, requests: undefined }, { type: 'saveRecord', kind: 'request', record: { text: 'Out Tuesday' } }, 'q1');
        expect(requests.requests).toEqual([{ id: 'q1', text: 'Out Tuesday' }]);
        // Several changes at once (an Accept): each applied in order, each new record its own id.
        const accepted = applyChange({ ...requests, absences: [] }, { type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: MONDAY } },
            { type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: '2026-12-08' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'q1', status: 'accepted' } }
        ] }, 'n');
        expect(accepted.absences.map((a) => [a.id, a.date])).toEqual([['n-1', MONDAY], ['n-2', '2026-12-08']]);
        expect(accepted.requests).toEqual([{ id: 'q1', text: 'Out Tuesday', status: 'accepted' }]);
    });

    test('DATA-7 the same link asked for twice is held once, as Salesforce\'s link keys hold it', () => {
        const data = smallCenter();
        const room = applyChange(data, { type: 'saveRecord', kind: 'room', record: { id: 'r-pre', ageGroupIds: ['tod', 'tod'] } }, 'x');
        expect(room.rooms.find((r) => r.id === 'r-pre').ageGroupIds).toEqual(['tod']);
        const day = applyChange(data, { type: 'saveRecord', kind: 'specialDay', record: { label: 'Trip', date: MONDAY, roomIds: ['r-pre', 'r-pre'] } }, 's1');
        expect(day.center.specialDays[0].roomIds).toEqual(['r-pre']);
    });

    test('a kind or change it doesn\'t know is refused, not guessed', () => {
        const data = smallCenter();
        expect(() => applyChange(data, { type: 'saveRecord', kind: 'payroll', record: {} }, 'x')).toThrow('Not a kind the preview saves: payroll');
        expect(() => applyChange(data, { type: 'removeRecord', kind: 'center', id: 'c' }, 'x')).toThrow('Not a kind the preview removes: center');
        expect(() => applyChange(data, { type: 'sendMessage' }, 'x')).toThrow('Not a change the preview knows: sendMessage');
    });
});
