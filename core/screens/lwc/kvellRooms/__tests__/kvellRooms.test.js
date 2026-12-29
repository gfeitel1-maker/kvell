import { createElement } from 'lwc';
import KvellRooms from 'c/kvellRooms';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { frameHeard } from 'c/kvellAutosave';
import { flush, resetPage, watchBar, barButton } from 'kvell-test/testSupport';
import { typeInto, isKvellField, shownError, labelOf, ariaInvalidOf } from 'kvell-test/fieldDriver';

function render(data = withExtras(), { folded = false } = {}) {
    const el = watchBar(createElement('c-kvell-rooms', { is: KvellRooms }));
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    // ROOMS-740: a list that holds entries starts folded; these tests look inside them, so they open them
    // first, as the admin does by its heading (the fold's own tests pass folded).
    if (!folded) for (const head of el.shadowRoot.querySelectorAll('[data-action="fold"][aria-expanded="false"]')) head.click();
    return el;
}

/** smallCenter plus an inactive room with no age group, listed first by order, and a room with no order. */
function withExtras(overrides = {}) {
    const data = smallCenter();
    return {
        ...data,
        rooms: [
            ...data.rooms,
            { id: 'r-old', name: 'Old room', displayOrder: 0, active: false, childCount: 1, ageGroupIds: [] },
            { id: 'r-mix', name: 'Mixed', displayOrder: 2, active: true, childCount: 6, napStart: '13:00', napEnd: '14:00', ageGroupIds: ['tod', 'pre'] }
        ],
        ...overrides
    };
}

// D218: Add room and Add age group are in the frame's top bar, said by the screen (kvellBar).
const BAR = { '[data-action="add-room"]': 'add-room', '[data-action="add-age-group"]': 'add-age-group' };
const $ = (el, selector) => (BAR[selector] ? barButton(el, BAR[selector]) : el.shadowRoot.querySelector(selector));
/** Whether focus was handed to that action in the top bar since this was last asked (it forgets it). */
const barFocusedOn = (el, key) => {
    const yes = el.barFocused === key;
    el.barFocused = undefined;
    return yes;
};
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const rows = (el, list) => all(el, `[data-list="${list}"] button.kv-row`);
/** A row as it reads: its name, its facts line, and its tag (if any). */
const cells = (row) => [row.querySelector('b').textContent, row.querySelector('.kv-row-what span').textContent, row.querySelector('.kv-tag')?.textContent ?? ''];
const chosenRows = (el, list) => rows(el, list).filter((r) => r.classList.contains('kv-selected'));
/** A list card's heading as seen ("Rooms · 4") and as read (", 4" in place of the dot). */
const heading = (h) => [h.textContent, h.getAttribute('aria-label')];
const saved = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return handler;
};
/** Answer the save the handler saw at `call` (0 = first) as kvellSalesforceApp does, after its reload. */
const answer = async (el, handler, call, ok = true, error = null) => {
    el.saved = { token: handler.mock.calls[call][0].detail.change.token, ok, error };
    await flush();
    await flush();
};
// Kvell's time fields (U5) are typed into as a person does, then left; a plain box is typed in, not left.
const type = (el, field, value) => typeInto($(el, `[data-field="${field}"]`), value);
/** A field left (blurred): what was typed is finished, so it saves if it can (SHOW-134). */
const leave = async (el, field) => {
    $(el, `[data-field="${field}"]`).dispatchEvent(new CustomEvent('change'));
    await flush();
};
const tick = async (input, checked) => {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
};
/** The new one's own press: Add room, Add age group (a new record is made only by it). */
const addNew = async (el) => {
    $(el, '[data-action="add-new"]').click();
    await flush();
};
const submit = async (el) => {
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    await flush();
};
const chooseRoom = async (el, id) => {
    $(el, `[data-list="rooms"] button.kv-row[data-id="${id}"]`).click();
    await flush();
};
const chooseGroup = async (el, id) => {
    $(el, `[data-list="ageGroups"] button.kv-row[data-id="${id}"]`).click();
    await flush();
};
// Whether a field is marked wrong, and its error: Kvell's time fields (U5) show their own, a plain box's is beside it.
const errorOf = (el, field) => {
    const node = $(el, `[data-field="${field}"]`);
    if (isKvellField(node)) return [ariaInvalidOf(node), shownError(node)];
    return [node.getAttribute('aria-invalid'), node.closest('.kv-field').querySelector('.kv-error')?.textContent ?? ''];
};

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
});

describe('rooms list', () => {
    test('ROOMS-1 every room, active and inactive, in display order then name, with age groups, ratios, nap figures, child count, nap and active', () => {
        const el = render();
        expect(rows(el, 'rooms').map(cells)).toEqual([
            ['Old room', '1 child · no nap', 'Inactive'],
            ['Toddlers', '8 children · nap 12:30 to 2:30 PM', ''],
            ['Mixed', '6 children · nap 1:00 to 2:00 PM', ''],
            ['Pre-K', '10 children · no nap', '']
        ]);
        // U12: the rooms are gathered under their age groups, each heading with its count, read as ", 1".
        expect(all(el, '[data-list="rooms"] .room-group h3').map(heading)).toEqual([
            ['No age group · 1', 'No age group, 1'], ['Toddlers · 1', 'Toddlers, 1'], ['Toddlers, Pre-K · 1', 'Toddlers, Pre-K, 1'], ['Pre-K · 1', 'Pre-K, 1']
        ]);
        const group = $(el, '[data-list="rooms"] .room-group');
        expect([group.getAttribute('role'), $(el, `[id="${group.getAttribute('aria-labelledby')}"]`).tagName]).toEqual(['group', 'H3']);
        // The same list as Teachers and Leave (D68): a row button each, its name in bold, never a table.
        expect(all(el, 'table')).toHaveLength(0);
        expect(rows(el, 'rooms').map((r) => [r.tagName, r.className])).toEqual(Array(4).fill(['BUTTON', 'kv-row kv-focus']));
        // Each list card says what it holds and how many (U21), as every list card does.
        // U12: the short age groups list comes first, so a chosen age group is never far from its editor.
        expect(all(el, '.lists h2 button').map(heading)).toEqual([['Age groups · 3', 'Age groups, 3'], ['Rooms · 4', 'Rooms, 4']]);
    });

    test('ROOMS-1 odd values are shown as they are, never as a broken row', async () => {
        const el = render(withExtras({
            rooms: [
                { id: 'r1', name: 'Odd', active: true, childCount: null, napStart: '12:00', ageGroupIds: ['gone', 'odd'] },
                { id: 'r2', name: 'Bad nap', active: true, childCount: -1, napStart: '14:00', napEnd: '13:00' }
            ],
            ageGroups: [{ id: 'odd', name: 'Odd group', childrenPerTeacher: 0, napChildrenPerTeacher: 2.5 }]
        }));
        expect(rows(el, 'rooms').map(cells)).toEqual([
            ['Bad nap', 'Child count not set · check nap times', ''],
            ['Odd', 'Child count not set · check nap times', '']
        ]);
        expect(all(el, '[data-list="rooms"] h3').map((h) => h.textContent)).toEqual(['No age group · 1', 'Odd group, (missing age group) · 1']);
        expect(rows(el, 'ageGroups').map(cells)).toEqual([['Odd group', '1 to ?, nap 1 to ? · used by 1 room', '']]);
        await chooseGroup(el, 'odd');
        expect(['childrenPerTeacher', 'napChildrenPerTeacher'].map((f) => $(el, `[data-field="${f}"]`).value)).toEqual(['0', '2.5']);
    });

    test('ROOMS-6 every age group with its children per teacher, nap figure ("same" when blank) and how many rooms use it, each a row button', () => {
        const el = render();
        expect(rows(el, 'ageGroups').map(cells)).toEqual([
            ['Toddlers', '1 to 4, nap 1 to 8 · used by 2 rooms', ''],
            ['Pre-K', '1 to 10, nap same · used by 2 rooms', ''],
            ['Infants', '1 to 3, nap 1 to 3 · used by 0 rooms', '']
        ]);
        expect(rows(el, 'ageGroups').map((r) => [r.tagName, r.className])).toEqual(Array(3).fill(['BUTTON', 'kv-row kv-focus']));
    });

    test('ROOMS-1 ROOMS-6 with nothing set up, each list says what to do', () => {
        const el = render({ center: {}, rooms: [], ageGroups: [] });
        expect(all(el, '[data-list] .kv-empty').map((p) => p.textContent)).toEqual([
            'No age groups yet.',
            'No rooms yet.'
        ]);
        expect(all(el, 'button.kv-row')).toHaveLength(0);
    });

    test('ROOMS-1 data arriving without lists still renders, and no data renders nothing', async () => {
        const el = render({});
        expect(all(el, '[data-list] .kv-empty')).toHaveLength(2);
        el.data = undefined;
        await flush();
        expect($(el, '.rooms')).toBeNull();
    });

    test('ROOMS-7 a saved room\'s editor offers Open its week, which opens that room\'s week; a new room or an age group has none', async () => {
        const el = render();
        const handler = jest.fn();
        el.addEventListener('navigate', handler);
        expect(all(el, '[data-action="open-week"]')).toHaveLength(0);
        await chooseRoom(el, 'r-pre');
        // D224: the shared small secondary button under the title, as the teacher card's "Open their week", never a blue link.
        const button = $(el, 'form .kv-panel-heading [data-action="open-week"]');
        expect([button.tagName, button.type, button.className, button.dataset.id, button.textContent, button.getAttribute('aria-label')])
            .toEqual(['BUTTON', 'button', 'kv-button kv-button_secondary kv-button_small kv-focus week-open', 'r-pre', 'Open its week', 'Open its week: Pre-K']);
        button.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ screen: 'room', roomId: 'r-pre' });
        expect(handler).toHaveBeenCalledTimes(1);
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect(all(el, '[data-action="open-week"]')).toHaveLength(0);
        await chooseGroup(el, 'tod');
        expect(all(el, '[data-action="open-week"]')).toHaveLength(0);
    });
});

describe('leaving with something typed', () => {
    test('ROOMS-7 SHOW-35 Open its week goes at once: what can be saved is sent first, and a draft that can\'t be is kept', async () => {
        const el = render();
        const navigate = jest.fn();
        el.addEventListener('navigate', navigate);
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '11');
        const week = () => $(el, '[data-action="open-week"]');
        week().click();
        await flush();
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-pre', childCount: 11 });
        expect(navigate.mock.calls[0][0].detail).toEqual({ screen: 'room', roomId: 'r-pre' });
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        // What can't be saved is never sent, never asked about: the week still opens, the draft kept.
        await answer(el, handler, 0);
        await type(el, 'childCount', 'many');
        week().click();
        await flush();
        expect([handler.mock.calls.length, navigate.mock.calls.length]).toEqual([1, 2]);
        expect(cells($(el, 'button.kv-row[data-id="r-pre"]'))[2]).toBe('Not saved yet');
    });
});

