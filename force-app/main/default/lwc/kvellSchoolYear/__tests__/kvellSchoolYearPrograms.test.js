import { createElement } from 'lwc';
import KvellSchoolYear, { programProblems, programRecord, placementProblems, programFacts, placedHours } from 'c/kvellSchoolYear';
import KvellApp from 'c/kvellApp';
import { programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

// Special programs on the Calendar (D106): set up once, placed on days, repeating weekly if wanted.
// Every name is invented.

const GYM = { id: 'p-gym', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 };
const CLUB = { id: 'p-club', name: 'After-School Club', active: true, roomId: 'r-pre', place: '', start: '15:30', end: '18:00', ageGroupId: 'pre', childCount: 12, staffNeeded: null };
const GYM_DAYS = { id: 'pd-gym', programId: 'p-gym', date: SATURDAY, repeatUntil: '2026-12-19', skippedDates: [], start: null, end: null };
const CLUB_DAY = { id: 'pd-club', programId: 'p-club', date: MONDAY, repeatUntil: null, skippedDates: [], start: null, end: null };

function center(overrides = {}) {
    const data = programCenter(overrides);
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: data.center.specialDays ?? [] };
    return data;
}

const tokensOf = new WeakMap();
function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-school-year', { is: KvellSchoolYear });
    el.data = data;
    el.today = today;
    tokensOf.set(el, []);
    el.addEventListener('save', (e) => tokensOf.get(el).push(e.detail.change.token));
    document.body.appendChild(el);
    return el;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const day = (el, date) => $(el, `.day[data-date="${date}"]`);
const text = (el, s) => $(el, s)?.textContent;
async function click(el, s) {
    $(el, s).click();
    await flush();
}
async function type(input, value, kind = 'input') {
    const box = input.shadowRoot?.querySelector('input');
    if (box) {
        box.value = value;
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
    } else {
        input.value = value;
        input.dispatchEvent(new CustomEvent(kind));
    }
    await flush();
}
const choose = (input, value) => type(input, value, 'change');
async function tick(input, checked = true) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
}
function saves(el) {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => {
        const { token, ...change } = c[0].detail.change;
        expect(token).toBeTruthy();
        return change;
    });
}
async function answer(el, data, ok = true) {
    el.data = data;
    el.saved = { token: tokensOf.get(el).at(-1), ok, error: null };
    await flush();
}
/** Every error shown, those inside Kvell's own time and date fields included. */
const errorsIn = (el, s) => $$(el, `${s} .kv-error, ${s} c-kvell-time-field, ${s} c-kvell-date-field`)
    .flatMap((e) => (e.shadowRoot ? [...e.shadowRoot.querySelectorAll('.kv-error')] : [e]))
    .map((e) => e.textContent)
    .filter(Boolean);

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SETUP-82 the Calendar lists the center\'s special programs', () => {
    test('SETUP-82 each row says where, the usual hours, who it is for and its days this school year; an inactive one says so', async () => {
        const el = render(center({ programs: [GYM, CLUB, { ...GYM, id: 'p-old', name: 'Old Camp', active: false }] }));
        await flush();
        expect(text(el, '.programs .kv-title')).toBe('Special programs');
        expect(text(el, '[data-action="add-program"]')).toBe('Add special program');
        const rows = $$(el, '.programs .kv-row').map((r) => [r.dataset.program, r.querySelector('b').textContent, ...[...r.querySelectorAll('.kv-row-what span')].map((s) => s.textContent), r.querySelector('.kv-tag')?.textContent ?? null]);
        expect(rows).toEqual([
            ['p-club', 'After-School Club', 'Pre-K · 3:30 PM to 6:00 PM · Pre-K, 12 children', '1 day this school year, the next is today', null],
            ['p-gym', 'Saturday Family Gym', 'Gym · 9:00 AM to 12:00 PM · needs 2', '2 days this school year, next Sat, Dec 12', null],
            ['p-old', 'Old Camp', 'Gym · 9:00 AM to 12:00 PM · needs 2', 'Not placed on any day this school year', 'Inactive']
        ]);
        // Nothing is chosen until the admin chooses one (D102).
        expect($$(el, '.programs .kv-selected')).toEqual([]);
        expect($(el, 'aside .program-form')).toBeNull();
    });

    test('SETUP-82 with none, it says so and how to start, in the center\'s words', async () => {
        const data = center({ programs: [], programDays: [] });
        data.words = { program: 'event', programs: 'events' };
        const el = render(data);
        await flush();
        expect([text(el, '.programs .kv-title'), text(el, '.programs .kv-empty'), text(el, '[data-action="add-program"]')]).toEqual([
            'Events',
            'No events yet. Add one, such as a weekend family gym, then place it on days.',
            'Add event'
        ]);
    });
});

