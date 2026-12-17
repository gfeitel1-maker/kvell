import KvellCoverPanel from 'c/kvellCoverPanel';
import { coverOptions } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage, mount } from 'kvell-test/testSupport';

// Toddlers is 1 of 2 from 9 to 11 (Ben is out); all invented.
const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
// Its own strength (two microtasks), not testSupport's flush: these tests wait for a re-render that follows the first.
const flush = () => Promise.resolve().then(() => Promise.resolve());

function render(request, staffing = { have: 1, need: 2 }) {
    return mount('c-kvell-cover-panel', KvellCoverPanel, { request, options: request.assign === false ? [] : coverOptions(data, MONDAY, request.roomId, request.start, request.end), rooms: data.rooms, staffing });
}

const q = (el, s) => el.shadowRoot.querySelector(s);
const type = (input, value) => {
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
};

afterEach(() => {
    clearPage();
});

describe('ACT-60 marking a room fine from Assign cover', () => {
    test('ACT-60 under here: "It\'s fine: fewer children" asks for which times, the stretch to begin with, and a note', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        const offer = q(el, '[data-action="mark-fine"]');
        expect([offer.textContent, offer.className]).toEqual(["It's fine: fewer children", 'mark-fine kv-button kv-button_secondary kv-button_small kv-focus']);
        offer.click();
        await flush();
        const [from, until] = [q(el, '[data-fine-field="start"]'), q(el, '[data-fine-field="end"]')];
        expect([from.value, until.value, from.type, from.step]).toEqual(['09:00', '11:00', 'time', '300']);
        expect(el.shadowRoot.activeElement).toBe(from);
        expect(q(el, '[data-fine-form] .fine-title').textContent).toBe('Mark Toddlers fine: fewer children');
        expect(q(el, '[data-fine-form] .fine-hint').textContent).toBe('This day only.');
        expect(q(el, '[data-fine-note-hint]').textContent).toBe("For example, a field trip. Please leave out children's names.");
        // SHOW-178: checked on save, never stopped as typed.
        expect(q(el, '[data-fine-field="note"]').hasAttribute('maxlength')).toBe(false);
        expect(q(el, '[data-action="save-fine"]').textContent).toBe('Mark it fine');
    });

    test('ACT-60 Mark it fine sends the room, the times chosen (widened on the same day) and the note, bubbling to the grid', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        const marked = jest.fn();
        document.body.addEventListener('markfine', marked);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        type(q(el, '[data-fine-field="start"]'), '08:30');
        type(q(el, '[data-fine-field="end"]'), '11:15');
        type(q(el, '[data-fine-field="note"]'), '  Field trip  ');
        q(el, '[data-action="save-fine"]').click();
        await flush();
        document.body.removeEventListener('markfine', marked);
        expect(marked).toHaveBeenCalledTimes(1);
        expect(marked.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '08:30', end: '11:15', note: 'Field trip' });
        expect(q(el, '[data-fine-form]')).toBeNull();
    });

    test('ACT-62 times that can\'t be used are refused in plain words, next to the times, and nothing is sent', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        const marked = jest.fn();
        el.addEventListener('markfine', marked);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        const refusal = async (start, end) => {
            type(q(el, '[data-fine-field="start"]'), start);
            type(q(el, '[data-fine-field="end"]'), end);
            q(el, '[data-action="save-fine"]').click();
            await flush();
            return q(el, '[data-fine-error]')?.textContent;
        };
        expect(await refusal('11:00', '09:00')).toBe('Until must be after From.');
        expect(q(el, '[data-fine-field="start"]').getAttribute('aria-invalid')).toBe('true');
        expect(el.shadowRoot.activeElement).toBe(q(el, '[data-fine-field="start"]'));
        expect(await refusal('09:02', '10:00')).toBe('Use times on 5-minute marks, such as 9:05 AM.');
        expect(await refusal('', '10:00')).toBe('Enter a time for From and Until, such as 9:00 AM.');
        expect(marked).not.toHaveBeenCalled();
        // Seconds from a time picker are dropped, never refused.
        expect(await refusal('09:00:00', '10:00:00')).toBeUndefined();
        expect(marked.mock.calls[0][0].detail).toMatchObject({ start: '09:00', end: '10:00', note: '' });
    });

    test('ACT-60 Cancel and Escape send nothing and put focus back on the offer; the offer is only where the room is under', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        const marked = jest.fn();
        const closed = jest.fn();
        el.addEventListener('markfine', marked);
        el.addEventListener('close', closed);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        q(el, '[data-action="cancel-fine"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(q(el, '[data-action="mark-fine"]'));
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        q(el, 'section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect(q(el, '[data-fine-form]')).toBeNull();
        expect([marked.mock.calls.length, closed.mock.calls.length]).toEqual([0, 0]);
        expect(q(render({ roomId: 'r-tod', start: '07:00', end: '09:00' }, { have: 2, need: 2 }), '[data-action="mark-fine"]')).toBeNull();
        expect(q(render({ roomId: 'r-tod', start: '09:00', end: '11:00', assign: false }), '[data-action="mark-fine"]')).toBeNull();
        expect(q(render({ roomId: 'r-tod', start: '09:00', end: '11:00' }, null), '[data-action="mark-fine"]')).toBeNull();
    });
});

