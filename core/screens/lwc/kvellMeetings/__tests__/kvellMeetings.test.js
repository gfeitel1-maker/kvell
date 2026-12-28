import { createElement } from 'lwc';
import KvellMeetings, { meetingGroups, meetingWhen, meetingChanges, meetingError } from 'c/kvellMeetings';
import { describeChange } from 'c/kvellChangeWords';
import { toDoorSteps } from 'c/kvellRecords';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage } from 'kvell-test/testSupport';

// Today is Monday 7 December 2026. Ana and Ben are in the weekly staff meeting; Cara has a training on
// Wednesday the 9th. Every name is invented.
const STAFF = [
    { id: 'm1', teacherId: 't-ana', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, dates: [], start: '13:00', end: '14:00' },
    { id: 'm2', teacherId: 't-ben', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, dates: [], start: '13:00', end: '14:00' },
    { id: 'm3', teacherId: 't-cara', name: 'Training', key: 'k2', repeats: 'dates', weekday: null, dates: ['2026-12-09'], start: '10:00', end: '11:00' }
];

function render(meetings = STAFF) {
    const el = createElement('c-kvell-meetings', { is: KvellMeetings });
    el.data = smallCenter({ meetings });
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const field = (el, name) => $(el, `[data-meeting-field="${name}"]`);
function type(input, value) {
    input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
}
function tick(input, checked = true) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
}
const person = (el, id) => $(el, `[data-meeting-field="person"][data-teacher-id="${id}"]`);

afterEach(() => {
    clearPage();
});

