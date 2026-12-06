import { createElement } from 'lwc';
import KvellNav from 'c/kvellNav';

describe('list of screens', () => {
    afterEach(() => {
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    });

    test('SHOW-21 each screen is a button with what waits beside it; the current one is marked; choosing one asks to go there', () => {
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = [
            { key: 'home', label: 'Today', badge: '3', badgeWords: ', 3 to look at', current: true },
            { key: 'day', label: 'Grid', hint: 'day by room' },
            { key: 'sep', separator: true },
            { key: 'rooms', label: 'Rooms' }
        ];
        document.body.appendChild(el);
        const buttons = [...el.shadowRoot.querySelectorAll('.nav-item')];
        expect(buttons.map((b) => [b.querySelector('.nav-label').textContent, b.className, b.getAttribute('aria-current')])).toEqual([
            ['Today, 3 to look at', 'nav-item kv-focus kv-selected', 'page'],
            ['Grid', 'nav-item kv-focus', null],
            ['Rooms', 'nav-item kv-focus', null]
        ]);
        expect([buttons[0].querySelector('.badge').textContent, buttons[1].querySelector('.kv-label').textContent, buttons[2].children.length]).toEqual(['3', 'day by room', 1]);
        // The count is for the eye; a screen reader hears what it means ("Today, 3 to look at"), the
        // words inside the label so no space comes before the comma (a flex row's items are read apart).
        expect([buttons[0].querySelector('.badge').getAttribute('aria-hidden'), buttons[0].querySelector('.nav-label .sr').textContent]).toEqual(['true', ', 3 to look at']);
        expect(buttons[0].querySelector('.nav-label').firstChild.textContent).toBe('Today');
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
