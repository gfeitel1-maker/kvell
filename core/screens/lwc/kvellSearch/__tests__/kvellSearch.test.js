import { createElement } from 'lwc';
import KvellSearch, { findByName, plain } from 'c/kvellSearch';
import { flush, clearPage } from 'kvell-test/testSupport';

// Invented names only.
const TEACHERS = [
    { id: 't1', name: 'Avery Brookfield', active: true },
    { id: 't2', name: 'Blair Avens', active: true },
    { id: 't3', name: 'Zoë Ávila', active: true },
    { id: 't4', name: 'Avi Gone', active: false },
    { id: 't5', name: '   ', active: true },
    { id: 't6', active: true },
    null
];
const ROOMS = [
    { id: 'r1', name: 'Infants 10', active: true },
    { id: 'r2', name: 'Infants 2', active: true },
    { id: 'r3', name: 'Old Infants', active: false },
    { id: 'r4', name: 'Cavern Room', active: true }
];

function render(props = {}) {
    const el = createElement('c-kvell-search', { is: KvellSearch });
    Object.assign(el, { teachers: TEACHERS, rooms: ROOMS, ...props });
    document.body.appendChild(el);
    return el;
}

const box = (el) => el.shadowRoot.querySelector('input');
const options = (el) => [...el.shadowRoot.querySelectorAll('[role="option"]')];
const status = (el) => el.shadowRoot.querySelector('[role="status"]').textContent;
async function type(el, text) {
    box(el).value = text;
    box(el).dispatchEvent(new CustomEvent('input'));
    await flush();
}
async function press(el, key) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true });
    box(el).dispatchEvent(event);
    await flush();
    return event;
}

afterEach(() => {
    clearPage();
});

