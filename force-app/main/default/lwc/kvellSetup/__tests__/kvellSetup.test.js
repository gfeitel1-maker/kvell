import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { DEFAULT_WORDS } from 'c/kvellWords';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

function center(extra = {}) {
    const data = smallCenter();
    data.center = {
        ...data.center,
        id: 'ctr',
        name: 'Maple Street Early Learning',
        timeZone: 'America/New_York',
        absenceReasons: ['Sick', 'Vacation', 'Training'],
        specialDays: [
            { id: 's-old', date: '2026-11-26', label: 'Thanksgiving', closed: true, roomIds: [] },
            { id: 's-new', date: '2026-12-18', label: 'Staff training', closed: false, openTime: null, closeTime: '13:00', roomIds: ['r-pre'] },
            { id: 's-mid', date: MONDAY, label: 'Late start', closed: false, openTime: '09:00', closeTime: null, roomIds: [] }
        ],
        ...extra
    };
    return data;
}

// Every save's token, by screen, so a test can answer one as the app does (kvellSalesforceApp).
const tokensOf = new WeakMap();

function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = today;
    tokensOf.set(el, []);
    el.addEventListener('save', (e) => tokensOf.get(el).push(e.detail.change.token));
    document.body.appendChild(el);
    return el;
}

/**
 * As the app answers a save: the records reload, then the save's own token is answered. `which`
 * picks the save by the order sent (the last by default).
 */
async function answer(el, data, { ok = true, which = -1 } = {}) {
    el.data = data;
    el.saved = { token: tokensOf.get(el).at(which), ok, error: ok ? null : 'Salesforce said no.' };
    await flush();
}

const flush = () => Promise.resolve();
// The screen and the special-day editor inside it (D109), searched as one page.
const roots = (el) => [el.shadowRoot, ...[...el.shadowRoot.querySelectorAll('c-kvell-special-day-editor')].map((e) => e.shadowRoot)];
const $ = (el, selector) => roots(el).map((r) => r.querySelector(selector)).find(Boolean) ?? null;
const $$ = (el, selector) => roots(el).flatMap((r) => [...r.querySelectorAll(selector)]);
/** What has focus, inside the special-day editor too. */
const focused = (el) => {
    const at = el.shadowRoot.activeElement;
    return at?.tagName === 'C-KVELL-SPECIAL-DAY-EDITOR' ? at.shadowRoot.activeElement : at;
};
const saves = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    // Each change carries its own token; what was asked for is the rest of it.
    return () => handler.mock.calls.map((c) => {
        const { token, ...change } = c[0].detail.change;
        expect(token).toMatch(/^setup-\d+$/);
        return change;
    });
};
async function open(el, section) {
    $(el, `[data-section="${section}"]`).click();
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
    await flush();
}
async function click(el, selector) {
    $(el, selector).click();
    await flush();
}
// Every error shown, in order, those inside Kvell's time and date fields included.
const errors = (el) => $$(el, '.kv-error, c-kvell-time-field, c-kvell-date-field')
    .flatMap((e) => (e.shadowRoot ? [...e.shadowRoot.querySelectorAll('.kv-error')] : [e]).map((x) => x.textContent));
const field = (el, name) => $(el, `[data-field="${name}"]`);
const special = (el, name) => $(el, `[data-special="${name}"]`);
// The box itself: inside Kvell's time and date fields (U5), or the control as it is.
const boxOf = (node) => node.shadowRoot?.querySelector('input') ?? node;
// What must be filled: a box marked required for screen readers, or one of Kvell's fields set required.
const required = (el, scope = '') => $$(el, `${scope}[aria-required="true"], ${scope}c-kvell-time-field, ${scope}c-kvell-date-field`)
    .filter((i) => i.required || i.getAttribute('aria-required') === 'true');
