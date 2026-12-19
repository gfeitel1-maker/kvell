import { planDay } from 'kvell-test/testRules';
import { NEW_SESSION, assignCover, chooseTeacher, chooseAlso, chooseRemove, chooseTakeOut, takeOutChange, answer, quiet, waysOn } from 'c/kvellCoverSession';
import { smallCenter, programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';

// Assign cover's conversation without any screen: the change sent, what each answer says, what is
// offered next. The frame's own tests (kvellApp) check only that it is wired in.

const TUESDAY = '2026-12-08';
const absent = (id, start, end) => ({ id, teacherId: 't-ben', date: MONDAY, start, end });
const covering = (id, start, end) => ({ id, teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start, end });
/** Toddlers is under while Ben is out; Cara floats all day. */
const center = (times, more = {}) => smallCenter({ absences: times.map(([start, end], i) => absent(`a${i}`, start, end)), ...more });
const request = (start, end) => ({ roomId: 'r-tod', start, end });

/** Cara chosen for Toddlers on Monday: the session after it and the change sent. */
function chooseCara(data, start, end, { session = NEW_SESSION, home = false, token = 't1' } = {}) {
    return chooseTeacher(session, { data, date: MONDAY, request: request(start, end), teacherId: 't-cara', token, home });
}

describe('ACT-16 the change sent when a teacher is chosen, and what its answer says', () => {
    test('ACT-16 ACT-67 a cover goes as addCover with its own token, naming a room by roomId and a special program by programId', () => {
        const data = center([['09:00', '10:00']]);
        const { session, change } = chooseCara(data, '09:00', '10:00');
        expect(change).toEqual({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }, token: 't1' });
        expect(Object.keys(session.pending)).toEqual(['t1']);
        const programs = programCenter();
        const program = chooseTeacher(NEW_SESSION, { data: programs, date: SATURDAY, request: { roomId: 'p-gym', start: '09:00', end: '12:00' }, teacherId: 't-ana', token: 't2' });
        expect(program.change.cover).toEqual({ teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' });
    });

    const said = [
        ['saved', { ok: true }, {}, 'Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM.'],
        ['saved, in the center\'s words', { ok: true }, { words: { covering: 'subbing in' } }, 'Cara Float is now subbing in Toddlers, 9:00 AM to 10:00 AM.'],
        ['saved, a message waiting', { ok: true }, { messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft' }] }, 'Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM. A message to Cara Float is ready to send.'],
        ['saved, a failed message waiting', { ok: true }, { messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'failed' }] }, "Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM. A message to Cara Float didn't send."],
        // MSG-501: a message about who is in their room is not the one about their own day.
        ['saved, only a room message waiting', { ok: true }, { messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft', kind: 'room' }] }, 'Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM.'],
        ['saved, a message already sent', { ok: true }, { messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'sent' }] }, 'Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM.'],
        ['refused, in its own words', { ok: false, error: 'Cara is already covering Pre-K then!' }, {}, "Cover for Cara Float in Toddlers wasn't saved: Cara is already covering Pre-K then."],
        ['refused, no reason', { ok: false, error: null }, {}, "Cover for Cara Float in Toddlers wasn't saved: please try again."]
    ];
    test.each(said)('ACT-16 %s', (_, reply, more, sentence) => {
        const data = center([['09:00', '10:00']], more);
        const { session } = chooseCara(data, '09:00', '10:00');
        const after = answer(session, { token: 't1', error: null, ...reply }, { data, date: MONDAY, where: 'grid' });
        expect([after.status, Object.keys(after.pending)]).toEqual([sentence, []]);
    });

    test('ACT-16 a cover for a day no longer shown names its day; two answers are both said, in order', () => {
        const data = center([['09:00', '10:00'], ['15:00', '16:00']]);
        let { session } = chooseCara(data, '09:00', '10:00');
        session = chooseCara(data, '15:00', '16:00', { session, token: 't2' }).session;
        session = answer(session, { token: 't2', ok: true }, { data, date: TUESDAY, where: 'grid' });
        session = answer(session, { token: 't1', ok: true }, { data, date: MONDAY, where: 'grid' });
        expect(session.status).toBe('Cara Float is now covering Toddlers on Mon, Dec 7, 3:00 PM to 4:00 PM. Cara Float is now covering Toddlers, 9:00 AM to 10:00 AM.');
    });

    const where = [
        ['chosen on the grid, answered on the grid', false, 'grid', true],
        ['chosen on the grid, answered on Today', false, 'home', false],
        ['chosen on the grid, answered on another screen', false, null, false],
        ['chosen in Today\'s sheet, answered on Today', true, 'home', true],
        ['chosen in Today\'s sheet, answered on the grid', true, 'grid', false]
    ];
    test.each(where)('ACT-16 SHOW-70 %s', (_, home, at, shown) => {
        const data = center([['09:00', '10:00']]);
        const { session } = chooseCara(data, '09:00', '10:00', { home });
        const after = answer(session, { token: 't1', ok: true }, { data, date: MONDAY, where: at });
        expect([Boolean(after.status), Object.keys(after.pending)]).toEqual([shown, []]);
    });

    test('ACT-16 an answer to anything else leaves the session as it is; choosing again quiets what was said', () => {
        const data = center([['09:00', '10:00']]);
        const { session } = chooseCara(data, '09:00', '10:00');
        expect(answer(session, { token: 'other', ok: true }, { data, date: MONDAY, where: 'grid' })).toBe(session);
        expect(answer(session, undefined, { data, date: MONDAY, where: 'grid' })).toBe(session);
        const said = answer(session, { token: 't1', ok: true }, { data, date: MONDAY, where: 'grid' });
        expect(chooseCara(data, '09:00', '10:00', { session: said, token: 't2' }).session.status).toBe('');
        expect([quiet(said).status, quiet(said).next, quiet(said, { ways: true }).next]).toEqual(['', { roomId: 'r-tod', message: false }, null]);
        expect(quiet(NEW_SESSION)).toBe(NEW_SESSION);
    });
});

describe('ACT-18 a cover removed', () => {
    test('ACT-18 Remove sends one removeRecord with a token; only its answer says it was removed, or why not, and nothing is offered after', () => {
        const data = center([['09:00', '10:00'], ['15:00', '16:00']], { covers: [covering('c1', '09:00', '10:00')] });
        const { session, change } = chooseRemove(NEW_SESSION, { data, record: data.covers[0], token: 't9' });
        expect([change, session.status]).toEqual([{ type: 'removeRecord', kind: 'cover', id: 'c1', token: 't9' }, '']);
        const removed = answer(session, { token: 't9', ok: true }, { data, date: MONDAY, where: 'grid' });
        expect([removed.status, removed.next, removed.also]).toEqual(['Removed: Cara Float is no longer covering Toddlers, 9:00 AM to 10:00 AM.', null, null]);
        const refused = answer(session, { token: 't9', ok: false, error: 'Locked.' }, { data, date: MONDAY, where: 'grid' });
        expect(refused.status).toBe("Cover for Cara Float in Toddlers wasn't removed: Locked.");
    });
});

describe('SHOW-32 SHOW-26 what Assign cover is given', () => {
    const plan = (data) => planDay(data, MONDAY);
    const dayCovers = (data) => data.covers.map((c) => ({ ...c }));

    test('SHOW-32 the teachers to choose from, who covers there already, and where the stretch stands', () => {
        const data = center([['09:00', '11:00']], { covers: [covering('c1', '10:00', '11:00')] });
        const given = assignCover({ data, date: MONDAY, plan: plan(data), dayCovers: dayCovers(data), request: request('09:00', '10:00') });
        // Every cover in the room that day, not only those in the stretch: the pop-up shows the whole day (D191).
        expect([given.covers.map((c) => c.id), given.staffing, given.refused]).toEqual([['c1'], { have: 1, need: 2 }, false]);
        expect(given.options.map((o) => o.teacherId)).toContain('t-cara');
        const covers = assignCover({ data, date: MONDAY, plan: plan(data), dayCovers: dayCovers(data), request: { ...request('10:00', '11:00'), assign: false } });
        expect([covers.options, covers.covers]).toEqual([[], [{ id: 'c1', name: 'Cara Float', start: '10:00', end: '11:00' }]]);
    });

    test('SHOW-26 a room no longer active is refused; no request, or no plan, gives nothing', () => {
        const data = center([['09:00', '10:00']]);
        const gone = { ...data, rooms: data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, active: false } : r)) };
        expect(assignCover({ data: gone, date: MONDAY, plan: plan(gone), dayCovers: [], request: request('09:00', '10:00') }).refused).toBe(true);
        const nothing = { options: [], covers: [], staffing: null, fine: null, refused: false };
        expect(assignCover({ data, date: MONDAY, plan: plan(data), request: null })).toEqual(nothing);
        expect(assignCover({ data, date: MONDAY, plan: null, request: request('09:00', '10:00') })).toEqual(nothing);
    });
});

