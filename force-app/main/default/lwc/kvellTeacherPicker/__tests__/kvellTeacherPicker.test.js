// Time off's teacher field (U9, U19), on its own. Every name here is invented.
import { createElement } from 'lwc';
import KvellTeacherPicker, { teacherMatches, exactMatch } from 'c/kvellTeacherPicker';

const TEACHERS = [
    { id: 't-ana', name: 'Ana Example' },
    { id: 't-ben', name: 'Ben Sample' },
    { id: 't-cara', name: 'Cara Float' },
    { id: 't-dana', name: 'Dana Banana' }
];

describe('teacherMatches: the names a teacher field lists', () => {
    test.each([
        ['an empty box lists everyone', '', '', '', ['t-ana', 't-ben', 't-cara', 't-dana']],
        ['part of a name, any case, anywhere in it', 'AN', '', '', ['t-ana', 't-dana']],
        ['spaces at the ends are dropped', '  cara ', '', '', ['t-cara']],
        ['nothing matches', 'zzz', '', '', []],
        ['the box still showing the one chosen lists everyone', 'Ben Sample', 't-ben', 'Ben Sample', ['t-ana', 't-ben', 't-cara', 't-dana']],
        ['typed over the one chosen narrows again', 'Ben S', 't-ben', 'Ben Sample', ['t-ben']],
        ['the same words with no one chosen narrow', 'Ben Sample', '', 'Ben Sample', ['t-ben']]
    ])('%s', (_, search, chosen, chosenText, ids) => {
        expect(teacherMatches({ options: TEACHERS, search, chosen, chosenText }).map((t) => t.id)).toEqual(ids);
    });

    test.each([
        ['a full name, any case', ' ana example ', 't-ana'],
        ['part of one', 'Ana', ''],
        ['empty', '', ''],
        ['two with that name choose no one', 'Twin', '']
    ])('exactMatch: %s', (_, search, id) => {
        expect(exactMatch([...TEACHERS, { id: 't-1', name: 'Twin' }, { id: 't-2', name: 'Twin' }], search)).toBe(id);
    });
});

describe('LEAVE-16 the teacher field: one type-ahead (a combobox)', () => {
    const flush = () => Promise.resolve();
    function make(props = {}) {
        const el = createElement('c-kvell-teacher-picker', { is: KvellTeacherPicker });
        Object.assign(el, { label: 'Teacher (required)', listLabel: 'Teacher', required: true, options: TEACHERS, noMatchesText: 'No active teacher is called that.', ...props });
        const heard = [];
        for (const type of ['type', 'pick', 'leave']) el.addEventListener(type, (e) => heard.push([type, e.detail ?? null]));
        document.body.appendChild(el);
        return { el, heard };
    }
    const box = (el) => el.shadowRoot.querySelector('input');
    const options = (el) => [...el.shadowRoot.querySelectorAll('[role="option"]')];
    const active = (el) => options(el).find((o) => o.getAttribute('aria-selected') === 'true');
    async function key(el, k) {
        const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true });
        box(el).dispatchEvent(event);
        await flush();
        return event;
    }

    afterEach(() => {
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    });

    test('its label, hint and error sit inside it and describe the box; required is said', async () => {
        const { el } = make({ hint: 'Type part of a name, then choose from the list.' });
        await flush();
        const root = el.shadowRoot;
        expect([root.querySelector('label').textContent, root.querySelector('label').htmlFor, box(el).getAttribute('aria-required'), box(el).getAttribute('aria-invalid')]).toEqual([
            'Teacher (required)',
            box(el).id,
            'true',
            'false'
        ]);
        expect(box(el).getAttribute('aria-describedby')).toBe(root.querySelector('.kv-label').id);
        el.error = 'Choose who is absent.';
        await flush();
        const error = root.querySelector('.kv-error');
        expect([error.textContent, box(el).getAttribute('aria-invalid'), box(el).getAttribute('aria-describedby').split(' ')]).toEqual(['Choose who is absent.', 'true', [root.querySelector('.kv-label').id, error.id]]);
    });

    test('typing lists the names that hold it and tells the screen, with the one teacher a full name chooses', async () => {
        const { el, heard } = make();
        box(el).value = 'cara float';
        box(el).dispatchEvent(new CustomEvent('input'));
        expect(heard).toEqual([['type', { search: 'cara float', id: 't-cara' }]]);
        // The screen holds what is typed and hands it back.
        el.search = 'an';
        await flush();
        expect([options(el).map((o) => o.textContent), box(el).getAttribute('aria-expanded')]).toEqual([['Ana Example', 'Dana Banana'], 'true']);
        el.search = 'zzz';
        await flush();
        expect([box(el).getAttribute('aria-expanded'), el.shadowRoot.querySelector('[role="status"]').textContent]).toEqual(['false', 'No active teacher is called that.']);
    });

    test('Down and Up move through the matches (the active one said), Enter chooses, Escape closes the list and goes no further', async () => {
        const { el, heard } = make({ chosen: 't-cara', search: 'Cara Float', chosenText: 'Cara Float' });
        await flush();
        expect(box(el).getAttribute('aria-expanded')).toBe('false');
        // Opened, the list starts on the one chosen.
        await key(el, 'ArrowDown');
        expect([box(el).getAttribute('aria-expanded'), active(el).textContent, box(el).getAttribute('aria-activedescendant'), active(el).className]).toEqual(['true', 'Cara Float', active(el).id, 'option kv-selected']);
        await key(el, 'ArrowDown');
        await key(el, 'ArrowDown');
        expect(active(el).textContent).toBe('Ana Example'); // round the end
        await key(el, 'ArrowUp');
        expect(active(el).textContent).toBe('Dana Banana');
        const enter = await key(el, 'Enter');
        expect([heard, enter.defaultPrevented, box(el).getAttribute('aria-expanded')]).toEqual([[['pick', { id: 't-dana' }]], true, 'false']);
        // Escape with the list open closes it and stops there; closed, it goes on (to the panel).
        let outside = 0;
        document.body.addEventListener('keydown', () => outside++);
        await key(el, 'ArrowDown');
        await key(el, 'Escape');
        expect([box(el).getAttribute('aria-expanded'), outside]).toEqual(['false', 1]);
        await key(el, 'Escape');
        expect(outside).toBe(2);
        // Enter with the list closed chooses nothing.
        await key(el, 'Enter');
        expect(heard).toHaveLength(1);
    });

    test('focus or a click opens the list; a click on a match chooses it, a press on it keeps focus in the box; leaving closes it', async () => {
        const { el, heard } = make({ placeholder: 'Everyone' });
        await flush();
        expect(box(el).getAttribute('placeholder')).toBe('Everyone');
        box(el).dispatchEvent(new CustomEvent('focus'));
        await flush();
        expect(box(el).getAttribute('aria-expanded')).toBe('true');
        const press = new CustomEvent('mousedown', { cancelable: true });
        options(el)[1].dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        options(el)[1].click();
        await flush();
        expect([heard, box(el).getAttribute('aria-expanded')]).toEqual([[['pick', { id: 't-ben' }]], 'false']);
        box(el).dispatchEvent(new CustomEvent('click'));
        await flush();
        box(el).dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect([heard.at(-1), box(el).getAttribute('aria-expanded')]).toEqual([['leave', null], 'false']);
        // The list is never a Tab stop.
        expect(el.shadowRoot.querySelector('[role="listbox"]').getAttribute('tabindex')).toBe('-1');
    });

    test('focus() puts focus in the box', async () => {
        const { el } = make();
        await flush();
        el.focus();
        expect(el.shadowRoot.activeElement).toBe(box(el));
    });
});
