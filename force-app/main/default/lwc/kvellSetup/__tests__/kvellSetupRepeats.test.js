import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { forgetKept } from 'c/kvellDraft';
import { forgetOrphans } from 'c/kvellAutosave';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// Special days that repeat weekly (R23) in Setup's Special days section. Every name is invented.
const FRIDAYS = { id: 's-fri', date: '2026-12-11', repeatUntil: '2027-01-08', skippedDates: ['2026-12-25'], label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [] };

function center(days = [FRIDAYS]) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', name: 'Maple Street Early Learning', timeZone: 'America/New_York', specialDays: days };
    return data;
}

function render(data = center()) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const flush = () => Promise.resolve();
// The screen and the special-day editor inside it (D109), searched as one page.
const roots = (el) => [el.shadowRoot, ...[...el.shadowRoot.querySelectorAll('c-kvell-special-day-editor')].map((e) => e.shadowRoot)];
const $ = (el, selector) => roots(el).map((r) => r.querySelector(selector)).find(Boolean) ?? null;
const $$ = (el, selector) => roots(el).flatMap((r) => [...r.querySelectorAll(selector)]);
const special = (el, field) => $(el, `.editor [data-special="${field}"]`);
const saves = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => {
        const { token, ...change } = c[0].detail.change;
        expect(token).toBeTruthy();
        return change;
    });
};
/** SHOW-134: no Save to press; the editor's own finish, asked for by a press (Add special day, Try again), sends now. */
async function click(el, selector) {
    if (selector === '[data-save="special"]') el.shadowRoot.querySelector('c-kvell-special-day-editor').dispatchEvent(new CustomEvent('finish', { detail: { focus: true, byHand: true } }));
    else $(el, selector).click();
    await flush();
}
// Kvell's time and date fields (U5) are typed into as a person does: the box, then leaving it.
async function type(input, value) {
    const box = input.shadowRoot?.querySelector('input');
    if (box) {
        box.value = value;
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
    } else {
        input.value = value;
        input.dispatchEvent(new CustomEvent('input'));
    }
    await flush();
}
async function tick(input, checked) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    // A choice among radios is finished once focus leaves the group (SHOW-134).
    if (input.type === 'radio') input.closest('fieldset').dispatchEvent(new CustomEvent('focusout'));
    await flush();
}
// The box and its error: inside Kvell's date and time fields (U5), or beside the control.
const boxOf = (node) => node.shadowRoot?.querySelector('input') ?? node;
const errorOf = (el, field) => { const node = special(el, field); return (node.shadowRoot ?? node.closest('.kv-field')).querySelector('.kv-error')?.textContent ?? ''; };

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    forgetKept();
    forgetOrphans();
});