describe('meetings on the Calendar (D195, R44)', () => {
    test('SETUP-182 each meeting is listed once, with when it is, its times and its people', async () => {
        const el = render();
        await flush();
        expect($(el, 'h2').textContent).toBe('Meetings');
        const rows = $$(el, '.meeting-row').map((r) => r.textContent);
        expect(rows).toEqual([
            'Staff meetingEvery Monday · 1:00 PM to 2:00 PMAna Example and Ben Sample',
            'TrainingWed, Dec 9 · 10:00 AM to 11:00 AMCara Float'
        ]);
    });

    test('SETUP-182 with none, it says what a meeting does', async () => {
        const el = render([]);
        await flush();
        expect($(el, '.kv-empty').textContent).toBe('No meetings yet. People in a meeting are out of their rooms for its time.');
    });

    test('SETUP-182 adding a meeting saves one record a person, sharing a key, as one change', async () => {
        const el = render([]);
        const saves = listen(el, 'save');
        await flush();
        $(el, '[data-action="meeting-add"]').click();
        await flush();
        type(field(el, 'name'), 'Planning day');
        type(field(el, 'start'), '15:00');
        type(field(el, 'end'), '16:00');
        tick(person(el, 't-ana'));
        tick(person(el, 't-cara'));
        await flush();
        expect($(el, '.meeting-people legend').textContent).toContain('2 teachers');
        $(el, '[data-action="meeting-save"]').click();
        await flush();
        const [change] = changes(saves);
        expect(change).toMatchObject({ type: 'saveRecords', how: 'meetingAdded', name: 'Planning day', people: 2 });
        expect(change.changes).toHaveLength(2);
        const keys = new Set(change.changes.map((c) => c.record.key));
        expect(keys.size).toBe(1);
        expect(change.changes[0]).toMatchObject({ type: 'saveRecord', kind: 'meeting', record: { teacherId: 't-ana', name: 'Planning day', repeats: 'dates', dates: [MONDAY], start: '15:00', end: '16:00' } });
        expect(describeChange(change, smallCenter())).toMatchObject({ label: 'Added "Planning day", for 2 people', area: 'Setup' });
        // Every door makes each record (HIST-1).
        expect(toDoorSteps(change, smallCenter()).map((s) => s.op)).toEqual(['create', 'create']);
        // The Calendar's saved line says it was done (D200); the form closes and focus goes back to Add.
        el.saved = { token: change.token, ok: true };
        await flush();
        expect($(el, '.meeting-form')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="meeting-add"]'));
    });

    test('SETUP-182 nothing is sent until it has a name, a day, times on 5-minute marks and someone in it', async () => {
        const el = render([]);
        const saves = listen(el, 'save');
        await flush();
        $(el, '[data-action="meeting-add"]').click();
        await flush();
        const tryIt = async () => {
            $(el, '[data-action="meeting-save"]').click();
            await flush();
            return $(el, '.kv-error')?.textContent;
        };
        expect(await tryIt()).toBe('Give it a name.');
        type(field(el, 'name'), 'Staff meeting');
        expect(await tryIt()).toBe('Enter a start and an end.');
        type(field(el, 'start'), '13:02');
        type(field(el, 'end'), '14:00');
        expect(await tryIt()).toBe('Use times on 5-minute marks.');
        type(field(el, 'start'), '13:00');
        expect(await tryIt()).toBe('Choose who is in it.');
        // The field that is wrong points at the error and has focus.
        expect($(el, '.meeting-people').getAttribute('aria-describedby')).toBe($(el, '.kv-error').id);
        expect(field(el, 'name').getAttribute('aria-describedby')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe(person(el, 't-ana'));
        expect(changes(saves)).toHaveLength(0);
    });

    test('SETUP-182 changing a meeting keeps its people\'s records, adds those ticked and removes those unticked, as one change', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await flush();
        $(el, '[data-key="k1"]').click();
        await flush();
        expect(field(el, 'name').value).toBe('Staff meeting');
        expect($(el, '[data-meeting-field="when"][value="week"]').checked).toBe(true);
        type(field(el, 'weekday'), 'Tuesday');
        tick(person(el, 't-ben'), false);
        tick(person(el, 't-dov'));
        $(el, '[data-action="meeting-save"]').click();
        await flush();
        const [change] = changes(saves);
        expect(change).toMatchObject({ how: 'meetingChanged', people: 2 });
        // TEACH-9: the Mondays before today stay as they were: Ana's record ends yesterday and a new one starts
        // today; Ben, taken out, ends yesterday too; Dov is new from today.
        expect(change.changes).toEqual([
            { type: 'saveRecord', kind: 'meeting', record: { id: 'm1', effectiveUntil: '2026-12-06' } },
            { type: 'saveRecord', kind: 'meeting', record: expect.objectContaining({ teacherId: 't-ana', key: 'k1', repeats: 'weekly', weekday: 2, effectiveFrom: MONDAY }) },
            { type: 'saveRecord', kind: 'meeting', record: expect.objectContaining({ teacherId: 't-dov', key: 'k1', weekday: 2, effectiveFrom: MONDAY }) },
            { type: 'saveRecord', kind: 'meeting', record: { id: 'm2', effectiveUntil: '2026-12-06' } }
        ]);
        expect(describeChange(change, smallCenter({ meetings: STAFF })).label).toBe('Changed "Staff meeting", for 2 people');
    });

    test('SETUP-182 removing a meeting asks first, then removes every person\'s record as one change; a refusal keeps the form', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await flush();
        $(el, '[data-key="k2"]').click();
        await flush();
        $(el, '[data-action="meeting-remove"]').click();
        await flush();
        expect($(el, '.kv-ask p').textContent).toBe('Remove "Training"? Its people are back in their rooms at that time.');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="meeting-keep"]'));
        // Escape answers Keep, and focus goes back to what asked.
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="meeting-remove"]'));
        $(el, '[data-action="meeting-remove"]').click();
        await flush();
        $(el, '[data-action="meeting-remove-yes"]').click();
        await flush();
        const [change] = changes(saves);
        expect(change).toMatchObject({ how: 'meetingRemoved', changes: [{ type: 'removeRecord', kind: 'meeting', id: 'm3' }] });
        expect(describeChange(change, smallCenter({ meetings: STAFF })).label).toBe('Removed "Training"');
        el.saved = { token: change.token, ok: false, error: 'Something went wrong.' };
        await flush();
        expect($(el, '.meeting-form')).not.toBeNull();
    });

    test('SETUP-182 Escape or Cancel closes the form without saving', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await flush();
        $(el, '[data-key="k1"]').click();
        await flush();
        $(el, '.meeting-form').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.meeting-form')).toBeNull();
        expect(changes(saves)).toHaveLength(0);
    });

    test('SETUP-182 a meeting on several dates keeps every one of them when it is changed', async () => {
        const several = [{ id: 'm5', teacherId: 't-cara', name: 'Training', key: 'k5', repeats: 'dates', weekday: null, dates: ['2026-12-10', '2026-12-09'], start: '10:00', end: '11:00', effectiveFrom: MONDAY }];
        const el = render(several);
        const saves = listen(el, 'save');
        await flush();
        expect($(el, '.meeting-row').textContent).toContain('Wed, Dec 9 and Thu, Dec 10');
        $(el, '[data-key="k5"]').click();
        await flush();
        expect(field(el, 'date')).toBeNull();
        expect($(el, '.meeting-dates').textContent).toBe('On Wed, Dec 9 and Thu, Dec 10');
        type(field(el, 'name'), 'First aid');
        $(el, '[data-action="meeting-save"]').click();
        await flush();
        const [change] = changes(saves);
        // Not yet counted on any day, so changed in place, both dates kept.
        expect(change.changes).toEqual([{ type: 'saveRecord', kind: 'meeting', record: expect.objectContaining({ id: 'm5', name: 'First aid', dates: ['2026-12-09', '2026-12-10'] }) }]);
    });

    test('SETUP-182 a meeting all in the past is not listed; saving with nothing changed sends nothing', async () => {
        const past = [{ id: 'm6', teacherId: 't-cara', name: 'Old', key: 'k6', repeats: 'dates', weekday: null, dates: ['2026-12-01'], start: '10:00', end: '11:00' }];
        const ended = [{ ...STAFF[0], id: 'm7', key: 'k7', effectiveUntil: '2026-12-06' }];
        const gone = render([...past, ...ended]);
        await flush();
        expect($$(gone, '.meeting-row')).toHaveLength(0);
        clearPage();
        const el = render();
        const saves = listen(el, 'save');
        await flush();
        $(el, '[data-key="k1"]').click();
        await flush();
        $(el, '[data-action="meeting-save"]').click();
        await flush();
        expect($(el, '.kv-error').textContent).toBe('Nothing changed.');
        expect(changes(saves)).toHaveLength(0);
    });

    test('DATA-49 records sharing a key are one meeting; one with no key is a meeting of its own', () => {
        const groups = meetingGroups({ meetings: [...STAFF, { id: 'm9', teacherId: 't-dov', name: '', key: '', repeats: 'weekly', weekday: 3, start: '09:00', end: '09:30' }] });
        expect(groups.map((g) => [g.key, g.name, g.records.length])).toEqual([['k1', 'Staff meeting', 2], ['record:m9', 'Meeting', 1], ['k2', 'Training', 1]]);
        expect(meetingWhen(groups[0])).toBe('Every Monday');
        expect(meetingChanges({ key: 'k', name: ' A ', when: 'week', date: MONDAY, dates: [], weekday: 'Friday', start: '09:00', end: '10:00', people: [] }, [], MONDAY)).toEqual([]);
        expect(meetingError({ key: 'k', name: 'A', when: 'day', date: '', dates: [], weekday: 'Monday', start: '09:00', end: '10:00', people: ['t'] })).toBe('Choose its day.');
    });
});

