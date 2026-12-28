import KvellFirstSetup from 'c/kvellFirstSetup';
import { forgetHeldImports } from 'c/kvellImport';
import { utf8Encode } from 'c/kvellSheets';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, settle, mount, clearPage, listen } from 'kvell-test/testSupport';

// Kvell's first setup (D190): the box, then four cards. Every name is invented.
const CENTER = { id: 'ctr', name: 'Birch Example', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York', setupDone: ['center'], specialDays: [] };
const empty = () => ({ center: { absenceReasons: [], openTime: null, closeTime: null, channels: [], setupDone: [], specialDays: [] }, ageGroups: [], rooms: [], teachers: [], usualBlocks: [], absences: [], covers: [], messages: [] });
const withCenter = (more = {}) => ({ ...empty(), center: { ...CENTER }, ...more });
const ready = () => ({ ...smallCenter(), messages: [], center: { ...CENTER } });

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const cardNames = (el) => $$(el, '.setup-card').map((b) => b.getAttribute('aria-label'));
const sent = (handler) => handler.mock.calls.map((c) => c[0].detail.change);
const answer = async (el, handler, ok = true, error) => {
    const { token } = handler.mock.calls[handler.mock.calls.length - 1][0].detail.change;
    el.saved = ok ? { token, ok: true } : { token, ok: false, error };
    await flush();
};
const still = (on) => {
    window.matchMedia = jest.fn(() => ({ matches: on }));
};

function render(data, props = {}) {
    return mount('c-kvell-first-setup', KvellFirstSetup, { data, today: MONDAY, ...props });
}

beforeEach(() => still(true));
afterEach(() => {
    clearPage();
    forgetHeldImports();
    delete window.matchMedia;
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('SETUP-170 SETUP-171 the box', () => {
    test('SETUP-170 a location with no center opens on the box over a faint empty board, and nothing else', () => {
        const el = render(empty());
        expect($(el, '.veil .ghost[aria-hidden="true"]')).not.toBeNull();
        const box = $(el, '.opening-box');
        expect([box.getAttribute('role'), box.getAttribute('aria-modal'), $(el, 'h1.box-title').textContent]).toEqual(['dialog', 'true', 'Bring in your spreadsheet']);
        expect($$(el, '.opening-box button').map((b) => [b.textContent, b.className])).toEqual([
            ['Choose a file', 'kv-button kv-focus box-choose'],
            ['Get the template', 'kv-link kv-screen-only kv-focus'],
            ['Start by hand', 'kv-button kv-button_text kv-focus'],
            ['Open a Kvell file', 'kv-button kv-button_text kv-focus']
        ]);
        expect($(el, 'input[type="file"]').accept).toBe('.xlsx,.csv');
        expect($(el, '.setup')).toBeNull();
        // A dialog: focus starts inside it, on its one button.
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="choose"]'));
    });

    test('SETUP-170 FILE-9 Choose a file opens the file picker; Open a Kvell file asks for History\'s Back up or move (D262)', () => {
        const el = render(empty());
        const picked = jest.fn();
        $(el, 'input[type="file"]').click = picked;
        $(el, '[data-action="choose"]').click();
        expect(picked).toHaveBeenCalled();
        const asked = listen(el, 'openfile');
        $(el, '[data-action="kvell-file"]').click();
        expect(asked).toHaveBeenCalledTimes(1);
    });

    test('SETUP-171 Start by hand fades the box away with setup beneath, the center\'s card open and its title focused', async () => {
        still(false);
        jest.useFakeTimers();
        const el = render(empty());
        $(el, '[data-action="hand"]').click();
        await flush();
        expect([$(el, '.veil').className, Boolean($(el, '.setup'))]).toEqual(['veil leaving', true]);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-panel-title]'));
        expect($(el, '[data-panel-title]').textContent).toBe('Your center');
        jest.advanceTimersByTime(600);
        await flush();
        expect($(el, '.veil')).toBeNull();
    });

    test('SETUP-171 with reduced motion the box goes at once', async () => {
        const el = render(empty());
        $(el, '[data-action="hand"]').click();
        await flush();
        expect([$(el, '.veil'), Boolean($(el, '.setup'))]).toEqual([null, true]);
    });

    test('SETUP-171 SETUP-178 a file dropped on the box is reviewed under the cards, its save waiting for the center', async () => {
        const el = render(empty());
        const file = new File([utf8Encode('Name,Role\nEli Newman,Assistant\n')], 'teachers.csv');
        const drop = new CustomEvent('drop', { cancelable: true });
        drop.dataTransfer = { files: [file] };
        $(el, '.opening-box').dispatchEvent(drop);
        await settle();
        expect($(el, '[data-import-title]').textContent).toBe('From teachers.csv');
        expect($(el, '[data-import-waits]').textContent).toBe('Add your center first; then the file can be saved.');
        const importer = $(el, 'c-kvell-import');
        expect(importer.shadowRoot.textContent).toContain('teachers.csv');
        expect(importer.shadowRoot.querySelector('[data-action="save"]').getAttribute('aria-disabled')).toBe('true');
        $(el, '[data-action="close-import"]').click();
        await flush();
        expect($(el, 'c-kvell-import')).toBeNull();
    });

    test('SETUP-178 the file saved whole, its review closes, saying so; some not saved, it stays to say what', async () => {
        const el = render(empty());
        const file = new File([utf8Encode('Name,Role\nEli Newman,Assistant\n')], 'teachers.csv');
        const drop = new CustomEvent('drop', { cancelable: true });
        drop.dataTransfer = { files: [file] };
        $(el, '.opening-box').dispatchEvent(drop);
        await settle();
        $(el, 'c-kvell-import').dispatchEvent(new CustomEvent('imported', { detail: { saved: false } }));
        await flush();
        expect(Boolean($(el, 'c-kvell-import'))).toBe(true);
        $(el, 'c-kvell-import').dispatchEvent(new CustomEvent('imported', { detail: { saved: true } }));
        await flush();
        expect([$(el, 'c-kvell-import'), $(el, '[role="status"]').textContent]).toEqual([null, 'The spreadsheet is saved.']);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-panel-title]'));
    });
});

