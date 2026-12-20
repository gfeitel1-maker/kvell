import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { DEFAULT_WORDS } from 'c/kvellWords';
import { frameHeard } from 'c/kvellAutosave';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, tokenedSaves, resetPage } from 'kvell-test/testSupport';
import { typeInto, errorsOf, markedWrong, isKvellField, descriptionOf } from 'kvell-test/fieldDriver';
import { testHost } from 'kvell-test/testHost';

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

// D226 (SHOW-760): the sections Setup last told the frame, which draws them as tabs in its top bar.
const tabsOf = new WeakMap();
/** A section's "Not saved yet" on its tab, or null. */
const unsavedOf = (el, key) => tabsOf.get(el)?.find((t) => t.key === key)?.unsaved || null;
/** The sections whose tabs say "Not saved yet". */
const unsavedTabs = (el) => (tabsOf.get(el) ?? []).filter((t) => t.unsaved).map((t) => t.key);

// Every save's token, by screen, so a test can answer one as the app does (kvellSalesforceApp).
const tokensOf = new WeakMap();

function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = today;
    tokensOf.set(el, []);
    el.addEventListener('save', (e) => tokensOf.get(el).push(e.detail.change.token));
    el.addEventListener('sections', (e) => tabsOf.set(el, e.detail.sections));
    document.body.appendChild(el);
    return el;
}

/** The screen with the in-memory door behind it (testHost), each save answered when the test says. */
function hosted(data = center()) {
    const el = render(data);
    return { el, host: testHost(el, data, { late: true }) };
}

/**
 * An answer made by hand, for the odd ones: the records given, then the save's own token. `which`
 * picks the save by the order sent (the last by default).
 */
async function answer(el, data, { ok = true, which = -1 } = {}) {
    el.data = data;
    el.saved = { token: tokensOf.get(el).at(which), ok, error: ok ? null : 'Salesforce said no.' };
    await flush();
}

// Each change carries its own token; what was asked for is the rest of it.
const TOKEN = /^(setup|special)-\d+$/;
// The screen and the special-day editor inside it (D109), searched as one page.
const roots = (el) => [el.shadowRoot, ...[...el.shadowRoot.querySelectorAll('c-kvell-special-day-editor, c-kvell-message-wording')].map((e) => e.shadowRoot)];
const $ = (el, selector) => roots(el).map((r) => r.querySelector(selector)).find(Boolean) ?? null;
const $$ = (el, selector) => roots(el).flatMap((r) => [...r.querySelectorAll(selector)]);
/** What has focus, inside the special-day editor too. */
const focused = (el) => {
    const at = el.shadowRoot.activeElement;
    return at?.tagName === 'C-KVELL-SPECIAL-DAY-EDITOR' ? at.shadowRoot.activeElement : at;
};
/** A section opened, as its tab in the frame's top bar opens it (D226). */
async function open(el, section) {
    el.openSection(section);
    await flush();
}
// Kvell's time and date fields (U5) are typed into as a person does, then left; a plain box is typed in, not left.
const type = (input, value) => typeInto(input, value);
/** A plain box left: the change typed in it is finished (SHOW-134). */
async function leave(input) {
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
}
/** One step through a list (an arrow key, or a pick): kept, not finished (SHOW-134). */
async function step(select, value) {
    select.value = value;
    select.dispatchEvent(new CustomEvent('input'));
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
}
/** A choice picked in a list and the list left: the change is finished. */
async function choose(select, value) {
    await step(select, value);
    select.dispatchEvent(new CustomEvent('blur'));
    await flush();
}
async function tick(input, checked) {
    // D227 (SHOW-762): an open day is a day mark, a button pressed or not (D215), pressed to change it.
    if (input.classList.contains('day-mark')) {
        if (pressed(input) !== checked) input.click();
        await flush();
        return;
    }
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    // A choice among radios is finished once focus leaves the group (SHOW-134): picked, then left.
    if (input.type === 'radio') input.closest('fieldset').dispatchEvent(new CustomEvent('focusout'));
    await flush();
}
/**
 * SHOW-134: there is no Save to press; Enter in a section (or the special-day editor's own finish
 * asked for by a press: Add special day for a new day, Try again, Enter on a saved one) sends the
 * change now, as a Save press did.
 */
function saveNow(el, what) {
    if (what === 'special') {
        el.shadowRoot.querySelector('c-kvell-special-day-editor').dispatchEvent(new CustomEvent('finish', { detail: { focus: true, byHand: true } }));
        return;
    }
    el.shadowRoot.querySelector('.form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
}
async function click(el, selector) {
    const save = /^\[data-save="(\w+)"\]$/.exec(selector);
    if (save) saveNow(el, save[1]);
    else $(el, selector).click();
    await flush();
}
// Every error shown, in order, those inside Kvell's time and date fields included.
const errors = (el) => errorsOf($$(el, '.kv-error, c-kvell-time-field, c-kvell-date-field'));
const field = (el, name) => $(el, `[data-field="${name}"]`);
const special = (el, name) => $(el, `[data-special="${name}"]`);
// What must be filled: a box marked required for screen readers, or one of Kvell's fields set required.
const required = (el, scope = '') => $$(el, `${scope}[aria-required="true"], ${scope}c-kvell-time-field, ${scope}c-kvell-date-field`)
    .filter((i) => i.required || i.getAttribute('aria-required') === 'true');
/** D226 (SHOW-761): the reasons as their rows say them. */
const reasonNames = (el) => $$(el, '[data-reason] b').map((b) => b.textContent);
/** A reason chosen from its row (the `i`th), if it isn't already: its name's box, in the side panel. */
async function reasonBox(el, i) {
    const row = $$(el, '[data-reason]')[i];
    if (row.getAttribute('aria-pressed') !== 'true') {
        row.click();
        await flush();
    }
    return $(el, '.reason-input');
}
/** A day mark pressed (an open day). */
const pressed = (mark) => mark.getAttribute('aria-pressed') === 'true';
/** The time zone the list shows: the option with the list's value. */
const shownZone = (select) => [...select.options].filter((o) => o.value === select.value);

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
});