describe('SHOW-178 the mark\'s note is checked on save', () => {
    test('SHOW-178 ACT-60 a note over 255 characters is refused in words and nothing is sent; 127 emoji are sent', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        const marked = jest.fn();
        document.body.addEventListener('markfine', marked);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        type(q(el, '[data-fine-field="note"]'), '\u{1F331}'.repeat(128));
        q(el, '[data-action="save-fine"]').click();
        await flush();
        expect([q(el, '[data-fine-error]').textContent, marked.mock.calls.length]).toEqual(['Keep the note to 255 characters.', 0]);
        expect(el.shadowRoot.activeElement).toBe(q(el, '[data-fine-field="note"]'));
        type(q(el, '[data-fine-field="note"]'), '\u{1F331}'.repeat(127));
        q(el, '[data-action="save-fine"]').click();
        await flush();
        expect(marked.mock.calls.map((c) => c[0].detail.note)).toEqual(['\u{1F331}'.repeat(127)]);
        document.body.removeEventListener('markfine', marked);
    });
});

describe('ACT-61 SHOW-62 a stretch marked fine shows the mark in Assign cover, to remove it', () => {
    const fine = { overrideId: 'o1', start: '09:00', end: '10:15', until: '10:15', by: 'Dana', note: 'Field trip' };

    test('SHOW-62 who marked it, until when and the note, with the drawn mark; the teachers are still there to choose', () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine });
        expect(q(el, '.fine-words').textContent).toBe('Marked fine by Dana until 10:15 AM: fewer children.');
        expect(q(el, '.fine-words svg').getAttribute('aria-hidden')).toBe('true');
        expect(q(el, '.fine-note').textContent).toBe('Note: Field trip');
        expect(q(el, '[data-action="mark-fine"]')).toBeNull();
        expect(el.shadowRoot.querySelectorAll('.option[data-teacher-id]').length).toBe(4);
        expect(q(render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine: { ...fine, note: ' ' } }), '.fine-note')).toBeNull();
    });

    // Rust-plan follow-up 16: the question held focus, and a reload took the mark away.
    test('SHOW-24 ACT-61 Remove the mark asked, holding focus, then the mark gone after a reload: focus stays in Assign cover', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine });
        q(el, '[data-action="ask-remove-fine"]').click();
        await flush();
        expect(el.shadowRoot.activeElement === q(el, '[data-action="remove-fine"]')).toBe(true);
        el.request = { roomId: 'r-tod', start: '09:00', end: '10:15', fine: null };
        await flush();
        await flush();
        const on = el.shadowRoot.activeElement;
        expect([on === null, on === q(el, '[data-find]') || on === q(el, '[data-close]')]).toEqual([false, true]);
    });

    test('ACT-61 Remove the mark asks first; Keep and Escape send nothing; Remove the mark sends the override', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine });
        const removed = jest.fn();
        const closed = jest.fn();
        document.body.addEventListener('removefine', removed);
        el.addEventListener('close', closed);
        const ask = q(el, '[data-action="ask-remove-fine"]');
        expect([ask.textContent, ask.className]).toEqual(['Remove the mark', 'kv-button kv-button_text kv-focus']);
        ask.click();
        await flush();
        expect(q(el, '.fine-actions .kv-label').textContent).toBe('Remove the mark?');
        expect(el.shadowRoot.activeElement).toBe(q(el, '[data-action="remove-fine"]'));
        q(el, '[data-action="keep-fine"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(q(el, '[data-action="ask-remove-fine"]'));
        q(el, '[data-action="ask-remove-fine"]').click();
        await flush();
        q(el, 'section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([removed.mock.calls.length, closed.mock.calls.length]).toEqual([0, 0]);
        q(el, '[data-action="ask-remove-fine"]').click();
        await flush();
        q(el, '[data-action="remove-fine"]').click();
        await flush();
        document.body.removeEventListener('removefine', removed);
        expect(removed.mock.calls.map((c) => c[0].detail)).toEqual([{ overrideId: 'o1' }]);
    });

    test('SHOW-62 nobody named and no note: the mark still reads; who is covering alone shows no mark', () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine: { ...fine, by: '', note: '' } });
        expect(q(el, '.fine-words').textContent).toBe('Marked fine until 10:15 AM: fewer children.');
        expect(q(render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine, assign: false }), '[data-fine]')).toBeNull();
    });
});