describe('SETUP-172 SETUP-173 the four cards', () => {
    test('SETUP-172 four whole-button cards, a tick or what is missing said in words; before the center only the center opens', async () => {
        const el = render(empty());
        $(el, '[data-action="hand"]').click();
        await flush();
        const cards = $$(el, '.setup-card');
        expect(cards.map((c) => [c.tagName, c.className.includes('kv-card') && !c.className.includes('kv-surface'), c.disabled])).toEqual([
            ['BUTTON', true, false], ['BUTTON', true, true], ['BUTTON', true, true], ['BUTTON', true, true]
        ]);
        expect(cardNames(el)).toEqual(['Center. Its name, hours and days', 'Rooms. 0 rooms', 'Teachers. 0 teachers', 'Schedules. 0 placed']);
        expect($(el, '.coverage-card').disabled).toBe(true);
        expect($(el, '.coverage-card').getAttribute('aria-label')).toBe('Coverage, opens once the four cards are done');
        const half = render({ ...ready(), rooms: [...ready().rooms, { id: 'r-new', name: 'Robins', childCount: 6, ageGroupIds: [] }] });
        expect(cardNames(half)).toEqual(['Center, done. 7:00 AM to 6:00 PM', 'Rooms, 1 missing. 1 without an age group', 'Teachers, done. 4 teachers', 'Schedules, done. 4 placed']);
        expect([$(half, '.card-missing').textContent, $$(half, '.card-tick').length]).toEqual(['1', 3]);
    });

    test('SETUP-173 the first card missing something is open; a card opened shows its list under the cards, pressed again closes; Next goes on', async () => {
        const el = render(withCenter());
        expect($(el, '[data-panel-title]').textContent).toBe('Rooms');
        expect($(el, '[data-card="rooms"]').getAttribute('aria-current')).toBe('true');
        $(el, '[data-card="teachers"]').click();
        await flush();
        expect([$(el, '[data-panel-title]').textContent, el.shadowRoot.activeElement]).toEqual(['Teachers', $(el, '[data-panel-title]')]);
        $(el, '[data-card="teachers"]').click();
        await flush();
        expect($(el, '.panel [data-panel-title]')).toBeNull();
        const done = render({ ...ready(), teachers: [...ready().teachers, { id: 't-eli', name: 'Eli Newman', role: 'lead', active: true }] });
        done.shadowRoot.querySelector('[data-card="rooms"]').click();
        await flush();
        const next = $(done, '.panel-actions [data-card]');
        expect(next.textContent).toBe('Next: Schedules');
        next.click();
        await flush();
        expect($(done, '[data-panel-title]').textContent).toBe('Usual schedules');
        $(done, '[data-action="close"]').click();
        await flush();
        expect([$(done, '[data-panel-title]'), done.shadowRoot.activeElement]).toEqual([null, $(done, '[data-card="schedules"]')]);
    });

    test('SETUP-172 MSG-60 the top says teachers won\'t be messaged, and names the center; with several locations, one can be chosen', async () => {
        const el = render(withCenter(), { locations: [{ id: 'ctr', name: 'Birch Example' }, { id: 'c2', name: 'Maple Example' }], location: 'ctr' });
        expect([$(el, '[data-quiet]').textContent, $(el, '.top-name').textContent]).toEqual(["Teachers won't be messaged while you set up.", 'Birch Example']);
        const moved = listen(el, 'location');
        const pick = $(el, '.top-location select');
        pick.value = 'c2';
        pick.dispatchEvent(new CustomEvent('change'));
        expect(moved.mock.calls[0][0].detail).toEqual({ id: 'c2' });
    });
});