describe('setup', () => {
    test('SETUP-1 SHOW-760 the sections are told to the frame for its top bar\'s tabs: names, short names, the chosen one; its form is the page', async () => {
        const el = render();
        await flush();
        const tabs = () => tabsOf.get(el);
        expect(tabs().map((t) => [t.key, t.label, t.short ?? null])).toEqual([
            ['center', 'Your Center', null],
            ['words', 'Words', null],
            ['reasons', 'Absence reasons', 'Reasons'],
            ['special', 'Special days', null],
            ['channels', 'Messages', null],
            ['import', 'Import from a spreadsheet', 'Import'],
            ['newYear', 'New school year', 'New year'],
            ['file', 'Back up or move', 'Back up'],
            // D151: History, moved here from the list of screens, last.
            ['history', 'History', null]
        ]);
        expect(tabs().map((t) => t.current)).toEqual(['true', null, null, null, null, null, null, null, null]);
        expect($(el, '.form').getAttribute('aria-label')).toBe('Your Center');
        expect($(el, '.form h2').textContent).toBe('Your Center');
        await open(el, 'special');
        expect(tabs().filter((t) => t.current).map((t) => t.key)).toEqual(['special']);
        expect($(el, '.form h2').textContent).toBe('Special days');
        // Opened again, nothing new is told.
        const told = tabs();
        el.openSection('special');
        await flush();
        expect(tabs()).toBe(told);
    });

    test('FILE-9 SETUP-1 Back up or move holds the Kvell file, its work passed in and what it asks passed out', async () => {
        const el = render();
        const asked = jest.fn();
        el.addEventListener('kvellfile', asked);
        el.fileWork = { doing: 'save', done: 0, total: 0 };
        await open(el, 'file');
        const panel = $(el, 'c-kvell-file-panel');
        expect([$(el, '.form h2').textContent, panel.work, panel.data]).toEqual(['Back up or move', el.fileWork, el.data]);
        panel.dispatchEvent(new CustomEvent('kvellfile', { detail: { do: 'save', id: 'x' } }));
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ do: 'save', id: 'x' }]);
    });

    test('SETUP-1 with nothing set yet: no center, no words, no reasons, no special days', async () => {
        const el = render({ rooms: [] });
        await flush();
        expect(tabsOf.get(el).map((t) => t.label)).toEqual(['Your Center', 'Words', 'Absence reasons', 'Special days', 'Messages', 'Import from a spreadsheet', 'New school year', 'Back up or move', 'History']);
        expect([field(el, 'name').value, field(el, 'openTime').value, field(el, 'timeZone').value]).toEqual(['', '', '']);
        // No days set reads as Monday to Friday, as the rules read it (R2).
        expect($$(el, '[data-day]').map(pressed)).toEqual([true, true, true, true, true, false, false]);
        await open(el, 'reasons');
        expect($(el, '.kv-empty').textContent).toBe('No reasons yet.');
        await open(el, 'special');
        expect($(el, '.kv-empty').textContent).toBe('No special days yet.');
        const nothing = createElement('c-kvell-setup', { is: KvellSetup });
        document.body.appendChild(nothing);
        expect(nothing.shadowRoot.querySelector('.setup')).toBeNull();
        expect(nothing.data).toBeUndefined();
    });

    test('SETUP-2 SHOW-134 SHOW-762 the center\'s name, hours, open days (the house day marks) and time zone are saved together, as each change is finished', async () => {
        const { el, host } = hosted();
        const sent = tokenedSaves(el, TOKEN);
        expect([field(el, 'name').value, field(el, 'openTime').value, field(el, 'closeTime').value, field(el, 'timeZone').value])
            .toEqual(['Maple Street Early Learning', '07:00', '18:00', 'America/New_York']);
        // SHOW-762: the house day marks, each a button named by its day and saying whether it is pressed (D215).
        expect($$(el, '[data-day]').map((d) => [d.tagName, d.className, d.textContent, d.getAttribute('aria-label'), pressed(d)])).toEqual([
            ['Mon', 'Monday', true], ['Tue', 'Tuesday', true], ['Wed', 'Wednesday', true], ['Thu', 'Thursday', true], ['Fri', 'Friday', true], ['Sat', 'Saturday', false], ['Sun', 'Sunday', false]
        ].map((d) => ['BUTTON', 'day-mark kv-focus', ...d]));
        // No Save to press: a key typed sends nothing, leaving the box sends the center as Save did.
        expect($(el, '[data-save="center"]')).toBeNull();
        await type(field(el, 'name'), '  Maple Street  ');
        expect(sent()).toEqual([]);
        await leave(field(el, 'name'));
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: {
            id: 'ctr', name: 'Maple Street', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York' } }]);
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        expect(unsavedOf(el, 'center')).toBeNull();
        // Changes finished while it saves go once it is answered, as one change.
        await type(field(el, 'openTime'), '07:30');
        await tick($(el, '[data-day="6"]'), true);
        await tick($(el, '[data-day="1"]'), false);
        // Chosen from the list by its plain name, saved by its full name.
        expect(shownZone(field(el, 'timeZone')).map((o) => o.textContent)).toEqual(['Eastern (New York)']);
        await choose(field(el, 'timeZone'), 'America/Chicago');
        expect(sent()).toHaveLength(1);
        await host.answer();
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'center', record: {
            id: 'ctr', name: 'Maple Street', openTime: '07:30', closeTime: '18:00', openWeekdays: [2, 3, 4, 5, 6], timeZone: 'America/Chicago' } });
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        // Saved only when the records show it (SETUP-7).
        await host.answer();
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect(unsavedOf(el, 'center')).toBeNull();
        expect([field(el, 'name').value, field(el, 'timeZone').value]).toEqual(['Maple Street', 'America/Chicago']);
    });

    test('SETUP-2 refused in words: a blank name, a missing or off-mark time, closing before opening, no open day, an unknown time zone', async () => {
        // A time zone Kvell doesn't know can only come from the records; the list shows it as it is.
        const el = render(center({ timeZone: 'Mars/Olympus' }));
        const sent = tokenedSaves(el, TOKEN);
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
            'Choose a time zone from the list.'
        ]);
        expect($(el, '[role="alert"]').textContent).toBe('5 things to fix before saving.');
        expect(focused(el)).toBe(field(el, 'name'));
        expect([field(el, 'name').getAttribute('aria-invalid'), field(el, 'timeZone').getAttribute('aria-invalid'), markedWrong(field(el, 'closeTime'))])
            .toEqual(['true', 'true', true]);
        await type(field(el, 'name'), 'Maple');
        await type(field(el, 'openTime'), '18:00');
        await type(field(el, 'closeTime'), '07:00');
        await tick($(el, '[data-day="1"]'), true);
        await type(field(el, 'timeZone'), '');
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Closing must be after opening.', "Choose the center's time zone."]);
        expect(shownZone(field(el, 'timeZone')).map((o) => o.textContent)).toEqual(['Choose a time zone']);
        // Text Kvell's time field can't read is never taken as blank: refused in words, nothing sent (SETUP-77).
        await type(field(el, 'openTime'), 'seven');
        await type(field(el, 'timeZone'), 'UTC');
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Write a time such as 7:30 AM or 2:15 PM.']);
        expect(field(el, 'name').getAttribute('aria-invalid')).toBeNull();
    });

    test('SETUP-2 a short time zone such as EST, or a fixed offset such as Etc/GMT+5, is refused in words, since it can get daylight saving wrong', async () => {
        // Such values can only come from the records, which the list shows as they are.
        const el = render(center({ timeZone: 'EST' }));
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Choose a time zone from the list.']);
        // A fixed offset has a slash but no daylight saving either.
        const offset = render(center({ timeZone: 'Etc/GMT+5' }));
        const offsetSent = tokenedSaves(offset, TOKEN);
        await click(offset, '[data-save="center"]');
        expect(errors(offset)).toEqual(['One thing to fix before saving.', 'Choose a time zone from the list.']);
        expect([sent(), offsetSent()]).toEqual([[], []]);
        // Etc/UTC and "utc" are UTC: the list shows UTC, and a change saves its full name.
        for (const held of ['Etc/UTC', 'utc']) {
            const utc = render(center({ timeZone: held }));
            const utcSent = tokenedSaves(utc, TOKEN);
            expect(shownZone(field(utc, 'timeZone')).map((o) => o.textContent)).toEqual(['UTC (no daylight saving)']);
            await type(field(utc, 'name'), 'Renamed');
            await leave(field(utc, 'name'));
            expect(utcSent()[0].record.timeZone).toBe('UTC');
        }
        // Picking another from the list clears the error, and saves.
        await choose(field(el, 'timeZone'), 'America/Phoenix');
        expect(sent()[0].record.timeZone).toBe('America/Phoenix');
    });

    test('SETUP-2 a weekday the records hold that Kvell cannot read is shown as such and dropped on saving', async () => {
        const el = render(center({ openWeekdays: [1, 'Funday', 3] }));
        const sent = tokenedSaves(el, TOKEN);
        expect($$(el, '[data-day]').map(pressed)).toEqual([true, false, true, false, false, false, false]);
        expect($(el, '.unknown-days').textContent).toBe('An open day wasn\'t recognized and will be removed when you save.');
        await type(field(el, 'name'), 'Renamed');
        await leave(field(el, 'name'));
        expect(sent()[0].record.openWeekdays).toEqual([1, 3]);
        const none = render(center({ openWeekdays: ['Funday'] }));
        expect($$(none, '[data-day]').every((d) => !pressed(d))).toBe(true);
        await click(none, '[data-save="center"]');
        expect(errors(none)).toEqual(['One thing to fix before saving.', 'Choose at least one day the center is open.']);
        expect($(render(), '.unknown-days')).toBeNull();
    });

    test('SETUP-2 R34 weekdays the records hold as text ("6") are read as those days, as the rules read them', async () => {
        const el = render(center({ openWeekdays: ['1', '2', 3, '6'] }));
        expect($$(el, '[data-day]').map(pressed)).toEqual([true, true, true, false, false, true, false]);
        expect($(el, '.unknown-days')).toBeNull();
    });

    // Rust-plan follow-up 17: checked on save, counted as Salesforce counts (an emoji counts as two).
    test('SHOW-178 SETUP-2 a center name over 80 characters is refused in words and not sent; 40 emoji are sent', async () => {
        const { el } = hosted();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), '\u{1F331}'.repeat(41));
        await leave(field(el, 'name'));
        expect(sent()).toEqual([]);
        expect($(el, `[id="${field(el, 'name').getAttribute('aria-describedby')}"]`).textContent).toBe('Use 80 characters or fewer.');
        await type(field(el, 'name'), '\u{1F331}'.repeat(40));
        await leave(field(el, 'name'));
        expect(sent()[0].record.name).toBe('\u{1F331}'.repeat(40));
    });

    test('SETUP-2 a center not saved before is created', async () => {
        const data = { rooms: [] };
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Hill House');
        await type(field(el, 'openTime'), '08:00');
        await type(field(el, 'closeTime'), '17:00');
        for (const day of ['2', '4', '5']) await tick($(el, `[data-day="${day}"]`), false);
        await type(field(el, 'timeZone'), 'America/Denver');
        await click(el, '[data-save="center"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { name: 'Hill House', openTime: '08:00', closeTime: '17:00', openWeekdays: [1, 3], timeZone: 'America/Denver' } }]);
    });

    test('SETUP-3 every one of Kvell\'s words, the center\'s own in an input, blank meaning Kvell\'s, its label; only changed words are saved', async () => {
        const data = center();
        // Every word a screen uses, "message" among them since messages were built (D86); time off,
        // request and requests wait until the screens that name them take them (U15).
        data.words = { rooms: 'classrooms', room: 'classroom', under: '  ', message: 'note' };
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'words');
        // With one location, the word for it isn't shown: a screen uses it only with several (SHOW-136).
        expect($$(el, '.words input').map((i) => i.dataset.key).slice(-2)).toEqual(['message', 'messages']);
        el.locations = [{ id: 'ctr', name: 'Example Center' }, { id: 'ctr2', name: 'Another Example' }];
        await flush();
        const inputs = $$(el, '.words input');
        // D265: the center's word for itself comes first; no screen says more than one center, so its plural isn't offered.
        const shown = Object.keys(DEFAULT_WORDS).filter((k) => !['timeOff', 'request', 'requests', 'centers'].includes(k));
        expect(Object.keys(DEFAULT_WORDS)).toEqual(expect.arrayContaining(['reasons', 'timeOff', 'request', 'requests', 'centers']));
        expect(shown).toContain('reasons');
        expect(shown[0]).toBe('center');
        expect(shown.slice(-4)).toEqual(['message', 'messages', 'location', 'locations']);
        expect(inputs.map((i) => i.dataset.key)).toEqual(shown);
        // No placeholder that could pass for a typed word (U17): Kvell's word is its label, and only a word that needs it has a hint under it.
        expect(inputs.map((i) => i.placeholder)).toEqual(shown.map(() => ''));
        expect(inputs.map((i) => i.closest('.word').querySelector('span.kv-label')?.textContent ?? null).slice(0, 4)).toEqual(['What Kvell calls your whole organization, as in "the center is closed"', null, 'More than one', null]);
        expect(inputs.slice(1, 4).map((i) => Boolean(i.getAttribute('aria-describedby')?.includes('-hint')))).toEqual([false, true, false]);
        expect(inputs.slice(0, 3).map((i) => [i.closest('.kv-field').querySelector('label').textContent, i.value])).toEqual([['Center', ''], ['Room', 'classroom'], ['Rooms', 'classrooms']]);
        await type($(el, '[data-key="teacher"]'), ' educator ');
        await type($(el, '[data-key="lead"]'), 'lead');
        await click(el, '[data-save="words"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', words: { room: 'classroom', rooms: 'classrooms', teacher: 'educator', message: 'note' } } }]);
    });

    test('SETUP-191 the center\'s own word for itself names its tab, its words, its hints and its errors; saved as one of its words', async () => {
        const data = center();
        data.words = { center: 'co-op' };
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await flush();
        // D266: the tab is "Your Center", capitalised, in the center's word.
        expect(tabsOf.get(el)[0]).toEqual(expect.objectContaining({ key: 'center', label: 'Your Co-op' }));
        expect($(el, '.form h2').textContent).toBe('Your Co-op');
        await type(field(el, 'name'), '');
        await click(el, '[data-save="center"]');
        expect(errors(el)).toContain('Give the co-op a name.');
        await open(el, 'words');
        expect($(el, '.intro').textContent).toBe("Use your co-op's own words.");
        expect($(el, '[data-key="center"]').value).toBe('co-op');
        await type($(el, '[data-key="center"]'), 'collaborative');
        await click(el, '[data-save="words"]');
        expect(sent().at(-1)).toEqual({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', words: { center: 'collaborative' } } });
    });

    test('SETUP-191 the tab capitalises every word of the center\'s word, as every tab is; a hyphenated word keeps its own', async () => {
        const data = center();
        data.words = { center: 'early learning collaborative' };
        const el = render(data);
        await flush();
        expect(tabsOf.get(el)[0].label).toBe('Your Early Learning Collaborative');
        data.words = { center: 'co-op' };
        resetPage();
        const other = render(data);
        await flush();
        expect(tabsOf.get(other)[0].label).toBe('Your Co-op');
    });

    test('SETUP-191 before the center is saved, words wait for it in its own word', async () => {
        const el = render({ rooms: [], words: { center: 'co-op' } });
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'class');
        await leave($(el, '[data-key="room"]'));
        expect(errors(el)).toEqual(['One thing to fix before saving.', "Save the co-op's details first."]);
    });

    test('SETUP-3 SHOW-134 Use Kvell\'s words asks first, then saves Kvell\'s words as one change that Undo takes back; a word too long is refused', async () => {
        const data = center();
        data.words = { rooms: 'classrooms' };
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'words');
        await click(el, '[data-action="default-words"]');
        // It asks first, and nothing changes until the admin says to put them back.
        expect([$(el, '.confirm p').textContent, $(el, '[data-key="rooms"]').value, focused(el).dataset.action])
            .toEqual(["Replace your word with Kvell's?", 'classrooms', 'defaults-yes']);
        expect(sent()).toEqual([]);
        await click(el, '[data-action="defaults-yes"]');
        expect([$(el, '.confirm'), $(el, '[data-key="rooms"]').value, $(el, '[data-action="default-words"]')]).toEqual([null, '', null]);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', words: {} } }]);
        expect([$(el, '[role="status"]').textContent, focused(el).dataset.heading]).toEqual(['Saving…', '']);
        expect($(el, '[data-action="undo-defaults"]')).toBeNull();
        // The frame's Undo puts the center's word back: the records arrive with it, and the box follows them.
        const back = center();
        back.words = {};
        await answer(el, back);
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        el.data = data;
        await flush();
        expect($(el, '[data-key="rooms"]').value).toBe('classrooms');
        await type($(el, '[data-key="nap"]'), 'x'.repeat(41));
        await leave($(el, '[data-key="nap"]'));
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Use 40 characters or fewer.']);
        expect($(el, '[data-key="nap"]').getAttribute('aria-invalid')).toBe('true');
        expect(sent()).toHaveLength(1);
        await type($(el, '[data-key="nap"]'), '');
        await leave($(el, '[data-key="nap"]'));
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-4 SHOW-134 absence reasons: add, rename, move up and down, each saved as it is done, in order', async () => {
        const { el, host } = hosted();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'reasons');
        const names = () => reasonNames(el);
        expect(names()).toEqual(['Sick', 'Vacation', 'Training']);
        // SHOW-761: the reasons are house rows; none chosen, there is no side panel.
        expect($$(el, '[data-reason]').map((r) => [r.tagName, r.className, r.getAttribute('aria-pressed')])).toEqual(Array(3).fill(['BUTTON', 'kv-row kv-focus', 'false']));
        expect([$(el, '.kv-side'), $(el, '.reason-input'), $(el, '.setup').classList.contains('kv-split')]).toEqual([null, null, false]);
        await type($(el, '.new-reason'), ' Appointment ');
        await click(el, '[data-action="add-reason"]');
        expect(names()).toEqual(['Sick', 'Vacation', 'Training', 'Appointment']);
        expect($(el, '.new-reason').value).toBe('');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', absenceReasons: ['Sick', 'Vacation', 'Training', 'Appointment'] } }]);
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        await host.answer();
        await type($(el, '.new-reason'), 'Family');
        const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
        $(el, '.new-reason').dispatchEvent(enter);
        await flush();
        expect(enter.defaultPrevented).toBe(true);
        $(el, '.new-reason').dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        await flush();
        expect(names()).toEqual(['Sick', 'Vacation', 'Training', 'Appointment', 'Family']);
        await host.answer();
        // Chosen, a reason opens in the side panel beside the list, its row marked chosen, focus on its name.
        const box = await reasonBox(el, 1);
        expect([$(el, '[data-panel-title]').textContent, $(el, '.kv-panel-kind').textContent, focused(el), $(el, '.setup').classList.contains('kv-split')])
            .toEqual(['Vacation', 'Reason 2 of 5', $(el, '[data-panel-title]'), true]);
        expect([$(el, '[data-reason="reason-1"]').className, $(el, '[data-reason="reason-1"]').getAttribute('aria-pressed'), box.value, box.closest('.kv-field').querySelector('label').textContent])
            .toEqual(['kv-row kv-focus kv-selected', 'true', 'Vacation', 'Name (required)']);
        await type(box, 'Planned leave');
        expect(sent()).toHaveLength(2);
        await leave(box);
        expect(sent()[2].record.absenceReasons).toEqual(['Sick', 'Planned leave', 'Training', 'Appointment', 'Family']);
        await host.answer();
        await reasonBox(el, 2);
        await click(el, '[data-key="reason-2"][data-by="-1"]');
        expect(names()).toEqual(['Sick', 'Training', 'Planned leave', 'Appointment', 'Family']);
        expect($(el, '[role="status"]').textContent).toBe('Training is now number 2 of 5.');
        // The panel follows the reason it holds.
        expect([focused(el).dataset.key, focused(el).dataset.by, $(el, '[data-panel-title]').textContent]).toEqual(['reason-1', '-1', 'Training']);
        expect(sent()[3].record.absenceReasons).toEqual(['Sick', 'Training', 'Planned leave', 'Appointment', 'Family']);
        await host.answer();
        await click(el, '[data-key="reason-1"][data-by="-1"]');
        expect(names()[0]).toBe('Training');
        // At the top its Move up turns off, so focus goes to its name.
        expect(focused(el).className).toContain('reason-input');
        expect(focused(el).dataset.key).toBe('reason-0');
        expect($(el, '[data-key="reason-0"][data-by="-1"]').disabled).toBe(true);
        expect($(el, '[data-key="reason-0"][data-by="-1"]').getAttribute('aria-label')).toBe('Move Training up');
        await host.answer();
        await reasonBox(el, 4);
        expect($(el, '[data-key="reason-4"][data-by="1"]').disabled).toBe(true);
        await reasonBox(el, 3);
        await click(el, '[data-key="reason-3"][data-by="1"]');
        expect(names()).toEqual(['Training', 'Sick', 'Planned leave', 'Family', 'Appointment']);
        expect(sent().at(-1).record.absenceReasons).toEqual(['Training', 'Sick', 'Planned leave', 'Family', 'Appointment']);
        await host.answer();
        expect(host.data().center.absenceReasons).toEqual(['Training', 'Sick', 'Planned leave', 'Family', 'Appointment']);
        // SHOW-761: Close, or Escape, closes the panel and puts focus back on its row.
        await click(el, '[data-action="close-reason"]');
        expect([$(el, '.kv-side'), focused(el)]).toEqual([null, $(el, '[data-reason="reason-4"]')]);
        await reasonBox(el, 0);
        $(el, '.reason-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await flush();
        expect([$(el, '.kv-side'), focused(el)]).toEqual([null, $(el, '[data-reason="reason-0"]')]);
    });

    test('SETUP-4 SHOW-135 removing a reason saves the list, so it asks first on its line; Keep or Escape keeps it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'reasons');
        const names = () => reasonNames(el);
        await reasonBox(el, 0);
        await click(el, '[data-remove-reason="reason-0"]');
        expect([$(el, '[data-panel="reason"] .kv-ask p').textContent, focused(el)]).toEqual(['Remove it?', $(el, '[data-confirm-reason="reason-0"]')]);
        expect($(el, '[data-confirm-reason="reason-0"]').getAttribute('aria-label')).toBe('Yes, remove Sick');
        await click(el, '[data-keep-reason="reason-0"]');
        expect([names(), focused(el), sent()]).toEqual([['Sick', 'Vacation', 'Training'], $(el, '[data-remove-reason="reason-0"]'), []]);
        await click(el, '[data-remove-reason="reason-0"]');
        $(el, '[data-confirm-reason="reason-0"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([names(), focused(el), sent()]).toEqual([['Sick', 'Vacation', 'Training'], $(el, '[data-remove-reason="reason-0"]'), []]);
        await click(el, '[data-remove-reason="reason-0"]');
        await click(el, '[data-confirm-reason="reason-0"]');
        expect(names()).toEqual(['Vacation', 'Training']);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', absenceReasons: ['Vacation', 'Training'] } }]);
        // The panel closes with it; focus goes to the reason now in its place.
        expect([$(el, '.kv-side'), focused(el)]).toEqual([null, $(el, '[data-reason="reason-0"]')]);
    });

    test('SETUP-4 a blank, too long or repeated reason is refused in words and nothing is sent; removing the last leaves focus on the new one', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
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
        await type(await reasonBox(el, 0), ' ');
        await type(await reasonBox(el, 1), ' SICK ');
        await type(await reasonBox(el, 2), 'z'.repeat(81));
        await leave($(el, '.reason-input'));
        expect(sent()).toEqual([]);
        // Each row says what is wrong with it; the one open says it at its box.
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Name this reason or remove it.', 'Use 80 characters or fewer.', 'Use 80 characters or fewer.']);
        expect(unsavedOf(el, 'reasons')).toBe('Not saved yet');
        await type(await reasonBox(el, 0), 'Sick');
        await type(await reasonBox(el, 2), 'Training');
        await leave($(el, '.reason-input'));
        expect(errors(el)).toEqual(['One thing to fix before saving.', '"SICK" is on the list twice.']);
        expect((await reasonBox(el, 1)).getAttribute('aria-invalid')).toBe('true');
        // A blank row reads by its number; removing every row leaves focus on the new reason.
        await type($(el, '.reason-input'), '');
        expect([reasonNames(el)[1], $(el, '[data-remove-reason]').getAttribute('aria-label')]).toEqual(['reason 2', 'Remove reason 2']);
        await click(el, '[data-by="1"]');
        expect($(el, '[role="status"]').textContent).toBe('Reason is now number 3 of 3.');
        for (let i = 0; i < 3; i++) {
            await reasonBox(el, 0);
            await click(el, '[data-remove-reason]');
            await click(el, '[data-confirm-reason]');
        }
        expect(focused(el).className).toContain('new-reason');
        // Only the empty list could be saved: one change, sent once.
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', absenceReasons: [] } }]);
    });

    test('SETUP-4 SHOW-134 a reason typed but not added stays in its box, kept while the admin is away, and is never saved until added', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'reasons');
        await type($(el, '.new-reason'), 'Jury duty');
        expect(unsavedOf(el, 'reasons')).toBeNull();
        document.body.removeChild(el);
        const back = render();
        const sentBack = tokenedSaves(back, TOKEN);
        await open(back, 'reasons');
        expect($(back, '.new-reason').value).toBe('Jury duty');
        await click(back, '[data-action="add-reason"]');
        expect([sent(), sentBack()[0].record.absenceReasons]).toEqual([[], ['Sick', 'Vacation', 'Training', 'Jury duty']]);
    });

    test('SETUP-4 words and reasons are saved on the center, so it must be saved first', async () => {
        const el = render({ rooms: [] });
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'reasons');
        await type($(el, '.new-reason'), 'Sick');
        await click(el, '[data-action="add-reason"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', "Save the center's details first."]);
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'class');
        await leave($(el, '[data-key="room"]'));
        expect(errors(el)).toEqual(['One thing to fix before saving.', "Save the center's details first."]);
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

    test('SETUP-5 SHOW-134 add a special day: made the first time it can be saved, then changed as itself', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        expect($(el, '.editor').getAttribute('aria-label')).toBe('Add special day');
        expect(focused(el)).toBe(special(el, 'date'));
        expect($$(el, '.editor [data-id]').map((c) => [c.parentElement.textContent, c.checked])).toEqual([['Toddlers', false], ['Pre-K', false]]);
        expect($(el, '.editor input[value="closed"]').checked).toBe(true);
        expect(special(el, 'openTime')).toBeNull();
        // The date alone can't be saved: nothing is sent, and the missing name is said in place.
        await type(special(el, 'date'), '2027-01-04');
        expect(sent()).toEqual([]);
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Give it a name, such as Staff training.']);
        expect(unsavedOf(el, 'special')).toBe('Not saved yet');
        await type(special(el, 'label'), ' Snow ');
        expect(sent()).toEqual([]);
        await leave(special(el, 'label'));
        // Nothing is made before its press, Add special day (SHOW-134).
        expect(sent()).toEqual([]);
        await click(el, '[data-action="add-special-day"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-01-04', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] } }]);
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        // A room ticked meanwhile goes once the day is made, as a change to that day, never a second day.
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        expect(sent()).toHaveLength(1);
        const saved = center();
        saved.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, roomIds: [] });
        await answer(el, saved);
        expect($(el, '.editor h3').textContent).toBe('Change Snow');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'specialDay', record: { id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: ['r-tod'] } });
        saved.center.specialDays.at(-1).roomIds = ['r-tod'];
        await answer(el, saved);
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        // Close puts it away; another Add starts afresh.
        await click(el, '[data-action="close-special"]');
        expect([$(el, '.editor'), focused(el)]).toEqual([null, $(el, '[data-edit="s-snow"]')]);
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-05');
        await type(special(el, 'label'), 'Short day');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'openTime'), '08:00');
        await click(el, '[data-save="special"]');
        expect(sent()[2].record).toEqual({ date: '2027-01-05', label: 'Short day', closed: false, openTime: '08:00', closeTime: null, roomIds: [] });
    });

    test('SETUP-5 SHOW-134 change a special day: its row is shaded, a room no longer in use stays listed to untick; Cancel drops what can\'t be saved', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-old', name: 'Old room', displayOrder: 9, active: false }];
        data.center.specialDays[1].roomIds = ['r-pre', 'r-old', 'r-gone'];
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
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
        // Rooms no longer in use can't be saved: each change is held, said, and Cancel puts the day back.
        await type(special(el, 'closeTime'), '12:00');
        expect(sent()).toEqual([]);
        expect(unsavedOf(el, 'special')).toBe('Not saved yet');
        await click(el, '[data-action="cancel"]');
        expect([sent(), special(el, 'closeTime').value, unsavedOf(el, 'special')]).toEqual([[], '13:00', null]);
        // Another day's Change: the open one gives way without a word.
        await click(el, '[data-edit="s-old"]');
        expect($(el, '.editor h3').textContent).toBe('Change Thanksgiving');
        await click(el, '[data-edit="s-new"]');
        await tick($(el, '.editor [data-id="r-old"]'), false);
        await tick($(el, '.editor [data-id="r-gone"]'), false);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: {
            id: 's-new', date: '2026-12-18', label: 'Staff training', closed: false, openTime: null, closeTime: '13:00', roomIds: ['r-pre'] } }]);
        // Escape closes it, as Close does; another key doesn't.
        special(el, 'label').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        await flush();
        expect($(el, '.editor')).not.toBeNull();
        special(el, 'label').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect($(el, '.editor')).toBeNull();
        expect(focused(el)).toBe($(el, '[data-edit="s-new"]'));
    });

    test('SETUP-5 removing a special day asks first; Keep keeps it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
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
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Choose a date.', 'Give it a name, such as Staff training.']);
        await type(special(el, 'date'), '2027-02-30');
        await type(special(el, 'label'), 'n'.repeat(81));
        await tick($(el, '.editor input[value="hours"]'), true);
        expect(errors(el)).toEqual([
            '3 things to fix before saving.',
            'Choose a date.',
            'Use 80 characters or fewer.',
            'Choose closed all day, or an opening or closing time.'
        ]);
        await type(special(el, 'date'), '2027-02-01');
        await type(special(el, 'label'), 'Odd day');
        const tries = [
            [['09:02', ''], ['Use a time on a 5-minute mark, such as 7:30 or 7:35.']],
            [['12:00', '10:00'], ['Closing must be after opening.']],
            [['06:00', ''], ["This can't be earlier than the usual 7:00 AM."]],
            [['', '19:00'], ["This can't be later than the usual 6:00 PM."]],
            [['18:00', ''], ['That leaves no open hours. To close for the day, choose "Closed all day".']],
            [['07:00', '18:00'], ['Those are already the usual hours.']],
            [['', '07:00'], ['That leaves no open hours. To close for the day, choose "Closed all day".']]
        ];
        // Each pair given at once, as one change, so the step between them isn't saved.
        const editor = el.shadowRoot.querySelector('c-kvell-special-day-editor');
        for (const [[openTime, closeTime], expected] of tries) {
            editor.dispatchEvent(new CustomEvent('draftchange', { detail: { draft: { ...editor.draft, openTime, closeTime }, clears: ['openTime', 'closeTime', 'change'] } }));
            editor.dispatchEvent(new CustomEvent('finish', { detail: { focus: false } }));
            await flush();
            expect([openTime, closeTime, errors(el).slice(1)]).toEqual([openTime, closeTime, expected]);
        }
        expect(markedWrong(special(el, 'closeTime'))).toBe(true);
        expect(sent()).toEqual([]);
        await type(special(el, 'closeTime'), '');
        await type(special(el, 'openTime'), '17:55');
        expect(sent()).toEqual([]);
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-6 a special day on a day the center is already closed is refused in words: a weekday it never opens, or a date another special day closes', async () => {
        const data = center();
        data.center.specialDays.push({ id: 's-rooms', date: '2027-01-11', label: 'Painting', closed: true, roomIds: ['r-tod', 'r-pre'] });
        data.center.specialDays.push({ id: 's-hours', date: '2027-01-11', label: 'Short', closed: false, closeTime: '15:00', roomIds: [] });
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Weekend');
        await type(special(el, 'date'), '2027-01-09');
        expect(errors(el).slice(1)).toEqual(['The center is already closed on Saturdays.']);
        await click(el, '[data-save="special"]');
        expect(focused(el)).toBe(special(el, 'date'));
        // Closed for the whole center by Thanksgiving already.
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        await type(special(el, 'date'), '2026-11-26');
        expect(errors(el).slice(1)).toEqual(['Thanksgiving already closes the center that day.']);
        // Painting closes both rooms that day: Pre-K alone is already closed, the whole center isn't.
        await type(special(el, 'date'), '2027-01-11');
        expect(errors(el).slice(1)).toEqual(['Painting already closes those rooms that day.']);
        expect(sent()).toEqual([]);
        await tick($(el, '.editor [data-id="r-pre"]'), false);
        expect(sent()).toEqual([]);
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-01-11', label: 'Weekend', closed: true, openTime: null, closeTime: null, roomIds: [] } }]);
        // Changing Thanksgiving itself is not refused by Thanksgiving; an unnamed closing reads plainly.
        const other = center({ openWeekdays: [1, 2, 3, 4, 5, 6] });
        other.center.specialDays.push({ id: 's-blank', date: '2027-01-09', label: ' ', closed: true });
        const second = render(other);
        const sentSecond = tokenedSaves(second, TOKEN);
        await open(second, 'special');
        await click(second, '[data-edit="s-old"]');
        await type(special(second, 'label'), 'Thanksgiving Day');
        await leave(special(second, 'label'));
        expect(sentSecond()).toHaveLength(1);
        await click(second, '.add-special');
        await type(special(second, 'label'), 'Saturday trip');
        await type(special(second, 'date'), '2027-01-09');
        expect(errors(second).slice(1)).toEqual(['Another special day already closes the center that day.']);
    });

    test('SETUP-6 a center with no usual hours set allows any special hours of the day', async () => {
        const el = render(center({ openTime: null, closeTime: undefined }));
        const sent = tokenedSaves(el, TOKEN);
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
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        expect($$(el, '.editor [data-id]').map((c) => c.parentElement.textContent)).toEqual(['Ants', 'Bees', 'Cubs']);
        await type(special(el, 'date'), '2027-03-01');
        await type(special(el, 'label'), 'Early close');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'openTime'), '00:00');
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Those are already the usual hours.']);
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

    test('SETUP-7 SHOW-134 a change is saved once finished; a draft that can\'t be saved stays in its section, said in the list, while another is open and when the records reload', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), ' ');
        await leave(field(el, 'name'));
        expect(sent()).toEqual([]);
        await open(el, 'reasons');
        await type(await reasonBox(el, 0), '');
        await leave($(el, '.reason-input'));
        expect(unsavedTabs(el)).toEqual(['center', 'reasons']);
        el.data = center({ name: 'Reloaded name', absenceReasons: ['Reloaded', 'Vacation', 'Training'] });
        await flush();
        expect([reasonNames(el), $(el, '.reason-input').value]).toEqual([['reason 1', 'Vacation', 'Training'], '']);
        expect($(el, '[role="status"]').textContent).toBe(`${'The list of reasons'} was changed elsewhere. Please check it before saving.`);
        await open(el, 'center');
        expect(field(el, 'name').value).toBe(' ');
        await open(el, 'words');
        expect($(el, '[data-key="room"]').value).toBe('');
        expect(sent()).toEqual([]);
    });

    test('SHOW-134 a draft that can\'t be saved shows its error tied to its field and survives leaving Setup and coming back', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), '');
        await leave(field(el, 'name'));
        const errorId = field(el, 'name').getAttribute('aria-describedby');
        expect($(el, `[id="${errorId}"]`).textContent).toBe('Give the center a name.');
        expect(field(el, 'name').getAttribute('aria-invalid')).toBe('true');
        await open(el, 'special');
        await click(el, '[data-edit="s-mid"]');
        await type(special(el, 'label'), '');
        await leave(special(el, 'label'));
        document.body.removeChild(el);
        // Back on Setup: both drafts are there as they were, their errors said again, nothing sent.
        const back = render();
        const sentBack = tokenedSaves(back, TOKEN);
        await flush();
        expect([field(back, 'name').value, unsavedOf(back, 'center')]).toEqual(['', 'Not saved yet']);
        expect(errors(back)).toEqual(['One thing to fix before saving.', 'Give the center a name.']);
        await open(back, 'special');
        await click(back, '[data-edit="s-mid"]');
        expect([special(back, 'label').value, errors(back)]).toEqual(['', ['One thing to fix before saving.', 'Give it a name, such as Staff training.']]);
        expect([sent(), sentBack()]).toEqual([[], []]);
        // Fixed, it saves.
        await open(back, 'center');
        await type(field(back, 'name'), 'Maple');
        await leave(field(back, 'name'));
        expect(sentBack()[0].record.name).toBe('Maple');
    });

    test('SETUP-7 SHOW-134 a save Salesforce refuses loses nothing: what was typed stays, Not saved yet with Try again, and the status never says Saved', async () => {
        const data = center();
        data.words = { rooms: 'classrooms' };
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        const status = () => $(el, '[role="status"]').textContent;
        const unsaved = () => unsavedTabs(el);
        const unchanged = () => {
            const again = center();
            again.words = { rooms: 'classrooms' };
            return again;
        };
        await type(field(el, 'name'), 'Maple Street');
        await leave(field(el, 'name'));
        // As in Salesforce: a refusal is shown by the frame, the records reload unchanged, then the save is answered.
        await answer(el, unchanged(), { ok: false });
        expect(status()).toBe("The center wasn't saved.");
        expect(field(el, 'name').value).toBe('Maple Street');
        expect(unsaved()).toEqual(['center']);
        expect($(el, '.kv-actions').textContent).toBe('Try againCancelNot saved yet');
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'classroom');
        await leave($(el, '[data-key="room"]'));
        await open(el, 'special');
        await click(el, '[data-remove="s-mid"]');
        await click(el, '[data-confirm="s-mid"]');
        expect(sent()).toHaveLength(3);
        // Records that arrive for another change settle none of them.
        el.data = unchanged();
        el.saved = { token: 'another-screen-1', ok: true, error: null };
        await flush();
        expect(status()).toBe('Saving…');
        // The removal is refused: the day stays.
        await answer(el, unchanged(), { ok: false, which: 2 });
        expect(status()).toBe("Late start wasn't removed.");
        expect($(el, 'tr[data-id="s-mid"]')).not.toBeNull();
        // The words are saved; the refused center keeps the status line from saying "Saved.": it says which wasn't (SETUP-7).
        const wordsSaved = unchanged();
        wordsSaved.words = { rooms: 'classrooms', room: 'classroom' };
        await answer(el, wordsSaved, { which: 1 });
        expect(status()).toBe("The center wasn't saved.");
        expect(unsaved()).toEqual(['center']);
        // Try again sends the center again; once the records hold it, Saved.
        await open(el, 'center');
        await click(el, '[data-action="try-again"]');
        expect(sent()[3].record.name).toBe('Maple Street');
        const all = center({ name: 'Maple Street' });
        all.words = wordsSaved.words;
        await answer(el, all);
        expect(status()).toBe('Saved.');
        expect(unsaved()).toEqual([]);
    });

    test('SETUP-7 a yes whose records don\'t hold the save is not saved; records with no center at all close the screen', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'First');
        await leave(field(el, 'name'));
        await answer(el, center());
        expect([$(el, '[role="status"]').textContent, unsavedOf(el, 'center')]).toEqual(["The center wasn't saved.", 'Not saved yet']);
        expect(field(el, 'name').value).toBe('First');
        await click(el, '[data-action="try-again"]');
        expect(sent()).toHaveLength(2);
        await answer(el, undefined);
        expect($(el, '.setup')).toBeNull();
    });

    test('SETUP-8 headings, labels and choices use the center\'s words', async () => {
        const data = center();
        data.words = { absence: 'time off', reason: 'cause', reasons: 'causes', rooms: 'classes', closedDay: 'snow day' };
        const el = render(data);
        await flush();
        expect(tabsOf.get(el).find((t) => t.key === 'reasons')).toMatchObject({ label: 'Time off causes', short: 'Causes' });
        await open(el, 'reasons');
        expect($(el, '.form h2').textContent).toBe('Time off causes');
        expect($(el, '.intro').textContent).toBe("Time offs already recorded won't change.");
        expect($(el, '.new-reason').closest('.kv-field').querySelector('label').textContent).toBe('New cause');
        expect($(el, '[data-action="add-reason"]').textContent).toBe('Add cause');
        await open(el, 'special');
        expect($$(el, '.days thead th')[3].textContent).toBe('Classes');
        expect($$(el, '.days tbody tr')[2].querySelectorAll('td')[2].textContent).toBe('Snow day');
        await click(el, '.add-special');
        expect($(el, '.editor input[value="closed"]').parentElement.textContent).toBe('Closed all day');
        expect($(el, '.editor fieldset:last-child legend').textContent).toBe('Classes');
        expect($(el, '.editor fieldset:last-child p').textContent).toBe('Leave all unticked for the whole center.');
    });

    test('SETUP-11 hints and errors describe a field rather than name it; an error about a group or no field still takes focus', async () => {
        const el = render();
        const described = (input) => (isKvellField(input) ? descriptionOf(input) : (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
            .map((id) => $(el, `[id="${id}"]`).textContent));
        const zoneLabel = $$(el, 'label[for]').find((l) => l.htmlFor === field(el, 'timeZone').id);
        expect([zoneLabel.textContent, zoneLabel.htmlFor === field(el, 'timeZone').id]).toEqual(['Time zone (required)', true]);
        expect(described(field(el, 'timeZone'))).toEqual([]);
        expect(field(el, 'name').getAttribute('aria-describedby')).toBeNull();
        await type(field(el, 'name'), '');
        for (const d of $$(el, '[data-day]')) await tick(d, false);
        expect(described(field(el, 'name'))).toEqual(['Give the center a name.']);
        expect($$(el, 'label[for]').find((l) => l.htmlFor === field(el, 'name').id).textContent).toBe('Name (required)');
        const first = $(el, '[data-day="1"]');
        expect([first.dataset.invalid, described(first)]).toEqual(['true', ['Choose at least one day the center is open.']]);
        expect($(el, '[data-day="2"]').dataset.invalid).toBeUndefined();
        expect($(el, 'legend').textContent).toBe('Open on (required)');
        await type(field(el, 'name'), 'Maple');
        await click(el, '[data-save="center"]');
        expect(focused(el)).toBe(first);
        await open(el, 'words');
        expect(described($(el, '[data-key="float"]'))).toEqual(['A teacher who moves between rooms']);
        expect(described($(el, '[data-key="room"]'))).toEqual([]);
        await type($(el, '[data-key="room"]'), 'r'.repeat(41));
        await type($(el, '[data-key="float"]'), 'f'.repeat(41));
        await leave($(el, '[data-key="float"]'));
        expect(described($(el, '[data-key="room"]'))).toEqual(["Changed from Kvell's word", 'Use 40 characters or fewer.']);
        expect(described($(el, '[data-key="float"]'))).toEqual(["Changed from Kvell's word", 'A teacher who moves between rooms', 'Use 40 characters or fewer.']);
        await open(el, 'reasons');
        await type(await reasonBox(el, 0), '');
        await leave($(el, '.reason-input'));
        expect(described($(el, '.reason-input'))).toEqual(['Name this reason or remove it.']);
        await click(el, '[data-action="add-reason"]');
        expect(described($(el, '.new-reason'))).toEqual(['Type a reason to add.']);
        expect((await reasonBox(el, 1)).getAttribute('aria-describedby')).toBeNull();
        await open(el, 'special');
        await click(el, '.add-special');
        await tick($(el, '.editor input[value="hours"]'), true);
        expect([described(special(el, 'openTime')), special(el, 'openTime').placeholder]).toEqual([[], '7:00 AM']);
        await click(el, '[data-save="special"]');
        // The answer is about the whole group of radios: the group carries the error, and every radio is marked.
        const hours = $(el, '.editor input[value="hours"]');
        const closed = $(el, '.editor input[value="closed"]');
        expect(described(hours.closest('fieldset'))).toEqual(['Choose closed all day, or an opening or closing time.']);
        expect([closed.getAttribute('aria-invalid'), hours.getAttribute('aria-invalid')]).toEqual(['true', 'true']);
        expect([closed.getAttribute('aria-describedby'), hours.getAttribute('aria-describedby')]).toEqual([null, null]);
        expect(described(special(el, 'date'))).toEqual(['Choose a date.']);
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Odd');
        await type(special(el, 'openTime'), '06:00');
        expect(described(special(el, 'openTime'))).toEqual(["This can't be earlier than the usual 7:00 AM."]);
        // An error about no one field: focus lands on the message itself.
        const blank = render({ rooms: [] });
        await open(blank, 'words');
        await type($(blank, '[data-key="room"]'), 'class');
        await click(blank, '[data-save="words"]');
        expect(blank.shadowRoot.activeElement).toBe($(blank, '.focus-error'));
        expect(blank.shadowRoot.activeElement.textContent).toBe("Save the center's details first.");
    });

    test('SETUP-11 a field\'s error goes as soon as that field changes; the other errors stay until the change is finished', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        // The center: opening and closing times are judged together, so they clear together.
        await type(field(el, 'name'), ' ');
        for (const d of $$(el, '[data-day]')) await tick(d, false);
        await type(field(el, 'openTime'), '18:00');
        await type(field(el, 'closeTime'), '07:00');
        expect(errors(el)).toEqual(['3 things to fix before saving.', 'Give the center a name.', 'Closing must be after opening.', 'Choose at least one day the center is open.']);
        // Typed in, a box's error goes at once, before it is finished.
        await typeInto(field(el, 'openTime'), '07:00', { how: 'input' });
        await type(field(el, 'name'), 'Maple');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Closing must be after opening.', 'Choose at least one day the center is open.']);
        await tick($(el, '[data-day="1"]'), true);
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Closing must be after opening.']);
        await type(field(el, 'openTime'), '07:00');
        await type(field(el, 'closeTime'), '18:00');
        expect(errors(el)).toEqual([]);
        expect(sent()).toHaveLength(1);
        // Words.
        await open(el, 'words');
        await type($(el, '[data-key="nap"]'), 'x'.repeat(41));
        await type($(el, '[data-key="room"]'), 'y'.repeat(41));
        await leave($(el, '[data-key="room"]'));
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Use 40 characters or fewer.', 'Use 40 characters or fewer.']);
        await type($(el, '[data-key="nap"]'), 'rest');
        expect([$(el, '[data-key="nap"]').getAttribute('aria-invalid'), $(el, '[data-key="room"]').getAttribute('aria-invalid')]).toEqual([null, 'true']);
        // A special day: a time clears both times and what the day changes; the rooms clear on a tick.
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-02-01');
        await tick($(el, '.editor input[value="hours"]'), true);
        expect(errors(el)).toEqual([
            '2 things to fix before saving.',
            'Give it a name, such as Staff training.',
            'Choose closed all day, or an opening or closing time.'
        ]);
        await type(special(el, 'closeTime'), '13:00');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Give it a name, such as Staff training.']);
    });

    test('SETUP-11 a special day\'s rooms error goes once a room is ticked or unticked', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-old', name: 'Old room', displayOrder: 9, active: false }];
        data.center.specialDays[1].roomIds = ['r-pre', 'r-old'];
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Old room is no longer in use: untick it to save.']);
        await tick($(el, '.editor [data-id="r-old"]'), false);
        expect(errors(el)).toEqual([]);
        expect(sent()[0].record.roomIds).toEqual(['r-pre']);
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
        await click(el, '[data-action="close-special"]');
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
    test('SETUP-6 a special day naming a room no longer in use is refused in words, on the rooms, until it is unticked', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-old', name: 'Old room', displayOrder: 9, active: false }];
        data.center.specialDays[1].roomIds = ['r-pre', 'r-old', 'r-gone'];
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Old room, (no name) are no longer in use: untick them to save.']);
        const boxes = $$(el, '.editor [data-id]');
        expect(boxes.map((b) => b.getAttribute('aria-invalid'))).toEqual(['true', null, null, null]);
        expect($(el, `[id="${boxes[0].getAttribute('aria-describedby')}"]`).textContent).toBe('Old room, (no name) are no longer in use: untick them to save.');
        expect(focused(el)).toBe(boxes[0]);
        await tick($(el, '.editor [data-id="r-gone"]'), false);
        expect(errors(el).slice(1)).toEqual(['Old room is no longer in use: untick it to save.']);
        expect(sent()).toEqual([]);
        await tick($(el, '.editor [data-id="r-old"]'), false);
        expect(sent()[0].record.roomIds).toEqual(['r-pre']);
        expect($(el, '.editor [data-id="r-tod"]').getAttribute('aria-invalid')).toBeNull();
    });

    test('SETUP-6 rooms closed by two other special days between them are already closed; a room neither closes is not', async () => {
        const data = center();
        data.center.specialDays.push({ id: 's-a', date: '2027-01-11', label: 'Painting', closed: true, roomIds: ['r-tod'] });
        data.center.specialDays.push({ id: 's-b', date: '2027-01-11', label: 'Floors', closed: true, roomIds: ['r-pre'] });
        data.center.specialDays.push({ id: 's-c', date: '2027-01-12', label: 'Painting', closed: true, roomIds: ['r-tod'] });
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-11');
        await type(special(el, 'label'), 'Both rooms');
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Painting and Floors already close those rooms that day.']);
        await tick($(el, '.editor [data-id="r-pre"]'), false);
        await click(el, '[data-save="special"]');
        expect(errors(el).slice(1)).toEqual(['Painting already closes those rooms that day.']);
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
        const sent = tokenedSaves(el, TOKEN);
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
        const whole = "Early close already shortens the center's hours that day at least as much.";
        expect(await hours('', '13:00')).toEqual([whole]);
        expect(await hours('', '15:00')).toEqual([whole]);
        // Said with what the day changes (SETUP-11): on its group, its radio buttons all marked.
        expect($$(el, '.editor input[name="change"]').map((r) => r.getAttribute('aria-invalid'))).toEqual(['true', 'true']);
        // Pre-K: Staff training (its own) and Early close (the whole center) both close it by 1:00 PM.
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        expect(await hours('', '13:00')).toEqual(['Staff training and Early close already shorten the hours of those rooms that day at least as much.']);
        // Toddlers alone is shortened by Early close too.
        await tick($(el, '.editor [data-id="r-pre"]'), false);
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        expect(await hours('', '12:00')).toEqual([]);
        expect(sent()).toHaveLength(1);
        expect(sent()[0].record).toMatchObject({ date: '2026-12-18', closeTime: '12:00', roomIds: ['r-tod'] });

        // Painting closes Toddlers and Short opens at 8:00 and closes at 3:00 PM for everyone.
        const second = render(data);
        const sentSecond = tokenedSaves(second, TOKEN);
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
        expect(await tryHours('08:00', '15:00')).toEqual(['Painting and Short already close or shorten the hours of those rooms that day at least as much.']);
        expect(await tryHours('08:30', '')).toEqual([]);
        expect(sentSecond()).toHaveLength(1);
    });

    test('SETUP-7 SHOW-134 a new special day sent, its editor closed before the answer: Add special day brings it back as sent, so it is never sent twice', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Snow');
        await type(special(el, 'date'), '2026-12-18');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        await click(el, '.add-special');
        expect([special(el, 'label').value, $(el, '[role="status"]').textContent]).toEqual(['Snow', 'Saving…']);
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        // Refused, the answer is said in the editor it came back to, what was typed kept; its press sends it again.
        await answer(el, center(), { ok: false });
        expect($(el, '[role="status"]').textContent).toBe("Snow wasn't saved.");
        expect(special(el, 'label').value).toBe('Snow');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(2);
    });

    test('SETUP-7 SHOW-134 a special day\'s editor closed while its save waits: the answer still says "Saved.", or keeps what was typed to open again', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Snow');
        await type(special(el, 'date'), '2026-12-18');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        const made = center();
        made.center.specialDays.push({ id: 's-snow2', date: '2026-12-18', label: 'Snow', closed: true, roomIds: [] });
        await answer(el, made);
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        // Refused after Close: said, and Add brings back what was typed.
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Ice');
        await type(special(el, 'date'), '2026-12-21');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(2);
        await click(el, '[data-action="close-special"]');
        await answer(el, made, { ok: false });
        expect($(el, '[role="status"]').textContent).toBe("Ice wasn't saved. Open it again to finish.");
        await click(el, '.add-special');
        expect(special(el, 'label').value).toBe('Ice');
        // Back still refused: nothing is sent until it is edited or its press, Add special day.
        expect(sent()).toHaveLength(2);
        await click(el, '[data-action="add-special-day"]');
        expect(sent()).toHaveLength(3);
    });

    test('SETUP-7 SHOW-134 one save at a time: a new center is made once, changes finished meanwhile going once it is answered', async () => {
        const el = render({ rooms: [] });
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Hill House');
        await type(field(el, 'openTime'), '08:00');
        await type(field(el, 'closeTime'), '17:00');
        await choose(field(el, 'timeZone'), 'America/Denver');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { name: 'Hill House', openTime: '08:00', closeTime: '17:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/Denver' } }]);
        await click(el, '[data-save="center"]');
        await tick($(el, '[data-day="5"]'), false);
        expect(sent()).toHaveLength(1);
        // Refused: the records come back without it; what was typed stays, and Try again sends it, still new.
        await answer(el, { rooms: [] }, { ok: false });
        expect($(el, '[role="status"]').textContent).toBe("The center wasn't saved.");
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="try-again"]');
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).not.toHaveProperty('id');
        expect(sent()[1].record.openWeekdays).toEqual([1, 2, 3, 4]);
    });

    test('SETUP-7 a new special day is sent once; typed in while saving, it becomes the saved day, and the next change changes it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Snow');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'closeTime'), '12:00');
        expect(sent()).toEqual([]);
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        await type(special(el, 'label'), 'Snow day');
        await leave(special(el, 'label'));
        expect(sent()).toHaveLength(1);
        const saved = center();
        saved.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: false, openTime: null, closeTime: '12:00', roomIds: [] });
        await answer(el, saved);
        expect($(el, '.editor h3').textContent).toBe('Change Snow');
        expect(special(el, 'label').value).toBe('Snow day');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'specialDay', record: {
            id: 's-snow', date: '2027-01-04', label: 'Snow day', closed: false, openTime: null, closeTime: '12:00', roomIds: [] } });
    });

    test('SETUP-7 a special day made but one of its rooms refused: the editor takes on the day made, so Try again fixes it, not doubles it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        await type(special(el, 'label'), 'Trip');
        await type(special(el, 'date'), '2027-01-04');
        await click(el, '[data-save="special"]');
        // Salesforce made the day but refused its room: the records hold a whole-center closing.
        const part = center();
        part.center.specialDays.push({ id: 's-trip', date: '2027-01-04', label: 'Trip', closed: true, roomIds: [] });
        await answer(el, part, { ok: false });
        expect($(el, '[role="status"]').textContent).toBe("Trip wasn't saved.");
        expect($(el, '.editor h3').textContent).toBe('Change Trip');
        expect($(el, 'tr[data-id="s-trip"]').className).toBe('kv-selected');
        await click(el, '[data-action="try-again"]');
        expect(sent()[1].record).toEqual({ id: 's-trip', date: '2027-01-04', label: 'Trip', closed: true, openTime: null, closeTime: null, roomIds: ['r-tod'] });
    });

    test('SETUP-7 a refused save of an existing day keeps what was typed; one of an editor since closed changes no editor', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'closeTime'), '12:00');
        await answer(el, center(), { ok: false });
        expect($(el, '.editor h3').textContent).toBe('Change Staff training');
        expect(special(el, 'closeTime').value).toBe('12:00');
        await click(el, '[data-action="cancel"]');
        expect(special(el, 'closeTime').value).toBe('13:00');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Trip');
        await type(special(el, 'date'), '2027-01-04');
        await click(el, '[data-save="special"]');
        await click(el, '[data-action="close-special"]');
        await click(el, '[data-edit="s-old"]');
        const part = center();
        part.center.specialDays.push({ id: 's-trip', date: '2027-01-04', label: 'Trip', closed: true, roomIds: ['r-tod'] });
        await answer(el, part, { ok: false });
        expect($(el, '.editor h3').textContent).toBe('Change Thanksgiving');
        expect(sent()).toHaveLength(2);
    });

    test('SETUP-7 the status says Saved only when no save waits and no refused one is still held, whichever answer came last', async () => {
        const el = render();
        tokenedSaves(el, TOKEN);
        const status = () => $(el, '[role="status"]').textContent;
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'closeTime'), '12:00');
        await answer(el, center(), { ok: false });
        expect(status()).toBe("Staff training wasn't saved.");
        // A words save answered yes while the refused day is still held: still not saved, and which.
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'classroom');
        await leave($(el, '[data-key="room"]'));
        const withWords = center();
        withWords.words = { room: 'classroom' };
        await answer(el, withWords);
        expect(status()).toBe("Staff training wasn't saved.");
        // The day's change dropped, a center save waiting: a words yes says nothing yet.
        await open(el, 'special');
        await click(el, '[data-action="cancel"]');
        await open(el, 'center');
        await type(field(el, 'name'), 'Maple Street');
        await leave(field(el, 'name'));
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'room box');
        await leave($(el, '[data-key="room"]'));
        const both = center({ name: 'Maple Street' });
        both.words = { room: 'room box' };
        await answer(el, both);
        expect(status()).toBe('Saving…');
        await answer(el, both, { which: -2 });
        expect(status()).toBe('Saved.');
    });

    test('SETUP-7 a reload for an earlier save settles no later one: a new special day waiting its answer stays saving, so it is never sent twice', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Maple Street');
        await leave(field(el, 'name'));
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Snow');
        await type(special(el, 'date'), '2027-01-04');
        await click(el, '[data-save="special"]');
        // The center's save and its reload are done first; the special day hasn't been made yet.
        await answer(el, center({ name: 'Maple Street' }), { which: 0 });
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        await tick($(el, '.editor [data-id="r-pre"]'), true);
        expect(sent()).toHaveLength(2);
        // Then its own answer comes, with the day made; the room ticked meanwhile goes to that day.
        const made = center({ name: 'Maple Street' });
        made.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, roomIds: [] });
        await answer(el, made, { which: 1 });
        expect(sent()[2].record).toMatchObject({ id: 's-snow', roomIds: ['r-pre'] });
        expect(unsavedOf(el, 'center')).toBeNull();
    });

    test('SETUP-7 a refused special day, its editor then closed or the day removed, waits for nothing: no later records settle it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        const status = () => $(el, '[role="status"]').textContent;
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Snow');
        await type(special(el, 'date'), '2027-01-04');
        await click(el, '[data-save="special"]');
        await answer(el, center(), { ok: false });
        await click(el, '[data-action="cancel"]');
        expect($(el, '.editor')).toBeNull();
        // Records that hold such a day later, made elsewhere, are just records: nothing says Saved.
        const later = center();
        later.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, roomIds: [] });
        el.data = later;
        await flush();
        expect(status()).toBe('Changes discarded.');
        // The same for a changed day refused, then removed.
        await click(el, '[data-edit="s-mid"]');
        await type(special(el, 'label'), 'Later start');
        await leave(special(el, 'label'));
        await answer(el, later, { ok: false });
        await click(el, '[data-remove="s-mid"]');
        await click(el, '[data-confirm="s-mid"]');
        expect($(el, '.editor')).toBeNull();
        expect(sent().map((c) => c.type)).toEqual(['saveRecord', 'saveRecord', 'removeRecord']);
        // An answer to no save of this screen changes nothing.
        el.saved = { token: 'setup-unknown', ok: true, error: null };
        await flush();
        expect(status()).toBe('Saving…');
        expect(el.saved.token).toBe('setup-unknown');
    });

    test('SETUP-13 a special day planned beyond the dates held is listed, checked and saved once: Saved, never a second day', async () => {
        const data = center();
        data.range = { from: '2026-12-01', to: '2027-01-07' };
        // The loader holds every special day, whatever its date.
        data.center.specialDays.push({ id: 's-break', date: '2027-02-15', label: 'Winter break', closed: true, roomIds: [] });
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        expect($$(el, '.days tbody tr').map((r) => r.dataset.id)).toEqual(['s-break', 's-new', 's-mid', 's-old']);
        // A date in another year says its year (U11).
        expect($(el, '.days tbody tr[data-id="s-break"] td').textContent).toBe('Mon, Feb 15, 2027');
        // Checked against the special days beyond the dates held too (D51).
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Snow');
        await type(special(el, 'date'), '2027-02-15');
        expect(errors(el)).toContain('Winter break already closes the center that day.');
        await type(special(el, 'date'), '2027-03-01');
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-03-01', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] } }]);
        const saved = center();
        saved.range = data.range;
        saved.center.specialDays.push(data.center.specialDays[3], { id: 's-snow', date: '2027-03-01', label: 'Snow', closed: true, roomIds: [] });
        await answer(el, saved);
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect($(el, 'tr[data-id="s-snow"]')).not.toBeNull();
        // Changed later, it is changed by its id, not made again.
        await type(special(el, 'label'), 'Snow day');
        await leave(special(el, 'label'));
        expect(sent()[1].record).toMatchObject({ id: 's-snow', label: 'Snow day' });
        expect(sent()).toHaveLength(2);
    });

    test('SETUP-13 a special day dated before the first date held saves like any other', async () => {
        const data = center();
        data.range = { from: '2026-12-01', to: '2027-01-07' };
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2026-11-30');
        await type(special(el, 'label'), 'Old');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-7 SHOW-134 Escape closes the special day editor; a draft that can\'t be saved yet is kept for when it is opened again', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        const escape = () => special(el, 'label').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await type(special(el, 'label'), 'Staff');
        escape();
        await flush();
        expect([$(el, '.editor'), sent()]).toEqual([null, []]);
        expect(unsavedOf(el, 'special')).toBeNull();
        await click(el, '.add-special');
        expect(special(el, 'label').value).toBe('Staff');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Choose a date.']);
        await click(el, '[data-action="cancel"]');
        expect($(el, '.editor')).toBeNull();
        await click(el, '.add-special');
        expect(special(el, 'label').value).toBe('');
    });

    test('SETUP-7 a new reason typed and cleared again changes nothing; a list that can\'t be saved stays Not saved yet', async () => {
        const el = render();
        await open(el, 'reasons');
        await type($(el, '.new-reason'), 'Jury duty');
        await type($(el, '.new-reason'), '');
        expect(unsavedOf(el, 'reasons')).toBeNull();
        await type(await reasonBox(el, 0), 'Vacation');
        await leave($(el, '.reason-input'));
        expect(unsavedOf(el, 'reasons')).toBe('Not saved yet');
    });

    test('SETUP-11 moving a reason keeps focus on that reason and says where it went', async () => {
        const { el, host } = hosted();
        await open(el, 'reasons');
        await reasonBox(el, 2);
        await click(el, '[data-key="reason-2"][data-by="-1"]');
        expect($(el, '[role="status"]').textContent).toBe('Training is now number 2 of 3.');
        expect([focused(el).dataset.key, focused(el).dataset.by]).toEqual(['reason-1', '-1']);
        await host.answer();
        // At the top its Move up turns off, so focus goes to its name.
        await click(el, '[data-key="reason-1"][data-by="-1"]');
        expect($(el, '[role="status"]').textContent).toBe('Training is now number 1 of 3.');
        expect(focused(el)).toBe($(el, '.reason-input[data-key="reason-0"]'));
        await click(el, '[data-key="reason-0"][data-by="1"]');
        expect([focused(el).dataset.key, focused(el).dataset.by]).toEqual(['reason-1', '1']);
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
        expect($(el, '[data-key="room"]').getAttribute('aria-describedby')).toBe(changed('room').id);
        // Kvell's own word typed back, or a blank, is not a change.
        expect([changed('nap'), changed('teacher')]).toEqual([null, null]);
        // SHOW-2: a plural box left blank says the plural the screens will use, made from the renamed
        // singular; it stays blank and unmarked, so nothing more is saved.
        const hint = (key) => $(el, `[data-key="${key}"]`).closest('.word').querySelector('span.kv-label').textContent;
        expect(hint('rooms')).toBe('More than one. Shown as "classrooms"');
        expect([changed('rooms'), $(el, '[data-key="rooms"]').value]).toEqual([null, '']);
        expect(hint('teachers')).toBe('More than one');
        await type($(el, '[data-key="room"]'), 'class');
        expect(hint('rooms')).toBe('More than one. Shown as "classes"');
        await type($(el, '[data-key="room"]'), 'classroom');
        await type($(el, '[data-key="rooms"]'), 'classrooms');
        expect($(el, '[data-key="rooms"]').getAttribute('aria-describedby').split(' ').map((id) => $(el, `[id="${id}"]`).textContent)).toEqual(["Changed from Kvell's word", 'More than one']);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSetup.css'), 'utf8');
        expect(css).toMatch(/\.words \{[^}]*align-items: start;/);
        expect(css).toMatch(/\.word \{[^}]*align-content: start;/);
    });

    test('SETUP-3 Use Kvell\'s words is a quiet action that asks first; Keep or Escape keeps the words, back on the button', async () => {
        const data = center();
        data.words = { room: 'classroom', rooms: 'classrooms' };
        const el = render(data);
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'words');
        const reset = $(el, '[data-action="default-words"]');
        // U22: a quiet text action, never the outlined button in the header where Add sits on other screens.
        expect([reset.className, reset.closest('.kv-actions') !== null, reset.closest('.kv-panel-head'), reset.getAttribute('aria-expanded')])
            .toEqual(['kv-button kv-button_text kv-focus', true, null, 'false']);
        await click(el, '[data-action="default-words"]');
        expect([$(el, '.confirm p').textContent, $(el, '[data-action="default-words"]').getAttribute('aria-expanded')])
            .toEqual(["Replace your 2 words with Kvell's?", 'true']);
        await click(el, '[data-action="default-words"]');
        await click(el, '[data-action="defaults-keep"]');
        expect([$(el, '.confirm'), $(el, '[data-key="room"]').value, focused(el).dataset.action]).toEqual([null, 'classroom', 'default-words']);
        await click(el, '[data-action="default-words"]');
        $(el, '.confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        await flush();
        expect($(el, '.confirm')).not.toBeNull();
        $(el, '.confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.confirm'), $(el, '[data-key="room"]').value, focused(el).dataset.action, sent()]).toEqual([null, 'classroom', 'default-words', []]);
    });

    test('SETUP-11 SHOW-134 no section has a Save to press; Add special day is the main button until its editor opens (SHOW-742)', async () => {
        const el = render();
        expect($$(el, '[data-save]')).toEqual([]);
        for (const section of ['words', 'reasons', 'channels']) {
            await open(el, section);
            expect([section, $$(el, '[data-save]')]).toEqual([section, []]);
        }
        await open(el, 'special');
        expect($(el, '.add-special').className).toBe('kv-button kv-focus add-special');
        await click(el, '.add-special');
        expect($(el, '.add-special').classList.contains('kv-button_secondary')).toBe(true);
        expect([$$(el, '[data-save]'), $(el, '[data-action="close-special"]').textContent]).toEqual([[], 'Close']);
    });
});

