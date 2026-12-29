import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { roleLabel, kindLabel } from 'c/kvellTeachers';
import { frameHeard, noteRecords } from 'c/kvellAutosave';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, resetPage, withCard, watchBar, barButton } from 'kvell-test/testSupport';
import { isKvellField, descriptionOf, shownError, ariaInvalidOf } from 'kvell-test/fieldDriver';

// Today is Monday 7 December 2026; the day before is Sunday the 6th.
const YESTERDAY = '2026-12-06';

function render(data = smallCenter(), today = MONDAY) {
    const el = watchBar(createElement('c-kvell-teachers', { is: KvellTeachers }));
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => withCard(el).$(selector);
const $$ = (el, selector) => withCard(el).$$(selector);
/** D218: Add teacher, in the frame's top bar. */
const add = (el) => barButton(el, 'add');
const group = (el, key) => $(el, `[data-group="${key}"]`);
const namesIn = (el, key) => {
    const active = $$(el, '.teacher').filter(row => !row.getAttribute('aria-description').endsWith(', inactive'));
    const unplaced = $$(el, '[data-summary="unplaced"] button').map(b => b.textContent);
    if (key === 'unplaced') return unplaced;
    if (key === 'inactive') return $$(el, '.teacher').filter(row => !active.includes(row)).map(r => r.textContent);
    return active.map(row => row.textContent).filter(name => !unplaced.includes(name));
};
const rowOf = (el, id) => $(el, `.kv-row[data-id="${id}"]`);
/** A row's accessible description: their rooms, then their role (and qualified as lead when the role doesn't say it). */
const factsOf = (el, id) => rowOf(el, id).getAttribute('aria-description');
const panel = (el, key) => $(el, `[data-panel="${key}"]`);
const daySection = (el, day) => $(el, `.day[data-day="${day}"]`);
const blocksOn = (el, day) => [...daySection(el, day).querySelectorAll('.block')].map((li) => [li.querySelector('.when').textContent, li.querySelector('.block-what').textContent, li.querySelector('.block-note')?.textContent ?? '']);
/** The holder answers the last change sent with a token, after its reload, as kvellSalesforceApp does. */
async function answer(el, handler, ok = true, error = null) {
    const token = changes(handler).filter((c) => c.token).pop().token;
    el.saved = { token, ok, error };
    await flush();
}

async function choose(el, id) {
    rowOf(el, id).click();
    await flush();
    el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await flush();
}

async function type(el, selector, value, root) {
    const input = (root ? root.querySelector(selector) : withCard(el).$(selector));
    if (input.type === 'checkbox') input.checked = value;
    else input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
    // A list is saved once the admin leaves it (SHOW-134), as a person does after choosing.
    if (input.tagName === 'SELECT') input.dispatchEvent(new CustomEvent('focusout'));
    await flush();
}

const block = (id, teacherId, kind, weekday, start, end, extra = {}) => ({ id, teacherId, kind, weekday, start, end, ...extra });

/** Open a block in place with its Change (U7), unless it is open already; its form's Remove then. */
async function openBlock(el, id) {
    if (!$(el, `[data-form] [data-action="remove"][data-id="${id}"], [data-form] [data-action="remove-yes"][data-id="${id}"]`)) {
        $(el, `[data-block="${id}"] [data-action="change"]`).click();
        await flush();
    }
    return $(el, `[data-form] [data-action="remove"][data-id="${id}"]`);
}

/** A block's Remove, under its open Change form, asks "Remove it?" first; answer Remove. */
async function removeIt(el, id) {
    (await openBlock(el, id)).click();
    await flush();
    $(el, '[data-form] [data-action="remove-yes"]').click();
    await flush();
}
/** The ids of a day's blocks, in order. */
const idsOn = (el, day) => [...daySection(el, day).querySelectorAll('.block')].map((li) => li.dataset.block);

/** Ana and Ben in Toddlers on Mondays and Tuesdays; Cara on shift; Dov in Pre-K; Eve inactive. */
function center(overrides = {}) {
    const data = smallCenter();
    return {
        ...data,
        teachers: [
            ...data.teachers.map((t) => (t.id === 't-ben' ? { ...t, qualifiedLead: true, email: 'ben@example.invalid', mobile: '555-0102' } : t)),
            { id: 't-eve', name: 'Eve Former', role: 'assistant', active: false }
        ],
        usualBlocks: [
            ...data.usualBlocks,
            block('b5', 't-ana', 'room', 2, '07:00', '18:00', { roomId: 'r-tod' }),
            block('b6', 't-ana', 'break', 1, '12:00', '12:30')
        ],
        absences: [{ id: 'x1', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Private medical reason' }],
        requests: [{ id: 'q1', teacherId: 't-ana', source: 'email', kind: 'sick', status: 'new', text: 'Private request text' }],
        ...overrides
    };
}

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
});

describe('the teachers list', () => {
    test('TEACH-1 lists every teacher by name, one line in name order, irrespective of assignment or role', () => {
        const el = render(center());
        expect(namesIn(el, 'placed')).toEqual(['Ana Example', 'Ben Sample', 'Dov Test']);
        expect(namesIn(el, 'unplaced')).toEqual(['Cara Float']);
        expect(namesIn(el, 'inactive')).toEqual(['Eve Former']);
        const groups = $$(el, '[data-group]').map((g) => g.dataset.group);
        expect(groups).toEqual(['A', 'B', 'C', 'D', 'E']);
        expect($$(el, '.teacher').map(row => row.textContent)).toEqual(['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test', 'Eve Former']);
        // Qualified as lead only where the role doesn't already say it (D74).
        expect(factsOf(el, 't-ben')).toBe('Toddlers · Assistant, qualified as lead');
        expect(factsOf(el, 't-ana')).toBe('Toddlers · Lead');
        expect(factsOf(el, 't-cara')).toBe('No room · Float');
        expect(rowOf(el, 't-ben').querySelector('b').textContent).toBe('Ben');
        expect([$(el, '.list').getAttribute('aria-label'), add(el).main, panel(el, 'actions')]).toEqual(['Teachers, 5', true, null]);
    });

    test('directory shows a popup before editing and forwards the exact identity and field to an assignment host', async () => {
        const el = render(center());
        el.assignmentEditor = true;
        const edit = jest.fn();
        el.addEventListener('openteacher', edit);
        await flush();
        rowOf(el, 't-ben').click();
        await flush();
        const box = $(el, 'c-kvell-person-popup').shadowRoot;
        expect(box.querySelector('[role=dialog]').getAttribute('aria-label')).toBe('Ben Sample');
        expect(edit).not.toHaveBeenCalled();
        box.querySelector('[data-fact="Placement"]').click();
        expect(edit.mock.calls[0][0].detail).toEqual({ teacherId: 't-ben', field: 'Placement' });
    });

    test('TEACH-1 a teacher in several rooms lists them in the center\'s room order; a missing name shows as (no name)', async () => {
        const data = center({
            teachers: [{ id: 't-x', name: '  ', role: 'float', active: true }, { id: 't-y', role: 'Coordinator' }, { id: 't-z', name: 'Zed', role: '' }],
            usualBlocks: [
                block('1', 't-x', 'room', 2, '07:00', '12:00', { roomId: 'r-pre' }),
                block('2', 't-x', 'room', 1, '07:00', '12:00', { roomId: 'r-tod' }),
                block('3', 't-x', 'room', 3, '07:00', '12:00', { roomId: 'r-gone' })
            ]
        });
        const el = render(data);
        expect(rowOf(el, 't-x').textContent).toBe('(no name)');
        expect(factsOf(el, 't-x')).toBe('Toddlers, Pre-K · Float');
        expect(factsOf(el, 't-y')).toBe('No room · Coordinator');
        expect(factsOf(el, 't-z')).toBe('No room · No role');
        rowOf(el, 't-x').click();
        await flush();
        el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
        await flush();
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('(no name)');
        rowOf(el, 't-y').click();
        await flush();
        el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
        await flush();
        expect(panel(el, 'details').querySelector('[data-field="name"]').value).toBe('');
    });

    test('TEACH-1 every term is the center\'s own word', () => {
        const words = { teacher: 'educator', teachers: 'educators', room: 'classroom', rooms: 'classrooms', lead: 'head teacher', assistant: 'aide', float: 'floater', usualSchedule: 'regular week' };
        const el = render(center({ words }));
        expect(factsOf(el, 't-ben')).toBe('Toddlers · Aide, qualified as head teacher');
        expect(factsOf(el, 't-cara')).toBe('No classroom · Floater');
        expect(add(el).textContent).toBe('Add educator');
        expect($(el, '.list').getAttribute('aria-label')).toBe('Educators, 5');
        expect([$(el, '.find'), $(el, '[data-summary="unplaced"]').previousElementSibling.textContent]).toEqual([null, 'Not placed in classrooms · 1']);
        expect(roleLabel('float', words)).toBe('Floater');
        expect(kindLabel('planning', { planning: 'prep' })).toBe('Prep');
        expect(kindLabel(undefined)).toBe('No kind');
        expect(kindLabel('nap')).toBe('nap');
    });

    test('TEACH-2 active teachers with no room on their usual schedule are gathered as not placed; a block ended before today doesn\'t place anyone', () => {
        const data = center({
            usualBlocks: [
                block('1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod', effectiveUntil: YESTERDAY }),
                block('2', 't-ben', 'room', 1, '07:00', '18:00', { roomId: 'r-tod', effectiveFrom: '2026-12-14' }),
                block('3', 't-dov', 'room', 1, '07:00', '18:00', { roomId: 'r-pre', effectiveUntil: MONDAY }),
                block('4', 't-cara', 'room', 1, '07:00', '18:00', { roomId: null })
            ]
        });
        const el = render(data);
        expect(namesIn(el, 'placed')).toEqual(['Ben Sample', 'Dov Test']);
        expect(namesIn(el, 'unplaced')).toEqual(['Ana Example', 'Cara Float']);
        expect($(el, '[data-summary="unplaced"]').previousElementSibling.textContent).toBe('Not placed in rooms · 2');
    });

    test('TEACH-2 a room block in an inactive room or a room not on the list places nobody; an inactive room is still named, marked inactive', () => {
        const data = center({
            rooms: [...smallCenter().rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r))],
            usualBlocks: [
                block('1', 't-dov', 'room', 1, '07:00', '18:00', { roomId: 'r-pre' }),
                block('2', 't-cara', 'room', 1, '07:00', '18:00', { roomId: 'r-gone' }),
                block('3', 't-ben', 'room', 1, '07:00', '12:00', { roomId: 'r-pre' }),
                block('4', 't-ben', 'room', 2, '07:00', '12:00', { roomId: 'r-tod' })
            ]
        });
        const el = render(data);
        expect(namesIn(el, 'placed')).toEqual(['Ben Sample']);
        expect(namesIn(el, 'unplaced')).toEqual(['Ana Example', 'Cara Float', 'Dov Test']);
        expect(factsOf(el, 't-dov')).toBe('Pre-K (inactive) · Lead');
        expect(factsOf(el, 't-cara')).toBe('No room · Float');
        expect(factsOf(el, 't-ben')).toBe('Toddlers, Pre-K (inactive) · Assistant, qualified as lead');
    });

    test('TEACH-2 a room block on a day the center is closed, or on no real day, places nobody', async () => {
        const data = center({
            usualBlocks: [
                block('1', 't-ana', 'room', 9, '07:00', '18:00', { roomId: 'r-tod' }),
                block('2', 't-ben', 'room', 6, '07:00', '18:00', { roomId: 'r-tod' }),
                block('3', 't-dov', 'room', '1', '07:00', '18:00', { roomId: 'r-pre' })
            ]
        });
        const el = render(data);
        expect(namesIn(el, 'placed')).toEqual(['Dov Test']);
        expect(namesIn(el, 'unplaced')).toEqual(['Ana Example', 'Ben Sample', 'Cara Float']);
        expect(factsOf(el, 't-ben')).toBe('No room · Assistant, qualified as lead');
        // R34: open days listed but none usable open on none, as the rules plan it, so nobody is placed;
        // Saturday listed as text ("6") is read as Saturday and places Ben.
        el.data = { ...data, center: { ...data.center, openWeekdays: [] } };
        await flush();
        expect(namesIn(el, 'placed')).toEqual([]);
        el.data = { ...data, center: { ...data.center, openWeekdays: ['1', '6'] } };
        await flush();
        expect(namesIn(el, 'placed')).toEqual(['Ben Sample', 'Dov Test']);
    });

    test('TEACH-3 SHOW-65 the screen\'s one search narrows the list as the admin types, and says when nobody matches', async () => {
        const el = render(center());
        // No search of its own (D155): the heading card's hands what is typed to the list.
        expect($(el, '[data-search]')).toBeNull();
        el.query = '  BEN ';
        await flush();
        expect($$(el, '.kv-row').map((b) => b.textContent)).toEqual(['Ben Sample']);
        expect(group(el, 'C')).toBeNull();
        el.query = 'zz';
        await flush();
        expect($$(el, '.kv-row')).toEqual([]);
        expect($(el, '.kv-empty').textContent).toBe('No teachers match "zz".');
    });

    test('TEACH-3 a center with no teachers yet says so', () => {
        const el = render({ ...smallCenter(), teachers: undefined, usualBlocks: undefined, rooms: undefined });
        expect($(el, '.kv-empty').textContent).toBe('No teachers yet.');
    });

    test('TEACH-1 nothing shows until there is data and a date', () => {
        const el = watchBar(createElement('c-kvell-teachers', { is: KvellTeachers }));
        document.body.appendChild(el);
        expect($(el, '.teachers')).toBeNull();
        el.data = center();
        el.today = MONDAY;
        expect([el.data.teachers.length, el.today]).toEqual([5, MONDAY]);
    });

    test('TEACH-1 teachers with the same name keep one fixed order', () => {
        const same = (id) => ({ id, name: 'Sam Same', role: 'float', active: true });
        const one = render(center({ teachers: [same('t-2'), same('t-1')] }));
        const two = render(center({ teachers: [same('t-1'), same('t-2')] }));
        const ids = (el) => [...group(el, 'S').querySelectorAll('.kv-row')].map((r) => r.dataset.id);
        expect(ids(one)).toEqual(['t-1', 't-2']);
        expect(ids(two)).toEqual(['t-1', 't-2']);
    });

    test('TEACH-6 the first teacher can be added to a center with none', async () => {
        const el = render({ ...smallCenter(), teachers: undefined, usualBlocks: undefined });
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'First One');
        expect(saved).not.toHaveBeenCalled();
        $(el, '[data-action="create"]').click();
        await flush();
        expect(changes(saved)[0].record.name).toBe('First One');
        el.data = { ...smallCenter(), teachers: [{ id: 't-1', name: 'First One' }], usualBlocks: undefined };
        await answer(el, saved);
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('First One');
        const sel = panel(el, 'details').querySelector('[data-field="role"]');
        expect(sel.value).toBe('');
        expect($$(el, '.day .block')).toEqual([]);
    });
});