/** The time zone the list shows: the option with the list's value. */
const shownZone = (select) => [...select.options].filter((o) => o.value === select.value);

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('setup', () => {
    test('SETUP-1 the sections are listed on the left; the chosen one is shaded with a full outline, marked current, and its form shows beside', async () => {
        const el = render();
        const sections = $$(el, '.sections button');
        // Navigation, as the screens list is (U5): each section by its name only.
        expect(sections.map((s) => [s.dataset.section, s.querySelector('.section-name').textContent])).toEqual([
            ['center', 'The center'],
            ['words', 'Words'],
            ['reasons', 'Absence reasons'],
            ['special', 'Special days'],
            ['channels', 'Messages'],
            ['import', 'Import from a spreadsheet']
        ]);
        // U15: only the long name has a short one, for the narrow row.
        expect(sections.map((s) => s.querySelector('.section-short')?.textContent ?? null)).toEqual([null, null, null, null, null, 'Import']);
        expect([sections[0].className, sections[0].getAttribute('aria-current')]).toEqual(['section kv-focus kv-selected', 'true']);
        expect(sections[1].getAttribute('aria-current')).toBeNull();
        expect($(el, '.form').getAttribute('aria-label')).toBe('The center');
        expect($(el, '.form h2').textContent).toBe('The center');
        await open(el, 'special');
        expect($(el, '[data-section="special"]').className).toBe('section kv-focus kv-selected');
        expect($(el, '[data-section="center"]').className).toBe('section kv-focus');
        expect($(el, '.form h2').textContent).toBe('Special days');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSetup.css'), 'utf8');
        expect(css).not.toMatch(/border-left|inset \d+px 0 0/);
    });

    test('SETUP-1 with nothing set yet: no center, no words, no reasons, no special days', async () => {
        const el = render({ rooms: [] });
        expect($$(el, '.sections .section-name').map((s) => s.textContent)).toEqual(['The center', 'Words', 'Absence reasons', 'Special days', 'Messages', 'Import from a spreadsheet']);
        expect([field(el, 'name').value, field(el, 'openTime').value, field(el, 'timeZone').value]).toEqual(['', '', '']);
        // No days set reads as Monday to Friday, as the rules read it (R2).
        expect($$(el, '[data-day]').map((d) => d.checked)).toEqual([true, true, true, true, true, false, false]);
        await open(el, 'reasons');
        expect($(el, '.kv-empty').textContent).toBe('None yet. Add the first below.');
        await open(el, 'special');
        expect($(el, '.kv-empty').textContent).toBe('No special days yet.');
        const nothing = createElement('c-kvell-setup', { is: KvellSetup });
        document.body.appendChild(nothing);
        expect(nothing.shadowRoot.querySelector('.setup')).toBeNull();
        expect(nothing.data).toBeUndefined();
    });

    test('SETUP-2 the center\'s name, hours, open days and time zone are saved together', async () => {
        const el = render();
        const sent = saves(el);
        expect([field(el, 'name').value, field(el, 'openTime').value, field(el, 'closeTime').value, field(el, 'timeZone').value])
            .toEqual(['Maple Street Early Learning', '07:00', '18:00', 'America/New_York']);
        expect($$(el, '[data-day]').map((d) => [d.parentElement.textContent, d.checked])).toEqual([
            ['Monday', true], ['Tuesday', true], ['Wednesday', true], ['Thursday', true], ['Friday', true], ['Saturday', false], ['Sunday', false]
        ]);
        await type(field(el, 'name'), '  Maple Street  ');
        await type(field(el, 'openTime'), '07:30');
        await tick($(el, '[data-day="6"]'), true);
        await tick($(el, '[data-day="1"]'), false);
        // Chosen from the list by its plain name, saved by its full name.
        expect(shownZone(field(el, 'timeZone')).map((o) => o.textContent)).toEqual(['Eastern (New York)']);
        await type(field(el, 'timeZone'), 'America/Chicago');
        expect($(el, '[data-section="center"] .unsaved').textContent).toBe('Not saved yet');
        await click(el, '[data-save="center"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: {
            id: 'ctr', name: 'Maple Street', openTime: '07:30', closeTime: '18:00', openWeekdays: [2, 3, 4, 5, 6], timeZone: 'America/Chicago' } }]);
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        // Not saved until the records show it (SETUP-7).
        expect($(el, '[data-section="center"] .unsaved').textContent).toBe('Not saved yet');
        await answer(el, center({ name: 'Maple Street', openTime: '07:30', openWeekdays: [6, 2, 3, 4, 5], timeZone: 'America/Chicago' }));
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect($(el, '[data-section="center"] .unsaved')).toBeNull();
        expect([field(el, 'name').value, field(el, 'timeZone').value]).toEqual(['Maple Street', 'America/Chicago']);
    });

    test('SETUP-2 refused in words: a blank name, a missing or off-mark time, closing before opening, no open day, an unknown time zone', async () => {
        // A time zone Kvell doesn't know can only come from the records; the list shows it as it is.
        const el = render(center({ timeZone: 'Mars/Olympus' }));
        const sent = saves(el);
        expect(shownZone(field(el, 'timeZone')).map((o) => [o.value, o.textContent])).toEqual([['Mars/Olympus', 'Mars/Olympus (as saved)']]);
        await type(field(el, 'name'), '   ');
        await type(field(el, 'openTime'), '');
        await type(field(el, 'closeTime'), '18:02');
        for (const d of $$(el, '[data-day]')) await tick(d, false);
        await click(el, '[data-save="center"]');
        expect(sent()).toEqual([]);
        expect(errors(el)).toEqual([
            '5 things to fix before saving.',
            'Give the center a name.',
            'Enter a time.',
            'Use a time on a 5-minute mark, such as 7:30 or 7:35.',
            'Choose at least one day the center is open.',
            '"Mars/Olympus" isn\'t a time zone Kvell recognises. Choose the center\'s time zone from the list.'
        ]);
        expect($(el, '[role="alert"]').textContent).toBe('5 things to fix before saving.');
        expect(focused(el)).toBe(field(el, 'name'));
        expect([field(el, 'name').getAttribute('aria-invalid'), field(el, 'timeZone').getAttribute('aria-invalid'), boxOf(field(el, 'closeTime')).getAttribute('aria-invalid')])
            .toEqual(['true', 'true', 'true']);
        await type(field(el, 'name'), 'Maple');
        await type(field(el, 'openTime'), '18:00');
        await type(field(el, 'closeTime'), '07:00');
        await tick($(el, '[data-day="1"]'), true);
        await type(field(el, 'timeZone'), '');
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Closing must be after opening.', "Choose the center's time zone."]);
        expect(shownZone(field(el, 'timeZone')).map((o) => o.textContent)).toEqual(['Choose a time zone']);
        // Text Kvell's time field can't read leaves no time (SETUP-77).
        await type(field(el, 'openTime'), 'seven');
        await type(field(el, 'timeZone'), 'UTC');
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Enter a time.']);
        expect(field(el, 'name').getAttribute('aria-invalid')).toBeNull();
    });

    test('SETUP-2 a short time zone such as EST, or a fixed offset such as Etc/GMT+5, is refused in words, since it can get daylight saving wrong', async () => {
        // Such values can only come from the records, which the list shows as they are.
        const el = render(center({ timeZone: 'EST' }));
        const sent = saves(el);
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', '"EST" is a short form, which can get daylight saving wrong. Choose the center\'s time zone from the list.']);
        // A fixed offset has a slash but no daylight saving either.
        const offset = render(center({ timeZone: 'Etc/GMT+5' }));
        const offsetSent = saves(offset);
        await click(offset, '[data-save="center"]');
        expect(errors(offset)).toEqual(['One thing to fix before saving.', '"Etc/GMT+5" is a short form, which can get daylight saving wrong. Choose the center\'s time zone from the list.']);
        expect([sent(), offsetSent()]).toEqual([[], []]);
        // Etc/UTC and "utc" are UTC: the list shows UTC, and saving sends its full name.
        for (const held of ['Etc/UTC', 'utc']) {
            const utc = render(center({ timeZone: held }));
            const utcSent = saves(utc);
            expect(shownZone(field(utc, 'timeZone')).map((o) => o.textContent)).toEqual(['UTC (no daylight saving)']);
            await click(utc, '[data-save="center"]');
            expect(utcSent()[0].record.timeZone).toBe('UTC');
        }
        // Picking another from the list clears the error.
        await type(field(el, 'timeZone'), 'America/Phoenix');
        await click(el, '[data-save="center"]');
        expect(sent()[0].record.timeZone).toBe('America/Phoenix');
    });

    test('SETUP-2 a weekday the records hold that Kvell cannot read is shown as such and dropped on saving', async () => {
        const el = render(center({ openWeekdays: [1, 'Funday', 3] }));
        const sent = saves(el);
        expect($$(el, '[data-day]').map((d) => d.checked)).toEqual([true, false, true, false, false, false, false]);
        expect($(el, '.unknown-days').textContent).toBe('An unknown day in the records will be removed when you save.');
        await click(el, '[data-save="center"]');
        expect(sent()[0].record.openWeekdays).toEqual([1, 3]);
        const none = render(center({ openWeekdays: ['Funday'] }));
        expect($$(none, '[data-day]').every((d) => !d.checked)).toBe(true);
        await click(none, '[data-save="center"]');
        expect(errors(none)).toEqual(['One thing to fix before saving.', 'Choose at least one day the center is open.']);
        expect($(render(), '.unknown-days')).toBeNull();
    });

    test('SETUP-2 R34 weekdays the records hold as text ("6") are read as those days, as the rules read them', async () => {
        const el = render(center({ openWeekdays: ['1', '2', 3, '6'] }));
        expect($$(el, '[data-day]').map((d) => d.checked)).toEqual([true, true, true, false, false, true, false]);
        expect($(el, '.unknown-days')).toBeNull();
    });

    test('SETUP-2 a center not saved before is created', async () => {
        const data = { rooms: [] };
        const el = render(data);
        const sent = saves(el);
        await type(field(el, 'name'), 'Hill House');
        await type(field(el, 'openTime'), '08:00');
        await type(field(el, 'closeTime'), '17:00');
        for (const day of ['2', '4', '5']) await tick($(el, `[data-day="${day}"]`), false);
        await type(field(el, 'timeZone'), 'America/Denver');
        await click(el, '[data-save="center"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { name: 'Hill House', openTime: '08:00', closeTime: '17:00', openWeekdays: [1, 3], timeZone: 'America/Denver' } }]);
    });

    test('SETUP-3 every one of Kvell\'s words, the center\'s own in an input, blank meaning Kvell\'s, named under the box; only changed words are saved', async () => {
        const data = center();
        // Every word a screen uses, "message" among them since messages were built (D86); time off,
        // request and requests wait until the screens that name them take them (U15).
        data.words = { rooms: 'classrooms', room: 'classroom', under: '  ', message: 'note' };
        const el = render(data);
        const sent = saves(el);
        await open(el, 'words');
        const inputs = $$(el, '.words input');
        const shown = Object.keys(DEFAULT_WORDS).filter((k) => !['timeOff', 'request', 'requests'].includes(k));
        expect(Object.keys(DEFAULT_WORDS)).toEqual(expect.arrayContaining(['reasons', 'timeOff', 'request', 'requests']));
        expect(shown).toContain('reasons');
        expect(shown.slice(-2)).toEqual(['message', 'messages']);
        expect(inputs.map((i) => i.dataset.key)).toEqual(shown);
        // No placeholder that could pass for a typed word (U17): Kvell's word is named under every box.
        expect(inputs.map((i) => i.placeholder)).toEqual(shown.map(() => ''));
        expect(inputs.map((i) => i.closest('.word').querySelector('span.kv-label').textContent).slice(0, 3))
            .toEqual(["Kvell's word: room", "Kvell's word: rooms (more than one)", "Kvell's word: age group"]);
        expect(inputs.slice(0, 2).map((i) => [i.closest('.kv-field').querySelector('label').textContent, i.value])).toEqual([['Room', 'classroom'], ['Rooms', 'classrooms']]);
        await type($(el, '[data-key="teacher"]'), ' educator ');
        await type($(el, '[data-key="lead"]'), 'lead');
        await click(el, '[data-save="words"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', words: { room: 'classroom', rooms: 'classrooms', teacher: 'educator', message: 'note' } } }]);
    });

    test('SETUP-3 Back to Kvell\'s words fills in the defaults, saved only when the admin saves; a word too long is refused', async () => {
        const data = center();
        data.words = { rooms: 'classrooms' };
        const el = render(data);
        const sent = saves(el);
        await open(el, 'words');
        await click(el, '[data-action="default-words"]');
        // It asks first, and nothing changes until the admin says to put them back.
        expect([$(el, '.confirm p').textContent, $(el, '[data-key="rooms"]').value, focused(el).dataset.action])
            .toEqual(["Put the center's 1 word back to Kvell's? It is lost once you save.", 'classrooms', 'defaults-yes']);
        await click(el, '[data-action="defaults-yes"]');
        // U22: Undo takes focus and puts the center's words back; nothing was saved.
        expect([$(el, '.confirm'), focused(el).dataset.action]).toEqual([null, 'undo-defaults']);
        expect($(el, '[data-key="rooms"]').value).toBe('');
        expect($(el, '[data-action="default-words"]')).toBeNull();
        expect($(el, '[role="status"]').textContent).toBe("Kvell's words are filled in. Save to use them, or Undo.");
        await click(el, '[data-action="undo-defaults"]');
        expect([$(el, '[data-key="rooms"]').value, focused(el).dataset.action, $(el, '[data-action="undo-defaults"]')]).toEqual(['classrooms', 'default-words', null]);
        expect($(el, '[role="status"]').textContent).toBe("The center's words are back in their boxes.");
        expect($(el, '[data-action="cancel-section"]')).toBeNull();
        await click(el, '[data-action="default-words"]');
        await click(el, '[data-action="defaults-yes"]');
        expect(sent()).toEqual([]);
        await type($(el, '[data-key="nap"]'), 'x'.repeat(41));
        await click(el, '[data-save="words"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Use 40 characters or fewer.']);
        expect($(el, '[data-key="nap"]').getAttribute('aria-invalid')).toBe('true');
        await type($(el, '[data-key="nap"]'), '');
        await click(el, '[data-save="words"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', words: {} } }]);
    });

    test('SETUP-4 absence reasons: add, rename, move up and down, remove, then saved in order', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'reasons');
        const names = () => $$(el, '.reason-input').map((i) => i.value);
        expect(names()).toEqual(['Sick', 'Vacation', 'Training']);
        expect($$(el, '.reason-input').map((i) => i.getAttribute('aria-label'))).toEqual(['Reason 1', 'Reason 2', 'Reason 3']);
        await type($(el, '.new-reason'), ' Appointment ');
        await click(el, '[data-action="add-reason"]');
        expect(names()).toEqual(['Sick', 'Vacation', 'Training', 'Appointment']);
        expect($(el, '.new-reason').value).toBe('');
        expect($(el, '[role="status"]').textContent).toBe('Added Appointment. Save to keep it.');
        await type($(el, '.new-reason'), 'Family');
        const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
        $(el, '.new-reason').dispatchEvent(enter);
        await flush();
        expect(enter.defaultPrevented).toBe(true);
        $(el, '.new-reason').dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        await flush();
        expect(names()).toEqual(['Sick', 'Vacation', 'Training', 'Appointment', 'Family']);
        await type($$(el, '.reason-input')[1], 'Planned leave');
        const keyOf = (i) => $$(el, '.reason-input')[i].dataset.key;
        const training = keyOf(2);
        await click(el, `[data-key="${training}"][data-by="-1"]`);
        expect(names()).toEqual(['Sick', 'Training', 'Planned leave', 'Appointment', 'Family']);
        expect($(el, '[role="status"]').textContent).toBe('Training is now number 2 of 5.');
        expect(focused(el).dataset.key).toBe(training);
        expect(focused(el).dataset.by).toBe('-1');
        await click(el, `[data-key="${training}"][data-by="-1"]`);
        expect(names()[0]).toBe('Training');
        // At the top its Move up turns off, so focus goes to its name.
        expect(focused(el).className).toContain('reason-input');
        expect(focused(el).dataset.key).toBe(training);
        expect($(el, `[data-key="${training}"][data-by="-1"]`).disabled).toBe(true);
        expect($(el, `[data-key="${training}"][data-by="-1"]`).getAttribute('aria-label')).toBe('Move Training up');
        const family = keyOf(4);
        expect($(el, `[data-key="${family}"][data-by="1"]`).disabled).toBe(true);
        await click(el, `[data-key="${keyOf(3)}"][data-by="1"]`);
        expect(names()).toEqual(['Training', 'Sick', 'Planned leave', 'Family', 'Appointment']);
        const sick = keyOf(1);
        await click(el, `[data-key="${sick}"][data-remove-reason]`);
        expect(names()).toEqual(['Training', 'Planned leave', 'Family', 'Appointment']);
        expect($(el, '[role="status"]').textContent).toBe('Removed Sick. Save to keep the change.');
        expect(focused(el).value).toBe('Planned leave');
        await click(el, '[data-save="reasons"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', absenceReasons: ['Training', 'Planned leave', 'Family', 'Appointment'] } }]);
    });

    test('SETUP-4 a blank, too long or repeated reason is refused in words; removing the last leaves focus on the new one', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'reasons');
        await click(el, '[data-action="add-reason"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Type a reason to add.']);
        await type($(el, '.new-reason'), 'sick');
        await click(el, '[data-action="add-reason"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', '"sick" is already on the list.']);
        await type($(el, '.new-reason'), 'y'.repeat(81));
        await click(el, '[data-action="add-reason"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Use 80 characters or fewer.']);
        await type($(el, '.new-reason'), '');
        const inputs = $$(el, '.reason-input');
        await type(inputs[0], ' ');
        await type(inputs[1], ' SICK ');
        await type(inputs[2], 'z'.repeat(81));
        await click(el, '[data-save="reasons"]');
        expect(sent()).toEqual([]);
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Name this reason or remove it.', 'Use 80 characters or fewer.']);
        await type(inputs[0], 'Sick');
        await type(inputs[2], 'Training');
        await click(el, '[data-save="reasons"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', '"SICK" is on the list twice.']);
        expect($$(el, '.reason-input')[1].getAttribute('aria-invalid')).toBe('true');
        // A blank row reads by its number; removing every row leaves focus on the new reason.
        await type($$(el, '.reason-input')[1], '');
        expect($$(el, '[data-remove-reason]')[1].getAttribute('aria-label')).toBe('Remove reason 2');
        $$(el, '[data-by="1"]')[1].click();
        await flush();
        expect($(el, '[role="status"]').textContent).toBe('Reason is now number 3 of 3.');
        for (let i = 0; i < 3; i++) await click(el, '[data-remove-reason]');
        expect($(el, '[role="status"]').textContent).toBe('Removed reason. Save to keep the change.');
        expect(focused(el).className).toContain('new-reason');
        await click(el, '[data-save="reasons"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', absenceReasons: [] } }]);
    });

    test('SETUP-4 a reason typed but not added stops the save, in words, and marks the list not saved yet', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'reasons');
        await type($(el, '.new-reason'), '   ');
        expect($(el, '[data-section="reasons"] .unsaved')).toBeNull();
        await type($(el, '.new-reason'), 'Jury duty');
        expect($(el, '[data-section="reasons"] .unsaved').textContent).toBe('Not saved yet');
        await click(el, '[data-save="reasons"]');
        expect(sent()).toEqual([]);
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Add this reason or clear it before saving.']);
        expect(focused(el)).toBe($(el, '.new-reason'));
        await click(el, '[data-action="add-reason"]');
        await click(el, '[data-save="reasons"]');
        expect(sent()[0].record.absenceReasons).toEqual(['Sick', 'Vacation', 'Training', 'Jury duty']);
    });

    test('SETUP-4 words and reasons are saved on the center, so it must be saved first', async () => {
        const el = render({ rooms: [] });
        const sent = saves(el);
        await open(el, 'reasons');
        await type($(el, '.new-reason'), 'Sick');
        await click(el, '[data-action="add-reason"]');
        await click(el, '[data-save="reasons"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', "Save the center's details first (under The center)."]);
        await open(el, 'words');
        await click(el, '[data-save="words"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', "Save the center's details first (under The center)."]);
        expect(sent()).toEqual([]);
    });

    test('SETUP-5 special days are listed latest date first: date, name, what changes, rooms (blank = whole center), past ones marked', async () => {
        const el = render();
        await open(el, 'special');
        const rows = $$(el, '.days tbody tr');
        expect(rows.map((r) => [...r.querySelectorAll('td')].slice(0, 4).map((td) => td.textContent))).toEqual([
            // Dates as Kvell writes them everywhere, the year only when it isn't this year's (U11).
            ['Fri, Dec 18', 'Staff training', 'Closes at 1:00 PM', 'Pre-K'],
            ['Mon, Dec 7', 'Late start', 'Opens at 9:00 AM', 'Whole center'],
            ['Thu, Nov 26 (past)', 'Thanksgiving', 'Closed day', 'Whole center']
        ]);
        expect($$(el, '.days thead th').map((th) => th.textContent)).toEqual(['Date', 'Name', 'What changes', 'Rooms', 'Actions']);
        expect($(el, '.days caption').textContent).toBe('Special days, latest date first');
        expect([$(el, '[data-edit="s-new"]').textContent, $(el, '[data-edit="s-new"]').getAttribute('aria-label')]).toEqual(['Change', 'Change Staff training']);
        // Remove is quieter than Change (U22).
        expect($(el, '[data-remove="s-new"]').className).toBe('kv-button kv-button_text kv-focus');
    });

    test('SETUP-5 add a special day: closed all day for chosen rooms, or open late and close early', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        expect($(el, '.editor').getAttribute('aria-label')).toBe('Add special day');
        expect(focused(el)).toBe(special(el, 'date'));
        expect($(el, '.add-special').disabled).toBe(true);
        expect($$(el, '.editor [data-id]').map((c) => [c.parentElement.textContent, c.checked])).toEqual([['Toddlers', false], ['Pre-K', false]]);
        expect($(el, '.editor input[value="closed"]').checked).toBe(true);
        expect(special(el, 'openTime')).toBeNull();
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), ' Snow ');
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-01-04', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: ['r-tod'] } }]);
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        expect($(el, '.editor')).not.toBeNull();
        const saved = center();
        saved.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, roomIds: ['r-tod'] });
        await answer(el, saved);
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect($(el, '.editor')).toBeNull();
        expect(focused(el)).toBe($(el, '.add-special'));
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-05');
        await type(special(el, 'label'), 'Short day');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'openTime'), '08:00');
        await type(special(el, 'closeTime'), '15:00');
        await click(el, '[data-save="special"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-01-05', label: 'Short day', closed: false, openTime: '08:00', closeTime: '15:00', roomIds: [] } });
    });

    test('SETUP-5 edit a special day: its row is shaded, a room no longer in use stays listed to untick; Cancel saves nothing', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-old', name: 'Old room', displayOrder: 9, active: false }];
        data.center.specialDays[1].roomIds = ['r-pre', 'r-old', 'r-gone'];
        const el = render(data);
        const sent = saves(el);
        await open(el, 'special');
        expect($$(el, '.days tbody tr')[0].querySelectorAll('td')[3].textContent).toBe('Pre-K, Old room, (no name)');
        await click(el, '[data-edit="s-new"]');
        expect($(el, '.editor h3').textContent).toBe('Change Staff training');
        expect($(el, 'tr[data-id="s-new"]').className).toBe('kv-selected');
        expect([special(el, 'date').value, special(el, 'label').value, special(el, 'closeTime').value, special(el, 'openTime').value])
            .toEqual(['2026-12-18', 'Staff training', '13:00', '']);
        expect($$(el, '.editor [data-id]').map((c) => [c.parentElement.textContent, c.checked])).toEqual([
            ['Toddlers', false], ['Pre-K', true], ['Old room (not in use)', true], ['(no name) (not in use)', true]
        ]);
        await tick($(el, '.editor [data-id="r-old"]'), false);
        await tick($(el, '.editor [data-id="r-gone"]'), false);
        await type(special(el, 'closeTime'), '12:00');
        expect($(el, '[data-section="special"] .unsaved').textContent).toBe('Not saved yet');
        await click(el, '[data-action="cancel"]');
        expect(sent()).toEqual([]);
        expect($(el, '.editor')).toBeNull();
        expect($(el, '[data-section="special"] .unsaved')).toBeNull();
        // Escape closes the editor too; another key doesn't.
        await click(el, '[data-edit="s-new"]');
        special(el, 'label').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        await flush();
        expect($(el, '.editor')).not.toBeNull();
        special(el, 'label').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect($(el, '.editor')).toBeNull();
        expect(focused(el)).toBe($(el, '.add-special'));
        await click(el, '[data-edit="s-new"]');
        await tick($(el, '.editor [data-id="r-old"]'), false);
        await tick($(el, '.editor [data-id="r-gone"]'), false);
        await type(special(el, 'closeTime'), '12:00');
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: {
            id: 's-new', date: '2026-12-18', label: 'Staff training', closed: false, openTime: null, closeTime: '12:00', roomIds: ['r-pre'] } }]);
        // While an editor is open, no row's Edit can replace it.
        expect($$(el, '[data-edit]').every((b) => b.disabled)).toBe(true);
        $(el, '[data-edit="s-old"]').click();
        await flush();
        expect($(el, '.editor h3').textContent).toBe('Change Staff training');
        const edited = center();
        edited.center.specialDays[1] = { ...edited.center.specialDays[1], closeTime: '12:00' };
        await answer(el, edited);
        expect($(el, '.editor')).toBeNull();
        expect($$(el, '[data-edit]').some((b) => b.disabled)).toBe(false);
        await click(el, '[data-edit="s-old"]');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'openTime'), '10:00');
        await tick($(el, '.editor input[value="closed"]'), true);
        await click(el, '[data-save="special"]');
        expect(sent()[1].record).toEqual({ id: 's-old', date: '2026-11-26', label: 'Thanksgiving', closed: true, openTime: null, closeTime: null, roomIds: [] });
    });

    test('SETUP-5 removing a special day asks first; Keep keeps it', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '[data-remove="s-mid"]');
        expect($(el, 'tr[data-id="s-mid"] .row-actions .kv-label').textContent).toBe('Remove it?');
        expect(focused(el)).toBe($(el, '[data-confirm="s-mid"]'));
        expect($(el, '[data-confirm="s-mid"]').getAttribute('aria-label')).toBe('Yes, remove Late start');
        await click(el, '[data-keep="s-mid"]');
        expect(focused(el)).toBe($(el, '[data-remove="s-mid"]'));
        // Escape keeps it too, as Keep does; Escape on another row, or another key, leaves the question.
        const key = (id, k) => $(el, `tr[data-id="${id}"] .row-actions`).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        await click(el, '[data-remove="s-mid"]');
        key('s-mid', 'Enter');
        key('s-old', 'Escape');
        await flush();
        expect($(el, '[data-confirm="s-mid"]')).not.toBeNull();
        $(el, '[data-confirm="s-mid"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect($(el, '[data-confirm="s-mid"]')).toBeNull();
        expect(focused(el)).toBe($(el, '[data-remove="s-mid"]'));
        expect(sent()).toEqual([]);
        await click(el, '[data-edit="s-mid"]');
        await click(el, '[data-remove="s-mid"]');
        await click(el, '[data-confirm="s-mid"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'specialDay', id: 's-mid' }]);
        expect($(el, '.editor')).toBeNull();
        const gone = center();
        gone.center.specialDays = gone.center.specialDays.filter((d) => d.id !== 's-mid');
        await answer(el, gone);
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect($(el, 'tr[data-id="s-mid"]')).toBeNull();
        await click(el, '[data-edit="s-new"]');
        await click(el, '[data-remove="s-old"]');
        await click(el, '[data-confirm="s-old"]');
        expect($(el, '.editor')).not.toBeNull();
    });

    test('SETUP-6 a special day must change something, on 5-minute marks, close after open, within the usual hours, leaving some open hours', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Choose a date.', 'Give it a name, such as Staff training.']);
        await type(special(el, 'date'), '2027-02-30');
        await type(special(el, 'label'), 'n'.repeat(81));
        await tick($(el, '.editor input[value="hours"]'), true);
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual([
            '3 things to fix before saving.',
            'Choose a date.',
            'Use 80 characters or fewer.',
            'Choose closed all day, or an opening or closing time: a special day must change something.'
        ]);
        await type(special(el, 'date'), '2027-02-01');
        await type(special(el, 'label'), 'Odd day');
        const tries = [
            [['09:02', ''], ['Use a time on a 5-minute mark, such as 7:30 or 7:35.']],
            [['12:00', '10:00'], ['Closing must be after opening.']],
            [['06:00', ''], ['The center usually opens at 7:00 AM. A special day can open later, not earlier.']],
            [['', '19:00'], ['The center usually closes at 6:00 PM. A special day can close earlier, not later.']],
            [['18:00', ''], ['That leaves no open hours. To close for the day, choose "Closed all day".']],
            [['07:00', '18:00'], ['Those are the usual hours: a special day must change something.']],
            [['', '07:00'], ['That leaves no open hours. To close for the day, choose "Closed all day".']]
        ];
        for (const [[openTime, closeTime], expected] of tries) {
            await type(special(el, 'openTime'), openTime);
            await type(special(el, 'closeTime'), closeTime);
            await click(el, '[data-save="special"]');
            expect([openTime, closeTime, errors(el).slice(1)]).toEqual([openTime, closeTime, expected]);
        }
        expect(boxOf(special(el, 'closeTime')).getAttribute('aria-invalid')).toBe('true');
        expect(sent()).toEqual([]);
        await type(special(el, 'openTime'), '17:55');
        await type(special(el, 'closeTime'), '');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-6 a special day on a day the center is already closed is refused in words: a weekday it never opens, or a date another special day closes', async () => {
        const data = center();
        data.center.specialDays.push({ id: 's-rooms', date: '2027-01-11', label: 'Painting', closed: true, roomIds: ['r-tod', 'r-pre'] });
        data.center.specialDays.push({ id: 's-hours', date: '2027-01-11', label: 'Short', closed: false, closeTime: '15:00', roomIds: [] });
        const el = render(data);
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Weekend');
        await type(special(el, 'date'), '2027-01-09');
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['The center is closed on Saturdays already: a special day must change something.']);
        expect(focused(el)).toBe(special(el, 'date'));
        // Closed for the whole center by Thanksgiving already.
        await type(special(el, 'date'), '2026-11-26');
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Thanksgiving already closes the center that day: a special day must change something.']);
        // Painting closes both rooms that day: Pre-K alone is already closed, the whole center isn't.
        await type(special(el, 'date'), '2027-01-11');
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Painting already closes those rooms that day: a special day must change something.']);
        await tick($(el, '.editor [data-id="r-pre"]'), false);
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-01-11', label: 'Weekend', closed: true, openTime: null, closeTime: null, roomIds: [] } }]);
        // Editing Thanksgiving itself is not refused by Thanksgiving; an unnamed closing reads plainly.
        const other = center({ openWeekdays: [1, 2, 3, 4, 5, 6] });
        other.center.specialDays.push({ id: 's-blank', date: '2027-01-09', label: ' ', closed: true });
        const second = render(other);
        const sentSecond = saves(second);
        await open(second, 'special');
        await click(second, '[data-edit="s-old"]');
        await click(second, '[data-save="special"]');
        expect(sentSecond()).toHaveLength(1);
        await click(second, '.add-special');
        await type(special(second, 'label'), 'Saturday trip');
        await type(special(second, 'date'), '2027-01-09');
        await click(second, '[data-save="special"]');
        expect(errors(second).slice(1)).toEqual(['Another special day already closes the center that day: a special day must change something.']);
    });

    test('SETUP-6 a center with no usual hours set allows any special hours of the day', async () => {
        const el = render(center({ openTime: null, closeTime: undefined }));
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-03-01');
        await type(special(el, 'label'), 'Early close');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'openTime'), '00:00');
        await type(special(el, 'closeTime'), '23:55');
        await click(el, '[data-save="special"]');
        expect(sent()[0].record).toMatchObject({ openTime: '00:00', closeTime: '23:55' });
    });

    test('SETUP-6 with no center saved yet any hours of the day are allowed; rooms without an order sort by name; days on one date both show', async () => {
        const el = render({ rooms: [{ id: 'r-b', name: 'Bees' }, { id: 'r-a', name: 'Ants' }, { id: 'r-c', name: 'Cubs', displayOrder: 0 }] });
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        expect($$(el, '.editor [data-id]').map((c) => c.parentElement.textContent)).toEqual(['Ants', 'Bees', 'Cubs']);
        await type(special(el, 'date'), '2027-03-01');
        await type(special(el, 'label'), 'Early close');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'openTime'), '00:00');
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Those are the usual hours: a special day must change something.']);
        await type(special(el, 'closeTime'), '23:55');
        await click(el, '[data-save="special"]');
        expect(sent()[0].record).toMatchObject({ openTime: '00:00', closeTime: '23:55' });
        const twice = render({ center: { specialDays: [
            { id: 'd1', date: MONDAY, label: 'One', closed: true, roomIds: ['r-x'] },
            { id: 'd2', date: MONDAY, label: 'Two', closed: true }
        ] } });
        await open(twice, 'special');
        expect($$(twice, '.days tbody tr').map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent).slice(1, 4))).toEqual([
            ['One', 'Closed day', '(no name)'],
            ['Two', 'Closed day', 'Whole center']
        ]);
        await click(twice, '.add-special');
        expect($$(twice, '.editor [data-id]')).toHaveLength(0);
    });

    test('SETUP-7 nothing is saved until Save; unsaved changes in one section stay while another is open, and a reload keeps them', async () => {
        const el = render();
        const sent = saves(el);
        await type(field(el, 'name'), 'Changed name');
        await open(el, 'reasons');
        await type($$(el, '.reason-input')[0], 'Unwell');
        expect($$(el, '.sections .unsaved').map((u) => u.closest('button').dataset.section)).toEqual(['center', 'reasons']);
        el.data = center({ name: 'Reloaded name', absenceReasons: ['Reloaded'] });
        await flush();
        expect($$(el, '.reason-input').map((i) => i.value)).toEqual(['Unwell', 'Vacation', 'Training']);
        await open(el, 'center');
        expect(field(el, 'name').value).toBe('Changed name');
        await open(el, 'words');
        expect($(el, '[data-key="room"]').value).toBe('');
        expect(sent()).toEqual([]);
        expect($(el, '[role="status"]').textContent).toBe('');
    });

    test('SETUP-7 a save Salesforce refuses loses nothing: the draft stays, still marked not saved, and the status never says Saved', async () => {
        const data = center();
        data.words = { rooms: 'classrooms' };
        const el = render(data);
        const sent = saves(el);
        const status = () => $(el, '[role="status"]').textContent;
        const unsaved = () => $$(el, '.sections .unsaved').map((u) => u.closest('button').dataset.section);
        const unchanged = () => {
            const again = center();
            again.words = { rooms: 'classrooms' };
            return again;
        };
        await type(field(el, 'name'), 'Maple Street');
        await click(el, '[data-save="center"]');
        // As in Salesforce: a refusal is shown, the records reload unchanged, then the save is answered (kvellSalesforceApp, ACT-12).
        await answer(el, unchanged(), { ok: false });
        expect(status()).toBe('Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.');
        expect(field(el, 'name').value).toBe('Maple Street');
        expect(unsaved()).toEqual(['center']);
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'classroom');
        await click(el, '[data-save="words"]');
        await open(el, 'reasons');
        await type($$(el, '.reason-input')[0], 'Unwell');
        await click(el, '[data-save="reasons"]');
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Snow');
        await click(el, '[data-save="special"]');
        await click(el, '[data-remove="s-mid"]');
        await click(el, '[data-confirm="s-mid"]');
        expect(sent()).toHaveLength(5);
        // Records that arrive for another change settle none of them: each still waits for its own answer.
        el.data = unchanged();
        el.saved = { token: 'another-screen-1', ok: true, error: null };
        el.saved = null;
        await flush();
        expect(status()).toBe('Saving…');
        expect($(el, '[data-save="special"]').getAttribute('aria-disabled')).toBe('true');
        // The removal is refused: the day stays.
        await answer(el, unchanged(), { ok: false, which: 4 });
        expect(status()).toBe('Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.');
        expect($(el, 'tr[data-id="s-mid"]')).not.toBeNull();
        expect([special(el, 'date').value, special(el, 'label').value]).toEqual(['2027-01-04', 'Snow']);
        expect(unsaved()).toEqual(['center', 'words', 'reasons', 'special']);
        // The words are saved now; the rest still are not, and the refused center keeps the status
        // line from saying "Saved." (SETUP-7: only the latest answer must never decide it).
        const wordsSaved = unchanged();
        wordsSaved.words = { rooms: 'classrooms', room: ' classroom ', teacher: 'teacher' };
        await answer(el, wordsSaved, { which: 1 });
        expect(status()).toBe('Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.');
        expect(unsaved()).toEqual(['center', 'reasons', 'special']);
        expect($(el, '[data-save="special"]').getAttribute('aria-disabled')).toBe('true');
        // A yes whose records hold no center reads as not saved.
        await answer(el, { rooms: data.rooms, words: wordsSaved.words }, { which: 2 });
        expect(status()).toBe('Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.');
        expect(unsaved()).toEqual(['center', 'reasons', 'special']);
        expect(special(el, 'label').value).toBe('Snow');
        // Then the special day is saved and its editor closes; the center and the list, saved again, are too.
        const all = center({ name: 'Maple Street', absenceReasons: ['Unwell', 'Vacation', 'Training'] });
        all.words = wordsSaved.words;
        all.center.specialDays = all.center.specialDays.filter((d) => d.id !== 's-mid');
        all.center.specialDays.push({ id: 's-unnamed', date: '2027-01-04', closed: true });
        all.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true });
        await answer(el, all, { which: 3 });
        expect(status()).toBe('Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.');
        expect($(el, '.editor')).toBeNull();
        await open(el, 'reasons');
        await click(el, '[data-save="reasons"]');
        await answer(el, all);
        expect(status()).toBe('Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.');
        await open(el, 'center');
        await click(el, '[data-save="center"]');
        await answer(el, all);
        expect(status()).toBe('Saved.');
        expect(unsaved()).toEqual([]);
    });

    test('SETUP-7 a draft changed again after Save stays not saved; an editor closed meanwhile stays closed; an edited day is matched by its id', async () => {
        const el = render();
        const sent = saves(el);
        await type(field(el, 'name'), 'First');
        await click(el, '[data-save="center"]');
        await type(field(el, 'name'), 'Second');
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'closeTime'), '12:00');
        await click(el, '[data-save="special"]');
        await click(el, '[data-action="cancel"]');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Kept open');
        expect(sent()).toHaveLength(2);
        const saved = center({ name: 'First' });
        saved.center.specialDays[1] = { ...saved.center.specialDays[1], closeTime: '12:00' };
        await answer(el, saved, { which: 0 });
        // The special day's save still waits, so not "Saved." yet.
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        await answer(el, saved, { which: 1 });
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect(special(el, 'label').value).toBe('Kept open');
        await open(el, 'center');
        expect(field(el, 'name').value).toBe('Second');
        expect($(el, '[data-section="center"] .unsaved').textContent).toBe('Not saved yet');
        // Records with no center at all match nothing.
        await click(el, '[data-save="center"]');
        await answer(el, undefined);
        expect($(el, '.setup')).toBeNull();
    });

    test('SETUP-8 headings, labels and choices use the center\'s words', async () => {
        const data = center();
        data.words = { absence: 'time off', reason: 'cause', reasons: 'causes', rooms: 'classes', closedDay: 'snow day' };
        const el = render(data);
        expect($(el, '[data-section="reasons"] .section-name').textContent).toBe('Time off causes');
        await open(el, 'reasons');
        expect($(el, '.form h2').textContent).toBe('Time off causes');
        expect($(el, '.intro').textContent).toBe("The choices offered for each time off. Renaming one doesn't change time off records already made.");
        expect($(el, '.new-reason').closest('.kv-field').querySelector('label').textContent).toBe('New cause');
        expect($(el, '[data-action="add-reason"]').textContent).toBe('Add cause');
        await open(el, 'special');
        expect($$(el, '.days thead th')[3].textContent).toBe('Classes');
        expect($$(el, '.days tbody tr')[2].querySelectorAll('td')[2].textContent).toBe('Snow day');
        await click(el, '.add-special');
        expect($(el, '.editor input[value="closed"]').parentElement.textContent).toBe('Closed all day');
        expect($(el, '.editor fieldset:last-child legend').textContent).toBe('Classes');
        expect($(el, '.editor fieldset:last-child p').textContent).toBe('Tick the classes it applies to. None ticked means the whole center.');
    });

    test('SETUP-11 hints and errors describe a field rather than name it; an error about a group or no field still takes focus', async () => {
        const el = render();
        const described = (input) => (boxOf(input).getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
            .map((id) => (input.shadowRoot ? input.shadowRoot.querySelector(`[id="${id}"]`) : $(el, `[id="${id}"]`)).textContent);
        const zoneLabel = $$(el, 'label[for]').find((l) => l.htmlFor === field(el, 'timeZone').id);
        expect([zoneLabel.textContent, zoneLabel.htmlFor === field(el, 'timeZone').id]).toEqual(['Time zone (required)', true]);
        expect(described(field(el, 'timeZone'))).toEqual(['Where the center is. Kvell works out "today" from it.']);
        expect(field(el, 'name').getAttribute('aria-describedby')).toBeNull();
        await type(field(el, 'name'), '');
        for (const d of $$(el, '[data-day]')) await tick(d, false);
        await click(el, '[data-save="center"]');
        expect(described(field(el, 'name'))).toEqual(['Give the center a name.']);
        expect($$(el, 'label[for]').find((l) => l.htmlFor === field(el, 'name').id).textContent).toBe('Name (required)');
        const first = $(el, '[data-day="1"]');
        expect([first.getAttribute('aria-invalid'), described(first)]).toEqual(['true', ['Choose at least one day the center is open.']]);
        expect($(el, '[data-day="2"]').getAttribute('aria-invalid')).toBeNull();
        expect($(el, 'legend').textContent).toBe('Open on (required)');
        await type(field(el, 'name'), 'Maple');
        await click(el, '[data-save="center"]');
        expect(focused(el)).toBe(first);
        await open(el, 'words');
        expect(described($(el, '[data-key="float"]'))).toEqual(["Kvell's word: float (a teacher who moves between rooms)"]);
        expect(described($(el, '[data-key="room"]'))).toEqual(["Kvell's word: room"]);
        await type($(el, '[data-key="room"]'), 'r'.repeat(41));
        await type($(el, '[data-key="float"]'), 'f'.repeat(41));
        await click(el, '[data-save="words"]');
        expect(described($(el, '[data-key="room"]'))).toEqual(["Changed from Kvell's word", "Kvell's word: room", 'Use 40 characters or fewer.']);
        expect(described($(el, '[data-key="float"]'))).toEqual(["Changed from Kvell's word", "Kvell's word: float (a teacher who moves between rooms)", 'Use 40 characters or fewer.']);
        await open(el, 'reasons');
        await type($$(el, '.reason-input')[0], '');
        await type($(el, '.new-reason'), 'Sick');
        await click(el, '[data-save="reasons"]');
        expect(described($$(el, '.reason-input')[0])).toEqual(['Name this reason or remove it.']);
        expect(described($(el, '.new-reason'))).toEqual(['Add this reason or clear it before saving.']);
        expect($$(el, '.reason-input')[1].getAttribute('aria-describedby')).toBeNull();
        await open(el, 'special');
        await click(el, '.add-special');
        await tick($(el, '.editor input[value="hours"]'), true);
        expect(described(special(el, 'openTime'))).toEqual(['Blank: the usual time']);
        await click(el, '[data-save="special"]');
        // The answer is about the whole group of radios: the group carries the error, and every radio is marked.
        const hours = $(el, '.editor input[value="hours"]');
        const closed = $(el, '.editor input[value="closed"]');
        expect(described(hours.closest('fieldset'))).toEqual(['Choose closed all day, or an opening or closing time: a special day must change something.']);
        expect([closed.getAttribute('aria-invalid'), hours.getAttribute('aria-invalid')]).toEqual(['true', 'true']);
        expect([closed.getAttribute('aria-describedby'), hours.getAttribute('aria-describedby')]).toEqual([null, null]);
        expect(described(special(el, 'date'))).toEqual(['Choose a date.']);
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Odd');
        await type(special(el, 'openTime'), '06:00');
        await click(el, '[data-save="special"]');
        expect(described(special(el, 'openTime'))).toEqual(['Blank: the usual time', 'The center usually opens at 7:00 AM. A special day can open later, not earlier.']);
        // An error about no one field: focus lands on the message itself.
        const blank = render({ rooms: [] });
        await open(blank, 'words');
        await click(blank, '[data-save="words"]');
        expect(blank.shadowRoot.activeElement).toBe($(blank, '.focus-error'));
        expect(blank.shadowRoot.activeElement.textContent).toBe("Save the center's details first (under The center).");
    });

    test('SETUP-11 a field\'s error goes as soon as that field changes; the other errors stay until Save checks again', async () => {
        const el = render();
        const sent = saves(el);
        // The center: opening and closing times are judged together, so they clear together.
        await type(field(el, 'name'), ' ');
        await type(field(el, 'openTime'), '18:00');
        await type(field(el, 'closeTime'), '07:00');
        for (const d of $$(el, '[data-day]')) await tick(d, false);
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['3 things to fix before saving.', 'Give the center a name.', 'Closing must be after opening.', 'Choose at least one day the center is open.']);
        await type(field(el, 'openTime'), '07:00');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Give the center a name.', 'Choose at least one day the center is open.']);
        expect(field(el, 'closeTime').getAttribute('aria-invalid')).toBeNull();
        await tick($(el, '[data-day="1"]'), true);
        await type(field(el, 'name'), 'Maple');
        expect(errors(el)).toEqual([]);
        // Words and reasons.
        await open(el, 'words');
        await type($(el, '[data-key="nap"]'), 'x'.repeat(41));
        await type($(el, '[data-key="room"]'), 'y'.repeat(41));
        await click(el, '[data-save="words"]');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Use 40 characters or fewer.', 'Use 40 characters or fewer.']);
        await type($(el, '[data-key="nap"]'), 'rest');
        expect([$(el, '[data-key="nap"]').getAttribute('aria-invalid'), $(el, '[data-key="room"]').getAttribute('aria-invalid')]).toEqual([null, 'true']);
        await open(el, 'reasons');
        await type($(el, '.new-reason'), 'Jury duty');
        await type($$(el, '.reason-input')[0], ' ');
        await click(el, '[data-save="reasons"]');
        expect(errors(el)).toHaveLength(3);
        await type($(el, '.new-reason'), '');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Name this reason or remove it.']);
        await type($$(el, '.reason-input')[0], 'Sick');
        expect(errors(el)).toEqual([]);
        // A special day: a time clears both times and what the day changes; the rooms clear on a tick.
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-02-01');
        await tick($(el, '.editor input[value="hours"]'), true);
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual([
            '2 things to fix before saving.',
            'Give it a name, such as Staff training.',
            'Choose closed all day, or an opening or closing time: a special day must change something.'
        ]);
        await type(special(el, 'closeTime'), '13:00');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Give it a name, such as Staff training.']);
        await type(special(el, 'label'), 'Early close');
        expect(errors(el)).toEqual([]);
        await type(special(el, 'date'), 'not a date');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Choose a date.']);
        await tick($(el, '.editor input[value="closed"]'), true);
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Choose a date.']);
        await type(special(el, 'date'), '2027-02-01');
        expect(errors(el)).toEqual([]);
        expect(sent()).toEqual([]);
    });

    test('SETUP-11 a special day\'s rooms error goes once a room is ticked or unticked', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-old', name: 'Old room', displayOrder: 9, active: false }];
        data.center.specialDays[1].roomIds = ['r-pre', 'r-old'];
        const el = render(data);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Old room is no longer in use: untick it to save.']);
        await tick($(el, '.editor [data-id="r-old"]'), false);
        expect(errors(el)).toEqual([]);
    });

    test('SETUP-11 every control is a named button or a labelled input; a special day with odd values still reads plainly', async () => {
        const data = center();
        data.center.specialDays = [
            { id: 'x1', date: 'not a date', label: ' ', closed: false, openTime: 'bad', closeTime: null },
            { id: 'x2', closed: false },
            { id: 'x3', date: '2026-02-30', label: 'Leap', closed: false, closeTime: '12:00' }
        ];
        const el = render(data, null);
        for (const section of ['center', 'words', 'reasons', 'special']) {
            await open(el, section);
            if (section === 'special') await click(el, '[data-edit="x1"]');
            for (const b of $$(el, 'button')) expect([b.outerHTML.slice(0, 60), Boolean(b.getAttribute('aria-label') || b.textContent.trim())]).toEqual([b.outerHTML.slice(0, 60), true]);
            // Labelled by a wrapping label, a label pointing at it, or (a reason's box, its number said) its own name.
            const named = (i) => Boolean(i.closest('label') || i.getAttribute('aria-label') || $$(el, 'label[for]').some((l) => l.htmlFor === i.id));
            for (const i of $$(el, 'input')) expect([i.outerHTML.slice(0, 60), named(i)]).toEqual([i.outerHTML.slice(0, 60), true]);
            // One focus look per control: buttons, checkboxes and radios take the ring; a field's own border shows its focus, so it takes no second ring.
            for (const b of $$(el, 'button, input[type="checkbox"], input[type="radio"]')) expect(b.className).toContain('kv-focus');
            for (const f of $$(el, '.kv-input, .kv-select, .kv-textarea')) expect([f.outerHTML.slice(0, 60), f.classList.contains('kv-focus')]).toEqual([f.outerHTML.slice(0, 60), false]);
        }
        await click(el, '[data-action="cancel"]');
        expect($$(el, '.days tbody tr').map((r) => [...r.querySelectorAll('td')].slice(0, 3).map((td) => td.textContent))).toEqual([
            ['not a date', 'Special day', 'Changes nothing'],
            ['2026-02-30', 'Leap', 'Closes at 12:00 PM'],
            ['No date', 'Special day', 'Changes nothing']
        ]);
        await click(el, '[data-edit="x2"]');
        expect([special(el, 'date').value, special(el, 'label').value]).toEqual(['', '']);
        expect($(el, '.editor h3').textContent).toBe('Change Special day');
    });
});

