import KvellRemoveLocation from 'c/kvellRemoveLocation';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const $ = (el, s) => el.shadowRoot.querySelector(s);
const locations = [{ id: 'a', name: 'Cedar Example' }, { id: 'b', name: 'Maple Example' }];
const empty = { center: { id: 'a', name: 'Cedar Example' }, rooms: [], teachers: [], requests: [], words: {} };
let sent;
const render = (props = {}) => {
    const el = mount('c-kvell-remove-location', KvellRemoveLocation, { data: empty, locations, ...props });
    sent = [];
    el.addEventListener('removelocation', (e) => sent.push(e.detail));
    return el;
};

afterEach(() => {
    clearPage();
});

describe('SETUP-103 Remove this location', () => {
    test('SETUP-103 offered, in the center\'s word, only while the location is empty and there is another', () => {
        expect($(render(), 'button').textContent).toBe('Remove this location');
        expect($(render({ data: { ...empty, words: { location: 'campus' } } }), 'button').textContent).toBe('Remove this campus');
        expect($(render({ locations: locations.slice(0, 1) }), 'button')).toBeNull();
        expect($(render({ data: null }), 'button')).toBeNull();
        for (const list of ['rooms', 'teachers', 'requests']) expect($(render({ data: { ...empty, [list]: [{ id: 'x', active: false }] } }), 'button')).toBeNull();
    });

    test('SETUP-103 it asks first, the focus on Keep; Keep and Escape send nothing and give it back', async () => {
        const el = render();
        for (const keep of [() => $(el, '[data-action="keep-location"]').click(), () => $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))]) {
            $(el, '[data-action="remove-location"]').click();
            await flush();
            expect($(el, '.kv-ask p').textContent).toBe("Remove Cedar Example, everything set up there and its history? This can't be undone.");
            expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="keep-location"]'));
            keep();
            await flush();
            expect($(el, '.kv-ask')).toBeNull();
            expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="remove-location"]'));
        }
        expect(sent).toEqual([]);
    });

    test('FILE-10 one opened from a file is offered though it is full, saying what goes with it', async () => {
        const full = { ...empty, rooms: [{ id: 'r' }], teachers: [{ id: 't' }, { id: 'u' }] };
        const el = render({ data: full, locations: [{ ...locations[0], removable: true }, locations[1]] });
        $(el, '[data-action="remove-location"]').click();
        await flush();
        expect($(el, '.kv-ask p').textContent).toBe("Remove Cedar Example and everything in it, with its 1 room and 2 teachers? It was opened from a Kvell file, and the file isn't removed. This can't be undone.");
    });

    test('SETUP-103 pressed twice it is sent once; only its own answer settles it', async () => {
        const el = render();
        $(el, '[data-action="remove-location"]').click();
        await flush();
        const yes = $(el, '[data-action="remove-location-yes"]');
        expect(yes.textContent).toBe('Yes, remove Cedar Example');
        yes.click();
        yes.click();
        expect(sent).toHaveLength(1);
        el.saved = { token: 'another', ok: false };
        await flush();
        expect($(el, '.kv-ask')).not.toBeNull();
        el.saved = { token: sent[0].token, ok: false, error: 'No.' };
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
    });
});