describe('a teacher\'s details', () => {
    test('TEACH-4 choosing a teacher shades it with a full outline and shows their details beside the list', async () => {
        const el = render(center());
        await choose(el, 't-ben');
        expect([rowOf(el, 't-ben').className, rowOf(el, 't-ben').getAttribute('aria-pressed')]).toEqual(['kv-row kv-focus teacher kv-selected', 'true']);
        expect(rowOf(el, 't-ana').getAttribute('aria-pressed')).toBe('false');
        const details = panel(el, 'details');
        expect(details.querySelector('h2').textContent).toBe('Ben Sample');
        expect(details.querySelector('[data-field="name"]').value).toBe('Ben Sample');
        expect(details.querySelector('[data-field="role"]').value).toBe('assistant');
        expect(details.querySelector('[data-field="qualifiedLead"]').checked).toBe(true);
        expect(details.querySelector('[data-field="email"]').value).toBe('ben@example.invalid');
        expect(details.querySelector('[data-field="mobile"]').value).toBe('555-0102');
        expect(details.querySelector('[data-field="active"]').checked).toBe(true);
    });

    test('TEACH-4 SHOW-134 each field finished saves the teacher, with role and qualified as lead kept separate (D74)', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="name"]', '  Ana Renamed ');
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'teacher', token: expect.stringMatching(/^teacher-/),
            record: { id: 't-ana', name: 'Ana Renamed', role: 'lead', qualifiedLead: false, email: null, mobile: null, active: true } }]);
        expect($(el, '.status').textContent).toBe('Saving…');
        // Finished while that one waits: sent once it is answered, all in one change.
        await type(el, '[data-field="role"]', 'float');
        await type(el, '[data-field="qualifiedLead"]', true);
        await type(el, '[data-field="email"]', ' ana@example.invalid ');
        await type(el, '[data-field="mobile"]', '555-0101');
        expect(saved).toHaveBeenCalledTimes(1);
        await answer(el, saved);
        expect(changes(saved)[1]).toEqual({ type: 'saveRecord', kind: 'teacher', token: expect.stringMatching(/^teacher-/),
            record: { id: 't-ana', name: 'Ana Renamed', role: 'float', qualifiedLead: true, email: 'ana@example.invalid', mobile: '555-0101', active: true } });
        expect($(el, '.status').textContent).toBe('Saving…');
        await answer(el, saved);
        expect($(el, '.status').textContent).toBe('');
        // Nothing is "Not saved yet" and there is no Save to press.
        expect([$(el, '[data-action="save"]'), $(el, '[data-note="not-saved"]')]).toEqual([null, null]);
    });

    test('TEACH-25 how a teacher gets messages: the center\'s default or a channel set up; one not set up shows as it is', async () => {
        const data = center();
        data.center = { ...data.center, channels: ['email', 'copy', 'teams'], defaultChannel: 'email' };
        data.teachers = data.teachers.map((t) => (t.id === 't-dov' ? { ...t, preferredChannel: 'vonage' } : t));
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const options = () => [...$(el, '[data-field="preferredChannel"]').options].map((o) => [o.value, o.textContent]);
        const shown = () => $(el, '[data-field="preferredChannel"]').value;
        expect(options()).toEqual([['', "The center's default (Email)"], ['email', 'Email'], ['copy', 'Copy']]);
        expect(shown()).toBe('');
        expect($(el, '[data-field="preferredChannel"]').closest('label').querySelector('span').textContent).toBe('How they get messages');
        // Said only when it applies: by email with no address (Ana has none here).
        expect($(el, '[id^="channel-hint"]').textContent).toBe('Email needs an email address.');
        await type(el, '[data-field="preferredChannel"]', 'copy');
        expect($(el, '[id^="channel-hint"]').textContent).toBe('');
        expect(changes(saved)[0].record).toMatchObject({ id: 't-ana', preferredChannel: 'copy' });
        await choose(el, 't-dov');
        expect([options().at(-1), shown()]).toEqual([['vonage', 'Vonage (not available now)'], 'vonage']); // MSG-800
        await type(el, '[data-field="preferredChannel"]', '');
        expect(changes(saved)[1].record).toMatchObject({ id: 't-dov', preferredChannel: null });
        const none = render(smallCenter());
        await choose(none, 't-ana');
        expect([...withCard(none).$('[data-field="preferredChannel"]').options].map((o) => o.textContent)).toEqual(["The center's default (Copy)"]);
        await type(none, '[data-field="name"]', '');
        expect(withCard(none).$('[id^="channel-hint"]').textContent).toBe('');
        // By email with an address filled in: nothing to say.
        const mailed = render({ ...data, teachers: data.teachers.map((t) => (t.id === 't-ana' ? { ...t, email: 'ana@center.test' } : t)) });
        await choose(mailed, 't-ana');
        expect(withCard(mailed).$('[id^="channel-hint"]').textContent).toBe('');
        // Judged by the channel actually used (MSG-4): a saved one not set up falls back to the default.
        const hintFor = async (center, preferredChannel) => {
            const el2 = render({ ...data, center: { ...data.center, ...center }, teachers: data.teachers.map((t) => (t.id === 't-ana' ? { ...t, email: '', preferredChannel } : t)) });
            await choose(el2, 't-ana');
            return withCard(el2).$('[id^="channel-hint"]').textContent;
        };
        expect(await hintFor({ channels: ['email', 'copy'], defaultChannel: 'email' }, 'vonage')).toBe('Email needs an email address.');
        expect(await hintFor({ channels: ['copy'], defaultChannel: 'copy' }, 'email')).toBe('');
    });

    test('TEACH-25 a saved channel named like something every object has shows as it is, marked not set up (follow-up 42)', async () => {
        const data = center();
        data.center = { ...data.center, channels: ['email', 'copy'], defaultChannel: 'email' };
        data.teachers = data.teachers.map((t) => (t.id === 't-dov' ? { ...t, preferredChannel: 'constructor' } : t.id === 't-ana' ? { ...t, preferredChannel: 'toString' } : t));
        const el = render(data);
        const last = () => [...$(el, '[data-field="preferredChannel"]').options].at(-1);
        await choose(el, 't-dov');
        expect([last().value, last().textContent, $(el, '[data-field="preferredChannel"]').value]).toEqual(['constructor', 'constructor (not set up)', 'constructor']);
        await choose(el, 't-ana');
        expect([last().value, last().textContent]).toEqual(['toString', 'toString (not set up)']);
    });

    test('TEACH-4 moving to another teacher shows that teacher\'s own role, not the one picked before (which saved)', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="role"]', 'float');
        await choose(el, 't-dov');
        expect($(el, '[data-field="role"]').value).toBe('lead');
        expect(changes(saved).map((c) => [c.record.id, c.record.role])).toEqual([['t-ana', 'float']]);
    });

    test('TEACH-4 a role Kvell doesn\'t know stays shown as it is and is never written back; choosing a known one writes it', async () => {
        const el = render(center({ teachers: [{ id: 't-y', name: 'Yan', role: 'Coordinator', active: true }] }));
        const saved = listen(el, 'save');
        await choose(el, 't-y');
        const options = [...$(el, '[data-field="role"]').options].map((o) => [o.value, o.textContent, o.selected]);
        expect(options[0]).toEqual(['Coordinator', 'Coordinator', true]);
        await type(el, '[data-field="active"]', false);
        expect(changes(saved)[0].record).toEqual({ id: 't-y', name: 'Yan', qualifiedLead: false, email: null, mobile: null, active: false });
        expect('role' in changes(saved)[0].record).toBe(false);
        await answer(el, saved);
        await type(el, '[data-field="role"]', 'lead');
        expect(changes(saved)[1].record.role).toBe('lead');
    });

    test('TEACH-6 a blank role is refused in words tied to the role, since Salesforce needs one; Enter shows it and moves focus there', async () => {
        const el = render(center({ teachers: [{ id: 't-z', name: 'Zed', role: '', active: true }] }));
        const saved = listen(el, 'save');
        await choose(el, 't-z');
        const role = $(el, '[data-field="role"]');
        expect([role.value, role.getAttribute('aria-invalid')]).toEqual(['', 'false']);
        await type(el, '[data-field="mobile"]', '555-0109');
        // The mobile is fine, but the role (not touched) stops the save: nothing is sent, and it is "Not saved yet".
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '[data-note="not-saved"]').textContent).toBe('Not saved yet');
        $(el, '[data-field="mobile"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await flush();
        expect(role.getAttribute('aria-invalid')).toBe('true');
        expect($(el, `[id="${role.getAttribute('aria-describedby')}"]`).textContent).toBe('Choose a role.');
        expect(withCard(el).focused()).toBe(role);
        await type(el, '[data-field="role"]', 'float');
        expect(changes(saved)[0].record).toMatchObject({ role: 'float', mobile: '555-0109' });
    });

    test('TEACH-6 a name, email address or mobile longer than Salesforce holds is refused in words tied to its field', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const name = $(el, '[data-field="name"]');
        const email = $(el, '[data-field="email"]');
        const mobile = $(el, '[data-field="mobile"]');
        expect([name, email, mobile].map((f) => f.hasAttribute('maxlength'))).toEqual([false, false, false]); // SHOW-178: checked on save
        await type(el, '[data-field="name"]', 'N'.repeat(81));
        await type(el, '[data-field="email"]', `${'e'.repeat(70)}@example.org`);
        await type(el, '[data-field="mobile"]', '5'.repeat(41));
        expect(saved).not.toHaveBeenCalled();
        const errorOf = (input) => [input.getAttribute('aria-invalid'), $(el, `[id="${input.getAttribute('aria-describedby')}"]`).textContent];
        expect(errorOf(name)).toEqual(['true', 'Use 80 characters or fewer.']);
        expect(errorOf(email)).toEqual(['true', 'Use 80 characters or fewer.']);
        expect(errorOf(mobile)).toEqual(['true', 'Use 40 characters or fewer.']);
        expect($(el, '[data-panel="details"] [role="alert"]').textContent).toBe('3 things to fix before saving.');
        await type(el, '[data-field="name"]', `  ${'N'.repeat(80)}  `);
        await type(el, '[data-field="email"]', `${'e'.repeat(68)}@example.org`);
        expect(saved).not.toHaveBeenCalled();
        await type(el, '[data-field="mobile"]', '5'.repeat(40));
        expect(changes(saved)[0].record).toMatchObject({ name: 'N'.repeat(80), email: `${'e'.repeat(68)}@example.org`, mobile: '5'.repeat(40) });
    });

    test('SHOW-178 TEACH-6 a name is counted as Salesforce counts: 40 emoji fit, 41 are too many', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="name"]', '\u{1F331}'.repeat(41));
        expect($(el, '[data-field="name"]').getAttribute('aria-invalid')).toBe('true');
        expect(saved).not.toHaveBeenCalled();
        await type(el, '[data-field="name"]', '\u{1F331}'.repeat(40));
        await type(el, '[data-field="mobile"]', '555 0100');
        expect(changes(saved)[0].record).toMatchObject({ name: '\u{1F331}'.repeat(40) });
    });

    test('TEACH-4 SHOW-134 moving away saves what can be saved and keeps what can\'t, saying so; nothing is asked', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await choose(el, 't-ben');
        expect($(el, '.status').textContent).toBe('');
        await type(el, '[data-field="mobile"]', '555-0199');
        expect(changes(saved)[0].record).toMatchObject({ id: 't-ben', mobile: '555-0199' });
        await answer(el, saved);
        await choose(el, 't-dov');
        expect($(el, '.status').textContent).toBe('');
        await type(el, '[data-field="email"]', 'not-an-address');
        add(el).click();
        await flush();
        expect($(el, '.status').textContent).toBe("Your changes to Dov Test aren't saved yet.");
        expect(rowOf(el, 't-dov').querySelector('.kv-tag').textContent).toBe('Not saved yet');
        await type(el, '[data-field="email"]', 'half@');
        await choose(el, 't-ana');
        expect($(el, '.status').textContent).toBe("The new teacher isn't added yet.");
        // Back to Dov: what was typed is there, with its error, and nothing was sent for it.
        await choose(el, 't-dov');
        expect([$(el, '[data-field="email"]').value, $(el, '[data-field="email"]').getAttribute('aria-invalid')]).toEqual(['not-an-address', 'true']);
        expect(changes(saved)).toHaveLength(1);
        const unnamed = render(center({ teachers: [{ id: 't-n', role: 'lead' }, { id: 't-o', name: 'Other', role: 'lead' }] }));
        await choose(unnamed, 't-n');
        await type(unnamed, '[data-field="mobile"]', '5'.repeat(41));
        await choose(unnamed, 't-o');
        expect($(unnamed, '.status').textContent).toBe("Your changes to (no name) aren't saved yet.");
    });

    test('TEACH-4 a change made elsewhere to the open teacher shows in the form when nothing was typed, and the next save sends it', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const withEmail = (email, extra = {}) => ({ ...data, teachers: data.teachers.map((t) => (t.id === 't-ana' ? { ...t, email, ...extra } : t)) });
        el.data = withEmail('ana@example.invalid');
        await flush();
        expect($(el, '[data-field="email"]').value).toBe('ana@example.invalid');
        expect($(el, '.status').textContent).toBe('');
        await type(el, '[data-field="qualifiedLead"]', true);
        expect(changes(saved)[0].record).toEqual({ id: 't-ana', name: 'Ana Example', role: 'lead', qualifiedLead: true, email: 'ana@example.invalid', mobile: null, active: true });
    });

    test('TEACH-4 a change made elsewhere while the admin has typed changes not saved keeps their typing and says so in words, once', async () => {
        const data = center();
        const el = render(data);
        await choose(el, 't-ana');
        await type(el, '[data-field="mobile"]', '5'.repeat(41)); // can't be saved: kept
        const changed = { ...data, teachers: data.teachers.map((t) => (t.id === 't-ana' ? { ...t, email: 'ana@example.invalid' } : t)) };
        el.data = changed;
        await flush();
        expect([$(el, '[data-field="email"]').value, $(el, '[data-field="mobile"]').value]).toEqual(['ana@example.invalid', '5'.repeat(41)]);
        expect($(el, '.status').textContent).toBe('Ana Example was changed elsewhere. Please check it before saving.');
        el.data = changed; // the same records again: nothing new to say
        await flush();
        $(el, '[data-action="cancel"]').click();
        await flush();
        expect($(el, '.status').textContent).toBe('');
        const unnamed = render(center({ teachers: [{ id: 't-n', role: 'lead' }] }));
        await choose(unnamed, 't-n');
        await type(unnamed, '[data-field="mobile"]', '5'.repeat(41));
        unnamed.data = center({ teachers: [{ id: 't-n', role: 'lead', email: 'n@example.invalid' }] });
        await flush();
        expect($(unnamed, '.status').textContent).toBe('This teacher was changed elsewhere. Please check it before saving.');
    });

    test('TEACH-4 SHOW-134 an open block form put away saves what it can and keeps what it can\'t: another day, another block, Copy, Remove or another teacher', async () => {
        const data = center({ usualBlocks: [
            block('m1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' }),
            block('m2', 't-ana', 'break', 1, '12:00', '12:30'),
            block('odd', 't-ana', 'break', 'x', '10:00', '10:15'),
            block('t1', 't-ana', 'room', 2, '07:00', '18:00', { roomId: 'r-tod' })
        ] });
        const el = render(data);
        const saved = listen(el, 'save');
        const status = () => $(el, '.status').textContent;
        await choose(el, 't-ana');
        daySection(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        daySection(el, 3).querySelector('[data-action="add-block"]').click(); // nothing typed: nothing to say
        await flush();
        expect(status()).toBe('');
        await type(el, '[data-field="start"]', '09:00', $(el, '[data-form]'));
        daySection(el, 4).querySelector('[data-action="add-block"]').click();
        await flush();
        expect(status()).toBe("The new block on Wednesday isn't added yet.");
        expect(daySection(el, 3).querySelector('.kv-tag').textContent).toBe('Not saved yet');
        expect(daySection(el, 4).querySelector('[data-form]')).not.toBeNull();
        daySection(el, 1).querySelectorAll('[data-action="change"]')[0].click();
        await flush();
        expect(status()).toBe('');
        await type(el, '[data-field="end"]', '06:00', $(el, '[data-form]')); // before its start: can't be saved
        daySection(el, 1).querySelectorAll('[data-action="change"]')[1].click();
        await flush();
        expect(status()).toBe("Your change to the block on Monday isn't saved yet.");
        await type(el, '[data-field="end"]', '11:00', $(el, '[data-form]'));
        $(el, '[data-action="copy"]').click();
        await flush();
        expect(status()).toBe("Your change to the block on Monday isn't saved yet.");
        expect($(el, '.confirm')).not.toBeNull();
        $(el, '[data-action="copy-no"]').click();
        await flush();
        daySection(el, '').querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="end"]', '09:30', $(el, '[data-form]'));
        // U7: Remove is in a block's own open form, so opening another block says what was kept first.
        await openBlock(el, idsOn(el, 2)[0]);
        expect(status()).toBe("Your change to the block that isn't on a weekday isn't saved yet.");
        await removeIt(el, idsOn(el, 2)[0]);
        expect(status()).toBe('Removing it from today on.');
        await type(el, '[data-field="mobile"]', '5'.repeat(41));
        daySection(el, 1).querySelectorAll('[data-action="change"]')[0].click();
        await flush();
        await type(el, '[data-field="end"]', '05:00', $(el, '[data-form]'));
        await choose(el, 't-ben');
        expect(status()).toBe("Your change to the block on Monday isn't saved yet. Your changes to Ana Example aren't saved yet.");
        // Only the removal was sent: everything else typed couldn't be saved, and is kept.
        expect(changes(saved).map((c) => c.record ?? c.id)).toEqual([{ id: 't1', effectiveUntil: YESTERDAY }]);
        expect(changes(saved)[0].token).toMatch(/^block-/);
    });

    test('TEACH-4 Copy refused while a block form held changes not saved says both', async () => {
        const el = render(center({ center: { ...smallCenter().center, openWeekdays: [2, 3] } }));
        await choose(el, 't-dov'); // Dov has only a Monday block
        daySection(el, 3).querySelector('[data-action="add-block"]').click();
        await flush();
        await type(el, '[data-field="start"]', '09:00', $(el, '[data-form]'));
        $(el, '[data-action="copy"]').click();
        await flush();
        expect($(el, '.status').textContent).toBe("The new block on Wednesday isn't added yet. Add a block to Tuesday first.");
    });

    test('TEACH-4 SHOW-35 "Open their week" goes at once, sending what can be saved and keeping what can\'t', async () => {
        const el = render(center());
        const moved = listen(el, 'navigate');
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        $(el, '[data-field="mobile"]').value = '555-0101';
        $(el, '[data-field="mobile"]').dispatchEvent(new CustomEvent('input'));
        $(el, '[data-action="week"]').click();
        await flush();
        expect(moved.mock.calls[0][0].detail).toEqual({ screen: 'teacher', teacherId: 't-ana' });
        expect(changes(saved)[0].record).toMatchObject({ id: 't-ana', mobile: '555-0101' });
        const blockOnly = render(center());
        const left = listen(blockOnly, 'navigate');
        await choose(blockOnly, 't-ana');
        daySection(blockOnly, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        await type(blockOnly, '[data-field="start"]', '09:00', $(blockOnly, '[data-form]'));
        $(blockOnly, '[data-action="week"]').click();
        await flush();
        expect(left).toHaveBeenCalledTimes(1);
    });

    test('TEACH-5 a teacher is made inactive, never deleted (ACCESS-3)', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-dov');
        expect($(el, '[data-panel="details"]').textContent).toContain('Past days are kept.');
        // Close only: it saves itself, Cancel only once something isn't saved; nothing that deletes (U7).
        expect($$(el, '[data-panel="details"] .kv-panel-head button, [data-panel="details"] .kv-actions button').map((b) => b.textContent)).toEqual(['Close']);
        // Nor anywhere in the card's sections (TEACH-660), each opened.
        for (const head of $$(el, '[data-panel="details"] [data-fold]')) if (head.getAttribute('aria-expanded') === 'false') head.click();
        await flush();
        expect($$(el, '[data-panel="details"] button').filter((b) => /delete|remove/i.test(`${b.textContent} ${b.getAttribute('aria-label') ?? ''}`))).toEqual([]);
        await type(el, '[data-field="active"]', false);
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'teacher', token: expect.stringMatching(/^teacher-/),
            record: { id: 't-dov', name: 'Dov Test', role: 'lead', qualifiedLead: false, email: null, mobile: null, active: false } }]);
        expect(changes(saved).some((c) => c.type === 'removeRecord' && c.kind === 'teacher')).toBe(false);
    });

    test('TEACH-6 SHOW-134 "Add a teacher" is created once it can be saved, and becomes the teacher being changed when its answer comes', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('New teacher');
        expect(panel(el, 'schedule')).toBeNull();
        expect($(el, '[data-action="week"]')).toBeNull();
        await type(el, '[data-field="name"]', 'Gil New');
        // Nothing is made before "Add teacher" is pressed.
        expect(saved).not.toHaveBeenCalled();
        $(el, '[data-action="create"]').click();
        await flush();
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'teacher', token: expect.stringMatching(/^teacher-/),
            record: { name: 'Gil New', role: 'assistant', qualifiedLead: false, email: null, mobile: null, active: true } }]);
        expect($(el, '.status').textContent).toBe('Saving…');
        const data = center();
        el.data = { ...data, teachers: [...data.teachers] }; // a reload before the new one is in
        await flush();
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('New teacher');
        el.data = { ...data, teachers: [...data.teachers, { id: 't-gil', name: 'Gil New', role: 'assistant', active: true, employeeNumber: '4' }] };
        await flush();
        // The records alone don't settle it: only the answer to the add's own token does.
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('New teacher');
        await answer(el, saved);
        expect(rowOf(el, 't-gil').getAttribute('aria-pressed')).toBe('true');
        expect($(el, '.status').textContent).toBe('');
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('Gil New');
        expect(panel(el, 'schedule')).not.toBeNull();
    });

    test('TEACH-6 a new teacher sent, then another chosen before the answer: the chosen teacher and their draft stay', async () => {
        const data = center();
        const withGil = { ...data, teachers: [...data.teachers, { id: 't-gil', name: 'Gil New', role: 'assistant', active: true, employeeNumber: '4' }] };
        // (Add teacher pressed again takes the waiting add back instead: SHOW-134, tested below.)
        for (const moveOn of [(el) => choose(el, 't-ben')]) {
            const el = render(data);
            const saved = listen(el, 'save');
            add(el).click();
            await flush();
            await type(el, '[data-field="name"]', 'Gil New');
            $(el, '[data-action="create"]').click();
            await flush();
            await moveOn(el);
            await type(el, '[data-field="email"]', 'not-an-address');
            el.data = withGil;
            el.saved = { token: changes(saved)[0].token, ok: true };
            await flush();
            expect(rowOf(el, 't-gil').getAttribute('aria-pressed')).toBe('false');
            expect($(el, '[data-field="email"]').value).toBe('not-an-address');
        }
    });

    test('TEACH-6 only the teacher the admin sent is chosen when they arrive; typing finished meanwhile saves to them, never adding twice', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', ' Gil New ');
        $(el, '[data-action="create"]').click();
        await flush();
        const hana = { id: 't-hana', name: 'Hana Other', role: 'float', active: true };
        el.data = { ...data, teachers: [...data.teachers, hana] };
        await flush();
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('New teacher');
        expect(rowOf(el, 't-hana').getAttribute('aria-pressed')).toBe('false');
        expect($(el, '[data-field="name"]').value).toBe(' Gil New ');
        el.data = { ...data, teachers: [hana, ...data.teachers, { id: 't-gil', name: 'Gil New', role: 'assistant', active: true, employeeNumber: '4' }] };
        await answer(el, saved);
        expect(rowOf(el, 't-gil').getAttribute('aria-pressed')).toBe('true');
        // Finished after sending: it waits, then changes the teacher who arrived rather than adding another.
        const again = render(data);
        const sent = listen(again, 'save');
        add(again).click();
        await flush();
        await type(again, '[data-field="name"]', 'Gil New');
        $(again, '[data-action="create"]').click();
        await flush();
        await type(again, '[data-field="mobile"]', '555-0111');
        expect(sent).toHaveBeenCalledTimes(1);
        again.data = { ...data, teachers: [...data.teachers, { id: 't-gil', name: 'Gil New', role: 'assistant', active: true, employeeNumber: '4' }] };
        await answer(again, sent);
        expect([rowOf(again, 't-gil').getAttribute('aria-pressed'), $(again, '[data-field="mobile"]').value]).toEqual(['true', '555-0111']);
        expect(changes(sent)[1]).toMatchObject({ record: { id: 't-gil', mobile: '555-0111' } });
        expect(changes(sent)[1].token).not.toBe(changes(sent)[0].token);
        expect(saved).toHaveBeenCalledTimes(1);
    });

    test('TEACH-6 a new teacher waits for the answer to its token: another token\'s answer settles nothing, and nothing is added twice', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Gil New');
        $(el, '[data-field="name"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
        el.saved = { token: 'someone-else', ok: true, error: null };
        el.saved = null;
        await flush();
        expect([$(el, '.status').textContent, el.saved]).toEqual(['Saving…', null]);
        el.data = { ...data, teachers: [...data.teachers, { id: 't-gil', name: 'Gil New', role: 'assistant', active: true, employeeNumber: '4' }] };
        await answer(el, saved);
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('Gil New');
        await type(el, '[data-field="mobile"]', '555-0112');
        expect(changes(saved)[1].token).not.toBe(changes(saved)[0].token);
        expect(changes(saved)[1].record.id).toBe('t-gil');
    });

    test('TEACH-6 SHOW-134 a refused add keeps the new teacher\'s form as typed, says it wasn\'t saved, and Try again sends it again', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Gil New');
        $(el, '[data-action="create"]').click();
        await flush();
        await answer(el, saved, false, 'Insufficient access rights.');
        // Salesforce's own words are said once, by the frame's alert.
        expect($(el, '.status').textContent).toBe('');
        expect([panel(el, 'details').querySelector('h2').textContent, $(el, '[data-field="name"]').value]).toEqual(['New teacher', 'Gil New']);
        expect($(el, '[data-note="not-saved"]').textContent).toBe('Not saved yet');
        // A new teacher's form keeps its "Add teacher": pressed again, it is sent again.
        expect($(el, '[data-action="retry"]')).toBeNull();
        $(el, '[data-action="create"]').click();
        await flush();
        await answer(el, saved, false);
        expect($(el, '.status').textContent).toBe('');
        expect(saved).toHaveBeenCalledTimes(2);
    });

    test('TEACH-6 an add answered saved, but with nobody new by that name in the records, closes the form rather than invite a second add', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Gil New');
        $(el, '[data-action="create"]').click();
        await flush();
        el.data = { ...data, teachers: [...data.teachers, { id: 't-gil', name: 'Gil Renamed', role: 'assistant', active: true, employeeNumber: '4' }] };
        await answer(el, saved);
        expect(panel(el, 'details')).toBeNull();
        expect($(el, '.status').textContent).toBe(''); // added: said by the frame's saved line (SHOW-134)
        expect(el.barFocused).toBe('add');
    });

    test('TEACH-6 email addresses Salesforce would refuse are refused in words; ordinary ones pass', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const email = () => $(el, '[data-field="email"]');
        for (const bad of ['ana,lee@example.org', 'ana(x)@example.org', 'ana@example.org.', '.ana@example.org', 'ana@-example.org', 'ana@exa_mple.org', 'ana@example']) {
            await type(el, '[data-field="email"]', bad);
            expect([bad, email().getAttribute('aria-invalid')]).toEqual([bad, 'true']);
        }
        expect(saved).not.toHaveBeenCalled();
        // Salesforce takes these (tried on its org, rust-plan follow-up 11), so Kvell does too.
        for (const good of ["o'brien+tag@mail.example-school.org", 'ana..lee@example.org', 'ana.@example.org', 'ana@example.o']) {
            await type(el, '[data-field="email"]', good);
            expect([good, email().getAttribute('aria-invalid')]).toEqual([good, 'false']);
        }
        expect(changes(saved)[0].record.email).toBe("o'brien+tag@mail.example-school.org");
    });

    test('TEACH-6 a name is needed and a malformed email is refused, in words tied to their field', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="email"]', 'not-an-address');
        // Only the field the admin changed shows its error while they are still filling the form in.
        const name = $(el, '[data-field="name"]');
        const email = $(el, '[data-field="email"]');
        expect([name.getAttribute('aria-invalid'), email.getAttribute('aria-invalid')]).toEqual(['false', 'true']);
        await type(el, '[data-field="name"]', '   ');
        expect(saved).not.toHaveBeenCalled();
        expect(name.getAttribute('aria-invalid')).toBe('false'); // blank is no change from a new teacher's blank
        name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await flush();
        expect(name.getAttribute('aria-invalid')).toBe('true');
        expect($(el, `[id="${name.getAttribute('aria-describedby')}"]`).textContent).toBe('Give the teacher a name.');
        expect($(el, `[id="${email.getAttribute('aria-describedby')}"]`).textContent).toBe('Enter an email address like name@example.org.');
        await type(el, '[data-field="name"]', 'Gil');
        expect(saved).not.toHaveBeenCalled();
        await type(el, '[data-field="email"]', '');
        expect(saved).not.toHaveBeenCalled();
        $(el, '[data-action="create"]').click();
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
    });

    test('SHOW-740 opened with a teacherId (the way back from their week), that teacher is chosen, whether it comes before or after the records; once only', async () => {
        const before = createElement('c-kvell-teachers', { is: KvellTeachers });
        before.teacherId = 't-ben';
        expect(before.teacherId).toBe('t-ben');
        before.today = MONDAY;
        before.data = center();
        document.body.appendChild(before);
        await flush();
        expect(rowOf(before, 't-ben').getAttribute('aria-pressed')).toBe('true');
        expect(panel(before, 'schedule')).not.toBeNull();
        await choose(before, 't-ana');
        before.data = center();
        await flush();
        expect([before.teacherId, rowOf(before, 't-ana').getAttribute('aria-pressed')]).toEqual(['t-ana', 'true']);
        const after = render(center());
        after.teacherId = 't-dov';
        await flush();
        expect(panel(after, 'details').querySelector('h2').textContent).toBe('Dov Test');
        const unknown = render(center());
        unknown.teacherId = 't-nobody';
        unknown.teacherId = null;
        await flush();
        expect([unknown.teacherId, panel(unknown, 'details')]).toEqual([null, null]);
    });

    test('TEACH-12 each teacher offers "Open their week"', async () => {
        const el = render(center());
        const moved = listen(el, 'navigate');
        await choose(el, 't-cara');
        $(el, '[data-action="week"]').click();
        expect(moved.mock.calls[0][0].detail).toEqual({ screen: 'teacher', teacherId: 't-cara' });
    });
});