describe('ACT-65 SHOW-132 the ways on after a cover saved (U12)', () => {
    /** Cara's 9:00 cover saved on the grid, with the records after it. */
    function saved(times, more = {}) {
        const data = center(times, more);
        const { session } = chooseCara(data, '09:00', '10:00');
        const after = { ...data, covers: [...(data.covers ?? []), covering('c1', '09:00', '10:00')] };
        return { data: after, plan: planDay(after, MONDAY), session: answer(session, { token: 't1', ok: true }, { data: after, date: MONDAY, where: 'grid' }) };
    }

    test('ACT-65 the same teacher offered for the room\'s other times under, each and all; times sent are not offered again; one that did not save is', () => {
        const { data, plan, session } = saved([['09:00', '10:00'], ['11:00', '11:30'], ['15:00', '16:00']]);
        const ways = waysOn(session, { data, plan, date: MONDAY });
        expect(ways.also).toEqual({
            label: 'Also cover Toddlers with Cara Float',
            rows: [
                { key: '11:00-11:30', start: '11:00', end: '11:30', label: 'Also cover Toddlers 11:00 AM to 11:30 AM with Cara Float' },
                { key: '15:00-16:00', start: '15:00', end: '16:00', label: 'Also cover Toddlers 3:00 PM to 4:00 PM with Cara Float' }
            ],
            allLabel: 'Cover all 2 with Cara Float'
        });
        let n = 10;
        const sent = chooseAlso(session, { data, times: [{ start: '11:00', end: '11:30' }], newToken: () => `t${++n}` });
        expect(sent.changes).toEqual([{ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '11:00', end: '11:30' }, token: 't11' }]);
        expect([sent.session.status, waysOn(sent.session, { data, plan, date: MONDAY }).also.rows.map((r) => r.start)]).toEqual([session.status, ['15:00']]);
        const refused = answer(sent.session, { token: 't11', ok: false, error: 'No.' }, { data, date: MONDAY, where: 'grid' });
        expect(waysOn(refused, { data, plan, date: MONDAY }).also.rows.map((r) => r.start)).toEqual(['11:00', '15:00']);
        const all = chooseAlso(refused, { data, times: [{ start: '11:00', end: '11:30' }, { start: '15:00', end: '16:00' }], newToken: () => `t${++n}` });
        expect(all.changes.map((c) => [c.token, c.cover.start])).toEqual([['t12', '11:00'], ['t13', '15:00']]);
        expect(waysOn(all.session, { data, plan, date: MONDAY }).also).toBeNull();
    });

    const none = [
        ['a time that takes their break', [['09:00', '10:00'], ['15:00', '16:00']], { usualBlocks: [...smallCenter().usualBlocks, { id: 'k1', teacherId: 't-cara', kind: 'break', weekday: 1, start: '15:00', end: '15:30' }] }, MONDAY],
        ['another day shown', [['09:00', '10:00'], ['15:00', '16:00']], {}, TUESDAY]
    ];
    test.each(none)('ACT-65 nothing offered: %s', (_, times, more, date) => {
        const { data, plan, session } = saved(times, more);
        expect(waysOn(session, { data, plan, date }).also).toBeNull();
    });

    test('ACT-65 never from Today\'s sheet: a cover saved there offers no "Also cover"', () => {
        const data = center([['09:00', '10:00'], ['15:00', '16:00']]);
        const { session } = chooseCara(data, '09:00', '10:00', { home: true });
        expect(answer(session, { token: 't1', ok: true }, { data, date: MONDAY, where: 'home' }).also).toBeNull();
    });

    test('SHOW-132 the message waiting and the next room under, only while what was said shows', () => {
        const { data, plan, session } = saved([['09:00', '10:00'], ['15:00', '16:00']], { messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft' }] });
        const ways = waysOn(session, { data, plan, date: MONDAY });
        expect([ways.toSend, ways.nextUnder]).toEqual([true, { roomId: 'r-tod', label: 'Next room under' }]);
        expect(waysOn(quiet(session), { data, plan, date: MONDAY })).toEqual({ toSend: false, nextUnder: null, also: null });
        const words = { ...data, words: { room: 'class', under: 'short' } };
        expect(waysOn(session, { data: words, plan, date: MONDAY }).nextUnder.label).toBe('Next class short');
        // Nothing under any more: no link to the next.
        const covered = { ...data, absences: data.absences.filter((a) => a.start === '09:00') };
        expect(waysOn(session, { data: covered, plan: planDay(covered, MONDAY), date: MONDAY }).nextUnder).toBeNull();
    });

    test('SHOW-132 the next special program under is named as one, in the center\'s words', () => {
        for (const [words, label] of [[undefined, 'Next special program under'], [{ program: 'event', under: 'short' }, 'Next event short']]) {
            // Pre-K covered at 9:00; the After-School Club is still short from 3:30 PM.
            const data = programCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }], ...(words ? { words } : {}) });
            const chosen = chooseTeacher(NEW_SESSION, { data, date: MONDAY, request: { roomId: 'r-pre', start: '09:00', end: '10:00' }, teacherId: 't-cara', token: 't1' });
            const after = { ...data, covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] };
            const session = answer(chosen.session, { token: 't1', ok: true }, { data: after, date: MONDAY, where: 'grid' });
            expect(waysOn(session, { data: after, plan: planDay(after, MONDAY), date: MONDAY }).nextUnder).toEqual({ roomId: 'r-pre', label });
        }
    });
});