describe('SETUP-83 a special program\'s editor', () => {
    test('SETUP-83 a new one has nothing chosen and refuses, in words, what is missing', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add-program"]');
        expect([text(el, '.kv-panel-title'), text(el, '.kv-panel-kind')]).toEqual(['Add special program', 'Not saved yet']);
        expect($$(el, '.program-form input[type="radio"]').filter((r) => r.checked)).toEqual([]);
        expect($(el, '[data-program="active"]')).toBeNull();
        await click(el, '[data-save="program"]');
        expect(sent()).toEqual([]);
        expect(text(el, '.program-form > .kv-error')).toBe('5 things to fix before saving.');
        expect(errorsIn(el, '.program-form').slice(1)).toEqual([
            'Give it a name, such as Saturday Family Gym.',
            'Choose a room or another place.',
            'Enter when it usually starts.',
            'Enter when it usually ends.',
            'Choose an age group with how many children, or how many staff it needs.'
        ]);
        // Choosing a room shows the room list, nothing chosen in it; another place shows a box to type in.
        await choose($(el, 'input[name="program-where"][value="room"]'), 'room');
        expect([...$(el, '[data-program="roomId"]').options].map((o) => o.textContent)).toEqual(['Choose a room', 'Toddlers', 'Pre-K']);
        expect($(el, '[data-program="roomId"] option').selected).toBe(true);
        await choose($(el, 'input[name="program-where"][value="place"]'), 'place');
        expect($(el, '[data-program="roomId"]')).toBeNull();
        expect($(el, '[data-program="place"]')).not.toBeNull();
        await choose($(el, 'input[name="program-who"][value="group"]'), 'group');
        expect([$(el, '[data-program="ageGroupId"] option').textContent, $(el, '[data-program="ageGroupId"] option').selected]).toEqual(['Choose an age group', true]);
        expect($(el, '[data-program="childCount"]')).not.toBeNull();
    });

    test('SETUP-83 the checks: one way for where and one for who, hours on 5-minute marks and in order, names not repeated', () => {
        const data = center();
        const ok = { name: 'Story Hour', where: 'place', place: 'Library', roomId: '', start: '10:00', end: '11:00', who: 'staff', staffNeeded: '1', ageGroupId: '', childCount: '' };
        expect(programProblems(ok, { data })).toEqual({});
        expect(programProblems({ ...ok, name: 'saturday family gym' }, { data })).toEqual({ name: 'There is already a special program called saturday family gym.' });
        expect(programProblems({ ...ok, id: 'p-gym', name: 'Saturday Family Gym' }, { data })).toEqual({});
        expect(programProblems({ ...ok, where: 'room', roomId: '' }, { data })).toEqual({ roomId: 'Choose a room.' });
        const gone = center({ rooms: [...data.rooms, { id: 'r-old', name: 'Old Room', active: false, ageGroupIds: [] }] });
        expect(programProblems({ ...ok, where: 'room', roomId: 'r-old' }, { data: gone })).toEqual({ roomId: 'Old Room is no longer in use: choose another.' });
        expect(programProblems({ ...ok, place: '  ' }, { data })).toEqual({ place: 'Type where it is, such as Gym.' });
        expect(programProblems({ ...ok, start: '10:02' }, { data })).toEqual({ start: 'Use a time on a 5-minute mark, such as 7:30 or 7:35.' });
        expect(programProblems({ ...ok, end: '09:00' }, { data })).toEqual({ end: 'It must end after it starts.' });
        expect(programProblems({ ...ok, staffNeeded: '0' }, { data })).toEqual({ staffNeeded: 'Enter how many staff it needs, a whole number from 1 to 999.' });
        expect(programProblems({ ...ok, staffNeeded: '1.5' }, { data })).toEqual({ staffNeeded: 'Enter how many staff it needs, a whole number from 1 to 999.' });
        expect(programProblems({ ...ok, who: 'group', ageGroupId: '', childCount: '' }, { data })).toEqual({
            ageGroupId: 'Choose an age group.',
            childCount: 'Enter how many children, a whole number from 1 to 999.'
        });
        expect(programProblems({ ...ok, name: 'x'.repeat(81) }, { data }).name).toBe('Use 80 characters or fewer.');
    });
});