describe('SHOW-134 a change to a teacher that is refused, undone or left', () => {
    const status = (el) => $(el, '.status').textContent;
    const withEmail = (email) => ({ ...smallCenter(), teachers: smallCenter().teachers.map((t) => (t.id === 't-ana' ? { ...t, email } : t)) });

    test('TEACH-4 SHOW-134 a change to a teacher is sent with a token; refused, the typing stays, marked not saved, and Try again sends it again', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@example.org');
        expect(changes(saved)[0]).toMatchObject({ token: expect.stringMatching(/^teacher-/), record: { id: 't-ana', email: 'ana@example.org' } });
        expect(status(el)).toBe('Saving…');
        el.data = smallCenter(); // refused: the reload is unchanged
        await flush();
        expect($(el, '[data-field="email"]').value).toBe('ana@example.org');
        await answer(el, saved, false, 'Email is not allowed here.');
        expect($(el, '[data-field="email"]').value).toBe('ana@example.org');
        expect(status(el)).toBe('');
        expect($(el, '[data-note="not-saved"]').textContent).toBe('Not saved yet');
        $(el, '[data-action="retry"]').click();
        await flush();
        expect(saved).toHaveBeenCalledTimes(2);
        await type(el, '[data-field="mobile"]', '555-0101'); // finished while waiting
        el.data = withEmail('ana@example.org'); // saved: the reload holds it
        await flush();
        expect([$(el, '[data-field="email"]').value, $(el, '[data-field="mobile"]').value]).toEqual(['ana@example.org', '555-0101']);
        expect(status(el)).toBe('Saving…');
        await answer(el, saved);
        expect(changes(saved)[2].record).toMatchObject({ email: 'ana@example.org', mobile: '555-0101' });
        await answer(el, saved);
        expect(status(el)).toBe('');
    });

    test('TEACH-4 SHOW-134 Undo takes back an autosave: the records bringing the old values back make the form follow them', async () => {
        const el = render(withEmail('ana@example.org'));
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@new.example.org');
        el.data = withEmail('ana@new.example.org');
        await answer(el, saved);
        expect(status(el)).toBe('');
        // Undo (in the frame) puts the old address back: the reload holds it, and the form shows it.
        el.data = withEmail('ana@example.org');
        await flush();
        expect($(el, '[data-field="email"]').value).toBe('ana@example.org');
        expect($(el, '[data-note="not-saved"]')).toBeNull();
        expect(saved).toHaveBeenCalledTimes(1);
    });

    test('TEACH-4 SHOW-134 a draft that can\'t be saved survives leaving the screen and coming back, with its error tied to its field', async () => {
        const first = render();
        const saved = listen(first, 'save');
        await choose(first, 't-ana');
        await type(first, '[data-field="email"]', 'ana@');
        expect(saved).not.toHaveBeenCalled();
        document.body.removeChild(first); // the admin goes to another screen: nothing asked
        const back = render();
        const sent = listen(back, 'save');
        expect(rowOf(back, 't-ana').querySelector('.kv-tag').textContent).toBe('Not saved yet');
        await choose(back, 't-ana');
        const email = $(back, '[data-field="email"]');
        expect([email.value, email.getAttribute('aria-invalid')]).toEqual(['ana@', 'true']);
        expect($(back, `[id="${email.getAttribute('aria-describedby')}"]`).textContent).toBe('Enter an email address like name@example.org.');
        await type(back, '[data-field="email"]', 'ana@example.org');
        expect(changes(sent)[0].record).toMatchObject({ id: 't-ana', email: 'ana@example.org' });
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-4 a reload while saving leaves the form; a teacher who leaves the list is let go with a note', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', ' ana@example.org ');
        el.data = withEmail('ana@example.org');
        await flush();
        await answer(el, saved);
        expect(status(el)).toBe('');
        await choose(el, 't-ben');
        expect(status(el)).toBe(''); // nothing left unsaved
        await choose(el, 't-ana');
        await type(el, '[data-field="mobile"]', '555-0101');
        el.data = { ...smallCenter(), teachers: smallCenter().teachers.filter((t) => t.id !== 't-ana') };
        await flush();
        await answer(el, saved, false);
        expect(status(el)).toBe('That teacher is no longer on the list.');
    });

    test('TEACH-4 Cancel, offered only while something isn\'t saved, puts back the teacher as saved and sends nothing', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        expect($(el, '[data-action="cancel"]')).toBeNull();
        await type(el, '[data-field="mobile"]', '5'.repeat(41));
        $(el, '[data-action="cancel"]').click();
        await flush();
        expect([$(el, '[data-field="mobile"]').value, $(el, '[data-action="cancel"]'), status(el)]).toEqual(['', null, '']);
        expect(saved).not.toHaveBeenCalled();
    });
});