describe('SETUP-70 Setup\'s special day editor offers "Repeats every <weekday> until …"', () => {
    test('the repeat follows the date\'s weekday; its last day is required, after the first, and sent', async () => {
        const el = render(center([]));
        const sent = saves(el);
        await click(el, '[data-section="special"]');
        await click(el, '.add-special');
        expect($(el, '.repeat .kv-check').textContent).toBe('Repeats every week');
        await type(special(el, 'date'), '2026-12-11');
        expect($(el, '.repeat .kv-check').textContent).toBe('Repeats every Friday');
        await type(special(el, 'label'), 'Friday early close');
        await tick($(el, '.editor input[value="hours"]'), true);
        await tick(special(el, 'repeats'), true);
        await type(special(el, 'closeTime'), '15:30');
        expect(boxOf(special(el, 'repeatUntil')).getAttribute('aria-required')).toBe('true');
        await click(el, '[data-save="special"]');
        expect(errorOf(el, 'repeatUntil')).toBe('Choose the last day it repeats.');
        expect(boxOf(special(el, 'repeatUntil')).getAttribute('aria-invalid')).toBe('true');
        expect(sent()).toEqual([]);
        await type(special(el, 'repeatUntil'), '2027-06-18');
        expect(errorOf(el, 'repeatUntil')).toBe('');
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2026-12-11', label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [], repeatUntil: '2027-06-18' } }]);
    });

    test('a repeat is listed under its first date with how it repeats; changing it keeps its days taken off', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-section="special"]');
        expect($$(el, '.days tbody tr td')[0].textContent).toBe('Fri, Dec 11every Friday until Fri, Jan 8, 2027 (1 day taken off)');
        await click(el, '[data-edit="s-fri"]');
        expect(special(el, 'repeats').checked).toBe(true);
        expect(special(el, 'repeatUntil').value).toBe('2027-01-08');
        await type(special(el, 'closeTime'), '15:00');
        expect(sent()[0].record).toEqual({ id: 's-fri', date: '2026-12-11', label: 'Friday early close', closed: false, openTime: null, closeTime: '15:00', roomIds: [], repeatUntil: '2027-01-08' });
    });

    test('a repeat that began before today but still runs is not marked past; one that ended is', async () => {
        const el = render(center([{ ...FRIDAYS, date: '2026-11-27' }, { ...FRIDAYS, id: 's-old', date: '2026-10-02', repeatUntil: '2026-11-20', label: 'Old Fridays' }]));
        await click(el, '[data-section="special"]');
        const firstCells = $$(el, '.days tbody tr').map((tr) => tr.querySelector('td').textContent);
        expect(firstCells).toEqual([
            'Fri, Nov 27every Friday until Fri, Jan 8, 2027 (1 day taken off)',
            'Fri, Oct 2 (past)every Friday until Fri, Nov 20, 2026'
        ]);
    });
});

describe('SETUP-72 removing a repeat in Setup removes every day of it, and says how many', () => {
    test('Remove asks about all its days and points to the Calendar for one day', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-section="special"]');
        await click(el, '[data-remove="s-fri"]');
        expect($(el, '.row-actions .kv-label').textContent).toBe('Remove all 4 days? To take off one day, choose it on the Calendar.');
        expect($(el, '[data-confirm="s-fri"]').getAttribute('aria-label')).toBe('Yes, remove Friday early close on all 4 days');
        await click(el, '[data-confirm="s-fri"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'specialDay', id: 's-fri' }]);
    });
});

describe('SETUP-93 Setup shows the one special-day editor (D109)', () => {
    test('SETUP-93 a room ticked judges the date again (it may have fixed it); changing a repeat says it changes every day', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-section="special"]');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Trip');
        await type(special(el, 'date'), '2026-12-12');
        await click(el, '[data-save="special"]');
        expect(errorOf(el, 'date')).toBe('The center is closed on Saturdays already: a special day must change something.');
        // The day is still a Saturday the center never opens, so the error is said again, and nothing is sent.
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        expect([errorOf(el, 'date') !== '', sent()]).toEqual([true, []]);
        await click(el, '[data-edit="s-fri"]');
        expect($(el, '.repeat-note').textContent).toBe('Changes it on every day it repeats, from Fri, Dec 11.');
    });
});

describe('SETUP-93 SETUP-7 Setup keeps the editor\'s changes while another section is open', () => {
    test('SETUP-93 SHOW-134 typed, away to The center and back: still open as it was; leaving Setup never asks', async () => {
        const el = render(center([]));
        const sent = saves(el);
        await click(el, '[data-section="special"]');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Staff training');
        await click(el, '[data-section="center"]');
        await click(el, '[data-section="special"]');
        expect([special(el, 'label').value, sent()]).toEqual(['Staff training', []]);
        expect(el.isStillSaving()).toBe(false);
        await type(special(el, 'date'), '2026-12-09');
        expect(sent()).toEqual([]);
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-93 SETUP-70 a repeat starting in another year says its year', async () => {
        const el = render(center([{ ...FRIDAYS, id: 's-next', date: '2027-01-08', repeatUntil: '2027-02-26', skippedDates: [] }]));
        await click(el, '[data-section="special"]');
        await click(el, '[data-edit="s-next"]');
        expect($(el, '.repeat-note').textContent).toBe('Changes it on every day it repeats, from Fri, Jan 8, 2027.');
    });
});