describe('SETUP-84 saving a special program', () => {
    test('SETUP-84 it is sent with one way for where and one for who, and counts as saved only when the answer and the records say so', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add-program"]');
        await type($(el, '[data-program="name"]'), ' Story Hour ');
        await choose($(el, 'input[name="program-where"][value="place"]'), 'place');
        await type($(el, '[data-program="place"]'), 'Library');
        await type($(el, 'c-kvell-time-field[data-program="start"]'), '10');
        await type($(el, 'c-kvell-time-field[data-program="end"]'), '11');
        await choose($(el, 'input[name="program-who"][value="staff"]'), 'staff');
        await type($(el, '[data-program="staffNeeded"]'), '1');
        expect(el.hasUnsavedChanges()).toBe(true);
        await click(el, '[data-save="program"]');
        const record = { name: 'Story Hour', active: true, roomId: null, place: 'Library', start: '10:00', end: '11:00', ageGroupId: null, childCount: null, staffNeeded: 1 };
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'program', record }]);
        expect($(el, '[data-save="program"]').getAttribute('aria-disabled')).toBe('true');
        // A refusal keeps everything to try again.
        await answer(el, center(), false);
        expect(text(el, '.kv-status')).toBe("Story Hour wasn't saved: Salesforce didn't confirm it. Your changes are still here to try again.");
        expect($(el, '[data-program="name"]').value).toBe(' Story Hour ');
        await click(el, '[data-save="program"]');
        const held = center({ programs: [GYM, CLUB, { id: 'p-new', ...record }] });
        await answer(el, held);
        expect(text(el, '.kv-status')).toBe('Saved Story Hour. Place it on the days it runs.');
        // It stays open as itself, ready to be placed on days.
        expect([text(el, '.kv-panel-title'), text(el, '.kv-panel-kind'), text(el, '[data-action="place-day"]')]).toEqual(['Story Hour', 'Special program', 'Place it on a day']);
        expect(el.hasUnsavedChanges()).toBe(false);
    });

    test('SETUP-84 a program in a room for an age group; changing one sends its id, Active included', async () => {
        expect(programRecord({ id: 'p-club', name: 'Club', where: 'room', roomId: 'r-pre', place: 'Gym', start: '15:30', end: '18:00', who: 'group', ageGroupId: 'pre', childCount: '12', staffNeeded: '3', active: false })).toEqual({
            id: 'p-club', name: 'Club', active: false, roomId: 'r-pre', place: null, start: '15:30', end: '18:00', ageGroupId: 'pre', childCount: 12, staffNeeded: null
        });
        const el = render();
        const sent = saves(el);
        await click(el, '[data-program="p-club"]');
        expect($(el, 'input[name="program-where"][value="room"]').checked).toBe(true);
        expect($(el, '[data-program="roomId"]').value).toBe('r-pre');
        expect($(el, 'input[name="program-who"][value="group"]').checked).toBe(true);
        await tick($(el, '[data-program="active"]'), false);
        expect(text(el, '.program-form .kv-actions .kv-label')).toBe('Not saved yet');
        await click(el, '[data-save="program"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'program', record: { ...programRecord({ ...CLUB, where: 'room', who: 'group' }), active: false } }]);
        await answer(el, center({ programs: [GYM, { ...CLUB, active: false }] }));
        expect(text(el, '.kv-status')).toBe('Saved After-School Club.');
        expect(text(el, '.kv-panel-kind')).toBe('Special program, inactive');
    });
});