describe('ACT-77 a stand-in\'s cover on the grid is taken out with the rest of their day in that place (D163)', () => {
    const standIn = (id, roomId, start, end, date = TUESDAY) => ({ id, teacherId: 't-cara', roomId, date, start, end, standsInFor: 't-ben' });
    const data = () => smallCenter({ covers: [standIn('s1', 'r-tod', '07:00', '12:00'), standIn('s2', 'r-pre', '13:00', '15:00'), standIn('s3', 'r-tod', '07:00', '12:00', '2026-12-09'), { id: 'c9', teacherId: 't-cara', roomId: 'r-tod', date: TUESDAY, start: '16:00', end: '17:00' }] });

    test('ACT-77 Assign cover names whose place a cover takes; Take out sends every one of that person\'s covers in that place that day, and no other, on a past day too', () => {
        const d = data();
        const plan = planDay(d, TUESDAY);
        const dayCovers = d.covers.filter((c) => c.date === TUESDAY);
        expect(assignCover({ data: d, date: TUESDAY, plan, dayCovers, request: { roomId: 'r-tod', start: '07:00', end: '12:00', assign: false } }).covers).toEqual([
            { id: 's1', name: 'Cara Float', start: '07:00', end: '12:00', standIn: 'Ben Sample' },
            { id: 'c9', name: 'Cara Float', start: '16:00', end: '17:00' }
        ]);
        expect(takeOutChange(d, dayCovers[1])).toEqual({ type: 'saveRecords', how: 'standInRemoved', teacherId: 't-cara', standsInFor: 't-ben', date: TUESDAY, changes: [{ type: 'removeRecord', kind: 'cover', id: 's1' }, { type: 'removeRecord', kind: 'cover', id: 's2' }] });
        const { session, change } = chooseTakeOut(NEW_SESSION, { data: d, record: dayCovers[0], token: 't1' });
        expect(change.token).toBe('t1');
        expect(change.changes.map((c) => c.id)).toEqual(['s1', 's2']);
        expect(answer(session, { token: 't1', ok: true }, { data: d, date: TUESDAY, where: 'grid' }).status).toBe('Took Cara Float out of Ben Sample\'s place.');
        expect(answer(session, { token: 't1', ok: true }, { data: d, date: '2026-12-10', where: 'grid' }).status).toBe('Took Cara Float out of Ben Sample\'s place on Tue, Dec 8.');
        expect(answer(session, { token: 't1', ok: false, error: 'Someone changed it.' }, { data: d, date: TUESDAY, where: 'grid' }).status).toBe('Cara Float wasn\'t taken out of Ben Sample\'s place: Someone changed it.');
    });
});
