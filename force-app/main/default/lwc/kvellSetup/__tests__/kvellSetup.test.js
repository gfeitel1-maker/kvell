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

function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const flush = () => Promise.resolve();
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const saves = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => c[0].detail.change);
};
async function open(el, section) {
    $(el, `[data-section="${section}"]`).click();
    await flush();
}
async function type(input, value) {
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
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
const errors = (el) => $$(el, '.kv-error').map((e) => e.textContent);
const field = (el, name) => $(el, `[data-field="${name}"]`);
const special = (el, name) => $(el, `[data-special="${name}"]`);

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('setup', () => {
    test('SETUP-1 the sections are listed on the left; the chosen one is shaded with a full outline, marked current, and its form shows beside', async () => {
        const el = render();
        const sections = $$(el, '.sections button');
        expect(sections.map((s) => [s.dataset.section, s.querySelector('.section-name').textContent, s.querySelector('.kv-label').textContent])).toEqual([
            ['center', 'The center', 'Maple Street Early Learning'],
            ['words', 'Words', "Kvell's words"],
            ['reasons', 'Absence reasons', '3 on the list'],
            ['special', 'Special days', '3 on the calendar']
        ]);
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
        expect($$(el, '.sections .kv-label').map((s) => s.textContent)).toEqual(['Name, hours, time zone', "Kvell's words", 'None yet', 'None yet']);
        expect([field(el, 'name').value, field(el, 'openTime').value, field(el, 'timeZone').value]).toEqual(['', '', '']);
        // No days set reads as Monday to Friday, as the rules read it (R2).
        expect($$(el, '[data-day]').map((d) => d.checked)).toEqual([true, true, true, true, true, false, false]);
        await open(el, 'reasons');
        expect($(el, '.empty').textContent).toBe('None yet. Add the first below.');
        await open(el, 'special');
        expect($(el, '.empty').textContent).toBe('No special days yet.');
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
        await type(field(el, 'timeZone'), 'America/Chicago');
        expect($(el, '[data-section="center"] .unsaved').textContent).toBe('Not saved yet');
        await click(el, '[data-save="center"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: {
            id: 'ctr', name: 'Maple Street', openTime: '07:30', closeTime: '18:00', openWeekdays: [2, 3, 4, 5, 6], timeZone: 'America/Chicago' } }]);
        expect($(el, '[role="status"]').textContent).toBe('Saving…');
        expect($(el, '[data-section="center"] .unsaved')).toBeNull();
        el.data = center({ name: 'Maple Street', openTime: '07:30' });
        await flush();
        expect($(el, '[role="status"]').textContent).toBe('Saved.');
        expect(field(el, 'name').value).toBe('Maple Street');
    });

    test('SETUP-2 refused in words: a blank name, a missing or off-mark time, closing before opening, no open day, an unknown time zone', async () => {
        const el = render();
        const sent = saves(el);
        await type(field(el, 'name'), '   ');
        await type(field(el, 'openTime'), '');
        await type(field(el, 'closeTime'), '18:02');
        for (const d of $$(el, '[data-day]')) await tick(d, false);
        await type(field(el, 'timeZone'), 'Mars/Olympus');
        await click(el, '[data-save="center"]');
        expect(sent()).toEqual([]);
        expect(errors(el)).toEqual([
            '5 things to fix before saving.',
            'Give the center a name.',
            'Enter a time.',
            'Use a time on a 5-minute mark, such as 7:30 or 7:35.',
            'Choose at least one day the center is open.',
            '"Mars/Olympus" isn\'t a time zone Kvell recognises. Use a name such as America/New_York or America/Chicago.'
        ]);
        expect($(el, '[role="alert"]').textContent).toBe('5 things to fix before saving.');
        expect(el.shadowRoot.activeElement).toBe(field(el, 'name'));
        expect([field(el, 'name').getAttribute('aria-invalid'), field(el, 'timeZone').getAttribute('aria-invalid'), field(el, 'closeTime').getAttribute('aria-invalid')])
            .toEqual(['true', 'true', 'true']);
        await type(field(el, 'name'), 'Maple');
        await type(field(el, 'openTime'), '18:00');
        await type(field(el, 'closeTime'), '07:00');
        await tick($(el, '[data-day="1"]'), true);
        await type(field(el, 'timeZone'), '');
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'Closing must be after opening.', "Enter the center's time zone, such as America/New_York."]);
        await type(field(el, 'openTime'), '7:00 AM');
        await type(field(el, 'timeZone'), 'UTC');
        await click(el, '[data-save="center"]');
        expect(errors(el)).toEqual(['One thing to fix before saving.', 'Enter a time.']);
        expect(field(el, 'name').getAttribute('aria-invalid')).toBeNull();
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

    test('SETUP-3 every one of Kvell\'s words, the center\'s own in an input, blank meaning Kvell\'s shown as its placeholder; only changed words are saved', async () => {
        const data = center();
        data.words = { rooms: 'classrooms', room: 'classroom', under: '  ' };
        const el = render(data);
        const sent = saves(el);
        expect($(el, '[data-section="words"] .kv-label').textContent).toBe("2 of the center's own");
        await open(el, 'words');
        const inputs = $$(el, '.words input');
        expect(inputs.map((i) => i.dataset.key)).toEqual(Object.keys(DEFAULT_WORDS));
        expect(inputs.map((i) => i.placeholder)).toEqual(Object.values(DEFAULT_WORDS));
        expect(inputs.slice(0, 2).map((i) => [i.closest('label').querySelector('span').textContent, i.value])).toEqual([['Room', 'classroom'], ['Rooms', 'classrooms']]);
        await type($(el, '[data-key="teacher"]'), ' educator ');
        await type($(el, '[data-key="lead"]'), 'lead');
        await click(el, '[data-save="words"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', words: { room: 'classroom', rooms: 'classrooms', teacher: 'educator' } } }]);
    });

    test('SETUP-3 Back to Kvell\'s words fills in the defaults, saved only when the admin saves; a word too long is refused', async () => {
        const data = center();
        data.words = { rooms: 'classrooms' };
        const el = render(data);
        const sent = saves(el);
        await open(el, 'words');
        await click(el, '[data-action="default-words"]');
        expect($(el, '[data-key="rooms"]').value).toBe('');
        expect($(el, '[role="status"]').textContent).toBe("Kvell's words are filled in. Save to use them.");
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
        expect($$(el, '.reason-input').map((i) => i.closest('label').querySelector('.sr').textContent)).toEqual(['Reason 1', 'Reason 2', 'Reason 3']);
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
        expect(el.shadowRoot.activeElement.dataset.key).toBe(training);
        expect(el.shadowRoot.activeElement.dataset.by).toBe('-1');
        await click(el, `[data-key="${training}"][data-by="-1"]`);
        expect(names()[0]).toBe('Training');
        // At the top its Move up turns off, so focus goes to its name.
        expect(el.shadowRoot.activeElement.className).toContain('reason-input');
        expect(el.shadowRoot.activeElement.dataset.key).toBe(training);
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
        expect(el.shadowRoot.activeElement.value).toBe('Planned leave');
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
        expect(el.shadowRoot.activeElement.className).toContain('new-reason');
        await click(el, '[data-save="reasons"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'center', record: { id: 'ctr', absenceReasons: [] } }]);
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

    test('SETUP-5 special days are listed newest first: date, name, what changes, rooms (blank = whole center), past ones marked', async () => {
        const el = render();
        await open(el, 'special');
        const rows = $$(el, '.days tbody tr');
        expect(rows.map((r) => [...r.querySelectorAll('td')].slice(0, 4).map((td) => td.textContent))).toEqual([
            ['Fri, Dec 18, 2026', 'Staff training', 'Closes 1:00 PM', 'Pre-K'],
            ['Mon, Dec 7, 2026', 'Late start', 'Opens 9:00 AM', 'Whole center'],
            ['Thu, Nov 26, 2026 (past)', 'Thanksgiving', 'Closed day (closed all day)', 'Whole center']
        ]);
        expect($$(el, '.days thead th').map((th) => th.textContent)).toEqual(['Date', 'Name', 'What changes', 'Rooms', 'Actions']);
        expect($(el, '[data-edit="s-new"]').getAttribute('aria-label')).toBe('Edit Staff training');
    });

    test('SETUP-5 add a special day: closed all day for chosen rooms, or open late and close early', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '.add-special');
        expect($(el, '.editor').getAttribute('aria-label')).toBe('Add a special day');
        expect(el.shadowRoot.activeElement).toBe(special(el, 'date'));
        expect($(el, '.add-special').disabled).toBe(true);
        expect($$(el, '.editor [data-id]').map((c) => [c.parentElement.textContent, c.checked])).toEqual([['Toddlers', false], ['Pre-K', false]]);
        expect($(el, '.editor input[value="closed"]').checked).toBe(true);
        expect(special(el, 'openTime')).toBeNull();
        await type(special(el, 'date'), '2027-01-04');
        await type(special(el, 'label'), ' Snow ');
        await tick($(el, '.editor [data-id="r-tod"]'), true);
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2027-01-04', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: ['r-tod'] } }]);
        expect($(el, '.editor')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe($(el, '.add-special'));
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
        expect($(el, '.editor h3').textContent).toBe('Edit Staff training');
        expect($(el, 'tr[data-id="s-new"]').className).toBe('kv-selected');
        expect([special(el, 'date').value, special(el, 'label').value, special(el, 'closeTime').value, special(el, 'openTime').value])
            .toEqual(['2026-12-18', 'Staff training', '13:00', '']);
        expect($$(el, '.editor [data-id]').map((c) => [c.parentElement.textContent, c.checked])).toEqual([
            ['Toddlers', false], ['Pre-K', true], ['Old room (not in use)', true], ['(no name) (not in use)', true]
        ]);
        await tick($(el, '.editor [data-id="r-old"]'), false);
        await tick($(el, '.editor [data-id="r-gone"]'), false);
        await type(special(el, 'closeTime'), '12:00');
        expect($(el, '[data-section="special"] .unsaved').textContent).toBe('Editing, not saved yet');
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
        expect(el.shadowRoot.activeElement).toBe($(el, '.add-special'));
        await click(el, '[data-edit="s-new"]');
        await tick($(el, '.editor [data-id="r-old"]'), false);
        await tick($(el, '.editor [data-id="r-gone"]'), false);
        await type(special(el, 'closeTime'), '12:00');
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: {
            id: 's-new', date: '2026-12-18', label: 'Staff training', closed: false, openTime: null, closeTime: '12:00', roomIds: ['r-pre'] } }]);
        await click(el, '[data-edit="s-old"]');
        await tick($(el, '.editor input[value="hours"]'), true);
        await type(special(el, 'openTime'), '10:00');
        await tick($(el, '.editor input[value="closed"]'), true);
        await click(el, '[data-save="special"]');
        expect(sent()[1].record).toEqual({ id: 's-old', date: '2026-11-26', label: 'Thanksgiving', closed: true, openTime: null, closeTime: null, roomIds: [] });
    });

    test('SETUP-5 removing a special day asks first; Keep it keeps it', async () => {
        const el = render();
        const sent = saves(el);
        await open(el, 'special');
        await click(el, '[data-remove="s-mid"]');
        expect($(el, 'tr[data-id="s-mid"] .row-actions .kv-label').textContent).toBe('Remove it?');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-confirm="s-mid"]'));
        expect($(el, '[data-confirm="s-mid"]').getAttribute('aria-label')).toBe('Yes, remove Late start');
        await click(el, '[data-keep="s-mid"]');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-remove="s-mid"]'));
        expect(sent()).toEqual([]);
        await click(el, '[data-edit="s-mid"]');
        await click(el, '[data-remove="s-mid"]');
        await click(el, '[data-confirm="s-mid"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'specialDay', id: 's-mid' }]);
        expect($(el, '.editor')).toBeNull();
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
            [['18:00', ''], ['That leaves no open hours. To close for the day, choose "Closed day: closed all day".']],
            [['07:00', '18:00'], ['Those are the usual hours: a special day must change something.']],
            [['', '07:00'], ['That leaves no open hours. To close for the day, choose "Closed day: closed all day".']]
        ];
        for (const [[openTime, closeTime], expected] of tries) {
            await type(special(el, 'openTime'), openTime);
            await type(special(el, 'closeTime'), closeTime);
            await click(el, '[data-save="special"]');
            expect([openTime, closeTime, errors(el).slice(1)]).toEqual([openTime, closeTime, expected]);
        }
        expect(special(el, 'closeTime').getAttribute('aria-invalid')).toBe('true');
        expect(sent()).toEqual([]);
        await type(special(el, 'openTime'), '17:55');
        await type(special(el, 'closeTime'), '');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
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
            ['One', 'Closed day (closed all day)', '(no name)'],
            ['Two', 'Closed day (closed all day)', 'Whole center']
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
        expect($$(el, '.sections .kv-label')[0].textContent).toBe('Reloaded name');
        await open(el, 'words');
        expect($(el, '[data-key="room"]').value).toBe('');
        expect(sent()).toEqual([]);
        expect($(el, '[role="status"]').textContent).toBe('');
    });

    test('SETUP-8 headings, labels and choices use the center\'s words', async () => {
        const data = center();
        data.words = { absence: 'time off', reason: 'cause', rooms: 'classes', closedDay: 'snow day' };
        const el = render(data);
        expect($(el, '[data-section="reasons"] .section-name').textContent).toBe('Time off causes');
        await open(el, 'reasons');
        expect($(el, '.form h2').textContent).toBe('Time off causes');
        expect($(el, '.intro').textContent).toBe("The choices offered for each time off. Renaming one doesn't change time off records already made.");
        expect($(el, '.new-reason').closest('label').querySelector('span').textContent).toBe('New cause');
        expect($(el, '[data-action="add-reason"]').textContent).toBe('Add the cause');
        await open(el, 'special');
        expect($$(el, '.days thead th')[3].textContent).toBe('Classes');
        expect($$(el, '.days tbody tr')[2].querySelectorAll('td')[2].textContent).toBe('Snow day (closed all day)');
        await click(el, '.add-special');
        expect($(el, '.editor input[value="closed"]').parentElement.textContent).toBe('Snow day: closed all day');
        expect($(el, '.editor fieldset:last-child legend').textContent).toBe('Classes');
        expect($(el, '.editor fieldset:last-child p').textContent).toBe('Tick the classes it applies to. None ticked means the whole center.');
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
            for (const i of $$(el, 'input')) expect([i.outerHTML.slice(0, 60), Boolean(i.closest('label'))]).toEqual([i.outerHTML.slice(0, 60), true]);
            for (const b of $$(el, 'button, input')) expect(b.className).toContain('kv-focus');
        }
        await click(el, '[data-action="cancel"]');
        expect($$(el, '.days tbody tr').map((r) => [...r.querySelectorAll('td')].slice(0, 3).map((td) => td.textContent))).toEqual([
            ['not a date', 'Special day', 'Changes nothing'],
            ['2026-02-30', 'Leap', 'Closes 12:00 PM'],
            ['No date', 'Special day', 'Changes nothing']
        ]);
        await click(el, '[data-edit="x2"]');
        expect([special(el, 'date').value, special(el, 'label').value]).toEqual(['', '']);
        expect($(el, '.editor h3').textContent).toBe('Edit Special day');
    });
});
