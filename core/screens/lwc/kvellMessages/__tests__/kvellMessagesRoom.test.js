import { draftsFor, companyOf, composeRoom, checkWording, formFields, parseDay } from 'c/kvellMessages';
import { smallCenter, programCenter, MONDAY } from 'kvell-test/testCenters';

// Every name is invented. smallCenter: Ana and Ben in Toddlers, Cara a float on shift, Dov in Pre-K, Mondays 7:00 to 6:00 (D198).
const SUNDAY = '2026-12-06';
const center = ({ tellRoom = true, ...rest } = {}) => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, name: 'Sample Center', channels: ['email', 'copy'], defaultChannel: 'email', tellRoom, ...rest },
        teachers: data.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })),
        messages: []
    };
};
const cover = { id: 'v1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '11:00' };
const withCover = (data, c = cover) => ({ ...data, covers: [...data.covers, c] });
const records = (out) => out.map((d) => d.record);
// Room messages: new ones by their kind, and changes to the waiting ones these tests hold (ids starting n).
const rooms = (out) => records(out).filter((m) => m.kind === 'room' || String(m.id).startsWith('n'));
const placed = (before, c = cover) => draftsFor({ before, after: withCover(before, c), change: { type: 'addCover', cover: c }, today: SUNDAY });

describe('MSG-501 a cover drafts a message to the room\'s other teachers that day, never saying why (D198, D25)', () => {
    test('MSG-501 off by default: a cover drafts only its own teacher\'s message, as before', () => {
        const out = records(placed(center({ tellRoom: false })));
        expect(out.map((m) => [m.teacherId, m.kind])).toEqual([['t-cara', 'new']]);
    });

    test('MSG-501 on: Dov, in Pre-K that day, gets his own message saying who will be there and when', () => {
        const out = records(placed(center()));
        expect(out.map((m) => [m.teacherId, m.kind])).toEqual([['t-cara', 'new'], ['t-dov', 'room']]);
        const note = out[1];
        expect(note).toMatchObject({ date: MONDAY, status: 'draft', channel: 'email', edited: false, changedSinceEdit: false });
        expect(note.subject).toBe("Who's in your room on Mon, Dec 7");
        expect(note.body).toBe("Hi Dov,\n\nThere's a change to who's in your room on Mon, Dec 7.\n\nCara Float will be in Pre-K from 9:00 to 11:00 AM.\n\nThank you,\nSample Center");
        expect(note.kvellText).toBe(note.body);
        expect(parseDay(note.before)).toEqual([]);
    });

    test('MSG-501 never why, and never whose place: an absence\'s reason and the absent teacher go unsaid, and the absent teacher isn\'t told', () => {
        const data = { ...center(), absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Private reason' }] };
        const standIn = { ...cover, roomId: 'r-tod', start: '07:00', end: '18:00', standsInFor: 't-ana' };
        const notes = records(placed(data, standIn)).filter((m) => m.kind === 'room');
        expect(notes.map((m) => m.teacherId)).toEqual(['t-ben']);
        expect(notes[0].body).toContain('Cara Float will be in Toddlers from 7:00 AM to 6:00 PM.');
        expect(notes[0].body).not.toMatch(/Private reason|Ana|in for|absent|out/);
    });

    test('MSG-501 the one covering, and rooms the teacher is not in that day, are not told; a special program is not a room', () => {
        expect(companyOf(withCover(center()), 't-cara', MONDAY)).toEqual([]);
        expect(companyOf(withCover(center()), 't-ana', MONDAY)).toEqual([]);
        expect(companyOf(withCover(center()), 't-dov', MONDAY)).toEqual([{ teacherId: 't-cara', name: 'Cara Float', roomId: 'r-pre', start: '09:00', end: '11:00' }]);
        // The After-School Club runs in Pre-K on Mondays: two covering it tell nobody, Dov in Pre-K included.
        const data = programCenter();
        const club = [
            { id: 'v8', teacherId: 't-cara', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' },
            { id: 'v9', teacherId: 't-ana', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' }
        ];
        const after = { ...data, covers: [...data.covers, ...club] };
        expect(data.teachers.flatMap((t) => companyOf(after, t.id, MONDAY))).toEqual([]);
    });

    test('MSG-501 across noon, and two stretches, are said plainly', () => {
        const data = withCover(center(), { ...cover, id: 'v0', start: '07:00', end: '08:00' });
        const later = { ...cover, start: '11:00', end: '13:00' };
        const [note] = rooms(placed(data, later));
        expect(note.body).toContain('Cara Float will be in Pre-K from 7:00 to 8:00 AM and from 11:00 AM to 1:00 PM.');
    });

    test('MSG-501 kept true like any draft: moved, it is rewritten; taken off before it is sent, it is discarded; edited, Kvell\'s text says it\'s back', () => {
        const before = center();
        const after = withCover(before);
        const [note] = rooms(placed(before));
        const held = { ...after, messages: [{ ...note, id: 'n1' }] };
        const later = { ...cover, start: '10:00', end: '12:00' };
        const moved = { ...held, covers: [later] };
        const [again] = rooms(draftsFor({ before: held, after: moved, change: { type: 'saveRecord', kind: 'cover', record: later }, today: SUNDAY }));
        expect([again.id, again.body.includes('from 10:00 AM to 12:00 PM'), again.subject]).toEqual(['n1', true, "Who's in your room on Mon, Dec 7"]);
        const gone = { ...held, covers: [] };
        expect(rooms(draftsFor({ before: held, after: gone, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }))).toEqual([{ id: 'n1', status: 'discarded' }]);
        const edited = { ...held, messages: [{ ...held.messages[0], edited: true }] };
        const [back] = rooms(draftsFor({ before: edited, after: { ...edited, covers: [] }, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }));
        expect([back.id, back.changedSinceEdit, back.kvellText]).toEqual(['n1', true, "Hi Dov,\n\nWho's in your room on Mon, Dec 7 is back to how it was. Nothing has changed after all.\n\nThank you,\nSample Center"]);
    });

    test('MSG-501 an edited one\'s "back to how it was" says the center\'s word for a room', () => {
        const before = { ...center(), words: { room: 'studio' } };
        const [note] = rooms(placed(before));
        const edited = { ...withCover(before), messages: [{ ...note, id: 'n1', edited: true }] };
        const [back] = rooms(draftsFor({ before: edited, after: { ...edited, covers: [] }, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }));
        expect(back.kvellText).toContain("Who's in your studio on Mon, Dec 7 is back to how it was.");
    });

    test('MSG-501 after one has gone, a cover taken off starts a new one saying who won\'t be there', () => {
        const before = { ...withCover(center()), messages: [{ id: 'n0', teacherId: 't-dov', date: MONDAY, kind: 'room', status: 'sent' }] };
        const out = rooms(draftsFor({ before, after: { ...before, covers: [] }, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }));
        expect(out).toHaveLength(1);
        expect(out[0].id).toBeUndefined();
        expect(out[0].body).toContain("Cara Float won't be in Pre-K from 9:00 to 11:00 AM.");
    });

    test('MSG-501 a room message is apart from the teacher\'s own: one waiting for Dov\'s room is not his day\'s, and his day\'s is not his room\'s', () => {
        const before = { ...center(), messages: [{ id: 'n1', teacherId: 't-dov', date: MONDAY, kind: 'room', status: 'draft', before: '[]' }] };
        // Dov moved to Toddlers 9 to 10: his own day's message is new, not the room note rewritten.
        const dovMoves = { id: 'v2', teacherId: 't-dov', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' };
        const out = records(draftsFor({ before, after: withCover(before, dovMoves), change: { type: 'addCover', cover: dovMoves }, today: SUNDAY }));
        const dov = out.find((m) => m.teacherId === 't-dov' && m.kind === 'new');
        expect(dov.id).toBeUndefined();
        // Ana and Ben, in Toddlers, each get a room message about Dov.
        expect(out.filter((m) => m.kind === 'room').map((m) => m.teacherId)).toEqual(['t-ana', 't-ben']);
    });

    test('MSG-501 someone moved out of the room is not told who will be there, and the one a cover places is not told about those already there', () => {
        const data = withCover(center());
        // Dov is moved out of Pre-K for the day: nothing about Cara, who is still coming, is said to him.
        const dovOut = { id: 'v2', teacherId: 't-dov', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '18:00' };
        const out = records(draftsFor({ before: data, after: withCover(data, dovOut), change: { type: 'addCover', cover: dovOut }, today: SUNDAY }));
        expect(out.filter((m) => m.teacherId === 't-dov').map((m) => m.kind)).toEqual(['new']);
        expect(out.filter((m) => m.kind === 'room').map((m) => m.teacherId)).toEqual(['t-ana', 't-ben']);
        // Ana is placed in Pre-K 10 to 12: she isn't told about Cara; Cara and Dov, already there, are told about Ana.
        const anaIn = { id: 'v3', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '10:00', end: '12:00' };
        const told = records(draftsFor({ before: data, after: withCover(data, anaIn), change: { type: 'addCover', cover: anaIn }, today: SUNDAY })).filter((m) => m.kind === 'room');
        expect(told.map((m) => m.teacherId)).toEqual(['t-cara', 't-dov']);
        expect(told.find((m) => m.teacherId === 't-dov').body).toContain('Ana Example will be in Pre-K from 10:00 AM to 12:00 PM.');
        expect(told.find((m) => m.teacherId === 't-dov').body).not.toContain('Cara');
    });

    test('MSG-501 with a room message waiting, a cover moving the teacher into another room does not tell them about those already there', () => {
        const toddlers = { id: 'v4', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '15:00', end: '16:00' };
        const held = { ...withCover(withCover(center()), toddlers), messages: [{ id: 'n1', teacherId: 't-dov', date: MONDAY, kind: 'room', status: 'draft', before: '[]' }] };
        const dovOut = { id: 'v2', teacherId: 't-dov', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '18:00' };
        const out = records(draftsFor({ before: held, after: withCover(held, dovOut), change: { type: 'addCover', cover: dovOut }, today: SUNDAY }));
        expect(out.filter((m) => m.id === 'n1')).toEqual([{ id: 'n1', status: 'discarded' }]);
    });

    test('MSG-501 a room entered keeps who was there then: a later change still tells them nothing about those already there', () => {
        const pre = { id: 'v1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '11:00' };
        const toddlers = { id: 'v4', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '15:00', end: '16:00' };
        const first = { ...center(), covers: [pre, toddlers], messages: [{ id: 'n1', teacherId: 't-dov', date: MONDAY, kind: 'room', status: 'draft', before: '[]', edited: false }] };
        const dovIn = { id: 'v2', teacherId: 't-dov', roomId: 'r-tod', date: MONDAY, start: '15:00', end: '16:00' };
        const entered = { ...first, covers: [...first.covers, dovIn] };
        const [rewritten] = records(draftsFor({ before: first, after: entered, change: { type: 'addCover', cover: dovIn }, today: SUNDAY })).filter((m) => m.id === 'n1');
        expect(rewritten.body).not.toContain('Toddlers');
        const held = { ...entered, messages: [{ ...first.messages[0], ...rewritten }] };
        const moved = { ...pre, start: '10:00', end: '12:00' };
        const later = { ...held, covers: held.covers.map((c) => (c.id === 'v1' ? moved : c)) };
        const [again] = records(draftsFor({ before: held, after: later, change: { type: 'saveRecord', kind: 'cover', record: moved }, today: SUNDAY })).filter((m) => m.id === 'n1');
        expect(again.body).toContain('Cara Float will be in Pre-K from 10:00 AM to 12:00 PM.');
        expect(again.body).not.toContain('Toddlers');
    });

    test('MSG-501 a waiting one is kept true by any change to the day: the center closed, or the teacher moved out of the room, discards it; nothing but a cover starts one', () => {
        const held = { ...withCover(center()), messages: [{ id: 'n1', teacherId: 't-dov', date: MONDAY, kind: 'room', status: 'draft', before: '[]' }] };
        const closed = { ...held, center: { ...held.center, specialDays: [{ id: 's9', date: MONDAY, closed: true, roomIds: [] }] } };
        expect(rooms(draftsFor({ before: held, after: closed, change: { type: 'saveRecord', kind: 'specialDay', record: { id: 's9', date: MONDAY, closed: true } }, today: SUNDAY }))).toEqual([{ id: 'n1', status: 'discarded' }]);
        const block = held.usualBlocks.find((b) => b.teacherId === 't-dov');
        const moved = { ...held, usualBlocks: held.usualBlocks.map((b) => (b === block ? { ...b, roomId: 'r-tod' } : b)) };
        const out = records(draftsFor({ before: held, after: moved, change: { type: 'saveRecord', kind: 'usualBlock', record: { id: block.id, roomId: 'r-tod' } }, today: SUNDAY }));
        expect(out.filter((m) => m.id === 'n1')).toEqual([{ id: 'n1', status: 'discarded' }]);
        expect(out.filter((m) => m.kind === 'room')).toEqual([]);
    });

    test('MSG-501 drafting turned off (MSG-61) starts none; one already waiting is still kept true', () => {
        expect(rooms(placed(center({ draftsOff: true })))).toEqual([]);
        const before = { ...withCover(center({ draftsOff: true })), messages: [{ id: 'n1', teacherId: 't-dov', date: MONDAY, kind: 'room', status: 'draft', before: '[]' }] };
        expect(rooms(draftsFor({ before, after: { ...before, covers: [] }, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }))).toEqual([{ id: 'n1', status: 'discarded' }]);
    });

    test('MSG-501 only covers tell a room: a usual block changed, or a cover on a day before today, drafts no room message; an Undo, as covers saved or removed, does', () => {
        const before = center();
        const block = { id: 'b9', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '09:00', end: '10:00' };
        const out = records(draftsFor({ before, after: { ...before, usualBlocks: [...before.usualBlocks, block] }, change: { type: 'saveRecord', kind: 'usualBlock', record: block }, today: SUNDAY }));
        expect(out.filter((m) => m.kind === 'room')).toEqual([]);
        expect(rooms(draftsFor({ before, after: withCover(before), change: { type: 'addCover', cover }, today: '2026-12-08' }))).toEqual([]);
        const undone = draftsFor({ before, after: withCover(before), change: { type: 'saveRecords', changes: [{ type: 'saveRecord', kind: 'cover', record: cover }] }, today: SUNDAY });
        expect(records(undone).filter((m) => m.kind === 'room').map((m) => m.teacherId)).toEqual(['t-dov']);
    });
});

describe('MSG-502 the room message\'s wording is the center\'s to change', () => {
    test('MSG-502 the center\'s own wording for it is used, with its fill-in field', () => {
        const data = { ...withCover(center()), messageTemplates: [{ id: 'w1', kind: 'room', subject: 'Your room, {Day}', body: 'Hello {First name}. {Covers in their room}' }] };
        const dov = data.teachers.find((t) => t.id === 't-dov');
        const { subject, text } = composeRoom({ data, teacher: dov, date: MONDAY }, [], companyOf(data, 't-dov', MONDAY));
        expect([subject, text]).toEqual(['Your room, Mon, Dec 7', 'Hello Dov. Cara Float will be in Pre-K from 9:00 to 11:00 AM.']);
    });

    test('MSG-502 {Covers in their room} belongs to the room message: refused in a subject, unknown to the other kinds, and never a box in Write a message', () => {
        expect(checkWording({ subject: '{Covers in their room}', body: 'x' }, { kind: 'room' }).subject).toBe('{Covers in their room} is too long for a subject. Please use it in the text.');
        expect(checkWording({ subject: 'Hi', body: '{Covers in their room}' }, { kind: 'room' })).toEqual({});
        expect(checkWording({ subject: 'Hi', body: '{Covers in their room}' }, { kind: 'change' }).body).toMatch(/isn't a fill-in field/);
        expect(formFields('Hi', '{Covers in their room} {Room}')).toEqual(['Room']);
    });
});