describe('setup after the round 2 review', () => {
    test('SETUP-7 SHOW-134 a section holding changes that can\'t be saved says so beside Cancel, which puts back what is saved, sending nothing', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'reasons');
        const actions = () => $(el, '.kv-actions').textContent;
        expect(actions()).toBe('');
        await type(await reasonBox(el, 0), '');
        await leave($(el, '.reason-input'));
        expect(actions()).toBe('CancelNot saved yet');
        await click(el, '[data-action="cancel-section"]');
        expect([reasonNames(el), $(el, '.reason-input').value]).toEqual([['Sick', 'Vacation', 'Training'], 'Sick']);
        expect([actions(), $(el, '.status').textContent, focused(el).dataset.heading]).toEqual(['', 'Changes discarded.', '']);
        expect(unsavedOf(el, 'reasons')).toBeNull();
        // The center and the words: the same.
        await open(el, 'center');
        await type(field(el, 'name'), '');
        await leave(field(el, 'name'));
        await click(el, '[data-action="cancel-section"]');
        expect(field(el, 'name').value).toBe('Maple Street Early Learning');
        await open(el, 'words');
        await type($(el, '[data-key="room"]'), 'r'.repeat(41));
        await leave($(el, '[data-key="room"]'));
        await click(el, '[data-action="cancel-section"]');
        expect($(el, '[data-key="room"]').value).toBe('');
        expect(sent()).toEqual([]);
    });

    test('SETUP-1 SETUP-11 U16 required fields say so in their label and to screen readers; Remove is a quiet text button, and every Add has no article', async () => {
        const el = render();
        expect(required(el).map((i) => i.dataset.field)).toEqual(['name', 'openTime', 'closeTime', 'timeZone']);
        expect($(el, 'legend').textContent).toBe('Open on (required)');
        await open(el, 'reasons');
        await reasonBox(el, 0);
        expect($(el, '[data-remove-reason]').className).toBe('kv-button kv-button_text kv-focus');
        expect($(el, '[data-action="add-reason"]').textContent).toBe('Add reason');
        await open(el, 'special');
        expect($(el, '.add-special').textContent).toBe('Add special day');
        await click(el, '.add-special');
        expect(required(el, '.editor ').map((i) => i.dataset.special)).toEqual(['date', 'label']);
        // U16: each section is headed as every card is, its name at the card-title size, under the page title.
        expect([$(el, '.kv-list-head h2').className, el.shadowRoot.querySelector('.kv-panel-title')]).toEqual(['kv-title', null]);
    });

    test('SHOW-171 a section\'s form sits 16px in from its card\'s edges, as every card\'s words do', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSetup.css'), 'utf8');
        expect(css).toMatch(/\n\.form \{[^}]*padding: var\(--kv-space-4\);/);
        expect(css).not.toMatch(/\n\.form \{[^}]*--kv-space-5/);
    });

    test('SETUP-1 SHOW-760 SHOW-761 D226 no list of sections or heading card of its own: the section is the page, the shared side panel beside it only while a thing is chosen; long inputs stop at the wide field width', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSetup.css'), 'utf8');
        const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSetup.html'), 'utf8');
        // The sections are tabs in the frame's top bar (kvellApp); none drawn here, no heading card.
        expect([/class="sections|data-section=|<c-kvell-heading|slot="head"/.test(html), /\.sections?\b|\.section-/.test(css)]).toEqual([false, false]);
        // The shared layout and side panel (kv-split, kv-side, kv-panel), never a copy of its own.
        expect(html).toMatch(/<div lwc:if=\{hasPanel\} class="kv-side">\s*<aside class="side kv-panel kv-panel-open"/);
        expect(html).toMatch(/class="history kv-main"/);
        expect(css).not.toMatch(/\.setup > |position: sticky|\.setup \{[^}]*grid|@media/);
        expect(css).toMatch(/\.wide \.kv-input,\s*\.wide \.kv-select \{\s*max-width: var\(--kv-field-wide\);/);
    });

    test('SETUP-12 SHOW-762 Messages: the center\'s ways to send and its default; Outlook, Vonage and Teams are listed as not set up yet', async () => {
        const { el, host } = hosted(center({ channels: ['email'], defaultChannel: 'email' }));
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'channels');
        expect($(el, '.channels-form h2').textContent).toBe('How messages go to teachers');
        const boxes = () => $$(el, '[data-channel]');
        expect(boxes().map((b) => [b.dataset.channel, b.checked, b.disabled])).toEqual([
            ['email', true, false], ['copy', false, false], ['outlook', false, true], ['vonage', false, true], ['teams', false, true]
        ]);
        // SHOW-762: the ways on one row of choices, one hint under them saying which aren't set up yet.
        expect([boxes()[0].closest('.kv-choices') === boxes()[4].closest('.kv-choices'), $(el, '#channels-hint, [id^="channels-hint"]').textContent])
            .toEqual([true, "Email is sent through Salesforce, which has a daily limit. With Copy, you copy the text and send it yourself. Outlook, Vonage and Microsoft Teams aren't set up yet."]);
        expect($$(el, '[data-field="defaultChannel"] option').map((o) => [o.value, o.textContent, o.selected])).toEqual([['email', 'Email', true]]);
        await tick(boxes()[1], true);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', channels: ['email', 'copy'], defaultChannel: 'email', draftsOff: false, tellRoom: false } }]);
        await host.answer();
        await choose(field(el, 'defaultChannel'), 'copy');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', channels: ['email', 'copy'], defaultChannel: 'copy', draftsOff: false, tellRoom: false } });
        // Saved only once the records hold it.
        await host.answer();
        expect(host.data().center).toMatchObject({ channels: ['email', 'copy'], defaultChannel: 'copy' });
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
    });

    test('MSG-61 Messages offers whether Kvell drafts a message when a teacher\'s day changes: on by default, unticked saved as drafts off', async () => {
        const { el, host } = hosted(center({ channels: ['email'], defaultChannel: 'email' }));
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'channels');
        const drafts = () => $(el, '[data-field="drafts"]');
        expect([drafts().checked, drafts().closest('label').textContent.trim(), drafts().closest('.kv-field').querySelector('.kv-label').textContent]).toEqual([
            true, "Draft a message when a teacher's day changes", 'Turned off, Kvell starts no new messages; any already waiting are kept up to date, and you can still write one yourself.'
        ]);
        await tick(drafts(), false);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', channels: ['email'], defaultChannel: 'email', draftsOff: true, tellRoom: false } }]);
        await host.answer();
        expect([host.data().center.draftsOff, drafts().checked]).toEqual([true, false]);
        await tick(drafts(), true);
        expect(sent()[1].record.draftsOff).toBe(false);
    });

    test('MSG-61 a center with no way to send yet can still turn drafting off', async () => {
        const { el } = hosted(center({ channels: [], defaultChannel: null }));
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'channels');
        await tick($(el, '[data-field="drafts"]'), false);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', draftsOff: true, tellRoom: false } }]);
    });

    test('MSG-500 Messages offers telling a room\'s other teachers about a cover: off by default, ticked saved as on, unticked off again', async () => {
        const { el, host } = hosted(center({ channels: ['email'], defaultChannel: 'email' }));
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'channels');
        const room = () => $(el, '[data-field="tellRoom"]');
        expect([room().checked, room().closest('label').textContent.trim(), room().closest('.kv-field').querySelector('.kv-label').textContent]).toEqual([
            false, "Tell a room's other teachers about a cover",
            'Turned on, a cover also drafts a message to the other teachers in that room that day, saying who will be there and when, never why. It needs drafting turned on.'
        ]);
        await tick(room(), true);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', channels: ['email'], defaultChannel: 'email', draftsOff: false, tellRoom: true } }]);
        await host.answer();
        expect([host.data().center.tellRoom, room().checked]).toEqual([true, true]);
        await tick(room(), false);
        expect(sent()[1].record.tellRoom).toBe(false);
    });

    test('MSG-500 a center with no way to send yet can still turn it on', async () => {
        const { el } = hosted(center({ channels: [], defaultChannel: null }));
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'channels');
        await tick($(el, '[data-field="tellRoom"]'), true);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', draftsOff: false, tellRoom: true } }]);
    });

    test('SETUP-12 no way ticked, or a default not among them, is refused in words; one way left becomes the default', async () => {
        const { el, host } = hosted(center({ channels: ['email', 'copy'], defaultChannel: 'email', words: undefined }));
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'channels');
        const boxes = () => $$(el, '[data-channel]');
        await tick(boxes()[0], false);
        expect($$(el, '[data-field="defaultChannel"] option').map((o) => [o.value, o.selected])).toEqual([['copy', true]]);
        await host.answer();
        await tick(boxes()[1], false);
        expect($$(el, '[data-field="defaultChannel"] option').map((o) => o.textContent)).toEqual(['Choose a way above first']);
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Choose at least one way to send messages.']);
        // SHOW-762: the ways are one row of choices with one hint under them, read with the error.
        expect($(el, '.channels-form fieldset').getAttribute('aria-describedby').split(' ').map((id) => id.replace(/-\d+$/, ''))).toEqual(['channels-hint', 'channels-error']);
        await click(el, '[data-action="cancel-section"]');
        expect(boxes().map((b) => b.checked)).toEqual([false, true, false, false, false]);
        expect(sent()).toHaveLength(1);
        const unset = render(center({ channels: ['email', 'copy'], defaultChannel: null }));
        const unsetSent = tokenedSaves(unset, TOKEN);
        await open(unset, 'channels');
        expect($$(unset, '[data-field="defaultChannel"] option').map((o) => o.textContent)).toEqual(['Choose one', 'Email', 'Copy']);
        await click(unset, '[data-save="channels"]');
        expect(errors(unset)).toEqual(['One thing to fix before saving.', 'Choose one of the ways ticked above.']);
        expect(unsetSent()).toEqual([]);
        const none = render({ rooms: [] });
        const noneSent = tokenedSaves(none, TOKEN);
        await open(none, 'channels');
        await tick(none.shadowRoot.querySelector('[data-channel="copy"]'), true);
        expect(noneSent()).toEqual([]);
        expect(none.shadowRoot.querySelector('.focus-error').textContent).toBe("Save the center's details first.");
    });
});

