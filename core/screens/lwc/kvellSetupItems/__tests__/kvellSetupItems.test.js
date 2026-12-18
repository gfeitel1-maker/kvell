import KvellSetupItems, { setupUnfinished, setupDoneOf } from 'c/kvellSetupItems';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const CENTER = { id: 'ctr', name: 'New Center', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York', specialDays: [] };
const empty = (center = CENTER) => ({ center, ageGroups: [], rooms: [], teachers: [], usualBlocks: [] });
/** A center with rooms and teachers, every item complete, with these marked done. */
const ready = (setupDone = []) => ({ ...smallCenter(), center: { ...CENTER, setupDone } });

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const rows = (el) => $$(el, '.kv-row').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent, r.querySelector('.kv-tag')?.textContent ?? '', Boolean(r.querySelector('[data-action="mark-done"]'))]);

function render(data, props = {}) {
    return mount('c-kvell-setup-items', KvellSetupItems, { data, today: MONDAY, ...props });
}

afterEach(() => {
    clearPage();
});

describe('SETUP-104 SETUP-105 Set up Kvell on Today', () => {
    test('SETUP-104 SETUP-105 one card of the shared pieces, an item a row saying what it holds or lacks, with how many are left', () => {
        const el = render(empty());
        const card = $(el, '.kv-card.kv-surface.group');
        expect(card.dataset.group).toBe('setup-items');
        expect([$(el, '.kv-list-head h2').textContent, $(el, 'h2').getAttribute('aria-label')]).toEqual(['Set up Kvell · 4 items', 'Set up Kvell, 4 items left']);
        expect($(el, '.lead-in').textContent).toBe('Add your rooms and teachers to start planning.');
        expect(rows(el)).toEqual([
            ['The center', 'New Center', 'Ready', true],
            ['Age groups', 'No age groups yet.', '', false],
            ['Rooms', 'No rooms yet.', '', false],
            ['Teachers and their week', 'No teachers yet.', '', false]
        ]);
        expect($$(el, '.kv-row').every((r) => r.classList.contains('kv-row_still'))).toBe(true);
        expect($(el, '[data-action="mark-done"]').className).toBe('kv-button kv-button_secondary kv-button_small kv-focus');
    });

    test('SETUP-105 the center says plainly which of its details are missing', () => {
        const el = render(empty({ id: 'ctr', name: ' ', openWeekdays: [], specialDays: [] }));
        expect(rows(el)[0]).toEqual(['The center', "Still missing: the center's name, opening and closing times, the days it opens and its time zone.", '', false]);
        const named = render(empty({ id: 'ctr', name: 'Maple Street', openTime: '07:00', closeTime: '18:00', openWeekdays: [1] }));
        expect(rows(named)[0][1]).toBe('Still missing: its time zone.');
    });

    test('SETUP-105 rooms without an age group, age groups without a ratio and teachers without a usual week are named', () => {
        const data = ready();
        data.ageGroups.push({ id: 'odd', name: 'Mixed', childrenPerTeacher: null });
        data.rooms.push({ id: 'r-a', name: 'Annex', childCount: 4, ageGroupIds: [] }, { id: 'r-b', name: 'Barn', childCount: 4 }, { id: 'r-c', name: 'Cabin', childCount: 4, ageGroupIds: [] }, { id: 'r-d', name: 'Den', childCount: 4, ageGroupIds: [] }, { id: 'r-x', name: 'Old', active: false, ageGroupIds: [] });
        data.teachers.push({ id: 't-eli', name: 'Eli Newman', role: 'lead' }, { id: 't-fay', name: 'Fay Rowe', role: 'float' }, { id: 't-old', name: 'Gone', active: false });
        data.usualBlocks.push({ id: 'b-fay', teacherId: 't-fay', kind: 'onShift', weekday: 1, start: '07:00', end: '12:00', effectiveUntil: '2026-11-30' });
        data.center = { ...data.center, setupDone: ['center'] };
        const el = render(data);
        expect(rows(el)).toEqual([
            ['Age groups', 'Mixed has no ratio.', '', false],
            ['Rooms', 'Annex, Barn, Cabin and 1 more have no age group.', '', false],
            ['Teachers and their week', 'Eli Newman and Fay Rowe have no usual schedule.', '', false]
        ]);
        const one = ready(['center']);
        one.rooms.push({ id: 'r-a', name: '', childCount: 4, ageGroupIds: [] });
        one.ageGroups.push({ id: 'z', name: '', childrenPerTeacher: 0 });
        one.teachers.push({ id: 't-z', name: '' });
        expect(rows(render(one)).map((r) => r[1])).toEqual(['(no name) has no ratio.', '(no name) has no age group.', '(no name) has no usual schedule.']);
    });

    test('SETUP-105 every word is the center\'s, and each item links to where it is filled in', () => {
        const data = empty();
        data.words = { room: 'classroom', rooms: 'classrooms', teachers: 'educators', teacher: 'educator', ageGroups: 'levels', ageGroup: 'level' };
        const el = render(data);
        expect(rows(el).map((r) => [r[0], r[1]])).toEqual([
            ['The center', 'New Center'],
            ['Levels', 'No levels yet.'],
            ['Classrooms', 'No classrooms yet.'],
            ['Educators and their week', 'No educators yet.']
        ]);
        expect($(el, '.lead-in').textContent).toBe('Add your classrooms and educators to start planning.');
        const moves = jest.fn();
        el.addEventListener('navigate', moves);
        const links = $$(el, '[data-action="go"]');
        expect(links.map((a) => [a.textContent, a.className])).toEqual([
            ['Open in Setup', 'kv-link kv-link_forward kv-focus'],
            ['Open in Classrooms', 'kv-link kv-link_forward kv-focus'],
            ['Open in Classrooms', 'kv-link kv-link_forward kv-focus'],
            ['Open in Educators', 'kv-link kv-link_forward kv-focus']
        ]);
        links.forEach((a) => a.click());
        expect(moves.mock.calls.map((c) => c[0].detail)).toEqual([{ screen: 'setup', startSection: 'center' }, { screen: 'rooms' }, { screen: 'rooms' }, { screen: 'teachers' }]);
        // Each row's link and Mark done are named by its item, so two "Open in Classrooms" are told apart.
        expect($$(el, '.row-actions').map((g) => g.getAttribute('aria-label'))).toEqual(['The center', 'Levels', 'Classrooms', 'Educators and their week']);
    });

    test('SETUP-105 IMPORT-32 FILE-9 the import in Setup; before there is a center, opening a Kvell file in Setup', () => {
        const el = render(empty({ absenceReasons: [], specialDays: [] }));
        const moves = jest.fn();
        el.addEventListener('navigate', moves);
        expect([$(el, '[data-action="import"]').textContent, $(el, '[data-action="open-file"]').textContent]).toEqual(['Import from a spreadsheet', 'Already use Kvell? Open a Kvell file']);
        $(el, '[data-action="import"]').click();
        $(el, '[data-action="open-file"]').click();
        expect(moves.mock.calls.map((c) => c[0].detail)).toEqual([{ screen: 'setup', startSection: 'import' }, { screen: 'setup', startSection: 'file' }]);
        // No center yet: nothing to mark done on.
        expect($(el, '[data-action="mark-done"]')).toBeNull();
        expect($(render(empty()), '[data-action="open-file"]')).toBeNull();
    });

    test('SETUP-104 with several locations, what is missing is the one shown\'s, by name; with rooms and teachers, mark each done', () => {
        const locations = [{ id: 'a', name: 'New Center' }, { id: 'b', name: 'Maple Example' }];
        const lead = (data, more = {}) => $(render(data, { locations, ...more }), '.lead-in').textContent;
        expect(lead(empty())).toBe('Add rooms and teachers for New Center to start planning.');
        expect(lead(ready(['center']))).toBe("You can start planning for New Center. Mark each item done once it's right.");
        expect(lead(ready(['center']), { locations: [] })).toBe("You can start planning. Mark each item done once it's right.");
        const noTeachers = { ...ready(), teachers: [] };
        expect(lead(noTeachers, { locations: [] })).toBe('Add your teachers to start planning.');
        expect(lead({ ...ready(), rooms: [] }, { locations: [] })).toBe('Add your rooms to start planning.');
    });
});