describe('SETUP-85 a program\'s days and removing it', () => {
    test('SETUP-85 its panel lists the days it is placed on; Remove asks first, saying how many days go with it', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-program="p-gym"]');
        expect($$(el, '.placed-list li').map((li) => li.textContent)).toEqual(['Sat, Dec 12, every Saturday until Sat, Dec 19, 2026']);
        await click(el, '[data-action="remove-program"]');
        expect(text(el, '.confirm-program p')).toBe('Remove Saturday Family Gym and the 2 days it is placed on? Undo brings them back.');
        await click(el, '[data-action="keep-program"]');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="remove-program"]');
        await click(el, '[data-confirm-program]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'program', id: 'p-gym' }]);
        await answer(el, center({ programs: [CLUB], programDays: [CLUB_DAY] }));
        expect(text(el, '.kv-status')).toBe('Removed Saturday Family Gym.');
        expect($(el, 'aside .program-form')).toBeNull();
    });

    test('SETUP-85 one with covers is not offered for removal: it says to untick Active instead', async () => {
        const el = render(center({ covers: [{ id: 'c1', teacherId: 't-cara', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }] }));
        await click(el, '[data-program="p-gym"]');
        expect($(el, '[data-action="remove-program"]')).toBeNull();
        expect(text(el, '.covers-held')).toBe("It has 1 cover placed, so it can't be removed. Untick Active to stop it running.");
    });
});

describe('SETUP-86 placing a special program on days', () => {
    test('SETUP-86 from a chosen day: no program chosen at first; sent as a day it is placed on, with its own hours and a weekly repeat', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '.day[data-date="2026-12-10"]');
        await click(el, '[data-action="place-program"]');
        expect(text(el, '.placing-title')).toBe('Place a special program');
        expect([...$(el, '[data-place="programId"]').options].map((o) => o.textContent)).toEqual(['Choose a special program', 'After-School Club', 'Saturday Family Gym']);
        expect($(el, '[data-place="programId"] option').selected).toBe(true);
        expect($(el, 'c-kvell-date-field[data-place="date"]')).toBeNull();
        await choose($(el, '[data-place="programId"]'), 'p-club');
        expect($(el, 'c-kvell-time-field[data-place="start"]').hint).toBe('Blank: 3:30 PM, its usual time');
        await type($(el, 'c-kvell-time-field[data-place="end"]'), '17:00');
        expect(text(el, '.placing .repeat .kv-check')).toBe('Repeats every Thursday');
        await tick($(el, '[data-place="repeats"]'));
        await type($(el, 'c-kvell-date-field[data-place="repeatUntil"]'), '2027-01-28');
        await click(el, '[data-save="placing"]');
        const record = { programId: 'p-club', date: '2026-12-10', start: null, end: '17:00', repeatUntil: '2027-01-28' };
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'programDay', record }]);
        await answer(el, center({ programDays: [GYM_DAYS, CLUB_DAY, { id: 'pd-new', skippedDates: [], ...record }] }));
        expect(text(el, '.kv-status')).toBe('Placed After-School Club on Thu, Dec 10, every Thursday until Thu, Jan 28, 2027.');
        expect($(el, '.placing')).toBeNull();
        expect(day(el, '2027-01-21').className).toContain('day_program');
    });

    test('SETUP-86 from a program\'s panel: the date is the admin\'s to choose, a weekend included', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-program="p-gym"]');
        await click(el, '[data-action="place-day"]');
        expect(text(el, '.placing-title')).toBe('Place Saturday Family Gym on a day');
        expect($(el, '[data-place="programId"]')).toBeNull();
        // Its editor steps aside for one line of what it is, so the panel has one main button.
        expect($(el, '.program-form')).toBeNull();
        expect(text(el, '.program-summary')).toBe('Gym · 9:00 AM to 12:00 PM · needs 2');
        const date = $(el, 'c-kvell-date-field[data-place="date"]');
        expect(date.value).toBe('');
        await type(date, '2027-01-09');
        await click(el, '[data-save="placing"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'programDay', record: { programId: 'p-gym', date: '2027-01-09', start: null, end: null } }]);
    });
});