describe('SHOW-35 only an import still saving holds the frame', () => {
    test('SHOW-35 changes typed in a section, or a special day open, never hold it; the import still saving does', async () => {
        const el = render();
        expect(el.isStillSaving()).toBe(false);
        await type($(el, '[data-field="name"]'), '');
        await open(el, 'special');
        await click(el, '.add-special');
        expect(el.isStillSaving()).toBe(false);
        $(el, 'c-kvell-import').isStillSaving = () => true;
        expect(el.isStillSaving()).toBe(true);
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
        expect(link.textContent).toBe("Set up the school year on the Calendar");
        link.click();
        expect(go.mock.calls[0][0].detail).toEqual({ screen: 'calendar' });
    });
});

describe('SETUP-64 Import from a spreadsheet is one of Setup\'s sections', () => {
    test('SETUP-64 it shows the import, keeps it while another section is open, passes its saves on, and only an import still saving holds the frame', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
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
        expect(el.isStillSaving()).toBe(false);
    });
});

describe('SHOW-134 review: nothing queued is lost, nothing old written back, new days by press', () => {
    test('SETUP-7 SHOW-134 a change finished while a special day\'s save waits is not lost by Close: it is sent once that save is answered', async () => {
        const { el, host } = hosted();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'label'), 'Staff day');
        await leave(special(el, 'label'));
        expect(sent()).toHaveLength(1);
        await type(special(el, 'label'), 'Staff day two');
        await leave(special(el, 'label'));
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        await host.answer();
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 's-new', label: 'Staff day two' });
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        await host.answer();
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect(host.data().center.specialDays.find((d) => d.id === 's-new').label).toBe('Staff day two');
    });

    test('SETUP-7 SHOW-134 refused: a blur sends nothing again; Try again does, with what the records now hold in the fields not typed (D93)', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Maple Street');
        await leave(field(el, 'name'));
        expect(sent()).toHaveLength(1);
        // Someone else changed the closing time meanwhile; the save is refused over it.
        await answer(el, center({ closeTime: '17:30' }), { ok: false });
        expect(field(el, 'closeTime').value).toBe('17:30');
        await leave(field(el, 'name'));
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="try-again"]');
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ name: 'Maple Street', closeTime: '17:30' });
    });

    test('SETUP-7 SHOW-134 another admin changes a field typed here: said, and not sent until it is edited again or Try again', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Mine');
        el.data = center({ name: 'Theirs' });
        await flush();
        expect($(el, '[role="status"]').textContent).toBe('The center was changed elsewhere. Please check it before saving.');
        await leave(field(el, 'name'));
        expect(sent()).toHaveLength(0);
        await click(el, '[data-action="try-again"]');
        expect(sent()[0].record).toMatchObject({ name: 'Mine' });
    });

    test('SETUP-7 SHOW-134 "Saved." goes when an edit can\'t be saved, and when an Undo reaches the form', async () => {
        const el = render();
        tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Maple');
        await leave(field(el, 'name'));
        await answer(el, center({ name: 'Maple' }));
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        el.data = center();
        await flush();
        expect([field(el, 'name').value, $(el, '[role="status"]').textContent]).toEqual(['Maple Street Early Learning', '']);
        await type(field(el, 'name'), 'Maple');
        await leave(field(el, 'name'));
        await answer(el, center({ name: 'Maple' }));
        await type(field(el, 'name'), ' ');
        await leave(field(el, 'name'));
        expect($(el, '[role="status"]').textContent).toBe('');
    });

    test('SETUP-7 SETUP-93 a new special day is made only by its press, Add special day; its errors show as the admin works', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Snow');
        await leave(special(el, 'label'));
        await type(special(el, 'date'), '2026-12-21');
        expect(sent()).toEqual([]);
        expect($(el, '[data-action="add-special-day"]').textContent).toBe('Add special day');
        await click(el, '[data-action="add-special-day"]');
        expect(sent()[0]).toMatchObject({ type: 'saveRecord', kind: 'specialDay', record: { label: 'Snow', date: '2026-12-21' } });
    });

    test('SETUP-11 SHOW-134 the time zone list saves when it is left, not on each step through it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        const zone = field(el, 'timeZone');
        await step(zone, 'America/Chicago');
        await step(zone, 'America/Denver');
        expect(sent()).toEqual([]);
        zone.dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(sent().map((c) => c.record.timeZone)).toEqual(['America/Denver']);
    });
});

