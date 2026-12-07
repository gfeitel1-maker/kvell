import { draftsFor, touchedBy } from 'c/kvellMessages';
import { programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

// Messages about special programs (D106): named with where they are; a program's change tells those it moves.

const SUNDAY = '2026-12-06';
const records = (out) => out.map((o) => o.record);
const gym = { id: 'c2', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' };

describe('messages about special programs', () => {
    test('MSG-36 a cover in a special program drafts a message naming the program and where it is, on a closed day too', () => {
        const before = programCenter();
        const after = programCenter({ covers: [gym] });
        const [draft] = records(draftsFor({ before, after, change: { type: 'addCover', cover: gym }, today: SUNDAY }));
        expect(draft).toMatchObject({ teacherId: 't-ana', date: SATURDAY, status: 'draft', subject: 'A change to your day on Saturday, December 12' });
        expect(draft.body).toContain('- 9:00 AM to 12:00 PM: now covering Saturday Family Gym in the Gym, instead of not on the plan');
        expect(draft.body).toContain('Where you are that day:\n- 9:00 AM to 12:00 PM: covering Saturday Family Gym in the Gym');
        expect(draft.body).not.toContain('The center is closed that day.');

        // A program in a room is said in that room.
        const club = { id: 'c1', teacherId: 't-cara', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' };
        const [clubDraft] = records(draftsFor({ before, after: programCenter({ covers: [club] }), change: { type: 'addCover', cover: club }, today: SUNDAY }));
        expect(clubDraft.body).toContain('3:30 PM to 6:00 PM: covering After-School Club in Pre-K');

        // The cover taken away on the closed day: the center is closed and they aren't in the program now.
        const [back] = records(draftsFor({ before: after, after: before, change: { type: 'removeRecord', kind: 'cover', id: 'c2' }, today: SUNDAY }));
        expect(back.body).toContain('The center is closed that day.');
    });

    test('MSG-37 placing, changing or taking off a special program\'s day, or changing the program, tells whoever it moves in the coming week', () => {
        const before = programCenter({ covers: [gym] });
        // The gym's day taken away: Ana's Saturday changes.
        const after = { ...before, programDays: before.programDays.filter((d) => d.id !== 'pd-gym') };
        const out = records(draftsFor({ before, after, change: { type: 'removeRecord', kind: 'programDay', id: 'pd-gym' }, today: SUNDAY }));
        expect(out.map((r) => [r.teacherId, r.date])).toEqual([['t-ana', SATURDAY]]);
        expect(out[0].body).toContain('now not on the plan, instead of covering Saturday Family Gym in the Gym');

        // The program made inactive: whoever covers it on its days this week.
        const inactive = { ...before, programs: before.programs.map((p) => (p.id === 'p-gym' ? { ...p, active: false } : p)) };
        const changed = records(draftsFor({ before, after: inactive, change: { type: 'saveRecord', kind: 'program', record: { id: 'p-gym', active: false } }, today: SUNDAY }));
        expect(changed.map((r) => [r.teacherId, r.date])).toEqual([['t-ana', SATURDAY]]);

        // Which days a change may touch: the day's dates in the coming week, repeats included, never past ones.
        expect(touchedBy({ type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', skippedDates: [SATURDAY] } }, before, SUNDAY)).toEqual([{ teacherId: null, date: SATURDAY }]);
        expect(touchedBy({ type: 'saveRecord', kind: 'programDay', record: { programId: 'p-gym', date: '2026-12-26' } }, before, SUNDAY)).toEqual([]);
        expect(touchedBy({ type: 'removeRecord', kind: 'program', id: 'p-gym' }, before, '2026-12-13')).toEqual([{ teacherId: null, date: '2026-12-19' }]);
        expect(touchedBy({ type: 'saveRecord', kind: 'program', record: { name: 'New' } }, before, SUNDAY)).toEqual([]);
    });

    test('MSG-40 a special program moved to another place tells whoever covers it in the coming week where it is now', () => {
        const before = programCenter({ covers: [gym] });
        const moved = { ...before, programs: before.programs.map((p) => (p.id === 'p-gym' ? { ...p, place: '', roomId: 'r-tod' } : p)) };
        const out = records(draftsFor({ before, after: moved, change: { type: 'saveRecord', kind: 'program', record: { id: 'p-gym', place: null, roomId: 'r-tod' } }, today: SUNDAY }));
        expect(out.map((r) => [r.teacherId, r.date])).toEqual([['t-ana', SATURDAY]]);
        expect(out[0].body).toContain('- 9:00 AM to 12:00 PM: now covering Saturday Family Gym in Toddlers, instead of covering Saturday Family Gym in the Gym');
        // Renamed only: where it is hasn't changed, so the teacher isn't told again for that.
        const renamed = { ...before, programs: before.programs.map((p) => (p.id === 'p-gym' ? { ...p, name: 'Family Gym' } : p)) };
        expect(draftsFor({ before, after: renamed, change: { type: 'saveRecord', kind: 'program', record: { id: 'p-gym', name: 'Family Gym' } }, today: SUNDAY })).toEqual([]);
    });

    test('MSG-41 a placed day removed on the Calendar with its covers drafts a message to each teacher whose cover went', () => {
        const ben = { ...gym, id: 'c3', teacherId: 't-ben', start: '09:00', end: '10:00' };
        const before = programCenter({ covers: [gym, ben] });
        const after = { ...before, covers: [], programDays: before.programDays.map((d) => (d.id === 'pd-gym' ? { ...d, skippedDates: [SATURDAY] } : d)) };
        const change = { type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', skippedDates: [SATURDAY] } },
            { type: 'removeRecord', kind: 'cover', id: 'c2' },
            { type: 'removeRecord', kind: 'cover', id: 'c3' }
        ] };
        const out = records(draftsFor({ before, after, change, today: SUNDAY }));
        expect(out.map((r) => [r.teacherId, r.date, r.status])).toEqual([['t-ana', SATURDAY, 'draft'], ['t-ben', SATURDAY, 'draft']]);
        expect(out[0].body).toContain('now not on the plan, instead of covering Saturday Family Gym in the Gym');
    });
});
