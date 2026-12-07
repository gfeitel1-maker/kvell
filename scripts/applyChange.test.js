/**
 * The preview's stand-in for saving (preview/applyChange.js): each change kvellApp sends lands in
 * the local center data the way Salesforce would hold it after a save and a reload.
 */
import { applyChange, saveChange, historyEntry, undoChange } from '../preview/applyChange';
import { smallCenter, programCenter, MONDAY } from '../preview/testCenters';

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

    test('a room marked fine (D92) is held as Salesforce would hold it, with who marked it, and can be removed', () => {
        const data = smallCenter();
        const record = { roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:15', note: '' };
        const marked = applyChange(data, { type: 'saveRecord', kind: 'override', record }, 'o1', '2026-12-07T14:00:00.000Z');
        expect(marked.overrides).toEqual([{ id: 'o1', ...record, by: 'you', at: '2026-12-07T14:00:00.000Z' }]);
        expect(applyChange(marked, { type: 'removeRecord', kind: 'override', id: 'o1' }, 'x').overrides).toEqual([]);
        expect(applyChange(data, { type: 'saveRecord', kind: 'override', record }, 'o2').overrides[0].at).toBeNull();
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

    test('ACT-18 a cover removed with its token is gone, the others kept', () => {
        const data = smallCenter({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }, { id: 'c2', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '10:00', end: '11:00' }] });
        expect(applyChange(data, { type: 'removeRecord', kind: 'cover', id: 'c1', token: 'cover-1' }, 'x').covers.map((c) => c.id)).toEqual(['c2']);
        expect(data.covers).toHaveLength(2);
    });

    test('LEAVE-25 a new request is stamped with when it was added; an edited one keeps its own', () => {
        const data = { ...smallCenter(), requests: [{ id: 'q0', text: 'Earlier', added: '2026-12-04T15:00:00.000Z' }] };
        const now = '2026-12-07T09:00:00.000Z';
        const added = applyChange(data, { type: 'saveRecord', kind: 'request', record: { text: 'Out Tuesday' } }, 'q1', now);
        expect(added.requests.at(-1)).toEqual({ id: 'q1', text: 'Out Tuesday', added: now });
        const edited = applyChange(added, { type: 'saveRecords', changes: [{ type: 'saveRecord', kind: 'request', record: { id: 'q0', status: 'replaced' } }] }, 'n', now);
        expect(edited.requests[0]).toEqual({ id: 'q0', text: 'Earlier', added: '2026-12-04T15:00:00.000Z', status: 'replaced' });
        expect(applyChange(data, { type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: MONDAY } }, 'a1', now).absences.at(-1)).toEqual({ id: 'a1', teacherId: 't-ana', date: MONDAY });
    });

    test('DATA-8 the same link asked for twice is held once, as Salesforce\'s link keys hold it', () => {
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

    test('MSG-1 MSG-12 the preview drafts messages as Salesforce does, and never sends one', () => {
        const data = { ...smallCenter(), messages: [] };
        data.teachers = data.teachers.map((t) => (t.id === 't-cara' ? { ...t, email: 'cara@example.invalid' } : t));
        data.center = { ...data.center, channels: ['email', 'copy'], defaultChannel: 'email' };
        const cover = { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' };
        const drafted = saveChange(data, { type: 'addCover', cover }, 'n1', '2026-12-06T12:00:00.000Z', '2026-12-06');
        expect(drafted.messages.map((m) => [m.id, m.teacherId, m.status, m.channel])).toEqual([['n1-m1', 't-cara', 'draft', 'email']]);
        expect(saveChange(data, { type: 'saveRecord', kind: 'room', record: { id: 'r-pre', childCount: 30 } }, 'n2', null, '2026-12-06').messages).toEqual([]);
        const withMore = { ...drafted, messages: [...drafted.messages,
            { id: 'b', teacherId: 't-ben', status: 'draft', channel: 'email' },
            { id: 'c', teacherId: 't-ana', status: 'draft', channel: 'copy' },
            { id: 'd', teacherId: 't-ana', status: 'sent', channel: 'copy', sentAt: 'before' },
            { id: 'e', teacherId: 't-dov', status: 'draft', channel: 'email' }] };
        const sent = applyChange(withMore, { type: 'sendMessages', ids: ['n1-m1', 'b', 'c', 'd'] }, 'x', '2026-12-06T13:00:00.000Z');
        expect(sent.messages.map((m) => [m.id, m.status, m.result ?? '', m.sentAt])).toEqual([
            ['n1-m1', 'sent', 'Preview only: nothing was really sent.', '2026-12-06T13:00:00.000Z'],
            ['b', 'failed', 'No email address for this teacher. Add one on Teachers, or copy the message.', '2026-12-06T13:00:00.000Z'],
            ['c', 'sent', 'Copied and sent by the admin.', '2026-12-06T13:00:00.000Z'],
            ['d', 'sent', '', 'before'],
            ['e', 'draft', '', undefined]
        ]);
        expect(applyChange({ ...smallCenter() }, { type: 'sendMessages', ids: ['z'] }, 'x').messages).toEqual([]);
        expect(applyChange({ ...smallCenter(), messages: [{ id: 'z', status: 'draft', channel: 'copy' }] }, { type: 'sendMessages', ids: ['z'] }, 'x').messages[0].sentAt).toBeNull();
    });
});

describe('R15 R16 HIST-6 HIST-9 history and Undo in the preview', () => {
    test('each change is named as in Salesforce and records what Undo needs; Undo puts back each kind, last first', () => {
        const data = { ...smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, reason: 'Private' }] }), words: {}, messages: [] };
        const cover = { type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' } };
        const entry = historyEntry(data, cover, 'n1');
        expect(entry).toEqual({ label: 'Added a cover, Cara Float in Pre-K on Monday, December 7, 9:00 AM to 10:00 AM', area: 'Covers', action: 'Added', records: [{ kind: 'cover', op: 'create', id: 'n1' }] });
        const covered = saveChange(data, cover, 'n1', null, MONDAY);
        expect(saveChange(covered, undoChange(entry), 'n2', null, MONDAY).covers).toEqual([]);
        // Several at once: a room changed, an absence removed, a teacher added, the center's settings, a special day.
        const many = { type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'room', record: { id: 'r-pre', childCount: 12 } },
            { type: 'removeRecord', kind: 'absence', id: 'a1' },
            { type: 'saveRecord', kind: 'teacher', record: { name: 'Eve New', role: 'assistant', active: true } },
            { type: 'saveRecord', kind: 'center', record: { openTime: '08:00', words: { room: 'class' } } },
            { type: 'saveRecord', kind: 'specialDay', record: { id: 'gone', label: 'Not held' } }
        ] };
        const kept = historyEntry(data, many, 'n3');
        expect(kept.records.map((r) => [r.kind, r.op, r.id])).toEqual([['room', 'update', 'r-pre'], ['absence', 'delete', 'a1'], ['teacher', 'create', 'n3-3'], ['center', 'update', undefined], ['specialDay', 'create', 'gone']]);
        expect(kept.label).not.toContain('Private');
        const changed = saveChange(data, many, 'n3', null, MONDAY);
        const back = saveChange(changed, undoChange(kept), 'n4', null, MONDAY);
        expect(back.rooms.find((r) => r.id === 'r-pre').childCount).toBe(10);
        expect(back.absences.map((a) => [a.id, a.reason])).toEqual([['a1', 'Private']]);
        expect(back.teachers.map((t) => t.id)).not.toContain('n3-3');
        expect([back.center.openTime, back.words]).toEqual(['07:00', {}]);
        expect(back.center.specialDays).toEqual([]);
        expect(historyEntry(data, { type: 'saveRecord', kind: 'room', record: { name: 'Twos' } }, 'n5').records).toEqual([{ kind: 'room', op: 'create', id: 'n5' }]);
    });
});

