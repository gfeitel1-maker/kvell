import KvellRoomPopup from 'c/kvellRoomPopup';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount, pressEscape } from 'kvell-test/testSupport';

// "It's fine: fewer children" in the room's pop-up (D92, D188). Toddlers is 1 of 2 from 9 to 11 (Ben is
// out); all invented.
const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });

function render(request, center = data) {
    return mount('c-kvell-room-popup', KvellRoomPopup, { data: center, date: MONDAY, plan: planDay(center, MONDAY), request, rooms: [...placesById(center).values()], teachers: center.teachers });
}

const q = (el, s) => el.shadowRoot.querySelector(s);
const type = (input, value) => {
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
};

afterEach(() => {
    clearPage();
});

describe('ACT-60 marking a room fine from the room\'s pop-up', () => {
    test('ACT-60 under here: "It\'s fine: fewer children" asks for which times, the gap to begin with, and a note', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        await flush();
        const offer = q(el, '[data-action="mark-fine"]');
        expect([offer.textContent, offer.className]).toEqual(["It's fine: fewer children", 'mark-fine kv-button kv-button_secondary kv-button_small kv-focus']);
        offer.click();
        await flush();
        const [from, until] = [q(el, '[data-fine-field="start"]'), q(el, '[data-fine-field="end"]')];
        expect([from.value, until.value, from.type, from.step]).toEqual(['09:00', '11:00', 'time', '300']);
        const form = q(el, '[data-fine-form]');
        expect(form.querySelector('.fine-words').textContent).toBe('Mark Toddlers fine: fewer children');
        expect(form.textContent).toContain('This day only.');
        expect(form.textContent).toContain("For example, a field trip. Please leave out children's names.");
        // SHOW-178: checked on save, never stopped as typed.
        expect(q(el, '[data-fine-field="note"]').hasAttribute('maxlength')).toBe(false);
        expect(q(el, '[data-action="save-fine"]').textContent).toBe('Mark it fine');
    });

    test('ACT-60 Mark it fine sends the room, the times chosen (widened on the same day) and the note', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        await flush();
        const marked = jest.fn();
        el.addEventListener('markfine', marked);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        type(q(el, '[data-fine-field="start"]'), '08:30');
        type(q(el, '[data-fine-field="end"]'), '11:15');
        type(q(el, '[data-fine-field="note"]'), '  Field trip  ');
        q(el, '[data-action="save-fine"]').click();
        await flush();
        expect(marked).toHaveBeenCalledTimes(1);
        expect(marked.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '08:30', end: '11:15', note: 'Field trip' });
        expect(q(el, '[data-fine-form]')).toBeNull();
    });

    test('ACT-62 times that can\'t be used are refused in plain words, next to the times, and nothing is sent', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        await flush();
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
        expect(q(el, '[data-fine-error]').getAttribute('role')).toBe('alert');
        expect(await refusal('09:02', '10:00')).toBe('Use times on 5-minute marks, such as 9:05 AM.');
        expect(await refusal('', '10:00')).toBe('Enter a time for From and Until, such as 9:00 AM.');
        expect(marked).not.toHaveBeenCalled();
        // Seconds from a time picker are dropped, never refused.
        expect(await refusal('09:00:00', '10:00:00')).toBeUndefined();
        expect(marked.mock.calls[0][0].detail).toMatchObject({ start: '09:00', end: '10:00', note: '' });
    });

    test('ACT-62 Cancel and Escape send nothing and put the offer back; Escape then closes', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        await flush();
        const marked = jest.fn();
        const closed = jest.fn();
        el.addEventListener('markfine', marked);
        el.addEventListener('close', closed);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        q(el, '[data-action="cancel-fine"]').click();
        await flush();
        expect([q(el, '[data-fine-form]'), q(el, '[data-action="mark-fine"]') !== null]).toEqual([null, true]);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        pressEscape();
        await flush();
        expect([q(el, '[data-fine-form]'), q(el, '[data-action="mark-fine"]') !== null]).toEqual([null, true]);
        expect([marked.mock.calls.length, closed.mock.calls.length]).toEqual([0, 0]);
        pressEscape();
        expect(closed).toHaveBeenCalledTimes(1);
    });

    test('ACT-60 the offer is only where the room is under', async () => {
        const covered = render({ roomId: 'r-pre', start: '09:00', end: '10:00' });
        await flush();
        expect(q(covered, '[data-action="mark-fine"]')).toBeNull();
    });
});