describe('SHOW-134 an editor opened again while its save still waits', () => {
    test('SETUP-7 SHOW-134 a special day opened again while its save waits takes that save back: answered there, never sent twice; a change after it goes once it is answered', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'label'), 'Staff day');
        await leave(special(el, 'label'));
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        await click(el, '[data-edit="s-new"]');
        expect([special(el, 'label').value, sent().length, $(el, '[role="status"]').textContent]).toEqual(['Staff day', 1, 'Saving…']);
        await type(special(el, 'label'), 'Staff morning');
        await leave(special(el, 'label'));
        expect(sent()).toHaveLength(1);
        const made = center();
        made.center.specialDays = made.center.specialDays.map((x) => (x.id === 's-new' ? { ...x, label: 'Staff day' } : x));
        await answer(el, made, { which: 0 });
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 's-new', label: 'Staff morning' });
    });

    test('SETUP-7 SHOW-134 a section left and opened again while its save waits keeps that save: it never hands it away, so nothing is sent twice', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Hill House');
        await leave(field(el, 'name'));
        expect(sent()).toHaveLength(1);
        await open(el, 'special');
        await open(el, 'center');
        expect([field(el, 'name').value, sent().length]).toEqual(['Hill House', 1]);
        const named = center();
        named.center = { ...named.center, name: 'Hill House' };
        await answer(el, named);
        expect(sent()).toHaveLength(1);
    });
});