describe('choosing and editing', () => {
    test('ROOMS-2 choosing a room shades its row with a full outline, marks it pressed and opens its editor beside the list', async () => {
        const el = render();
        await chooseRoom(el, 'r-tod');
        const row = rows(el, 'rooms').find((r) => r.dataset.id === 'r-tod');
        expect(row.className).toBe('kv-row kv-focus kv-selected');
        expect(chosenRows(el, 'rooms')).toEqual([row]);
        expect($(el, 'button.kv-row[data-id="r-tod"]').getAttribute('aria-pressed')).toBe('true');
        expect($(el, 'button.kv-row[data-id="r-pre"]').getAttribute('aria-pressed')).toBe('false');
        expect($(el, 'form h2').textContent).toBe('Toddlers');
        expect($(el, 'aside form')).not.toBeNull();
        // Beside the lists: the lists, then the side panel with the editor (D218: the title and search are the frame's top bar);
        // narrow screen one column, the editor below, and opening it moves focus to its heading.
        expect([...$(el, '.rooms').children].map((c) => c.className.split(' ')[0])).toEqual(['lists', 'kv-side']);
        const layout = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellRooms.css'), 'utf8');
        // The editor column has the same width as on Teachers and Leave, and stays in view while the lists scroll.
        // Both are the shared list-and-panel layout (kv-split), so neither keeps a copy of its own.
        expect([$(el, '.rooms').classList.contains('kv-split'), /380px/.test(layout.replace(/\/\*[\s\S]*?\*\//g, ''))]).toEqual([true, false]);
        const teachers = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellTeachers', 'kvellTeachers.html'), 'utf8');
        expect(teachers).toContain('class="teachers kv-split kv-enter"');
        // The editor is the shared side panel: sticky beside the lists, and open while one is chosen.
        expect($(el, 'aside').className).toBe('side kv-panel kv-panel-open');
        expect(layout).not.toMatch(/position: sticky/);
        // The panel's header (U7): the name as the title, the kind under it, the week link, and Close at the right.
        expect([...$(el, 'form .kv-panel-head').children].map((c) => c.tagName)).toEqual(['DIV', 'BUTTON']);
        expect([...$(el, 'form .kv-panel-heading').children].map((c) => [c.tagName, c.textContent])).toEqual([['H2', 'Toddlers'], ['P', 'Room'], ['BUTTON', 'Open its week']]);
        expect([$(el, 'form h2').className, $(el, '[data-action="close"]').textContent, $(el, '[data-action="close"]').getAttribute('aria-label')])
            .toEqual(['kv-panel-title kv-focus', 'Close', 'Close Toddlers']);
        expect(el.shadowRoot.activeElement).toBe($(el, 'form h2'));
        // D73: the chosen row is a block button, lightly shaded, and keeps the shared full outline
        // (.kv-selected: inset 0 0 0 2px, all four sides); nothing here draws an edge bar or
        // replaces that outline with its own.
        const css = layout;
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-selected \{[^}]*box-shadow: var\(--kv-ring-chosen\);/);
        expect(css).not.toMatch(/border-left\s*:|inset\s+\d+px\s+0\s+0/);
        // The row, its shade and the outline are the shared list row's (.kv-row, .kv-selected): no local copy.
        expect(shared).toMatch(/\.kv-row\.kv-selected \{\s*background-color: var\(--kv-blue-50\);\s*\}/);
        expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/kv-selected|\.row\b|\.tag\b|\.facts\b|\.status\b|\.empty\b/);
    });

    test('ROOMS-2 choosing an age group does the same in its own list', async () => {
        const el = render();
        await chooseGroup(el, 'tod');
        expect(chosenRows(el, 'ageGroups').map((r) => r.dataset.id)).toEqual(['tod']);
        expect($(el, '[data-list="ageGroups"] button.kv-row[data-id="tod"]').getAttribute('aria-pressed')).toBe('true');
        expect(chosenRows(el, 'rooms')).toHaveLength(0);
        expect($(el, 'form h2').textContent).toBe('Toddlers');
        await chooseGroup(el, 'inf');
        expect($(el, 'form h2').textContent).toBe('Infants');
    });
});

describe('asked for a room or age group', () => {
    test('ROOMS-14 ROOMS-741 a roomId chooses that room with its editor open once it is in the records; focus stays where the frame put it', async () => {
        const el = watchBar(createElement('c-kvell-rooms', { is: KvellRooms }));
        el.roomId = 'r-mix';
        el.ageGroupId = null;
        expect([el.roomId, el.ageGroupId]).toEqual(['r-mix', null]);
        el.data = withExtras();
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        expect(chosenRows(el, 'rooms').map((r) => [r.dataset.id, r.getAttribute('aria-pressed')])).toEqual([['r-mix', 'true']]);
        expect($(el, 'form h2').textContent).toBe('Mixed');
        expect($(el, '[data-field="name"]').value).toBe('Mixed');
        expect(el.shadowRoot.activeElement).toBeNull();
        expect([el.roomId, el.ageGroupId]).toEqual(['r-mix', null]);
        // ROOMS-741: its list stays folded; closing it returns focus to that list's heading, in view, not
        // to its hidden row.
        expect($(el, '[data-fold="rooms"]').getAttribute('aria-expanded')).toBe('false');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-fold="rooms"]'));
        expect(el.roomId).toBeNull();
    });

    test('ROOMS-14 an ageGroupId chooses that age group; one not yet in the records is chosen when it arrives, and a later choice stays', async () => {
        const el = render();
        el.ageGroupId = 'tod';
        await flush();
        expect(chosenRows(el, 'ageGroups').map((r) => r.dataset.id)).toEqual(['tod']);
        expect($(el, 'form h2').textContent).toBe('Toddlers');
        expect([el.roomId, el.ageGroupId]).toEqual([null, 'tod']);

        el.ageGroupId = 'twos';
        el.roomId = null; // the frame sends both; a blank room doesn't cancel the age group asked for
        await flush();
        expect(el.ageGroupId).toBe('twos');
        expect($(el, 'form h2').textContent).toBe('Toddlers');
        el.data = withExtras({ ageGroups: [...smallCenter().ageGroups, { id: 'twos', name: 'Twos', childrenPerTeacher: 6 }] });
        await flush();
        expect($(el, 'form h2').textContent).toBe('Twos');

        // Once chosen, new records don't pull the editor back to it.
        await chooseRoom(el, 'r-pre');
        el.data = withExtras();
        await flush();
        expect($(el, 'form h2').textContent).toBe('Pre-K');
    });

    test('ROOMS-14 one that never arrives chooses nothing, and clearing the ask forgets it', async () => {
        const el = render();
        el.roomId = 'gone';
        await flush();
        expect(chosenRows(el, 'rooms')).toHaveLength(0);
        expect($(el, 'form')).toBeNull();
        expect(el.roomId).toBe('gone');
        el.roomId = '';
        expect(el.roomId).toBeNull();
        el.data = withExtras({ rooms: [{ id: 'gone', name: 'Back', active: true, childCount: 1 }] });
        await flush();
        expect($(el, 'form')).toBeNull();
    });

    test('ROOMS-3 SHOW-134 the room editor holds every field and sends the room with its age groups as each change is finished', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        expect(['name', 'childCount', 'displayOrder', 'napStart', 'napEnd'].map((f) => $(el, `[data-field="${f}"]`).value)).toEqual(['Toddlers', '8', '1', '12:30', '14:30']);
        // Youngest first, as the rooms run: in the order of the first room using each, then the rest.
        expect(all(el, 'fieldset input').map((i) => [i.dataset.id, i.checked])).toEqual([['tod', true], ['pre', false], ['inf', false]]);
        expect(all(el, 'fieldset label').map((l) => l.textContent)).toEqual(['Toddlers (1 to 4)', 'Pre-K (1 to 10)', 'Infants (1 to 3)']);
        // Keys typed are kept, never sent one by one; Enter sends the change.
        await type(el, 'name', '  Toddler room ');
        await type(el, 'childCount', '9');
        await type(el, 'displayOrder', '');
        expect(handler).not.toHaveBeenCalled();
        await submit(el);
        expect(handler.mock.calls[0][0].detail.change).toEqual({
            type: 'saveRecord',
            kind: 'room',
            record: { id: 'r-tod', name: 'Toddler room', displayOrder: null, childCount: 9, napStart: '12:30', napEnd: '14:30', openTime: null, closeTime: null, active: true, ageGroupIds: ['tod'] },
            token: expect.stringMatching(/^rooms-\d+$/)
        });
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        expect($(el, '[data-action="save"]')).toBeNull();
        // Records arriving don't settle it; only the answer to its token does.
        el.data = withExtras();
        await flush();
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        await submit(el);
        expect(handler).toHaveBeenCalledTimes(1);
        // Changes finished while it waits go once it is answered, as one change.
        await type(el, 'napStart', '');
        expect(errorOf(el, 'napStart')).toEqual(['true', 'Enter both nap times, or neither.']);
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        await type(el, 'napEnd', '');
        await tick($(el, 'fieldset input[data-id="inf"]'), true);
        await tick($(el, 'fieldset input[data-id="tod"]'), false);
        expect($(el, '[data-note="no-age-group"]')).toBeNull();
        await tick($(el, 'fieldset input[data-id="pre"]'), true);
        expect($(el, 'fieldset').textContent).toContain('The strictest ratio applies.');
        expect(handler).toHaveBeenCalledTimes(1);
        // An answer to some other token settles nothing.
        el.saved = { token: 'other', ok: true };
        await flush();
        expect(handler).toHaveBeenCalledTimes(1);
        await answer(el, handler, 0);
        expect(el.saved).toEqual({ token: handler.mock.calls[0][0].detail.change.token, ok: true, error: null });
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ id: 'r-tod', napStart: null, napEnd: null, ageGroupIds: ['inf', 'pre'] });
        expect(handler.mock.calls[1][0].detail.change.token).not.toBe(handler.mock.calls[0][0].detail.change.token);
        // The records come back holding what was saved, then its answer.
        const now = withExtras();
        el.data = { ...now, rooms: now.rooms.map((r) => (r.id === 'r-tod' ? { ...r, name: 'Toddler room', childCount: 9, displayOrder: null, napStart: null, napEnd: null, ageGroupIds: ['inf', 'pre'] } : r)) };
        await answer(el, handler, 1);
        expect($(el, '.kv-status').textContent).toBe('');
        expect($(el, 'form h2').textContent).toBe('Toddler room');
        // A change refused: said once, by the frame (its alert, SHOW-134), not again on the line;
        // the form kept, marked not saved, with Try again.
        await type(el, 'childCount', '10');
        await leave(el, 'childCount');
        await answer(el, handler, 2, false, 'Child count is too high!');
        expect($(el, '.kv-status').textContent).toBe('');
        expect($(el, '[data-field="childCount"]').value).toBe('10');
        expect($(el, '.kv-actions').textContent).toBe('Try againCancelNot saved yet');
        $(el, '[data-action="try-again"]').click();
        await flush();
        expect(handler).toHaveBeenCalledTimes(4);
        expect(handler.mock.calls[3][0].detail.change.record).toMatchObject({ childCount: 10 });
        // Refused and left as it is: a field left without a change sends nothing more.
        await answer(el, handler, 3, false);
        await leave(el, 'name');
        expect(handler).toHaveBeenCalledTimes(4);
        expect($(el, '.kv-status').textContent).toBe('');
    });

    test('ROOMS-3 SHOW-134 Add room opens an empty editor next in order; the room is made only by its press, once, and the editor then changes it', async () => {
        const el = render();
        const handler = saved(el);
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect($(el, 'form h2').textContent).toBe('New room');
        expect(['name', 'childCount', 'displayOrder', 'napStart', 'napEnd'].map((f) => $(el, `[data-field="${f}"]`).value)).toEqual(['', '', '3', '', '']);
        expect($(el, '[data-field="active"]').checked).toBe(true);
        expect($(el, '[data-note="no-age-group"]').textContent).toBe('Needs its age group before it can be planned.');
        expect($(el, '.kv-actions').textContent).toBe('Add room');
        await type(el, 'name', 'Garden');
        await leave(el, 'name');
        // Fields not reached yet aren't marked as the admin works.
        expect([handler.mock.calls.length, errorOf(el, 'childCount')]).toEqual([0, ['false', '']]);
        await type(el, 'childCount', '0');
        await leave(el, 'childCount');
        await type(el, 'napStart', '12:00');
        await type(el, 'napEnd', '13:30');
        // Savable, but nothing is made until Add room is pressed.
        expect(handler).not.toHaveBeenCalled();
        await addNew(el);
        expect(handler.mock.calls[0][0].detail.change.record).toEqual({
            name: 'Garden', displayOrder: 3, childCount: 0, napStart: '12:00', napEnd: '13:30', openTime: null, closeTime: null, active: true, ageGroupIds: []
        });
        // Still open while Salesforce answers, with what was typed.
        expect($(el, 'form h2').textContent).toBe('New room');
        expect($(el, '[data-field="name"]').value).toBe('Garden');
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        await addNew(el);
        expect(handler).toHaveBeenCalledTimes(1);
        // Records for another change arrive while it is being made: a change finished meanwhile
        // waits, so a second room is never made.
        el.data = withExtras();
        await flush();
        await type(el, 'displayOrder', '4');
        await leave(el, 'displayOrder');
        expect(handler).toHaveBeenCalledTimes(1);
        // The records come back holding it, then the answer: the editor is now its Change editor,
        // and the change finished meanwhile goes to it.
        const before = withExtras();
        el.data = { ...before, rooms: [...before.rooms, { id: 'r-new', name: 'Garden', displayOrder: 3, active: true, childCount: 0, napStart: '12:00', napEnd: '13:30', ageGroupIds: [] }] };
        await flush();
        expect($(el, 'form h2').textContent).toBe('New room');
        await answer(el, handler, 0);
        expect($(el, 'form h2').textContent).toBe('Garden');
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ id: 'r-new', displayOrder: 4 });
        expect(chosenRows(el, 'rooms').map((r) => r.dataset.id)).toEqual(['r-new']);
        $(el, '[data-action="close"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, 'button.kv-row[data-id="r-new"]'));
    });

    test('ROOMS-3 SHOW-134 a new room Salesforce refuses keeps everything typed; Add room sends it again', async () => {
        const el = render();
        const handler = saved(el);
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Garden');
        await type(el, 'childCount', '4');
        await addNew(el);
        // Editing while it waits sends nothing more: it is still being made.
        await type(el, 'childCount', '5');
        await leave(el, 'childCount');
        expect(handler).toHaveBeenCalledTimes(1);
        // Refused: the records come back without it, then the answer; the form keeps its values
        // (including what was typed meanwhile), not saved yet.
        el.data = withExtras();
        await answer(el, handler, 0, false, '  Name: a room called Garden already exists. ');
        expect(handler).toHaveBeenCalledTimes(1);
        expect($(el, '.kv-status').textContent).toBe('');
        expect([$(el, 'form h2').textContent, $(el, '[data-field="name"]').value, $(el, '[data-field="childCount"]').value]).toEqual(['New room', 'Garden', '5']);
        expect($(el, '.kv-actions').textContent).toBe('Add roomCancelNot saved yet');
        // A box ticked makes nothing: only Add room does.
        await tick($(el, 'fieldset input[data-id="tod"]'), true);
        expect(handler).toHaveBeenCalledTimes(1);
        await addNew(el);
        expect(handler).toHaveBeenCalledTimes(2);
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ name: 'Garden', childCount: 5, ageGroupIds: ['tod'] });
        expect(handler.mock.calls[1][0].detail.change.token).not.toBe(handler.mock.calls[0][0].detail.change.token);
        // Closed while it waits: the answer still says so, and nothing reopens.
        $(el, '[data-action="close"]').click();
        await flush();
        const same = withExtras();
        el.data = { ...same, rooms: [...same.rooms, { id: 'r-g', name: 'Garden', active: true, childCount: 5, ageGroupIds: ['tod'] }] };
        await answer(el, handler, 1);
        expect([$(el, 'form'), $(el, '.kv-status').textContent]).toEqual([null, '']);
        // "Saved." is the frame's to say, with Undo (SHOW-134, D200): the line says nothing of it, before or after an Undo.
        el.saved = { token: 'undo-1', ok: false, error: 'Someone changed it since.' };
        await flush();
        expect($(el, '.kv-status').textContent).toBe('');
        el.saved = { token: 'undo-2', ok: true, said: 'Undone: added Garden.' };
        await flush();
        expect($(el, '.kv-status')?.textContent ?? '').toBe('');
    });

    test('ROOMS-3 a new room made but its age-group links refused becomes its Change editor, so it is never made twice', async () => {
        const el = render();
        const navigate = jest.fn();
        el.addEventListener('navigate', navigate);
        const handler = saved(el);
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Garden');
        await type(el, 'childCount', '4');
        await tick($(el, 'fieldset input[data-id="tod"]'), true);
        await addNew(el);
        expect(handler).toHaveBeenCalledTimes(1);
        await type(el, 'childCount', '5');
        // The room was made without its link; then the refusal of the link arrives.
        const before = withExtras();
        el.data = { ...before, rooms: [...before.rooms, { id: 'r-g', name: 'Garden', displayOrder: 3, active: true, childCount: 4, ageGroupIds: [] }] };
        await answer(el, handler, 0, false, 'Age group: insufficient access.');
        expect($(el, '.kv-status').textContent).toBe('');
        expect([$(el, 'form h2').textContent, $(el, '[data-field="childCount"]').value]).toEqual(['Garden', '5']);
        expect($(el, 'fieldset input[data-id="tod"]').checked).toBe(true);
        expect(chosenRows(el, 'rooms').map((r) => r.dataset.id)).toEqual(['r-g']);
        // Leaving for its week sends what was typed since, to the room that was made.
        $(el, '[data-action="open-week"]').click();
        await flush();
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ id: 'r-g', name: 'Garden', childCount: 5, ageGroupIds: ['tod'] });
        expect(navigate).toHaveBeenCalledTimes(1);
    });

    test('ROOMS-3 SHOW-134 an editor closed while its save waits still says the answer: Saved, or the refusal with what was typed kept', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'childCount', '9');
        await submit(el);
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        $(el, 'form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        await answer(el, handler, 0);
        expect([$(el, '.kv-status').textContent, $(el, 'form')]).toEqual(['', null]);
        // Refused after Close: said, and what was typed comes back when it is opened again.
        await chooseRoom(el, 'r-tod');
        await type(el, 'childCount', '7');
        await submit(el);
        $(el, '[data-action="close"]').click();
        await flush();
        await answer(el, handler, 1, false, 'No.');
        expect($(el, '.kv-status').textContent).toBe("Toddlers wasn't saved. Open it again to finish.");
        expect(cells($(el, 'button.kv-row[data-id="r-tod"]'))[2]).toBe('Not saved yet');
        await chooseRoom(el, 'r-tod');
        expect($(el, '[data-field="childCount"]').value).toBe('7');
        // Back still refused: nothing is sent until it is edited or Try again is pressed.
        expect([handler.mock.calls.length, $(el, '.kv-actions').textContent]).toEqual([2, 'Try againCancelNot saved yet']);
        expect($(el, '.kv-status').textContent).toBe("Toddlers wasn't saved.");
        $(el, '[data-action="try-again"]').click();
        await flush();
        expect(handler.mock.calls[2][0].detail.change.record).toMatchObject({ id: 'r-tod', childCount: 7 });
    });

    test('SHOW-134 a draft refused in the open editor and closed comes back refused: nothing sent until edited or Try again', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '11');
        await leave(el, 'childCount');
        await answer(el, handler, 0, false, 'No.');
        $(el, '[data-action="close"]').click();
        await flush();
        await chooseRoom(el, 'r-pre');
        expect([$(el, '[data-field="childCount"]').value, handler.mock.calls.length]).toEqual(['11', 1]);
        await type(el, 'childCount', '12');
        await leave(el, 'childCount');
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ id: 'r-pre', childCount: 12 });
    });

    test('ROOMS-3 changes typed while a new room is saved stay, aimed at the room that arrived', async () => {
        const el = render();
        const handler = saved(el);
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Garden');
        await type(el, 'childCount', '4');
        await addNew(el);
        await type(el, 'childCount', '6');
        const before = withExtras();
        el.data = { ...before, rooms: [...before.rooms, { id: 'r-g', name: 'Garden', displayOrder: 3, active: true, childCount: 4, ageGroupIds: [] }] };
        await answer(el, handler, 0);
        expect([$(el, 'form h2').textContent, $(el, '[data-field="childCount"]').value]).toEqual(['Garden', '6']);
        // Leaving the field saves it, to the room that arrived.
        await leave(el, 'childCount');
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ id: 'r-g', childCount: 6 });
    });

    test('ROOMS-3 a new room saved but not found by its name closes the editor rather than invite a second add', async () => {
        const el = render();
        const handler = saved(el);
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Garden');
        await type(el, 'childCount', '4');
        await addNew(el);
        await answer(el, handler, 0);
        expect($(el, 'form')).toBeNull();
        // Saved: the frame's saved line says so (SHOW-134), so the panel's line doesn't.
        expect($(el, '.kv-status').textContent).toBe('');
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Shed');
        await type(el, 'childCount', '2');
        await addNew(el);
        await type(el, 'childCount', '3');
        await answer(el, handler, 1);
        expect($(el, '.kv-status').textContent).toBe("Your later changes weren't saved.");
    });

    test('ROOMS-3 with no rooms or no age groups yet, Add a room starts at 1 and points to adding an age group', async () => {
        const el = render({ rooms: [{ id: 'x' }], ageGroups: [] });
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect($(el, '[data-field="displayOrder"]').value).toBe('1');
        expect($(el, '[data-note="no-age-group"]').textContent).toBe(
            'No age groups yet.'
        );
        expect(all(el, 'fieldset input')).toHaveLength(0);
        // A room holding nothing but its id opens with every field blank.
        await chooseRoom(el, 'x');
        expect(['name', 'childCount', 'displayOrder', 'napStart', 'napEnd'].map((f) => $(el, `[data-field="${f}"]`).value)).toEqual(['', '', '', '', '']);
        expect($(el, 'form h2').textContent).toBe('(no name)');
    });

    test('ROOMS-4 a room is made inactive, never deleted; nothing on the screen removes a room', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        expect($(el, '#hint-active') ?? $(el, '[id^="hint-active"]')).not.toBeNull();
        expect(el.shadowRoot.textContent).toContain('Past days are kept.');
        await tick($(el, '[data-field="active"]'), false);
        await submit(el);
        expect(handler.mock.calls[0][0].detail.change).toMatchObject({ type: 'saveRecord', kind: 'room', record: { id: 'r-pre', active: false } });
        expect(all(el, 'button').map((b) => b.textContent).join('|')).not.toMatch(/delete|remove/i);
        expect(handler.mock.calls.every((c) => c[0].detail.change.type === 'saveRecord')).toBe(true);
        // An age group can be removed (ROOMS-46); a room's editor never offers it.
        await chooseGroup(el, 'pre');
        expect($(el, 'form').textContent).not.toMatch(/never deleted/);
        expect($(el, '[data-action="remove-age-group"]').textContent).toBe('Remove age group');
    });

    test('ROOMS-6 an age group is changed or added, with a blank nap figure meaning the same', async () => {
        const el = render();
        const handler = saved(el);
        await chooseGroup(el, 'tod');
        expect(['name', 'childrenPerTeacher', 'napChildrenPerTeacher'].map((f) => $(el, `[data-field="${f}"]`).value)).toEqual(['Toddlers', '4', '8']);
        await type(el, 'childrenPerTeacher', '5');
        await type(el, 'napChildrenPerTeacher', '');
        await submit(el);
        expect(handler.mock.calls[0][0].detail.change).toEqual({
            type: 'saveRecord', kind: 'ageGroup', record: { id: 'tod', name: 'Toddlers', childrenPerTeacher: 5, napChildrenPerTeacher: null }, token: expect.any(String)
        });
        $(el, '[data-action="add-age-group"]').click();
        await flush();
        expect($(el, 'form h2').textContent).toBe('New age group');
        expect($(el, '[data-note="use"]')).toBeNull();
        await type(el, 'name', 'Fours');
        await type(el, 'childrenPerTeacher', '12');
        await type(el, 'napChildrenPerTeacher', '24');
        // Enter on a new one makes nothing; Add age group does.
        await submit(el);
        expect(handler).toHaveBeenCalledTimes(1);
        await addNew(el);
        expect(handler.mock.calls[1][0].detail.change.record).toEqual({ name: 'Fours', childrenPerTeacher: 12, napChildrenPerTeacher: 24 });
        // Open, waiting for Salesforce, until it arrives (ROOMS-3's rule for every new record).
        expect([$(el, 'form h2').textContent, $(el, '.kv-status').textContent]).toEqual(['New age group', 'Saving…']);
    });
});