describe('SHOW-178 the mark\'s note is checked on save', () => {
    test('SHOW-178 ACT-60 a note over 255 characters is refused in words and nothing is sent; 127 emoji are sent', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        await flush();
        const marked = jest.fn();
        el.addEventListener('markfine', marked);
        q(el, '[data-action="mark-fine"]').click();
        await flush();
        type(q(el, '[data-fine-field="note"]'), '\u{1F331}'.repeat(128));
        q(el, '[data-action="save-fine"]').click();
        await flush();
        expect([q(el, '[data-fine-error]').textContent, marked.mock.calls.length]).toEqual(['Use 255 characters or fewer.', 0]);
        type(q(el, '[data-fine-field="note"]'), '\u{1F331}'.repeat(127));
        q(el, '[data-action="save-fine"]').click();
        await flush();
        expect(marked.mock.calls.map((c) => c[0].detail.note)).toEqual(['\u{1F331}'.repeat(127)]);
    });
});

describe('ACT-61 SHOW-62 a stretch marked fine shows the mark in the room\'s pop-up, to remove it', () => {
    const fine = { overrideId: 'o1', start: '09:00', end: '10:15', until: '10:15', by: 'Dana', note: 'Field trip' };

    test('SHOW-62 who marked it, until when and the note, in place of the offer; people are still there to put in', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine });
        await flush();
        expect(q(el, '[data-fine] .fine-words').textContent).toBe('Marked fine by Dana until 10:15 AM: fewer children.');
        expect(q(el, '[data-fine]').textContent).toContain('Note: Field trip');
        expect(q(el, '[data-action="mark-fine"]')).toBeNull();
        expect(q(el, 'input.search')).not.toBeNull();
        clearPage();
        const plain = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine: { ...fine, by: '', note: ' ' } });
        await flush();
        expect([q(plain, '.fine-words').textContent, q(plain, '[data-fine]').textContent.includes('Note:')]).toEqual(['Marked fine until 10:15 AM: fewer children.', false]);
    });

    test('ACT-61 Remove the mark asks first; Keep and Escape send nothing; Remove the mark sends the override', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine });
        await flush();
        const removed = jest.fn();
        const closed = jest.fn();
        el.addEventListener('removefine', removed);
        el.addEventListener('close', closed);
        const ask = q(el, '[data-action="ask-remove-fine"]');
        expect([ask.textContent, ask.className]).toEqual(['Remove the mark', 'kv-button kv-button_text kv-focus']);
        ask.click();
        await flush();
        expect(q(el, '.kv-ask p').textContent).toBe('Remove the mark?');
        q(el, '[data-action="keep-fine"]').click();
        await flush();
        expect(q(el, '[data-action="remove-fine"]')).toBeNull();
        q(el, '[data-action="ask-remove-fine"]').click();
        await flush();
        pressEscape();
        await flush();
        expect([removed.mock.calls.length, closed.mock.calls.length, q(el, '[data-action="remove-fine"]')]).toEqual([0, 0, null]);
        q(el, '[data-action="ask-remove-fine"]').click();
        await flush();
        q(el, '[data-action="remove-fine"]').click();
        await flush();
        expect(removed.mock.calls.map((c) => c[0].detail)).toEqual([{ overrideId: 'o1' }]);
    });

    test('ACT-61 the mark gone after a reload while its question is open: the question goes, so Escape closes', async () => {
        const el = render({ roomId: 'r-tod', start: '09:00', end: '10:15', fine });
        await flush();
        const closed = jest.fn();
        el.addEventListener('close', closed);
        q(el, '[data-action="ask-remove-fine"]').click();
        await flush();
        el.request = { roomId: 'r-tod', start: '09:00', end: '10:15', fine: null };
        await flush();
        expect(q(el, '[data-action="remove-fine"]')).toBeNull();
        pressEscape();
        expect(closed).toHaveBeenCalledTimes(1);
    });
});