describe('SETUP-87 the checks on placing a program', () => {
    test('SETUP-87 a program and a date are needed; hours on marks and in order (blank ones its usual); a last day after the first; never twice on one date; never before the dates held', () => {
        const data = center();
        const ok = { programId: 'p-gym', date: '2027-01-09', start: '', end: '', repeats: false, repeatUntil: '' };
        expect(placementProblems(ok, { data })).toEqual({});
        expect(placementProblems({ ...ok, programId: '' }, { data })).toEqual({ programId: 'Choose a special program.' });
        expect(placementProblems({ ...ok, date: '' }, { data })).toEqual({ date: 'Choose a date.' });
        expect(placementProblems({ ...ok, start: '12:30' }, { data })).toEqual({ start: 'It must end after it starts: it usually runs 9:00 AM to 12:00 PM.' });
        expect(placementProblems({ ...ok, start: '11:00', end: '10:00' }, { data })).toEqual({ end: 'It must end after it starts.' });
        expect(placementProblems({ ...ok, end: '10:03' }, { data })).toEqual({ end: 'Use a time on a 5-minute mark, such as 7:30 or 7:35.' });
        expect(placementProblems({ ...ok, repeats: true }, { data })).toEqual({ repeatUntil: 'Choose the last day it repeats.' });
        expect(placementProblems({ ...ok, repeats: true, repeatUntil: '2027-01-09' }, { data })).toEqual({ repeatUntil: 'Choose a day after Sat, Jan 9, 2027.' });
        expect(placementProblems({ ...ok, date: '2026-12-19' }, { data })).toEqual({ date: 'Saturday Family Gym is already on Sat, Dec 19, 2026.' });
        expect(placementProblems({ ...ok, date: '2026-12-05', repeats: true, repeatUntil: '2027-01-02' }, { data })).toEqual({ date: 'Saturday Family Gym is already on Sat, Dec 12, 2026.' });
        // A day taken off the repeat is free again; a day being changed isn't checked against itself.
        const off = center({ programDays: [{ ...GYM_DAYS, skippedDates: ['2026-12-19'] }] });
        expect(placementProblems({ ...ok, date: '2026-12-19' }, { data: off })).toEqual({});
        expect(placementProblems({ ...ok, id: 'pd-gym', date: SATURDAY, repeats: true, repeatUntil: '2027-01-30' }, { data })).toEqual({});
        expect(placementProblems(ok, { data: { ...data, range: { from: '2027-02-01', to: '2027-06-30' } } })).toEqual({ date: 'Kvell holds days from Mon, Feb 1, 2027 on: choose that date or a later one.' });
        expect(placedHours({ start: '10:00', end: null }, GYM)).toEqual({ start: '10:00', end: '12:00' });
    });

    test('SETUP-87 a refused placing says what to fix and sends nothing', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '.day[data-date="2026-12-19"]');
        await click(el, '[data-action="place-program"]');
        await click(el, '[data-save="placing"]');
        expect(errorsIn(el, '.placing')).toEqual(['One thing to fix before saving.', 'Choose a special program.']);
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-save="placing"]');
        expect(errorsIn(el, '.placing')).toEqual(['One thing to fix before saving.', 'Saturday Family Gym is already on Sat, Dec 19, 2026.']);
        expect(sent()).toEqual([]);
    });
});

describe('SETUP-88 the year marks the days a special program runs', () => {
    test('SETUP-88 each day placed is marked and said, repeats included; a weekend with one can be chosen; one without can\'t', async () => {
        const el = render(center({ programDays: [{ ...GYM_DAYS, repeatUntil: '2027-01-02', skippedDates: ['2026-12-26'] }, CLUB_DAY] }));
        await flush();
        expect(day(el, SATURDAY).tagName).toBe('BUTTON');
        expect(day(el, SATURDAY).className).toContain('day_program');
        expect(day(el, SATURDAY).className).toContain('day_off');
        expect(day(el, SATURDAY).getAttribute('aria-label')).toBe('Saturday, December 12, 2026: the center is closed on these days; special program: Saturday Family Gym, 9:00 AM to 12:00 PM');
        expect(day(el, '2027-01-02').className).toContain('day_program');
        // A day taken off, and a Saturday with no program, stay quiet numbers.
        expect(day(el, '2026-12-26').tagName).toBe('SPAN');
        expect(day(el, '2026-12-05').tagName).toBe('SPAN');
        expect(day(el, MONDAY).getAttribute('aria-label')).toBe('Monday, December 7, 2026, today: open as usual; special program: After-School Club, 3:30 PM to 6:00 PM');
        // The arrow keys reach it: Friday to Saturday.
        const friday = day(el, '2026-12-11');
        friday.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        expect(el.shadowRoot.activeElement).toBe(day(el, SATURDAY));
        // Choosing it opens its day; nothing looks chosen before (D102).
        expect($$(el, '.day.kv-selected')).toEqual([]);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        expect(text(el, '.kv-panel-title')).toBe('Saturday, December 12, 2026');
    });

    test('SETUP-88 an inactive program marks no day', async () => {
        const el = render(center({ programs: [{ ...GYM, active: false }, CLUB] }));
        await flush();
        expect(day(el, SATURDAY).tagName).toBe('SPAN');
        expect(day(el, MONDAY).className).toContain('day_program');
    });
});