describe('the usual schedule', () => {
    test('TEACH-7 shows each open weekday with its blocks in time order: kind, room for room blocks, times; ended blocks don\'t show', async () => {
        const data = center({
            usualBlocks: [
                block('1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' }),
                block('2', 't-ana', 'break', 1, '12:00', '12:30'),
                block('3', 't-ana', 'planning', '1', '09:00', '10:00'),
                block('4', 't-ana', 'onShift', 3, '07:00', '09:00', { effectiveFrom: '2026-12-14', effectiveUntil: '2026-12-31' }),
                block('5', 't-ana', 'room', 2, '07:00', '18:00', { roomId: 'r-pre', effectiveUntil: YESTERDAY }),
                block('6', 't-ben', 'room', 2, '07:00', '18:00', { roomId: 'r-pre' }),
                block('8', 't-ana', 'break', 1, '12:00', '12:30'),
                block('7', 't-ana', 'planning', 1, '07:00', '09:00')
            ]
        });
        const el = render(data);
        await choose(el, 't-ana');
        expect($(el, '[data-panel="schedule"] .kv-fold-head').textContent).toBe('Schedule');
        expect($$(el, '.day').map((d) => d.querySelector('.day-name').textContent)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
        expect(blocksOn(el, 1)).toEqual([
            ['7:00 AM to 9:00 AM', 'Planning time', ''],
            ['7:00 AM to 6:00 PM', 'Toddlers', ''],
            ['9:00 AM to 10:00 AM', 'Planning time', ''],
            ['12:00 PM to 12:30 PM', 'Break', ''],
            ['12:00 PM to 12:30 PM', 'Break', '']
        ]);
        expect([...daySection(el, 1).querySelectorAll('.block')].slice(3).map((b) => b.dataset.block)).toEqual(['2', '8']);
        expect(blocksOn(el, 2)).toEqual([]);
        expect(daySection(el, 2).querySelector('p').textContent).toBe('Nothing scheduled.');
        expect(blocksOn(el, 3)).toEqual([['7:00 AM to 9:00 AM', 'On shift', 'From Dec 14 · Until Dec 31']]);
    });

    test('TEACH-7 a block on a day the center is closed, or on no real day, still shows so it can be dealt with', async () => {
        const data = center({
            center: { ...smallCenter().center, openWeekdays: ['1', 2, 3, 4, 5, 'x'] },
            rooms: [...smallCenter().rooms, { id: 'r-old', name: 'Old room', active: false }],
            usualBlocks: [
                block('1', 't-ana', 'room', 6, '08:00', '12:00', { roomId: 'r-old' }),
                block('2', 't-ana', 'room', 9, 'soon', null, { roomId: null }),
                block('3', 't-ana', 'nap', 'x', '08:00', '09:00'),
                block('4', 't-ana', 'break', 'x', null, '09:00')
            ]
        });
        const el = render(data);
        await choose(el, 't-ana');
        expect($$(el, '.day').map((d) => d.querySelector('.day-name').textContent)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Not on a weekday']);
        expect(daySection(el, 6).querySelector('p').textContent).toBe('The center is closed on this day.');
        expect(blocksOn(el, 6)).toEqual([['8:00 AM to 12:00 PM', 'Old room', 'Room inactive']]);
        expect(blocksOn(el, '')).toEqual([['8:00 AM to 9:00 AM', 'nap', ''], ['? to 09:00', 'Break', ''], ['soon to ?', 'No room chosen', '']]);
        expect(daySection(el, '').querySelector('[data-action="add-block"]')).toBeNull();
        // Changing them keeps what they have: the inactive room, and empty fields for what is missing.
        daySection(el, 6).querySelector('[data-action="change"]').click();
        await flush();
        expect([...$(el, '[data-form] [data-field="roomId"]').options].filter((o) => o.selected).map((o) => o.textContent)).toEqual(['Old room (inactive)']);
        daySection(el, '').querySelectorAll('[data-action="change"]')[2].click();
        await flush();
        const form = () => daySection(el, '').querySelector('[data-form]');
        expect([form().querySelector('[data-field="roomId"]').value, form().querySelector('[data-field="end"]').value]).toEqual(['', '']);
        daySection(el, '').querySelectorAll('[data-action="change"]')[1].click();
        await flush();
        expect(form().querySelector('[data-field="start"]').value).toBe('');
    });

    test('TEACH-7 with no open weekdays set, Monday to Friday are shown', async () => {
        const data = center({ center: { openTime: '07:00', closeTime: '18:00' } });
        const el = render(data);
        await choose(el, 't-cara');
        expect($$(el, '.day').map((d) => d.dataset.day)).toEqual(['1', '2', '3', '4', '5']);
        el.data = center({ center: { ...smallCenter().center, openWeekdays: [] } });
        await flush();
        expect($$(el, '.day').map((d) => d.dataset.day)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
        // R34: listed but none usable, the center opens on none, as the rules plan it: each day says so.
        expect($$(el, '.day p').map((p) => p.textContent).filter((t) => t.includes('closed'))).toHaveLength(7);
    });

    test('TEACH-10 SHOW-134 a new block is added from today on, once it can be saved, with no room unless it is a room block', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        daySection(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        const form = daySection(el, 2).querySelector('[data-form]');
        expect(form.querySelector('h5').textContent).toBe('Add to Tuesday');
        expect(daySection(el, 2).querySelector('[data-action="add-block"]')).toBeNull();
        expect(form.querySelector('[data-field="weekday"]')).toBeNull(); // the day is the one it opened on
        expect(form.querySelector('[data-action="save-block"]')).toBeNull(); // it saves itself
        await type(el, '[data-field="roomId"]', 'r-pre', form);
        await type(el, '[data-field="kind"]', 'break', form);
        expect(form.querySelector('[data-field="roomId"]')).toBeNull();
        await type(el, '[data-field="start"]', '10:00', form);
        expect(saved).not.toHaveBeenCalled();
        await type(el, '[data-field="end"]', '10:15', form);
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'usualBlock',
            record: { teacherId: 't-cara', kind: 'break', roomId: null, weekday: 2, start: '10:00', end: '10:15', effectiveFrom: MONDAY }, token: expect.stringMatching(/^block-/) }]);
        expect($(el, '.status').textContent).toBe('Saving…');
        const data = center();
        el.data = { ...data, usualBlocks: [...data.usualBlocks, block('nb', 't-cara', 'break', 2, '10:00', '10:15', { effectiveFrom: MONDAY })] };
        await answer(el, saved);
        // The form stays open, now changing the block that arrived.
        expect([$(el, '.status').textContent, $(el, '[data-form] h5').textContent]).toEqual(['', 'Change block']);
        expect(daySection(el, 2).querySelector('.block').className).toContain('kv-selected');
        await type(el, '[data-field="end"]', '10:30', $(el, '[data-form]'));
        expect(changes(saved)[1]).toEqual({ type: 'saveRecord', kind: 'usualBlock', record: { id: 'nb', kind: 'break', roomId: null, weekday: 2, start: '10:00', end: '10:30' }, token: expect.stringMatching(/^block-/) });
    });

    test('TEACH-10 a room block names its room; the room list is the active rooms in the center\'s order', async () => {
        const data = center({ rooms: [...smallCenter().rooms, { id: 'r-old', name: 'Old', active: false }, { id: 'r-inf', name: 'Infants', displayOrder: 0, active: true },
            { id: 'r-b', name: 'Barn', active: true }, { id: 'r-a', name: 'Annex', active: true }] });
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        daySection(el, 1).querySelector('[data-action="add-block"]').click();
        await flush();
        const form = $(el, '[data-form]');
        expect([...form.querySelector('[data-field="roomId"]').options].map((o) => o.textContent)).toEqual(['Choose the room', 'Annex', 'Barn', 'Infants', 'Toddlers', 'Pre-K']);
        await type(el, '[data-field="roomId"]', 'r-pre', form);
        await type(el, '[data-field="start"]', '13:00', form);
        await type(el, '[data-field="end"]', '15:00', form);
        expect(changes(saved)[0].record).toEqual({ teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '13:00', end: '15:00', effectiveFrom: MONDAY });
    });

    test('TEACH-8 SHOW-134 a block is refused in words: no times, end not after start, off the 5-minute marks, a room block with no room', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        daySection(el, 1).querySelector('[data-action="add-block"]').click();
        await flush();
        const form = () => $(el, '[data-form]');
        const said = (field) => {
            const control = form().querySelector(`[data-field="${field}"]`);
            if (isKvellField(control)) return [ariaInvalidOf(control), descriptionOf(control).join(' ')];
            const box = control;
            const ids = box.getAttribute('aria-describedby');
            return [box.getAttribute('aria-invalid'), ids ? withCard(el).$(`[id="${ids}"]`)?.textContent ?? '' : ''];
        };
        // Close with nothing usable: every error shows as it would have on Save, and the form is kept.
        await type(el, '[data-field="start"]', '10:00', form());
        expect(said('roomId')).toEqual(['false', '']); // not touched yet: not marked while being filled in
        expect(said('end')).toEqual(['true', 'Give a start and an end time.']);
        await type(el, '[data-field="end"]', '09:00', form());
        expect(said('end')).toEqual(['true', 'The end time must be after the start time.']);
        await type(el, '[data-field="roomId"]', 'r-tod', form());
        expect(said('roomId')).toEqual(['false', '']);
        await type(el, '[data-field="end"]', '10:07', form());
        expect(said('end')).toEqual(['true', 'Use times on 5-minute marks, such as 7:30 or 7:35.']);
        // Start and End share one error, said under End and marking both (SETUP-77's fields).
        expect(said('start')).toEqual(['true', '']);
        expect(form().querySelector('[role="alert"]').textContent).toBe('One thing to fix before saving.');
        expect(form().querySelector('[data-note="not-saved"]').textContent).toBe('Not saved yet');
        expect(saved).not.toHaveBeenCalled();
        form().querySelector('[data-action="cancel-block"]').click();
        await flush();
        expect($(el, '[data-form]')).toBeNull();
    });

    test('TEACH-8 a block of a kind Kvell doesn\'t know must be given one before it is saved', async () => {
        const el = render(center({ usualBlocks: [block('n', 't-cara', 'nap', 1, '12:00', '13:00')] }));
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        const form = $(el, '[data-form]');
        expect([...form.querySelector('[data-field="kind"]').options].map((o) => [o.textContent, o.selected])[0]).toEqual(['nap', true]);
        await type(el, '[data-field="end"]', '13:30', form);
        expect(saved).not.toHaveBeenCalled();
        form.querySelector('[data-action="close-block"]').click();
        await flush();
        expect($(el, '.status').textContent).toBe("Your change to the block on Monday isn't saved yet.");
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        const kind = $(el, '[data-form] [data-field="kind"]');
        expect($(el, `[id="${kind.getAttribute('aria-describedby')}"]`).textContent).toBe('Choose what this block is.');
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-8 a block with no kind, or with dates Kvell can\'t read, shows what it has', async () => {
        const el = render(center({ usualBlocks: [block('n', 't-cara', undefined, 1, '12:00', '13:00', { effectiveFrom: 'later', effectiveUntil: 'never' })] }));
        await choose(el, 't-cara');
        expect(blocksOn(el, 1)).toEqual([['12:00 PM to 1:00 PM', 'No kind', 'From later · Until never']]);
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        const kind = $(el, '[data-form] [data-field="kind"]');
        expect([kind.value, kind.options[kind.selectedIndex].textContent]).toEqual(['', 'No kind']);
    });

    test('TEACH-9 changing a block that already applied before today ends it yesterday and starts the change today as a new block', async () => {
        const data = center({ usualBlocks: [block('1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod', effectiveFrom: '2026-09-01', effectiveUntil: '2027-06-30' })] });
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        expect(daySection(el, 1).querySelector('.block').className).toBe('block block_movable kv-selected');
        const form = $(el, '[data-form]');
        expect(form.querySelector('h5').textContent).toBe('Change block');
        expect(form.querySelector('[data-field="roomId"]').value).toBe('r-tod');
        await type(el, '[data-field="roomId"]', 'r-pre', form);
        // One change, so one reload; the new block first, so a refusal leaves the old one standing.
        expect(changes(saved)).toEqual([{ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00', effectiveFrom: MONDAY, effectiveUntil: '2027-06-30' } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: '1', effectiveUntil: YESTERDAY } }
        ], token: expect.stringMatching(/^block-/) }]);
        expect($(el, '.status').textContent).toBe('Saving…');
        // Saved: the form now changes the new block, so the next change edits it in place.
        el.data = { ...data, usualBlocks: [{ ...data.usualBlocks[0], effectiveUntil: YESTERDAY }, block('2', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-pre', effectiveFrom: MONDAY, effectiveUntil: '2027-06-30' })] };
        await answer(el, saved);
        await type(el, '[data-field="end"]', '17:00', $(el, '[data-form]'));
        expect(changes(saved)[1].record).toEqual({ id: '2', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '17:00' });
    });

    test('TEACH-9 a block with no start date counts as applied before today; one starting today or later is changed in place', async () => {
        const data = center({
            usualBlocks: [
                block('old', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' }),
                block('new', 't-ana', 'break', 2, '12:00', '12:30', { effectiveFrom: MONDAY })
            ]
        });
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="kind"]', 'onShift', $(el, '[data-form]'));
        expect(changes(saved)).toEqual([{ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'onShift', roomId: null, weekday: 1, start: '07:00', end: '18:00', effectiveFrom: MONDAY } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'old', effectiveUntil: YESTERDAY } }
        ], token: expect.stringMatching(/^block-/) }]);
        saved.mockClear();
        daySection(el, 2).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="end"]', '12:45', $(el, '[data-form]'));
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'usualBlock', record: { id: 'new', kind: 'break', roomId: null, weekday: 2, start: '12:00', end: '12:45' }, token: expect.stringMatching(/^block-/) }]);
    });

    test('TEACH-8 a stored time Kvell can\'t read is refused in words when the block is finished', async () => {
        const el = render(center({ usualBlocks: [block('1', 't-cara', 'onShift', 1, '7am', '09:00')] }));
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        expect(blocksOn(el, 1)).toEqual([['7am to 09:00', 'On shift', '']]);
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="end"]', '09:30', $(el, '[data-form]'));
        // The stored time shows as it is, so the admin sees what to fix; the shared error is under End.
        const field = (name) => $(el, `[data-field="${name}"]`).shadowRoot;
        expect(field('start').querySelector('input').value).toBe('7am');
        expect([field('start').querySelector('input').getAttribute('aria-invalid'), field('end').querySelector('.kv-error').textContent]).toEqual(['true', 'Write the times such as 7:30 AM or 2:15 PM.']);
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-9 a block put back as it was sends nothing; a block changed elsewhere while open is closed with a note', async () => {
        const data = center({ usualBlocks: [block('1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' })] });
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="end"]', '05:00', $(el, '[data-form]'));
        await type(el, '[data-field="end"]', '18:00', $(el, '[data-form]'));
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '[data-form] [data-note="not-saved"]')).toBeNull();
        el.data = { ...data, usualBlocks: [{ ...data.usualBlocks[0], id: 'renamed' }] };
        await flush();
        expect($(el, '[data-form]')).toBeNull();
        expect($(el, '.status').textContent).toBe('That block was changed elsewhere, so nothing was saved.');
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-4 a chosen teacher who leaves the records is let go with a note', async () => {
        const data = center();
        const el = render(data);
        await choose(el, 't-ana');
        el.data = { ...data, teachers: data.teachers.filter((t) => t.id !== 't-ana') };
        await flush();
        expect(panel(el, 'details')).toBeNull();
        expect($(el, '.status').textContent).toBe('That teacher is no longer on the list.');
        await choose(el, 't-ben');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        el.data = { ...data, usualBlocks: undefined };
        await flush();
        expect($(el, '[data-form]')).toBeNull();
        el.data = undefined;
        await flush();
        expect($(el, '.teachers')).toBeNull();
    });

    test('TEACH-9 SHOW-135 removing a block that applied before today ends it yesterday; one starting today or later is removed; each with its own token', async () => {
        const data = center({
            usualBlocks: [
                block('old', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod', effectiveFrom: '2026-01-05' }),
                block('new', 't-ana', 'break', 1, '12:00', '12:30', { effectiveFrom: '2026-12-14' })
            ]
        });
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        expect((await openBlock(el, 'old')).getAttribute('aria-label')).toBe('Remove Monday: Toddlers, 7:00 AM to 6:00 PM, from today on');
        expect((await openBlock(el, 'new')).getAttribute('aria-label')).toBe('Remove Monday: Break, 12:00 PM to 12:30 PM');
        await removeIt(el, 'old');
        // A block already in use is removed from today on; one not started yet is removed outright.
        expect($(el, '.status').textContent).toBe('Removing it from today on.');
        await removeIt(el, 'new');
        expect($(el, '.status').textContent).toBe('Removing it.');
        expect(changes(saved)).toEqual([
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'old', effectiveUntil: YESTERDAY }, token: expect.stringMatching(/^block-/) },
            { type: 'removeRecord', kind: 'usualBlock', id: 'new', token: expect.stringMatching(/^block-/) }
        ]);
        // Each is said once its own answer comes: removed, or not with Salesforce's words.
        el.saved = { token: changes(saved)[1].token, ok: false, error: 'Locked.' };
        await flush();
        expect($(el, '.status').textContent).toBe("The block wasn't removed: Locked.");
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect($(el, '.status').textContent).toBe(''); // done: said by the frame's saved line (SHOW-790)
    });

    test('TEACH-11 "Copy Monday to the other weekdays" asks first, then replaces the other weekdays from today on by the same rule', async () => {
        const data = center({
            usualBlocks: [
                block('m1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' }),
                block('m2', 't-ana', 'break', 1, '12:00', '12:30', { effectiveFrom: '2026-12-14', effectiveUntil: '2027-01-31' }),
                block('t1', 't-ana', 'room', 2, '07:00', '18:00', { roomId: 'r-pre' }),
                block('w1', 't-ana', 'onShift', 3, '07:00', '09:00', { effectiveFrom: '2026-12-09' })
            ]
        });
        const el = render({ ...data, center: { ...data.center, openWeekdays: [1, 2, 3] } });
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const copy = $(el, '[data-action="copy"]');
        expect(copy.textContent).toBe('Copy Monday to the other weekdays');
        copy.click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '.confirm p').textContent).toBe("Copy Monday to Tuesday, Wednesday, starting today? This replaces what's there.");
        $(el, '[data-action="copy-no"]').click();
        await flush();
        expect($(el, '.confirm')).toBeNull();
        $(el, '[data-action="copy"]').click();
        await flush();
        $(el, '[data-action="copy-yes"]').click();
        await flush();
        const copied = (weekday) => [
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '18:00', effectiveFrom: MONDAY } },
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'break', roomId: null, weekday, start: '12:00', end: '12:30', effectiveFrom: '2026-12-14', effectiveUntil: '2027-01-31' } }
        ];
        // One change, so one reload: every copy first, then the old blocks taken off, so a refusal
        // part way never leaves a day emptied. It goes with a token, so its answer is said.
        expect(changes(saved)).toEqual([{ type: 'saveRecords', changes: [
            ...copied(2),
            ...copied(3),
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 't1', effectiveUntil: YESTERDAY } },
            { type: 'removeRecord', kind: 'usualBlock', id: 'w1' }
        ], token: expect.stringMatching(/^block-/) }]);
        expect($(el, '.status').textContent).toBe('Copying Monday to the other weekdays from today on.');
        expect($(el, '.confirm')).toBeNull();
        await answer(el, saved, false, 'Too many.');
        expect($(el, '.status').textContent).toBe("The copy wasn't made: Too many.");
        $(el, '[data-action="copy"]').click();
        await flush();
        $(el, '[data-action="copy-yes"]').click();
        await flush();
        await answer(el, saved);
        expect($(el, '.status').textContent).toBe(''); // done: said by the frame's saved line (SHOW-790)
    });

    test('TEACH-11 copying needs blocks on the first open weekday, said in words, and another day to copy to; it follows the center\'s first open day', async () => {
        const el = render(center({ center: { ...smallCenter().center, openWeekdays: [2, 3] } }));
        const saved = listen(el, 'save');
        await choose(el, 't-ana'); // Ana has Tuesday blocks
        expect($(el, '[data-action="copy"]').textContent).toBe('Copy Tuesday to the other weekdays');
        expect($(el, '[data-action="copy"]').disabled).toBe(false);
        await choose(el, 't-dov'); // Dov has only Monday blocks
        const copy = $(el, '[data-action="copy"]');
        expect(copy.disabled).toBe(false); // kept usable, so keyboard and screen reader users hear why
        copy.click();
        await flush();
        expect($(el, '.confirm')).toBeNull();
        expect($(el, '.status').textContent).toBe('Add a block to Tuesday first.');
        expect(saved).not.toHaveBeenCalled();
        el.data = center({ center: { ...smallCenter().center, openWeekdays: [1] } });
        await flush();
        expect($(el, '[data-action="copy"]')).toBeNull();
    });

    test('TEACH-11 a first day with a block Salesforce would refuse is not copied: it says which needs fixing and sends nothing', async () => {
        const cases = [
            [block('k', 't-ana', 'nap', 1, '12:00', '13:00'), 'Monday has a block that needs fixing first: Choose what this block is.'],
            [block('r', 't-ana', 'room', 1, '07:00', '12:00', { roomId: null }), 'Monday has a block that needs fixing first: Choose the room.'],
            [block('t', 't-ana', 'break', 1, '12:00', '12:07'), 'Monday has a block that needs fixing first: Use times on 5-minute marks, such as 7:30 or 7:35.'],
            [block('u', 't-ana', 'break', 1, 'noon', '13:00'), 'Monday has a block that needs fixing first: Write the times such as 7:30 AM or 2:15 PM.']
        ];
        for (const [bad, said] of cases) {
            const data = center({ usualBlocks: [block('ok', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' }), bad, block('t1', 't-ana', 'room', 2, '07:00', '18:00', { roomId: 'r-tod' })] });
            const el = render(data);
            const saved = listen(el, 'save');
            await choose(el, 't-ana');
            $(el, '[data-action="copy"]').click();
            await flush();
            expect([$(el, '.confirm'), $(el, '.status').textContent]).toEqual([null, said]);
            expect(saved).not.toHaveBeenCalled();
        }
    });

    test('TEACH-11 a first day with a block in an inactive room, or a room not on the list, is not copied: it says so and sends nothing', async () => {
        const cases = [
            [block('i', 't-ana', 'room', 1, '07:00', '12:00', { roomId: 'r-pre' }), "Pre-K is inactive. Please change Monday's block first."],
            [block('g', 't-ana', 'room', 1, '07:00', '12:00', { roomId: 'r-gone' }), 'Monday has a block with a missing room. Please change it first.']
        ];
        for (const [bad, said] of cases) {
            const data = center({
                rooms: smallCenter().rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r)),
                usualBlocks: [block('ok', 't-ana', 'room', 1, '13:00', '18:00', { roomId: 'r-tod' }), bad, block('t1', 't-ana', 'room', 2, '07:00', '18:00', { roomId: 'r-tod' })]
            });
            const el = render(data);
            const saved = listen(el, 'save');
            await choose(el, 't-ana');
            $(el, '[data-action="copy"]').click();
            await flush();
            expect([$(el, '.confirm'), $(el, '.status').textContent]).toEqual([null, said]);
            expect(saved).not.toHaveBeenCalled();
        }
    });

    test('TEACH-11 a block that goes wrong while the question is open stops the copy, and nothing is sent', async () => {
        const good = center({ usualBlocks: [block('m1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' }), block('t1', 't-ana', 'room', 2, '07:00', '18:00', { roomId: 'r-tod' })] });
        const el = render(good);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        $(el, '[data-action="copy"]').click();
        await flush();
        el.data = { ...good, usualBlocks: [block('m1', 't-ana', 'room', 1, '09:00', '08:00', { roomId: 'r-tod' }), good.usualBlocks[1]] };
        await flush();
        $(el, '[data-action="copy-yes"]').click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '.status').textContent).toBe('Monday has a block that needs fixing first: The end time must be after the start time.');
        expect($(el, '.confirm')).toBeNull();
        expect(withCard(el).focused().dataset.action).toBe('copy');
    });

    test('TEACH-8 changing a block whose room has gone, or whose day is odd, keeps what it has visible', async () => {
        const data = center({ usualBlocks: [block('1', 't-ana', 'room', 'x', '07:00', '08:00', { roomId: 'r-gone' })] });
        const el = render(data);
        await choose(el, 't-ana');
        daySection(el, '').querySelector('[data-action="change"]').click();
        await flush();
        const form = $(el, '[data-form]');
        expect([...form.querySelector('[data-field="roomId"]').options].map((o) => [o.textContent, o.selected])[1]).toEqual(['Room not on the list', true]);
        expect([...form.querySelector('[data-field="weekday"]').options][0].textContent).toBe('Choose a day');
    });

    test('TEACH-8 a block on no real day is refused until a day is chosen', async () => {
        const data = center({ usualBlocks: [block('1', 't-ana', 'break', 'x', '10:00', '10:15')] });
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, '').querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="end"]', '10:30', $(el, '[data-form]'));
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '[data-form] [data-note="not-saved"]').textContent).toBe('Not saved yet');
        await type(el, '[data-field="weekday"]', '2', $(el, '[data-form]'));
        expect(changes(saved)).toEqual([{ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'break', roomId: null, weekday: 2, start: '10:00', end: '10:30', effectiveFrom: MONDAY } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: '1', effectiveUntil: YESTERDAY } }
        ], token: expect.stringMatching(/^block-/) }]);
    });
});