describe('setup, saving once and what the rules would refuse', () => {
    const NOT_YET = 'Not saved yet. If Salesforce said no, its message is above; your changes are still here to try again.';
    const status = (el) => $(el, '[role="status"]').textContent;

    test('SETUP-6 a special day naming a room no longer in use is refused in words, on the rooms, until it is unticked', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-old', name: 'Old room', displayOrder: 9, active: false }];
        data.center.specialDays[1].roomIds = ['r-pre', 'r-old', 'r-gone'];
        const el = render(data);
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Old room, (no name) are no longer in use: untick them to save.']);
        const boxes = $$(el, '.editor [data-id]');
        expect(boxes.map((b) => b.getAttribute('aria-invalid'))).toEqual(['true', null, null, null]);
        expect($(el, `[id="${boxes[0].getAttribute('aria-describedby')}"]`).textContent).toBe('Old room, (no name) are no longer in use: untick them to save.');
        expect(focused(el)).toBe(boxes[0]);
        await tick($(el, '.editor [data-id="r-gone"]'), false);
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Old room is no longer in use: untick it to save.']);
        expect(sent()).toEqual([]);
        await tick($(el, '.editor [data-id="r-old"]'), false);
        await click(el, '[data-save="special"]');
        expect(sent()[0].record.roomIds).toEqual(['r-pre']);
        expect($(el, '.editor [data-id="r-tod"]').getAttribute('aria-invalid')).toBeNull();
    });

    test('SETUP-6 rooms closed by two other special days between them are already closed; a room neither closes is not', async () => {
        const data = center();
        data.center.specialDays.push({ id: 's-a', date: '2027-01-11', label: 'Painting', closed: true, roomIds: ['r-tod'] });
        data.center.specialDays.push({ id: 's-b', date: '2027-01-11', label: 'Floors', closed: true, roomIds: ['r-pre'] });
        data.center.specialDays.push({ id: 's-c', date: '2027-01-12', label: 'Painting', closed: true, roomIds: ['r-tod'] });
        const el = render(data);
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-11');
        await type(special(el, 'label'), 'Both rooms');
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Painting and Floors already close those rooms that day: a special day must change something.']);
        await tick($(el, '.editor [data-id="r-pre"]'), false);
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Painting already closes those rooms that day: a special day must change something.']);
        // The next day only Toddlers is closed, so closing both still changes something.
        await type(special(el, 'date'), '2027-01-12');
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        expect(sent()[0].record).toMatchObject({ date: '2027-01-12', roomIds: ['r-tod', 'r-pre'] });
    });

    test('SETUP-6 hours that other special days already shorten as much, or close, change nothing and are refused in words', async () => {
        const data = center();
        data.center.specialDays.push({ id: 's-early', date: '2026-12-18', label: 'Early close', closed: false, openTime: null, closeTime: '13:00', roomIds: [] });
        data.center.specialDays.push({ id: 's-a', date: '2027-01-11', label: 'Painting', closed: true, roomIds: ['r-tod'] });
        data.center.specialDays.push({ id: 's-b', date: '2027-01-11', label: 'Short', closed: false, openTime: '08:00', closeTime: '15:00', roomIds: [] });
        const el = render(data);
        const sent = saves(el);
        const hours = async (openTime, closeTime) => {
            await type(special(el, 'openTime'), openTime);
            await type(special(el, 'closeTime'), closeTime);
            await click(el, '[data-save="special"]');
            return errors(el).slice(1);
        };
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2026-12-18');
        await type(special(el, 'label'), 'Early close again');
        await tick($(el, '.editor input[value="hours"]'), true);
        const whole = "Early close already shortens the center's hours that day at least as much: a special day must change something.";
        expect(await hours('', '13:00')).toEqual([whole]);
        expect(await hours('', '15:00')).toEqual([whole]);
        // Said with what the day changes (SETUP-11): on its group, its radio buttons all marked.
        expect($$(el, '.editor input[name="change"]').map((r) => r.getAttribute('aria-invalid'))).toEqual(['true', 'true']);
        // Pre-K: Staff training (its own) and Early close (the whole center) both close it by 1:00 PM.
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        expect(await hours('', '13:00')).toEqual(['Staff training and Early close already shorten the hours of those rooms that day at least as much: a special day must change something.']);
        // Toddlers alone is shortened by Early close too.
        await tick($(el, '.editor [data-id="r-pre"]'), false);
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        expect(await hours('', '12:00')).toEqual([]);
        expect(sent()).toHaveLength(1);
        expect(sent()[0].record).toMatchObject({ date: '2026-12-18', closeTime: '12:00', roomIds: ['r-tod'] });

        // Painting closes Toddlers and Short opens at 8:00 and closes at 3:00 PM for everyone.
        const second = render(data);
        const sentSecond = saves(second);
        await open(second, 'special');
        await click(second, '.add-special');
        await type(special(second, 'date'), '2027-01-11');
        await type(special(second, 'label'), 'Shorter');
        await tick($(second, '.editor input[value="hours"]'), true);
        await tick($(second, '.editor [data-id="r-tod"]'), true);
        await tick($(second, '.editor [data-id="r-pre"]'), true);
        const tryHours = async (openTime, closeTime) => {
            await type(special(second, 'openTime'), openTime);
            await type(special(second, 'closeTime'), closeTime);
            await click(second, '[data-save="special"]');
            return errors(second).slice(1);
        };
        expect(await tryHours('08:00', '15:00')).toEqual(['Painting and Short already close or shorten the hours of those rooms that day at least as much: a special day must change something.']);
        expect(await tryHours('08:30', '')).toEqual([]);
        expect(sentSecond()).toHaveLength(1);
    });

    test('SETUP-7 a new special day sent, its editor closed before the answer, and the same day entered again is refused, not sent twice', async () => {
        const el = render();
        const sent = saves(el);
        const enterSnow = async () => {
            await click(el, '.add-special');
            await type(special(el, 'date'), '2026-12-18');
            await type(special(el, 'label'), 'Snow');
            await click(el, '[data-save="special"]');
        };
        await open(el, 'special');
        await enterSnow();
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="cancel"]');
        await enterSnow();
        expect(errors(el).slice(1)).toEqual(['Snow already closes the center that day: a special day must change something.']);
        expect(sent()).toHaveLength(1);
        // Refused, the first one is gone: the same day can be entered again.
        await answer(el, center(), { ok: false });
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(2);
    });

    test('SETUP-7 pressing Save twice sends one save: a new center is made once, and its Save says it is unavailable until the records answer', async () => {
        const el = render({ rooms: [] });
        const sent = saves(el);
        await type(field(el, 'name'), 'Hill House');
        await type(field(el, 'openTime'), '08:00');
        await type(field(el, 'closeTime'), '17:00');
        await type(field(el, 'timeZone'), 'America/Denver');
        const save = $(el, '[data-save="center"]');
        save.click();
        save.click();
        await flush();
        expect(sent()).toHaveLength(1);
        expect(save.getAttribute('aria-disabled')).toBe('true');
        expect(status(el)).toBe('Still saving…');
        await click(el, '[data-save="center"]');
        expect(sent()).toHaveLength(1);
        // Refused: the records come back without it, and Save works again.
        await answer(el, { rooms: [] }, { ok: false });
        expect(status(el)).toBe(NOT_YET);
        expect($(el, '[data-save="center"]').getAttribute('aria-disabled')).toBeNull();
        await click(el, '[data-save="center"]');
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).not.toHaveProperty('id');
        // The other sections' Saves are not held up by the center's.
        expect($(el, '[data-save="center"]').getAttribute('aria-disabled')).toBe('true');
        await open(el, 'words');
        expect($(el, '[data-save="words"]').getAttribute('aria-disabled')).toBeNull();
        await open(el, 'reasons');
        expect($(el, '[data-save="reasons"]').getAttribute('aria-disabled')).toBeNull();
    });

    test('SETUP-7 a new special day saved twice is sent once; typed in while saving, it becomes the saved day, so the next Save changes it', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Snow');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'closeTime'), '12:00');
        $(el, '[data-save="special"]').click();
        $(el, '[data-save="special"]').click();
        await flush();
        expect(sent()).toHaveLength(1);
        expect($(el, '[data-save="special"]').getAttribute('aria-disabled')).toBe('true');
        await type(special(el, 'label'), 'Snow day');
        const saved = center();
        saved.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: false, openTime: null, closeTime: '12:00', roomIds: [] });
        await answer(el, saved);
        expect(status(el)).toBe('Saved.');
        expect($(el, '.editor h3').textContent).toBe('Change Snow');
        expect(special(el, 'label').value).toBe('Snow day');
        expect($(el, '[data-save="special"]').getAttribute('aria-disabled')).toBeNull();
        await click(el, '[data-save="special"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'specialDay', record: {
            id: 's-snow', date: '2027-01-04', label: 'Snow day', closed: false, openTime: null, closeTime: '12:00', roomIds: [] } });
        // An existing day typed in while it saves keeps its own id.
        await type(special(el, 'closeTime'), '11:00');
        const again = center();
        again.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow day', closed: false, openTime: null, closeTime: '12:00', roomIds: [] });
        await answer(el, again);
        expect($(el, '.editor h3').textContent).toBe('Change Snow');
        await click(el, '[data-save="special"]');
        expect(sent()[2].record).toMatchObject({ id: 's-snow', closeTime: '11:00' });
    });

    test('SETUP-7 a special day made but one of its rooms refused: the editor takes on the day made, so trying again fixes it, not doubles it', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Trip');
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        await click(el, '[data-save="special"]');
        // Salesforce made the day but refused its room: the records hold a whole-center closing.
        const part = center();
        part.center.specialDays.push({ id: 's-trip', date: '2027-01-04', label: 'Trip', closed: true, roomIds: [] });
        await answer(el, part, { ok: false });
        expect(status(el)).toBe(NOT_YET);
        expect($(el, '.editor h3').textContent).toBe('Change Trip');
        expect($(el, 'tr[data-id="s-trip"]').className).toBe('kv-selected');
        await click(el, '[data-save="special"]');
        expect(sent()[1].record).toEqual({ id: 's-trip', date: '2027-01-04', label: 'Trip', closed: true, openTime: null, closeTime: null, roomIds: ['r-tod'] });
    });

    test('SETUP-7 a refused save of an existing day, or of an editor since closed, changes no editor', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'closeTime'), '12:00');
        await click(el, '[data-save="special"]');
        await answer(el, center(), { ok: false });
        expect($(el, '.editor h3').textContent).toBe('Change Staff training');
        expect(special(el, 'closeTime').value).toBe('12:00');
        await click(el, '[data-action="cancel"]');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Trip');
        await click(el, '[data-save="special"]');
        await click(el, '[data-action="cancel"]');
        await click(el, '.add-special');
        const part = center();
        part.center.specialDays.push({ id: 's-trip', date: '2027-01-04', label: 'Trip', closed: true, roomIds: ['r-tod'] });
        await answer(el, part, { ok: false });
        expect($(el, '.editor h3').textContent).toBe('Add special day');
        expect(sent()).toHaveLength(2);
    });

    test('SETUP-7 the status says Saved only when no save waits and no refused one is still open, whichever answer came last', async () => {
        const el = render();
        saves(el);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'closeTime'), '12:00');
        await click(el, '[data-save="special"]');
        await answer(el, center(), { ok: false });
        expect(status(el)).toBe(NOT_YET);
        // A words save answered yes while the refused day's editor is still open: still not saved.
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'classroom');
        await click(el, '[data-save="words"]');
        const withWords = center();
        withWords.words = { room: 'classroom' };
        await answer(el, withWords);
        expect(status(el)).toBe(NOT_YET);
        // The day's editor closed (its change dropped), a center save waiting: a words yes says nothing yet.
        await open(el, 'special');
        await click(el, '[data-action="cancel"]');
        await open(el, 'center');
        await type(field(el, 'name'), 'Maple Street');
        await click(el, '[data-save="center"]');
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'room box');
        await click(el, '[data-save="words"]');
        const both = center({ name: 'Maple Street' });
        both.words = { room: 'room box' };
        await answer(el, both);
        expect(status(el)).toBe('Saving…');
        await answer(el, both, { which: -2 });
        expect(status(el)).toBe('Saved.');
    });

    test('SETUP-7 a reload for an earlier save settles no later one: a new special day waiting its turn stays saving, so it is never sent twice', async () => {
        const el = render();
        const sent = saves(el);
        await type(field(el, 'name'), 'Maple Street');
        await click(el, '[data-save="center"]');
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Snow');
        await click(el, '[data-save="special"]');
        // The center's save and its reload are done first; the special day hasn't been made yet.
        await answer(el, center({ name: 'Maple Street' }), { which: 0 });
        expect($(el, '[data-save="special"]').getAttribute('aria-disabled')).toBe('true');
        expect($(el, '[data-section="special"] .unsaved').textContent).toBe('Not saved yet');
        await click(el, '[data-save="special"]');
        expect(status(el)).toBe('Still saving…');
        expect(sent()).toHaveLength(2);
        // Then its own answer comes, with the day made.
        const made = center({ name: 'Maple Street' });
        made.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, roomIds: [] });
        await answer(el, made, { which: 1 });
        expect(status(el)).toBe('Saved.');
        expect($(el, '.editor')).toBeNull();
        expect($(el, '[data-section="center"] .unsaved')).toBeNull();
    });

    test('SETUP-7 a refused special day, its editor then closed or the day removed, waits for nothing: no later records settle it', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Snow');
        await click(el, '[data-save="special"]');
        await answer(el, center(), { ok: false });
        await click(el, '[data-action="cancel"]');
        // Records that hold such a day later, made elsewhere, are just records: nothing says Saved.
        const later = center();
        later.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, roomIds: [] });
        el.data = later;
        await flush();
        expect(status(el)).toBe(NOT_YET);
        // The same for an edited day refused, then removed.
        await click(el, '[data-edit="s-mid"]');
        await type(special(el, 'label'), 'Later start');
        await click(el, '[data-save="special"]');
        await answer(el, later, { ok: false });
        await click(el, '[data-remove="s-mid"]');
        await click(el, '[data-confirm="s-mid"]');
        expect($(el, '.editor')).toBeNull();
        expect(sent().map((c) => c.type)).toEqual(['saveRecord', 'saveRecord', 'removeRecord']);
        // An answer to no save of this screen changes nothing.
        el.saved = { token: 'setup-unknown', ok: true, error: null };
        await flush();
        expect(status(el)).toBe('Saving…');
        expect(el.saved.token).toBe('setup-unknown');
    });

    test('SETUP-13 a special day planned beyond the dates held is listed, checked and saved once: Saved, never a second day', async () => {
        const data = center();
        data.range = { from: '2026-12-01', to: '2027-01-07' };
        // The loader holds every special day from the first date held onward, however far ahead.
        data.center.specialDays.push({ id: 's-break', date: '2027-02-15', label: 'Winter break', closed: true, roomIds: [] });
        const el = render(data);
        const sent = saves(el);
        await open(el, 'special');
        expect($$(el, '.days tbody tr').map((r) => r.dataset.id)).toEqual(['s-break', 's-new', 's-mid', 's-old']);
        // A date in another year says its year (U11).
        expect($(el, '.days tbody tr[data-id="s-break"] td').textContent).toBe('Mon, Feb 15, 2027');
        // Checked against the special days beyond the dates held too (D51).
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-02-15');
        await type(special(el, 'label'), 'Snow');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toContain('Winter break already closes the center that day: a special day must change something.');
        await type(special(el, 'date'), '2027-03-01');
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-03-01', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] } }]);
        const saved = center();
        saved.range = data.range;
        saved.center.specialDays.push(data.center.specialDays[3], { id: 's-snow', date: '2027-03-01', label: 'Snow', closed: true, roomIds: [] });
        await answer(el, saved);
        expect(status(el)).toBe('Saved.');
        expect($(el, '.editor')).toBeNull();
        expect($(el, 'tr[data-id="s-snow"]')).not.toBeNull();
        // Edited later, it is changed by its id, not made again.
        await click(el, '[data-edit="s-snow"]');
        await type(special(el, 'label'), 'Snow day');
        await click(el, '[data-save="special"]');
        expect(sent()[1].record).toMatchObject({ id: 's-snow', label: 'Snow day' });
        expect(sent()).toHaveLength(2);
    });

    test('SETUP-13 a special day dated before the first date held is refused in words; the first date held is fine', async () => {
        const data = center();
        data.range = { from: '2026-12-01', to: '2027-01-07' };
        const el = render(data);
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2026-11-30');
        await type(special(el, 'label'), 'Old');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Kvell holds special days from Tue, Dec 1, 2026 on: choose that date or a later one.']);
        expect(focused(el)).toBe(special(el, 'date'));
        expect(sent()).toEqual([]);
        await type(special(el, 'date'), '2026-12-01');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-7 Escape closes the special day editor only while nothing in it has changed', async () => {
        const el = render();
        await open(el, 'special');
        await click(el, '.add-special');
        const escape = () => special(el, 'label').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await type(special(el, 'label'), 'Staff');
        escape();
        await flush();
        expect(special(el, 'label').value).toBe('Staff');
        // Typed back to how it opened, Escape closes it again.
        await type(special(el, 'label'), '');
        escape();
        await flush();
        expect($(el, '.editor')).toBeNull();
        await click(el, '[data-edit="s-new"]');
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        escape();
        await flush();
        expect($(el, '.editor')).not.toBeNull();
    });

    test('SETUP-7 a new reason typed and cleared again leaves the list saved; a changed list stays not saved', async () => {
        const el = render();
        await open(el, 'reasons');
        await type($(el, '.new-reason'), 'Jury duty');
        expect($(el, '[data-section="reasons"] .unsaved').textContent).toBe('Not saved yet');
        await type($(el, '.new-reason'), '');
        expect($(el, '[data-section="reasons"] .unsaved')).toBeNull();
        await type($$(el, '.reason-input')[0], 'Unwell');
        await type($(el, '.new-reason'), 'x');
        await type($(el, '.new-reason'), '');
        expect($(el, '[data-section="reasons"] .unsaved').textContent).toBe('Not saved yet');
        const blank = render({ rooms: [] });
        await open(blank, 'reasons');
        await type($(blank, '.new-reason'), 'a');
        await type($(blank, '.new-reason'), '');
        expect($(blank, '[data-section="reasons"] .unsaved')).toBeNull();
    });

    test('SETUP-11 moving a reason keeps focus on that reason and says where it went', async () => {
        const el = render();
        await open(el, 'reasons');
        const key = $$(el, '.reason-input')[2].dataset.key;
        await click(el, `[data-key="${key}"][data-by="-1"]`);
        expect($(el, '[role="status"]').textContent).toBe('Training is now number 2 of 3.');
        expect([focused(el).dataset.key, focused(el).dataset.by]).toEqual([key, '-1']);
        // At the top its Move up turns off, so focus goes to its name.
        await click(el, `[data-key="${key}"][data-by="-1"]`);
        expect($(el, '[role="status"]').textContent).toBe('Training is now number 1 of 3.');
        expect(focused(el)).toBe($(el, `.reason-input[data-key="${key}"]`));
        await click(el, `[data-key="${key}"][data-by="1"]`);
        expect([focused(el).dataset.key, focused(el).dataset.by]).toEqual([key, '1']);
    });

    test('SETUP-1 SETUP-5 a chosen table row has a full outline drawn on its cells, never one edge, and Setup draws no buttons of its own', () => {
        const read = (...p) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', ...p), 'utf8');
        const shared = read('kvellStyles', 'kvellStyles.css');
        const edge = (which) => new RegExp(`tr\\.kv-selected > :${which} \\{\\s*box-shadow: ([^;]+);`).exec(shared)[1];
        expect(edge('first-child')).toBe('inset 2px 0 0 var(--kv-blue), inset 0 2px 0 var(--kv-blue), inset 0 -2px 0 var(--kv-blue)');
        expect(edge('last-child')).toBe('inset -2px 0 0 var(--kv-blue), inset 0 2px 0 var(--kv-blue), inset 0 -2px 0 var(--kv-blue)');
        expect(shared).toMatch(/tr\.kv-selected > \* \{\s*box-shadow: inset 0 2px 0 var\(--kv-blue\), inset 0 -2px 0 var\(--kv-blue\);/);
        expect(read('kvellSetup', 'kvellSetup.css')).not.toMatch(/\.kv-button\[|\.small\b/);
    });
});