describe('SETUP-89 the year\'s list says the special programs placed', () => {
    test('SETUP-89 under the special days, one line for each day placed and one for a repeat\'s days in the month', async () => {
        const el = render(center({ programDays: [{ ...GYM_DAYS, repeatUntil: '2027-01-09' }, CLUB_DAY] }));
        await flush();
        expect(text(el, 'aside .year-programs-title')).toBe('Special programs, 2026 to 2027');
        expect($$(el, 'aside .program-notes .note').map((n) => n.textContent)).toEqual([
            'Mon, Dec 7 After-School Club, 3:30 PM to 6:00 PM',
            'Saturdays, Dec 12 to 26 Saturday Family Gym, 9:00 AM to 12:00 PM',
            'Saturdays, Jan 2 to 9 Saturday Family Gym, 9:00 AM to 12:00 PM'
        ]);
        expect($$(el, '.year-notes-narrow .program-notes .note')).toHaveLength(3);
        expect(text(el, '.year-notes-hint')).toBe('Choose a day to see its special days, to add one, or to place a special program.');
        // None placed: no list.
        const none = render(center({ programDays: [] }));
        await flush();
        expect($(none, '.year-programs-title')).toBeNull();
    });
});

describe('SETUP-90 a chosen day lists its special programs', () => {
    test('SETUP-90 a closed day with a program says it is closed (D104) and that the program still runs; a special day can\'t be added there', async () => {
        const el = render();
        await click(el, `.day[data-date="${SATURDAY}"]`);
        expect(text(el, '.kv-panel-kind')).toBe('Closed day · 1 special program');
        expect(text(el, '.closed-note')).toBe("Saturday, December 12 is a closed day. The center doesn't open on Saturdays. The special program still runs.");
        expect($(el, '[data-action="add-special"]')).toBeNull();
        expect(text(el, '[data-action="place-program"]')).toBe('Place a special program');
        expect(text(el, '.day-programs-title')).toBe('Special programs');
        expect($$(el, '.program-day-list .kv-row-what').map((r) => r.textContent)).toEqual(['Saturday Family GymGym · 9:00 AM to 12:00 PM · needs 2 · every Saturday until Sat, Dec 19, 2026']);
    });

    test('SETUP-90 an open day says its program beside its usual hours, and its special days get their own heading', async () => {
        const el = render();
        await click(el, `.day[data-date="${MONDAY}"]`);
        expect(text(el, '.kv-panel-kind')).toBe('Open as usual, 7:00 AM to 6:00 PM · 1 special program');
        expect($(el, '.closed-note')).toBeNull();
        expect($(el, '[data-action="add-special"]')).not.toBeNull();
        expect($(el, '.special-days-title')).toBeNull();
        const both = render(center({ center: { ...center().center, specialDays: [{ id: 's1', date: MONDAY, label: 'Trip', closed: false, closeTime: '13:00', roomIds: ['r-tod'] }] } }));
        await click(both, `.day[data-date="${MONDAY}"]`);
        expect([text(both, '.kv-panel-kind'), text(both, '.special-days-title')]).toEqual(['1 special day · 1 special program', 'Special days']);
        expect(programFacts(center(), 'p-club', { start: '16:00', end: '17:00' })).toBe('Pre-K · 4:00 PM to 5:00 PM · Pre-K, 12 children');
    });
});