describe('SHOW-134 a usual-schedule block that is refused or left', () => {
    const status = (el) => $(el, '.status').textContent;

    async function addBreak(el, day = 2) {
        daySection(el, day).querySelector('[data-action="add-block"]').click();
        await flush();
        await type(el, '[data-form] [data-field="kind"]', 'break');
        await type(el, '[data-form] [data-field="start"]', '10:00');
        await type(el, '[data-form] [data-field="end"]', '10:30');
    }

    test('TEACH-9 SHOW-134 a new block is sent with a token once it can be saved; refused, it keeps what was typed and Try again sends it again', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await addBreak(el);
        expect(changes(saved)[0]).toMatchObject({ type: 'saveRecord', kind: 'usualBlock', token: expect.stringMatching(/^block-/) });
        expect(status(el)).toBe('Saving…');
        await type(el, '[data-form] [data-field="end"]', '10:45'); // finished while waiting: sent after the answer
        expect(saved).toHaveBeenCalledTimes(1);
        el.data = smallCenter(); // refused: the reload is unchanged
        await flush();
        await answer(el, saved, false, 'Start must be before end!');
        expect(status(el)).toBe('');
        expect($(el, '[data-form] [data-field="end"]').value).toBe('10:45');
        expect(saved).toHaveBeenCalledTimes(1); // nothing re-sent after a refusal on its own
        $(el, '[data-action="retry-block"]').click();
        await flush();
        expect(changes(saved)[1].record).toMatchObject({ start: '10:00', end: '10:45' });
        el.data = { ...smallCenter(), usualBlocks: [...smallCenter().usualBlocks, block('nb', 't-ana', 'break', 2, '10:00', '10:45', { effectiveFrom: MONDAY })] };
        await answer(el, saved);
        expect([status(el), $(el, '[data-form] h5').textContent]).toEqual(['', 'Change block']);
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect($(el, '[data-form]')).toBeNull();
        expect(withCard(el).focused()).toBe($(el, '[data-block="nb"] [data-action="change"]'));
    });

    test('TEACH-9 SHOW-134 a refused change to a block keeps its form; one gone from the records meanwhile closes with a note; a form closed while its save waits still hears the answer', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-form] [data-field="end"]', '17:00');
        expect(status(el)).toBe('Saving…');
        el.data = smallCenter(); // refused: the reload is unchanged
        await flush();
        await answer(el, saved, false);
        expect(status(el)).toBe('');
        expect($(el, '[data-form] [data-field="end"]').value).toBe('17:00');
        $(el, '[data-action="retry-block"]').click();
        await flush();
        el.data = { ...smallCenter(), usualBlocks: smallCenter().usualBlocks.filter((b) => b.id !== 'b1') };
        await flush();
        await answer(el, saved, false, 'Refused');
        expect($(el, '[data-form]')).toBeNull();
        expect(status(el)).toBe('That block was changed elsewhere, so nothing was saved.');
        el.data = smallCenter();
        await flush();
        await addBreak(el);
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect([$(el, '[data-form]'), status(el)]).toEqual([null, 'Saving…']); // still saving, and still said here
        await answer(el, saved, false, 'Refused');
        expect(status(el)).toBe("The new block on Tuesday wasn't saved. Open it again to finish.");
        // Kept as typed: Add to Tuesday brings it back, and it isn't sent again just for opening.
        const sends = saved.mock.calls.length;
        daySection(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        expect([$(el, '[data-form] [data-field="kind"]').value, $(el, '[data-form] [data-field="end"]').value]).toEqual(['break', '10:30']);
        expect([saved.mock.calls.length, Boolean($(el, '[data-action="retry-block"]'))]).toEqual([sends, true]);
        // Closed unchanged, a just-refused draft is not sent again; Try again sends it.
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect(saved.mock.calls.length).toBe(sends);
        daySection(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        $(el, '[data-action="retry-block"]').click();
        await flush();
        expect(saved.mock.calls.length).toBe(sends + 1);
        // A form closed while its save waits, then saved: "Saved." is said here when the answer comes.
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect([saved.mock.calls.length, status(el)]).toEqual([sends + 1, 'Saving…']);
        await answer(el, saved);
        expect(status(el)).toBe('');
    });

    test('TEACH-9 SHOW-134 a block form that can\'t be saved survives leaving the screen and coming back', async () => {
        const first = render();
        const saved = listen(first, 'save');
        await choose(first, 't-ana');
        daySection(first, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        await type(first, '[data-form] [data-field="kind"]', 'break');
        await type(first, '[data-form] [data-field="start"]', '10:00');
        document.body.removeChild(first);
        const back = render();
        const sent = listen(back, 'save');
        await choose(back, 't-ana');
        expect(daySection(back, 2).querySelector('.kv-tag').textContent).toBe('Not saved yet');
        daySection(back, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        expect($(back, '[data-form] [data-field="start"]').value).toBe('10:00');
        expect($(back, '[data-form] [data-field="kind"]').value).toBe('break');
        expect(shownError($(back, '[data-form] [data-field="end"]'))).toBe('Give a start and an end time.');
        await type(back, '[data-form] [data-field="end"]', '10:30');
        expect(changes(sent)[0].record).toMatchObject({ kind: 'break', weekday: 2, start: '10:00', end: '10:30' });
        expect(saved).not.toHaveBeenCalled();
    });
});

describe('what these screens never show', () => {
    test('TEACH-15 an absence reason and a request\'s text never appear', async () => {
        const el = render(center());
        await choose(el, 't-ana');
        const html = el.shadowRoot.innerHTML + el.shadowRoot.querySelector('c-kvell-teacher-card').shadowRoot.innerHTML;
        expect(html).not.toContain('Private medical reason');
        expect(html).not.toContain('Private request text');
    });

    test('TEACH-18 a field\'s error goes as soon as that field changes; the other errors stay until the form is finished again', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        const invalid = (field, root) => {
            const node = root ? root.querySelector(`[data-field="${field}"]`) : $(el, `[data-field="${field}"]`);
            return isKvellField(node) ? ariaInvalidOf(node) : node.getAttribute('aria-invalid');
        };
        await type(el, '[data-field="name"]', ' ');
        await type(el, '[data-field="email"]', 'cara-at-nowhere');
        expect([invalid('name'), invalid('email')]).toEqual(['true', 'true']);
        const email = $(el, '[data-field="email"]');
        email.value = 'cara@center.test';
        email.dispatchEvent(new CustomEvent('input')); // typing clears its own error at once
        await flush();
        expect([invalid('name'), invalid('email')]).toEqual(['true', 'false']);
        await type(el, '[data-field="name"]', 'Cara Float');
        expect(invalid('name')).toBe('false');
        expect(changes(saved)[0].record).toMatchObject({ name: 'Cara Float', email: 'cara@center.test' });
        // A block: start and end share one error; a new kind clears the room's, which only a room block needs.
        daySection(el, 1).querySelector('[data-action="add-block"]').click();
        await flush();
        const form = () => $(el, '[data-form]');
        await type(el, '[data-field="end"]', '10:00', form());
        expect([invalid('roomId', form()), invalid('start', form()), invalid('end', form())]).toEqual(['false', 'true', 'true']);
        await type(el, '[data-field="kind"]', 'break', form());
        expect(form().querySelector('[data-field="roomId"]')).toBeNull();
        expect(invalid('start', form())).toBe('true');
        const start = form().querySelector('[data-field="start"]');
        start.value = '09:00';
        start.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([invalid('start', form()), invalid('end', form())]).toEqual(['false', 'false']);
        expect(saved).toHaveBeenCalledTimes(2);
    });

    test('TEACH-18 focus moves to where the work is, and back when a form closes', async () => {
        const data = center({ usualBlocks: [...center().usualBlocks, block('odd', 't-ana', 'break', 'x', '10:00', '10:15')] });
        const el = render(data);
        const focused = () => withCard(el).focused();
        add(el).click();
        await flush();
        expect(focused().dataset.field).toBe('name');
        $(el, '[data-field="email"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await flush();
        expect(focused().dataset.field).toBe('name');
        await choose(el, 't-ana');
        daySection(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        expect(focused().dataset.field).toBe('kind');
        await type(el, '[data-field="start"]', '09:00', $(el, '[data-form]'));
        $(el, '[data-action="cancel-block"]').click();
        await flush();
        expect([focused().dataset.action, focused().dataset.day]).toEqual(['add-block', '2']);
        $(el, '[data-action="copy"]').click();
        await flush();
        expect(focused().dataset.action).toBe('copy-yes');
        $(el, '[data-action="copy-no"]').click();
        await flush();
        expect(focused().dataset.action).toBe('copy');
        $(el, '[data-action="copy"]').click();
        await flush();
        $(el, '[data-action="copy-yes"]').click();
        await flush();
        expect(focused().dataset.action).toBe('copy');
        daySection(el, '').querySelector('[data-action="change"]').click();
        await flush();
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect($(el, '[data-form]')).toBeNull();
    });

    test('TEACH-18 Escape closes the block form, the copy question and "Remove it?", back on the button that opened it', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        const focused = () => withCard(el).focused();
        const escape = (node, key = 'Escape') => node.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
        await choose(el, 't-ana');
        // A new block's form: back on its day's add button; nothing typed, nothing said.
        daySection(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        escape($(el, '[data-form] [data-field="kind"]'), 'Enter');
        await flush();
        expect($(el, '[data-form]')).not.toBeNull();
        escape($(el, '[data-form] [data-field="kind"]'));
        await flush();
        expect([$(el, '[data-form]'), focused(), $(el, '.status').textContent]).toEqual([null, daySection(el, 2).querySelector('[data-action="add-block"]'), '']);
        // A block being changed: back on its Change button, and a change that can't be saved is kept, said in words.
        const row = daySection(el, 1).querySelector('.block');
        row.querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-form] [data-field="end"]', '05:00');
        escape($(el, '[data-form] [data-field="end"]'));
        await flush();
        expect([$(el, '[data-form]'), focused(), $(el, '.status').textContent]).toEqual([null, row.querySelector('[data-action="change"]'), "Your change to the block on Monday isn't saved yet."]);
        // Opened again, it holds what was typed; Cancel puts back what is saved.
        row.querySelector('[data-action="change"]').click();
        await flush();
        expect($(el, '[data-form] [data-field="end"]').value).toBe('05:00');
        $(el, '[data-action="cancel-block"]').click();
        await flush();
        expect($(el, '[data-form] [data-field="end"]').value).toBe('18:00');
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect(focused()).toBe(row.querySelector('[data-action="change"]'));
        // The copy question.
        $(el, '[data-action="copy"]').click();
        await flush();
        escape($(el, '[data-action="copy-yes"]'), 'a');
        await flush();
        expect($(el, '.confirm')).not.toBeNull();
        escape($(el, '[data-action="copy-yes"]'));
        await flush();
        expect([$(el, '.confirm'), focused().dataset.action]).toEqual([null, 'copy']);
        // "Remove it?" is kept, as Keep does, and the panel stays open.
        (await openBlock(el, row.dataset.block)).click();
        await flush();
        escape($(el, '[data-form] [data-action="remove-yes"]'), 'Tab');
        await flush();
        expect($(el, '[data-form] [data-action="remove-yes"]')).not.toBeNull();
        escape($(el, '[data-form] [data-action="remove-yes"]'));
        await flush();
        expect([$(el, '[data-form] [data-action="remove-yes"]'), focused()]).toEqual([null, $(el, '[data-form] [data-action="remove"]')]);
        expect(panel(el, 'details')).not.toBeNull();
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-18 every control is a real button or a labelled input, and focus shows', async () => {
        const el = render(center());
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="add-block"]').click();
        await flush();
        for (const control of $$(el, 'input, select')) {
            expect(control.closest('label')).not.toBeNull();
            expect(control.closest('label').textContent.trim()).not.toBe('');
        }
        for (const button of $$(el, 'button')) {
            expect(button.textContent.trim() || button.getAttribute('aria-label')).toBeTruthy();
            expect(button.className).toContain('kv-focus');
        }
    });
});