describe('special programs in the preview (D106)', () => {
    test('ACT-69 a special program and a day it is placed on are saved and removed as Salesforce would hold them', () => {
        const data = programCenter();
        const added = applyChange(data, { type: 'saveRecord', kind: 'program', record: { name: 'Story Hour', place: 'Library', start: '10:00', end: '11:00', staffNeeded: 1 } }, 'n1');
        expect(added.programs.at(-1)).toEqual({ id: 'n1', name: 'Story Hour', place: 'Library', start: '10:00', end: '11:00', staffNeeded: 1 });
        const placed = applyChange(added, { type: 'saveRecord', kind: 'programDay', record: { programId: 'n1', date: '2026-12-19' } }, 'n2');
        expect(placed.programDays.at(-1)).toEqual({ id: 'n2', programId: 'n1', date: '2026-12-19' });
        const moved = applyChange(placed, { type: 'saveRecord', kind: 'programDay', record: { id: 'n2', skippedDates: ['2026-12-19'] } }, 'n3');
        expect(moved.programDays.at(-1).skippedDates).toEqual(['2026-12-19']);
        expect(applyChange(moved, { type: 'removeRecord', kind: 'programDay', id: 'n2' }, 'n4').programDays.map((d) => d.id)).toEqual(['pd-gym', 'pd-club']);
        expect(data.programs).toHaveLength(2);
    });

    test('ACT-68 a special program removed takes its days with it, and Undo puts both back', () => {
        const data = programCenter();
        const change = { type: 'removeRecord', kind: 'program', id: 'p-gym' };
        const entry = historyEntry(data, change, 'n1');
        const after = applyChange(data, change, 'n1');
        expect([after.programs.map((p) => p.id), after.programDays.map((d) => d.id)]).toEqual([['p-club'], ['pd-club']]);
        expect(entry.label).toBe('Removed the special program Saturday Family Gym and every day it was placed on');
        const back = applyChange(after, undoChange(entry), 'n2');
        expect(back.programs.map((p) => p.id).sort()).toEqual(['p-club', 'p-gym']);
        expect(back.programDays.find((d) => d.id === 'pd-gym')).toEqual(data.programDays[0]);
    });
});
