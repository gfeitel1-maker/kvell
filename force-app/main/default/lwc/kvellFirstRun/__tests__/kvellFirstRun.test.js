import KvellFirstRun from 'c/kvellFirstRun';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const CENTER = { name: 'New Center', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York', specialDays: [] };
const empty = (center = CENTER) => ({ center, ageGroups: [], rooms: [], teachers: [], usualBlocks: [] });

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const rows = (el) => $$(el, '.kv-row').map((b) => [b.querySelector('b').textContent, b.querySelector('.kv-row-what span').textContent, b.querySelector('.kv-tag')?.textContent ?? '', b.getAttribute('aria-current')]);
const warnings = (el) => $$(el, '.pane > .kv-warning').map((p) => p.textContent);

function render(data) {
    return mount('c-kvell-first-run', KvellFirstRun, { data, today: MONDAY });
}

afterEach(() => {
    clearPage();
});

describe('SETUP-61 the steps of the first setup, and what each still lacks', () => {
    test('SETUP-61 five steps as list rows, opening on the first not done, each saying what it holds or lacks', async () => {
        const el = render(empty());
        expect(rows(el)).toEqual([
            ['The center', 'New Center', 'Done', null],
            ['Age groups', 'No age groups yet.', '', 'step'],
            ['Rooms', 'No rooms yet.', '', null],
            ['Teachers and their week', 'No teachers yet.', '', null],
            ['Done', '3 steps still to do', '', null]
        ]);
        expect($$(el, '.kv-row')[1].className).toBe('kv-row kv-focus kv-selected');
        expect([$(el, '.step-title').textContent, $(el, '.kv-panel-kind').textContent]).toEqual(['Age groups', 'Step 2 of 5']);
        expect(warnings(el)).toEqual(['No age groups yet.']);
        expect($(el, '.lead-in').textContent).toBe("Kvell has no rooms or teachers yet, so it can't plan a day. These steps load your center, by hand or from a spreadsheet. Leave whenever you like: each step shows what Kvell already holds when you come back.");
        expect($(el, '.pane').getAttribute('aria-label')).toBe('Age groups');
        $(el, '[data-action="next"]').click();
        await flush();
        expect($(el, '.step-title').textContent).toBe('Rooms');
        expect(el.shadowRoot.activeElement).toBe($(el, '.step-title'));
    });

    test('SETUP-61 the center step says plainly which of its details are missing', async () => {
        const el = render(empty({ name: ' ', openWeekdays: [], specialDays: [] }));
        expect(rows(el)[0]).toEqual(['The center', "Still missing: the center's name, opening and closing times, the days it opens and its time zone.", '', 'step']);
        expect($(el, '.about').textContent).toContain('These are filled in on Setup.');
        expect($$(el, '.held li')).toHaveLength(0);
        const named = render(empty({ name: 'Maple Street', openTime: '07:00', closeTime: '18:00', openWeekdays: [1] }));
        expect(rows(named)[0][1]).toBe('Still missing: its time zone.');
        expect($$(named, '.held li').map((li) => li.textContent)).toEqual(['Maple Street', 'Open 7:00 AM to 6:00 PM']);
    });

    test('SETUP-61 rooms without an age group, age groups without a ratio and teachers without a usual week are named', async () => {
        const data = smallCenter();
        data.center = CENTER;
        data.ageGroups.push({ id: 'odd', name: 'Mixed', childrenPerTeacher: null });
        data.rooms.push({ id: 'r-a', name: 'Annex', childCount: 4, ageGroupIds: [] }, { id: 'r-b', name: 'Barn', childCount: 4 }, { id: 'r-c', name: 'Cabin', childCount: 4, ageGroupIds: [] }, { id: 'r-d', name: 'Den', childCount: 4, ageGroupIds: [] }, { id: 'r-x', name: 'Old', active: false, ageGroupIds: [] });
        data.teachers.push({ id: 't-eli', name: 'Eli Newman', role: 'lead' }, { id: 't-fay', name: 'Fay Rowe', role: 'float' }, { id: 't-old', name: 'Gone', active: false });
        data.usualBlocks.push({ id: 'b-fay', teacherId: 't-fay', kind: 'onShift', weekday: 1, start: '07:00', end: '12:00', effectiveUntil: '2026-11-30' });
        const el = render(data);
        expect(rows(el).map((r) => r[1])).toEqual(['New Center', 'Mixed has no ratio.', 'Annex, Barn, Cabin and 1 more have no age group.', 'Eli Newman and Fay Rowe have no usual schedule.', '3 steps still to do']);
        $$(el, '.kv-row')[2].click();
        await flush();
        expect(warnings(el)).toEqual(['Annex, Barn, Cabin and 1 more have no age group.']);
        expect($$(el, '.held li').map((li) => li.textContent)).toEqual(['Toddlers, 8 children', 'Pre-K, 10 children', 'Annex, 4 children', 'Barn, 4 children', 'Cabin, 4 children', 'Den, 4 children']);
        $$(el, '.kv-row')[3].click();
        await flush();
        expect($$(el, '.held li').map((li) => li.textContent)).toEqual(['Ana Example, lead', 'Ben Sample, assistant', 'Cara Float, float', 'Dov Test, lead', 'Eli Newman, lead', 'Fay Rowe, float']);
        expect(warnings(el)).toEqual(['Eli Newman and Fay Rowe have no usual schedule.']);
        const one = smallCenter();
        one.center = CENTER;
        one.rooms.push({ id: 'r-a', name: '', childCount: 4, ageGroupIds: [] });
        one.ageGroups.push({ id: 'z', name: '', childrenPerTeacher: 0 });
        one.teachers.push({ id: 't-z', name: '' });
        const single = render(one);
        expect(rows(single).map((r) => r[1]).slice(1, 4)).toEqual(['(no name) has no ratio.', '(no name) has no age group.', '(no name) has no usual schedule.']);
    });

    test('SETUP-61 a long list says how many more', async () => {
        const data = empty();
        data.ageGroups = Array.from({ length: 8 }, (x, i) => ({ id: `g${i}`, name: `Group ${i + 1}`, childrenPerTeacher: 4 }));
        const el = render(data);
        $$(el, '.kv-row')[1].click();
        await flush();
        expect($$(el, '.held li').map((li) => li.textContent).slice(-2)).toEqual(['Group 6, 1 to 4', 'and 2 more']);
        expect(rows(el)[1]).toEqual(['Age groups', '8 age groups', 'Done', 'step']);
    });

    test('SETUP-61 every word is the center\'s', () => {
        const data = empty();
        data.words = { room: 'classroom', rooms: 'classrooms', teachers: 'educators', teacher: 'educator', ageGroups: 'levels', ageGroup: 'level' };
        const el = render(data);
        expect(rows(el).map((r) => [r[0], r[1]])).toEqual([
            ['The center', 'New Center'],
            ['Levels', 'No levels yet.'],
            ['Classrooms', 'No classrooms yet.'],
            ['Educators and their week', 'No educators yet.'],
            ['Done', '3 steps still to do']
        ]);
        expect($(el, '.lead-in').textContent).toContain('Kvell has no classrooms or educators yet');
    });
});

describe('SETUP-62 each step is filled by hand or from the spreadsheet, and can be left and resumed', () => {
    test('SETUP-62 by hand goes to the screen where it is kept; from a spreadsheet shows the import in the step\'s place', async () => {
        const el = render(empty());
        const moves = jest.fn();
        const saves = jest.fn();
        el.addEventListener('navigate', moves);
        el.addEventListener('save', saves);
        $(el, '[data-action="by-hand"]').click();
        expect(moves.mock.calls[0][0].detail).toEqual({ screen: 'rooms' });
        expect($(el, '[data-action="by-hand"]').textContent).toBe('Add them by hand in Rooms');
        $(el, '[data-action="import"]').click();
        await flush();
        const importer = $(el, 'c-kvell-import');
        expect([$(el, '.step-title').textContent, importer.data, importer.today]).toEqual(['Import from a spreadsheet', el.data, MONDAY]);
        expect(el.shadowRoot.activeElement).toBe($(el, '.step-title'));
        expect($(el, '.pane').getAttribute('aria-label')).toBe('Import from a spreadsheet');
        importer.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [], token: 'import-7' } } }));
        expect(saves.mock.calls[0][0].detail.change.token).toBe('import-7');
        el.saved = { token: 'import-7', ok: true };
        await flush();
        expect(importer.saved).toEqual({ token: 'import-7', ok: true });
        expect(el.isStillSaving()).toBe(false);
        importer.isStillSaving = () => true;
        expect(el.isStillSaving()).toBe(true);
        expect($(el, '[data-action="back"]').textContent).toBe('Back to Age groups');
        $(el, '[data-action="back"]').click();
        await flush();
        expect($(el, 'c-kvell-import')).toBeNull();
        expect(el.isStillSaving()).toBe(false);
        // The teachers step goes to Teachers; the center to Setup, saying the spreadsheet doesn't hold it.
        $$(el, '.kv-row')[3].click();
        await flush();
        $(el, '[data-action="by-hand"]').click();
        $$(el, '.kv-row')[0].click();
        await flush();
        expect($(el, '[data-action="import"]')).toBeNull();
        expect($(el, '.actions .kv-label').textContent).toBe("The spreadsheet doesn't hold the center's own details.");
        $(el, '[data-action="by-hand"]').click();
        expect(moves.mock.calls.map((c) => c[0].detail.screen)).toEqual(['rooms', 'teachers', 'setup']);
    });

    test('SETUP-62 records arriving move each step on by themselves', async () => {
        const el = render(empty());
        expect($(el, '.step-title').textContent).toBe('Age groups');
        el.data = { ...empty(), ageGroups: [{ id: 'g', name: 'Twos', childrenPerTeacher: 6 }] };
        await flush();
        expect($(el, '.step-title').textContent).toBe('Rooms');
        expect(rows(el)[1]).toEqual(['Age groups', '1 age group', 'Done', null]);
    });
});