describe('SETUP-91 changing and removing a day a program is placed on', () => {
    test('SETUP-91 a repeat asks: that day only (taken off) or every day', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '.day[data-date="2026-12-19"]');
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.program-day-list .row-actions .kv-label')).toBe('Remove it on this day only, or on every day it repeats?');
        expect($(el, '.covers-note')).toBeNull();
        expect([text(el, '[data-confirm-placed="pd-gym"]'), text(el, '[data-confirm-placed-all="pd-gym"]')]).toEqual(['Only Sat, Dec 19', 'Every Saturday']);
        await click(el, '[data-keep-placed="pd-gym"]');
        expect(sent()).toEqual([]);
        await click(el, '[data-remove-placed="pd-gym"]');
        await click(el, '[data-confirm-placed="pd-gym"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', skippedDates: ['2026-12-19'] } }]);
        await answer(el, center({ programDays: [{ ...GYM_DAYS, skippedDates: ['2026-12-19'] }, CLUB_DAY] }));
        expect(text(el, '.kv-status')).toBe('Took Saturday Family Gym off Sat, Dec 19; the rest of the repeat stays.');
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-remove-placed="pd-gym"]');
        await click(el, '[data-confirm-placed-all="pd-gym"]');
        expect(sent().at(-1)).toEqual({ type: 'removeRecord', kind: 'programDay', id: 'pd-gym' });
    });

    test('SETUP-91 a single day asks only "Remove it from this day?"; Change sends its hours and repeat, saying it changes every day', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, `.day[data-date="${MONDAY}"]`);
        await click(el, '[data-remove-placed="pd-club"]');
        expect(text(el, '.program-day-list .row-actions .kv-label')).toBe('Remove it from this day?');
        await click(el, '[data-confirm-placed="pd-club"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'programDay', id: 'pd-club' }]);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-change-placed="pd-gym"]');
        expect([text(el, '.placing-title'), text(el, '.placing .repeat-note'), $(el, '[data-place="repeats"]').checked]).toEqual([
            'Change Saturday Family Gym on Sat, Dec 12', 'Changes it on every day it repeats, from Sat, Dec 12.', true
        ]);
        await type($(el, 'c-kvell-time-field[data-place="start"]'), '10');
        await tick($(el, '[data-place="repeats"]'), false);
        await click(el, '[data-save="placing"]');
        expect(sent().at(-1)).toEqual({ type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', start: '10:00', end: null, repeatUntil: null, skippedDates: [] } });
    });
});

