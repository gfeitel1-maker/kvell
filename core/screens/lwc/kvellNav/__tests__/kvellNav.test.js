import { createElement } from 'lwc';
import KvellNav from 'c/kvellNav';
import { clearPage, flush } from 'kvell-test/testSupport';
import { RAIL, RAIL_KEY } from '../kvellNav';

const read = (file) => require('fs').readFileSync(require('path').join(__dirname, '..', file), 'utf8');

describe('list of screens', () => {
    afterEach(() => {
        clearPage();
        window.localStorage.clear();
        jest.restoreAllMocks();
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
        expect([buttons[0].querySelector('.badge').textContent, buttons[1].querySelector('.badge'), buttons[2].querySelector('.badge')]).toEqual(['3', null, null]);
        // The name comes first in each button's words, the count after it (the screen check and the morning test find a screen so).
        expect(buttons[0].textContent.trim()).toBe('Today3');
        // The count is for the eye; a screen reader hears what it means as the button's name ("Today, 3 to
        // check"), with no stray space before the comma that hidden words in the flex row would bring.
        expect([buttons[0].querySelector('.badge').getAttribute('aria-hidden'), buttons[0].getAttribute('aria-label'), buttons[1].getAttribute('aria-label')]).toEqual(['true', 'Today, 3 to check', null]);
        expect(el.shadowRoot.querySelector('nav').className).toBe('nav');
        expect(el.shadowRoot.querySelectorAll('nav [role="separator"]')).toHaveLength(1);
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
    test('SHOW-600 a full-height rail, never a floating card: every screen and tool with a line icon from one drawn set', () => {
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = ['home', 'day', 'calendar', 'leave', 'tosend', 'rooms', 'teachers', 'setup'].map((key) => ({ key, label: key }));
        el.tools = [{ key: 'history', label: 'History', icon: 'history' }, { key: 'print', label: 'Print day', icon: 'print' }];
        document.body.appendChild(el);
        const icons = [...el.shadowRoot.querySelectorAll('.nav-item, .tool')].map((b) => b.querySelector('svg.icon'));
        // Ten drawings, each one path, hidden from screen readers; the strokes take the words' colour, never one of their own.
        expect(icons.map((svg) => [svg.getAttribute('viewBox'), svg.getAttribute('aria-hidden'), svg.querySelectorAll('path').length, Boolean(svg.querySelector('path').getAttribute('d'))]))
            .toEqual(Array(10).fill(['0 0 16 16', 'true', 1, true]));
        expect(new Set(icons.map((svg) => svg.querySelector('path').getAttribute('d'))).size).toBe(10);
        const css = read('kvellNav.css');
        expect(css).toMatch(/\n\.icon \{[^}]*fill: none;\s*stroke: currentColor;/);
        // White, with a faint line at its right edge, the height of its column; the frame pins that column (kvellApp.css).
        expect(css).toMatch(/\n\.nav \{[^}]*height: 100%;[^}]*background: var\(--kv-white\);\s*border-right: 1px solid var\(--kv-line\);/);
        expect(css).not.toMatch(/kv-card|border-radius: var\(--kv-radius\);\s*\}\s*\n\.top/);
        // History and Print day at its foot.
        expect(css).toMatch(/\n\.tools \{[^}]*margin-top: auto;/);
        // A key with no drawing of its own shows its name alone.
        el.items = [{ key: 'other', label: 'Other' }];
        return flush().then(() => expect(el.shadowRoot.querySelector('.nav-item svg')).toBeNull());
    });

    test('SHOW-601 the group\'s small label sits under the line between groups, outside it so screen readers read it, folded too', async () => {
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = [{ key: 'tosend', label: 'To send' }, { key: 'sep1', separator: true, label: 'Center' }, { key: 'rooms', label: 'Rooms' }, { key: 'sep2', separator: true }, { key: 'setup', label: 'Setup' }];
        document.body.appendChild(el);
        const root = el.shadowRoot;
        // A separator's content is not read (its role hides it), so each line is empty and the label is its sibling.
        const lines = [...root.querySelectorAll('nav [role="separator"]')];
        expect(lines.map((l) => [l.className, l.childNodes.length])).toEqual([['group-line', 0], ['group-line', 0]]);
        const label = root.querySelector('.group-label');
        // What a screen reader is given: the label's own words, read as plain text in the list, not hidden or inside the line.
        const readable = (node) => {
            for (let n = node; n && n !== root; n = n.parentNode) if (n.getAttribute?.('aria-hidden') === 'true' || n.getAttribute?.('role') === 'separator') return false;
            return true;
        };
        expect([label.textContent, readable(label), label.previousElementSibling === lines[0]]).toEqual(['Center', true, true]);
        expect(label.textContent).not.toBe('Setup');
        root.querySelector('[data-action="fold"]').click();
        await flush();
        const folded = root.querySelector('.group-label');
        expect([folded.textContent, readable(folded), root.querySelector('nav').className]).toEqual(['Center', true, 'nav nav_folded']);
        // Folded, it is hidden from the eye only (clipped), never from screen readers (no display: none).
        expect(read('kvellNav.css')).toMatch(/\.nav_folded \.nav-label,\s*\.nav_folded \.group-label \{\s*position: absolute;\s*width: 1px;\s*height: 1px;\s*overflow: hidden;\s*clip: rect\(0 0 0 0\);/);
        expect(read('kvellNav.css')).not.toMatch(/\.group-label[^{]*\{[^}]*display: none/);
    });

    test('SHOW-602 the icon button at the top folds the rail to icons and opens it again, names kept for screen readers and on hover, counts on the icons', async () => {
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = [{ key: 'day', label: 'Coverage', badge: '2', badgeWords: ', 2 to cover today', current: true }, { key: 'calendar', label: 'Calendar' }];
        el.tools = [{ key: 'history', label: 'History', icon: 'history' }, { key: 'print', label: 'Print day', icon: 'print', disabled: true, why: 'The day is still loading.' }];
        document.body.appendChild(el);
        const root = el.shadowRoot;
        const fold = root.querySelector('[data-action="fold"]');
        // At the top of the rail, beside the logo, before the first screen.
        expect([fold.parentElement.className, fold.parentElement.querySelector('c-kvell-logo') !== null, root.querySelector('nav').firstElementChild === fold.parentElement]).toEqual(['top', true, true]);
        expect([fold.getAttribute('aria-label'), fold.getAttribute('aria-expanded'), fold.title, Boolean(fold.querySelector('svg.icon')), fold.textContent.trim()]).toEqual(['Fold the menu', 'true', 'Fold the menu', true, '']);
        expect([...root.querySelectorAll('.nav-item')].map((b) => b.title)).toEqual(['', '']);
        fold.click();
        await flush();
        // Folded, the "k" alone shows; the whole logo is kept for 720px and narrower, where nothing folds.
        expect([fold.getAttribute('aria-label'), fold.getAttribute('aria-expanded'), [...root.querySelectorAll('c-kvell-logo')].map((l) => [l.className, l.mark])])
            .toEqual(['Open the menu', 'false', [['brand brand_full', false], ['brand brand_mark', true]]]);
        const [coverage, calendar] = root.querySelectorAll('.nav-item');
        // The names stay in the buttons (read aloud) and come up on hover; the count stays, read with the name.
        expect([coverage.title, coverage.getAttribute('aria-label'), coverage.querySelector('.nav-label').textContent, coverage.querySelector('.badge').textContent]).toEqual(['Coverage', 'Coverage, 2 to cover today', 'Coverage', '2']);
        expect([calendar.title, calendar.textContent.trim()]).toEqual(['Calendar', 'Calendar']);
        const [history, print] = root.querySelectorAll('.tool');
        expect([history.title, history.textContent.trim(), print.title, print.getAttribute('aria-label')]).toEqual(['History', 'History', 'The day is still loading.', 'Print day. The day is still loading.']);
        // Folded, there is no edge to drag.
        expect(root.querySelector('.edge')).toBeNull();
        const css = read('kvellNav.css');
        expect(css).toMatch(/\.nav_folded \{\s*width: var\(--kv-nav-folded\);/);
        expect(css).toMatch(/\.nav_folded \.badge \{\s*position: absolute;/);
        fold.click();
        await flush();
        expect([fold.getAttribute('aria-expanded'), root.querySelector('.nav-item').title, Boolean(root.querySelector('.edge'))]).toEqual(['true', '', true]);
    });

    test('SHOW-602 the rail\'s edge changes its width by dragging or by the arrow keys, between its narrowest and widest', async () => {
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = [{ key: 'home', label: 'Today' }];
        document.body.appendChild(el);
        const root = el.shadowRoot;
        const edge = root.querySelector('.edge');
        expect([edge.getAttribute('role'), edge.getAttribute('aria-orientation'), edge.getAttribute('aria-label'), edge.getAttribute('tabindex'), edge.getAttribute('aria-valuenow'), edge.getAttribute('aria-valuemin'), edge.getAttribute('aria-valuemax'), root.querySelector('nav').getAttribute('style')])
            .toEqual(['separator', 'vertical', 'Menu width', '0', '220', '180', '360', null]);
        const key = (k) => edge.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        key('ArrowRight');
        await flush();
        expect([edge.getAttribute('aria-valuenow'), edge.getAttribute('aria-valuetext'), root.querySelector('nav').style.getPropertyValue('--kv-rail-width').trim()]).toEqual(['240', '240 pixels wide', '240px']);
        key('ArrowLeft');
        key('ArrowLeft');
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe('200');
        key('Home');
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe(String(RAIL.MIN));
        key('ArrowLeft');
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe('180');
        key('End');
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe(String(RAIL.MAX));
        // Another key is left alone.
        expect(key('Tab')).toBe(true);
        // Dragging: the width follows the pointer from where it was pressed, kept within its narrowest and widest.
        const pointer = (type, clientX, button = 0) => {
            const e = new MouseEvent(type, { clientX, button, bubbles: true, cancelable: true });
            Object.defineProperty(e, 'pointerId', { value: 1 });
            edge.dispatchEvent(e);
        };
        key('Home');
        pointer('pointerdown', 300);
        pointer('pointermove', 350);
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe('230');
        pointer('pointermove', 900);
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe('360');
        pointer('pointermove', 0);
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe('180');
        pointer('pointerup', 0);
        pointer('pointermove', 600);
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe('180');
        // Only the main button starts a drag.
        pointer('pointerdown', 100, 2);
        pointer('pointermove', 400);
        await flush();
        expect(edge.getAttribute('aria-valuenow')).toBe('180');
        const css = read('kvellNav.css');
        expect(css).toMatch(/\n\.nav \{[^}]*width: var\(--kv-rail-width, var\(--kv-nav-width\)\);/);
        expect(css).toMatch(/\n\.edge \{[^}]*cursor: col-resize;/);
        // At 720px and narrower nothing folds or widens, and a fold remembered from a wider window is undone there.
        const narrow = css.slice(css.indexOf('@media (max-width: 720px)'));
        expect(narrow).toMatch(/\.fold,\s*\.edge \{\s*display: none;/);
        expect(narrow).toMatch(/\.brand_mark \{\s*display: none;\s*\}\s*\.nav_folded \.brand_full \{\s*display: inline-block;/);
        expect(narrow).toMatch(/\.top,\s*\.nav_folded \.top \{\s*flex-direction: row;/);
        expect(narrow).toMatch(/\.nav_folded \.nav-label \{\s*position: static;\s*width: auto;\s*height: auto;\s*clip: auto;/);
    });

    test('SHOW-602 folded and the width are remembered in this browser, and the rail opens as it was left', async () => {
        const first = createElement('c-kvell-nav', { is: KvellNav });
        first.items = [{ key: 'home', label: 'Today' }];
        document.body.appendChild(first);
        first.shadowRoot.querySelector('.edge').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(JSON.parse(window.localStorage.getItem(RAIL_KEY))).toEqual({ folded: false, width: 240 });
        first.shadowRoot.querySelector('[data-action="fold"]').click();
        expect(JSON.parse(window.localStorage.getItem(RAIL_KEY))).toEqual({ folded: true, width: 240 });
        clearPage();
        const again = createElement('c-kvell-nav', { is: KvellNav });
        document.body.appendChild(again);
        expect([again.shadowRoot.querySelector('nav').className, again.shadowRoot.querySelector('[data-action="fold"]').getAttribute('aria-expanded')]).toEqual(['nav nav_folded', 'false']);
        again.shadowRoot.querySelector('[data-action="fold"]').click();
        await flush();
        expect([again.shadowRoot.querySelector('.edge').getAttribute('aria-valuenow'), again.shadowRoot.querySelector('nav').style.getPropertyValue('--kv-rail-width').trim()]).toEqual(['240', '240px']);
        // Something else kept there, or a width out of reach, is read as the nearest the rail allows or not at all.
        for (const [kept, expected] of [['not json', ['nav', '220']], ['{"folded":"yes","width":"wide"}', ['nav', '220']], ['{"width":9000}', ['nav', '360']], ['null', ['nav', '220']]]) {
            clearPage();
            window.localStorage.setItem(RAIL_KEY, kept);
            const el = createElement('c-kvell-nav', { is: KvellNav });
            document.body.appendChild(el);
            expect([kept, el.shadowRoot.querySelector('nav').className, el.shadowRoot.querySelector('.edge').getAttribute('aria-valuenow')]).toEqual([kept, ...expected]);
        }
    });

    test('SHOW-602 where the browser\'s storage can\'t be used, the rail opens unfolded at its default width and still folds and widens', async () => {
        jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('Storage is not available here.');
        });
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('Storage is not available here.');
        });
        const el = createElement('c-kvell-nav', { is: KvellNav });
        el.items = [{ key: 'home', label: 'Today' }];
        document.body.appendChild(el);
        const root = el.shadowRoot;
        expect([root.querySelector('nav').className, root.querySelector('.edge').getAttribute('aria-valuenow')]).toEqual(['nav', '220']);
        root.querySelector('.edge').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        root.querySelector('[data-action="fold"]').click();
        await flush();
        expect(root.querySelector('nav').className).toBe('nav nav_folded');
        root.querySelector('[data-action="fold"]').click();
        await flush();
        expect(root.querySelector('.edge').getAttribute('aria-valuenow')).toBe('240');
    });
});