describe('SETUP-63 the last step', () => {
    test('SETUP-63 Open Today only once there are rooms and teachers; what any step lacks links back to it', async () => {
        const el = render(empty());
        $$(el, '.kv-row')[4].click();
        await flush();
        expect($(el, '[data-action="finish"]')).toBeNull();
        expect($(el, '.about').textContent).toBe('Kvell can open Today once it has at least one room and one teacher.');
        expect($$(el, '.held li').map((li) => li.textContent.replace(/\s+/g, ' ').trim())).toEqual(['Age groups No age groups yet.', 'Rooms No rooms yet.', 'Teachers and their week No teachers yet.']);
        expect($(el, '[data-action="next"]')).toBeNull();
        $$(el, '.held .kv-link')[1].click();
        await flush();
        expect($(el, '.step-title').textContent).toBe('Rooms');
        const data = smallCenter();
        data.center = CENTER;
        const ready = render(data);
        expect(rows(ready)[4]).toEqual(['Done', 'Ready', 'Done', 'step']);
        expect($(ready, '.about').textContent).toBe('Kvell has rooms and teachers, so it can plan a day.');
        expect($(ready, '.lead-in').textContent).toContain('Kvell now has rooms and teachers.');
        const finished = jest.fn();
        ready.addEventListener('finish', finished);
        $(ready, '[data-action="finish"]').click();
        expect(finished).toHaveBeenCalledTimes(1);
        expect($(ready, '[data-action="finish"]').textContent).toBe('Open Today');
    });

    test('SETUP-63 with rooms but no teachers, Today waits for teachers', () => {
        const data = smallCenter();
        data.center = CENTER;
        data.teachers = [];
        const el = render(data);
        expect($(el, '.lead-in').textContent).toContain('Kvell has no teachers yet');
        const rooms = smallCenter({ rooms: [] });
        rooms.center = CENTER;
        expect($(render(rooms), '.lead-in').textContent).toContain('Kvell has no rooms yet');
        expect(render(undefined).shadowRoot.querySelector('.step-title').textContent).toBe('The center');
    });
});