describe('SHOW-134 re-review: Setup\'s saves outlive the screen', () => {
    const withIce = () => {
        const data = center();
        data.center.specialDays = [...data.center.specialDays, { id: 's-ice', date: '2026-12-21', label: 'Ice', closed: true, roomIds: [] }];
        return data;
    };
    const pressIce = async (el) => {
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'label'), 'Ice');
        await type(special(el, 'date'), '2026-12-21');
        await click(el, '[data-save="special"]');
    };

    test('SETUP-7 SHOW-134 a new special day being made when Setup goes, back before its answer: Add takes that save back, never a second add', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await pressIce(el);
        expect(sent()).toHaveLength(1);
        const firstToken = tokensOf.get(el)[0];
        document.body.removeChild(el);
        const back = render();
        const again = tokenedSaves(back, TOKEN);
        await open(back, 'special');
        await click(back, '.add-special');
        expect([special(back, 'label').value, $(back, '[role="status"]').textContent]).toEqual(['Ice', 'Saving…']);
        await click(back, '[data-save="special"]');
        expect(again()).toEqual([]);
        // Its answer comes here.
        back.data = withIce();
        back.saved = { token: firstToken, ok: true };
        await flush();
        expect(again()).toEqual([]);
        expect($(back, '[role="status"]').textContent).toBe('Saved.');
    });

    test('SETUP-7 SHOW-134 its answer heard by the frame while Setup is gone: back, Add opens the day made with the change typed after the press, never a second add', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await pressIce(el);
        await type(special(el, 'label'), 'Ice storm');
        await leave(special(el, 'label'));
        expect(sent()).toHaveLength(1);
        const firstToken = tokensOf.get(el)[0];
        document.body.removeChild(el);
        frameHeard({ token: firstToken, ok: true });
        const back = render(withIce());
        const again = tokenedSaves(back, TOKEN);
        await open(back, 'special');
        await click(back, '.add-special');
        expect(again()).toEqual([expect.objectContaining({ type: 'saveRecord', kind: 'specialDay', record: expect.objectContaining({ id: 's-ice', label: 'Ice storm' }) })]);
        expect($(back, '[role="status"]').textContent).not.toMatch(/press Add/);
    });

    test('SETUP-7 SHOW-134 a change to an existing day refused while Setup is gone comes back refused: nothing sent on opening', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await open(el, 'special');
        await click(el, '[data-edit="s-new"]');
        await type(special(el, 'label'), 'Staff day');
        await leave(special(el, 'label'));
        expect(sent()).toHaveLength(1);
        const token = tokensOf.get(el)[0];
        document.body.removeChild(el);
        frameHeard({ token, ok: false, error: 'No.' });
        const back = render();
        const again = tokenedSaves(back, TOKEN);
        await open(back, 'special');
        await click(back, '[data-edit="s-new"]');
        expect([special(back, 'label').value, again()]).toEqual(['Staff day', []]);
        expect($(back, '[data-action="try-again"]')).not.toBeNull();
    });

    test('SETUP-7 SHOW-134 a section\'s save waiting when Setup goes: back before its answer, the section takes it back, never sent twice', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await type(field(el, 'name'), 'Hill House');
        await leave(field(el, 'name'));
        expect(sent()).toHaveLength(1);
        const token = tokensOf.get(el)[0];
        document.body.removeChild(el);
        const back = render();
        const again = tokenedSaves(back, TOKEN);
        await flush();
        expect([field(back, 'name').value, again()]).toEqual(['Hill House', []]);
        back.data = center({ name: 'Hill House' });
        back.saved = { token, ok: true };
        await flush();
        expect(again()).toEqual([]);
        expect($(back, '[role="status"]').textContent).toBe('Saved.');
    });
});

