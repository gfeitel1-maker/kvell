import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

// The teacher's card (D211): their usual schedule first and open, then Contact and Role, each the same
// open-and-close section. Invented names only.
const block = (id, teacherId, kind, weekday, start, end, extra = {}) => ({ id, teacherId, kind, weekday, start, end, ...extra });

/** Ana in Toddlers 7:30 to 5:30 with a break and planning time, the same every weekday; Ben different on Monday. */
function center(overrides = {}) {
    const base = smallCenter();
    const same = [1, 2, 3, 4, 5].flatMap((d) => [
        block(`r${d}`, 't-ana', 'room', d, '07:30', '17:30', { roomId: 'r-tod' }),
        block(`b${d}`, 't-ana', 'break', d, '10:15', '10:45'),
        block(`p${d}`, 't-ana', 'planning', d, '12:00', '13:00')
    ]);
    return { ...base, usualBlocks: [...base.usualBlocks.filter((b) => b.teacherId !== 't-ana'), ...same], ...overrides };
}

function render(data = center()) {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const card = (el) => $(el, '[data-panel="details"]');
const heads = (el) => $$(el, '[data-panel="details"] .kv-fold-head');
const bodyOf = (el, fold) => $(el, `[data-fold="${fold}"]`).closest('.kv-fold').querySelector('.kv-fold-body');

async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
}

async function click(el, selector) {
    $(el, selector).click();
    await flush();
}

afterEach(() => {
    resetPage();
});