describe('SETUP-184 a weekly meeting in certain weeks (R44, R45)', () => {
    const cycled = (meetings, cycleWeeks = 4) => {
        const data = smallCenter({ meetings });
        return { ...data, center: { ...data.center, cycleWeeks } };
    };
    function renderCycled(meetings, cycleWeeks) {
        const el = createElement('c-kvell-meetings', { is: KvellMeetings });
        el.data = cycled(meetings, cycleWeeks);
        el.today = MONDAY;
        document.body.appendChild(el);
        return el;
    }

    test('SETUP-184 the weeks are ticks, all ticked for every week, shown for a weekly meeting only while the cycle is longer than a week', async () => {
        const el = renderCycled(STAFF);
        await flush();
        $(el, '[data-action="meeting-add"]').click();
        await flush();
        expect($(el, '[data-meeting-weeks]')).toBeNull();
        tick($(el, '[data-meeting-field="when"][value="week"]'));
        await flush();
        expect($$(el, '[data-meeting-weeks] label').map((l) => [l.textContent, l.querySelector('input').checked])).toEqual([['Week 1', true], ['Week 2', true], ['Week 3', true], ['Week 4', true]]);
        clearPage();
        const one = renderCycled(STAFF, 1);
        await flush();
        $(one, '[data-action="meeting-add"]').click();
        await flush();
        tick($(one, '[data-meeting-field="when"][value="week"]'));
        await flush();
        expect($(one, '[data-meeting-weeks]')).toBeNull();
    });

    test('SETUP-184 weeks 1 and 3 save on every record and are said in the list; none ticked is refused; all ticked again is every week', async () => {
        const el = renderCycled(STAFF);
        const saves = listen(el, 'save');
        await flush();
        $(el, '.meeting-row').click();
        await flush();
        const week = (n) => $(el, `[data-meeting-field="week"][data-week="${n}"]`);
        tick(week(2), false);
        await flush();
        tick(week(4), false);
        await flush();
        $(el, '[data-action="meeting-save"]').click();
        await flush();
        const [change] = changes(saves);
        expect(change.changes.filter((c) => c.type === 'saveRecord' && c.record.teacherId).map((c) => c.record.weeks)).toEqual([[1, 3], [1, 3]]);
        expect(toDoorSteps(change, cycled(STAFF)).find((s) => s.op === 'create').fields.Weeks__c).toBe('1,3');
        // Not saved after all, so the form stays; then none ticked: refused in words, focus on the first tick.
        el.saved = { token: change.token, ok: false, error: 'Something went wrong.' };
        await flush();
        for (const n of [1, 3]) {
            tick(week(n), false);
            await flush();
        }
        $(el, '[data-action="meeting-save"]').click();
        await flush();
        expect($(el, '[role="alert"]').textContent).toBe('Tick at least one week.');
        expect($(el, '[data-meeting-weeks]').getAttribute('aria-describedby')).toBe($(el, '[role="alert"]').id);
        expect(el.shadowRoot.activeElement).toBe(week(1));
        // Said in the list.
        const held = STAFF.map((m) => (m.repeats === 'weekly' ? { ...m, weeks: [1, 3] } : m));
        expect(meetingWhen(meetingGroups(cycled(held), MONDAY)[0], cycled(held))).toBe('Every Monday in weeks 1 and 3');
        expect(meetingWhen({ repeats: 'weekly', weekday: 1, dates: [], weeks: [2] }, cycled([]))).toBe('Every Monday in week 2');
        // While the center repeats every week, the weeks aren't said.
        expect(meetingWhen(meetingGroups(cycled(held, 1), MONDAY)[0], cycled(held, 1))).toBe('Every Monday');
        // All ticked again: every week, the weeks cleared.
        const form = { key: 'k1', name: 'Staff meeting', when: 'week', date: MONDAY, dates: [], weekday: 'Monday', start: '13:00', end: '14:00', people: ['t-ana'], weeks: '' };
        expect(meetingChanges(form, [held[0]], MONDAY).map((c) => c.record.weeks ?? null)).toEqual([null, []]);
        expect(meetingError({ ...form, weeks: 'none' })).toBe('Tick at least one week.');
    });

    test('SETUP-184 a week the cycle no longer has is dropped when the meeting opens; with none left, none is ticked, to choose', async () => {
        const held = (weeks) => STAFF.map((m) => (m.repeats === 'weekly' ? { ...m, weeks } : m));
        const el = renderCycled(held([1, 3]), 2);
        const saves = listen(el, 'save');
        await flush();
        $(el, '.meeting-row').click();
        await flush();
        expect($$(el, '[data-meeting-field="week"]').map((i) => i.checked)).toEqual([true, false]);
        $(el, '[data-action="meeting-save"]').click();
        await flush();
        expect(changes(saves)[0].changes.filter((c) => c.record?.teacherId).map((c) => c.record.weeks)).toEqual([[1], [1]]);
        clearPage();
        const gone = renderCycled(held([3]), 2);
        await flush();
        $(gone, '.meeting-row').click();
        await flush();
        expect($$(gone, '[data-meeting-field="week"]').map((i) => i.checked)).toEqual([false, false]);
        $(gone, '[data-action="meeting-save"]').click();
        await flush();
        expect($(gone, '[role="alert"]').textContent).toBe('Tick at least one week.');
        clearPage();
        // While the center repeats every week, the meeting opens as every week.
        const every = renderCycled(held([3]), 1);
        await flush();
        $(every, '.meeting-row').click();
        await flush();
        expect($(every, '[data-meeting-weeks]')).toBeNull();
    });
});

describe('TEACH-670 a meeting\'s people', () => {
    test('TEACH-670 a person whose details were erased is never offered as one of a meeting\'s people', async () => {
        const el = createElement('c-kvell-meetings', { is: KvellMeetings });
        const data = smallCenter({ meetings: [] });
        // Erased, and (as only a day they still worked would make them) active on the day asked: still never offered.
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, name: 'Former teacher', erased: true } : t));
        el.data = data;
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        $(el, '[data-action="meeting-add"]').click();
        await flush();
        expect(Boolean(person(el, 't-ana'))).toBe(true);
        expect(Boolean(person(el, 't-ben'))).toBe(false);
    });
});

describe('DATA-68 someone whose first day is still to come', () => {
    test('DATA-68 SETUP-182 they are said to be in a weekly meeting they are in', async () => {
        const el = createElement('c-kvell-meetings', { is: KvellMeetings });
        const data = smallCenter({ meetings: STAFF });
        el.data = { ...data, teachers: data.teachers.map((t) => (t.id === 't-ben' ? { ...t, firstDay: '2026-12-15' } : t)) };
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        expect(el.shadowRoot.textContent).toContain('Ben Sample');
    });
});
