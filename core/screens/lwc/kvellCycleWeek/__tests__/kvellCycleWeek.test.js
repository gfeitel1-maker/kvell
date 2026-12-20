import { createElement } from 'lwc';
import KvellCycleWeek from 'c/kvellCycleWeek';
import KvellCalendar from 'c/kvellCalendar';
import { describeChange } from 'c/kvellChangeWords';
import { smallCenter, MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage } from 'kvell-test/testSupport';

// D197, R45: the week of the center's cycle on Coverage (SHOW-295) and its month (SHOW-296). Every name is invented.
// The center repeats over 2 weeks; the week of Mon, Dec 7 is numbered week 1.
const cycled = (extra = {}) => {
    const data = smallCenter();
    return { ...data, center: { ...data.center, id: 'ctr', cycleWeeks: 2, weekMarks: [{ date: MONDAY, week: 1 }], ...extra } };
};

function render(data, date) {
    const el = createElement('c-kvell-cycle-week', { is: KvellCycleWeek });
    el.data = data;
    el.date = date;
    document.body.appendChild(el);
    return el;
}
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];

afterEach(() => {
    clearPage();
});

describe('SHOW-295 R45 the week of the cycle beside Coverage\'s date', () => {
    test('SHOW-295 says the date\'s week of the cycle; with every week the same, nothing', async () => {
        expect($(render(cycled(), '2026-12-09'), '[data-action="cycle-week"]').textContent).toBe('Week 1 of 2');
        expect($(render(cycled(), NEXT_MONDAY), '[data-action="cycle-week"]').textContent).toBe('Week 2 of 2');
        expect($(render(smallCenter(), MONDAY), '[data-action="cycle-week"]')).toBeNull();
    });

    test('SHOW-295 chosen, it asks which week this is, the current one chosen; a week chosen numbers the date\'s week, the others kept', async () => {
        const el = render(cycled(), '2026-12-16');
        const saved = listen(el, 'save');
        const button = $(el, '[data-action="cycle-week"]');
        expect(button.getAttribute('aria-label')).toBe('Week 2 of 2. Change which week this is');
        button.click();
        await flush();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect($(el, '.cycle-pop').getAttribute('aria-label')).toBe('The week of Dec 14 is');
        expect($$(el, '[data-week]').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Week 1', 'false'], ['Week 2', 'true']]);
        expect(el.shadowRoot.activeElement?.dataset.week).toBe('2');
        // The week it already is sends nothing.
        $(el, '[data-week="2"]').click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        button.click();
        await flush();
        $(el, '[data-week="1"]').click();
        await flush();
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', weekMarks: [{ date: MONDAY, week: 1 }, { date: NEXT_MONDAY, week: 1 }] } }]);
        expect($(el, '.cycle-pop')).toBeNull();
        // Numbering a week already numbered replaces its mark.
        const again = render(cycled({ weekMarks: [{ date: MONDAY, week: 1 }, { date: NEXT_MONDAY, week: 1 }] }), '2026-12-18');
        const more = listen(again, 'save');
        $(again, '[data-action="cycle-week"]').click();
        await flush();
        $(again, '[data-week="2"]').click();
        await flush();
        expect(changes(more)[0].record.weekMarks).toEqual([{ date: MONDAY, week: 1 }, { date: NEXT_MONDAY, week: 2 }]);
    });

    test('SHOW-295 Escape closes the choices and goes back to the label', async () => {
        const el = render(cycled(), MONDAY);
        $(el, '[data-action="cycle-week"]').click();
        await flush();
        $(el, '.cycle').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.cycle-pop')).toBeNull();
        expect(el.shadowRoot.activeElement?.dataset.action).toBe('cycle-week');
    });

    test('SHOW-295 the history says which week was numbered', () => {
        const change = { type: 'saveRecord', kind: 'center', record: { id: 'ctr', weekMarks: [{ date: MONDAY, week: 1 }, { date: NEXT_MONDAY, week: 1 }] } };
        expect(describeChange(change, cycled()).label).toBe('Numbered the week of Dec 14 week 1');
    });
});

describe('SHOW-296 R45 the month says each row\'s week of the cycle', () => {
    test('SHOW-296 each row\'s first day says its week, and every day\'s name says it; with every week the same, nothing', () => {
        const month = (data) => {
            const el = createElement('c-kvell-calendar', { is: KvellCalendar });
            el.data = data;
            el.today = MONDAY;
            el.kind = 'month';
            document.body.appendChild(el);
            return el;
        };
        const el = month(cycled());
        const weeks = $$(el, '.month .cell .cell-week').map((w) => w.textContent);
        expect(weeks.slice(0, 3)).toEqual(['Week 2', 'Week 1', 'Week 2']);
        expect($(el, `.month .cell[data-date="${NEXT_MONDAY}"]`).getAttribute('aria-label')).toMatch(/Week 2 of 2$/);
        expect($$(month(smallCenter()), '.month .cell .cell-week')).toEqual([]);
    });
});

describe('SHOW-295 D257 the week of the cycle is the house\'s own button, set apart from the date', () => {
    test('SHOW-295 the same token classes as the bar\'s other buttons (Today), nothing drawn of its own; set apart by a gap token, centred, wrapping whole', () => {
        const button = $(render(cycled(), MONDAY), '[data-action="cycle-week"]');
        expect(button.className).toBe('kv-button kv-button_secondary kv-focus');
        const read = (c) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', c, `${c}.css`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        const own = read('kvellCycleWeek');
        const cycle = own.slice(own.indexOf('.cycle {'), own.indexOf('}', own.indexOf('.cycle {')));
        // No border, background, size or colour of its own: the house button's alone. It never shrinks or breaks inside.
        expect(cycle).not.toMatch(/border|background|height|padding|color|font/);
        expect(cycle).toMatch(/flex: none;/);
        expect(cycle).toMatch(/align-items: center;/);
        // Its two places in the bar keep it a gap token from the date and its arrows, centred, wrapping as a whole.
        const heading = read('kvellHeading');
        expect(heading).toMatch(/\.heading_bar \.middle \{\s*display: flex;\s*flex-wrap: wrap;\s*align-items: center;\s*justify-content: center;\s*gap: var\(--kv-space-3\) var\(--kv-space-4\);/);
        const app = read('kvellApp');
        expect(app).toMatch(/\n\.view-bar \{\s*display: flex;\s*flex-wrap: wrap;\s*align-items: center;[^}]*gap: var\(--kv-space-3\) var\(--kv-space-4\);/);
    });
});