describe('ACT-75 removing a placed day takes its covers on the dates taken off with it', () => {
    const gymCover = (id, teacherId, date) => ({ id, teacherId, programId: 'p-gym', date, start: '09:00', end: '12:00' });
    const covers = [gymCover('c1', 't-ana', SATURDAY), gymCover('c2', 't-cara', '2026-12-19')];

    test('ACT-75 a repeat names the covers each way takes, and sends them in the same save as the day', async () => {
        const el = render(center({ covers }));
        const sent = saves(el);
        await click(el, '.day[data-date="2026-12-19"]');
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.covers-note')).toBe('Only Sat, Dec 19 takes its 1 cover with it: Cara Float, Sat, Dec 19. Every Saturday takes its 2 covers with it: Ana Example, Sat, Dec 12; Cara Float, Sat, Dec 19.');
        await click(el, '[data-confirm-placed="pd-gym"]');
        expect(sent()).toEqual([{ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', skippedDates: ['2026-12-19'] } },
            { type: 'removeRecord', kind: 'cover', id: 'c2' }
        ] }]);
        await answer(el, center({ covers: [covers[0]], programDays: [{ ...GYM_DAYS, skippedDates: ['2026-12-19'] }, CLUB_DAY] }));
        expect(text(el, '.kv-status')).toBe('Took Saturday Family Gym off Sat, Dec 19 with its 1 cover; the rest of the repeat stays.');
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.covers-note')).toBe('Only Sat, Dec 12 takes its 1 cover with it: Ana Example, Sat, Dec 12. Every Saturday takes its 1 cover with it: Ana Example, Sat, Dec 12.');
        await click(el, '[data-confirm-placed-all="pd-gym"]');
        expect(sent().at(-1)).toEqual({ type: 'saveRecords', changes: [{ type: 'removeRecord', kind: 'programDay', id: 'pd-gym' }, { type: 'removeRecord', kind: 'cover', id: 'c1' }] });
        await answer(el, center({ covers: [], programDays: [CLUB_DAY] }));
        expect(text(el, '.kv-status')).toBe('Removed Saturday Family Gym on every Saturday, with its 1 cover.');
    });

    test('ACT-75 a single day says "Its 1 cover goes with it", lists the first three and how many more, in the center\'s words', async () => {
        const club = (id, teacherId, start) => ({ id, teacherId, programId: 'p-club', date: MONDAY, start, end: '18:00' });
        const one = render(center({ covers: [club('k1', 't-cara', '15:30')] }));
        const sent = saves(one);
        await click(one, `.day[data-date="${MONDAY}"]`);
        await click(one, '[data-remove-placed="pd-club"]');
        expect(text(one, '.covers-note')).toBe('Its 1 cover goes with it: Cara Float, Mon, Dec 7.');
        await click(one, '[data-confirm-placed="pd-club"]');
        expect(sent()).toEqual([{ type: 'saveRecords', changes: [{ type: 'removeRecord', kind: 'programDay', id: 'pd-club' }, { type: 'removeRecord', kind: 'cover', id: 'k1' }] }]);
        const many = render(center({ words: { cover: 'shift' }, covers: [club('k1', 't-cara', '15:30'), club('k2', 't-ana', '16:00'), club('k3', 't-ben', '16:30'), club('k4', 't-dov', '17:00')] }));
        await click(many, `.day[data-date="${MONDAY}"]`);
        await click(many, '[data-remove-placed="pd-club"]');
        expect(text(many, '.covers-note')).toBe('Its 4 shifts go with it: Ana Example, Mon, Dec 7; Ben Sample, Mon, Dec 7; Cara Float, Mon, Dec 7; and 1 more.');
    });

    test('ACT-75 a repeat shortened in Change takes the covers on the dates dropped, which the answer names', async () => {
        const el = render(center({ covers }));
        const sent = saves(el);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-change-placed="pd-gym"]');
        await tick($(el, '[data-place="repeats"]'), false);
        await click(el, '[data-save="placing"]');
        expect(sent().at(-1)).toEqual({ type: 'saveRecord', kind: 'programDay', record: expect.objectContaining({ id: 'pd-gym', repeatUntil: null }) });
        await answer(el, center({ covers: [covers[0]], programDays: [{ ...GYM_DAYS, repeatUntil: null }, CLUB_DAY] }));
        expect(text(el, '.kv-status')).toBe('Saved Saturday Family Gym on Sat, Dec 12; its 1 cover on the dates it no longer runs went with it.');
    });

    test('ACT-75 a cover on a date another placed day of the program still runs stays, and with none the day is removed alone', async () => {
        const again = { id: 'pd-gym-2', programId: 'p-gym', date: '2026-12-19', repeatUntil: null, skippedDates: [], start: '10:00', end: '11:00' };
        const el = render(center({ covers, programDays: [GYM_DAYS, again, CLUB_DAY] }));
        const sent = saves(el);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.covers-note')).toBe('Only Sat, Dec 12 takes its 1 cover with it: Ana Example, Sat, Dec 12. Every Saturday takes its 1 cover with it: Ana Example, Sat, Dec 12.');
        await click(el, '[data-keep-placed="pd-gym"]');
        const plain = render();
        const alone = saves(plain);
        await click(plain, `.day[data-date="${MONDAY}"]`);
        await click(plain, '[data-remove-placed="pd-club"]');
        await click(plain, '[data-confirm-placed="pd-club"]');
        expect(alone()).toEqual([{ type: 'removeRecord', kind: 'programDay', id: 'pd-club' }]);
        expect(sent()).toEqual([]);
    });
});

describe('SETUP-92 the frame answers the Calendar\'s saves', () => {
    test('SETUP-92 the answer to a save reaches the Calendar, so it settles', async () => {
        const app = createElement('c-kvell-app', { is: KvellApp });
        app.data = center();
        app.today = MONDAY;
        document.body.appendChild(app);
        await flush();
        app.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'calendar' } }));
        await flush();
        const year = app.shadowRoot.querySelector('c-kvell-school-year');
        const answer = { token: 'year-1', ok: true, error: null };
        app.saved = answer;
        await flush();
        expect(year.saved).toEqual(answer);
    });
});