describe('the editor and the records', () => {
    test('ROOMS-3 with a room at display order 9999, Add room fills in 9999, which Save takes', async () => {
        const data = withExtras();
        data.rooms = [...data.rooms, { id: 'r-last', name: 'Last', displayOrder: 9999, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        const el = render(data);
        const handler = saved(el);
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect($(el, '[data-field="displayOrder"]').value).toBe('9999');
        await type(el, 'name', 'Brand new');
        await type(el, 'childCount', '4');
        await addNew(el);
        expect(errorOf(el, 'displayOrder')).toEqual(['false', '']);
        expect(handler.mock.calls[0][0].detail.change.record.displayOrder).toBe(9999);
    });

    test('ROOMS-3 SHOW-134 records that change the open room: fields not typed in follow them (as Undo brings back); typing stays and the change is said in words', async () => {
        const data = withExtras();
        const el = render(data);
        const handler = saved(el);
        const status = () => $(el, '[role="status"]').textContent;
        await chooseRoom(el, 'r-pre');
        await type(el, 'name', 'Pre-K Blue');
        const changed = (fields) => ({ ...data, rooms: data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ...fields } : r)) });
        el.data = changed({ childCount: 14 });
        await flush();
        expect([$(el, '[data-field="name"]').value, $(el, '[data-field="childCount"]').value]).toEqual(['Pre-K Blue', '14']);
        expect(status()).toBe('Pre-K was changed elsewhere. Please check it before saving.');
        el.data = changed({ childCount: 14 }); // the same records again: nothing new
        await flush();
        await leave(el, 'name');
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ name: 'Pre-K Blue', childCount: 14 });
        // While the save waits, the records it brings never count as a change made elsewhere.
        el.data = changed({ childCount: 14, name: 'Pre-K Blue' });
        await flush();
        await answer(el, handler, 0);
        expect(status()).toBe('');
        // Undo of that change: the records bring back the old values and, nothing typed, the form
        // follows them quietly, age groups included; there is nothing to save.
        el.data = changed({ childCount: 12, name: 'Pre-K', ageGroupIds: ['pre', 'tod'] });
        await flush();
        expect([$(el, '[data-field="name"]').value, $(el, '[data-field="childCount"]').value]).toEqual(['Pre-K', '12']);
        // "Saved." no longer holds once the Undo has reached the form.
        expect(status()).toBe('');
        await submit(el);
        await leave(el, 'name');
        expect(handler).toHaveBeenCalledTimes(1);
    });

    test('ROOMS-3 an age group with no name changed elsewhere is named in the center\'s words; one gone from the records is left as it is', async () => {
        const data = withExtras({ ageGroups: [...smallCenter().ageGroups, { id: 'blank', name: ' ', childrenPerTeacher: 5 }] });
        const el = render(data);
        await chooseGroup(el, 'blank');
        await type(el, 'napChildrenPerTeacher', '9');
        el.data = { ...data, words: { ageGroup: 'class' }, ageGroups: data.ageGroups.map((g) => (g.id === 'blank' ? { ...g, childrenPerTeacher: 6 } : g)) };
        await flush();
        expect($(el, '[data-field="childrenPerTeacher"]').value).toBe('6');
        expect($(el, '[role="status"]').textContent).toBe('This class was changed elsewhere. Please check it before saving.');
        el.data = { ...data, ageGroups: smallCenter().ageGroups };
        await flush();
        expect($(el, '[data-field="napChildrenPerTeacher"]').value).toBe('9');
    });
});

