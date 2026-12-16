// R40 (D175): a teacher out the whole day whose day is two shifts or more. Whoever can take the whole day
// is offered first; when nobody can, one person for each shift. Every name is invented.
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

/** Ana in Toddlers Monday 7:00 to 12:00 and 3:00 to 6:00, out the whole day; Sol free only mornings, Max only afternoons. */
function twoShifts(extra = {}) {
    return smallCenter({
        teachers: [smallCenter().teachers[0], SOL, MAX],
        usualBlocks: [ana('am', '07:00', '12:00'), ana('pm', '15:00', '18:00'), available('t-sol', '07:00', '12:00'), available('t-max', '15:00', '18:00')],
        absences: [OUT],
        ...extra
    });
}
const MORNING = { roomId: 'r-tod', start: '07:00', end: '12:00' };
const AFTERNOON = { roomId: 'r-tod', start: '15:00', end: '18:00' };
const cover = (id, teacherId, piece) => ({ id, teacherId, date: MONDAY, ...piece, standsInFor: 't-ana' });

afterEach(() => {
    clearPage();
});

describe('R40 whole day first, then one person for each shift', () => {
    test('R40 a day of one shift is listed as R38 lists it: everyone, no shifts', () => {
        const data = smallCenter({ absences: [OUT] });
        const answer = standInOptions(data, MONDAY, 't-ana');
        expect(Object.keys(answer)).toEqual(['pieces', 'options']);
        expect(answer.options.map((o) => o.teacherId)).toEqual(['t-ben', 't-cara', 't-dov']);
    });

    test('R40 with someone who can take the whole day, only they are listed; the shifts each say who could take them', () => {
        const data = twoShifts({ teachers: [smallCenter().teachers[0], SOL, MAX, CARA], usualBlocks: [...twoShifts().usualBlocks, { id: 'b3', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '07:00', end: '18:00' }] });
        const answer = standInOptions(data, MONDAY, 't-ana');
        expect(answer.byShift).toBe(false);
        expect(answer.options.map((o) => [o.teacherId, o.takes, o.misses])).toEqual([['t-cara', [MORNING, AFTERNOON], []]]);
        expect(answer.shifts.map((s) => [s.start, s.end, s.pieces, s.options.map((o) => o.teacherId)])).toEqual([
            ['07:00', '12:00', [MORNING], ['t-cara', 't-max', 't-sol']],
            ['15:00', '18:00', [AFTERNOON], ['t-cara', 't-max', 't-sol']]
        ]);
    });

    test('R40 SHOW-165 nobody can take the whole day: one list for each shift; someone who can take one shift but not the other takes it there, and misses the other', () => {
        const answer = standInOptions(twoShifts(), MONDAY, 't-ana');
        expect([answer.options, answer.byShift]).toEqual([[], true]);
        expect(answer.pieces).toEqual([MORNING, AFTERNOON]);
        const [am, pm] = answer.shifts;
        const by = (s) => Object.fromEntries(s.options.map((o) => [o.teacherId, [o.takes, o.misses.map((m) => m.why)]]));
        expect([am.start, am.end, by(am)]).toEqual(['07:00', '12:00', { 't-sol': [[MORNING], []], 't-max': [[], ['notAvailable']] }]);
        expect([pm.start, pm.end, by(pm)]).toEqual(['15:00', '18:00', { 't-sol': [[], ['notAvailable']], 't-max': [[AFTERNOON], []] }]);
    });

    test('R40 three shifts or more: one list for each; a piece in no shift (a cover of theirs between shifts) is offered on its own', () => {
        const data = twoShifts({
            usualBlocks: [ana('a', '07:00', '09:00'), ana('b', '10:00', '12:00'), ana('c', '15:00', '18:00'), available('t-sol', '07:00', '12:00'), available('t-max', '15:00', '18:00')]
        });
        const answer = standInOptions(data, MONDAY, 't-ana');
        expect(answer.byShift).toBe(true);
        expect(answer.shifts.map((s) => [s.start, s.end])).toEqual([['07:00', '09:00'], ['10:00', '12:00'], ['15:00', '18:00']]);
        // Sol can take both morning shifts but not the afternoon, so not the whole day.
        expect(answer.shifts.map((s) => s.options.filter((o) => !o.misses.length).map((o) => o.teacherId))).toEqual([['t-sol'], ['t-sol'], ['t-max']]);
        const between = twoShifts({ covers: [{ id: 'own', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }] });
        expect(standInOptions(between, MONDAY, 't-ana').shifts.map((s) => [s.start, s.end])).toEqual([['07:00', '12:00'], ['13:00', '14:00'], ['15:00', '18:00']]);
    });
});