describe('search at the top', () => {
    test('SHOW-65 finds active rooms and teachers by any part of the name, any case, accents ignored; rooms first, names starting with it first', () => {
        expect(plain('  Zoë ÁVILA ')).toBe('zoe avila');
        expect(plain(undefined)).toBe('');
        const found = findByName({ teachers: TEACHERS, rooms: ROOMS, query: 'AV' });
        expect(found.matches.map((m) => [m.kind, m.name])).toEqual([
            ['room', 'Cavern Room'],
            ['teacher', 'Avery Brookfield'],
            ['teacher', 'Blair Avens'],
            ['teacher', 'Zoë Ávila']
        ]);
        expect(found.more).toEqual({ rooms: 0, teachers: 0 });
        // Inactive ones and blank names are never found; rooms sort as people read numbers.
        expect(findByName({ teachers: TEACHERS, rooms: ROOMS, query: 'infants' }).matches.map((m) => m.id)).toEqual(['r2', 'r1']);
        expect(findByName({ teachers: TEACHERS, rooms: ROOMS, query: 'gone' }).matches).toEqual([]);
        expect(findByName({ teachers: TEACHERS, rooms: ROOMS, query: '  ' })).toEqual({ matches: [], more: { rooms: 0, teachers: 0 } });
        expect(findByName({ teachers: undefined, rooms: undefined, query: 'a' }).matches).toEqual([]);
        expect(findByName({ query: 'a' }).matches).toEqual([]);
        // At most `shown` of each kind, with how many more.
        expect(findByName({ teachers: TEACHERS, rooms: ROOMS, query: 'a', shown: 1 })).toEqual({
            matches: [{ kind: 'room', id: 'r4', name: 'Cavern Room', starts: false }, { kind: 'teacher', id: 't1', name: 'Avery Brookfield', starts: true }],
            more: { rooms: 2, teachers: 2 }
        });
    });

    test('SHOW-65 typing lists the matches with what each is, in the center\'s words; choosing one says which and empties the box', async () => {
        const el = render({ words: { room: 'classroom' } });
        const chosen = jest.fn();
        el.addEventListener('choose', chosen);
        await type(el, 'inf');
        expect(options(el).map((o) => [o.querySelector('.name').textContent, o.querySelector('.kind').textContent])).toEqual([
            ['Infants 2', 'Classroom'],
            ['Infants 10', 'Classroom']
        ]);
        options(el)[1].dispatchEvent(new CustomEvent('mousedown', { cancelable: true }));
        options(el)[1].click();
        await flush();
        expect(chosen.mock.calls[0][0].detail).toEqual({ kind: 'room', id: 'r1' });
        expect([box(el).value, options(el).length, box(el).getAttribute('aria-expanded')]).toEqual(['', 0, 'false']);
    });

    test('SHOW-90 on Today each teacher found is offered as Record absence before every room and week, so Enter records an absence even when a room matches too', async () => {
        const el = render({ absence: 'Record leave' });
        const chosen = jest.fn();
        el.addEventListener('choose', chosen);
        await type(el, 'av');
        expect(options(el).map((o) => [o.querySelector('.name').textContent, o.querySelector('.kind').textContent, o.dataset.action ?? ''])).toEqual([
            ['Avery Brookfield', 'Record leave', 'absence'],
            ['Blair Avens', 'Record leave', 'absence'],
            ['Zoë Ávila', 'Record leave', 'absence'],
            ['Cavern Room', 'Room', ''],
            ['Avery Brookfield', 'Teacher', ''],
            ['Blair Avens', 'Teacher', ''],
            ['Zoë Ávila', 'Teacher', '']
        ]);
        // Each name is counted once.
        expect(status(el)).toBe('4 matches');
        options(el)[1].click();
        await flush();
        // "av" matches a room and teachers: Enter records the first teacher's absence, never opens the room.
        await type(el, 'av');
        await press(el, 'Enter');
        await type(el, 'blair');
        await press(el, 'ArrowDown');
        await press(el, 'Enter');
        // Only rooms match: Enter opens the room, as on any screen.
        await type(el, 'cavern');
        await press(el, 'Enter');
        expect(chosen.mock.calls.map((c) => c[0].detail)).toEqual([
            { kind: 'teacher', id: 't2', action: 'absence' },
            { kind: 'teacher', id: 't1', action: 'absence' },
            { kind: 'teacher', id: 't2' },
            { kind: 'room', id: 'r4' }
        ]);
    });

    test('SHOW-66 a combobox: its list is named and controlled, the arrow keys move the active match, Enter chooses it', async () => {
        const el = render();
        const chosen = jest.fn();
        el.addEventListener('choose', chosen);
        const input = box(el);
        expect([input.getAttribute('role'), input.getAttribute('aria-autocomplete'), input.getAttribute('aria-expanded'), input.getAttribute('aria-activedescendant')]).toEqual(['combobox', 'list', 'false', null]);
        const list = el.shadowRoot.querySelector('[role="listbox"]');
        expect(input.getAttribute('aria-controls')).toBe(list.id);
        expect([list.hidden, list.getAttribute('aria-label')]).toEqual([true, 'Find teachers and rooms']);
        // The name is said to a screen reader and shown as the placeholder; no shortcut unless asked.
        expect([el.shadowRoot.querySelector('label').className, input.placeholder, input.getAttribute('aria-keyshortcuts'), input.title]).toEqual(['sr', 'Find teachers and rooms', null, '']);
        await type(el, 'av');
        expect([input.getAttribute('aria-expanded'), list.hidden, status(el)]).toEqual(['true', false, '4 matches']);
        const active = () => options(el).findIndex((o) => o.getAttribute('aria-selected') === 'true');
        expect([active(), input.getAttribute('aria-activedescendant')]).toEqual([0, options(el)[0].id]);
        expect(options(el)[0].className).toBe('option option_active kv-selected');
        expect((await press(el, 'ArrowDown')).defaultPrevented).toBe(true);
        expect(active()).toBe(1);
        await press(el, 'ArrowUp');
        await press(el, 'ArrowUp');
        expect(active()).toBe(3);
        await press(el, 'ArrowDown');
        expect(active()).toBe(0);
        await press(el, 'ArrowDown');
        const enter = await press(el, 'Enter');
        expect([enter.defaultPrevented, chosen.mock.calls[0][0].detail]).toEqual([true, { kind: 'teacher', id: 't1' }]);
        // Enter with nothing listed does nothing.
        expect((await press(el, 'Enter')).defaultPrevented).toBe(false);
    });

    test('SHOW-66 Escape closes the list, then empties the box; leaving the box closes it and coming back opens it again', async () => {
        const el = render();
        await type(el, 'blair');
        const escape = await press(el, 'Escape');
        expect([escape.defaultPrevented, options(el).length > 0, box(el).getAttribute('aria-expanded'), status(el)]).toEqual([false, true, 'false', '']);
        expect(el.shadowRoot.querySelector('[role="listbox"]').hidden).toBe(true);
        // ArrowDown opens it again without moving.
        await press(el, 'ArrowDown');
        expect(box(el).getAttribute('aria-expanded')).toBe('true');
        box(el).dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(box(el).getAttribute('aria-expanded')).toBe('false');
        box(el).dispatchEvent(new CustomEvent('focus'));
        await flush();
        expect(box(el).getAttribute('aria-expanded')).toBe('true');
        await press(el, 'Escape');
        const bubbled = jest.fn();
        document.body.addEventListener('keydown', bubbled);
        await press(el, 'Escape');
        expect([box(el).value, bubbled.mock.calls.length]).toEqual(['', 0]);
        // An empty box lets Escape through (a menu around it closes).
        await press(el, 'Escape');
        expect(bubbled.mock.calls.length).toBe(1);
        document.body.removeEventListener('keydown', bubbled);
        // Other keys are left alone.
        expect((await press(el, 'a')).defaultPrevented).toBe(false);
    });

    test('SHOW-66 says when nothing matches, and how many more there are than it shows', async () => {
        const el = render({ teachers: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `Kai Example ${i}`, active: true })) });
        await type(el, 'zzq');
        expect([options(el).length, el.shadowRoot.querySelector('.none').textContent, status(el)]).toEqual([0, 'No teacher or room matches "zzq".', 'No teacher or room matches "zzq".']);
        expect(el.shadowRoot.querySelector('.popup').hidden).toBe(false);
        // Arrow keys with nothing listed do nothing.
        expect((await press(el, 'ArrowDown')).defaultPrevented).toBe(true);
        await type(el, 'kai');
        expect(options(el)).toHaveLength(8);
        expect(el.shadowRoot.querySelector('.more').textContent).toBe('2 more teachers');
        expect(status(el)).toBe('8 matches. 2 more teachers');
        el.teachers = [{ id: 'a', name: 'Kai One', active: true }];
        el.rooms = Array.from({ length: 10 }, (_, i) => ({ id: `r${i}`, name: `Kai Room ${i}`, active: true }));
        await flush();
        expect(el.shadowRoot.querySelector('.more').textContent).toBe('2 more rooms');
        el.rooms = Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, name: `Kai Room ${i}`, active: true }));
        el.teachers = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, name: `Kai T ${i}`, active: true }));
        await flush();
        expect(el.shadowRoot.querySelector('.more').textContent).toBe('1 more room and 1 more teacher');
        el.teachers = [{ id: 'a', name: 'Kai One', active: true }];
        el.rooms = [];
        await flush();
        expect(status(el)).toBe('1 match');
    });

    test('SHOW-65 inside Menu its label is shown above it, with no placeholder; it says when nothing matches and takes focus when asked', async () => {
        const el = render({ labelShown: true, words: { teacher: 'educator', room: 'class', rooms: 'classes', teachers: 'educators' } });
        expect([el.shadowRoot.querySelector('label').className, el.shadowRoot.querySelector('label').textContent, box(el).placeholder]).toEqual(['label', 'Find educators and classes', '']);
        await type(el, 'zzq');
        expect(el.shadowRoot.querySelector('.none').textContent).toBe('No educator or class matches "zzq".');
        el.focusInput();
        expect(el.shadowRoot.activeElement).toBe(box(el));
    });

    test('SHOW-67 the frame\'s box says its shortcut, Ctrl+K or Cmd+K, to a screen reader and on hover', () => {
        const el = render({ shortcut: true });
        expect([box(el).getAttribute('aria-keyshortcuts'), box(el).title]).toEqual(['Control+K Meta+K', 'Find teachers and rooms (Ctrl+K, or Cmd+K on a Mac)']);
    });
});

describe('SHOW-65 D155 the box tells the screen what it holds, so Rooms and Teachers narrow their lists to it', () => {
    test('each change is said as a query: typed, emptied by Escape, emptied by a choice; clear() empties it quietly', async () => {
        const el = render();
        const said = jest.fn();
        el.addEventListener('query', said);
        await type(el, 'av');
        await press(el, 'Escape');
        await press(el, 'Escape');
        await type(el, 'blair');
        await press(el, 'Enter');
        expect(said.mock.calls.map((c) => c[0].detail.text)).toEqual(['av', '', 'blair', '']);
        await type(el, 'zo');
        const before = said.mock.calls.length;
        el.clear();
        await flush();
        expect([box(el).value, options(el).length, said.mock.calls.length]).toEqual(['', 0, before]);
    });
});