describe('checks before saving', () => {
    test('ROOMS-5 a room is checked as Salesforce checks it, in words beside each field, and nothing is sent', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'name', '   ');
        await type(el, 'childCount', '-1');
        await type(el, 'displayOrder', '1.5');
        await type(el, 'napStart', '12:32');
        await type(el, 'napEnd', '14:30');
        await submit(el);
        expect(handler).not.toHaveBeenCalled();
        expect($(el, 'form p[aria-live]').textContent).toBe('4 things to fix before saving.');
        expect($(el, 'form [role="alert"]')).toBeNull();
        expect(errorOf(el, 'name')).toEqual(['true', 'Give the room a name.']);
        expect(errorOf(el, 'childCount')).toEqual(['true', 'Child count must be a whole number from 0 to 9999.']);
        expect(errorOf(el, 'displayOrder')).toEqual(['true', 'Display order must be a whole number from 0 to 9999, or blank.']);
        expect(errorOf(el, 'napStart')).toEqual(['true', 'Nap start must be on a 5-minute mark (for example 12:30 or 12:35).']);
        expect(errorOf(el, 'napEnd')).toEqual(['false', '']);
        expect($(el, 'form h2').textContent).toBe('Toddlers');
    });

    test('ROOMS-5 nap times both or neither, the end after the start, a child count needed, names and numbers within Salesforce sizes', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'napEnd', '');
        await submit(el);
        expect(errorOf(el, 'napEnd')).toEqual(['true', 'Enter both nap times, or neither.']);
        await type(el, 'napEnd', '12:30');
        await submit(el);
        expect(errorOf(el, 'napEnd')).toEqual(['true', 'Nap end must be after nap start.']);
        await type(el, 'napStart', '');
        await submit(el);
        expect(errorOf(el, 'napStart')).toEqual(['true', 'Enter both nap times, or neither.']);
        // The child count emptied first, so the nap made right sends nothing either.
        await type(el, 'childCount', '');
        await type(el, 'napStart', '12:00');
        await type(el, 'name', 'x'.repeat(81));
        await type(el, 'displayOrder', '10000');
        await submit(el);
        expect(errorOf(el, 'napStart')).toEqual(['false', '']);
        expect(errorOf(el, 'childCount')).toEqual(['true', 'Enter the child count (0 or more).']);
        expect(errorOf(el, 'name')).toEqual(['true', 'Use 80 characters or fewer.']);
        expect(errorOf(el, 'displayOrder')[0]).toBe('true');
        await type(el, 'childCount', '10000');
        await submit(el);
        expect(errorOf(el, 'childCount')[1]).toBe('Child count must be a whole number from 0 to 9999.');
        expect(handler).not.toHaveBeenCalled();
    });

    test('ROOMS-5 an age group\'s ratio is a whole number 1 or more, and the nap figure blank or 1 or more', async () => {
        const el = render();
        const handler = saved(el);
        await chooseGroup(el, 'tod');
        await type(el, 'childrenPerTeacher', '0');
        await type(el, 'napChildrenPerTeacher', '0');
        await submit(el);
        expect(errorOf(el, 'childrenPerTeacher')).toEqual(['true', 'Children per teacher must be a whole number from 1 to 999.']);
        expect(errorOf(el, 'napChildrenPerTeacher')).toEqual(['true', 'Nap children per teacher must be a whole number from 1 to 999, or blank.']);
        await type(el, 'childrenPerTeacher', '');
        await type(el, 'napChildrenPerTeacher', '1000');
        await submit(el);
        expect(errorOf(el, 'childrenPerTeacher')[1]).toBe('Enter children per teacher (1 or more).');
        expect(errorOf(el, 'napChildrenPerTeacher')[0]).toBe('true');
        expect(handler).not.toHaveBeenCalled();
        // Typed back to what is saved: nothing is wrong, and nothing to send.
        await type(el, 'childrenPerTeacher', '4');
        await type(el, 'napChildrenPerTeacher', '8');
        await submit(el);
        expect(handler).not.toHaveBeenCalled();
        expect($(el, 'form p[aria-live]')).toBeNull();
        await type(el, 'napChildrenPerTeacher', '9');
        await submit(el);
        expect(handler).toHaveBeenCalledTimes(1);
    });
});

describe('words and access', () => {
    test("ROOMS-12 every term comes from the center's words; a missing name shows as (no name)", async () => {
        const words = { room: 'class', rooms: 'classes', ageGroup: 'age band', ratio: 'ratio', nap: 'rest', teacher: 'educator' };
        const el = render(withExtras({ words, rooms: [...smallCenter().rooms, { id: 'r-x', name: '  ', active: true, childCount: 2, ageGroupIds: [] }] }));
        expect(heading($(el, '#rooms-title, [id^="rooms-title"]'))[0]).toBe('Classes · 3');
        expect(heading($(el, '[data-list="ageGroups"] h2'))[0]).toBe('Age bands · 3');
        expect($(el, '[data-action="add-room"]').textContent).toBe('Add class');
        expect($(el, '[data-action="add-age-group"]').textContent).toBe('Add age band');
        expect(cells(rows(el, 'rooms')[0])).toEqual(['(no name)', '2 children · no rest', '']);
        expect(cells(rows(el, 'rooms')[1])[1]).toBe('8 children · rest 12:30 to 2:30 PM');
        expect(all(el, '[data-list="rooms"] h3').map((h) => h.textContent)).toEqual(['No age band · 1', 'Toddlers · 1', 'Pre-K · 1']);
        expect(rows(el, 'ageGroups').map((r) => cells(r)[1])).toEqual([
            '1 to 4, rest 1 to 8 · used by 1 class', '1 to 10, rest same · used by 1 class', '1 to 3, rest 1 to 3 · used by 0 classes'
        ]);
        await chooseRoom(el, 'r-x');
        expect($(el, 'form h2').textContent).toBe('(no name)');
        expect($(el, '[data-action="open-week"]').getAttribute('aria-label')).toBe('Open its week: (no name)');
        expect($(el, 'form').textContent).toContain('Needs its age band before it can be planned.');
        expect($(el, 'form').textContent).toContain('Past days are kept.');
        // Labels, those inside Kvell's time fields (U5) included, in the form's order.
        const labels = all(el, 'form .kv-field > label, form c-kvell-time-field').map((n) => (isKvellField(n) ? labelOf(n) : n.textContent));
        expect(labels).toEqual(['Name (required)', 'Child count (required)', 'Display order', 'Opens', 'Closes', 'Rest start', 'Rest end']);
        await type(el, 'napStart', '12:00');
        await submit(el);
        expect(errorOf(el, 'napEnd')[1]).toBe('Enter both rest times, or neither.');
        await chooseGroup(el, 'tod');
        expect(all(el, 'form .kv-field > label').map((s) => s.textContent)).toEqual(['Name (required)', 'Class Ratio (required)', 'Rest Ratio']);
        expect($(el, '[data-action="remove-age-group"]').textContent).toBe('Remove age band');
        expect($(el, '[data-panel="summary"]')).toBeNull();
    });

    test('ROOMS-12 no "a" or "an" is guessed from a word\'s spelling, so words like unit or hour room read right', async () => {
        const el = render(withExtras({ words: { room: 'unit', rooms: 'units', ageGroup: 'hour group' }, ageGroups: [] }));
        expect($(el, '[data-action="add-room"]').textContent).toBe('Add unit');
        expect($(el, '[data-action="add-age-group"]').textContent).toBe('Add hour group');
        expect($(el, '[data-panel="summary"] h2').textContent).toMatch(/^Setup needs · \d+$/);
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect($(el, 'form h2').textContent).toBe('New unit');
        expect($(el, '[data-note="no-age-group"]').textContent).toBe(
            'No hour groups yet.'
        );
        expect(el.shadowRoot.textContent).not.toMatch(/\b(a|an) (unit|hour)/i);
    });

    test('ROOMS-12 a center\'s own plural for age groups is used where it is set (an irregular word)', async () => {
        const el = render(withExtras({ words: { ageGroup: 'child', ageGroups: ' children ' } }));
        expect(heading($(el, '[data-list="ageGroups"] h2'))[0]).toBe('Children · 3');
        await chooseRoom(el, 'r-tod');
        expect($(el, 'fieldset legend').textContent).toBe('Children');
        await chooseGroup(el, 'tod');
        expect($(el, '[data-action="remove-age-group"]').textContent).toBe('Remove child');
        expect(el.shadowRoot.textContent).not.toMatch(/childs/i);
    });

    test('ROOMS-12 plurals follow the word', () => {
        const el = render(withExtras({ words: { ageGroup: 'class', room: 'family', rooms: 'families' }, ageGroups: [] }));
        expect($(el, '[data-action="add-age-group"]').textContent).toBe('Add class');
        expect(heading($(el, '[data-list="ageGroups"] h2'))[0]).toBe('Classes · 0');
        expect($(el, '[data-list] .kv-empty').textContent).toBe('No classes yet.');
    });

    test('ROOMS-13 keyboard and screen reader: named buttons, labelled inputs, errors tied to fields, focus to the first error, Escape closes', async () => {
        const el = render();
        await chooseRoom(el, 'r-tod');
        for (const input of all(el, 'form input')) {
            const label = input.closest('label') ?? $(el, `label[for="${input.id}"]`);
            expect([input.dataset.field ?? input.dataset.id, label?.textContent.trim() || '']).not.toContainEqual('');
        }
        // A text input's name is its label alone; errors and hints are its description.
        expect($(el, `label[for="${$(el, '[data-field="childCount"]').id}"]`).textContent).toBe('Child count (required)');
        for (const button of all(el, 'button')) expect((button.getAttribute('aria-label') ?? button.textContent).trim()).not.toBe('');
        expect($(el, 'fieldset legend').textContent).toBe('Age groups');
        await type(el, 'childCount', 'x');
        await type(el, 'napEnd', '');
        await submit(el);
        const input = $(el, '[data-field="childCount"]');
        const described = input.getAttribute('aria-describedby').split(' ');
        const ids = described.map((id) => el.shadowRoot.querySelector(`[id="${id}"]`)?.textContent);
        expect(ids).toEqual(['Enter the child count (0 or more).', 'The most children in the room.']);
        expect(el.shadowRoot.activeElement).toBe(input);
        expect($(el, '[data-field="name"]').getAttribute('aria-describedby')).toBeNull();
        $(el, 'form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        await flush();
        expect($(el, 'form')).not.toBeNull();
        $(el, 'form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, 'form')).toBeNull();
        await chooseRoom(el, 'r-pre');
        expect($(el, '[data-field="name"]').getAttribute('aria-invalid')).toBe('false');
        $(el, '[data-action="close"]').click();
        await flush();
        expect($(el, 'form')).toBeNull();
        expect(chosenRows(el, 'rooms')).toHaveLength(0);
    });

    test('ROOMS-13 with several errors, focus moves to the first in the form\'s order (child count before display order)', async () => {
        const el = render();
        await chooseRoom(el, 'r-tod');
        expect(all(el, 'form [data-field]').map((i) => i.dataset.field).slice(0, 3)).toEqual(['name', 'childCount', 'displayOrder']);
        await type(el, 'displayOrder', '1.5');
        await type(el, 'childCount', '-1');
        await submit(el);
        expect([errorOf(el, 'childCount')[0], errorOf(el, 'displayOrder')[0]]).toEqual(['true', 'true']);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-field="childCount"]'));
        await type(el, 'childCount', '8');
        await type(el, 'napEnd', '');
        await submit(el);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-field="displayOrder"]'));
    });

    test('ROOMS-13 a field\'s error goes as soon as that field changes; the others stay until the next change finished checks them again', async () => {
        const el = render();
        await chooseRoom(el, 'r-tod');
        await type(el, 'childCount', '-1');
        await type(el, 'displayOrder', '1.5');
        await type(el, 'napStart', '12:32');
        await submit(el);
        expect(errorOf(el, 'childCount')).toEqual(['true', 'Child count must be a whole number from 0 to 9999.']);
        await type(el, 'childCount', '8');
        expect(errorOf(el, 'childCount')).toEqual(['false', '']);
        expect(errorOf(el, 'displayOrder')[0]).toBe('true');
        expect($(el, 'form p[aria-live]').textContent).toBe('2 things to fix before saving.');
        // The nap times share their errors: changing the end clears the start's too, until that
        // change is finished and the start, still off its mark, is checked again.
        expect(errorOf(el, 'napStart')[0]).toBe('true');
        await typeInto($(el, '[data-field="napEnd"]'), '14:35', { how: 'input' });
        await type(el, 'displayOrder', '2');
        expect(errorOf(el, 'displayOrder')).toEqual(['false', '']);
        await type(el, 'napStart', '12:30');
        expect(errorOf(el, 'napStart')).toEqual(['false', '']);
        expect($(el, 'form p[aria-live]')).toBeNull();
        // Enter checks everything again.
        await type(el, 'childCount', 'many');
        await submit(el);
        expect(errorOf(el, 'childCount')[0]).toBe('true');
    });

    test('ROOMS-13 opening the editor moves focus to its heading; closing it returns focus to the button that opened it', async () => {
        const el = render();
        const saveHandler = saved(el);
        await chooseRoom(el, 'r-pre');
        await flush();
        const heading = $(el, 'form h2');
        expect([el.shadowRoot.activeElement, heading.getAttribute('tabindex')]).toEqual([heading, '-1']);
        $(el, 'form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, 'button.kv-row[data-id="r-pre"]'));
        await chooseGroup(el, 'tod');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-list="ageGroups"] button.kv-row[data-id="tod"]'));
        // Add: a new one saves as the admin works, and focus stays where they are, in the form,
        // while it is made and once it arrives as its Change editor.
        $(el, '[data-action="add-age-group"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, 'form h2'));
        await type(el, 'name', 'Fours');
        await type(el, 'childrenPerTeacher', '12');
        const ratio = $(el, '[data-field="childrenPerTeacher"]');
        ratio.focus();
        await addNew(el);
        await flush();
        expect(el.shadowRoot.activeElement).toBe(ratio);
        const now = withExtras();
        el.data = { ...now, ageGroups: [...now.ageGroups, { id: 'g4', name: 'Fours', childrenPerTeacher: 12, napChildrenPerTeacher: null }] };
        await flush();
        await answer(el, saveHandler, 0);
        expect([$(el, 'form h2').textContent, el.shadowRoot.activeElement]).toEqual(['Fours', $(el, '[data-field="childrenPerTeacher"]')]);
        expect([$(el, '[data-field="childrenPerTeacher"]').value, $(el, '[data-field="napChildrenPerTeacher"]').value]).toEqual(['12', '']);
        $(el, 'form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-list="ageGroups"] button.kv-row[data-id="g4"]'));
        $(el, '[data-action="add-room"]').click();
        await flush();
        $(el, '[data-action="close"]').click();
        await flush();
        expect(barFocusedOn(el, 'add-room')).toBe(true);
    });

    test('ROOMS-13 if the button that opened the editor has gone, closing it moves focus nowhere and nothing breaks', async () => {
        const el = render();
        await chooseRoom(el, 'r-mix');
        el.data = { ...withExtras(), rooms: withExtras().rooms.filter((r) => r.id !== 'r-mix') };
        await flush();
        $(el, '[data-action="close"]').click();
        await flush();
        expect($(el, 'form')).toBeNull();
        expect(el.shadowRoot.activeElement).toBeNull();
    });
});