describe('SETUP-106 Mark done', () => {
    test('SETUP-106 a complete item is saved as done on the center with those already saved, one at a time; then it leaves Today', async () => {
        const el = render(ready(['center']));
        const saves = jest.fn();
        el.addEventListener('save', saves);
        expect(rows(el).map((r) => [r[0], r[2], r[3]])).toEqual([['Age groups', 'Ready', true], ['Rooms', 'Ready', true], ['Teachers and their week', 'Ready', true]]);
        expect($$(el, '[data-action="mark-done"]').map((b) => b.getAttribute('aria-label'))).toEqual(['Mark Age groups done', 'Mark Rooms done', 'Mark Teachers and their week done']);
        $(el, '[data-item="rooms"] [data-action="mark-done"]').click();
        await flush();
        // While it is being saved, no other Mark done saves.
        expect($$(el, '[data-action="mark-done"]').map((b) => b.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
        $(el, '[data-item="ageGroups"] [data-action="mark-done"]').click();
        await flush();
        expect(saves).toHaveBeenCalledTimes(1);
        expect($(el, '.status').textContent).toBe('Still saving Rooms…');
        const first = saves.mock.calls[0][0].detail.change;
        expect([first.type, first.kind, first.record]).toEqual(['saveRecord', 'center', { id: 'ctr', setupDone: ['center', 'rooms'] }]);
        // Saved: the row leaves at once, before the records come back with it.
        el.saved = { token: first.token, ok: true };
        await flush();
        expect(rows(el).map((r) => r[0])).toEqual(['Age groups', 'Teachers and their week']);
        expect($(el, '.status').textContent).toBe("Rooms marked done. It's in Setup now.");
        expect(el.shadowRoot.activeElement).toBe($(el, 'h2'));
        expect($$(el, '[data-action="mark-done"]').map((b) => b.getAttribute('aria-disabled'))).toEqual(['false', 'false']);
        // The next keeps the one saved, though the records haven't come back yet.
        $(el, '[data-item="ageGroups"] [data-action="mark-done"]').click();
        await flush();
        const second = saves.mock.calls[1][0].detail.change;
        expect(second.record).toEqual({ id: 'ctr', setupDone: ['center', 'ageGroups', 'rooms'] });
        expect(first.token).not.toBe(second.token);
        // Refused: said, and the row stays to try again.
        el.saved = { token: second.token, ok: false, error: 'Nothing was saved.' };
        await flush();
        expect($(el, '.status').textContent).toBe("Age groups wasn't marked done. Please try again.");
        // SHOW-190: a failure in the warning's look, never the status line's small grey words.
        expect([...$(el, '.status').classList].sort()).toEqual(['kv-status', 'kv-warning', 'status']);
        expect($(el, '[data-item="ageGroups"] [data-action="mark-done"]')).not.toBeNull();
        // An answer to another change is not this one's.
        el.saved = { token: 'other-1', ok: true };
        await flush();
        expect($(el, '.status').textContent).toBe("Age groups wasn't marked done. Please try again.");
        // A refused item is never saved with the next one, so what is said is what was saved.
        $(el, '[data-item="teachers"] [data-action="mark-done"]').click();
        await flush();
        // The line no longer says the failure: quiet again (SHOW-190).
        expect([...$(el, '.status').classList].sort()).toEqual(['kv-label', 'kv-status', 'status']);
        expect(saves.mock.calls[2][0].detail.change.record).toEqual({ id: 'ctr', setupDone: ['center', 'rooms', 'teachers'] });
    });

    test('SETUP-106 the card follows the records: after Undo the row is back, and the next Mark done saves only that item', async () => {
        const el = render(ready(['center']));
        const saves = jest.fn();
        el.addEventListener('save', saves);
        $(el, '[data-item="rooms"] [data-action="mark-done"]').click();
        await flush();
        const first = saves.mock.calls[0][0].detail.change;
        el.data = ready(['center', 'rooms']);
        el.saved = { token: first.token, ok: true };
        await flush();
        expect(rows(el).map((r) => r[0])).toEqual(['Age groups', 'Teachers and their week']);
        // Undo: the records come back without Rooms, and its row is back on the card.
        el.data = ready(['center']);
        await flush();
        expect([$(el, '[data-group="setup-items"]') !== null, rows(el).map((r) => r[0])]).toEqual([true, ['Age groups', 'Rooms', 'Teachers and their week']]);
        $(el, '[data-item="ageGroups"] [data-action="mark-done"]').click();
        await flush();
        expect(saves.mock.calls[1][0].detail.change.record).toEqual({ id: 'ctr', setupDone: ['center', 'ageGroups'] });
    });

    test('SETUP-106 the last item marked: the card goes and says Kvell is set up, for Today to say and take focus', async () => {
        const el = render(ready(['center', 'ageGroups', 'rooms']));
        const saves = jest.fn();
        const finished = jest.fn();
        el.addEventListener('save', saves);
        el.addEventListener('finished', finished);
        $(el, '[data-item="teachers"] [data-action="mark-done"]').click();
        await flush();
        const change = saves.mock.calls[0][0].detail.change;
        expect(change.record.setupDone).toEqual(['center', 'ageGroups', 'rooms', 'teachers']);
        el.saved = { token: change.token, ok: true };
        await flush();
        expect(finished.mock.calls[0][0].detail).toEqual({ text: 'Teachers and their week marked done. Kvell is set up; everything is in Setup now.' });
        expect($(el, '[data-group="setup-items"]')).toBeNull();
    });

    test('SETUP-106 an item not complete offers no Mark done, its row saying what is missing', () => {
        const data = ready(['center']);
        data.teachers.push({ id: 't-eli', name: 'Eli Newman', role: 'lead' });
        const el = render(data);
        expect($(el, '[data-item="teachers"]').textContent).toContain('Eli Newman has no usual schedule.');
        expect($(el, '[data-item="teachers"] [data-action="mark-done"]')).toBeNull();
        expect($(el, '[data-item="teachers"] .kv-tag')).toBeNull();
    });
});

describe('SETUP-107 First setup in Setup', () => {
    test('SETUP-107 every item: one marked done tagged Done with what it holds and its link, the others still on Today', () => {
        const el = render(ready(['center', 'rooms']), { inSetup: true });
        expect($(el, '[data-group="setup-items"]')).toBeNull();
        // Its title is Setup's section heading, so no second one here (D155).
        expect([$(el, '.first-setup').dataset.part, $(el, '.first-setup h3')]).toEqual(['first-setup', null]);
        expect(rows(el)).toEqual([
            ['The center', 'New Center', 'Done', false],
            ['Age groups', 'Still on Today.', '', false],
            ['Rooms', '2 rooms', 'Done', false],
            ['Teachers and their week', 'Still on Today.', '', false]
        ]);
        const moves = jest.fn();
        el.addEventListener('navigate', moves);
        expect($(el, '[data-item="center"] [data-action="go"]')).toBeNull();
        $(el, '[data-item="rooms"] [data-action="go"]').click();
        expect(moves.mock.calls[0][0].detail).toEqual({ screen: 'rooms' });
    });
});

describe('SETUP-108 when Set up Kvell shows', () => {
    test('SETUP-108 no rooms or no teachers, or some items marked but not all; never once all four are, nor for a center that never marked any', () => {
        expect(setupUnfinished(empty())).toBe(true);
        expect(setupUnfinished({ ...ready(), teachers: [] })).toBe(true);
        expect(setupUnfinished(ready(['rooms']))).toBe(true);
        expect(setupUnfinished(ready())).toBe(false);
        expect(setupUnfinished(ready(['center', 'ageGroups', 'rooms', 'teachers']))).toBe(false);
        expect(setupUnfinished({ ...empty(), center: { ...CENTER, setupDone: ['teachers', 'rooms', 'ageGroups', 'center'] } })).toBe(false);
        expect(setupUnfinished(undefined)).toBe(false);
        // A key Kvell doesn't know is no item.
        expect(setupDoneOf(ready(['rooms', 'lunch', 'center']))).toEqual(['center', 'rooms']);
        expect(setupUnfinished(ready(['lunch']))).toBe(false);
        expect($(render(ready()), '[data-group="setup-items"]')).toBeNull();
        expect($(render(ready(['center', 'ageGroups', 'rooms', 'teachers'])), '[data-group="setup-items"]')).toBeNull();
    });
});

describe('SETUP-105 records with lists missing', () => {
    test('SETUP-105 nothing loaded, or lists missing, still says what is missing; several without a ratio are named together; the last item left is one', () => {
        expect(rows(render({ center: CENTER }))).toEqual([
            ['The center', 'New Center', 'Ready', true],
            ['Age groups', 'No age groups yet.', '', false],
            ['Rooms', 'No rooms yet.', '', false],
            ['Teachers and their week', 'No teachers yet.', '', false]
        ]);
        expect(render(undefined).shadowRoot.querySelector('[data-group="setup-items"]')).toBeNull();
        expect(rows(render(undefined, { inSetup: true }))[0]).toEqual(['The center', 'Still on Today.', '', false]);
        const data = ready(['center', 'rooms', 'teachers']);
        data.ageGroups = [{ id: 'a', name: 'Ones', childrenPerTeacher: null }, { id: 'b', name: 'Twos', childrenPerTeacher: 0 }];
        const el = render({ ...data, usualBlocks: undefined }, { locations: null });
        expect(rows(el)).toEqual([['Age groups', 'Ones and Twos have no ratio.', '', false]]);
        expect($(el, 'h2').getAttribute('aria-label')).toBe('Set up Kvell, 1 item left');
    });
});

describe('TEACH-52 a substitute in Set up Kvell', () => {
    test('TEACH-52 a substitute with no usual week is not missing anything', () => {
        const data = ready(['center']);
        data.words = { substitute: 'relief teacher' };
        data.teachers.push({ id: 't-sam', name: 'Sam Spare', role: 'substitute', active: true });
        expect($(render(data), '[data-item="teachers"] [data-action="mark-done"]')).not.toBeNull();
        data.teachers.push({ id: 't-eli', name: 'Eli Newman', role: 'lead' });
        expect($(render(data), '[data-item="teachers"]').textContent).toContain('Eli Newman has no usual schedule.');
    });
});

describe('TEACH-61 an admin in Set up Kvell (D163)', () => {
    test('TEACH-61 an admin with no usual week is not missing anything, as a substitute', () => {
        const data = ready(['center']);
        data.teachers.push({ id: 't-ida', name: 'Ida Office', role: 'admin', active: true });
        expect($(render(data), '[data-item="teachers"] [data-action="mark-done"]')).not.toBeNull();
    });
});
