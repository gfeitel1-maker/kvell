// A whole-day stand-in (D163): one person in an absent teacher's place for the day. Every name is invented.
import KvellStandIn from 'c/kvellStandIn';
import { planDay, standInPieces, standInOptions, standInCovers, standInBlockIds, absentAllDay } from 'c/coverageRules';
import { toDoorSteps } from 'c/kvellRecords';
import { describeChange } from 'c/kvellChangeWords';
import { draftsFor, standInWords } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const SUNDAY = '2026-12-06';
const ADMIN = { id: 't-ida', name: 'Ida Office', role: 'admin', active: true };
const OUT = { id: 'ab-ana', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Sick' };

/** Ana in Toddlers all Monday with a break at noon, absent the whole day; Cara a float on shift; Ida an admin. */
function center(extra = {}) {
    const base = smallCenter();
    return smallCenter({
        teachers: [...base.teachers, ADMIN],
        usualBlocks: [...base.usualBlocks, { id: 'br', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30' }],
        absences: [OUT],
        ...extra
    });
}

const covers = (teacherId, pieces) => pieces.map((p, i) => ({ id: `cv${i}`, teacherId, date: MONDAY, ...p, standsInFor: 't-ana' }));
const segs = (plan, id) => plan.teachers.find((t) => t.teacherId === id)?.segments.map((s) => [s.place, s.roomId ?? null, s.start, s.end]) ?? [];

afterEach(() => {
    clearPage();
});

describe('R38 the day a stand-in takes', () => {
    test('R38 the absent teacher\'s rooms and times as Kvell shows their day; their break stays a gap', () => {
        expect(absentAllDay(center(), MONDAY, 't-ana')).toBe(true);
        expect(standInPieces(center(), MONDAY, 't-ana')).toEqual([
            { roomId: 'r-tod', start: '07:00', end: '12:00' },
            { roomId: 'r-tod', start: '12:30', end: '18:00' }
        ]);
        // Out for part of the day is not a whole-day absence.
        expect(absentAllDay(center({ absences: [{ ...OUT, start: '09:00', end: '10:00' }] }), MONDAY, 't-ana')).toBe(false);
        // A closed day, or someone in no room, has no day to take.
        expect(standInPieces(center(), '2026-12-12', 't-ana')).toEqual([]);
        expect(standInPieces(center(), MONDAY, 't-ida')).toEqual([]);
    });

    test('R38 R14 D23 everyone active and not out all day is listed alphabetically with their role and plain facts, never ranked; R4 is said', () => {
        const data = center({ absences: [OUT, { id: 'ab-ben', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '10:00' }] });
        const { options } = standInOptions(data, MONDAY, 't-ana');
        expect(options.map((o) => [o.name, o.role])).toEqual([
            ['Ben Sample', 'assistant'],
            ['Cara Float', 'float'],
            ['Dov Test', 'lead'],
            ['Ida Office', 'admin']
        ]);
        const by = Object.fromEntries(options.map((o) => [o.teacherId, o]));
        expect(by['t-ida'].facts).toEqual([
            { status: 'notScheduled', start: '07:00', end: '12:00' },
            { status: 'notScheduled', start: '12:30', end: '18:00' }
        ]);
        // Dov leaves Pre-K to stand in: Pre-K would be under, as any cover says (R4).
        expect(by['t-dov'].effects.some((e) => e.roomId === 'r-pre' && e.kind === 'under')).toBe(true);
        // Anyone out the whole day isn't listed.
        const allDay = standInOptions(center({ absences: [OUT, { ...OUT, id: 'ab-dov', teacherId: 't-dov' }] }), MONDAY, 't-ana');
        expect(allDay.options.map((o) => o.teacherId)).not.toContain('t-dov');
    });

    test('R38 R8 once in, the stand-in is in those rooms at those times and counts toward ratio; the break gap is left as it was', () => {
        const data = center();
        const pieces = standInPieces(data, MONDAY, 't-ana');
        const before = planDay(data, MONDAY);
        const after = planDay({ ...data, covers: covers('t-ida', pieces) }, MONDAY);
        expect(segs(after, 't-ida')).toEqual([
            ['room', 'r-tod', '07:00', '12:00'],
            ['room', 'r-tod', '12:30', '18:00']
        ]);
        const toddlers = (plan) => plan.rooms.find((r) => r.roomId === 'r-tod').staffing;
        const at = (plan, time) => toddlers(plan).find((s) => s.start <= time && s.end > time).have;
        expect([at(before, '09:00'), at(after, '09:00')]).toEqual([1, 2]);
        expect([at(before, '12:15'), at(after, '12:15')]).toEqual([1, 1]);
        expect(standInCovers({ ...data, covers: covers('t-ida', pieces) }, MONDAY, 't-ana').map((c) => c.id)).toEqual(['cv0', 'cv1']);
    });
});

describe('ACT-76 ACT-77 putting someone in, and taking them out, as one change', () => {
    test('ACT-76 ACT-78 one change: a cover step for each piece, each naming whose place it takes and the blocks their day came from; said in the history', () => {
        const data = center();
        const pieces = standInPieces(data, MONDAY, 't-ana');
        const blockIds = standInBlockIds(data, MONDAY, 't-ana');
        expect(blockIds).toEqual(['b1', 'br']);
        expect(standInBlockIds(data, '2026-12-08', 't-ana')).toEqual([]);
        const change = { type: 'standIn', standIn: { teacherId: 't-ida', standsInFor: 't-ana', date: MONDAY, pieces, blockIds } };
        expect(toDoorSteps(change, data)).toEqual([
            { op: 'cover', ref: 'cover0', teacherId: 't-ida', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '12:00', standsInFor: 't-ana', standInBlocks: ['b1', 'br'] },
            { op: 'cover', ref: 'cover1', teacherId: 't-ida', roomId: 'r-tod', date: MONDAY, start: '12:30', end: '18:00', standsInFor: 't-ana', standInBlocks: ['b1', 'br'] }
        ]);
        expect(describeChange(change, data)).toEqual({ label: 'Put Ida Office in for Ana Example on Mon, Dec 7', area: 'Covers', action: 'Added' });
    });

    test('ACT-77 taken out: the stand-in\'s covers removed in one change, said as one', () => {
        const data = center({ covers: covers('t-ida', standInPieces(center(), MONDAY, 't-ana')) });
        const change = { type: 'saveRecords', how: 'standInRemoved', teacherId: 't-ida', standsInFor: 't-ana', date: MONDAY, changes: [{ type: 'removeRecord', kind: 'cover', id: 'cv0' }, { type: 'removeRecord', kind: 'cover', id: 'cv1' }] };
        expect(toDoorSteps(change, data).map((s) => [s.op, s.id])).toEqual([['delete', 'cv0'], ['delete', 'cv1']]);
        expect(describeChange(change, data)).toMatchObject({ label: 'Took Ida Office out of Ana Example\'s place on Mon, Dec 7', area: 'Covers', action: 'Removed' });
    });
});

describe('MSG-54 the stand-in is told whose place they take', () => {
    test('MSG-54 "You\'re in for Ana Example on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM."', () => {
        const before = center();
        const pieces = standInPieces(before, MONDAY, 't-ana');
        const after = { ...before, covers: covers('t-ida', pieces) };
        expect(standInWords(after, 't-ida', MONDAY)).toBe('You\'re in for Ana Example on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM.');
        expect(standInWords(after, 't-cara', MONDAY)).toBe('');
        const out = draftsFor({ before, after, change: { type: 'standIn', standIn: { teacherId: 't-ida', standsInFor: 't-ana', date: MONDAY, pieces } }, today: SUNDAY });
        expect(out.map((d) => d.record.teacherId)).toEqual(['t-ida']);
        expect(out[0].record.body).toContain('You\'re in for Ana Example on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM.');
        expect(out[0].record.body).not.toContain('Sick');
    });
});

describe('SHOW-161 the stand-in on Today', () => {
    const render = (data) => mount('c-kvell-stand-in', KvellStandIn, { data, date: MONDAY, teacherId: 't-ana' });
    const $ = (el, s) => el.shadowRoot.querySelector(s);
    const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];

    test('SHOW-161 the day they would take, then everyone grouped by the facts, alphabetical, each with a role and Put in; nobody marked (D23)', async () => {
        const el = render(center());
        await flush();
        expect($(el, '[data-note="day"]').textContent).toBe('They\'d take Ana Example\'s day on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM. Their break and planning time stay as they are.');
        expect($$(el, '.option-name').map((n) => n.textContent)).toEqual(['Cara Float', 'Dov Test', 'Ida Office', 'Ben Sample']);
        expect($$(el, '.group').map((g) => g.dataset.group)).toEqual(['free', 'elsewhere', 'off', 'here']);
        expect($(el, '.option[data-teacher-id="t-ida"] [data-fact="role"]').textContent).toBe('Admin');
        expect(new Set($$(el, '.option').map((o) => o.className)).size).toBe(1);
        expect($$(el, 'button').map((b) => b.textContent)).toEqual(['Put in', 'Put in', 'Put in', 'Put in']);
    });

    test('SHOW-161 ACT-76 Put in sends one change with its token; the answer is said', async () => {
        const el = render(center());
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        $(el, 'button[data-teacher-id="t-ida"]').click();
        await flush();
        const change = saved.mock.calls[0][0].detail.change;
        expect(change).toMatchObject({ type: 'standIn', standIn: { teacherId: 't-ida', standsInFor: 't-ana', date: MONDAY, blockIds: ['b1', 'br'] }, token: expect.any(String) });
        expect(change.standIn.pieces).toHaveLength(2);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-focus="heading"]'));
        el.saved = { token: change.token, ok: true };
        await flush();
        expect($(el, '[data-note="status"]').textContent).toBe('Put Ida Office in for Ana Example.');
    });

    test('SHOW-161 ACT-77 with someone in their place: who and when, and Take out asks first, then sends one change', async () => {
        const data = center({ covers: covers('t-ida', standInPieces(center(), MONDAY, 't-ana')) });
        const el = render(data);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        expect($(el, '[data-note="stand-in"]').textContent).toBe('Ida Office is in for Ana Example: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM.');
        expect($$(el, '.option')).toEqual([]);
        $(el, '[data-action="ask-take-out"]').click();
        await flush();
        expect(el.shadowRoot.textContent).toContain('Take Ida Office out of Ana Example\'s place?');
        $(el, '[data-action="keep"]').click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        $(el, '[data-action="ask-take-out"]').click();
        await flush();
        $(el, '[data-action="take-out"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change).toMatchObject({ type: 'saveRecords', how: 'standInRemoved', teacherId: 't-ida', standsInFor: 't-ana', changes: [{ type: 'removeRecord', kind: 'cover', id: 'cv0' }, { type: 'removeRecord', kind: 'cover', id: 'cv1' }] });
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-focus="heading"]'));
    });

    test('ACT-77 Take out removes only the named person\'s covers in that place, never another\'s', async () => {
        const pieces = standInPieces(center(), MONDAY, 't-ana');
        const other = { id: 'cv-cara', teacherId: 't-cara', date: MONDAY, ...pieces[1], standsInFor: 't-ana' };
        const el = render(center({ covers: [...covers('t-ida', pieces.slice(0, 1)), other] }));
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        $(el, '[data-action="ask-take-out"]').click();
        await flush();
        $(el, '[data-action="take-out"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change.changes).toEqual([{ type: 'removeRecord', kind: 'cover', id: 'cv0' }]);
    });
});