describe('rooms after the round 3 review', () => {
    // The screen's one search, in the heading card, hands what is typed to the list (SHOW-65, D155).
    const search = async (el, text) => {
        el.query = text;
        await flush();
    };

    test('ROOMS-15 the screen\'s one search keeps the rooms whose name holds what is typed, says when none does, and Close goes to Add room when it hides the row', async () => {
        const el = render();
        expect($(el, '[data-search]')).toBeNull();
        await search(el, ' pre ');
        expect(rows(el, 'rooms').map((r) => cells(r)[0])).toEqual(['Pre-K']);
        // The count is of every room, not only those found.
        expect(heading($(el, '[data-list="rooms"] h2'))[0]).toBe('Rooms · 4');
        await chooseRoom(el, 'r-pre');
        await search(el, 'tod');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(barFocusedOn(el, 'add-room')).toBe(true);
        await search(el, 'zzz');
        expect([rows(el, 'rooms'), $(el, '[data-list="rooms"] .kv-empty').textContent, $(el, '[data-list="rooms"] .kv-empty').getAttribute('role')])
            .toEqual([[], 'No rooms match "zzz".', 'status']);
        // Age groups are never filtered by it.
        expect(rows(el, 'ageGroups')).toHaveLength(3);
        // A row the search shows still gets its focus back.
        await search(el, '');
        await chooseRoom(el, 'r-tod');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(rows(el, 'rooms').find((r) => r.dataset.id === 'r-tod'));
    });

    test('ROOMS-3 SHOW-134 there is no Save to press: Enter in a field saves, and the footer shows only while something isn\'t saved', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        expect([$(el, '[data-action="save"]'), $(el, '.kv-actions')]).toEqual([null, null]);
        await chooseGroup(el, 'tod');
        expect($(el, '[data-action="save"]')).toBeNull();
        await type(el, 'childrenPerTeacher', '5');
        expect(handler).not.toHaveBeenCalled();
        await submit(el);
        expect(handler.mock.calls[0][0].detail.change).toMatchObject({ kind: 'ageGroup', record: { id: 'tod', childrenPerTeacher: 5 } });
    });
});

describe('the side panel', () => {
    test('ROOMS-2 below 1180px the panel is the shared drawer, open only while one is chosen, with no placeholder under the list', async () => {
        const el = render();
        // Nothing chosen: the panel holds the placeholder, which the shared drawer rule hides when narrow.
        expect($(el, 'aside').className).toBe('side kv-panel');
        expect($(el, 'aside').getAttribute('aria-label')).toBe('Editor');
        await chooseRoom(el, 'r-pre');
        expect([$(el, 'aside').className, $(el, 'aside').getAttribute('aria-label')]).toEqual(['side kv-panel kv-panel-open', 'Pre-K']);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        const narrow = shared.slice(shared.indexOf('@media (max-width: 1179.98px)'));
        expect(narrow).toMatch(/\.kv-panel\.kv-panel-open \{[^}]*position: fixed;[^}]*right: 0;[^}]*width: min\(var\(--kv-panel-width\), 100%\);[^}]*overflow-y: auto;[^}]*box-shadow: var\(--kv-shadow-overlay/);
        expect(narrow).toMatch(/\.kv-panel:not\(\.kv-panel-open\) > :not\(\.kv-status\) \{\s*display: none;/);
        expect(shared).toMatch(/\n\.kv-panel \{[^}]*position: sticky;[^}]*overflow-y: auto;/);
        // The age group editor's kind line, and a new one's title says what it is with no kind line.
        await chooseGroup(el, 'tod');
        expect([...$(el, 'form .kv-panel-heading').children].map((c) => c.textContent)).toEqual(['Toddlers', 'Age group']);
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect([...$(el, 'form .kv-panel-heading').children].map((c) => c.textContent)).toEqual(['New room']);
        expect($(el, '[data-action="close"]').getAttribute('aria-label')).toBe('Close New room');
    });

    test('ROOMS-13 SHOW-134 Close puts the panel away, saving what can be saved and keeping what can\'t, and returns focus to the row', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '11');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-pre', childCount: 11 });
        expect($(el, 'form')).toBeNull();
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        await answer(el, handler, 0);
        expect($(el, '.kv-status').textContent).toBe('');
        expect(el.shadowRoot.activeElement).toBe($(el, 'button.kv-row[data-id="r-pre"]'));
        expect($(el, 'aside').className).toBe('side kv-panel');
        // What can't be saved yet is kept, said, and marked on its row; choosing it again brings it back.
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '-1');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(handler).toHaveBeenCalledTimes(1);
        expect($(el, '.kv-status').textContent).toBe("Your changes to Pre-K aren't saved yet.");
        expect(cells($(el, 'button.kv-row[data-id="r-pre"]'))[2]).toBe('Not saved yet');
        await chooseRoom(el, 'r-pre');
        expect([$(el, '[data-field="childCount"]').value, errorOf(el, 'childCount')[0]]).toEqual(['-1', 'true']);
        expect($(el, '.kv-status').textContent).toBe("Not saved yet. Please check what's marked.");
        // A new one typed in and closed: kept too, focus back on Add, which brings it back.
        $(el, '[data-action="add-age-group"]').click();
        await flush();
        await type(el, 'name', 'Fours');
        $(el, 'form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.kv-status').textContent).toBe("The new age group isn't added yet.");
        expect(barFocusedOn(el, 'add-age-group')).toBe(true);
        $(el, '[data-action="add-age-group"]').click();
        await flush();
        expect($(el, '[data-field="name"]').value).toBe('Fours');
        // Nothing typed: closing says nothing.
        $(el, '[data-action="cancel"]').click();
        await flush();
        await chooseGroup(el, 'pre');
        $(el, '[data-action="close"]').click();
        await flush();
        expect($(el, '.kv-status').textContent).toBe('');
    });

    test('ROOMS-13 Cancel is offered only with changes held unsaved, and puts back what is saved with the panel kept open', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        expect($(el, '[data-action="cancel"]')).toBeNull();
        await type(el, 'name', 'Pre-K Blue');
        await type(el, 'childCount', 'x');
        await submit(el);
        expect(handler).not.toHaveBeenCalled();
        expect($(el, '.kv-actions').textContent).toBe('CancelNot saved yet');
        $(el, '[data-action="cancel"]').click();
        await flush();
        expect([$(el, '[data-field="name"]').value, $(el, '[data-field="childCount"]').value, errorOf(el, 'childCount')[0]]).toEqual(['Pre-K', '10', 'false']);
        expect($(el, 'form h2').textContent).toBe('Pre-K');
        expect(el.shadowRoot.activeElement).toBe($(el, 'form h2'));
        expect($(el, '[data-action="cancel"]')).toBeNull();
        // A new room that can't be saved yet: Cancel drops it and closes, as there is nothing saved to go back to.
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Garden');
        await leave(el, 'name');
        $(el, '[data-action="cancel"]').click();
        await flush();
        expect($(el, 'form')).toBeNull();
        expect(barFocusedOn(el, 'add-room')).toBe(true);
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect($(el, '[data-field="name"]').value).toBe('');
    });

    test('ROOMS-5 the fields that must be filled say so in their label and to screen readers', async () => {
        const el = render();
        await chooseRoom(el, 'r-pre');
        expect(all(el, '[aria-required="true"]').map((i) => i.dataset.field)).toEqual(['name', 'childCount']);
        await chooseGroup(el, 'pre');
        expect(all(el, '[aria-required="true"]').map((i) => i.dataset.field)).toEqual(['name', 'childrenPerTeacher']);
    });
});

describe('SHOW-134 Rooms save as the admin works', () => {
    test('SHOW-134 a field left saves the change once it can be saved, once', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '12');
        expect(handler).not.toHaveBeenCalled();
        await leave(el, 'childCount');
        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler.mock.calls[0][0].detail.change).toMatchObject({ type: 'saveRecord', kind: 'room', record: { id: 'r-pre', childCount: 12 } });
        // Left again with nothing new: nothing more is sent.
        await leave(el, 'childCount');
        await answer(el, handler, 0);
        await leave(el, 'childCount');
        expect(handler).toHaveBeenCalledTimes(1);
        expect([$(el, '.kv-status').textContent, $(el, '.kv-status').getAttribute('role')]).toEqual(['', 'status']);
    });

    test('SHOW-134 a draft that can\'t be saved sends nothing, shows its error tied to its field, and survives leaving the screen and coming back', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '-1');
        await leave(el, 'childCount');
        expect(handler).not.toHaveBeenCalled();
        const input = $(el, '[data-field="childCount"]');
        const tied = input.getAttribute('aria-describedby').split(' ')[0];
        expect([input.getAttribute('aria-invalid'), tied]).toEqual(['true', expect.stringMatching(/^error-childCount/)]);
        expect(el.shadowRoot.querySelector(`[id="${tied}"]`).textContent).toBe('Child count must be a whole number from 0 to 9999.');
        expect($(el, '.kv-actions').textContent).toBe('CancelNot saved yet');
        // The screen goes (the frame shows another), and comes back.
        document.body.removeChild(el);
        const back = render();
        const again = saved(back);
        expect(cells($(back, 'button.kv-row[data-id="r-pre"]'))[2]).toBe('Not saved yet');
        await chooseRoom(back, 'r-pre');
        expect([$(back, '[data-field="childCount"]').value, errorOf(back, 'childCount')[0]]).toEqual(['-1', 'true']);
        await type(back, 'childCount', '9');
        await leave(back, 'childCount');
        expect(again.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-pre', childCount: 9 });
    });

    test('SHOW-134 a new room kept unsaved comes back on Add; a change finished before leaving is sent, never kept', async () => {
        const el = render();
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Garden');
        document.body.removeChild(el);
        const back = render();
        $(back, '[data-action="add-room"]').click();
        await flush();
        expect([$(back, 'form h2').textContent, $(back, '[data-field="name"]').value]).toEqual(['New room', 'Garden']);
        // Every error shows when it comes back, so nothing waits unseen.
        expect(errorOf(back, 'childCount')).toEqual(['true', 'Enter the child count (0 or more).']);
    });
});

describe('SHOW-134 review: nothing typed is lost, nothing old written back', () => {
    test('SHOW-134 a change finished while a save waits is sent once that save is answered, even after Close', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'name', 'Renamed');
        await leave(el, 'name');
        await type(el, 'childCount', '9');
        await leave(el, 'childCount');
        expect(handler).toHaveBeenCalledTimes(1);
        $(el, '[data-action="close"]').click();
        await flush();
        expect(cells($(el, 'button.kv-row[data-id="r-tod"]'))[2]).toBe('Not saved yet');
        await answer(el, handler, 0);
        expect(handler).toHaveBeenCalledTimes(2);
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ id: 'r-tod', name: 'Renamed', childCount: 9 });
        expect($(el, '.kv-status').textContent).toBe('Saving…');
        await answer(el, handler, 1);
        expect([$(el, '.kv-status').textContent, cells($(el, 'button.kv-row[data-id="r-tod"]'))[2]]).toEqual(['', '']);
    });

    test('SHOW-134 choosing another room while a save waits: its answer is still said, and a refusal keeps every change typed', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'name', 'Renamed');
        await leave(el, 'name');
        await type(el, 'childCount', '9');
        await leave(el, 'childCount');
        await chooseRoom(el, 'r-pre');
        await answer(el, handler, 0, false, 'No.');
        expect($(el, '.kv-status').textContent).toBe("Renamed wasn't saved. Open it again to finish.");
        expect(handler).toHaveBeenCalledTimes(1);
        await chooseRoom(el, 'r-tod');
        expect([$(el, '[data-field="name"]').value, $(el, '[data-field="childCount"]').value, handler.mock.calls.length]).toEqual(['Renamed', '9', 1]);
        $(el, '[data-action="try-again"]').click();
        await flush();
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ name: 'Renamed', childCount: 9 });
    });

    test('SHOW-134 opening a room again while its save still waits takes that save back: answered there, never sent twice', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'childCount', '9');
        await leave(el, 'childCount');
        await chooseRoom(el, 'r-pre');
        await chooseRoom(el, 'r-tod');
        expect([$(el, '[data-field="childCount"]').value, $(el, '.kv-status').textContent, handler.mock.calls.length]).toEqual(['9', 'Saving…', 1]);
        await type(el, 'name', 'Renamed');
        await leave(el, 'name');
        await answer(el, handler, 0);
        expect(handler).toHaveBeenCalledTimes(2);
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ name: 'Renamed', childCount: 9 });
    });

    test('SHOW-134 leaving the screen while a save waits keeps the change finished after it, and what was sent, until it is known saved', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'name', 'Renamed');
        await leave(el, 'name');
        await type(el, 'childCount', '9');
        await leave(el, 'childCount');
        document.body.removeChild(el);
        const back = render();
        expect(cells($(back, 'button.kv-row[data-id="r-tod"]'))[2]).toBe('Not saved yet');
        await chooseRoom(back, 'r-tod');
        expect([$(back, '[data-field="name"]').value, $(back, '[data-field="childCount"]').value]).toEqual(['Renamed', '9']);
        expect(handler).toHaveBeenCalledTimes(1);
    });

    test('D93 SHOW-134 refused over another admin\'s change: the fields not typed take their value, so Try again never writes back the old one', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'name', 'Mine');
        await leave(el, 'name');
        // Jordan changed the child count meanwhile: the door refuses, the records reload, then the answer comes.
        const theirs = withExtras();
        el.data = { ...theirs, rooms: theirs.rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount: 15 } : r)) };
        await answer(el, handler, 0, false, 'Jordan changed Toddlers at 9:12 AM since you opened it. Nothing was saved.');
        expect($(el, '[data-field="childCount"]').value).toBe('15');
        await leave(el, 'childCount');
        expect(handler).toHaveBeenCalledTimes(1);
        $(el, '[data-action="try-again"]').click();
        await flush();
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ name: 'Mine', childCount: 15 });
    });

    test('D93 SHOW-134 another admin changes a field typed here: said, held, sent only by a further edit or Try again', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '11');
        const theirs = withExtras();
        el.data = { ...theirs, rooms: theirs.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: 14 } : r)) };
        await flush();
        expect([$(el, '[data-field="childCount"]').value, $(el, '.kv-status').textContent]).toEqual(['11', 'Pre-K was changed elsewhere. Please check it before saving.']);
        await leave(el, 'childCount');
        expect(handler).not.toHaveBeenCalled();
        expect($(el, '.kv-status').textContent).toBe('Pre-K was changed elsewhere. Please check it before saving.');
        $(el, '[data-action="try-again"]').click();
        await flush();
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-pre', childCount: 11 });
    });

    test('SETUP-77 SHOW-134 a time that can\'t be read is never saved as blank; Escape while typing a time keeps it', async () => {
        const data = withExtras();
        data.rooms = data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, openTime: '06:30' } : r));
        const el = render(data);
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'openTime', 'seven-ish');
        expect(handler).not.toHaveBeenCalled();
        expect(errorOf(el, 'openTime')[0]).toBe('true');
        await typeInto($(el, '[data-field="openTime"]'), '8:15 AM', { how: 'escape' });
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-tod', openTime: '08:15' });
        expect($(el, 'form')).toBeNull();
    });

    test('SHOW-134 D200 the line never says "Saved." (the frame does, once), nor after an edit that can\'t be saved', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-pre');
        await type(el, 'childCount', '11');
        await leave(el, 'childCount');
        await answer(el, handler, 0);
        expect($(el, '.kv-status').textContent).toBe('');
        await type(el, 'childCount', '-1');
        await leave(el, 'childCount');
        expect($(el, '.kv-status').textContent).toBe('');
    });
});

