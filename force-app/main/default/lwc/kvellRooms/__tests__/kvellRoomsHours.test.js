import { createElement } from 'lwc';
import KvellRooms from 'c/kvellRooms';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// A room's own hours (R24) in the room editor and the rooms list. Every name is invented.
function render(data = smallCenter()) {
    const el = createElement('c-kvell-rooms', { is: KvellRooms });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const flush = () => Promise.resolve();
const rowFacts = (el, id) => $(el, `[data-list="rooms"] button.kv-row[data-id="${id}"] .kv-row-what span`).textContent;
const saved = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return handler;
};
// Kvell's time fields (U5) are typed into as a person does: the box, then leaving it.
const type = async (el, field, value) => {
    const input = $(el, `[data-field="${field}"]`);
    const box = input.shadowRoot?.querySelector('input');
    if (box) {
        box.value = value;
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
    } else {
        input.value = value;
        input.dispatchEvent(new CustomEvent('input'));
    }
    await flush();
};
const submit = async (el) => {
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    await flush();
};
const choose = async (el, id) => {
    $(el, `[data-list="rooms"] button.kv-row[data-id="${id}"]`).click();
    await flush();
};
// Inside Kvell's time field (U5): its own label, hint, box and error.
const inField = (el, field) => $(el, `[data-field="${field}"]`).shadowRoot;
const part = (el, field, selector) => inField(el, field).querySelector(selector).textContent;
const errorOf = (el, field) => [inField(el, field).querySelector('input').getAttribute('aria-invalid'), inField(el, field).querySelector('.kv-error')?.textContent ?? ''];
const withRooms = (changes) => {
    const data = smallCenter();
    return { ...data, rooms: data.rooms.map((r) => ({ ...r, ...(changes[r.id] ?? {}) })) };
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('ROOMS-40 a room\'s own opening and closing time', () => {
    test('the editor has Opens and Closes, blank meaning the center\'s, said with its time, and a plain note', async () => {
        const el = render();
        await choose(el, 'r-tod');
        expect($(el, '[data-field="openTime"]').value).toBe('');
        // Kvell's own time field, one box with its hint read with it (U5, SETUP-77).
        expect($(el, '[data-field="openTime"]').tagName).toBe('C-KVELL-TIME-FIELD');
        expect([part(el, 'openTime', 'label'), part(el, 'closeTime', 'label')]).toEqual(['Opens', 'Closes']);
        expect(part(el, 'openTime', '.kv-label')).toBe("Blank: the center's 7:00 AM");
        expect(part(el, 'closeTime', '.kv-label')).toBe("Blank: the center's 6:00 PM");
        expect(inField(el, 'openTime').querySelector('input').getAttribute('aria-describedby')).toBe(inField(el, 'openTime').querySelector('.kv-label').id);
        expect($(el, '[data-note="hours"]').textContent).toBe("Kvell judges this room's ratio only while it is open.");
        // A center with no hours set says so plainly.
        const bare = smallCenter();
        const other = render({ ...bare, center: { ...bare.center, openTime: null }, words: { room: 'classroom', ratio: 'ratio' } });
        await choose(other, 'r-tod');
        expect(part(other, 'openTime', '.kv-label')).toBe("Blank: the center's time");
        expect($(other, '[data-note="hours"]').textContent).toBe("Kvell judges this classroom's ratio only while it is open.");
    });

    test('saving sends the hours typed, and a blank one as blank', async () => {
        const el = render();
        const handler = saved(el);
        await choose(el, 'r-tod');
        await type(el, 'openTime', '06:30');
        await submit(el);
        expect(handler.mock.calls[0][0].detail.change.record).toMatchObject({ id: 'r-tod', openTime: '06:30', closeTime: null });
        const open = render(withRooms({ 'r-pre': { openTime: '06:30', closeTime: '16:00' } }));
        await choose(open, 'r-pre');
        expect([$(open, '[data-field="openTime"]').value, $(open, '[data-field="closeTime"]').value]).toEqual(['06:30', '16:00']);
    });

    test('hours off the 5-minute marks, or closing before opening (the center\'s standing in for a blank), are refused in words', async () => {
        const el = render();
        const handler = saved(el);
        await choose(el, 'r-tod');
        await type(el, 'openTime', '06:32');
        await submit(el);
        expect(errorOf(el, 'openTime')).toEqual(['true', 'Use a time on a 5-minute mark, such as 7:30 or 7:35.']);
        expect(handler).not.toHaveBeenCalled();
        // Each time is checked again as it is finished: the opening time is still off its mark.
        await type(el, 'closeTime', '05:00');
        expect(errorOf(el, 'openTime')).toEqual(['true', 'Use a time on a 5-minute mark, such as 7:30 or 7:35.']);
        await type(el, 'openTime', '06:30');
        await submit(el);
        expect(errorOf(el, 'closeTime')).toEqual(['true', 'Closing must be after opening.']);
        await type(el, 'openTime', '');
        await submit(el);
        expect(errorOf(el, 'closeTime')).toEqual(['true', "Closing must be after opening: the center's opening time is 7:00 AM."]);
        await type(el, 'closeTime', '');
        await type(el, 'openTime', '19:00');
        await submit(el);
        expect(errorOf(el, 'closeTime')).toEqual(['true', "Closing must be after opening: the center's closing time is 6:00 PM."]);
        expect(handler).not.toHaveBeenCalled();
    });
});

describe('ROOMS-41 the rooms list says a room\'s own hours', () => {
    test('a room with its own hours says them; one on the center\'s says nothing; hours that can\'t be used say so', () => {
        const el = render(withRooms({ 'r-tod': { openTime: '06:30' }, 'r-pre': { openTime: '18:30', closeTime: '07:00' } }));
        expect(rowFacts(el, 'r-tod')).toBe('8 children · nap 12:30 to 2:30 PM · open 6:30 AM to 6:00 PM');
        expect(rowFacts(el, 'r-pre')).toContain('hours not usable');
        const plain = render();
        expect(rowFacts(plain, 'r-tod')).not.toContain('open');
    });
});
