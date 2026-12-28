import { createElement } from 'lwc';
import KvellTeacherCard from 'c/kvellTeacherCard';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, listen, changes } from 'kvell-test/testSupport';

// The teacher's card (D211, TEACH-660) on its own, as a page holds it: their usual schedule first and open,
// then Contact and Role, each the same open-and-close section. Invented names only.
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

/** The card on a page of its own, with a button the page names as where focus goes back to (focusBack). */
function render(data = center()) {
    const back = document.createElement('button');
    back.dataset.back = '';
    document.body.appendChild(back);
    const el = createElement('c-kvell-teacher-card', { is: KvellTeacherCard });
    el.data = data;
    el.today = MONDAY;
    el.focusBack = jest.fn(() => back);
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const focused = (el) => el.shadowRoot.activeElement;
const card = (el) => $(el, '[data-panel="details"]');
/** Week's lines (TEACH-665): each day's name and what it says. */
const glance = (el) => $$(el, '[data-glance-day]').map((d) => [d.querySelector('b').textContent, d.querySelector('.kv-row-what span').textContent]);
const heads = (el) => $$(el, '[data-panel="details"] .kv-fold-head');
const bodyOf = (el, fold) => $(el, `[data-fold="${fold}"], [data-fold-held="${fold}"]`).closest('.kv-fold').querySelector('.kv-fold-body');

/** The page opens a teacher's card (their row chosen, their name on the board). */
async function choose(el, id) {
    el.open(id);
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
    test('TEACH-660 D224 name and role, then Week, Schedule (open), Contact and Role, each the same section with the same arrow', async () => {
        const el = render();
        await choose(el, 't-ana');
        // The name and their role at the top.
        expect([...card(el).querySelector('.kv-panel-heading').children].slice(0, 2).map((c) => c.textContent)).toEqual(['Ana Example', 'Lead']);
        // Nothing else at the top: their week is the first section (D224), not a link.
        expect([card(el).querySelector('.kv-panel-heading').children.length, card(el).querySelector('.kv-panel-head a')]).toEqual([2, null]);
        // Then the four sections in order, Schedule open, the others closed.
        expect(heads(el).map((h) => [h.textContent, h.getAttribute('aria-expanded'), bodyOf(el, h.dataset.fold).hidden]))
            .toEqual([['Week', 'false', true], ['Schedule', 'true', false], ['Contact', 'false', true], ['Role', 'false', true]]);
        // Every section is the same: one shared class, its heading the shared section title with its arrow (kv-fold-head), never a link.
        expect(new Set($$(el, '[data-panel="details"] .kv-fold').map((s) => s.className))).toEqual(new Set(['kv-fold']));
        expect(new Set(heads(el).map((h) => h.className))).toEqual(new Set(['kv-fold-head kv-focus']));
        for (const h of heads(el)) expect(bodyOf(el, h.dataset.fold).id).toBe(h.getAttribute('aria-controls'));
        // What each holds: Contact the email, mobile and how they get messages; Role the name, role, qualified as lead and Active.
        const fieldsIn = (fold) => [...bodyOf(el, fold).querySelectorAll('[data-field]')].map((f) => f.dataset.field);
        expect(fieldsIn('contact')).toEqual(['email', 'mobile', 'preferredChannel']);
        expect(fieldsIn('role')).toEqual(['name', 'role', 'employeeNumber', 'qualifiedLead', 'active']);
        // No "status" anywhere: it is the role.
        expect(card(el).textContent).not.toMatch(/status/i);
    });

    test('TEACH-667 the ID number is always in Role: typed, saved, its length checked, never emptied while held (D235, D280)', async () => {
        const base = center();
        // Asked with hours for payroll off and no number held.
        const el = render();
        const sent = listen(el, 'save');
        await choose(el, 't-ana');
        await click(el, '[data-fold="role"]');
        const fieldsIn = [...bodyOf(el, 'role').querySelectorAll('[data-field]')].map((f) => f.dataset.field);
        expect(fieldsIn).toEqual(['name', 'role', 'employeeNumber', 'qualifiedLead', 'active']);
        expect($(el, '[data-field="employeeNumber"]').closest('label').querySelector('span').textContent).toBe('ID number');
        const number = $(el, '[data-field="employeeNumber"]');
        number.value = ' 1042 ';
        number.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(changes(sent).at(-1).record.employeeNumber).toBe('1042');
        // Too long: said under it, nothing sent.
        const count = sent.mock.calls.length;
        number.value = '9'.repeat(41);
        number.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([number.getAttribute('aria-invalid'), number.closest('label').querySelector('.kv-error').textContent]).toEqual(['true', 'Use 40 characters or fewer.']);
        expect(sent.mock.calls.length).toBe(count);
        resetPage();
        // One held is shown, and emptying it is refused under the box with nothing sent.
        const held = { ...base, teachers: base.teachers.map((t) => (t.id === 't-ana' ? { ...t, employeeNumber: '1042' } : t)) };
        const again = render(held);
        const sentAgain = listen(again, 'save');
        await choose(again, 't-ana');
        await click(again, '[data-fold="role"]');
        const kept = $(again, '[data-field="employeeNumber"]');
        expect(kept.value).toBe('1042');
        const before = sentAgain.mock.calls.length;
        kept.value = '  ';
        kept.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($(again, '[data-field="employeeNumber"]')).toBe(kept);
        expect([kept.getAttribute('aria-invalid'), kept.closest('label').querySelector('.kv-error').textContent]).toEqual(['true', 'Every teacher needs an ID number.']);
        expect(sentAgain.mock.calls.length).toBe(before);
    });

    test('TEACH-667 DATA-65 a number the door refuses is said under the box in the door\'s words', async () => {
        const el = render();
        const sent = listen(el, 'save');
        await choose(el, 't-ana');
        await click(el, '[data-fold="role"]');
        const number = $(el, '[data-field="employeeNumber"]');
        number.value = '12';
        number.dispatchEvent(new CustomEvent('change'));
        await flush();
        el.saved = { token: changes(sent).at(-1).token, ok: false, error: 'Jordan Lee already has ID number 12.' };
        await flush();
        expect(number.closest('label').querySelector('.kv-error').textContent).toBe('Jordan Lee already has ID number 12.');
    });

    test('TEACH-667 KIND-13 the refusal goes under the box in the center\'s word too, whatever characters it holds', async () => {
        const el = render();
        const sent = listen(el, 'save');
        await choose(el, 't-ana');
        await click(el, '[data-fold="role"]');
        const number = $(el, '[data-field="employeeNumber"]');
        number.value = '12';
        number.dispatchEvent(new CustomEvent('change'));
        await flush();
        el.saved = { token: changes(sent).at(-1).token, ok: false, error: 'Every guide (.*) needs an ID number.' };
        await flush();
        expect(number.closest('label').querySelector('.kv-error').textContent).toBe('Every guide (.*) needs an ID number.');
    });

    test('TEACH-660 each section opens and closes from its heading; choosing another teacher starts as before', async () => {
        const el = render();
        await choose(el, 't-ana');
        await click(el, '[data-fold="contact"]');
        await click(el, '[data-fold="schedule"]');
        expect(heads(el).map((h) => h.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'true', 'false']);
        expect([bodyOf(el, 'schedule').hidden, bodyOf(el, 'contact').hidden]).toEqual([true, false]);
        await click(el, '[data-fold="role"]');
        await click(el, '[data-fold="contact"]');
        await click(el, '[data-fold="week"]');
        expect(heads(el).map((h) => h.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false', 'true']);
        await choose(el, 't-ben');
        expect(heads(el).map((h) => h.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false', 'false']);
    });

    test('TEACH-665 D224 Week shows their week at a glance, worked out only once opened, with the way into the whole week inside it', async () => {
        const data = center();
        data.absences = [...(data.absences ?? []), { id: 'ab1', teacherId: 't-ana', date: '2026-12-09', start: null, end: null }];
        const el = render(data);
        const went = listen(el, 'navigate');
        await choose(el, 't-ana');
        expect($$(el, '[data-glance-day]')).toEqual([]);
        await click(el, '[data-fold="week"]');
        const body = bodyOf(el, 'week');
        expect(body.querySelector('.kv-label').textContent).toBe('Week of Dec 7');
        // One line a day, each the shared row's words (kv-row-what): the day, then where they are and from when to when.
        expect([...body.querySelectorAll('[data-glance-day]')].map((d) => [d.querySelector('b').textContent, d.querySelector('.kv-row-what span').textContent])).toEqual([
            ['Mon, Dec 7 (today)', 'Toddlers · 7:30 AM to 5:30 PM'],
            ['Tue, Dec 8', 'Toddlers · 7:30 AM to 5:30 PM'],
            ['Wed, Dec 9', 'Absent'],
            ['Thu, Dec 10', 'Toddlers · 7:30 AM to 5:30 PM'],
            ['Fri, Dec 11', 'Toddlers · 7:30 AM to 5:30 PM']
        ]);
        expect(body.querySelector('[data-action="week"]').className).toBe('kv-button kv-button_secondary kv-button_small kv-focus glance-open');
        body.querySelector('[data-action="week"]').click();
        await flush();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'teacher', teacherId: 't-ana' });
    });

    test('TEACH-665 a day with nothing, or only a break or planning time, is "Not scheduled"; a day partly out names both, timed while they are there', async () => {
        const data = center();
        data.usualBlocks = [
            ...data.usualBlocks.filter((b) => !(b.teacherId === 't-ana' && (b.weekday === 2 || b.weekday === 3))),
            block('only-break', 't-ana', 'break', 3, '10:15', '10:45')
        ];
        data.absences = [{ id: 'ab2', teacherId: 't-ana', date: '2026-12-10', start: '13:00', end: '17:30' }];
        const el = render(data);
        await choose(el, 't-ana');
        await click(el, '[data-fold="week"]');
        expect(glance(el).slice(1, 4)).toEqual([
            ['Tue, Dec 8', 'Not scheduled'],
            ['Wed, Dec 9', 'Not scheduled'],
            ['Thu, Dec 10', 'Toddlers, Absent · 7:30 AM to 1:00 PM']
        ]);
    });

    test('TEACH-665 a center with no open weekdays set shows every day; while a new school year is prepared, its first week, "(today)" only on the real today', async () => {
        const data = center();
        data.center = { ...data.center, openWeekdays: [] };
        const el = render(data);
        await choose(el, 't-ana');
        await click(el, '[data-fold="week"]');
        expect(glance(el).map((d) => d[0])).toEqual(['Mon, Dec 7 (today)', 'Tue, Dec 8', 'Wed, Dec 9', 'Thu, Dec 10', 'Fri, Dec 11', 'Sat, Dec 12', 'Sun, Dec 13']);
        el.from = '2026-12-09';
        await flush();
        expect([bodyOf(el, 'week').querySelector('.kv-label').textContent, glance(el)[0][0], glance(el).some((d) => d[0].includes('(today)'))])
            .toEqual(['Week of Dec 7', 'Mon, Dec 7 (today)', true]);
        el.from = '2026-12-14';
        await flush();
        expect([bodyOf(el, 'week').querySelector('.kv-label').textContent, glance(el)[0][0], glance(el).some((d) => d[0].includes('(today)'))])
            .toEqual(['Week of Dec 14', 'Mon, Dec 14', false]);
    });

    test('TEACH-665 D214 on a day the center is closed (a Sunday), Week shows the next open day\'s week, as This week does', async () => {
        const el = render();
        el.today = '2026-12-13';
        await flush();
        await choose(el, 't-ana');
        await click(el, '[data-fold="week"]');
        expect([bodyOf(el, 'week').querySelector('.kv-label').textContent, glance(el)[0][0], glance(el).some((d) => d[0].includes('(today)'))])
            .toEqual(['Week of Dec 14', 'Mon, Dec 14', false]);
    });

    test('TEACH-665 ACT-2 a day outside the records held says "Loading…" and asks for them once; folded, nothing is asked', async () => {
        const data = center();
        data.range = { from: '2026-12-01', to: '2026-12-09' };
        const el = render(data);
        const asked = listen(el, 'needdata');
        await choose(el, 't-ana');
        expect(asked).not.toHaveBeenCalled();
        await click(el, '[data-fold="week"]');
        expect(glance(el).slice(2, 4)).toEqual([['Wed, Dec 9', 'Toddlers · 7:30 AM to 5:30 PM'], ['Thu, Dec 10', 'Loading…']]);
        await flush();
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2026-12-10' }]);
    });

    test('TEACH-665 ACT-2 a day the rules can\'t plan says to check the center\'s opening hours, never that it is loading', async () => {
        const data = center();
        data.center = { ...data.center, openTime: 'soon', closeTime: 'later' };
        const el = render(data);
        await choose(el, 't-ana');
        await click(el, '[data-fold="week"]');
        expect(new Set(glance(el).map((d) => d[1]))).toEqual(new Set(["Check the center's opening hours in Setup."]));
    });

    test('TEACH-660 a new teacher has no usual schedule yet, and Contact and Role open', async () => {
        const el = render();
        el.add();
        await flush();
        expect(heads(el).map((h) => [h.textContent, h.getAttribute('aria-expanded')])).toEqual([['Contact', 'true'], ['Role', 'true']]);
        // Open to begin with, not held: they fold like any section (D224).
        await click(el, '[data-fold="contact"]');
        expect(bodyOf(el, 'contact').hidden).toBe(true);
        expect(focused(el)).toBe($(el, '[data-field="name"]'));
        expect(card(el).querySelector('.kv-panel-kind')).toBeNull();
    });

    test('TEACH-660 D224 a section holding a field\'s error stays open, its heading the plain title with no arrow, so the error is never hidden', async () => {
        const el = render();
        await choose(el, 't-ana');
        await click(el, '[data-fold="contact"]');
        const email = $(el, '[data-field="email"]');
        email.value = 'not an address';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(email.getAttribute('aria-invalid')).toBe('true');
        const held = $(el, '[data-fold-held="contact"]');
        expect([held.tagName, held.className, held.textContent, held.querySelector('button'), $(el, '[data-fold="contact"]'), bodyOf(el, 'contact').hidden])
            .toEqual(['H3', 'kv-fold-title', 'Contact', null, null, false]);
    });

    test('TEACH-660 D224 once the error is fixed the heading folds again, left open as it was', async () => {
        const el = render();
        await choose(el, 't-ana');
        await click(el, '[data-fold="contact"]');
        const email = $(el, '[data-field="email"]');
        email.value = 'not an address';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        email.value = 'ana@example.invalid';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([email.getAttribute('aria-invalid'), $(el, '[data-fold-held="contact"]'), $(el, '[data-fold="contact"]').getAttribute('aria-expanded'), bodyOf(el, 'contact').hidden])
            .toEqual(['false', null, 'true', false]);
        await click(el, '[data-fold="contact"]');
        expect(bodyOf(el, 'contact').hidden).toBe(true);
    });

    test('TEACH-660 D224 Schedule is held open, its plain title with no arrow, while a block\'s form is open in it; closing the form makes it fold again, focus on Change', async () => {
        const el = render();
        await choose(el, 't-ben');
        await click(el, '[data-block="b2"] [data-action="change"]');
        expect([$(el, '[data-fold-held="schedule"]').textContent, $(el, '[data-fold="schedule"]'), Boolean($(el, '[data-form]')), bodyOf(el, 'schedule').hidden])
            .toEqual(['Schedule', null, true, false]);
        await click(el, '[data-action="close-block"]');
        const change = $(el, '[data-block="b2"] [data-action="change"]');
        expect([$(el, '[data-fold-held="schedule"]'), $(el, '[data-fold="schedule"]').getAttribute('aria-expanded'), bodyOf(el, 'schedule').hidden, focused(el)])
            .toEqual([null, 'true', false, change]);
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
        expect(focused(el)).toBe($(el, '[data-block="r1"] [data-action="change"]'));
        expect($(el, '[data-action="copy"]').textContent).toBe('Copy Monday to the other weekdays');
        // A block opened and closed again leaves it day by day, so focus goes back to its Change.
        await click(el, '[data-block="b3"] [data-action="change"]');
        await click(el, '[data-action="close-block"]');
        expect([$(el, '[data-same]'), focused(el)]).toEqual([null, $(el, '[data-block="b3"] [data-action="change"]')]);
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

describe('TEACH-662 one card, wherever a page shows it', () => {
    test('TEACH-662 it tells the page what to show of it: the teacher open, its title, its status line', async () => {
        const el = render();
        const told = listen(el, 'cardchange');
        await choose(el, 't-ana');
        expect(told.mock.calls.at(-1)[0].detail).toMatchObject({ teacherId: 't-ana', open: true, title: 'Ana Example', status: '' });
        await click(el, '[data-fold="role"]');
        const name = $(el, '[data-field="name"]');
        name.value = 'Ana Renamed';
        name.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect(told.mock.calls.at(-1)[0].detail).toMatchObject({ title: 'Ana Renamed', status: '' });
        name.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(told.mock.calls.at(-1)[0].detail).toMatchObject({ title: 'Ana Renamed', status: 'Saving…' });
        // Told once a change, never again for the same.
        const count = told.mock.calls.length;
        el.data = center();
        await flush();
        expect(told.mock.calls.length).toBe(count);
    });

    test('TEACH-662 it saves by itself, each change with its token, and hears only the answers to its own', async () => {
        const el = render();
        const sent = listen(el, 'save');
        await choose(el, 't-ana');
        await click(el, '[data-fold="contact"]');
        const mobile = $(el, '[data-field="mobile"]');
        mobile.value = '555-0123';
        mobile.dispatchEvent(new CustomEvent('change'));
        await flush();
        const change = changes(sent)[0];
        expect([change.type, change.kind, change.record.mobile, Boolean(change.token)]).toEqual(['saveRecord', 'teacher', '555-0123', true]);
        // Another change's answer (the board's own move, say) is let by.
        el.saved = { token: 'not-mine', ok: true };
        await flush();
        expect(sent).toHaveBeenCalledTimes(1);
        const told = listen(el, 'cardchange');
        el.saved = { token: change.token, ok: true };
        await flush();
        // Answered: no longer "Saving…"; "Saved." is the frame's to say, with Undo (SHOW-134, D200).
        expect(told.mock.calls.at(-1)[0].detail.status).toBe('');
    });

    test('TEACH-662 Close and Escape put focus back where the page says it was opened from; close() leaves focus to the page', async () => {
        const el = render();
        await choose(el, 't-ana');
        expect(focused(el)).toBe($(el, '[data-editor-title]'));
        await click(el, '[data-action="close"]');
        const back = document.querySelector('[data-back]');
        expect([card(el), document.activeElement, el.focusBack.mock.calls.at(-1)]).toEqual([null, back, ['t-ana']]);
        await choose(el, 't-ben');
        $(el, '[data-field="email"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flush();
        expect([card(el), document.activeElement]).toEqual([null, back]);
        // A new teacher's card closes back on the page's Add (focusBack with no teacher).
        el.add();
        await flush();
        await click(el, '[data-action="cancel"]');
        expect(el.focusBack.mock.calls.at(-1)).toEqual([null]);
        // The page closing it for something else: put away, focus where it was.
        await choose(el, 't-ana');
        const calls = el.focusBack.mock.calls.length;
        el.close();
        await flush();
        expect([card(el), el.focusBack.mock.calls.length]).toEqual([null, calls]);
    });

    test('TEACH-662 a draft not saved is kept under the same name wherever the card is shown, and comes back in another', async () => {
        const first = render();
        await choose(first, 't-ana');
        await click(first, '[data-fold="contact"]');
        const email = $(first, '[data-field="email"]');
        email.value = 'not an address';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        const told = listen(first, 'cardchange');
        first.close();
        await flush();
        expect(told.mock.calls.at(-1)[0].detail).toMatchObject({ open: false, status: "Your changes to Ana Example aren't saved yet." });
        first.remove();
        // The same teacher opened in another place (Teachers, after the board): the draft is back, not saved yet.
        const second = render();
        await choose(second, 't-ana');
        expect([$(second, '[data-field="email"]').value, $(second, '[data-note="not-saved"]').textContent]).toEqual(['not an address', 'Not saved yet']);
    });
});
