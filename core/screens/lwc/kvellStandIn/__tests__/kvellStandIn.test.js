// A whole-day stand-in (D163): one person in an absent teacher's place for the day. Every name is invented.
import KvellStandIn from 'c/kvellStandIn';
import { planDay, standInPieces, standInOptions, standInCovers, standInBlockIds, absentAllDay, groupStandInOptions, groupCoverOptions } from 'kvell-test/testRules';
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
            { status: 'notScheduled', start: '07:00', end: '12:00', placeId: 'r-tod' },
            { status: 'notScheduled', start: '12:30', end: '18:00', placeId: 'r-tod' }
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
    test('MSG-54 "You\'re in for Ana Example that day: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM.", the date said once', () => {
        const before = center();
        const pieces = standInPieces(before, MONDAY, 't-ana');
        const after = { ...before, covers: covers('t-ida', pieces) };
        expect(standInWords(after, 't-ida', MONDAY)).toBe('You\'re in for Ana Example that day: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM.');
        expect(standInWords(after, 't-cara', MONDAY)).toBe('');
        const out = draftsFor({ before, after, change: { type: 'standIn', standIn: { teacherId: 't-ida', standsInFor: 't-ana', date: MONDAY, pieces } }, today: SUNDAY });
        expect(out.map((d) => d.record.teacherId)).toEqual(['t-ida']);
        const body = out[0].record.body;
        expect(body).toContain('You\'re in for Ana Example that day: Toddlers, 7:00 AM to 12:00 PM and 12:30 PM to 6:00 PM.');
        expect(body.match(/Dec 7/g)).toHaveLength(1);
        // Time that was free before is said by whose place it is, not again under What changed.
        expect(body).not.toContain('What changed');
        expect(body).not.toContain('instead of');
        expect(body).not.toContain('Sick');
    });

    test('MSG-54 a stand-in taken from their own room is still told what they leave', () => {
        const before = center();
        const pieces = standInPieces(before, MONDAY, 't-ana');
        const after = { ...before, covers: covers('t-dov', pieces) };
        const [draft] = draftsFor({ before, after, change: { type: 'standIn', standIn: { teacherId: 't-dov', standsInFor: 't-ana', date: MONDAY, pieces } }, today: SUNDAY });
        expect(draft.record.body).toContain('You\'re in for Ana Example that day: Toddlers');
        expect(draft.record.body).toContain('instead of in Pre-K');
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
        expect($(el, '.option[data-teacher-id="t-ida"] [data-fact="summary"]').textContent).toBe('Admin · Not scheduled');
        expect($(el, '.option[data-teacher-id="t-cara"] [data-fact="summary"]').textContent).toBe('Float · Free for all those times');
        expect($(el, '.option[data-teacher-id="t-dov"] [data-fact="summary"]').textContent).toBe('Lead · In Pre-K · Changes Pre-K');
        expect(new Set($$(el, '.option').map((o) => o.className)).size).toBe(1);
        expect($$(el, '[data-action="put-in"]').map((b) => b.textContent)).toEqual(['Put in', 'Put in', 'Put in', 'Put in']);
    });

    test('SHOW-161 ACT-76 Put in sends one change with its token; the answer is said', async () => {
        const el = render(center());
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        $(el, '[data-action="put-in"][data-teacher-id="t-ida"]').click();
        await flush();
        const change = saved.mock.calls[0][0].detail.change;
        expect(change).toMatchObject({ type: 'standIn', standIn: { teacherId: 't-ida', standsInFor: 't-ana', date: MONDAY, blockIds: ['b1', 'br'] }, token: expect.any(String) });
        expect(change.standIn.pieces).toHaveLength(2);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-focus="heading"]'));
        el.saved = { token: change.token, ok: true };
        await flush();
        expect($(el, '[data-note="status"]').textContent).toBe('Put Ida Office in for Ana Example.');
        expect([...$(el, '[data-note="status"]').classList].sort()).toEqual(['kv-label', 'kv-status']);
    });

    test('SHOW-190 a refused Put in is said in the warning\'s look, never small grey words; the next try is quiet again', async () => {
        const el = render(center());
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        $(el, '[data-action="put-in"][data-teacher-id="t-ida"]').click();
        await flush();
        el.saved = { token: saved.mock.calls[0][0].detail.change.token, ok: false, error: 'Salesforce said no.' };
        await flush();
        const status = $(el, '[data-note="status"]');
        expect([status.textContent, [...status.classList].sort()]).toEqual(["Ida Office wasn't put in: Salesforce said no.", ['kv-status', 'kv-warning']]);
        $(el, '[data-action="put-in"][data-teacher-id="t-ida"]').click();
        await flush();
        expect([$(el, '[data-note="status"]').textContent, [...$(el, '[data-note="status"]').classList].sort()]).toEqual(['Saving…', ['kv-label', 'kv-status']]);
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

describe('R38 SHOW-165 someone who can take only part of the day', () => {
    const SUB = { id: 't-sub', name: 'Sol Substitute', role: 'substitute', active: true };
    const MORNINGS = { id: 'av1', teacherId: 't-sub', kind: 'available', weekday: 1, start: '07:00', end: '12:00' };
    const partCenter = (extra = {}) => {
        const base = center();
        return { ...base, teachers: [...base.teachers, SUB], usualBlocks: [...base.usualBlocks, MORNINGS], ...extra };
    };
    const render = (data) => mount('c-kvell-stand-in', KvellStandIn, { data, date: MONDAY, teacherId: 't-ana' });
    const $ = (el, s) => el.shadowRoot.querySelector(s);

    test('R38 they take the part of the day they are available and not absent; the rest is what they miss, and why', () => {
        const data = partCenter({ absences: [OUT, { id: 'ab-dov', teacherId: 't-dov', date: MONDAY, start: '07:00', end: '09:00' }] });
        const by = Object.fromEntries(standInOptions(data, MONDAY, 't-ana').options.map((o) => [o.teacherId, o]));
        expect([by['t-sub'].takes, by['t-sub'].misses]).toEqual([
            [{ roomId: 'r-tod', start: '07:00', end: '12:00' }],
            [{ roomId: 'r-tod', start: '12:30', end: '18:00', why: 'notAvailable' }]
        ]);
        expect([by['t-dov'].takes, by['t-dov'].misses, by['t-dov'].out]).toEqual([
            [{ roomId: 'r-tod', start: '09:00', end: '12:00' }, { roomId: 'r-tod', start: '12:30', end: '18:00' }],
            [{ roomId: 'r-tod', start: '07:00', end: '09:00', why: 'absent' }],
            [{ start: '07:00', end: '09:00' }]
        ]);
        // Someone with no availability said and not absent takes all of it.
        expect([by['t-ida'].takes, by['t-ida'].misses]).toEqual([standInPieces(data, MONDAY, 't-ana'), []]);
        // What choosing them would do is for the part they take: Dov leaves Pre-K short only from 9:00.
        expect(by['t-dov'].effects.length).toBeGreaterThan(0);
        expect(by['t-dov'].effects.every((e) => e.start >= '09:00')).toBe(true);
    });

    test('SHOW-165 the row says it plainly; Put in sends only the part they take; once in, the rest is said to stay uncovered', async () => {
        const data = partCenter({ absences: [OUT, { id: 'ab-dov', teacherId: 't-dov', date: MONDAY, start: '07:00', end: '09:00' }] });
        const el = render(data);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        expect($(el, '.option[data-teacher-id="t-sub"] [data-fact="uncovered"]').textContent).toBe('Available until 12:00 PM: Toddlers from 12:30 PM to 6:00 PM would stay uncovered.');
        // The availability is said once, in the note.
        expect($(el, '.option[data-teacher-id="t-sub"] [data-fact="summary"]').textContent).toBe('Substitute');
        expect($(el, '.option[data-teacher-id="t-dov"] [data-fact="uncovered"]').textContent).toBe('Out until 9:00 AM: Toddlers from 7:00 AM to 9:00 AM would stay uncovered.');
        expect($(el, '.option[data-teacher-id="t-ida"] [data-fact="uncovered"]')).toBeNull();
        const sub = '.option[data-teacher-id="t-sub"]';
        expect($(el, `${sub} [data-action="put-in"]`).getAttribute('aria-describedby')).toBe(`${$(el, `${sub} [data-fact="summary"]`).id} ${$(el, `${sub} [data-fact="uncovered"]`).id}`);
        $(el, '[data-action="put-in"][data-teacher-id="t-sub"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change.standIn.pieces).toEqual([{ roomId: 'r-tod', start: '07:00', end: '12:00' }]);
        const inNow = render({ ...data, covers: covers('t-sub', [{ roomId: 'r-tod', start: '07:00', end: '12:00' }]) });
        await flush();
        expect($(inNow, '[data-note="stand-in"]').textContent).toBe('Sol Substitute is in for Ana Example: Toddlers, 7:00 AM to 12:00 PM.');
        expect($(inNow, '[data-note="uncovered"]').textContent).toBe('Toddlers, 12:30 PM to 6:00 PM stays uncovered.');
    });

    test('SHOW-165 someone who can take none of it is listed with why, and their Put in does nothing', async () => {
        const data = partCenter({ usualBlocks: [...center().usualBlocks, { ...MORNINGS, start: '06:00', end: '07:00' }] });
        const el = render(data);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        expect($(el, '.option[data-teacher-id="t-sub"] [data-fact="uncovered"]').textContent).toBe('Available until 7:00 AM, so they can\'t take any of Ana Example\'s day.');
        expect($(el, '[data-action="put-in"][data-teacher-id="t-sub"]').disabled).toBe(true);
        $(el, '[data-action="put-in"][data-teacher-id="t-sub"]').click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
    });

    test('SHOW-165 availability wholly inside a time they are out is said once, as "Out"', async () => {
        const el = render(partCenter({ absences: [OUT, { id: 'ab-sub', teacherId: 't-sub', date: MONDAY, start: '07:00', end: '12:00' }] }));
        await flush();
        expect($(el, '.option[data-teacher-id="t-sub"] [data-fact="uncovered"]').textContent).toBe('Out until 12:00 PM, so they can\'t take any of Ana Example\'s day.');
    });
});

describe('R38 SHOW-164 the stand-in list stays short to read', () => {
    const render = (data) => mount('c-kvell-stand-in', KvellStandIn, { data, date: MONDAY, teacherId: 't-ana' });
    const $ = (el, s) => el.shadowRoot.querySelector(s);
    const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
    /** Nine admins, none on the plan: a big "Not scheduled then" group. */
    const many = () => {
        const base = center();
        const admins = Array.from({ length: 9 }, (_, i) => ({ id: `t-ad${i}`, name: `Admin Person ${i + 1}`, role: 'admin', active: true }));
        return { ...base, teachers: [...base.teachers, ...admins] };
    };

    test('R38 someone already in the absent teacher\'s room for part of the day is grouped there, ahead of their break', () => {
        const data = center({ usualBlocks: [...center().usualBlocks, { id: 'bb', teacherId: 't-ben', kind: 'break', weekday: 1, start: '09:00', end: '09:30' }] });
        const { options } = standInOptions(data, MONDAY, 't-ana');
        const ben = (groups) => groups.find((g) => g.options.some((o) => o.teacherId === 't-ben')).key;
        expect([ben(groupStandInOptions(options)), ben(groupCoverOptions(options))]).toEqual(['here', 'away']);
    });

    test('SHOW-164 a group of more than eight starts closed with its count and Show; Show opens it; Find opens every group', async () => {
        const el = render(many());
        await flush();
        const toggle = () => $(el, '[data-group="off"] [data-action="toggle-group"]');
        expect($(el, '[data-group="off"] h4').textContent).toBe('Not scheduled then · 10');
        expect([toggle().textContent, toggle().getAttribute('aria-expanded'), toggle().getAttribute('aria-controls')]).toEqual(['Show 10', 'false', null]);
        expect(toggle().getAttribute('aria-label')).toBe('Show not scheduled then, 10 teachers');
        expect($$(el, '[data-group="off"] .option')).toEqual([]);
        // A small group is open, with no Show.
        expect([$(el, '[data-group="free"] [data-action="toggle-group"]'), $$(el, '[data-group="free"] .option').length]).toEqual([null, 1]);
        toggle().click();
        await flush();
        const list = $(el, '[data-group="off"] ul.options');
        expect([toggle().textContent, toggle().getAttribute('aria-expanded'), toggle().getAttribute('aria-controls'), list.querySelectorAll('.option').length]).toEqual(['Hide', 'true', list.id, 10]);
        toggle().click();
        await flush();
        const find = $(el, '[data-find]');
        find.value = 'person 9';
        find.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect([toggle(), $$(el, '[data-group="off"] .option-name').map((n) => n.textContent)]).toEqual([null, ['Admin Person 9']]);
    });

    test('SHOW-164 Show\'s label keeps a name in the heading as written', async () => {
        const base = center();
        const extra = Array.from({ length: 9 }, (_, i) => ({ id: `t-tod${i}`, name: `Tod Person ${i + 1}`, role: 'assistant', active: true }));
        const blocks = extra.map((t) => ({ id: `b-${t.id}`, teacherId: t.id, kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' }));
        const el = render({ ...base, teachers: [...base.teachers, ...extra], usualBlocks: [...base.usualBlocks, ...blocks] });
        await flush();
        expect($(el, '[data-group="here"] [data-action="toggle-group"]').getAttribute('aria-label')).toBe('Show already in Ana Example\'s room then, 10 teachers');
    });

    test('SHOW-164 each row is one line of facts; Details opens the rest, saying whether it is open', async () => {
        const data = center({ usualBlocks: [...center().usualBlocks, { id: 'db', teacherId: 't-dov', kind: 'break', weekday: 1, start: '10:00', end: '10:30' }] });
        const el = render(data);
        await flush();
        const row = '.option[data-teacher-id="t-dov"]';
        const details = () => $(el, `${row} [data-action="details"]`);
        expect($(el, `${row} [data-fact="summary"]`).textContent).toBe('Lead · In Pre-K and on break · Changes Pre-K');
        expect([details().textContent, details().getAttribute('aria-expanded'), details().getAttribute('aria-label'), details().getAttribute('aria-controls'), $(el, `${row} [data-details]`)])
            .toEqual(['Details', 'false', 'Details for Dov Test', null, null]);
        details().click();
        await flush();
        const opened = $(el, `${row} [data-details]`);
        expect([details().textContent, details().getAttribute('aria-expanded'), details().getAttribute('aria-controls')]).toEqual(['Hide details', 'true', opened.id]);
        expect([...opened.querySelectorAll('[data-fact]')].map((li) => li.textContent)).toEqual([
            'In Pre-K, 7:00 AM to 10:00 AM, 10:30 AM to 12:00 PM and 12:30 PM to 6:00 PM',
            'On break, 10:00 AM to 10:30 AM'
        ]);
        expect(opened.textContent).toContain('Their break, 10:00 AM to 10:30 AM, would be lost');
        expect(opened.querySelector('.effect').textContent).toContain('Pre-K would be 1 under');
    });
});