describe('one pattern for every editor', () => {
    test('TEACH-4 SHOW-134 the details footer shows only while something isn\'t saved: "Not saved yet" and Cancel, which puts back the teacher as saved and sends nothing', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ben');
        const buttons = () => [...panel(el, 'details').querySelectorAll('.kv-actions button')].map((b) => [b.textContent, b.className]);
        expect(buttons()).toEqual([]);
        await type(el, '[data-field="name"]', '');
        expect(buttons()).toEqual([['Cancel', 'kv-button kv-button_secondary kv-focus']]);
        expect(panel(el, 'details').querySelector('.kv-actions .kv-label').textContent).toBe('Not saved yet');
        expect($(el, '[data-field="name"]').closest('label').querySelector('.kv-error').textContent).not.toBe('');
        $(el, '[data-action="cancel"]').click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        expect([$(el, '[data-field="name"]').value, $(el, '[data-field="mobile"]').value, $(el, '[data-field="name"]').closest('label').querySelector('.kv-error').textContent]).toEqual(['Ben Sample', '555-0102', '']);
        // Back on their row in the list (TEACH-4).
        expect(withCard(el).focused()).toBe(rowOf(el, 't-ben'));
        // Nothing left that isn't saved: moving on says nothing.
        await choose(el, 't-ana');
        expect($(el, '.status').textContent).toBe('');
    });

    test('TEACH-6 Cancel on a new teacher not saved yet drops the draft, sends nothing, and goes back to Add', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        expect($(el, '[data-action="save"]')).toBeNull();
        await type(el, '[data-field="email"]', 'nia@');
        $(el, '[data-action="cancel"]').click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        expect([panel(el, 'details'), $(el, '[data-panel="summary"]') !== null, el.barFocused]).toEqual([null, true, 'add']);
        // Nothing was kept for it.
        add(el).click();
        await flush();
        expect($(el, '[data-field="email"]').value).toBe('');
    });

    test('TEACH-9 SHOW-135 a block\'s Remove asks "Remove it?" in the shared question box (SHOW-181) with Remove and Keep; Keep sends nothing and goes back to Remove', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const id = idsOn(el, 1)[0];
        (await openBlock(el, id)).click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        const remove = () => $(el, '[data-form] .kv-ask');
        expect([remove().querySelector('p').textContent, remove().getAttribute('role')]).toEqual(['Remove it?', 'group']);
        expect([...remove().querySelectorAll('button')].map((b) => [b.textContent, b.className])).toEqual([
            ['Remove', 'kv-button kv-button_small kv-focus'],
            ['Keep', 'kv-button kv-button_secondary kv-button_small kv-focus']
        ]);
        expect(withCard(el).focused().dataset.action).toBe('remove-yes');
        $(el, '[data-action="remove-keep"]').click();
        await flush();
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '[data-action="remove-yes"]')).toBeNull();
        expect(withCard(el).focused()).toBe($(el, '[data-form] [data-action="remove"]'));
        // Doing anything else meanwhile closes the question.
        $(el, '[data-form] [data-action="remove"]').click();
        await flush();
        await type(el, '[data-field="mobile"]', '555-0101');
        expect($(el, '[data-action="remove-yes"]')).toBeNull();
        expect(changes(saved).map((c) => c.kind)).toEqual(['teacher']);
    });

    test('TEACH-18 after a block is removed, focus lands on its day\'s add button, not the top of the page', async () => {
        const el = render(center());
        await choose(el, 't-ana');
        await removeIt(el, idsOn(el, 2)[0]);
        expect(withCard(el).focused()).toBe(daySection(el, 2).querySelector('[data-action="add-block"]'));
    });

    test('TEACH-24 no "a" or "an" is guessed before the center\'s words: a word that breaks the guess never reads wrong', async () => {
        // "unit" takes "a" though it starts with a vowel; "hour aide" takes "an" though it starts with h.
        const words = { room: 'unit', teacher: 'educator', assistant: 'hour aide' };
        const el = render(center({ words, usualBlocks: [block('g', 't-ana', 'room', 1, '07:00', '12:00', { roomId: 'r-gone' })] }));
        const read = () => el.shadowRoot.textContent + el.shadowRoot.querySelector('c-kvell-teacher-card').shadowRoot.textContent;
        expect(read()).toContain('Not placed in units');
        expect(factsOf(el, 't-ana')).toContain('No unit');
        await choose(el, 't-ana');
        expect(read()).toContain('Qualified as lead');
        expect(read()).not.toContain('whatever their role');
        expect($(el, '[data-field="qualifiedLead"]').getAttribute('aria-describedby')).toBeNull();
        $(el, '[data-action="copy"]').click();
        await flush();
        expect($(el, '.status').textContent).toBe('Monday has a block with a missing unit. Please change it first.');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        expect([...$(el, '[data-form] [data-field="roomId"]').options].map((o) => o.textContent).slice(0, 2)).toEqual(['Choose the unit', 'Unit not on the list']);
        expect(read()).not.toMatch(/\b(a|an) (unit|educator|hour aide)\b/i);
    });
});

describe('the editor beside the list (round 1 review)', () => {
    const fs = require('fs');
    const path = require('path');
    const cssOf = (dir) => fs.readFileSync(path.join(__dirname, '..', '..', dir, `${dir}.css`), 'utf8');

    test('TEACH-4 laid out as Rooms: the shared side panel beside the list, a drawer over it below 1180px while a teacher is chosen', async () => {
        const styles = cssOf('kvellTeachers');
        expect(styles).not.toMatch(/position: sticky|grid-template-columns: minmax\(0, 1fr\) 380px/);
        // The same width and narrow point as Rooms: both are the shared kv-split; the drawer itself is the shared kv-panel.
        const shared = cssOf('kvellStyles');
        expect(shared).toMatch(/\.kv-split \{[^}]*grid-template-columns: minmax\(0, 1fr\) var\(--kv-panel-width\);/);
        // D151: narrower than 1180px the right column narrows but stays beside the list; 900px and narrower one column.
        expect(shared).toMatch(/@media \(max-width: 1179\.98px\) \{[^@]*\.kv-split \{\s*grid-template-columns: minmax\(0, 1fr\) var\(--kv-side-width\);/);
        expect(shared).toMatch(/@media \(max-width: 900px\) \{[^@]*\.kv-split \{\s*grid-template-columns: minmax\(0, 1fr\);/);
        expect(shared).toMatch(/\.kv-panel\.kv-panel-open \{[^}]*position: fixed;/);
        const el = render(center());
        expect($(el, '.teachers').classList.contains('kv-split')).toBe(true);
        expect([$(el, 'aside').className, $(el, 'aside').getAttribute('aria-label'), $(el, '[data-panel="summary"]') !== null]).toEqual(['side kv-panel', 'Details', true]);
        await choose(el, 't-ben');
        expect([$(el, 'aside').className, $(el, 'aside').getAttribute('aria-label')]).toEqual(['side kv-panel kv-panel-open', 'Ben Sample']);
    });

    test('TEACH-4 TEACH-660 choosing a teacher moves focus to the card\'s heading; Cancel goes back to their row, or the heading when a search hides it', async () => {
        const el = render(center());
        await choose(el, 't-ben');
        const heading = panel(el, 'details').querySelector('h2');
        expect([withCard(el).focused(), heading.getAttribute('tabindex'), heading.textContent]).toEqual([heading, '-1', 'Ben Sample']);
        // The panel header (U7): the name, their role under it (TEACH-660), and Close at the right; their week is a section (D224).
        expect([...panel(el, 'details').querySelector('.kv-panel-head').children].map((c) => c.tagName)).toEqual(['DIV', 'BUTTON']);
        expect([...panel(el, 'details').querySelector('.kv-panel-heading').children].map((c) => [c.tagName, c.textContent])).toEqual([['H2', 'Ben Sample'], ['P', 'Assistant']]);
        expect([heading.className, $(el, '[data-action="close"]').getAttribute('aria-label')]).toEqual(['kv-panel-title kv-focus', 'Close Ben Sample']);
        el.query = 'ana';
        await flush();
        await type(el, '[data-field="mobile"]', '5'.repeat(41));
        $(el, '[data-action="cancel"]').click();
        await flush();
        expect(withCard(el).focused()).toBe(heading);
    });

    test('TEACH-7 every Change and Remove names its weekday; no note is needed to explain how changes are saved (U7)', async () => {
        const data = center({ usualBlocks: [...center().usualBlocks, block('odd', 't-ana', 'break', 9, '10:00', '10:15')] });
        const el = render(data);
        await choose(el, 't-ana');
        expect(panel(el, 'schedule').querySelector('.save-note')).toBeNull();
        expect(panel(el, 'schedule').textContent).not.toContain('saved on its own');
        const labels = $$(el, '[data-panel="schedule"] [data-action="change"]').map((b) => b.getAttribute('aria-label'));
        expect(labels).toContain('Change Tuesday: Toddlers, 7:00 AM to 6:00 PM');
        expect(new Set(labels).size).toBe(labels.length);
        expect((await openBlock(el, 'odd')).getAttribute('aria-label')).toBe('Remove Not on a weekday: Break, 10:00 AM to 10:15 AM, from today on');
    });

    test('TEACH-7 a schedule block is one line, what it is and its times, with one quiet Change; "Add to" is a quiet text action (U7)', async () => {
        // The card's own styles (kvellTeacherCard, TEACH-660).
        const styles = cssOf('kvellTeacherCard');
        // The first column able to shrink, so nothing pushes Change out of the panel (U1).
        expect(styles).toMatch(/\.block \{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\) auto auto;/);
        expect(styles).toMatch(/\.block-main \{[^}]*min-width: 0;/);
        expect(styles).toMatch(/\.when \{\s*white-space: nowrap;/);
        expect(styles).toMatch(/\.block-remove \{[^}]*margin-left: auto;/);
        const el = render(center());
        await choose(el, 't-ana');
        const row = daySection(el, 1).querySelector('.block');
        expect([...row.querySelector('.block-main').children].map((c) => c.className)).toEqual(['block-what', 'when']);
        // One control per block: about one Tab stop each, never Change, Remove, Move… and Copy… on every row.
        expect([...row.querySelectorAll('button')].map((b) => [b.textContent, b.className, b.getAttribute('aria-expanded')])).toEqual([
            ['Change', 'kv-button kv-button_secondary kv-button_small kv-focus block-change', 'false']
        ]);
        expect(daySection(el, 1).querySelector('[data-action="add-block"]').className).toBe('kv-button kv-button_text kv-focus add');
    });

    test('TEACH-7 Change opens the block in place under its row: its fields, then Move to…, Copy to… and, apart at the end, Remove; Change again closes it (U7)', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const [first, second] = idsOn(el, 1);
        const change = () => $(el, `[data-block="${first}"] [data-action="change"]`);
        change().click();
        await flush();
        // The form is the very next item after its row, in the same list.
        const row = $(el, `[data-block="${first}"]`);
        expect(row.nextElementSibling.matches('[data-form]')).toBe(true);
        expect(row.nextElementSibling.nextElementSibling.dataset.block).toBe(second);
        expect([row.className.includes('kv-selected'), change().getAttribute('aria-expanded')]).toEqual([true, 'true']);
        expect(withCard(el).focused()).toBe($(el, '[data-form] [data-field="kind"]'));
        const more = $(el, '[data-form] .block-more');
        expect([...more.querySelectorAll('button')].map((b) => [b.textContent, b.className])).toEqual([
            ['Move to…', 'kv-button kv-button_text kv-focus'],
            ['Copy to…', 'kv-button kv-button_text kv-focus'],
            ['Remove', 'kv-button kv-button_text kv-focus']
        ]);
        expect(more.querySelector('.block-remove').textContent).toBe('Remove');
        // Move to… keeps the form in place, asking only the day and times, with no Move, Copy or Remove of its own.
        more.querySelector('[data-action="move-block"]').click();
        await flush();
        expect([$(el, '[data-form] .form-title').textContent, $(el, '[data-form] .block-more')]).toEqual(['Move Toddlers', null]);
        expect($(el, `[data-block="${first}"]`).nextElementSibling.matches('[data-form]')).toBe(true);
        $(el, '[data-action="cancel-block"]').click();
        await flush();
        expect([$(el, '[data-form]'), withCard(el).focused()]).toEqual([null, change()]);
        // Change again on the open block closes it, as Cancel does.
        change().click();
        await flush();
        change().click();
        await flush();
        expect([$(el, '[data-form]'), withCard(el).focused(), change().getAttribute('aria-expanded')]).toEqual([null, change(), 'false']);
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-7 a block saved says "Saved" on the row it landed on once its form closes, until the next thing is opened (U7)', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        const id = idsOn(el, 1)[0];
        $(el, `[data-block="${id}"] [data-action="change"]`).click();
        await flush();
        await type(el, '[data-field="end"]', '17:00', $(el, '[data-form]'));
        // The holder saves it and reloads: the block now ends at 5:00 PM.
        const record = changes(saved)[0];
        const sent = record.type === 'saveRecords' ? record.changes[0].record : record.record;
        el.data = { ...data, usualBlocks: [...data.usualBlocks.filter((b) => b.id !== id), { ...data.usualBlocks.find((b) => b.id === id), ...sent, id: 'b-new', effectiveFrom: MONDAY }] };
        await flush();
        await answer(el, saved);
        expect($(el, '.block_saved')).toBeNull(); // still open on it
        $(el, '[data-action="close-block"]').click();
        await flush();
        const marked = $(el, '.block_saved');
        expect([marked.dataset.block, marked.querySelector('.block-saved').textContent, marked.querySelector('.when').textContent]).toEqual(['b-new', 'Saved', '7:00 AM to 5:00 PM']);
        expect(withCard(el).focused()).toBe(marked.querySelector('[data-action="change"]'));
        expect($$(el, '.block-saved')).toHaveLength(1);
        daySection(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        expect($(el, '.block-saved')).toBeNull();
    });
});

describe('the side panel', () => {
    test('TEACH-4 SHOW-134 Close puts the teacher away, saving what can be saved, keeping and saying what can\'t, and returns focus to their row', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ben');
        await type(el, '[data-field="mobile"]', '5'.repeat(41));
        $(el, '[data-action="close"]').click();
        await flush();
        expect([panel(el, 'details'), $(el, '.status').textContent, withCard(el).focused()]).toEqual([null, "Your changes to Ben Sample aren't saved yet.", rowOf(el, 't-ben')]);
        expect(rowOf(el, 't-ben').getAttribute('aria-pressed')).toBe('false');
        // With the search hiding the row, focus goes to Add teacher.
        await choose(el, 't-ben');
        $(el, '[data-action="cancel"]').click();
        await flush();
        el.query = 'ana';
        await flush();
        $(el, '[data-action="close"]').click();
        await flush();
        expect([$(el, '.status').textContent, el.barFocused]).toEqual(['', 'add']);
        el.query = '';
        await flush();
        el.barFocused = undefined;
        // A new teacher that can't be saved yet: kept, and back to Add.
        add(el).click();
        await flush();
        await type(el, '[data-field="email"]', 'nia@');
        $(el, '[data-action="close"]').click();
        await flush();
        expect([$(el, '.status').textContent, el.barFocused]).toEqual(["The new teacher isn't added yet.", 'add']);
        expect(saved).not.toHaveBeenCalled();
        add(el).click();
        await flush();
        expect($(el, '[data-field="email"]').value).toBe('nia@');
    });

    test('TEACH-18 Escape in the panel closes it, unless a block form or a question inside takes it first; a change being saved is not called kept', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        const escape = (node, key = 'Escape') => node.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
        await choose(el, 't-ana');
        escape($(el, '[data-field="mobile"]'), 'Enter');
        await flush();
        expect(panel(el, 'details')).not.toBeNull();
        escape($(el, '[data-field="mobile"]'));
        await flush();
        expect([panel(el, 'details'), withCard(el).focused()]).toEqual([null, rowOf(el, 't-ana')]);
        // Escape on the panel's status line with nothing open does nothing.
        escape($(el, '.status'));
        await flush();
        // A change sent and waiting: closing doesn't call it kept; "Saving…" stays and its answer is said (SHOW-134).
        await choose(el, 't-ben');
        await type(el, '[data-field="mobile"]', '555-9999');
        expect(saved).toHaveBeenCalledTimes(1);
        escape($(el, '[data-field="mobile"]'));
        await flush();
        expect([panel(el, 'details'), $(el, '.status').textContent]).toEqual([null, 'Saving…']);
        el.saved = { token: saved.mock.calls[0][0].detail.change.token, ok: true };
        await flush();
        expect($(el, '.status').textContent).toBe('');
    });

    test('TEACH-6 the fields that must be filled say so in their label and to screen readers', async () => {
        const el = render(center());
        await choose(el, 't-ben');
        expect($$(el, '[data-panel="details"] [aria-required="true"]').map((i) => [i.dataset.field, i.closest('label').querySelector('span').textContent]))
            .toEqual([['name', 'Name (required)'], ['role', 'Role (required)']]);
    });
});

describe('SHOW-35 leaving Teachers asks nothing', () => {
    test('the screen offers the frame nothing to ask about: changes save themselves, and what can\'t be saved is kept', async () => {
        const el = render();
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@');
        expect([el.hasUnsavedChanges, el.isStillSaving]).toEqual([undefined, undefined]);
    });
});

describe('SHOW-134 a teacher closed with a refused or waiting save', () => {
    test('TEACH-4 SHOW-134 Close never sends a just-refused draft again; a save answered after Close is still said, and a refused one is kept to open again', async () => {
        const el = render();
        const saved = listen(el, 'save');
        const status = () => $(el, '.status').textContent;
        await choose(el, 't-ben');
        await type(el, '[data-field="mobile"]', '555-1111');
        await answer(el, saved, false, 'No.');
        expect(status()).toBe('');
        $(el, '[data-action="close"]').click();
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
        // Kept as typed and still refused: opening it again sends nothing until Try again or a new edit.
        await choose(el, 't-ben');
        expect([$(el, '[data-field="mobile"]').value, saved.mock.calls.length]).toEqual(['555-1111', 1]);
        await type(el, '[data-field="mobile"]', '555-2222');
        expect(saved).toHaveBeenCalledTimes(2);
        $(el, '[data-action="close"]').click();
        await flush();
        expect(status()).toBe('Saving…');
        await answer(el, saved, false, 'Still no.');
        expect(status()).toBe("Ben Sample wasn't saved. Open it again to finish.");
        await choose(el, 't-ben');
        expect([$(el, '[data-field="mobile"]').value, saved.mock.calls.length]).toEqual(['555-2222', 2]);
    });
});

describe('review: nothing typed is lost, nothing old is written back', () => {
    const typeOnly = async (el, selector, value) => {
        const input = $(el, selector);
        input.value = value;
        input.dispatchEvent(new CustomEvent('input'));
        await flush();
    };
    const pick = async (el, selector, value) => {
        const select = $(el, selector);
        select.value = value;
        select.dispatchEvent(new CustomEvent('change'));
        await flush();
    };
    const leaveField = async (el, selector) => {
        $(el, selector).dispatchEvent(new CustomEvent('focusout'));
        await flush();
    };

    test('TEACH-4 SHOW-134 a change finished while a save waits is not lost when the panel closes: it is sent once the first is answered', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="name"]', 'Ana Two');
        await type(el, '[data-field="email"]', 'ana@example.org');
        expect(saved).toHaveBeenCalledTimes(1);
        $(el, '[data-action="close"]').click();
        await flush();
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(changes(saved)[1]).toMatchObject({ record: { id: 't-ana', name: 'Ana Two', email: 'ana@example.org' } });
        expect($(el, '.status').textContent).toBe('Saving…');
    });

    test('TEACH-4 SHOW-134 a change finished while a save waits, then another teacher chosen and the save refused: the later change is kept and comes back', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="name"]', 'Ana Two');
        await type(el, '[data-field="email"]', 'ana@example.org');
        await choose(el, 't-ben');
        el.saved = { token: changes(saved)[0].token, ok: false, error: 'No.' };
        await flush();
        expect($(el, '.status').textContent).toBe("Ana Two wasn't saved. Open it again to finish.");
        await choose(el, 't-ana');
        expect([$(el, '[data-field="name"]').value, $(el, '[data-field="email"]').value, saved.mock.calls.length]).toEqual(['Ana Two', 'ana@example.org', 1]);
    });

    test('TEACH-4 SHOW-134 leaving the screen while a save waits keeps the change finished after it', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="name"]', 'Ana Two');
        await type(el, '[data-field="email"]', 'ana@example.org');
        document.body.removeChild(el);
        const back = render(center());
        const sent = listen(back, 'save');
        await choose(back, 't-ana');
        // Its first save still waits (handed to the frame, taken back here): nothing is sent twice,
        // and the change kept after it goes once that save is answered.
        expect([$(back, '[data-field="email"]').value, sent.mock.calls.length, $(back, '.status').textContent]).toEqual(['ana@example.org', 0, 'Saving…']);
        back.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(changes(sent)[0]).toMatchObject({ record: { id: 't-ana', name: 'Ana Two', email: 'ana@example.org' } });
        expect(saved).toHaveBeenCalledTimes(1);
    });

    test('TEACH-6 SHOW-134 a change finished while a new teacher is being added, then closed: kept for the teacher who arrived', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Gil New');
        $(el, '[data-action="create"]').click();
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
        await type(el, '[data-field="mobile"]', '555-0111');
        $(el, '[data-action="close"]').click();
        await flush();
        el.data = { ...data, teachers: [...data.teachers, { id: 't-gil', name: 'Gil New', role: 'assistant', active: true, employeeNumber: '4' }] };
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect($(el, '.status').textContent).toBe("Your last change to Gil New isn't saved yet. Open it again to finish.");
        await choose(el, 't-gil');
        expect($(el, '[data-field="mobile"]').value).toBe('555-0111');
        expect(changes(saved)[1]).toMatchObject({ record: { id: 't-gil', mobile: '555-0111' } });
    });

    test('TEACH-4 SHOW-134 refused: leaving a field without an edit sends nothing; Try again and Enter do', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="name"]', 'Ana Two');
        await answer(el, saved, false, 'No.');
        $(el, '[data-field="email"]').dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
        $(el, '[data-action="retry"]').click();
        await flush();
        expect(saved).toHaveBeenCalledTimes(2);
        await answer(el, saved, false, 'No.');
        $(el, '[data-field="name"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await flush();
        expect(saved).toHaveBeenCalledTimes(3);
    });

    test('TEACH-4 D93 a refusal over another admin\'s change: fields not typed take their value, so Try again never writes back the old one', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ben');
        await type(el, '[data-field="name"]', 'Ben Two');
        el.data = { ...data, teachers: data.teachers.map((t) => (t.id === 't-ben' ? { ...t, email: 'ben.new@example.invalid' } : t)) };
        await flush();
        await answer(el, saved, false, 'Jordan changed Ben Sample since you opened it. Nothing was saved.');
        expect([$(el, '[data-field="name"]').value, $(el, '[data-field="email"]').value]).toEqual(['Ben Two', 'ben.new@example.invalid']);
        $(el, '[data-action="retry"]').click();
        await flush();
        expect(changes(saved)[1].record).toMatchObject({ id: 't-ben', name: 'Ben Two', email: 'ben.new@example.invalid' });
    });

    test('TEACH-4 D93 another admin changes a field typed here: said, held, not sent on leaving the field; a further edit sends it', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ben');
        await typeOnly(el, '[data-field="email"]', 'mine@example.org');
        el.data = { ...data, teachers: data.teachers.map((t) => (t.id === 't-ben' ? { ...t, email: 'theirs@example.invalid' } : t)) };
        await flush();
        expect([$(el, '.status').textContent, $(el, '[data-field="email"]').value]).toEqual(['Ben Sample was changed elsewhere. Please check it before saving.', 'mine@example.org']);
        $(el, '[data-field="email"]').dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '[data-action="retry"]')).not.toBeNull();
        await type(el, '[data-field="email"]', 'mine2@example.org');
        expect(changes(saved)[0].record).toMatchObject({ id: 't-ben', email: 'mine2@example.org' });
    });

    test('TEACH-4 SHOW-134 D200 the line never says "Saved." (the frame does, once): not after a save, an edit that can\'t be saved, or an Undo bringing the old values back', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="name"]', 'Ana Two');
        await answer(el, saved);
        expect($(el, '.status').textContent).toBe('');
        await type(el, '[data-field="email"]', 'not-an-address');
        expect($(el, '.status').textContent).toBe('');
        await type(el, '[data-field="email"]', '');
        await type(el, '[data-field="name"]', 'Ana Three');
        await answer(el, saved);
        expect($(el, '.status').textContent).toBe('');
        el.data = center(); // Undo in the frame: Ana's old name back
        await flush();
        expect([$(el, '[data-field="name"]').value, $(el, '.status').textContent]).toEqual(['Ana Example', '']);
    });

    test('TEACH-6 SHOW-134 a new teacher is made only by its "Add teacher" press; its errors show as the admin works', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Gil New');
        await type(el, '[data-field="email"]', 'bad');
        expect(saved).not.toHaveBeenCalled();
        expect($(el, '[data-field="email"]').getAttribute('aria-invalid')).toBe('true');
        expect($(el, '[data-action="create"]').textContent).toBe('Add teacher');
        await type(el, '[data-field="email"]', 'gil@example.org');
        expect(saved).not.toHaveBeenCalled();
        $(el, '[data-action="create"]').click();
        await flush();
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'teacher', token: expect.stringMatching(/^teacher-/),
            record: { name: 'Gil New', role: 'assistant', qualifiedLead: false, email: 'gil@example.org', mobile: null, active: true } }]);
    });

    test('TEACH-4 TEACH-9 SHOW-134 a list saves when the admin leaves it, not on each step through its options', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await pick(el, '[data-field="role"]', 'float');
        await pick(el, '[data-field="role"]', 'assistant');
        expect(saved).not.toHaveBeenCalled();
        await leaveField(el, '[data-field="role"]');
        expect(changes(saved)[0].record).toMatchObject({ id: 't-ana', role: 'assistant' });
        await answer(el, saved);
        await openBlock(el, 'b6');
        await pick(el, '[data-form] [data-field="kind"]', 'planning');
        expect(saved).toHaveBeenCalledTimes(1);
        await leaveField(el, '[data-form] [data-field="kind"]');
        expect(saved).toHaveBeenCalledTimes(2);
    });

    test('TEACH-4 SHOW-134 a teacher opened again while their save still waits takes that save back: answered there, never sent twice', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@example.org');
        expect(saved).toHaveBeenCalledTimes(1);
        await choose(el, 't-ben');
        await choose(el, 't-ana');
        expect([$(el, '[data-field="email"]').value, $(el, '.status').textContent, saved.mock.calls.length]).toEqual(['ana@example.org', 'Saving…', 1]);
        // A change finished now waits for that save, and goes once it is answered here.
        await type(el, '[data-field="mobile"]', '555-0199');
        expect(saved).toHaveBeenCalledTimes(1);
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(saved).toHaveBeenCalledTimes(2);
        expect(changes(saved)[1]).toMatchObject({ record: { id: 't-ana', email: 'ana@example.org', mobile: '555-0199' } });
    });

    test('TEACH-9 SHOW-134 a block form opened again while its save still waits takes that save back: answered there, never sent twice', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-form] [data-field="end"]', '17:00');
        expect(saved).toHaveBeenCalledTimes(1);
        $(el, '[data-action="close-block"]').click();
        await flush();
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        expect([$(el, '[data-form] [data-field="end"]').value, saved.mock.calls.length]).toEqual(['17:00', 1]);
        await type(el, '[data-form] [data-field="end"]', '17:30');
        expect(saved).toHaveBeenCalledTimes(1);
        const data = smallCenter();
        el.data = { ...data, usualBlocks: data.usualBlocks.map((b) => (b.id === 'b1' ? { ...b, end: '17:00' } : b)) };
        await flush();
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(saved).toHaveBeenCalledTimes(2);
        expect(JSON.stringify(changes(saved)[1])).toContain('17:30');
    });
});