describe('SHOW-134 re-review: saves outlive the screen; a new room is never made twice', () => {
    const addBlue = async (el) => {
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Blue');
        await type(el, 'childCount', '10');
        await addNew(el);
        await type(el, 'displayOrder', '7');
        await leave(el, 'displayOrder');
    };
    const withBlue = () => {
        const data = withExtras();
        return { ...data, rooms: [...data.rooms, { id: 'r-blue', name: 'Blue', displayOrder: 3, childCount: 10, active: true, ageGroupIds: [] }] };
    };

    test('SHOW-134 leaving while a new room is being made, back before its answer: Add room takes that save back and never makes it twice', async () => {
        const el = render();
        const handler = saved(el);
        await addBlue(el);
        expect(handler).toHaveBeenCalledTimes(1);
        document.body.removeChild(el);
        const back = render();
        const again = saved(back);
        $(back, '[data-action="add-room"]').click();
        await flush();
        expect([$(back, '[data-field="name"]').value, $(back, '.kv-status').textContent]).toEqual(['Blue', 'Saving…']);
        await addNew(back);
        expect(again).not.toHaveBeenCalled();
        // Its answer comes here: the room that arrived, and the change typed after the press goes to it.
        back.data = withBlue();
        back.saved = { token: handler.mock.calls[0][0].detail.change.token, ok: true };
        await flush();
        await flush();
        expect($(back, 'form h2').textContent).toBe('Blue');
        expect(again.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-blue', displayOrder: 7 });
    });

    test('SHOW-134 leaving while a new room is being made, its answer heard by the frame: back, Add room opens the room made, never a second Add', async () => {
        const el = render();
        const handler = saved(el);
        await addBlue(el);
        document.body.removeChild(el);
        // The frame hears the answer while Rooms is gone.
        expect(frameHeard({ token: handler.mock.calls[0][0].detail.change.token, ok: true })).not.toBeNull();
        const back = render(withBlue());
        const again = saved(back);
        $(back, '[data-action="add-room"]').click();
        await flush();
        expect($(back, 'form h2').textContent).toBe('Blue');
        expect($(back, '[data-action="add-new"]')).toBeNull();
        expect(again.mock.calls.map((c) => c[0].detail.change.record)).toEqual([expect.objectContaining({ id: 'r-blue', displayOrder: 7 })]);
        expect($(back, '.kv-status').textContent).not.toMatch(/fix the fields/);
    });

    test('SHOW-134 an existing room\'s save waiting when the screen goes, refused meanwhile: back refused, nothing sent on opening', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'name', 'One');
        await leave(el, 'name');
        document.body.removeChild(el);
        frameHeard({ token: handler.mock.calls[0][0].detail.change.token, ok: false, error: 'No.' });
        const back = render();
        const again = saved(back);
        await chooseRoom(back, 'r-tod');
        expect([$(back, '[data-field="name"]').value, again.mock.calls.length, $(back, '.kv-actions').textContent]).toEqual(['One', 0, 'Try againCancelNot saved yet']);
    });

    test('SHOW-134 an existing room\'s save waiting when the screen goes, back before its answer: taken back, never sent twice', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'name', 'One');
        await leave(el, 'name');
        await type(el, 'childCount', '9');
        await leave(el, 'childCount');
        document.body.removeChild(el);
        const back = render();
        const again = saved(back);
        await chooseRoom(back, 'r-tod');
        expect([again.mock.calls.length, $(back, '.kv-status').textContent]).toEqual([0, 'Saving…']);
        back.saved = { token: handler.mock.calls[0][0].detail.change.token, ok: true };
        await flush();
        await flush();
        expect(again.mock.calls.map((c) => c[0].detail.change.record)).toEqual([expect.objectContaining({ id: 'r-tod', name: 'One', childCount: 9 })]);
    });

    test('D93 a field another admin changed too: an edit to another field sends only its own change, never the typed value over theirs', async () => {
        const el = render();
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        await type(el, 'childCount', '9');
        const theirs = withExtras();
        el.data = { ...theirs, rooms: theirs.rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount: 15 } : r)) };
        await flush();
        await leave(el, 'childCount');
        expect(handler).not.toHaveBeenCalled();
        await type(el, 'displayOrder', '4');
        await leave(el, 'displayOrder');
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-tod', displayOrder: 4, childCount: 15 });
        expect([$(el, '[data-field="childCount"]').value, $(el, '.kv-status').textContent]).toEqual(['9', 'Toddlers was changed elsewhere. Please check it before saving.']);
        $(el, '[data-action="try-again"]').click();
        await flush();
        await answer(el, handler, 0);
        expect(handler.mock.calls.at(-1)[0].detail.change.record).toMatchObject({ childCount: 9, displayOrder: 4 });
    });
});

describe('SHOW-134 round 4: a new room made after all is adopted, never added twice', () => {
    const blue = () => {
        const data = withExtras();
        return { ...data, rooms: [...data.rooms, { id: 'r-blue', name: 'Blue', displayOrder: 3, childCount: 10, active: true, ageGroupIds: [] }] };
    };
    const startBlue = async (el) => {
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Blue');
        await type(el, 'childCount', '10');
        await addNew(el);
    };

    test('SHOW-134 a slow Add room answered late adopts the room: no second one', async () => {
        const el = render();
        const handler = saved(el);
        await startBlue(el);
        await type(el, 'displayOrder', '7');
        await leave(el, 'displayOrder');
        el.data = blue();
        await flush();
        await answer(el, handler, 0);
        expect([$(el, 'form h2').textContent, $(el, '[data-action="add-new"]')]).toEqual(['Blue', null]);
        expect(handler.mock.calls.map((c) => c[0].detail.change.record.id ?? 'new')).toEqual(['new', 'r-blue']);
    });

    test('SHOW-134 an Add room whose outcome can\'t be told, then the room appears on reload: adopted, Add gone, a later change goes to it', async () => {
        const el = render();
        const handler = saved(el);
        await startBlue(el);
        await answer(el, handler, 0, false, "That may not have saved. Please check before trying again.");
        expect($(el, '.kv-status').textContent).toBe('');
        expect($(el, '[data-action="add-new"]')).not.toBeNull();
        await type(el, 'displayOrder', '7');
        el.data = blue();
        await flush();
        await flush();
        expect([$(el, 'form h2').textContent, $(el, '[data-action="add-new"]')]).toEqual(['Blue', null]);
        expect(handler).toHaveBeenCalledTimes(2);
        expect(handler.mock.calls[1][0].detail.change.record).toMatchObject({ id: 'r-blue', displayOrder: 7 });
    });
});

describe('D93 SHOW-134 round 5: a clear refusal made nothing', () => {
    test('D93 Add room refused clearly, then another admin\'s own "Blue" appears: not adopted, nothing sent', async () => {
        const el = render();
        const handler = saved(el);
        $(el, '[data-action="add-room"]').click();
        await flush();
        await type(el, 'name', 'Blue');
        await type(el, 'childCount', '10');
        await addNew(el);
        await answer(el, handler, 0, false, 'Child count is too high.');
        const data = withExtras();
        el.data = { ...data, rooms: [...data.rooms, { id: 'r-jordan', name: 'Blue', displayOrder: 9, childCount: 4, active: true, ageGroupIds: [] }] };
        await flush();
        await flush();
        expect([$(el, 'form h2').textContent, Boolean($(el, '[data-action="add-new"]')), handler.mock.calls.length]).toEqual(['New room', true, 1]);
    });
});

describe('D114 age groups: Room Ratio and Nap Ratio, and removing one', () => {
    /** smallCenter with a special program for Pre-K: Pre-K is used by 2 rooms and 1 program. */
    const withProgram = (overrides = {}) => withExtras({ programs: [{ id: 'p1', name: 'Family Gym', ageGroupId: 'pre', childCount: 6 }], ...overrides });
    const focused = (el) => el.shadowRoot.activeElement;

    test('ROOMS-45 the ratio fields are "Room Ratio" (required) and "Nap Ratio", children per teacher, with no blank hint and no "used by"; the list rows stay as they are', async () => {
        const el = render(withProgram());
        const facts = rows(el, 'ageGroups').map((r) => cells(r)[1]);
        expect(facts).toEqual(['1 to 4, nap 1 to 8 · used by 2 rooms', '1 to 10, nap same · used by 2 rooms', '1 to 3, nap 1 to 3 · used by 0 rooms']);
        await chooseGroup(el, 'tod');
        expect(all(el, 'form .kv-field > label').map((l) => l.textContent)).toEqual(['Name (required)', 'Room Ratio (required)', 'Nap Ratio']);
        // Accessible names: each input is named by its own label, the required one marked so.
        const room = $(el, '[data-field="childrenPerTeacher"]');
        const nap = $(el, '[data-field="napChildrenPerTeacher"]');
        expect([$(el, `label[for="${room.id}"]`).textContent, $(el, `label[for="${nap.id}"]`).textContent]).toEqual(['Room Ratio (required)', 'Nap Ratio']);
        expect([room.getAttribute('aria-required'), nap.getAttribute('aria-required')]).toEqual(['true', null]);
        // The unit stays clear: the Room Ratio's hint, tied to it; the Nap Ratio has none.
        const hint = $(el, '[id^="hint-childrenPerTeacher"]');
        expect([hint.textContent, room.getAttribute('aria-describedby')]).toEqual(['For 1 to 4, enter 4.', hint.id]);
        expect(nap.getAttribute('aria-describedby')).toBeNull();
        const form = $(el, 'form').textContent;
        expect(form).not.toMatch(/blank|same as normal|used by|uses it|never deleted/i);
        expect($(el, '[data-note]')).toBeNull();
        expect(rows(el, 'ageGroups').map((r) => cells(r)[1])).toEqual(facts);
    });

    test('ROOMS-46 Remove age group asks first, naming the rooms and special programs that use it; Keep and Escape send nothing', async () => {
        const el = render(withProgram());
        const handler = saved(el);
        await chooseGroup(el, 'pre');
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        const asking = $(el, '.kv-ask');
        expect([asking.getAttribute('role'), asking.getAttribute('aria-label')]).toEqual(['group', 'Remove age group']);
        expect($(el, '.kv-ask p').textContent).toBe('Remove Pre-K? 2 rooms and 1 special program will be left without it.');
        expect(all(el, '.kv-ask button').map((b) => b.textContent)).toEqual(['Remove', 'Keep']);
        expect(focused(el)).toBe($(el, '[data-confirm-remove]'));
        $(el, '[data-action="keep-age-group"]').click();
        await flush();
        expect([$(el, '.kv-ask'), focused(el)]).toEqual([null, $(el, '[data-action="remove-age-group"]')]);
        // Escape keeps too, and leaves the editor open.
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([$(el, '.kv-ask'), $(el, 'form h2').textContent, focused(el)]).toEqual([null, 'Pre-K', $(el, '[data-action="remove-age-group"]')]);
        expect(handler).not.toHaveBeenCalled();
    });

    test('ROOMS-46 one nothing uses asks only "Remove Infants?"; rooms only are said as rooms; a new age group has no Remove', async () => {
        const el = render(withProgram());
        await chooseGroup(el, 'inf');
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        expect($(el, '.kv-ask p').textContent).toBe('Remove Infants?');
        await chooseGroup(el, 'tod');
        expect($(el, '.kv-ask')).toBeNull();
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        expect($(el, '.kv-ask p').textContent).toBe('Remove Toddlers? 2 rooms will be left without it.');
        $(el, '[data-action="add-age-group"]').click();
        await flush();
        expect([$(el, '[data-action="remove-age-group"]'), $(el, '.kv-ask')]).toEqual([null, null]);
    });

    test('ROOMS-46 Remove sends the one removal; once the records no longer hold it the editor closes, and Undo brings it back', async () => {
        const data = withProgram();
        const el = render(data);
        const handler = saved(el);
        await chooseGroup(el, 'pre');
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        $(el, '[data-confirm-remove]').click();
        await flush();
        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler.mock.calls[0][0].detail.change).toEqual({ type: 'removeRecord', kind: 'ageGroup', id: 'pre', token: expect.any(String) });
        // Waiting for its answer: said, and Remove isn't offered twice.
        expect([$(el, '.kv-status').textContent, $(el, '[data-action="remove-age-group"]')]).toEqual(['Removing…', null]);
        // The frame reloads (the door took the links and cleared the program, ROOMS-47), then answers.
        const after = {
            ...data,
            ageGroups: data.ageGroups.filter((g) => g.id !== 'pre'),
            rooms: data.rooms.map((r) => ({ ...r, ageGroupIds: (r.ageGroupIds ?? []).filter((id) => id !== 'pre') })),
            programs: [{ ...data.programs[0], ageGroupId: null }]
        };
        el.data = after;
        await answer(el, handler, 0);
        expect([$(el, 'form'), $(el, '.kv-status').textContent]).toEqual([null, '']); // removed: said by the frame's saved line (SHOW-134)
        expect(barFocusedOn(el, 'add-age-group')).toBe(true);
        expect(rows(el, 'ageGroups').map((r) => r.dataset.id)).toEqual(['tod', 'inf']);
        // The room it was the only age group of now sits under "No age group" (ROOMS-1).
        expect(all(el, '[data-list="rooms"] h3').map((h) => h.textContent)).toContain('No age group · 2');
        // Undo (the frame's) brings the records back: the age group and its rooms return.
        el.data = data;
        await flush();
        expect(rows(el, 'ageGroups').map(cells)[1]).toEqual(['Pre-K', '1 to 10, nap same · used by 2 rooms', '']);
        expect(handler).toHaveBeenCalledTimes(1);
    });

    test('ROOMS-46 a refused removal keeps the editor open and says why in the refusal\'s words', async () => {
        const el = render(withProgram());
        const handler = saved(el);
        await chooseGroup(el, 'pre');
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        $(el, '[data-confirm-remove]').click();
        await flush();
        await answer(el, handler, 0, false, 'Jordan changed Toddlers 1 at 9:12 AM since you opened it. Nothing was saved.');
        expect([$(el, 'form h2').textContent, $(el, '.kv-status').textContent]).toEqual(['Pre-K', "Pre-K wasn't removed: Jordan changed Toddlers 1 at 9:12 AM since you opened it. Nothing was saved."]);
        expect($(el, '[data-action="remove-age-group"]')).not.toBeNull();
    });
});