describe('setup after the round 1 review', () => {
    test('SETUP-2 the time zone is a list: plain names first, then every other zone the browser knows', () => {
        const el = render();
        const select = field(el, 'timeZone');
        expect(select.tagName).toBe('SELECT');
        const first = [...select.children].filter((c) => c.tagName === 'OPTION').map((o) => [o.value, o.textContent]);
        expect(first.slice(0, 3)).toEqual([['America/New_York', 'Eastern (New York)'], ['America/Chicago', 'Central (Chicago)'], ['America/Denver', 'Mountain (Denver)']]);
        const other = [...select.querySelectorAll('optgroup option')].map((o) => [o.value, o.textContent]);
        expect(other.length).toBeGreaterThan(100);
        expect(other.find(([value]) => value === 'Europe/Isle_of_Man')).toEqual(['Europe/Isle_of_Man', 'Europe/Isle of Man']);
        // A plain-named zone is listed once, never again among the others.
        expect(other.some(([value]) => value === 'America/New_York')).toBe(false);
    });

    test('SETUP-2 a browser that can\'t list every zone still offers the plain names', () => {
        const list = Intl.supportedValuesOf;
        Intl.supportedValuesOf = undefined;
        try {
            const el = render();
            expect([field(el, 'timeZone').querySelectorAll('optgroup option').length, field(el, 'timeZone').value]).toEqual([0, 'America/New_York']);
        } finally {
            Intl.supportedValuesOf = list;
        }
    });

    test('SETUP-3 a word the center changed is marked under its box and read with it; the boxes line up', async () => {
        const data = center();
        data.words = { room: 'classroom', nap: 'nap' };
        const el = render(data);
        await open(el, 'words');
        const changed = (key) => $(el, `[data-key="${key}"]`).closest('.word').querySelector('.changed');
        // A neutral tag, read with the box (U17).
        expect([changed('room').textContent, changed('room').className]).toEqual(["Changed from Kvell's word", 'kv-tag changed']);
        expect($(el, '[data-key="room"]').getAttribute('aria-describedby')).toBe(`${changed('room').id} ${changed('room').closest('.word').querySelector('span.kv-label').id}`);
        // Kvell's own word typed back, or a blank, is not a change.
        expect([changed('nap'), changed('teacher')]).toEqual([null, null]);
        // SHOW-2: a plural box left blank says the plural the screens will use, made from the renamed
        // singular; it stays blank and unmarked, so nothing more is saved.
        const hint = (key) => $(el, `[data-key="${key}"]`).closest('.word').querySelector('span.kv-label').textContent;
        expect(hint('rooms')).toBe('Kvell\'s word: rooms (more than one). Left blank, the screens say "classrooms", from your "classroom"');
        expect([changed('rooms'), $(el, '[data-key="rooms"]').value]).toEqual([null, '']);
        expect(hint('teachers')).toBe("Kvell's word: teachers (more than one)");
        await type($(el, '[data-key="room"]'), 'class');
        expect(hint('rooms')).toBe('Kvell\'s word: rooms (more than one). Left blank, the screens say "classes", from your "class"');
        await type($(el, '[data-key="room"]'), 'classroom');
        await type($(el, '[data-key="rooms"]'), 'classrooms');
        expect($(el, '[data-key="rooms"]').getAttribute('aria-describedby').split(' ').map((id) => $(el, `[id="${id}"]`).textContent)).toEqual(["Changed from Kvell's word", "Kvell's word: rooms (more than one)"]);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSetup.css'), 'utf8');
        expect(css).toMatch(/\.words \{[^}]*align-items: start;/);
        expect(css).toMatch(/\.word \{[^}]*align-content: start;/);
    });

    test('SETUP-3 Back to Kvell\'s words is a quiet action beside Save that asks first; Keep these or Escape keeps the words, back on the button', async () => {
        const data = center();
        data.words = { room: 'classroom', rooms: 'classrooms' };
        const el = render(data);
        await open(el, 'words');
        const reset = $(el, '[data-action="default-words"]');
        // U22: a quiet text action after Save, never the outlined button in the header where Add sits on other screens.
        expect([reset.className, reset.closest('.kv-actions') !== null, reset.closest('.kv-panel-head'), reset.getAttribute('aria-expanded')])
            .toEqual(['kv-button kv-button_text kv-focus', true, null, 'false']);
        await click(el, '[data-action="default-words"]');
        expect([$(el, '.confirm p').textContent, $(el, '[data-action="default-words"]').getAttribute('aria-expanded')])
            .toEqual(["Put all 2 of the center's words back to Kvell's? They are lost once you save.", 'true']);
        await click(el, '[data-action="default-words"]');
        await click(el, '[data-action="defaults-keep"]');
        expect([$(el, '.confirm'), $(el, '[data-key="room"]').value, focused(el).dataset.action]).toEqual([null, 'classroom', 'default-words']);
        await click(el, '[data-action="default-words"]');
        $(el, '.confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        await flush();
        expect($(el, '.confirm')).not.toBeNull();
        $(el, '.confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.confirm'), $(el, '[data-key="room"]').value, focused(el).dataset.action]).toEqual([null, 'classroom', 'default-words']);
        // Undo goes once a word is typed or the section is cancelled; with no word of the center's own, nothing is offered.
        await click(el, '[data-action="default-words"]');
        await click(el, '[data-action="defaults-yes"]');
        await type($(el, '[data-key="nap"]'), 'rest');
        expect($(el, '[data-action="undo-defaults"]')).toBeNull();
        await type($(el, '[data-key="nap"]'), '');
        expect($(el, '[data-action="default-words"]')).toBeNull();
        await click(el, '[data-action="cancel-section"]');
        expect($(el, '[data-key="room"]').value).toBe('classroom');
        await click(el, '[data-action="default-words"]');
        await click(el, '[data-action="defaults-yes"]');
        await click(el, '[data-action="cancel-section"]');
        expect([$(el, '[data-action="undo-defaults"]'), $(el, '[data-key="room"]').value]).toEqual([null, 'classroom']);
    });

    test('SETUP-11 every Save says what it saves ("Save the center"), as its name too; Add a special day is the secondary button', async () => {
        const data = center();
        data.words = { absence: 'leave', reasons: 'causes' };
        const el = render(data);
        // Named by what it saves (U16), shown and read alike: no separate spoken name.
        const save = (key) => [$(el, `[data-save="${key}"]`).textContent, $(el, `[data-save="${key}"]`).getAttribute('aria-label')];
        expect(save('center')).toEqual(['Save the center', null]);
        await open(el, 'words');
        expect(save('words')).toEqual(['Save the words', null]);
        await open(el, 'reasons');
        expect(save('reasons')).toEqual(['Save the leave causes', null]);
        await open(el, 'channels');
        expect(save('channels')).toEqual(['Save the ways to send', null]);
        await open(el, 'special');
        expect($(el, '.add-special').className).toBe('kv-button kv-button_secondary kv-focus add-special');
        await click(el, '.add-special');
        expect([save('special'), $(el, '.add-special').className]).toEqual([['Save the special day', null], 'kv-button kv-button_secondary kv-focus add-special']);
    });
});

