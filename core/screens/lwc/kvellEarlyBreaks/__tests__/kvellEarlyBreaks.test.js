import { createElement } from 'lwc';
import KvellEarlyBreaks from 'c/kvellEarlyBreaks';
import { describeChange } from 'c/kvellChangeWords';
import { toDoorSteps } from 'c/kvellRecords';
import { planDay } from 'c/kvellRules';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage } from 'kvell-test/testSupport';

// Today is Monday 7 December 2026; Tuesday the center closes early at 1:00 PM. Ana and Ben's break is
// 12:30 to 1:00 PM, Cara's 10:00 to 10:15 AM; Dov has planning time, which isn't a break. Every name is invented.
const EARLY = { id: 's-early', date: TUESDAY, label: 'Early release', closed: false, closeTime: '13:00' };

function center(extra = {}) {
    const data = smallCenter({
        usualBlocks: [
            { id: 'a1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '15:00' },
            { id: 'a2', teacherId: 't-ana', kind: 'break', weekday: 2, start: '12:30', end: '13:00' },
            { id: 'b1', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '16:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'break', weekday: 2, start: '12:30', end: '13:00' },
            { id: 'c1', teacherId: 't-cara', kind: 'break', weekday: 2, start: '10:00', end: '10:15' },
            { id: 'd1', teacherId: 't-dov', kind: 'planning', weekday: 2, start: '11:00', end: '11:30' }
        ],
        dayChanges: [],
        ...extra
    });
    data.center = { ...data.center, specialDays: [EARLY] };
    return data;
}

function render(data = center(), date = TUESDAY, today = MONDAY) {
    const el = createElement('c-kvell-early-breaks', { is: KvellEarlyBreaks });
    el.data = data;
    el.date = date;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const field = (el, key, name) => $(el, `[data-early-field="${name}"][data-key="${key}"]`);
function type(input, value) {
    input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
}
function tick(input) {
    input.checked = true;
    input.dispatchEvent(new CustomEvent('change'));
}
async function openForm(el) {
    $(el, '[data-action="early-breaks"]').click();
    await flush();
}

afterEach(() => {
    clearPage();
});

describe('breaks on a day that closes early (D198, D201)', () => {
    test('SHOW-293 a day that closes early says so and offers Change breaks for this day; other days and past days show nothing', async () => {
        const el = render();
        await flush();
        expect($(el, '.early-day').textContent).toBe('Early release · Closes at 1:00 PM');
        expect($(el, '[data-action="early-breaks"]').textContent).toBe('Change breaks for this day');
        clearPage();
        expect($(render(center(), MONDAY), '[data-early-breaks]')).toBeNull();
        clearPage();
        expect($(render(center(), TUESDAY, '2026-12-09'), '[data-early-breaks]')).toBeNull();
        clearPage();
        const shut = center();
        shut.center.specialDays = [{ ...EARLY, closed: true, closeTime: null }];
        expect($(render(shut), '[data-early-breaks]')).toBeNull();
    });

    test('SHOW-293 one line per usual break time, everyone on it named A to Z, starting at the usual times; planning time is not listed', async () => {
        const el = render();
        await openForm(el);
        expect($$(el, '.early-who').map((p) => p.textContent)).toEqual(['Usually 10:00 AM to 10:15 AM Cara Float', 'Usually 12:30 PM to 1:00 PM Ana Example and Ben Sample']);
        expect([field(el, '12:30-13:00', 'start').value, field(el, '12:30-13:00', 'end').value]).toEqual(['12:30', '13:00']);
        expect(el.shadowRoot.activeElement).toBe(field(el, '10:00-10:15', 'start'));
    });

    test('SHOW-293 R43 a line set once moves everyone on it for that day only, as one change one Undo takes back; lines left alone send nothing', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await openForm(el);
        type(field(el, '12:30-13:00', 'start'), '11:30');
        type(field(el, '12:30-13:00', 'end'), '12:00');
        $(el, '[data-action="early-save"]').click();
        await flush();
        const change = changes(saves)[0];
        expect(change.type).toBe('saveRecords');
        expect(change.changes.map((c) => c.record)).toEqual([
            { teacherId: 't-ana', date: TUESDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '11:30', end: '12:00' },
            { teacherId: 't-ben', date: TUESDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '11:30', end: '12:00' }
        ]);
        // One change through the door, never a usual block.
        expect(toDoorSteps(change, center()).map((s) => [s.op, s.o])).toEqual([['create', 'Kvell_Day_Change__c'], ['create', 'Kvell_Day_Change__c']]);
        expect(describeChange(change, center()).label).toBe('Changed breaks on Tue, Dec 8 only, for 2 people');
        el.saved = { token: change.token, ok: true };
        await flush();
        expect($(el, '.early-status').textContent).toBe('Breaks on Tue, Dec 8 changed for 2 people, for this day only.');
        expect($(el, '.early-form')).toBeNull();
    });

    test('SHOW-293 R43 on the day that closes early, the moved breaks count and are matched by their usual times, never flagged', () => {
        const data = center({
            dayChanges: ['t-ana', 't-ben'].map((teacherId, i) => ({ id: `dc${i}`, teacherId, date: TUESDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '11:30', end: '12:00' }))
        });
        const plan = planDay(data, TUESDAY);
        const ana = plan.teachers.find((t) => t.teacherId === 't-ana');
        expect(ana.segments.filter((x) => x.place === 'break').map((x) => [x.start, x.end, x.dayChangeId])).toEqual([['11:30', '12:00', 'dc0']]);
        expect(plan.problems.filter((p) => p.recordKind === 'dayChange')).toEqual([]);
    });

    test('SHOW-293 Skip for this day skips the line\'s breaks; a line put back to usual removes its day changes', async () => {
        const data = center({
            dayChanges: [{ id: 'dc1', teacherId: 't-cara', date: TUESDAY, kind: 'break', usualStart: '10:00', usualEnd: '10:15', start: '09:00', end: '09:15' }]
        });
        const el = render(data);
        const saves = listen(el, 'save');
        await openForm(el);
        // Cara's line starts at the day's times, as everyone on it has the same day change.
        expect(field(el, '10:00-10:15', 'start').value).toBe('09:00');
        type(field(el, '10:00-10:15', 'start'), '10:00');
        type(field(el, '10:00-10:15', 'end'), '10:15');
        tick(field(el, '12:30-13:00', 'skip'));
        await flush();
        expect(field(el, '12:30-13:00', 'start').disabled).toBe(true);
        $(el, '[data-action="early-save"]').click();
        await flush();
        const parts = changes(saves)[0].changes;
        expect(parts[0]).toEqual({ type: 'removeRecord', kind: 'dayChange', id: 'dc1' });
        expect(parts.slice(1).map((c) => [c.record.teacherId, c.record.start, c.record.end])).toEqual([['t-ana', null, null], ['t-ben', null, null]]);
    });

    test('SHOW-293 R11 times that can\'t be used are refused on their line and nothing is sent; nothing changed says so', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await openForm(el);
        type(field(el, '12:30-13:00', 'end'), '12:00');
        $(el, '[data-action="early-save"]').click();
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect($(el, '.kv-error').textContent).toBe('The end must be after the start.');
        expect(field(el, '12:30-13:00', 'start').getAttribute('aria-invalid')).toBe('true');
        type(field(el, '12:30-13:00', 'end'), '13:00');
        $(el, '[data-action="early-save"]').click();
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect($(el, '.early-status').textContent).toBe('Nothing to change: each break is already as set for Tue, Dec 8.');
    });

    test('SHOW-293 Cancel and Escape close the form with nothing saved; a refusal is said', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await openForm(el);
        $(el, '[data-action="early-cancel"]').click();
        await flush();
        expect($(el, '.early-form')).toBeNull();
        await openForm(el);
        $(el, '.early-form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.early-form'), saves.mock.calls.length]).toEqual([null, 0]);
        await openForm(el);
        tick(field(el, '10:00-10:15', 'skip'));
        $(el, '[data-action="early-save"]').click();
        await flush();
        el.saved = { token: changes(saves)[0].token, ok: false, error: 'Something went wrong.' };
        await flush();
        expect($(el, '.early-status').textContent).toContain('Breaks on Tue, Dec 8');
        expect($(el, '.early-form')).not.toBeNull();
    });
});
