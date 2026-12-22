import { createElement } from 'lwc';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage } from 'kvell-test/testSupport';

// Today is Monday 7 December 2026. Ana's usual Monday: Toddlers 8:00 to 12:00 with a break 10:00 to
// 10:15 in it, and planning time 12:00 to 12:30 on Tuesday. Every name is invented.
const TUESDAY = '2026-12-08';
const LAST_FRIDAY = '2026-12-04';

function center(extra = {}) {
    return smallCenter({
        usualBlocks: [
            { id: 'm1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00' },
            { id: 'm2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '10:00', end: '10:15' },
            { id: 'm3', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00' },
            { id: 'm4', teacherId: 't-ana', kind: 'planning', weekday: 2, start: '12:00', end: '12:30' }
        ],
        ...extra
    });
}

function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
    el.data = data;
    el.today = today;
    el.teacherId = 't-ana';
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const block = (el, id) => $(el, `button[data-block-id="${id}"]`);
const status = (el) => $(el, '.kv-status').textContent;
const labels = (node) => [...node.querySelectorAll('button')].map((b) => b.textContent);
const record = (saves, i = 0) => changes(saves)[i].record;

afterEach(() => {
    clearPage();
});

describe('a break or planning time changed for one day only', () => {
    test('TEACH-65 a break\'s menu offers Change for this day only… and Skip for this day; a room block\'s doesn\'t', async () => {
        const el = render();
        block(el, 'm2').click();
        await flush();
        const menu = $(el, '.block-menu');
        expect(labels(menu)).toEqual(['Close', 'Move…', 'Copy…', 'Change for this day only…', 'Skip for this day']);
        expect($(el, '[data-action="block-day-times"]').getAttribute('aria-label')).toBe('Change break for Mon, Dec 7 only');
        expect($(el, '[data-action="block-day-skip"]').getAttribute('aria-label')).toBe('Skip break on Mon, Dec 7');
        block(el, 'm3').click();
        await flush();
        expect(labels($(el, '.block-menu'))).toEqual(['Close', 'Move…', 'Copy…']);
    });

    test('TEACH-65 a break on chosen dates, which can\'t be moved, can still be changed or skipped for its day', async () => {
        const data = center();
        data.usualBlocks = data.usualBlocks.map((b) => (b.id === 'm2' ? { ...b, weekday: null, repeats: 'dates', dates: [MONDAY] } : b));
        const el = render(data);
        expect($(el, 'button[data-block-id="m2"]').querySelectorAll('.sr')[1].textContent).toBe(' Change it for this day only.');
        block(el, 'm2').click();
        await flush();
        expect(labels($(el, '.block-menu'))).toEqual(['Close', 'Change for this day only…', 'Skip for this day']);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="block-day-times"]'));
    });

    test('TEACH-65 Skip for this day sends one day change naming the usual times, never a change to the usual week', async () => {
        const el = render();
        const saves = listen(el, 'save');
        block(el, 'm2').click();
        await flush();
        $(el, '[data-action="block-day-skip"]').click();
        await flush();
        expect(changes(saves)).toHaveLength(1);
        expect(changes(saves)[0]).toMatchObject({ type: 'saveRecord', kind: 'dayChange' });
        expect(record(saves)).toEqual({ teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '10:00', usualEnd: '10:15', start: null, end: null });
        expect(status(el)).toBe('Skipping Ana Example\'s break.');
        el.saved = { token: changes(saves)[0].token, ok: true };
        await flush();
        expect(status(el)).toBe(''); // done: said by the frame's saved line (SHOW-790)
    });

    test('TEACH-65 Change for this day only… asks for the times, refuses times that are not, and saves them for that day', async () => {
        const el = render();
        const saves = listen(el, 'save');
        block(el, 'm4').click();
        await flush();
        $(el, '[data-action="block-day-times"]').click();
        await flush();
        expect($(el, '.block-menu .move-title').textContent).toBe('Planning time on Tue, Dec 8 only');
        const start = $(el, '[data-day-field="start"]');
        const end = $(el, '[data-day-field="end"]');
        expect([start.value, end.value]).toEqual(['12:00', '12:30']);
        expect(el.shadowRoot.activeElement).toBe(start);
        start.value = '13:02';
        start.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="day-save"]').click();
        await flush();
        expect([start.getAttribute('aria-invalid'), $(el, '.kv-error').textContent]).toEqual(['true', 'Use times on 5-minute marks.']);
        expect(saves).not.toHaveBeenCalled();
        start.value = '13:00';
        start.dispatchEvent(new CustomEvent('change'));
        end.value = '13:45';
        end.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($(el, '[data-action="day-save"]').textContent).toBe('Save for Tue, Dec 8');
        $(el, '[data-action="day-save"]').click();
        await flush();
        expect(record(saves)).toEqual({ teacherId: 't-ana', date: TUESDAY, kind: 'planning', usualStart: '12:00', usualEnd: '12:30', start: '13:00', end: '13:45' });
        expect($(el, '.block-menu')).toBeNull();
    });

    test('TEACH-65 the usual times again send nothing; Cancel and Escape send nothing', async () => {
        const el = render();
        const saves = listen(el, 'save');
        block(el, 'm2').click();
        await flush();
        $(el, '[data-action="block-day-times"]').click();
        await flush();
        $(el, '[data-action="day-save"]').click();
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect(status(el)).toBe('That is the usual time of Ana Example\'s break.');
        block(el, 'm2').click();
        await flush();
        $(el, '[data-action="block-day-times"]').click();
        await flush();
        $(el, '[data-action="day-cancel"]').click();
        await flush();
        expect([$(el, '.block-menu'), saves.mock.calls.length]).toEqual([null, 0]);
    });

    test('TEACH-65 a break changed for its day is its own button: change it again, skip it, or put it back to usual', async () => {
        const moved = { id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '10:00', usualEnd: '10:15', start: '11:00', end: '11:30' };
        const el = render(center({ dayChanges: [moved] }));
        const saves = listen(el, 'save');
        const button = $(el, 'button[data-day-change-id="dc1"]');
        expect(button.querySelectorAll('.sr')[1].textContent).toBe(' Changed for this day only. Change it, skip it or put it back to usual.');
        // The usual block's own stretch is no longer drawn at 10:00, and the moved break is not a usual block.
        expect($$(el, 'button[data-block-id="m2"]')).toEqual([]);
        button.click();
        await flush();
        const menu = $$(el, '.block-menu').find((m) => m.querySelector('[data-action="day-back"]'));
        expect(menu.querySelector('p').textContent).toBe('Break on Mon, Dec 7, 11:00 AM to 11:30 AM, for this day only, usually 10:00 AM to 10:15 AM.');
        expect(labels(menu)).toEqual(['Close', 'Change for this day only…', 'Skip for this day', 'Back to usual']);
        $(el, '[data-action="day-skip"]').click();
        await flush();
        expect(changes(saves)[0]).toMatchObject({ type: 'saveRecord', kind: 'dayChange', record: { id: 'dc1', start: null, end: null, usualStart: '10:00', usualEnd: '10:15' } });
        $(el, 'button[data-day-change-id="dc1"]').click();
        await flush();
        $(el, '[data-action="day-back"]').click();
        await flush();
        expect(changes(saves)[1]).toMatchObject({ type: 'removeRecord', kind: 'dayChange', id: 'dc1' });
        expect(status(el)).toBe('Putting Ana Example\'s break back to usual.');
    });

    test('TEACH-65 a break added for one day only offers Remove in place of a skip, and no Back to usual', async () => {
        const added = { id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', start: '11:00', end: '11:30' };
        const el = render(center({ dayChanges: [added] }));
        const saves = listen(el, 'save');
        $(el, 'button[data-day-change-id="dc1"]').click();
        await flush();
        expect(labels($$(el, '.block-menu').at(-1))).toEqual(['Close', 'Change for this day only…', 'Remove']);
        $(el, '[data-action="day-skip"]').click();
        await flush();
        expect(changes(saves)[0]).toMatchObject({ type: 'removeRecord', kind: 'dayChange', id: 'dc1' });
    });

    test('TEACH-66 the week\'s one-day changes are listed under it, a skipped break with Back to usual; days gone by are said only', async () => {
        const dayChanges = [
            { id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '10:00', usualEnd: '10:15', start: null, end: null },
            { id: 'dc2', teacherId: 't-ana', date: TUESDAY, kind: 'planning', usualStart: '12:00', usualEnd: '12:30', start: '13:00', end: '13:30' },
            { id: 'dc3', teacherId: 't-ben', date: MONDAY, kind: 'break', start: '11:00', end: '11:30' }
        ];
        const el = render(center({ dayChanges }), TUESDAY);
        const saves = listen(el, 'save');
        expect($(el, '[data-day-changes] h2').textContent).toBe('Changed for one day only');
        const rows = $$(el, '.day-change');
        expect(rows.map((r) => r.querySelector('.kv-row-what').textContent)).toEqual([
            'Mon, Dec 7: break skipped (usually 10:00 AM to 10:15 AM)',
            'Tue, Dec 8: planning time 1:00 PM to 1:30 PM, for this day only (usually 12:00 PM to 12:30 PM)'
        ]);
        // Monday is gone by on Tuesday: said, not changed.
        expect(rows[0].querySelector('button')).toBeNull();
        expect(rows[1].querySelector('button').getAttribute('aria-label')).toBe('Back to usual: Tue, Dec 8: planning time 1:00 PM to 1:30 PM, for this day only (usually 12:00 PM to 12:30 PM)');
        rows[1].querySelector('button').click();
        await flush();
        expect(changes(saves)[0]).toMatchObject({ type: 'removeRecord', kind: 'dayChange', id: 'dc2' });
        // One that no longer matches the usual week is said under its day.
        const stale = render(center({ dayChanges: [{ id: 'dc9', teacherId: 't-ana', date: TUESDAY, kind: 'break', usualStart: '09:00', usualEnd: '09:15' }] }), TUESDAY);
        expect([...stale.shadowRoot.querySelectorAll('.day-problems li')].map((li) => li.textContent)).toContain(
            'A change to their break for this day only no longer matches their usual schedule, so it doesn\'t count. Put it back to usual below, then change it again.'
        );
        // A week with none lists nothing.
        const none = render(center(), LAST_FRIDAY);
        expect($(none, '[data-day-changes]')).toBeNull();
    });
});

describe('TEACH-70 R46 hours switched for one day, on a teacher\'s week', () => {
    test('TEACH-70 listed with whom, put back on Coverage; the break the switch moved is not opened here; a stale switch is said', () => {
        const dayChanges = [
            { id: 'h1', teacherId: 't-ana', date: MONDAY, kind: 'hours', switchKey: 'k1', usualStart: '08:00', usualEnd: '12:00', start: '10:00', end: '14:00' },
            { id: 'h2', teacherId: 't-ben', date: MONDAY, kind: 'hours', switchKey: 'k1', usualStart: '07:00', usualEnd: '18:00', start: '08:00', end: '18:00' }
        ];
        const el = render(center({ dayChanges }));
        const row = $(el, '.day-change');
        expect(row.querySelector('.kv-row-what').textContent).toBe('Mon, Dec 7: hours 10:00 AM to 2:00 PM, switched with Ben Sample (usually 8:00 AM to 12:00 PM). Put back on Coverage.');
        expect(row.querySelector('button')).toBeNull();
        // A day gone by is said only.
        expect($(render(center({ dayChanges }), TUESDAY), '.day-change .kv-row-what').textContent).toBe('Mon, Dec 7: hours 10:00 AM to 2:00 PM, switched with Ben Sample (usually 8:00 AM to 12:00 PM).');
        // Her break moved with her hours, to 12:00; it is the switch's, so it opens no one-day menu.
        expect($(el, '[data-day-change-id="h1"]')).toBeNull();
        const stale = render(center({ dayChanges: [{ ...dayChanges[0], usualStart: '07:00' }] }));
        expect([...stale.shadowRoot.querySelectorAll('.day-problems li')].map((li) => li.textContent)).toContain(
            'Their hours switched for this day no longer match their usual schedule, so the switch doesn\'t count. Put it back on Coverage, then switch again.'
        );
    });
});