describe('setup after the round 2 review', () => {
    test('SETUP-7 a section with changes not saved says so beside its Save, and Cancel puts back what is saved, sending nothing', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'reasons');
        const actions = () => $(el, '.kv-actions').textContent;
        expect(actions()).toBe('Save the absence reasons');
        $(el, '.new-reason').value = 'Jury duty';
        $(el, '.new-reason').dispatchEvent(new CustomEvent('input'));
        await flush();
        await click(el, '[data-action="add-reason"]');
        expect(actions()).toBe('Save the absence reasonsCancelNot saved yet');
        expect($$(el, '.reason-input').map((i) => i.value)).toContain('Jury duty');
        await click(el, '[data-action="cancel-section"]');
        expect($$(el, '.reason-input').map((i) => i.value)).not.toContain('Jury duty');
        expect([actions(), $(el, '.status').textContent, focused(el).dataset.save]).toEqual(['Save the absence reasons', 'Your changes were dropped; nothing was saved.', 'reasons']);
        expect($(el, '[data-section="reasons"] .unsaved')).toBeNull();
        // The center and the words: the same.
        await open(el, 'center');
        await type(field(el, 'name'), 'Renamed');
        await click(el, '[data-action="cancel-section"]');
        expect(field(el, 'name').value).not.toBe('Renamed');
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'classroom');
        await click(el, '[data-action="default-words"]');
        await click(el, '[data-action="cancel-section"]');
        expect([$(el, '[data-key="room"]').value, $(el, '.confirm')]).toEqual(['', null]);
        expect(sent()).toEqual([]);
    });

    test('SETUP-1 SETUP-11 U16 required fields say so in their label and to screen readers; Remove is a quiet text button, and every Add has no article', async () => {
        const el = render();
        expect(required(el).map((i) => i.dataset.field)).toEqual(['name', 'openTime', 'closeTime', 'timeZone']);
        expect($(el, 'legend').textContent).toBe('Open on (required)');
        await open(el, 'reasons');
        expect($(el, '[data-remove-reason]').className).toBe('kv-button kv-button_text kv-focus');
        expect($(el, '[data-action="add-reason"]').textContent).toBe('Add reason');
        await open(el, 'special');
        expect($(el, '.add-special').textContent).toBe('Add special day');
        await click(el, '.add-special');
        expect(required(el, '.editor ').map((i) => i.dataset.special)).toEqual(['date', 'label']);
        // U16: each section is headed as every card is, its name at the card-title size, under the page title.
        expect([$(el, '.kv-list-head h2').className, el.shadowRoot.querySelector('.kv-panel-title')]).toEqual(['kv-title', null]);
    });

    test('SETUP-1 below 1180px the form takes the full width, the sections one line above it in the shared tabs\' look; long inputs stop at 28rem', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSetup.css'), 'utf8');
        // U15: one line, never wrapping (scrolling sideways when too narrow), on the sunken track with the chosen one raised white.
        const narrow = css.slice(css.indexOf('@media (max-width: 1179.98px)'));
        expect(narrow).toMatch(/^@media \(max-width: 1179\.98px\) \{\s*\.setup \{\s*grid-template-columns: minmax\(0, 1fr\);\s*\}\s*\.sections \{[^}]*display: flex;\s*flex-wrap: nowrap;[^}]*overflow-x: auto;[^}]*background: var\(--kv-well\);/);
        expect(narrow).toMatch(/\.section \{[^}]*white-space: nowrap;/);
        expect(narrow).toMatch(/\.section\.kv-selected \{\s*background-color: var\(--kv-white\);\s*color: var\(--kv-ink\);\s*box-shadow: var\(--kv-shadow-lift\);/);
        expect(narrow).toMatch(/\.section-name_long \{\s*display: none;\s*\}\s*\.section-short \{\s*display: inline;/);
        expect(css).toMatch(/\n\.section-short \{\s*display: none;/);
        // Every section the same height, as the screens list's rows are.
        expect(css).toMatch(/\n\.section \{[^}]*min-height: 40px;/);
        expect(css).toMatch(/\.wide \.kv-input,\s*\.wide \.kv-select \{\s*max-width: 28rem;/);
    });

    test('SETUP-12 Messages: the center\'s ways to send and its default; Outlook, Vonage and Teams are listed as not set up yet', async () => {
        const el = render(center({ channels: ['email'], defaultChannel: 'email' }));
        const sent = saves(el);
        await open(el, 'channels');
        expect($(el, '.form h2').textContent).toBe('How messages go to teachers');
        const boxes = () => $$(el, '[data-channel]');
        expect(boxes().map((b) => [b.dataset.channel, b.checked, b.disabled])).toEqual([
            ['email', true, false], ['copy', false, false], ['outlook', false, true], ['vonage', false, true], ['teams', false, true]
        ]);
        expect(boxes()[2].closest('.channel').querySelector('.kv-label').textContent).toBe('Not set up yet. It can be connected when the center has it in Salesforce.');
        expect($$(el, '[data-field="defaultChannel"] option').map((o) => [o.value, o.textContent, o.selected])).toEqual([['email', 'Email', true]]);
        await tick(boxes()[1], true);
        expect($(el, '[data-section="channels"] .unsaved').textContent).toBe('Not saved yet');
        const select = field(el, 'defaultChannel');
        select.value = 'copy';
        select.dispatchEvent(new CustomEvent('change'));
        await flush();
        await click(el, '[data-save="channels"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', channels: ['email', 'copy'], defaultChannel: 'copy' } }]);
        // Saved only once the records hold it.
        await answer(el, center({ channels: ['email', 'copy'], defaultChannel: 'copy' }));
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
    });

    test('SETUP-12 no way ticked, or a default not among them, is refused in words; one way left becomes the default', async () => {
        const el = render(center({ channels: ['email', 'copy'], defaultChannel: 'email', words: undefined }));
        const sent = saves(el);
        await open(el, 'channels');
        const boxes = () => $$(el, '[data-channel]');
        await tick(boxes()[0], false);
        expect($$(el, '[data-field="defaultChannel"] option').map((o) => [o.value, o.selected])).toEqual([['copy', true]]);
        await tick(boxes()[1], false);
        expect($$(el, '[data-field="defaultChannel"] option').map((o) => o.textContent)).toEqual(['Choose a way above first']);
        await click(el, '[data-save="channels"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Choose at least one way to send messages. Copy needs nothing set up.']);
        expect($(el, 'fieldset.channels').getAttribute('aria-describedby')).toMatch(/^channels-error/);
        await tick(boxes()[0], true);
        expect(errors(el)).toEqual([]);
        await click(el, '[data-action="cancel-section"]');
        expect(boxes().map((b) => b.checked)).toEqual([true, true, false, false, false]);
        expect(sent()).toEqual([]);
        const unset = render(center({ channels: ['email', 'copy'], defaultChannel: null }));
        const unsetSent = saves(unset);
        await open(unset, 'channels');
        expect($$(unset, '[data-field="defaultChannel"] option').map((o) => o.textContent)).toEqual(['Choose one', 'Email', 'Copy']);
        await click(unset, '[data-save="channels"]');
        expect(errors(unset)).toEqual(['One thing to fix before saving.', 'Choose the default from the ways ticked above.']);
        expect(unsetSent()).toEqual([]);
        const none = render({ rooms: [] });
        const noneSent = saves(none);
        await open(none, 'channels');
        await tick(none.shadowRoot.querySelector('[data-channel="copy"]'), true);
        await click(none, '[data-save="channels"]');
        expect(noneSent()).toEqual([]);
        expect(none.shadowRoot.querySelector('.focus-error').textContent).toBe("Save the center's details first (under The center).");
    });
});