describe('TEACH-660 the teacher\'s card', () => {
    test('TEACH-660 name and role, then their usual schedule open, then Contact and Role closed, each the same section', async () => {
        const el = render();
        await choose(el, 't-ana');
        // The name and their role at the top.
        expect([...card(el).querySelector('.kv-panel-heading').children].slice(0, 2).map((c) => c.textContent)).toEqual(['Ana Example', 'Lead']);
        // Then the three sections in order, the week open, the others closed.
        expect(heads(el).map((h) => [h.textContent, h.getAttribute('aria-expanded'), bodyOf(el, h.dataset.fold).hidden]))
            .toEqual([['Usual schedule', 'true', false], ['Contact', 'false', true], ['Role', 'false', true]]);
        // Every section is the same: one shared class, its heading the shared forward link (its arrow pointing right).
        expect(new Set($$(el, '[data-panel="details"] .kv-fold').map((s) => s.className))).toEqual(new Set(['kv-fold']));
        expect(new Set(heads(el).map((h) => h.className))).toEqual(new Set(['kv-link kv-link_forward kv-focus kv-fold-head']));
        for (const h of heads(el)) expect(bodyOf(el, h.dataset.fold).id).toBe(h.getAttribute('aria-controls'));
        // What each holds: Contact the email, mobile and how they get messages; Role the name, role, qualified as lead and Active.
        const fieldsIn = (fold) => [...bodyOf(el, fold).querySelectorAll('[data-field]')].map((f) => f.dataset.field);
        expect(fieldsIn('contact')).toEqual(['email', 'mobile', 'preferredChannel']);
        expect(fieldsIn('role')).toEqual(['name', 'role', 'qualifiedLead', 'active']);
        // No "status" anywhere: it is the role.
        expect(card(el).textContent).not.toMatch(/status/i);
    });

    test('TEACH-660 each section opens and closes from its heading; choosing another teacher starts as before', async () => {
        const el = render();
        await choose(el, 't-ana');
        await click(el, '[data-fold="contact"]');
        await click(el, '[data-fold="week"]');
        expect(heads(el).map((h) => h.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false']);
        expect([bodyOf(el, 'week').hidden, bodyOf(el, 'contact').hidden]).toEqual([true, false]);
        await click(el, '[data-fold="role"]');
        await click(el, '[data-fold="contact"]');
        expect(heads(el).map((h) => h.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'true']);
        await choose(el, 't-ben');
        expect(heads(el).map((h) => h.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false']);
    });

    test('TEACH-660 a new teacher has no usual schedule yet, and Contact and Role open', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        expect(heads(el).map((h) => [h.textContent, h.getAttribute('aria-expanded')])).toEqual([['Contact', 'true'], ['Role', 'true']]);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-field="name"]'));
        expect(card(el).querySelector('.kv-panel-kind')).toBeNull();
    });

    test('TEACH-660 a section holding a field\'s error stays open, so the error is never hidden', async () => {
        const el = render();
        await choose(el, 't-ana');
        await click(el, '[data-fold="contact"]');
        const email = $(el, '[data-field="email"]');
        email.value = 'not an address';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(email.getAttribute('aria-invalid')).toBe('true');
        await click(el, '[data-fold="contact"]');
        expect([$(el, '[data-fold="contact"]').getAttribute('aria-expanded'), bodyOf(el, 'contact').hidden]).toEqual(['true', false]);
    });

    test('TEACH-660 a section held open by an error ignores its heading, so fixing the error never snaps it shut', async () => {
        const el = render();
        await choose(el, 't-ana');
        await click(el, '[data-fold="contact"]');
        const email = $(el, '[data-field="email"]');
        email.value = 'not an address';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        await click(el, '[data-fold="contact"]');
        email.value = 'ana@example.invalid';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([email.getAttribute('aria-invalid'), $(el, '[data-fold="contact"]').getAttribute('aria-expanded'), bodyOf(el, 'contact').hidden]).toEqual(['false', 'true', false]);
        // Closed by the admin's own click once nothing holds it.
        await click(el, '[data-fold="contact"]');
        expect(bodyOf(el, 'contact').hidden).toBe(true);
    });

    test('TEACH-660 their usual schedule held open by a block\'s form ignores its heading; closing the form leaves it open, focus on Change', async () => {
        const el = render();
        await choose(el, 't-ben');
        await click(el, '[data-block="b2"] [data-action="change"]');
        await click(el, '[data-fold="week"]');
        await click(el, '[data-action="close-block"]');
        const change = $(el, '[data-block="b2"] [data-action="change"]');
        expect([$(el, '[data-fold="week"]').getAttribute('aria-expanded'), bodyOf(el, 'week').hidden, el.shadowRoot.activeElement]).toEqual(['true', false, change]);
    });

    test('TEACH-660 their usual schedule stays open while a block\'s form is open in it', async () => {
        const el = render();
        await choose(el, 't-ben');
        await click(el, '[data-block="b2"] [data-action="change"]');
        await click(el, '[data-fold="week"]');
        expect([$(el, '[data-fold="week"]').getAttribute('aria-expanded'), bodyOf(el, 'week').hidden, Boolean($(el, '[data-form]'))]).toEqual(['true', false, true]);
    });
});

describe('TEACH-661 their week as one row while every day is the same', () => {
    test('TEACH-661 the days, then the room and hours, the break and the planning time, each its own line', async () => {
        const el = render();
        await choose(el, 't-ana');
        const same = $(el, '[data-same]');
        expect([same.querySelector('.day-name').textContent, same.querySelector('.day-name').getAttribute('aria-label')]).toEqual(['Mon–Fri', 'Monday to Friday']);
        expect([...same.querySelectorAll('.block')].map((li) => [li.querySelector('.block-what').textContent, li.querySelector('.when').textContent]))
            .toEqual([['Toddlers', '7:30 AM to 5:30 PM'], ['Break', '10:15 AM to 10:45 AM'], ['Planning time', '12:00 PM to 1:00 PM']]);
        // No day-by-day list and nothing to copy while it is one row.
        expect([$$(el, '.day[data-day]').length, $(el, '[data-action="copy"]')]).toEqual([0, null]);
        expect(same.querySelector('[data-action="by-day"]').getAttribute('aria-label')).toBe('Change Monday to Friday, one day at a time');
    });

    test('TEACH-661 Change shows it day by day, each block with its own Change, and it stays so', async () => {
        const el = render();
        await choose(el, 't-ana');
        await click(el, '[data-action="by-day"]');
        expect([$(el, '[data-same]'), $$(el, '.day[data-day]').map((d) => d.querySelector('.day-name').textContent)])
            .toEqual([null, ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']]);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-block="r1"] [data-action="change"]'));
        expect($(el, '[data-action="copy"]').textContent).toBe('Copy Monday to the other weekdays');
        // A block opened and closed again leaves it day by day, so focus goes back to its Change.
        await click(el, '[data-block="b3"] [data-action="change"]');
        await click(el, '[data-action="close-block"]');
        expect([$(el, '[data-same]'), el.shadowRoot.activeElement]).toEqual([null, $(el, '[data-block="b3"] [data-action="change"]')]);
        // Another teacher, then back: one row again.
        await choose(el, 't-ben');
        await choose(el, 't-ana');
        expect($(el, '[data-same]')).not.toBeNull();
    });

    test('TEACH-661 days that differ, or hold nothing, are listed day by day', async () => {
        const el = render(center({ usualBlocks: [...center().usualBlocks.filter((b) => b.id !== 'p3')] }));
        await choose(el, 't-ana');
        expect([$(el, '[data-same]'), $$(el, '.day[data-day]').length]).toEqual([null, 5]);
        await choose(el, 't-cara');
        expect($(el, '[data-same]')).toBeNull();
        resetPage();
        const none = render(center({ usualBlocks: [] }));
        await choose(none, 't-ana');
        expect([$(none, '[data-same]'), $$(none, '.day[data-day]').length]).toEqual([null, 5]);
    });

    test('TEACH-661 open days that are not one run are named one by one', async () => {
        const base = center();
        const el = render({ ...base, center: { ...base.center, openWeekdays: [1, 3, 5] }, usualBlocks: base.usualBlocks.filter((b) => [1, 3, 5].includes(b.weekday)) });
        await choose(el, 't-ana');
        expect($(el, '[data-same] .day-name').textContent).toBe('Mon, Wed, Fri');
    });
});
