import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, resetPage, withCard } from 'kvell-test/testSupport';

// D197, R45: a usual schedule over several weeks (TEACH-68, TEACH-69). Every name is invented.
// The center repeats over 2 weeks; Mon, Dec 7 (today) is in week 1. Cara is on shift every week, in Toddlers
// on Tuesdays in week 1 only and in Pre-K on Tuesdays in week 2 only.
const cycled = () => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, cycleWeeks: 2, weekMarks: [{ date: MONDAY, week: 1 }] },
        usualBlocks: [
            ...data.usualBlocks,
            { id: 'c1', teacherId: 't-cara', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00', weeks: [1], effectiveFrom: '2026-12-01' },
            { id: 'c2', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 2, start: '08:00', end: '12:00', weeks: [2], effectiveFrom: '2026-12-01' }
        ]
    };
};

function render(data) {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, selector) => withCard(el).$(selector);
const $$ = (el, selector) => withCard(el).$$(selector);
const tuesday = (el) => [...$(el, '.day[data-day="2"]').querySelectorAll('.block')].map((li) => [li.querySelector('.block-what').textContent, li.querySelector('.block-note')?.textContent ?? '']);

async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
    el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await flush();
}

afterEach(() => {
    resetPage();
});

describe('TEACH-68 R45 the usual schedule one week of the cycle at a time', () => {
    test('TEACH-68 the switch shows this week\'s first; another week shows its blocks, and every-week blocks in each', async () => {
        const el = render(cycled());
        await choose(el, 't-cara');
        const tabs = $$(el, '[data-weeks] [role="tab"]');
        expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-selected'), t.tabIndex])).toEqual([['Week 1', 'true', 0], ['Week 2', 'false', -1]]);
        expect(tuesday(el)).toEqual([['Toddlers', 'Week 1']]);
        tabs[1].click();
        await flush();
        expect(tuesday(el)).toEqual([['Pre-K', 'Week 2']]);
        // The arrow keys move between the weeks, choosing the one moved to.
        $(el, '[data-weeks] [role="tablist"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        await flush();
        expect(tuesday(el)).toEqual([['Toddlers', 'Week 1']]);
        expect(withCard(el).focused()?.dataset.week).toBe('1');
        // Monday's every-week block is in each week.
        expect($(el, '.day[data-day="1"]').textContent).toContain('On shift');
    });

    test('TEACH-68 with every week the same, no switch and no weeks in the form', async () => {
        const el = render(smallCenter());
        await choose(el, 't-cara');
        expect($(el, '[data-weeks]')).toBeNull();
        $(el, '.day[data-day="2"] [data-action="add-block"]').click();
        await flush();
        expect($(el, '[data-form] [data-weeks-field]')).toBeNull();
    });

    test('TEACH-68 a block\'s form ticks its weeks; all ticked is every week, none ticked is refused, and it saves with them', async () => {
        const el = render(cycled());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        $(el, '[data-action="change"][data-id="c1"]').click();
        await flush();
        const ticks = () => $$(el, '[data-form] [data-field="weeks"]');
        expect(ticks().map((t) => [t.dataset.week, t.checked])).toEqual([['1', true], ['2', false]]);
        // Unticking week 1 leaves none: refused under Weeks, nothing sent.
        ticks()[0].checked = false;
        ticks()[0].dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($(el, '[data-form] .block-weeks .kv-error').textContent).toBe('Tick at least one week.');
        expect(saved).not.toHaveBeenCalled();
        // Both ticked: every week, its weeks cleared (it started before today, so it ends yesterday and starts again).
        ticks()[0].checked = true;
        ticks()[0].dispatchEvent(new CustomEvent('change'));
        ticks()[1].checked = true;
        ticks()[1].dispatchEvent(new CustomEvent('change'));
        await flush();
        const change = changes(saved).at(-1);
        expect(change.changes[0].record).toMatchObject({ teacherId: 't-cara', roomId: 'r-tod', weekday: 2, effectiveFrom: MONDAY });
        expect(change.changes[0].record.weeks).toBeUndefined();
        expect(change.changes[1].record).toEqual({ id: 'c1', effectiveUntil: '2026-12-06' });
    });
});

describe('TEACH-69 R45 copying a week to the others', () => {
    test('TEACH-69 asked first; Copy makes every week like the one shown, Keep and Escape send nothing', async () => {
        const el = render(cycled());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        const copy = $(el, '[data-action="copy-week"]');
        expect(copy.textContent).toBe('Copy week 1 to the other weeks');
        copy.click();
        await flush();
        expect($(el, '[data-action="copy-week-yes"]').closest('.kv-ask').textContent).toContain('Make every week like week 1, starting today?');
        $(el, '[data-action="copy-week-yes"]').closest('.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '[data-action="copy-week-yes"]')).toBeNull();
        expect(saved).not.toHaveBeenCalled();
        $(el, '[data-action="copy-week"]').click();
        await flush();
        $(el, '[data-action="copy-week-yes"]').click();
        await flush();
        const change = changes(saved)[0];
        expect(change.changes.map((c) => c.record ?? c)).toEqual([
            expect.objectContaining({ teacherId: 't-cara', roomId: 'r-tod', weekday: 2, weeks: [], effectiveFrom: MONDAY }),
            { id: 'c1', effectiveUntil: '2026-12-06' },
            { id: 'c2', effectiveUntil: '2026-12-06' }
        ]);
    });
});