describe('SHOW-177 ACT-80 the stand-in on Today, one shift at a time', () => {
    const render = (data) => mount('c-kvell-stand-in-day', KvellStandInDay, { data, date: MONDAY, teacherId: 't-ana' });
    const $ = (el, s) => el.shadowRoot.querySelector(s);
    const panels = (el) => [...el.shadowRoot.querySelectorAll('c-kvell-stand-in[data-shift]')];
    // One stand-in for the whole day.
    const whole = (el) => el.shadowRoot.querySelector('c-kvell-stand-in:not([data-shift])');
    const text = (el, s) => $(el, s)?.textContent;

    test('SHOW-177 nobody can take the whole day: said, then each shift with its times, the day it would take, and who could take it', async () => {
        const el = render(twoShifts());
        await flush();
        expect(text(el, 'h3')).toBe('In Ana Example\'s place');
        expect(text(el, '[data-note="shifts"]')).toBe('Nobody can take Ana Example\'s whole day on Mon, Dec 7, so each shift can have its own person.');
        expect(whole(el)).toBeNull();
        const [am, pm] = panels(el);
        expect([am.shift, pm.shift]).toEqual(['07:00', '15:00']);
        expect(text(am, 'h4')).toBe('In Ana Example\'s place, 7:00 AM to 12:00 PM');
        expect(text(am, '[data-note="day"]')).toBe('They\'d take Ana Example\'s shift on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM.');
        expect(text(pm, 'h4')).toBe('In Ana Example\'s place, 3:00 PM to 6:00 PM');
        expect([...am.shadowRoot.querySelectorAll('.option-name')].map((n) => n.textContent)).toEqual(['Max Substitute', 'Sol Substitute']);
        // SHOW-165 in a shift's list: someone who can take none of it says so of the shift.
        expect(text(am, '.option[data-teacher-id="t-max"] [data-fact="uncovered"]')).toBe('Available from 3:00 PM, so they can\'t take any of Ana Example\'s shift.');
    });

    test('SHOW-177 with someone who can take the whole day, only they are listed, and the day says so', async () => {
        const data = twoShifts({ teachers: [smallCenter().teachers[0], SOL, MAX, CARA], usualBlocks: [...twoShifts().usualBlocks, { id: 'b3', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '07:00', end: '18:00' }] });
        const el = render(data);
        await flush();
        expect(panels(el)).toEqual([]);
        expect(text(whole(el), '[data-note="day"]')).toBe('They\'d take Ana Example\'s day on Mon, Dec 7: Toddlers, 7:00 AM to 12:00 PM and 3:00 PM to 6:00 PM. Their break and planning time stay as they are. Listed: who can take the whole day.');
        expect([...whole(el).shadowRoot.querySelectorAll('.option-name')].map((n) => n.textContent)).toEqual(['Cara Float']);
    });

    test('ACT-80 Put in for a shift sends one change: that shift\'s pieces, naming the shift for the history; said with its times', async () => {
        const el = render(twoShifts());
        const saved = jest.fn();
        el.addEventListener('save', saved);
        await flush();
        const [am] = panels(el);
        am.shadowRoot.querySelector('[data-action="put-in"][data-teacher-id="t-sol"]').click();
        await flush();
        const change = saved.mock.calls[0][0].detail.change;
        expect(change).toMatchObject({ type: 'standIn', standIn: { teacherId: 't-sol', standsInFor: 't-ana', date: MONDAY, pieces: [MORNING], blockIds: ['am', 'pm'], shift: { start: '07:00', end: '12:00' } }, token: expect.any(String) });
        expect(toDoorSteps(change, twoShifts())).toEqual([{ op: 'cover', ref: 'cover0', teacherId: 't-sol', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '12:00', standsInFor: 't-ana', standInBlocks: ['am', 'pm'] }]);
        expect(describeChange(change, twoShifts()).label).toBe('Put Sol Substitute in for Ana Example on Mon, Dec 7, 7:00 AM to 12:00 PM');
        el.saved = { token: change.token, ok: true };
        await flush();
        expect(text(panels(el)[0], '[data-note="status"]')).toBe('Put Sol Substitute in for Ana Example, 7:00 AM to 12:00 PM.');
    });

    test('SHOW-177 ACT-81 one shift filled: it says who, with Take out, and the other shift still lists who could take it; Take out takes only that person out', async () => {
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
        am.shadowRoot.querySelector('[data-action="take-out"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change).toMatchObject({ how: 'standInRemoved', teacherId: 't-sol', changes: [{ type: 'removeRecord', kind: 'cover', id: 'cv-sol' }] });
    });

    test('SHOW-177 ACT-81 both shifts filled, by two people: each shift says who, and each comes out on its own', async () => {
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

    test('SHOW-177 ACT-81 one person in for every shift is one stand-in for the day, taken out as one', async () => {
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
});

describe('MSG-55 SHOW-161 each shift\'s stand-in is told their shift, and Today names them all', () => {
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

    test('SHOW-161 R40 Today\'s row names each person in their place, by their shift\'s time', () => {
        const data = twoShifts({ covers: [cover('cv-max', 't-max', AFTERNOON), cover('cv-sol', 't-sol', MORNING)] });
        const el = mount('c-kvell-home', KvellHome, { data, today: MONDAY });
        const row = el.shadowRoot.querySelector('[data-group="out"] .kv-row .kv-row-what span');
        expect(row.textContent).toBe('7:00 AM to 6:00 PM; Sol Substitute and Max Substitute in their place');
    });
});
