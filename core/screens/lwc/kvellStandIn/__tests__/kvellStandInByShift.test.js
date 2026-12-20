// R40 (D175): a teacher out the whole day whose usual day is two shifts or more. Whoever can take the
// whole day is listed first; when nobody can, one person for each shift. Every name is invented.
import KvellStandInDay from 'c/kvellStandInDay';
import KvellHome from 'c/kvellHome';
import { standInOptions } from 'kvell-test/testRules';
import { toDoorSteps } from 'c/kvellRecords';
import { describeChange } from 'c/kvellChangeWords';
import { draftsFor, standInWords } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const OUT = { id: 'ab-ana', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Sick' };
const SOL = { id: 't-sol', name: 'Sol Substitute', role: 'substitute', active: true };
const MAX = { id: 't-max', name: 'Max Substitute', role: 'substitute', active: true };
const CARA = { id: 't-cara', name: 'Cara Float', role: 'float', active: true };
const ana = (id, start, end) => ({ id, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start, end });
const available = (teacherId, start, end) => ({ id: `av-${teacherId}`, teacherId, kind: 'available', weekday: 1, start, end });
const AVAILABLE = [available('t-sol', '07:00', '12:00'), available('t-max', '15:00', '18:00')];

/** Ana in Toddlers Monday 7:00 to 12:00 and 3:00 to 6:00, out the whole day; Sol free only mornings, Max only afternoons. */
function twoShifts(extra = {}) {
    return smallCenter({
        teachers: [smallCenter().teachers[0], SOL, MAX],
        usualBlocks: [ana('am', '07:00', '12:00'), ana('pm', '15:00', '18:00'), ...AVAILABLE],
        absences: [OUT],
        ...extra
    });
}
/** As twoShifts, with Cara, a float on shift all day, who can take the whole day. */
const withCara = (extra = {}) => twoShifts({ teachers: [smallCenter().teachers[0], SOL, MAX, CARA], usualBlocks: [...twoShifts().usualBlocks, { id: 'b3', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '07:00', end: '18:00' }], ...extra });
/** Ana's three shifts: 7:00 to 9:00, 10:00 to 12:00, 3:00 to 6:00. */
const threeShifts = (extra = {}) => twoShifts({ usualBlocks: [ana('a', '07:00', '09:00'), ana('b', '10:00', '12:00'), ana('c', '15:00', '18:00'), ...AVAILABLE], ...extra });
const MORNING = { roomId: 'r-tod', start: '07:00', end: '12:00' };
const AFTERNOON = { roomId: 'r-tod', start: '15:00', end: '18:00' };
const cover = (id, teacherId, piece) => ({ id, teacherId, date: MONDAY, ...piece, standsInFor: 't-ana' });
/** Ana's own cover in Pre-K, not standing in for anyone. */
const own = (start, end) => ({ id: `own-${start}`, teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start, end });
const span = (s) => [s.start, s.end, s.extra.map((x) => [x.start, x.end]), s.pieces.map((p) => [p.roomId, p.start, p.end])];

afterEach(() => {
    clearPage();
});

describe('R40 whole day first, then one person for each usual shift', () => {
    test('R40 a day of one shift is listed as R38 lists it: everyone, no shifts', () => {
        const answer = standInOptions(smallCenter({ absences: [OUT] }), MONDAY, 't-ana');
        expect(Object.keys(answer)).toEqual(['pieces', 'options']);
        expect(answer.options.map((o) => o.teacherId)).toEqual(['t-ben', 't-cara', 't-dov']);
    });

    test('R40 shifts come from usual blocks only: one usual shift and a cover of their own after it is one day, as R38', () => {
        const answer = standInOptions(twoShifts({ usualBlocks: [ana('am', '07:00', '12:00'), ...AVAILABLE], covers: [own('13:00', '14:00')] }), MONDAY, 't-ana');
        expect(Object.keys(answer)).toEqual(['pieces', 'options']);
        expect(answer.pieces).toEqual([MORNING, { roomId: 'r-pre', start: '13:00', end: '14:00' }]);
        // Sol can take only the morning, and is still listed (R37, SHOW-165).
        expect(answer.options.map((o) => o.teacherId)).toEqual(['t-max', 't-sol']);
    });

    test('R40 a substitute, whose shifts are their covers (R39), always has the whole-day stand-in', () => {
        const SUB = { id: 't-sub', name: 'Sub Example', role: 'substitute', active: true };
        const data = twoShifts({
            teachers: [...twoShifts().teachers, SUB],
            absences: [{ ...OUT, teacherId: 't-sub' }],
            covers: [{ id: 'c1', teacherId: 't-sub', roomId: 'r-pre', date: MONDAY, start: '07:00', end: '10:00' }, { id: 'c2', teacherId: 't-sub', roomId: 'r-pre', date: MONDAY, start: '14:00', end: '17:00' }]
        });
        expect(Object.keys(standInOptions(data, MONDAY, 't-sub'))).toEqual(['pieces', 'options']);
    });

    test('R40 with someone who can take the whole day, everyone is listed as R38 lists them; each shift says who could take it', () => {
        const answer = standInOptions(withCara(), MONDAY, 't-ana');
        expect(answer.byShift).toBe(false);
        expect(answer.options.map((o) => [o.teacherId, o.misses.length])).toEqual([['t-cara', 0], ['t-max', 1], ['t-sol', 1]]);
        expect(answer.shifts.map((s) => [...span(s), s.options.map((o) => o.teacherId)])).toEqual([
            ['07:00', '12:00', [], [['r-tod', '07:00', '12:00']], ['t-cara', 't-max', 't-sol']],
            ['15:00', '18:00', [], [['r-tod', '15:00', '18:00']], ['t-cara', 't-max', 't-sol']]
        ]);
    });

    test('R40 SHOW-165 nobody can take the whole day: one list for each shift, nobody left out; someone who can take one shift takes it there and misses the other', () => {
        const answer = standInOptions(twoShifts(), MONDAY, 't-ana');
        expect(answer.byShift).toBe(true);
        expect(answer.options.map((o) => o.teacherId)).toEqual(['t-max', 't-sol']);
        const [am, pm] = answer.shifts;
        const by = (s) => Object.fromEntries(s.options.map((o) => [o.teacherId, [o.takes, o.misses.map((m) => m.why)]]));
        expect([am.start, am.end, by(am)]).toEqual(['07:00', '12:00', { 't-sol': [[MORNING], []], 't-max': [[], ['notAvailable']] }]);
        expect([pm.start, pm.end, by(pm)]).toEqual(['15:00', '18:00', { 't-sol': [[], ['notAvailable']], 't-max': [[AFTERNOON], []] }]);
    });

    test('R40 three shifts or more: one list for each', () => {
        const answer = standInOptions(threeShifts(), MONDAY, 't-ana');
        expect(answer.byShift).toBe(true);
        expect(answer.shifts.map((s) => [s.start, s.end])).toEqual([['07:00', '09:00'], ['10:00', '12:00'], ['15:00', '18:00']]);
        // Sol can take both morning shifts but not the afternoon, so not the whole day.
        expect(answer.shifts.map((s) => s.options.filter((o) => !o.misses.length).map((o) => o.teacherId))).toEqual([['t-sol'], ['t-sol'], ['t-max']]);
    });

    test('R40 pieces are clipped at the shifts\' edges; a part outside every shift goes with the nearest shift, the earlier on a tie', () => {
        // A cover of hers from 2:00 to 4:00 runs into the afternoon shift: one afternoon, 2:00 to 3:00 extra.
        expect(standInOptions(twoShifts({ covers: [own('14:00', '16:00')] }), MONDAY, 't-ana').shifts.map(span)).toEqual([
            ['07:00', '12:00', [], [['r-tod', '07:00', '12:00']]],
            ['15:00', '18:00', [['14:00', '15:00']], [['r-pre', '14:00', '16:00'], ['r-tod', '16:00', '18:00']]]
        ]);
        // 11:00 to 1:00 runs out of the morning: the morning keeps its own times, 12:00 to 1:00 extra.
        expect(standInOptions(twoShifts({ covers: [own('11:00', '13:00')] }), MONDAY, 't-ana').shifts.map(span)).toEqual([
            ['07:00', '12:00', [['12:00', '13:00']], [['r-tod', '07:00', '11:00'], ['r-pre', '11:00', '13:00']]],
            ['15:00', '18:00', [], [['r-tod', '15:00', '18:00']]]
        ]);
        // 12:00 to 3:00 bridges the two and touches both: it goes with the morning, and the day stays two shifts.
        expect(standInOptions(twoShifts({ covers: [own('12:00', '15:00')] }), MONDAY, 't-ana').shifts.map(span)).toEqual([
            ['07:00', '12:00', [['12:00', '15:00']], [['r-tod', '07:00', '12:00'], ['r-pre', '12:00', '15:00']]],
            ['15:00', '18:00', [], [['r-tod', '15:00', '18:00']]]
        ]);
        // 1:30 to 2:30 is nearer the afternoon; 1:00 to 2:00, as near each, goes with the morning.
        expect(standInOptions(twoShifts({ covers: [own('13:30', '14:30')] }), MONDAY, 't-ana').shifts.map((s) => s.extra)).toEqual([[], [{ start: '13:30', end: '14:30' }]]);
        expect(standInOptions(twoShifts({ covers: [own('13:00', '14:00')] }), MONDAY, 't-ana').shifts.map((s) => s.extra)).toEqual([[{ start: '13:00', end: '14:00' }], []]);
    });
});

describe('SHOW-177 ACT-80 ACT-81 the stand-in on Today, one shift at a time', () => {
    const render = (data) => mount('c-kvell-stand-in-day', KvellStandInDay, { data, date: MONDAY, teacherId: 't-ana' });
    const $ = (el, s) => el.shadowRoot.querySelector(s);
    const panels = (el) => [...el.shadowRoot.querySelectorAll('c-kvell-stand-in[data-shift]')];
    // One stand-in for the whole day.
    const whole = (el) => el.shadowRoot.querySelector('c-kvell-stand-in:not([data-shift])');
    const text = (el, s) => $(el, s)?.textContent;
    const names = (el) => [...el.shadowRoot.querySelectorAll('.option-name')].map((n) => n.textContent);

    test('SHOW-177 nobody can take the whole day: said, then each shift under its own heading, one level above its groups', async () => {
        const el = render(twoShifts());
        await flush();
        expect(text(el, 'h3')).toBe('In Ana Example\'s place');
        expect(text(el, '[data-note="shifts"]')).toBe('Nobody can take Ana Example\'s whole day on Mon, Dec 7, so each shift can have its own person.');
        expect(whole(el)).toBeNull();
        const [am, pm] = panels(el);
        expect([am.shift, pm.shift]).toEqual(['07:00', '15:00']);
        expect(text(am, 'h4')).toBe('In Ana Example\'s place, 7:00 AM to 12:00 PM');
        expect(am.shadowRoot.querySelectorAll('.place-head h5').length).toBeGreaterThan(0);
        expect(am.shadowRoot.querySelector('.place-head h4')).toBeNull();
        expect(text(am, '[data-note="day"]')).toBe('They\'d take Ana Example\'s shift on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM.');
        expect(text(pm, 'h4')).toBe('In Ana Example\'s place, 3:00 PM to 6:00 PM');
        expect(names(am)).toEqual(['Max Substitute', 'Sol Substitute']);
        // SHOW-165 in a shift's list: someone who can take none of it says so of the shift.
        expect(text(am, '.option[data-teacher-id="t-max"] [data-fact="uncovered"]')).toBe('Available from 3:00 PM, so they can\'t take any of Ana Example\'s shift.');
    });

    test('SHOW-177 a shift with a part of hers outside it says that too in its heading', async () => {
        const el = render(twoShifts({ covers: [own('11:00', '13:00')] }));
        await flush();
        expect(text(panels(el)[0], 'h4')).toBe('In Ana Example\'s place, 7:00 AM to 12:00 PM (and 12:00 PM to 1:00 PM)');
    });

    test('SHOW-177 with someone who can take the whole day: one stand-in, the whole-day takers first, then everyone else as R38 lists them', async () => {
        const el = render(withCara());
        await flush();
        expect(panels(el)).toEqual([]);
        expect(text(whole(el), '[data-note="day"]')).toBe('They\'d take Ana Example\'s day on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM and 3:00 PM to 6:00 PM. Their break and planning time stay as they are. Who can take the whole day is listed first.');
        expect([...whole(el).shadowRoot.querySelectorAll('[data-section]')].map((s) => s.textContent)).toEqual(['Can take the whole day', 'Can take part of it']);
        // Real headings: the sections one level under the day's h3, their groups one level under them.
        expect([...whole(el).shadowRoot.querySelectorAll('[data-section]')].map((s) => s.tagName)).toEqual(['H4', 'H4']);
        expect(whole(el).shadowRoot.querySelectorAll('.place-head h5').length).toBeGreaterThan(1);
        expect(whole(el).shadowRoot.querySelector('.place-head h4')).toBeNull();
        expect(names(whole(el))).toEqual(['Cara Float', 'Max Substitute', 'Sol Substitute']);
        expect(whole(el).shadowRoot.querySelector('.option[data-teacher-id="t-sol"] [data-action="put-in"]').disabled).toBe(false);
    });

    test('ACT-80 Put in for a shift sends one change: that shift\'s pieces, naming the shift for the history; said with its times', async () => {
        const el = render(twoShifts());
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        panels(el)[0].shadowRoot.querySelector('[data-action="put-in"][data-teacher-id="t-sol"]').click();
        await flush();
        const change = saved.mock.calls[0][0].detail.change;
        expect(change).toMatchObject({ type: 'standIn', standIn: { teacherId: 't-sol', standsInFor: 't-ana', date: MONDAY, pieces: [MORNING], blockIds: ['am', 'pm'], shift: { start: '07:00', end: '12:00' } }, token: expect.any(String) });
        expect(toDoorSteps(change, twoShifts())).toEqual([{ op: 'cover', ref: 'cover0', teacherId: 't-sol', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '12:00', standsInFor: 't-ana', standInBlocks: ['am', 'pm'] }]);
        expect(describeChange(change, twoShifts()).label).toBe('Put Sol Substitute in for Ana Example on Mon, Dec 7, 7:00 AM to 12:00 PM');
        el.saved = { token: change.token, ok: true };
        await flush();
        expect(text(panels(el)[0], '[data-note="status"]')).toBe('Put Sol Substitute in for Ana Example, 7:00 AM to 12:00 PM.');
    });

    test('SHOW-177 ACT-81 one shift filled: it says who, with Take out, and the other still lists who could take it; Take out takes only that person out', async () => {
        const el = render(twoShifts({ covers: [cover('cv-sol', 't-sol', MORNING)] }));
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        expect(text(el, '[data-note="shifts"]')).toBe('Ana Example\'s day on Mon, Dec 7 is taken one shift at a time.');
        const [am, pm] = panels(el);
        expect(text(am, '[data-note="stand-in"]')).toBe('Sol Substitute is in for Ana Example: Toddlers, 7:00 AM to 12:00 PM.');
        expect(am.shadowRoot.querySelector('[data-note="uncovered"]')).toBeNull();
        expect(pm.shadowRoot.querySelector('[data-note="stand-in"]')).toBeNull();
        expect([...pm.shadowRoot.querySelectorAll('[data-action="put-in"]')].map((b) => b.dataset.teacherId)).toEqual(['t-max', 't-sol']);
        am.shadowRoot.querySelector('[data-action="ask-take-out"]').click();
        await flush();
        expect(am.shadowRoot.textContent).toContain('Take Sol Substitute out of Ana Example\'s place?');
        am.shadowRoot.querySelector('[data-action="take-out"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change).toMatchObject({ how: 'standInRemoved', teacherId: 't-sol', changes: [{ type: 'removeRecord', kind: 'cover', id: 'cv-sol' }] });
    });

    test('SHOW-177 ACT-81 both shifts filled by two people: each says who, and each comes out on its own', async () => {
        const data = twoShifts({ covers: [cover('cv-sol', 't-sol', MORNING), cover('cv-max', 't-max', AFTERNOON)] });
        const el = render(data);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        const [am, pm] = panels(el);
        expect([text(am, '[data-note="stand-in"]'), text(pm, '[data-note="stand-in"]')]).toEqual([
            'Sol Substitute is in for Ana Example: Toddlers, 7:00 AM to 12:00 PM.',
            'Max Substitute is in for Ana Example: Toddlers, 3:00 PM to 6:00 PM.'
        ]);
        pm.shadowRoot.querySelector('[data-action="ask-take-out"]').click();
        await flush();
        pm.shadowRoot.querySelector('[data-action="take-out"]').click();
        await flush();
        const change = saved.mock.calls[0][0].detail.change;
        expect(change.changes).toEqual([{ type: 'removeRecord', kind: 'cover', id: 'cv-max' }]);
        expect(describeChange(change, data).label).toBe('Took Max Substitute out of Ana Example\'s place on Mon, Dec 7');
    });

    test('ACT-79 ACT-81 a shift\'s stand-in also in another shift comes out of both: the question and the status say every time', async () => {
        const B = { roomId: 'r-tod', start: '10:00', end: '12:00' };
        const data = threeShifts({ covers: [cover('cv-a', 't-sol', { roomId: 'r-tod', start: '07:00', end: '09:00' }), cover('cv-b', 't-sol', B), cover('cv-c', 't-max', AFTERNOON)] });
        const el = render(data);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        const [a] = panels(el);
        expect(panels(el)).toHaveLength(3);
        a.shadowRoot.querySelector('[data-action="ask-take-out"]').click();
        await flush();
        expect(a.shadowRoot.textContent).toContain('Take Sol Substitute out of Ana Example\'s place (7:00 AM to 9:00 AM and 10:00 AM to 12:00 PM)?');
        a.shadowRoot.querySelector('[data-action="take-out"]').click();
        await flush();
        const change = saved.mock.calls[0][0].detail.change;
        expect(change.changes.map((c) => c.id)).toEqual(['cv-a', 'cv-b']);
        el.saved = { token: change.token, ok: true };
        await flush();
        expect(text(a, '[data-note="status"]')).toBe('Took Sol Substitute out of Ana Example\'s place (7:00 AM to 9:00 AM and 10:00 AM to 12:00 PM).');
    });

    test('SHOW-177 ACT-79 one person in for every shift is one stand-in for the day, taken out as one', async () => {
        const el = render(twoShifts({ covers: [cover('cv0', 't-sol', MORNING), cover('cv1', 't-sol', AFTERNOON)] }));
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        expect(panels(el)).toEqual([]);
        expect(text(whole(el), '[data-note="stand-in"]')).toBe('Sol Substitute is in for Ana Example: Toddlers, 7:00 AM to 12:00 PM and 3:00 PM to 6:00 PM.');
        $(whole(el), '[data-action="ask-take-out"]').click();
        await flush();
        $(whole(el), '[data-action="take-out"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change.changes.map((c) => c.id)).toEqual(['cv0', 'cv1']);
    });

    test('SHOW-161 SHOW-177 a second shift\'s Put in that makes one person\'s day: the status is kept, and focus goes to the day\'s stand-in heading', async () => {
        const first = twoShifts({ covers: [cover('cv0', 't-sol', MORNING)] });
        const el = render(first);
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        // Sol is put in for the afternoon too (as if they were free then).
        const pm = panels(el)[1];
        pm.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'standIn', token: 'tk', standIn: { teacherId: 't-sol', standsInFor: 't-ana', date: MONDAY, pieces: [AFTERNOON], shift: { start: '15:00', end: '18:00' } } } } }));
        el.data = twoShifts({ covers: [cover('cv0', 't-sol', MORNING), cover('cv1', 't-sol', AFTERNOON)] });
        el.saved = { token: 'tk', ok: true };
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
        expect(panels(el)).toEqual([]);
        expect(text(whole(el), '[data-note="status"]')).toBe('Put Sol Substitute in for Ana Example, 3:00 PM to 6:00 PM.');
        expect(whole(el).shadowRoot.activeElement).toBe($(whole(el), '[data-focus="heading"]'));
    });

    test('SHOW-161 SHOW-177 the day\'s Take out that opens the shifts: the status is kept, and focus goes to the shifts\' heading', async () => {
        const el = render(twoShifts({ covers: [cover('cv0', 't-sol', MORNING), cover('cv1', 't-sol', AFTERNOON)] }));
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        $(whole(el), '[data-action="ask-take-out"]').click();
        await flush();
        $(whole(el), '[data-action="take-out"]').click();
        await flush();
        const { token } = saved.mock.calls[0][0].detail.change;
        el.saved = { token, ok: true };
        el.data = twoShifts();
        await flush();
        expect(panels(el)).toHaveLength(2);
        expect(text(el, '[data-note="status"]')).toBe('Took Sol Substitute out of Ana Example\'s place.');
        expect(el.shadowRoot.activeElement).toBe($(el, 'h3'));
    });

    test('ACT-81 undoing the second Put in of a day one person took leaves them in the first shift only, shift by shift again', async () => {
        const el = render(twoShifts({ covers: [cover('cv0', 't-sol', MORNING), cover('cv1', 't-sol', AFTERNOON)] }));
        await flush();
        expect(panels(el)).toEqual([]);
        el.data = twoShifts({ covers: [cover('cv0', 't-sol', MORNING)] });
        await flush();
        const [am, pm] = panels(el);
        expect(text(am, '[data-note="stand-in"]')).toBe('Sol Substitute is in for Ana Example: Toddlers, 7:00 AM to 12:00 PM.');
        expect(pm.shadowRoot.querySelectorAll('[data-action="put-in"]')).toHaveLength(2);
    });
});