describe('SETUP-174 to SETUP-177 each card', () => {
    test('SETUP-174 the center: refused in words by its fields, then saved marked as the center done, the next card opening', async () => {
        // The computer's time zone starts the form: one Kvell offers, whatever this machine's is.
        const real = Intl.DateTimeFormat.prototype.resolvedOptions;
        jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function () {
            return { ...real.call(this), timeZone: 'America/Chicago' };
        });
        const el = render(empty());
        const saves = listen(el, 'save');
        $(el, '[data-action="hand"]').click();
        await flush();
        expect($$(el, '.day-mark[aria-pressed="true"]').map((d) => d.dataset.day)).toEqual(['1', '2', '3', '4', '5']);
        // SETUP-174 (D215, D227): the house day marks, real buttons saying whether they are pressed, never ticks.
        const marks = $$(el, '.day-marks > .day-mark');
        expect(marks.slice(0, 2).map((d) => [d.tagName, d.type, d.textContent, d.getAttribute('aria-label')])).toEqual([['BUTTON', 'button', 'Mon', 'Monday'], ['BUTTON', 'button', 'Tue', 'Tuesday']]);
        expect($$(el, '.kv-chip')).toEqual([]);
        $(el, '[data-action="save-center"]').click();
        await flush();
        expect($(el, '.kv-error-summary').textContent).toBe('3 things to fix before saving.');
        expect(saves).not.toHaveBeenCalled();
        const name = $(el, '[data-field="name"][data-form="center"]');
        name.value = 'Birch Example';
        name.dispatchEvent(new CustomEvent('change'));
        for (const [field, value] of [['openTime', '07:00'], ['closeTime', '18:00']]) {
            const f = $(el, `c-kvell-time-field[data-field="${field}"]`);
            f.value = value;
            f.dispatchEvent(new CustomEvent('change'));
        }
        const zone = $(el, 'select[data-field="timeZone"]');
        zone.value = 'America/Chicago';
        zone.dispatchEvent(new CustomEvent('change'));
        $(el, '[data-action="save-center"]').click();
        await flush();
        const [change] = sent(saves);
        expect(change).toEqual({ type: 'saveRecord', kind: 'center', record: { name: 'Birch Example', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/Chicago', setupDone: ['center', 'started'] }, token: expect.stringMatching(/^firstSetup-\d+$/) });
        el.data = withCenter({ center: { ...CENTER, timeZone: 'America/Chicago' } });
        await answer(el, saves);
        expect([$(el, '[data-status]').textContent, $(el, '[data-panel-title]').textContent]).toEqual(['Birch Example saved.', 'Rooms']);
    });

    test('SETUP-175 rooms: one without an age group first, chosen and saved at once; a room added by the short form', async () => {
        const data = withCenter({ ageGroups: [{ id: 'tod', name: 'Toddlers', childrenPerTeacher: 4 }], rooms: [{ id: 'r1', name: 'Wrens', childCount: 8, ageGroupIds: ['tod'], displayOrder: 1 }, { id: 'r2', name: 'Robins', childCount: 6, ageGroupIds: [], displayOrder: 2 }] });
        const el = render(data);
        const saves = listen(el, 'save');
        expect($$(el, '[data-room]').map((r) => r.dataset.room)).toEqual(['r2', 'r1']);
        const pick = $(el, '[data-room="r2"] select');
        expect([...pick.options].map((o) => o.textContent)).toEqual(['Choose an age group', 'Toddlers · ratio 1 to 4', 'New age group…']);
        pick.value = 'tod';
        pick.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent(saves)[0]).toMatchObject({ type: 'saveRecord', kind: 'room', record: { id: 'r2', ageGroupIds: ['tod'] } });
        // The short form: the only age group already chosen; a repeated name refused.
        const name = $(el, '[data-field="name"][data-form="room"]');
        name.value = 'wrens';
        name.dispatchEvent(new CustomEvent('change'));
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect($(el, '[data-form="room"] .kv-error').textContent).toBe('There is already one called wrens.');
        name.value = 'Owls';
        name.dispatchEvent(new CustomEvent('change'));
        const kids = $(el, '[data-form="room"] [data-field="children"]');
        kids.value = '10';
        kids.dispatchEvent(new CustomEvent('change'));
        $(el, '[data-action="add-room"]').click();
        await flush();
        expect(sent(saves)[1]).toMatchObject({ type: 'saveRecord', kind: 'room', record: { name: 'Owls', childCount: 10, displayOrder: 3, active: true, ageGroupIds: ['tod'] } });
    });

    test('SETUP-175 a mixed-age room names all its age groups, youngest first, with the strictest ratio', async () => {
        const el = render(withCenter({
            ageGroups: [{ id: 'two', name: 'Twos', childrenPerTeacher: 8 }, { id: 'tod', name: 'Toddlers', childrenPerTeacher: 6 }],
            rooms: [{ id: 'r1', name: 'Wrens', childCount: 12, ageGroupIds: ['tod'], displayOrder: 1 }, { id: 'r2', name: 'Robins', childCount: 12, ageGroupIds: ['two', 'tod'], displayOrder: 2 }, { id: 'r3', name: 'Owls', childCount: 16, ageGroupIds: ['two'], displayOrder: 3 }]
        }));
        $(el, '[data-card="rooms"]').click();
        await flush();
        expect($$(el, '[data-room]').map((r) => [r.dataset.room, r.querySelector('.kv-tag').textContent])).toEqual([['r1', 'Toddlers · 1 to 6'], ['r2', 'Toddlers, Twos · 1 to 6'], ['r3', 'Twos · 1 to 8']]);
    });

    test('SETUP-175 a room with need lines names its age groups without a ratio, which a line may replace', async () => {
        const el = render(withCenter({
            ageGroups: [{ id: 'tod', name: 'Toddlers', childrenPerTeacher: 6 }],
            rooms: [{ id: 'r1', name: 'Wrens', childCount: 12, ageGroupIds: ['tod'], displayOrder: 1, needs: [{ childrenPerPerson: 4 }] }]
        }));
        $(el, '[data-card="rooms"]').click();
        await flush();
        expect($(el, '[data-room="r1"] .kv-tag').textContent).toBe('Toddlers');
    });

    test('SETUP-175 a new age group is saved first, then taken by the room once the records hold it', async () => {
        const el = render(withCenter({ rooms: [{ id: 'r2', name: 'Robins', childCount: 6, ageGroupIds: [] }] }));
        const saves = listen(el, 'save');
        const pick = $(el, '[data-room="r2"] select');
        pick.value = '__new';
        pick.dispatchEvent(new CustomEvent('change'));
        await flush();
        const named = $(el, '[data-room="r2"] [data-field="newName"]');
        named.value = 'Twos';
        named.dispatchEvent(new CustomEvent('change'));
        const ratio = $(el, '[data-room="r2"] [data-field="newRatio"]');
        ratio.value = '8';
        ratio.dispatchEvent(new CustomEvent('change'));
        $(el, '[data-room="r2"] .kv-button').click();
        await flush();
        expect(sent(saves)[0]).toMatchObject({ type: 'saveRecord', kind: 'ageGroup', record: { name: 'Twos', childrenPerTeacher: 8 } });
        el.data = withCenter({ ageGroups: [{ id: 'g-twos', name: 'Twos', childrenPerTeacher: 8 }], rooms: [{ id: 'r2', name: 'Robins', childCount: 6, ageGroupIds: [] }] });
        await answer(el, saves);
        expect(sent(saves)[1]).toMatchObject({ type: 'saveRecord', kind: 'room', record: { id: 'r2', ageGroupIds: ['g-twos'] } });
    });

    test('SETUP-176 teachers: listed with their role; added from a name and role, a blank name refused', async () => {
        const el = render(ready());
        const saves = listen(el, 'save');
        $(el, '[data-card="teachers"]').click();
        await flush();
        expect($$(el, '.person').map((p) => p.textContent)).toEqual(['Ana ExampleLead', 'Ben SampleAssistant', 'Cara FloatFloat', 'Dov TestLead']);
        // A teacher no longer active by today is neither listed nor counted, as the card counts (SETUP-172).
        const gone = ready();
        gone.teachers = gone.teachers.map((t) => (t.name === 'Dov Test' ? { ...t, inactiveFrom: '2026-01-01' } : t));
        const left = render(gone);
        $(left, '[data-card="teachers"]').click();
        await flush();
        expect([$$(left, '.person').length, cardNames(left)[2]]).toEqual([3, 'Teachers, done. 3 teachers']);
        $(el, '[data-action="add-teacher"]').click();
        await flush();
        expect($(el, '[data-form="teacher"] .kv-error').textContent).toBe("Write the teacher's name.");
        const name = $(el, '[data-field="name"][data-form="teacher"]');
        name.value = ' Eli Newman ';
        name.dispatchEvent(new CustomEvent('change'));
        $(el, '[data-action="add-teacher"]').click();
        await flush();
        expect(sent(saves)).toMatchObject([{ type: 'saveRecord', kind: 'teacher', record: { name: 'Eli Newman', role: 'assistant', active: true } }]);
    });

    test('SETUP-177 TEACH-52 schedules: one placed in one step at the center\'s days and hours; those at the center\'s hours counted; substitutes need none', async () => {
        const data = ready();
        data.rooms = [data.rooms[0]];
        data.usualBlocks = data.usualBlocks.filter((b) => b.roomId !== 'r-pre');
        data.teachers = [...data.teachers.filter((t) => t.id !== 't-dov'), { id: 't-eli', name: 'Eli Newman', role: 'lead', active: true }, { id: 't-sub', name: 'Sol Sub', role: 'substitute', active: true }];
        const el = render(data);
        const saves = listen(el, 'save');
        expect($(el, '[data-panel-title]').textContent).toBe('Usual schedules');
        expect($(el, '[data-at-hours]').textContent).toBe("3 at the center's hours, 7:00 AM to 6:00 PM");
        expect($$(el, '[data-teacher]').map((r) => r.dataset.teacher)).toEqual(['t-eli', 't-ana', 't-ben', 't-cara']);
        expect($(el, '[data-teacher="t-eli"] select').value).toBe('r-tod');
        expect(el.shadowRoot.textContent).toContain('No usual schedule needed: Sol Sub (substitute).');
        // The teacher's days are the same house day marks as the center's (D215, D227).
        expect($$(el, '[data-teacher="t-eli"] .day-marks > .day-mark').map((d) => [d.textContent, d.getAttribute('aria-pressed')]).slice(0, 2)).toEqual([['Mon', 'true'], ['Tue', 'true']]);
        $(el, '[data-teacher="t-eli"] [data-day="5"]').click();
        await flush();
        $(el, '[data-action="place"][data-id="t-eli"]').click();
        await flush();
        expect(sent(saves)[0]).toEqual({
            type: 'saveRecords',
            token: expect.stringMatching(/^firstSetup-/),
            changes: [1, 2, 3, 4].map((weekday) => ({ type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-eli', kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '18:00', repeats: 'weekly', effectiveFrom: MONDAY } }))
        });
    });
});

describe('SETUP-179 SETUP-180 who is where, then Coverage', () => {
    test('SETUP-179 once all four are done: who is where on the first open day, short rooms named with how many and when', async () => {
        const data = ready();
        data.usualBlocks = data.usualBlocks.map((b) => (b.id === 'b2' ? { ...b, end: '12:00' } : b));
        const el = render(data);
        expect($(el, '.card-panel h2:not([data-panel-title])').textContent).toBe('Who is where on Monday');
        expect($(el, '[data-short]').textContent).toBe('Toddlers is short. Coverage will show it.');
        expect($$(el, '.preview-room').map((r) => [r.className, r.querySelector('.preview-gap')?.textContent ?? ''])).toEqual([
            ['kv-box preview-room preview-room_short', '1 of 2, 12:00 PM to 12:30 PM and one other time'],
            ['kv-box preview-room', '']
        ]);
        expect([$(el, '.panel [data-panel-title]'), $(el, '[data-status]').textContent]).toEqual([null, '']);
    });

    test('SETUP-180 SETUP-181 Open Coverage marks setting up finished, then says finished; refused, it says so and stays', async () => {
        const el = render(ready());
        const saves = listen(el, 'save');
        const finished = listen(el, 'finished');
        const card = $(el, '.coverage-card');
        expect([card.disabled, card.getAttribute('aria-label'), card.className]).toEqual([false, 'Open Coverage', 'kv-card coverage-card kv-focus']);
        card.click();
        await flush();
        expect(sent(saves)[0]).toMatchObject({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', setupDone: ['center', 'ageGroups', 'rooms', 'teachers'] } });
        expect($(el, '.coverage-card').disabled).toBe(true);
        await answer(el, saves, false, 'Salesforce is busy.');
        expect([finished.mock.calls.length, $(el, '[data-status]').className, $(el, '.coverage-card').disabled]).toEqual([0, 'kv-status kv-warning', false]);
        expect($(el, '[data-status]').textContent).toContain("Setting up wasn't saved");
        $(el, '.coverage-card').click();
        await flush();
        await answer(el, saves);
        expect(finished).toHaveBeenCalledTimes(1);
    });
});
