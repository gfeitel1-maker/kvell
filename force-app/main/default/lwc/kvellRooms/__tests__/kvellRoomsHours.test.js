import { createElement } from 'lwc';
import KvellRooms from 'c/kvellRooms';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';
import { typeInto, shownError, labelOf, ariaInvalidOf } from 'kvell-test/fieldDriver';

// A room's own hours (R24) in the room editor and the rooms list. Every name is invented.
function render(data = smallCenter()) {
    const el = createElement('c-kvell-rooms', { is: KvellRooms });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const rowFacts = (el, id) => $(el, `[data-list="rooms"] button.kv-row[data-id="${id}"] .kv-row-what span`).textContent;
const saved = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return handler;
};
// Kvell's time fields (U5) are typed into as a person does, then left; a plain box is typed in, not left.
const type = (el, field, value) => typeInto($(el, `[data-field="${field}"]`), value);
const submit = async (el) => {
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    await flush();
};
const choose = async (el, id) => {
    $(el, `[data-list="rooms"] button.kv-row[data-id="${id}"]`).click();
    await flush();
};
// Inside Kvell's time field (U5): its own label, hint, box and error.
const timeField = (el, field) => $(el, `[data-field="${field}"]`);
const errorOf = (el, field) => [ariaInvalidOf(timeField(el, field)), shownError(timeField(el, field))];
const withRooms = (changes) => {
    const data = smallCenter();
    return { ...data, rooms: data.rooms.map((r) => ({ ...r, ...(changes[r.id] ?? {}) })) };
};

afterEach(() => {
    clearPage();
});

describe('ROOMS-40 a room\'s own opening and closing time', () => {
    test('the editor has Opens and Closes, blank meaning the center\'s, said with its time', async () => {
        const el = render();
        await choose(el, 'r-tod');
        expect($(el, '[data-field="openTime"]').value).toBe('');
        // Kvell's own time field, one box with its hint read with it (U5, SETUP-77).
        expect($(el, '[data-field="openTime"]').tagName).toBe('C-KVELL-TIME-FIELD');
        expect([labelOf(timeField(el, 'openTime')), labelOf(timeField(el, 'closeTime'))]).toEqual(['Opens', 'Closes']);
        expect(timeField(el, 'openTime').placeholder).toBe('7:00 AM');
        expect(timeField(el, 'closeTime').placeholder).toBe('6:00 PM');
        expect([timeField(el, 'napStart').placeholder, timeField(el, 'napEnd').placeholder]).toEqual(['', '']); // it naps
        expect($(el, '[data-note="hours"]')).toBeNull();
        // A center with no hours set says so plainly.
        const bare = smallCenter();
        const other = render({ ...bare, center: { ...bare.center, openTime: null }, words: { room: 'classroom', ratio: 'ratio' } });
        await choose(other, 'r-tod');
        expect(timeField(other, 'openTime').placeholder).toBe('');
        // SHOW-142: "No nap" only while both nap times are blank.
        const awake = render({ ...bare, rooms: bare.rooms.map((r) => ({ ...r, napStart: null, napEnd: null })) });
        await choose(awake, 'r-tod');
        expect([timeField(awake, 'napStart').placeholder, timeField(awake, 'napEnd').placeholder]).toEqual(['No nap', 'No nap']);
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
        expect(rowFacts(el, 'r-pre')).toContain('check hours');
        const plain = render();
        expect(rowFacts(plain, 'r-tod')).not.toContain('open');
    });
});