describe('MSG-55 SHOW-161 each shift\'s stand-in is told their shift, and Today\'s mark names them all', () => {
    test('MSG-55 a shift\'s stand-in is told only their shift', () => {
        const data = twoShifts({ covers: [cover('cv-sol', 't-sol', MORNING), cover('cv-max', 't-max', AFTERNOON)] });
        expect(standInWords(data, 't-sol', MONDAY)).toBe('You\'re in for Ana Example that day: Toddlers, 7:00 AM to 12:00 PM.');
        expect(standInWords(data, 't-max', MONDAY)).toBe('You\'re in for Ana Example that day: Toddlers, 3:00 PM to 6:00 PM.');
        const change = { type: 'standIn', standIn: { teacherId: 't-max', standsInFor: 't-ana', date: MONDAY, pieces: [AFTERNOON], shift: { start: '15:00', end: '18:00' } } };
        const before = twoShifts({ covers: [cover('cv-sol', 't-sol', MORNING)] });
        const drafts = draftsFor({ before, after: data, change, today: '2026-12-06' });
        expect(drafts.map((d) => d.record.teacherId)).toEqual(['t-max']);
        expect(drafts[0].record.body).toContain('You\'re in for Ana Example that day: Toddlers, 3:00 PM to 6:00 PM.');
    });

    test('SHOW-161 SHOW-632 R40 Time off\'s pop-up on This week names each person in their place, by their shift\'s time', async () => {
        const data = twoShifts({ covers: [cover('cv-max', 't-max', AFTERNOON), cover('cv-sol', 't-sol', MORNING)] });
        const el = mount('c-kvell-home', KvellHome, { data, today: MONDAY });
        el.shadowRoot.querySelector('[data-count="timeOff"]').click();
        await Promise.resolve();
        const day = el.shadowRoot.querySelector('.out-day');
        expect(day.textContent).toMatch(/; Sol Substitute and Max Substitute in their place$/);
    });
});