describe('SHOW-35 the frame asks before leaving Setup with changes not saved', () => {
    test('changes typed in a section, or a special day open in its form, count as not saved; Cancel puts them away', async () => {
        const el = render();
        expect(el.hasUnsavedChanges()).toBe(false);
        await type($(el, '[data-field="name"]'), 'Renamed Center');
        expect(el.hasUnsavedChanges()).toBe(true);
        await click(el, '[data-action="cancel-section"]');
        expect(el.hasUnsavedChanges()).toBe(false);
        await open(el, 'special');
        await click(el, '.add-special');
        expect(el.hasUnsavedChanges()).toBe(true);
    });
});

describe('SETUP-50 Special days point at the Calendar', () => {
    test('SETUP-50 the section links to the Calendar, where the school year is set up (D91)', async () => {
        const el = render();
        const go = jest.fn();
        el.addEventListener('navigate', go);
        await open(el, 'special');
        const link = $(el, '[data-action="calendar"]');
        expect(link.className).toBe('kv-link kv-link_forward kv-focus to-calendar');
        expect(link.textContent).toBe("Set up the school year on the Calendar, or drop in the school's calendar");
        link.click();
        expect(go.mock.calls[0][0].detail).toEqual({ screen: 'calendar' });
    });
});

describe('SETUP-64 Import from a spreadsheet is one of Setup\'s sections', () => {
    test('SETUP-64 it shows the import, keeps it while another section is open, passes its saves on and counts a file read but not saved', async () => {
        const el = render();
        const sent = saves(el);
        const importer = $(el, 'c-kvell-import');
        expect($(el, '.import-section').hidden).toBe(true);
        await open(el, 'import');
        expect($(el, '.import-section').hidden).toBe(false);
        expect($(el, '.import-section h2').textContent).toBe('Import from a spreadsheet');
        expect([importer.data, importer.today]).toEqual([el.data, MONDAY]);
        await open(el, 'words');
        expect($(el, 'c-kvell-import')).toBe(importer);
        // The import's saves go to the frame like every Setup save, with their own token, and the answer comes back to it.
        const change = { type: 'saveRecords', changes: [], token: 'setup-99' };
        importer.dispatchEvent(new CustomEvent('save', { detail: { change } }));
        expect(sent()).toEqual([{ type: 'saveRecords', changes: [] }]);
        el.saved = { token: 'setup-99', ok: true };
        await flush();
        expect(importer.saved).toEqual({ token: 'setup-99', ok: true });
        expect(el.hasUnsavedChanges()).toBe(false);
    });
});