describe('ROOMS-48 review: a room never keeps an age group that is gone', () => {
    const without = (data, id) => ({
        ...data,
        ageGroups: data.ageGroups.filter((g) => g.id !== id),
        rooms: data.rooms.map((r) => ({ ...r, ageGroupIds: (r.ageGroupIds ?? []).filter((x) => x !== id) }))
    });

    test('ROOMS-48 a kept room draft ticking an age group removed elsewhere drops it on opening, says so, and its save never names it', async () => {
        const data = withExtras();
        const el = render(data);
        const handler = saved(el);
        await chooseRoom(el, 'r-tod');
        // A change that can't be saved yet (no child count), and Pre-K ticked: kept, nothing sent.
        await type(el, 'childCount', '');
        await leave(el, 'childCount');
        await tick($(el, 'fieldset input[data-id="pre"]'), true);
        $(el, '[data-action="close"]').click();
        await flush();
        expect(handler).not.toHaveBeenCalled();
        // Another admin removes Pre-K.
        el.data = without(data, 'pre');
        await flush();
        await chooseRoom(el, 'r-tod');
        expect($(el, '.kv-status').textContent).toBe('One age group was removed, so it is no longer chosen for Toddlers.');
        expect(all(el, 'fieldset input').filter((i) => i.checked).map((i) => i.dataset.id)).toEqual(['tod']);
        await type(el, 'childCount', '9');
        await leave(el, 'childCount');
        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-tod', childCount: 9, ageGroupIds: ['tod'] });
    });

    test('ROOMS-48 the open room\'s draft drops an age group removed on this screen, naming it, and the next save leaves it out', async () => {
        const data = withExtras();
        const el = render(data);
        const handler = saved(el);
        // Pre-K removed here first, its answer not back yet.
        await chooseGroup(el, 'pre');
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        $(el, '[data-confirm-remove]').click();
        await flush();
        // A room with Pre-K ticked in a draft that can't be saved yet.
        await chooseRoom(el, 'r-tod');
        await type(el, 'childCount', '');
        await leave(el, 'childCount');
        await tick($(el, 'fieldset input[data-id="pre"]'), true);
        expect(handler).toHaveBeenCalledTimes(1);
        // The records arrive without Pre-K: the draft drops it and says so by name.
        el.data = without(data, 'pre');
        await flush();
        expect($(el, '.kv-status').textContent).toBe('Pre-K was removed, so it is no longer chosen for Toddlers.');
        await type(el, 'childCount', '9');
        await leave(el, 'childCount');
        expect(handler.mock.calls[1][0].detail.change.record.ageGroupIds).toEqual(['tod']);
    });

    test('ROOMS-48 an age group the records still link the room to stays in its draft, so opening it sends nothing', async () => {
        const el = render(withExtras({
            rooms: [{ id: 'r1', name: 'Odd', active: true, childCount: 4, ageGroupIds: ['gone', 'tod'] }]
        }));
        const handler = saved(el);
        await chooseRoom(el, 'r1');
        await type(el, 'childCount', '5');
        await leave(el, 'childCount');
        expect(handler.mock.calls[0][0].detail.change.record.ageGroupIds).toEqual(['gone', 'tod']);
        expect($(el, '.kv-status').textContent).toBe('Saving…');
    });

    test('ROOMS-46 a removal the door answered yes is removed, even when the records after it still hold it (their reload failed)', async () => {
        const el = render(withExtras());
        const handler = saved(el);
        await chooseGroup(el, 'pre');
        $(el, '[data-action="remove-age-group"]').click();
        await flush();
        $(el, '[data-confirm-remove]').click();
        await flush();
        await answer(el, handler, 0, true);
        expect([$(el, 'form'), $(el, '.kv-status').textContent]).toEqual([null, '']); // removed: said by the frame's saved line (SHOW-134)
        expect(barFocusedOn(el, 'add-age-group')).toBe(true);
    });
});

test('SHOW-742 the top bar\'s main action is first and solid whatever the lists hold: Add age group before there is one, then Add room', async () => {
    const card = (el) => el.barSaid.actions.map((a) => [a.key, Boolean(a.main)]);
    const el = render(withExtras({ ageGroups: [], rooms: [] }));
    expect(card(el)).toEqual([['add-age-group', true], ['add-room', false]]);
    el.data = withExtras({ rooms: [] });
    await flush();
    expect(card(el)).toEqual([['add-room', true], ['add-age-group', false]]);
    el.data = withExtras();
    await flush();
    expect(card(el)).toEqual([['add-room', true], ['add-age-group', false]]);
});

describe('ROOMS-700 ROOMS-712 the usual-rooms board on the Rooms screen', () => {
    test('the board comes first, above the lists; Add room and Add age group stay in the top bar', () => {
        const el = render();
        const main = $(el, '.kv-main');
        expect([...main.children].map((c) => c.tagName.toLowerCase() === 'c-kvell-usual-rooms' ? 'board' : c.dataset.list)).toEqual(['board', 'ageGroups', 'rooms']);
        const board = $(el, 'c-kvell-usual-rooms');
        expect([board.data, board.today]).toEqual([el.data, MONDAY]);
        expect([el.barSaid.actions.map((a) => a.key), $(el, '[data-panel="actions"]')]).toEqual([['add-room', 'add-age-group'], null]);
    });

    test('a room\'s heading on the board opens its editor, as its row does; a room not there opens nothing', async () => {
        const el = render();
        const board = $(el, 'c-kvell-usual-rooms');
        board.dispatchEvent(new CustomEvent('openroom', { detail: { roomId: 'r-pre' } }));
        await flush();
        expect($(el, '[data-editor-title]').textContent).toBe('Pre-K');
        expect(chosenRows(el, 'rooms').map((r) => r.dataset.id)).toEqual(['r-pre']);
        board.dispatchEvent(new CustomEvent('openroom', { detail: { roomId: 'r-gone' } }));
        await flush();
        expect($(el, '[data-editor-title]').textContent).toBe('Pre-K');
    });

    test('ROOMS-712 a room opened from its heading on the board gives focus back to that heading as it closes, or to the board with the room gone', async () => {
        const el = render();
        const board = $(el, 'c-kvell-usual-rooms');
        const heading = () => board.shadowRoot.querySelector('.column-head[data-id="r-pre"]');
        heading().click();
        await flush();
        expect($(el, '[data-editor-title]').textContent).toBe('Pre-K');
        $(el, '[data-action="close"]').click();
        await flush();
        expect([el.shadowRoot.activeElement === board, board.shadowRoot.activeElement === heading()]).toEqual([true, true]);
        // A room no longer on the board: the board itself, so focus is never lost.
        expect(board.roomHead('r-gone') === board.shadowRoot.querySelector('.board')).toBe(true);
    });

    test('ROOMS-705 ROOMS-707 the board\'s move, the teacher\'s card\'s Open their week and the board\'s ask for a day\'s records go on as they came', async () => {
        const el = render();
        const got = { save: jest.fn(), navigate: jest.fn(), needdata: jest.fn() };
        for (const [name, fn] of Object.entries(got)) el.addEventListener(name, fn);
        const board = $(el, 'c-kvell-usual-rooms');
        const change = { type: 'saveRecords', changes: [], how: 'usualRoom', token: 'placing-1' };
        board.dispatchEvent(new CustomEvent('save', { detail: { change } }));
        $(el, 'c-kvell-teacher-card').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers', teacherId: 't-ana' } }));
        board.dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-01' } }));
        expect(got.save.mock.calls[0][0].detail).toEqual({ change });
        expect(got.navigate.mock.calls[0][0].detail).toEqual({ screen: 'teachers', teacherId: 't-ana' });
        expect(got.needdata.mock.calls[0][0].detail).toEqual({ date: '2027-02-01' });
        // The board's own answer leaves the editor alone.
        el.saved = { token: 'placing-1', ok: true };
        await flush();
        expect($(el, 'form')).toBeNull();
    });
});

describe('ROOMS-712 ROOMS-713 D225 a teacher chosen on the board opens in the side panel, as on Teachers', () => {
    const board = (el) => $(el, 'c-kvell-usual-rooms');
    const nameOn = (el, name) => [...board(el).shadowRoot.querySelectorAll('.card-name')].find((b) => b.textContent === name);
    const card = (el) => $(el, 'aside c-kvell-teacher-card');
    const inCard = (el, s) => card(el).shadowRoot.querySelector(s);
    const escape = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    async function opened(el, name = 'Ana Example') {
        await flush();
        nameOn(el, name).click();
        await flush();
        board(el).shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
        await flush();
        await flush();
    }

    test('ROOMS-712 TEACH-662 a card\'s name opens the teacher\'s card itself in the side panel, focus on their name; Close and Escape close it, focus back on that name', async () => {
        const el = render();
        await opened(el);
        expect([inCard(el, '[data-editor-title]').textContent, inCard(el, '.kv-panel-kind').textContent]).toEqual(['Ana Example', 'Lead']);
        expect([...card(el).shadowRoot.querySelectorAll('.kv-fold-head')].length).toBeGreaterThan(0);
        expect([$(el, 'aside').className.includes('kv-panel-open'), $(el, 'aside').getAttribute('aria-label')]).toEqual([true, 'Ana Example']);
        expect([el.shadowRoot.activeElement, card(el).shadowRoot.activeElement]).toEqual([card(el), inCard(el, '[data-editor-title]')]);
        // What is fixed here gives way to the card while it is open.
        expect($(el, '[data-panel="summary"]')).toBeNull();
        escape(inCard(el, '[data-panel="details"]'));
        await flush();
        expect([inCard(el, '[data-panel="details"]'), $(el, 'aside').className.includes('kv-panel-open')]).toEqual([null, false]);
        expect([el.shadowRoot.activeElement, board(el).shadowRoot.activeElement]).toEqual([board(el), nameOn(el, 'Ana Example')]);
        await opened(el);
        inCard(el, '[data-action="close"]').click();
        await flush();
        expect(board(el).shadowRoot.activeElement).toBe(nameOn(el, 'Ana Example'));
    });

    test('ROOMS-712 TEACH-660 D238 from the board the teacher\'s card opens with every section folded, each still opening from its heading', async () => {
        const el = render();
        await opened(el);
        const heads = () => [...card(el).shadowRoot.querySelectorAll('[data-fold]')].map((h) => [h.dataset.fold, h.getAttribute('aria-expanded')]);
        expect(heads()).toEqual([['week', 'false'], ['schedule', 'false'], ['contact', 'false'], ['role', 'false']]);
        inCard(el, '[data-fold="schedule"]').click();
        await flush();
        expect(inCard(el, '[data-fold="schedule"]').getAttribute('aria-expanded')).toBe('true');
        // Chosen again from the board, folded again.
        inCard(el, '[data-action="close"]').click();
        await flush();
        await opened(el);
        expect(heads().every(([, open]) => open === 'false')).toBe(true);
    });

    test('ROOMS-712 D225 a room chosen puts the teacher\'s card away as Close does, saying what wasn\'t saved; a teacher chosen puts the room away', async () => {
        const el = render();
        await opened(el);
        inCard(el, '[data-fold="contact"]').click();
        await flush();
        const email = inCard(el, '[data-field="email"]');
        email.value = 'not an address';
        email.dispatchEvent(new CustomEvent('change'));
        await flush();
        rows(el, 'rooms')[0].click();
        await flush();
        expect([inCard(el, '[data-panel="details"]'), $(el, '[data-editor-title]').textContent === rows(el, 'rooms')[0].querySelector('b').textContent])
            .toEqual([null, true]);
        expect($(el, 'aside .kv-status').textContent).toBe("Your changes to Ana Example aren't saved yet.");
        // And back: the room goes, the teacher comes, with the draft kept for them.
        await opened(el);
        expect([$(el, 'form'), chosenRows(el, 'rooms'), inCard(el, '[data-editor-title]').textContent]).toEqual([null, [], 'Ana Example']);
    });

    test('ROOMS-712 a room put away to open a teacher\'s card says in the panel what of it wasn\'t saved', async () => {
        const el = render();
        rows(el, 'rooms')[0].click();
        await flush();
        const name = rows(el, 'rooms')[0].querySelector('b').textContent;
        await type(el, 'childCount', '-1');
        await opened(el);
        expect([$(el, 'form'), inCard(el, '[data-editor-title]').textContent, $(el, 'aside .kv-status').textContent])
            .toEqual([null, 'Ana Example', `Your changes to ${name} aren't saved yet.`]);
    });

    test('ROOMS-713 TEACH-662 what the card saves goes out as the screen\'s save, its answer is said on the panel\'s status line, also once it has closed', async () => {
        const el = render();
        const sent = jest.fn();
        el.addEventListener('save', sent);
        await opened(el);
        inCard(el, '[data-fold="contact"]').click();
        await flush();
        const mobile = inCard(el, '[data-field="mobile"]');
        mobile.value = '555-0199';
        mobile.dispatchEvent(new CustomEvent('change'));
        await flush();
        const change = sent.mock.calls[0][0].detail.change;
        expect([change.type, change.kind, change.record.mobile, Boolean(change.token)]).toEqual(['saveRecord', 'teacher', '555-0199', true]);
        expect($(el, 'aside .kv-status').textContent).toBe('Saving…');
        // Closed while it waits: the answer, when it comes, is said on the same line.
        inCard(el, '[data-action="close"]').click();
        await flush();
        const data = withExtras();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, mobile: '555-0199' } : t));
        el.data = data;
        el.saved = { token: change.token, ok: true };
        await flush();
        expect([inCard(el, '[data-panel="details"]'), $(el, 'aside .kv-status').textContent]).toEqual([null, '']);
    });

    test('TEACH-58 TEACH-662 while a new school year is prepared, the card works from its first day, as on Teachers', async () => {
        const el = render();
        el.from = '2027-01-04';
        await opened(el);
        expect(card(el).from).toBe('2027-01-04');
    });
});