describe('SHOW-134 re-review: a new teacher or block is never made twice; saves outlive the screen', () => {
    const creates = (handler) => changes(handler).filter((c) => c.kind === 'teacher' && !c.record?.id);
    const addZed = async (el) => {
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Zed Example');
        $(el, '[data-action="create"]').click();
        await flush();
        await type(el, '[data-field="email"]', 'zed@example.invalid');
    };
    const withZed = () => {
        const data = smallCenter();
        return { ...data, teachers: [...data.teachers, { id: 't-zed', name: 'Zed Example', role: 'assistant', active: true, employeeNumber: '4' }] };
    };
    const addWednesdayBreak = async (el) => {
        await choose(el, 't-ana');
        $(el, '[data-action="add-block"][data-day="3"]').click();
        await flush();
        await type(el, '[data-form] [data-field="kind"]', 'break');
        await type(el, '[data-form] [data-field="start"]', '10:00');
        await type(el, '[data-form] [data-field="end"]', '10:30');
    };
    const withBreak = () => {
        const data = smallCenter();
        return { ...data, usualBlocks: [...data.usualBlocks, block('b-new', 't-ana', 'break', 3, '10:00', '10:30', { roomId: null })] };
    };

    test('TEACH-6 SHOW-134 Add teacher pressed, changed while it saves, closed, Add teacher again: the save is taken back, never a second add', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addZed(el);
        expect(creates(saved)).toHaveLength(1);
        $(el, '[data-panel="details"] [data-action="close"]').click();
        await flush();
        expect($(el, '.status').textContent).not.toMatch(/to finish it/);
        add(el).click();
        await flush();
        expect([$(el, '[data-field="name"]').value, $(el, '.status').textContent]).toEqual(['Zed Example', 'Saving…']);
        $(el, '[data-action="create"]').click();
        await flush();
        expect(creates(saved)).toHaveLength(1);
        el.data = withZed();
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(creates(saved)).toHaveLength(1);
        expect(changes(saved).at(-1)).toMatchObject({ kind: 'teacher', record: { id: 't-zed', email: 'zed@example.invalid' } });
    });

    test('TEACH-9 SHOW-134 a new block changed while it is made, closed, Add to Wednesday again: the save is taken back, never a second block', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addWednesdayBreak(el);
        expect(saved).toHaveBeenCalledTimes(1);
        await type(el, '[data-form] [data-field="end"]', '10:45');
        $(el, '[data-action="close-block"]').click();
        await flush();
        $(el, '[data-action="add-block"][data-day="3"]').click();
        await flush();
        expect([$(el, '[data-form] [data-field="end"]').value, saved.mock.calls.length]).toEqual(['10:45', 1]);
        el.data = withBreak();
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(saved).toHaveBeenCalledTimes(2);
        expect(JSON.stringify(changes(saved)[1])).toContain('b-new');
        expect(JSON.stringify(changes(saved)[1])).toContain('10:45');
    });

    test('TEACH-6 SHOW-134 leaving Teachers while a new teacher is made, its answer heard by the frame: Add teacher opens the teacher made', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addZed(el);
        document.body.removeChild(el);
        expect(frameHeard({ token: changes(saved)[0].token, ok: true })).not.toBeNull();
        const back = render(withZed());
        const again = listen(back, 'save');
        add(back).click();
        await flush();
        expect(panel(back, 'details').querySelector('h2').textContent).toBe('Zed Example');
        expect(changes(again)).toEqual([expect.objectContaining({ kind: 'teacher', record: expect.objectContaining({ id: 't-zed', email: 'zed@example.invalid' }) })]);
    });

    test('TEACH-6 SHOW-134 leaving Teachers while a new teacher is made, back before the answer: Add teacher takes the save back', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addZed(el);
        document.body.removeChild(el);
        const back = render();
        const again = listen(back, 'save');
        add(back).click();
        await flush();
        expect($(back, '.status').textContent).toBe('Saving…');
        $(back, '[data-action="create"]').click();
        await flush();
        expect(again).not.toHaveBeenCalled();
        back.data = withZed();
        back.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(changes(again)).toEqual([expect.objectContaining({ record: expect.objectContaining({ id: 't-zed', email: 'zed@example.invalid' }) })]);
    });

    test('TEACH-9 SHOW-134 leaving while a new block is made, its answer heard by the frame: Add to Wednesday opens the block made, never a second one', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addWednesdayBreak(el);
        await type(el, '[data-form] [data-field="end"]', '10:45');
        document.body.removeChild(el);
        frameHeard({ token: changes(saved)[0].token, ok: true });
        const back = render(withBreak());
        const again = listen(back, 'save');
        await choose(back, 't-ana');
        $(back, '[data-action="add-block"][data-day="3"]').click();
        await flush();
        expect(changes(again)).toHaveLength(1);
        expect(JSON.stringify(changes(again)[0])).toContain('b-new');
        expect(JSON.stringify(changes(again)[0])).toContain('10:45');
    });

    test('TEACH-9 SHOW-134 a new block kept unsaved and opened again is never made by opening it', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        $(el, '[data-action="add-block"][data-day="3"]').click();
        await flush();
        // Times first (a room block with no room can't be saved), then a kind picked, not yet left:
        // a new block that could be made, never sent.
        await type(el, '[data-form] [data-field="start"]', '10:00');
        await type(el, '[data-form] [data-field="end"]', '10:30');
        const kind = $(el, '[data-form] [data-field="kind"]');
        kind.value = 'break';
        kind.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved).not.toHaveBeenCalled();
        document.body.removeChild(el);
        const back = render();
        const again = listen(back, 'save');
        await choose(back, 't-ana');
        $(back, '[data-action="add-block"][data-day="3"]').click();
        await flush();
        expect([saved.mock.calls.length, again.mock.calls.length]).toEqual([0, 0]);
    });

    test('TEACH-4 SHOW-134 a teacher\'s save refused while Teachers is gone comes back refused: nothing sent on opening', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@example.org');
        document.body.removeChild(el);
        frameHeard({ token: changes(saved)[0].token, ok: false, error: 'No.' });
        const back = render();
        const again = listen(back, 'save');
        await choose(back, 't-ana');
        expect([$(back, '[data-field="email"]').value, again.mock.calls.length, Boolean($(back, '[data-action="retry"]'))]).toEqual(['ana@example.org', 0, true]);
    });
});

