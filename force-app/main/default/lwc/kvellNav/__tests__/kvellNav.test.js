import { createElement } from 'lwc';
import KvellNav from 'c/kvellNav';

describe('list of screens', () => {
    afterEach(() => {
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    });

    test('SHOW-21 each screen is a button with what waits beside it; the current one is marked; choosing one asks to go there', () => {
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = [
            { key: 'home', label: 'Today', badge: '3', badgeWords: ', 3 to check', current: true },
            { key: 'day', label: 'Coverage' },
            { key: 'sep', separator: true },
            { key: 'rooms', label: 'Rooms' }
        ];
        document.body.appendChild(el);
        const buttons = [...el.shadowRoot.querySelectorAll('.nav-item')];
        expect(buttons.map((b) => [b.querySelector('.nav-label').textContent, b.className, b.getAttribute('aria-current')])).toEqual([
            ['Today', 'nav-item kv-focus kv-selected', 'page'],
            ['Coverage', 'nav-item kv-focus', null],
            ['Rooms', 'nav-item kv-focus', null]
        ]);
        // D105: a screen with nothing waiting shows its name alone, with no description.
        expect([buttons[0].querySelector('.badge').textContent, buttons[1].children.length, buttons[2].children.length]).toEqual(['3', 1, 1]);
        // The count is for the eye; a screen reader hears what it means as the button's name ("Today, 3 to
        // check"), with no stray space before the comma that hidden words in the flex row would bring.
        expect([buttons[0].querySelector('.badge').getAttribute('aria-hidden'), buttons[0].getAttribute('aria-label'), buttons[1].getAttribute('aria-label')]).toEqual(['true', 'Today, 3 to check', null]);
        expect(el.shadowRoot.querySelector('nav').className).toBe('nav kv-card kv-surface');
        expect(el.shadowRoot.querySelectorAll('[role="separator"]')).toHaveLength(1);
        const handler = jest.fn();
        el.addEventListener('navigate', handler);
        buttons[2].click();
        expect(handler.mock.calls[0][0].detail).toEqual({ screen: 'rooms' });
    });

    test('with no items it draws an empty list', () => {
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = undefined;
        document.body.appendChild(el);
        expect(el.shadowRoot.querySelectorAll('.nav-item')).toHaveLength(0);
    });
});