describe('SHOW-134 round 4: a new special day made after all is adopted, never added twice', () => {
    const snowMade = () => {
        const data = center();
        data.center.specialDays.push({ id: 's-snow', date: '2027-01-04', label: 'Snow', closed: true, roomIds: [] });
        return data;
    };
    const pressSnow = async (el) => {
        await open(el, 'special');
        await click(el, '.add-special');
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), 'Snow');
        await leave(special(el, 'label'));
        await click(el, '[data-action="add-special-day"]');
    };

    test('SETUP-7 SHOW-134 a slow add answered late adopts the day made: no second add', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await pressSnow(el);
        expect(sent()).toHaveLength(1);
        // Other records arrive meanwhile; then, late, the day and its answer.
        el.data = center();
        await flush();
        await click(el, '[data-action="add-special-day"]');
        expect(sent()).toHaveLength(1);
        await answer(el, snowMade());
        expect($(el, '.editor h3').textContent).toBe('Change Snow');
        expect($(el, '[data-action="add-special-day"]')).toBeNull();
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-7 SHOW-134 an add whose outcome can\'t be told: once the day appears in the records it is adopted, its Add gone, a change typed since sent to it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await pressSnow(el);
        el.data = center();
        el.saved = { token: tokensOf.get(el).at(-1), ok: false, error: "That may not have saved. Please check before trying again." };
        await flush();
        expect($(el, '[data-action="add-special-day"]')).not.toBeNull();
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        expect(sent()).toHaveLength(1);
        // The next reload holds it: made after all.
        el.data = snowMade();
        await flush();
        await flush();
        expect($(el, '.editor h3').textContent).toBe('Change Snow');
        expect($(el, '[data-action="add-special-day"]')).toBeNull();
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 's-snow', roomIds: ['r-tod'] });
    });
});