describe('SHOW-134 round 3: a block change queued behind a save is planned again when it goes', () => {
    // Ana's Monday block started before today: changing it ends it yesterday and starts a new one today.
    const before = () => center({ usualBlocks: [block('1', 't-ana', 'room', 1, '07:00', '18:00', { roomId: 'r-tod' })] });
    // The records once that first save is done: the old block ended, the new one (7 to 5) from today.
    const after = (data) => ({ ...data, usualBlocks: [{ ...data.usualBlocks[0], effectiveUntil: YESTERDAY }, block('2', 't-ana', 'room', 1, '07:00', '17:00', { roomId: 'r-tod', effectiveFrom: MONDAY, effectiveUntil: '2027-06-30' })] });
    async function endAt5ThenAt4(el) {
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="end"]', '17:00', $(el, '[data-form]'));
        await type(el, '[data-field="end"]', '16:00', $(el, '[data-form]'));
    }
    // The change queued behind it must change the block the first save made, in place: never end the
    // old block again or start another new one (two overlapping blocks).
    const inPlace = { type: 'saveRecord', kind: 'usualBlock', record: { id: '2', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '16:00' } };

    test('TEACH-9 SHOW-134 with the form still open', async () => {
        const data = before();
        const el = render(data);
        const saved = listen(el, 'save');
        await endAt5ThenAt4(el);
        expect(changes(saved)).toHaveLength(1);
        el.data = after(data);
        await answer(el, saved);
        expect(changes(saved)).toHaveLength(2);
        expect(changes(saved)[1]).toEqual({ ...inPlace, token: expect.any(String) });
    });

    test('TEACH-9 SHOW-134 with the form closed while the first save waits', async () => {
        const data = before();
        const el = render(data);
        const saved = listen(el, 'save');
        await endAt5ThenAt4(el);
        $(el, '[data-form] [data-action="close-block"]').click();
        await flush();
        const first = changes(saved)[0].token;
        el.data = after(data);
        el.saved = { token: first, ok: true, error: null };
        await flush();
        expect(changes(saved)).toHaveLength(2);
        expect(changes(saved)[1]).toEqual({ ...inPlace, token: expect.any(String) });
    });

    test('TEACH-9 SHOW-135 Remove, or Copy the first day, while a block\'s change still saves: nothing sent, said, since that save may end and replace it', async () => {
        const data = before();
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, 1).querySelector('[data-action="change"]').click();
        await flush();
        await type(el, '[data-field="end"]', '17:00', $(el, '[data-form]'));
        expect(changes(saved)).toHaveLength(1);
        await removeIt(el, '1');
        expect([changes(saved).length, $(el, '.status').textContent]).toEqual([1, 'Still saving. Please try again in a moment.']);
        $(el, '[data-action="copy"]').click();
        await flush();
        $(el, '[data-action="copy-yes"]')?.click();
        await flush();
        expect(changes(saved)).toHaveLength(1);
        // Once saved and the records hold it, Remove goes, on the block the save made.
        el.data = after(data);
        el.saved = { token: changes(saved)[0].token, ok: true, error: null };
        await flush();
        await removeIt(el, '2');
        expect(changes(saved)).toHaveLength(2);
    });

    test('TEACH-9 SHOW-134 with the screen gone: the frame sends it, planned against the records as they now are', async () => {
        const data = before();
        const el = render(data);
        const saved = listen(el, 'save');
        await endAt5ThenAt4(el);
        const first = changes(saved)[0].token;
        document.body.removeChild(el);
        noteRecords(after(data));
        const heard = frameHeard({ token: first, ok: true, error: null });
        expect(heard.change).toEqual({ ...inPlace, token: expect.any(String) });
    });
});

describe('SHOW-134 round 4: a new teacher or block refused, or answered late, is adopted once it is in the records', () => {
    const UNKNOWN = "That may not have saved. Please check before trying again.";
    const creates = (handler) => changes(handler).filter((c) => c.kind === 'teacher' && !c.record?.id);
    const addZed = async (el) => {
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Zed Example');
        $(el, '[data-action="create"]').click();
        await flush();
    };
    const withZed = () => {
        const data = smallCenter();
        return { ...data, teachers: [...data.teachers, { id: 't-zed', name: 'Zed Example', role: 'assistant', active: true, employeeNumber: '4' }] };
    };
    const withBreak = () => {
        const data = smallCenter();
        return { ...data, usualBlocks: [...data.usualBlocks, block('b-new', 't-ana', 'break', 3, '10:00', '10:30', { roomId: null })] };
    };

    test('TEACH-6 SHOW-134 a slow Add teacher answered late adopts the teacher made: no second add', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addZed(el);
        await type(el, '[data-field="email"]', 'zed@example.invalid');
        // The records arrive holding the new teacher well before the answer does.
        el.data = withZed();
        await flush();
        $(el, '[data-action="create"]')?.click();
        await flush();
        expect(creates(saved)).toHaveLength(1);
        el.saved = { token: changes(saved)[0].token, ok: true };
        await flush();
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('Zed Example');
        expect($(el, '[data-action="create"]')).toBeNull();
        expect(creates(saved)).toHaveLength(1);
        expect(changes(saved).at(-1)).toMatchObject({ kind: 'teacher', record: { id: 't-zed', email: 'zed@example.invalid' } });
    });

    test('TEACH-6 SHOW-134 an Add teacher whose outcome can\'t be told: once the teacher is in the records it is adopted, and Add is never offered again', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addZed(el);
        el.saved = { token: changes(saved)[0].token, ok: false, error: UNKNOWN };
        await flush();
        expect($(el, '[data-action="create"]')).not.toBeNull();
        // Typed after the answer, before the records came back.
        await type(el, '[data-field="email"]', 'zed@example.invalid');
        expect(creates(saved)).toHaveLength(1);
        el.data = withZed();
        await flush();
        expect(panel(el, 'details').querySelector('h2').textContent).toBe('Zed Example');
        expect($(el, '[data-action="create"]')).toBeNull();
        expect(creates(saved)).toHaveLength(1);
        expect(changes(saved).at(-1)).toMatchObject({ kind: 'teacher', record: { id: 't-zed', email: 'zed@example.invalid' } });
    });

    test('D93 TEACH-6 an Add teacher refused clearly made nothing: another admin\'s own "Zed Example" appearing is never adopted, nothing sent', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await addZed(el);
        el.saved = { token: changes(saved)[0].token, ok: false, error: 'An email address can be used once.' };
        await flush();
        await type(el, '[data-field="email"]', 'mine@example.invalid');
        el.data = withZed();
        await flush();
        expect($(el, '[data-action="create"]')).not.toBeNull();
        expect(changes(saved)).toHaveLength(1);
    });

    test('TEACH-9 SHOW-134 a new block whose outcome can\'t be told: once it is in the records it is adopted, and a change goes to it, never a second block', async () => {
        const el = render();
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        $(el, '[data-action="add-block"][data-day="3"]').click();
        await flush();
        await type(el, '[data-form] [data-field="kind"]', 'break');
        await type(el, '[data-form] [data-field="start"]', '10:00');
        await type(el, '[data-form] [data-field="end"]', '10:30');
        expect(saved).toHaveBeenCalledTimes(1);
        el.saved = { token: changes(saved)[0].token, ok: false, error: UNKNOWN };
        await flush();
        el.data = withBreak();
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
        await type(el, '[data-form] [data-field="end"]', '10:45');
        expect(saved).toHaveBeenCalledTimes(2);
        expect(JSON.stringify(changes(saved)[1])).toContain('b-new');
        expect(JSON.stringify(changes(saved)[1])).toContain('10:45');
    });
});

/*
 * The teacher's editor and a block's form share one status line (kvellEditorSession's slots): it says
 * "Saving…" while either waits, and a failure until that editor saves or is dealt with, so "Saved."
 * never stands while something isn't (SHOW-134). Also the saves answered after their editor has gone.
 */
describe('SHOW-134 the teacher, a block and the status line they share', () => {
    const status = (el) => $(el, '.status').textContent;
    const tokenOf = (handler, i) => changes(handler)[i].token;

    test('TEACH-4 TEACH-9 SHOW-134 the status line says "Saving…" while the teacher or a block waits, and a block\'s failure until it is dealt with, whatever else saves', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@example.org');
        await openBlock(el, 'b6');
        await type(el, '[data-form] [data-field="end"]', '12:45');
        expect([saved.mock.calls.length, status(el)]).toEqual([2, 'Saving…']);
        // The teacher's answer while the block's save still waits: still saving.
        el.saved = { token: tokenOf(saved, 0), ok: true };
        await flush();
        expect(status(el)).toBe('Saving…');
        // The block refused: the frame says so (SHOW-134), not the line again; its form keeps what was typed.
        el.saved = { token: tokenOf(saved, 1), ok: false, error: 'No.' };
        await flush();
        expect([status(el), $(el, '[data-form] [data-field="end"]').value]).toEqual(['', '12:45']);
        // The teacher saved again: the frame now says that, so the block's failure is on the line, since it still isn't saved.
        await type(el, '[data-field="mobile"]', '555-0100');
        el.saved = { token: tokenOf(saved, 2), ok: true };
        await flush();
        expect([status(el), Boolean($(el, '[data-action="retry-block"]'))]).toEqual(["The block on Monday wasn't saved.", true]);
        // Dealt with: Try again saves it, and the line has nothing more to say ("Saved." is the frame's).
        $(el, '[data-action="retry-block"]').click();
        await flush();
        el.saved = { token: tokenOf(saved, 3), ok: true };
        await flush();
        expect(status(el)).toBe('');
    });

    test('TEACH-4 SHOW-134 a save refused after its block form closed stays on the line, naming the block and what to do, until the block is opened again', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await openBlock(el, 'b6');
        await type(el, '[data-form] [data-field="end"]', '12:45');
        $(el, '[data-action="close-block"]').click();
        await flush();
        el.saved = { token: tokenOf(saved, 0), ok: false, error: 'No.' };
        await flush();
        expect(status(el)).toBe("The block on Monday wasn't saved. Open it again to finish.");
        await type(el, '[data-field="email"]', 'ana@example.org');
        expect(status(el)).toBe('Saving…');
        el.saved = { token: tokenOf(saved, 1), ok: true };
        await flush();
        expect(status(el)).toBe("The block on Monday wasn't saved. Open it again to finish.");
        await openBlock(el, 'b6');
        expect([$(el, '[data-form] [data-field="end"]').value, Boolean($(el, '[data-action="retry-block"]'))]).toEqual(['12:45', true]);
        expect(status(el)).not.toContain('Open it again');
    });

    test('TEACH-4 SHOW-134 a closed block\'s failure leaves the line once it is dealt with, even after the screen carried the line forward', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await openBlock(el, 'b6');
        await type(el, '[data-form] [data-field="end"]', '12:45');
        $(el, '[data-action="close-block"]').click();
        await flush();
        el.saved = { token: tokenOf(saved, 0), ok: false, error: 'No.' };
        await flush();
        const failed = "The block on Monday wasn't saved. Open it again to finish.";
        await type(el, '[data-field="email"]', 'ana@example.org');
        el.saved = { token: tokenOf(saved, 1), ok: true };
        await flush();
        // Another block opened and closed unchanged: the line is carried forward as it is.
        await openBlock(el, 'b1');
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect(status(el)).toBe(failed);
        // Dealt with: opened again, then Try again saves it.
        await openBlock(el, 'b6');
        expect(status(el)).not.toBe(failed);
        $(el, '[data-action="retry-block"]').click();
        await flush();
        el.saved = { token: tokenOf(saved, 2), ok: true };
        await flush();
        expect(status(el)).toBe('');
    });

    test('TEACH-4 SHOW-134 a teacher refused while open, then closed, stays on the line as not saved until they are opened again', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@example.org');
        el.saved = { token: tokenOf(saved, 0), ok: false, error: 'No.' };
        await flush();
        $(el, '[data-action="close"]').click();
        await flush();
        await choose(el, 't-ben');
        await type(el, '[data-field="mobile"]', '555-0100');
        el.saved = { token: tokenOf(saved, 1), ok: true };
        await flush();
        const failed = "Ana Example wasn't saved. Open it again to finish.";
        expect(status(el)).toBe(failed);
        await choose(el, 't-ana');
        expect([$(el, '[data-field="email"]').value, status(el) === failed]).toEqual(['ana@example.org', false]);
    });

    test('TEACH-4 SHOW-134 a block form refused while open, then closed, stays on the line as not saved until it is opened again', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await openBlock(el, 'b6');
        await type(el, '[data-form] [data-field="end"]', '12:45');
        el.saved = { token: tokenOf(saved, 0), ok: false, error: 'No.' };
        await flush();
        $(el, '[data-action="close-block"]').click();
        await flush();
        await type(el, '[data-field="email"]', 'ana@example.org');
        el.saved = { token: tokenOf(saved, 1), ok: true };
        await flush();
        const failed = "The block on Monday wasn't saved. Open it again to finish.";
        expect(status(el)).toBe(failed);
        await openBlock(el, 'b6');
        expect([$(el, '[data-form] [data-field="end"]').value, status(el) === failed]).toEqual(['12:45', false]);
    });

    test('TEACH-4 SHOW-134 D200 after an Undo\'s answer the line still says nothing of the save', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await type(el, '[data-field="email"]', 'ana@example.org');
        el.saved = { token: tokenOf(saved, 0), ok: true };
        await flush();
        expect(status(el)).toBe('');
        el.saved = { token: 'undo-1', ok: true };
        await flush();
        expect(status(el)).toBe('');
    });

    test('TEACH-10 SHOW-134 a new block made after its form closed, with a change kept behind it: opening the block that arrived brings the change back and saves it to that block', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        daySection(el, 3).querySelector('[data-action="add-block"]').click();
        await flush();
        await type(el, '[data-form] [data-field="kind"]', 'break');
        await type(el, '[data-form] [data-field="start"]', '10:00');
        await type(el, '[data-form] [data-field="end"]', '10:30');
        expect(saved).toHaveBeenCalledTimes(1);
        await type(el, '[data-form] [data-field="end"]', '10:45'); // finished while the add waits
        $(el, '[data-action="close-block"]').click();
        await flush();
        el.data = { ...data, usualBlocks: [...data.usualBlocks, block('nb', 't-ana', 'break', 3, '10:00', '10:30', { effectiveFrom: MONDAY })] };
        el.saved = { token: tokenOf(saved, 0), ok: true };
        await flush();
        const later = "Your last change to the new block on Wednesday isn't saved yet. Open it again to finish.";
        expect(status(el)).toBe(later);
        // Not saved: another save's "Saved." doesn't take its place, until the block is opened.
        await type(el, '[data-field="email"]', 'ana@example.org');
        el.saved = { token: tokenOf(saved, 1), ok: true };
        await flush();
        expect(status(el)).toBe(later);
        await openBlock(el, 'nb');
        expect($(el, '[data-form] [data-field="end"]').value).toBe('10:45');
        expect(status(el)).not.toBe(later);
        expect(changes(saved)[2]).toMatchObject({ type: 'saveRecord', kind: 'usualBlock', record: { id: 'nb', end: '10:45' } });
    });

    test('TEACH-6 SHOW-134 a new teacher refused, yet in the records by the name sent, becomes the teacher being changed, so they are never added twice', async () => {
        const data = center();
        const el = render(data);
        const saved = listen(el, 'save');
        add(el).click();
        await flush();
        await type(el, '[data-field="name"]', 'Gil New');
        $(el, '[data-action="create"]').click();
        await flush();
        el.data = { ...data, teachers: [...data.teachers, { id: 't-gil', name: 'Gil New', role: 'assistant', active: true, employeeNumber: '4' }] };
        el.saved = { token: tokenOf(saved, 0), ok: false, error: 'Timed out.' };
        await flush();
        expect([$(el, '[data-panel="details"] h2').textContent, $(el, '[data-action="create"]'), status(el)]).toEqual(['Gil New', null, '']);
        await type(el, '[data-field="mobile"]', '555-0111');
        expect(changes(saved)[1]).toMatchObject({ record: { id: 't-gil', mobile: '555-0111' } });
    });

    test('TEACH-9 SHOW-134 D200 a block saved but not found where it was sent closes its form; the line says nothing more, the frame saying it was saved', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await openBlock(el, 'b6');
        await type(el, '[data-form] [data-field="end"]', '12:45');
        el.data = center({ usualBlocks: center().usualBlocks.filter((b) => b.id !== 'b6') });
        el.saved = { token: tokenOf(saved, 0), ok: true };
        await flush();
        expect([$(el, '[data-form]'), status(el)]).toEqual([null, '']);
    });

    test('TEACH-44 Move… pressed again while its save waits sends nothing; refused after its form was put away, the line says so, naming the teacher and the block', async () => {
        const el = render(center());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        await openBlock(el, 'b5');
        $(el, '[data-form] [data-action="move-block"]').click();
        await flush();
        const weekday = $(el, '[data-form] [data-field="weekday"]');
        weekday.value = '3';
        weekday.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="save-block"]').click();
        await flush();
        $(el, '[data-action="save-block"]').click();
        await flush();
        expect(saved).toHaveBeenCalledTimes(1);
        expect(status(el)).toBe('Moving Toddlers to Wednesday, 7:00 AM to 6:00 PM, from today on.');
        // The Move still unanswered: a teacher's save doesn't make the line say "Saved."
        await type(el, '[data-field="email"]', 'ana@example.org');
        el.saved = { token: tokenOf(saved, 1), ok: true };
        await flush();
        expect(status(el)).toBe('Saving…');
        $(el, '[data-form] [data-action="cancel-block"]').click();
        await flush();
        expect([$(el, '[data-form]'), status(el)]).toEqual([null, 'Saving…']);
        el.saved = { token: tokenOf(saved, 0), ok: false, error: 'No.' };
        await flush();
        expect(status(el)).toBe("Ana Example's block on Tuesday (Toddlers) wasn't moved: No.");
    });
});

describe('TEACH-672 someone whose first day is still to come', () => {
    const later = (more = {}) => smallCenter({ teachers: smallCenter().teachers.map((t) => (t.id === 't-ben' ? { ...t, firstDay: '2026-12-15', ...more } : t)) });

    test('TEACH-672 DATA-68 they are in their usual group with the day they start, never among the inactive', () => {
        const el = render(later());
        expect(namesIn(el, 'inactive')).toEqual([]);
        expect(factsOf(el, 't-ben')).toBe(`${factsOf(render(), 't-ben')}, starts Dec 15`);
        expect(factsOf(render(later({ inactiveFrom: '2027-01-04' })), 't-ben')).toMatch(/, starts Dec 15, inactive from Jan 4$/);
        // From the day itself, and once gone, nothing is said of it.
        expect(factsOf(render(later({ firstDay: MONDAY })), 't-ben')).toBe(factsOf(render(), 't-ben'));
        const gone = render(later({ active: false }));
        expect(namesIn(gone, 'inactive')).toEqual(['Ben Sample']);
        expect(factsOf(gone, 't-ben')).not.toContain('starts');
    });

    test('TEACH-672 their card shows them active, with the day under Active', async () => {
        const el = render(later());
        await choose(el, 't-ben');
        expect($(el, '[data-field="active"]').checked).toBe(true);
        expect($(el, '[id^="active-hint"]').textContent).toBe('Starts Tue, Dec 15. Past days are kept.');
    });
});