describe('TEACH-52 IMPORT-32 the first setup and substitutes, and its quiet import', () => {
    test('TEACH-52 a substitute with no usual week is not missing anything; the held list names the role in the center\'s words', async () => {
        const data = smallCenter();
        data.center = CENTER;
        data.words = { substitute: 'relief teacher' };
        data.teachers.push({ id: 't-sam', name: 'Sam Spare', role: 'substitute', active: true }, { id: 't-eli', name: 'Eli Newman', role: 'lead' });
        const el = render(data);
        expect(rows(el)[3][1]).toBe('Eli Newman has no usual schedule.');
        $$(el, '.kv-row')[3].click();
        await flush();
        expect($$(el, '.held li').map((li) => li.textContent)).toContain('Sam Spare, relief teacher');
    });

    test('IMPORT-32 the import shown in a step is told it is the first setup, so it drafts no messages', async () => {
        const el = render(empty());
        $(el, '[data-action="import"]').click();
        await flush();
        expect($(el, 'c-kvell-import').firstSetup).toBe(true);
    });
});

test('SETUP-60 with several locations, what is missing is the one shown\'s, by name', () => {
    const locations = [{ id: 'a', name: 'New Center' }, { id: 'b', name: 'Maple Example' }];
    const lead = (data) => $(mount('c-kvell-first-run', KvellFirstRun, { data, today: MONDAY, locations }), '.lead-in').textContent;
    expect(lead(empty())).toBe("New Center has no rooms or teachers yet, so Kvell can't plan a day there. These steps load it, by hand or from a spreadsheet. Leave whenever you like: each step shows what Kvell already holds when you come back.");
    expect(lead({ ...smallCenter(), center: CENTER })).toMatch(/^New Center now has rooms and teachers\. /);
});

test('SETUP-103 the first setup offers to remove the location, but never while an import is open, which may be saving into it', async () => {
    const locations = [{ id: 'a', name: 'New Center' }, { id: 'b', name: 'Maple Example' }];
    const el = mount('c-kvell-first-run', KvellFirstRun, { data: empty({ ...CENTER, id: 'a' }), today: MONDAY, locations });
    expect($(el, 'c-kvell-remove-location')).not.toBeNull();
    $(el, '[data-action="import"]').click();
    await flush();
    expect($(el, 'c-kvell-remove-location')).toBeNull();
});