describe('FILE-9 Setup opened at a section', () => {
    test('FILE-9 Setup opens on the section asked for (the first setup\'s "Open a Kvell file" asks for Back up or move); an unknown one leaves it on the center', async () => {
        const el = createElement('c-kvell-setup', { is: KvellSetup });
        Object.assign(el, { today: MONDAY, data: center(), startSection: 'import' });
        document.body.appendChild(el);
        await flush();
        expect(el.shadowRoot.querySelector('.import-section').hidden).toBe(false);
        el.startSection = 'file';
        await flush();
        expect([el.shadowRoot.querySelector('.import-section').hidden, el.shadowRoot.querySelector('.form h2').textContent]).toEqual([true, 'Back up or move']);
        const other = createElement('c-kvell-setup', { is: KvellSetup });
        Object.assign(other, { today: MONDAY, data: center(), startSection: 'nowhere' });
        document.body.appendChild(other);
        await flush();
        expect(other.shadowRoot.querySelector('.form h2').textContent).toBe('Your Center');
    });

    test('FILE-9 before there is a center, Back up or move only opens a Kvell file', async () => {
        const el = createElement('c-kvell-setup', { is: KvellSetup });
        Object.assign(el, { today: MONDAY, data: { ...center(), center: { absenceReasons: [], specialDays: [] } }, startSection: 'file' });
        document.body.appendChild(el);
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-file-panel').openOnly).toBe(true);
        const named = render({ ...center(), center: { ...center().center, id: 'ctr' } });
        await flush();
        named.openSection('file');
        await flush();
        expect(named.shadowRoot.querySelector('c-kvell-file-panel').openOnly).toBe(false);
    });
});

test('SHOW-742 Add special day and Add reason stay the main button whatever their list holds', async () => {
    const add = async (data, section, button) => {
        const el = render(data);
        await flush();
        el.openSection(section);
        await flush();
        return !el.shadowRoot.querySelector(button).classList.contains('kv-button_secondary');
    };
    const none = center({ absenceReasons: [], specialDays: [] });
    expect([await add(none, 'special', '.add-special'), await add(center(), 'special', '.add-special')]).toEqual([true, true]);
    expect([await add(none, 'reasons', '[data-action="add-reason"]'), await add(center(), 'reasons', '[data-action="add-reason"]')]).toEqual([true, true]);
});

test('SHOW-142 a special day\'s blank time shows the rooms\' usual time, or "Usual time" when they differ', async () => {
    const usual = async (change) => {
        const data = center();
        data.rooms = data.rooms.map(change);
        const el = render(data);
        await flush();
        el.openSection('special');
        await flush();
        el.shadowRoot.querySelector('[data-edit="s-mid"]').click();
        await flush();
        return el.shadowRoot.querySelector('c-kvell-special-day-editor').shadowRoot.querySelector('[data-special="closeTime"]').placeholder;
    };
    expect(await usual((r) => r)).toBe('6:00 PM');
    expect(await usual((r, i) => (i ? r : { ...r, closeTime: '17:00' }))).toBe('Usual time');
});

describe('SETUP-109 New school year, a section of Setup (D153)', () => {
    test('SETUP-109 IMPORT-39 the section holds the first day and who isn\'t returning; the day goes to the frame, and the import works from it', async () => {
        const el = render();
        const asked = jest.fn();
        const went = jest.fn();
        el.addEventListener('newyear', asked);
        el.addEventListener('navigate', went);
        await open(el, 'newYear');
        expect($(el, '.form h2').textContent).toBe('New school year');
        const panel = $(el, 'c-kvell-new-year');
        expect([panel.data, panel.today, panel.from]).toEqual([el.data, MONDAY, '']);
        panel.dispatchEvent(new CustomEvent('newyear', { detail: { from: '2027-01-04' } }));
        panel.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers' } }));
        expect([asked.mock.calls.map((c) => c[0].detail), went.mock.calls.map((c) => c[0].detail)]).toEqual([[{ from: '2027-01-04' }], [{ screen: 'teachers' }]]);
        // The frame hands the day back; the section and the one import both have it.
        el.from = '2027-01-04';
        await flush();
        expect([panel.from, $(el, 'c-kvell-import').from]).toEqual(['2027-01-04', '2027-01-04']);
        panel.dispatchEvent(new CustomEvent('openimport'));
        await flush();
        expect([tabsOf.get(el).find((t) => t.current).key, $(el, '.import-section').hidden]).toEqual(['import', false]);
    });
});