describe('ROOMS-740 ROOMS-741 the lists fold behind their headings (D219)', () => {
    const head = (el, list) => $(el, `[data-fold="${list}"]`);
    /** The part a heading opens and folds, found by its aria-controls. */
    const body = (el, list) => $(el, `[id="${head(el, list).getAttribute('aria-controls')}"]`);
    const shown = (el, list) => [head(el, list).getAttribute('aria-expanded'), body(el, list).hidden];

    test('ROOMS-740 lists that hold entries start folded behind the shared heading, their count in view; the heading opens and folds them', async () => {
        const el = render(withExtras(), { folded: true });
        await flush();
        expect([shown(el, 'ageGroups'), shown(el, 'rooms')]).toEqual([['false', true], ['false', true]]);
        // D224: the heading is the section title, not a blue link, its arrow drawn by kv-fold-head (right
        // folded, down open); a real button, so Enter and Space work.
        for (const list of ['ageGroups', 'rooms']) {
            const button = head(el, list);
            expect([button.tagName, button.className, button.closest('h2').className]).toEqual(['BUTTON', 'kv-fold-head kv-focus', 'kv-fold-title']);
            expect(body(el, list).closest(`[data-list="${list}"]`)).not.toBeNull();
        }
        expect(['ageGroups', 'rooms'].map((list) => heading(head(el, list)))).toEqual([['Age groups · 3', 'Age groups, 3'], ['Rooms · 4', 'Rooms, 4']]);
        // The button carries the spoken name; the title around it carries none of its own.
        expect(all(el, '.lists h2').map((h) => h.getAttribute('aria-label'))).toEqual([null, null]);
        head(el, 'rooms').click();
        await flush();
        expect([shown(el, 'ageGroups'), shown(el, 'rooms')]).toEqual([['false', true], ['true', false]]);
        head(el, 'ageGroups').click();
        head(el, 'rooms').click();
        await flush();
        expect([shown(el, 'ageGroups'), shown(el, 'rooms')]).toEqual([['true', false], ['false', true]]);
        // Records arriving keep what the admin chose.
        el.data = withExtras();
        await flush();
        expect([shown(el, 'ageGroups'), shown(el, 'rooms')]).toEqual([['true', false], ['false', true]]);
    });

    test('ROOMS-740 an empty list is open, its heading a plain title with no arrow, and stays open as its first entries come', async () => {
        const data = smallCenter();
        const el = render({ ...data, rooms: [], ageGroups: [] }, { folded: true });
        await flush();
        // D224: a list that can't fold has no button and no arrow; what it holds shows.
        expect([head(el, 'ageGroups'), head(el, 'rooms')]).toEqual([null, null]);
        expect(all(el, '.lists h2').map((h) => [h.className, h.querySelector('button'), h.getAttribute('aria-label')])).toEqual([['kv-fold-title', null, 'Age groups, 0'], ['kv-fold-title', null, 'Rooms, 0']]);
        expect([$(el, '[id="fold-ageGroups"], [id^="fold-ageGroups"]').hidden, $(el, '[id="fold-rooms"], [id^="fold-rooms"]').hidden]).toEqual([false, false]);
        expect($(el, '[data-list="ageGroups"]').textContent).toContain('No age groups yet.');
        el.data = { ...data, rooms: [], ageGroups: data.ageGroups.slice(0, 1) };
        await flush();
        expect([shown(el, 'ageGroups'), head(el, 'rooms')]).toEqual([['true', false], null]);
        // Once it holds entries, the admin can fold it.
        head(el, 'ageGroups').click();
        await flush();
        expect(shown(el, 'ageGroups')).toEqual(['false', true]);
    });

    test('ROOMS-741 a room chosen on the board opens its editor, which works as ever, with its list left folded', async () => {
        const el = render(withExtras(), { folded: true });
        $(el, 'c-kvell-usual-rooms').dispatchEvent(new CustomEvent('openroom', { detail: { roomId: 'r-pre' } }));
        await flush();
        expect($(el, '[data-editor-title]').textContent).toBe('Pre-K');
        expect(shown(el, 'rooms')).toEqual(['false', true]);
        // The editor works as ever.
        type(el, 'name', 'Pre-K 2');
        await leave(el, 'name');
        expect($(el, '[data-field="name"]').value).toBe('Pre-K 2');
        expect(shown(el, 'rooms')).toEqual(['false', true]);
    });

    test('ROOMS-741 an age group chosen from its row, its list then folded: Close puts focus on the list\'s heading', async () => {
        const el = render(withExtras(), { folded: true });
        head(el, 'ageGroups').click();
        await flush();
        await chooseGroup(el, 'tod');
        head(el, 'ageGroups').click();
        await flush();
        expect(shown(el, 'ageGroups')).toEqual(['false', true]);
        expect($(el, '[data-editor-title]').textContent).toBe('Toddlers');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(head(el, 'ageGroups'));
    });
});

describe('ROOMS-717 ROOMS-718 D258 D260 the board\'s Day and Age group pick lists, in the top bar', () => {
    const picks = (el) => el.barSaid?.picks ?? [];
    const pickOf = (el, key) => picks(el).find((p) => p.key === key);
    const board = (el) => el.shadowRoot.querySelector('c-kvell-usual-rooms');
    const columns = (el) => [...board(el).shadowRoot.querySelectorAll('[data-column]')].map((c) => c.dataset.column);
    const toddlersSaid = (el) => board(el).shadowRoot.querySelector('[data-column="r-tod"] .column-head').getAttribute('aria-label');
    const pick = async (el, key, value) => {
        el.barPick(key, value);
        await flush();
    };
    /** smallCenter's whole weeks: Ana and Ben in Toddlers, Dov in Pre-K, Ben away on Tuesdays. */
    const placed = () => {
        const data = withExtras();
        const blocks = [];
        for (const d of [1, 2, 3, 4, 5]) {
            blocks.push({ id: `ana-${d}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: d, start: '07:00', end: '18:00' });
            if (d !== 2) blocks.push({ id: `ben-${d}`, teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: d, start: '07:00', end: '18:00' });
            blocks.push({ id: `dov-${d}`, teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: d, start: '07:00', end: '18:00' });
        }
        return { ...data, usualBlocks: blocks };
    };

    test('ROOMS-717 ROOMS-718 the top bar gets Day then Age group after Rooms\' actions are said, each showing its choice: Every day and All to start', async () => {
        const el = render(placed());
        await flush();
        expect(picks(el).map((p) => [p.key, p.label, p.value])).toEqual([['day', 'Day', ''], ['ageGroup', 'Age group', '']]);
        expect(pickOf(el, 'day').choices).toEqual([
            { value: '', label: 'Every day' }, { value: '1', label: 'Monday' }, { value: '2', label: 'Tuesday' },
            { value: '3', label: 'Wednesday' }, { value: '4', label: 'Thursday' }, { value: '5', label: 'Friday' }
        ]);
        // The center's order, youngest first (ROOMS-6).
        expect(pickOf(el, 'ageGroup').choices).toEqual([{ value: '', label: 'All' }, { value: 'tod', label: 'Toddlers' }, { value: 'pre', label: 'Pre-K' }, { value: 'inf', label: 'Infants' }]);
        // Rooms' actions stay as they were.
        expect(el.barSaid.actions.map((a) => a.key)).toEqual(['add-room', 'add-age-group']);
    });

    test('ROOMS-717 only the days the center opens, in the week\'s order', async () => {
        const data = placed();
        const el = render({ ...data, center: { ...data.center, openWeekdays: [1, 3, 5, 6] } });
        await flush();
        expect(pickOf(el, 'day').choices.map((c) => c.label)).toEqual(['Every day', 'Monday', 'Wednesday', 'Friday', 'Saturday']);
    });

    test('ROOMS-717 a day picked: the list shows it and the board counts that day; Every day again counts the week', async () => {
        const el = render(placed());
        await flush();
        expect(toddlersSaid(el)).toBe('Toddlers, 1 of 2, short on Tue. Open its details.');
        await pick(el, 'day', '2');
        expect(pickOf(el, 'day').value).toBe('2');
        expect(toddlersSaid(el)).toBe('Toddlers, 1 of 2, short at times. Open its details.');
        await pick(el, 'day', '1');
        expect(toddlersSaid(el)).toBe('Toddlers, 2 of 2. Open its details.');
        await pick(el, 'day', '');
        expect([pickOf(el, 'day').value, toddlersSaid(el)]).toEqual(['', 'Toddlers, 1 of 2, short on Tue. Open its details.']);
    });

    test('ROOMS-718 an age group picked: the list shows it and the board shows only its rooms; it works with the day; All shows every room', async () => {
        const el = render(placed());
        await flush();
        const all = columns(el);
        await pick(el, 'day', '2');
        await pick(el, 'ageGroup', 'pre');
        expect([pickOf(el, 'ageGroup').value, pickOf(el, 'day').value]).toEqual(['pre', '2']);
        expect(columns(el)).toEqual(['', 'r-mix', 'r-pre']);
        await pick(el, 'ageGroup', 'tod');
        expect(toddlersSaid(el)).toBe('Toddlers, 1 of 2, short at times. Open its details.');
        await pick(el, 'ageGroup', '');
        expect([pickOf(el, 'ageGroup').value, columns(el)]).toEqual(['', all]);
    });

    test('ROOMS-718 the label in the center\'s words; a group with no name "(no name)"; with no age groups no Age group list', async () => {
        const data = placed();
        let el = render({ ...data, words: { ...(data.words ?? {}), ageGroup: 'class' }, ageGroups: [...data.ageGroups, { id: 'blank', name: ' ', childrenPerTeacher: 5 }] });
        await flush();
        expect(pickOf(el, 'ageGroup').label).toBe('Class');
        expect(pickOf(el, 'ageGroup').choices.find((c) => c.value === 'blank')).toEqual({ value: 'blank', label: '(no name)' });
        el.remove();
        el = render({ ...data, ageGroups: [] });
        await flush();
        expect(picks(el).map((p) => p.key)).toEqual(['day']);
    });

    test('ROOMS-718 an age group removed while chosen puts the list and the board back on All', async () => {
        const data = placed();
        const el = render(data);
        await flush();
        await pick(el, 'ageGroup', 'pre');
        el.data = { ...data, ageGroups: data.ageGroups.filter((g) => g.id !== 'pre') };
        await flush();
        expect(pickOf(el, 'ageGroup').value).toBe('');
        expect(columns(el)).toContain('r-tod');
    });

    test('ROOMS-718 neither choice is kept when Rooms is left: back, the lists start on Every day and All', async () => {
        let el = render(placed());
        await flush();
        await pick(el, 'day', '3');
        await pick(el, 'ageGroup', 'pre');
        el.remove();
        el = render(placed());
        await flush();
        expect(picks(el).map((p) => p.value)).toEqual(['', '']);
        expect(board(el).day).toBeNull();
    });
});
