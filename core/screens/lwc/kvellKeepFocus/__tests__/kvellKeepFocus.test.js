import { keepTabInside, keepFocusIn, reachable } from 'c/kvellKeepFocus';

function dialog() {
    document.body.innerHTML = `<button id="behind">Behind</button>
        <div id="pop" role="dialog"><button id="a">A</button><button disabled>Off</button><input id="b" /><span tabindex="-1">No</span><select id="c"></select></div>`;
    return /** @type {HTMLElement} */ (document.getElementById('pop'));
}
// A piece the page draws (jsdom draws nothing, so its boxes are given).
const drawn = (el) => {
    el.getClientRects = () => /** @type {DOMRectList} */ (/** @type {unknown} */ ([{ width: 10, height: 10 }]));
    return el;
};
// A piece whose inside the pop-up can't see, holding these controls.
function closedPiece(html) {
    const piece = document.createElement('c-piece');
    const root = piece.attachShadow({ mode: 'open' });
    root.innerHTML = html;
    Object.defineProperty(piece, 'shadowRoot', { get: () => null });
    return { piece: drawn(piece), root };
}
const tab = (shiftKey = false) => new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });

afterEach(() => {
    document.body.innerHTML = '';
});

describe('SHOW-623 a pop-up keeps Tab inside it', () => {
    test('SHOW-623 only enabled controls in the pop-up count, in order', () => {
        expect(reachable(dialog()).map((el) => el.id)).toEqual(['a', 'b', 'c']);
    });

    test('SHOW-623 Tab from the last goes to the first, Shift+Tab from the first to the last; inside, Tab is left alone', () => {
        const pop = dialog();
        const last = /** @type {HTMLElement} */ (document.getElementById('c'));
        let event = tab();
        expect(keepTabInside(event, pop, last)).toBe(true);
        expect([event.defaultPrevented, document.activeElement?.id]).toEqual([true, 'a']);
        event = tab(true);
        expect(keepTabInside(event, pop, document.getElementById('a'))).toBe(true);
        expect([event.defaultPrevented, document.activeElement?.id]).toEqual([true, 'c']);
        event = tab();
        expect(keepTabInside(event, pop, document.getElementById('b'))).toBe(false);
        expect(event.defaultPrevented).toBe(false);
    });

    test('SHOW-623 a piece inside the pop-up with its own shadow root: its controls count where it sits, and Tab from its last wraps', () => {
        const pop = dialog();
        const piece = document.createElement('div');
        piece.id = 'piece';
        const root = piece.attachShadow({ mode: 'open' });
        root.innerHTML = '<button id="in1">In 1</button><div hidden><button id="gone">Gone</button></div><button id="in2">In 2</button>';
        pop.insertBefore(piece, document.getElementById('c'));
        expect(reachable(pop).map((el) => el.id)).toEqual(['a', 'b', 'in1', 'in2', 'c']);
        pop.removeChild(/** @type {HTMLElement} */ (document.getElementById('c')));
        const in2 = /** @type {HTMLElement} */ (root.getElementById('in2'));
        in2.focus();
        // The page sees the piece as focused; the control inside it is what counts.
        const event = tab();
        expect(keepTabInside(event, pop, piece)).toBe(true);
        expect([event.defaultPrevented, document.activeElement?.id]).toEqual([true, 'a']);
    });

    test('SHOW-623 from its title (no control, where focus lands as it opens) Shift+Tab goes to its last and Tab to its first', () => {
        const pop = dialog();
        const title = document.createElement('h2');
        title.tabIndex = -1;
        pop.insertBefore(title, pop.firstChild);
        title.focus();
        let event = tab(true);
        expect([keepTabInside(event, pop, title), event.defaultPrevented, document.activeElement?.id]).toEqual([true, true, 'c']);
        title.focus();
        event = tab();
        // A control comes after the title: the browser's own Tab reaches it.
        expect([keepTabInside(event, pop, title), event.defaultPrevented]).toEqual([false, false]);
        const end = document.createElement('p');
        end.tabIndex = -1;
        pop.appendChild(end);
        event = tab();
        expect([keepTabInside(event, pop, end), document.activeElement?.id]).toEqual([true, 'a']);
    });

    test('SHOW-623 a heading inside a piece (focus put there after Put in): Tab goes on to the controls after it, Shift+Tab back; at the piece\'s end it wraps', () => {
        const pop = dialog();
        const piece = document.createElement('c-piece');
        const root = piece.attachShadow({ mode: 'open' });
        root.innerHTML = '<h3 tabindex="-1" id="hd">Heading</h3><button id="in1">In 1</button><button id="in2">In 2</button><p tabindex="-1" id="said">Saved</p>';
        pop.appendChild(piece);
        pop.removeChild(/** @type {HTMLElement} */ (document.getElementById('c')));
        const heading = /** @type {HTMLElement} */ (root.getElementById('hd'));
        heading.focus();
        // The page sees the piece as focused; the heading inside it is where Tab starts.
        let event = tab();
        expect([keepTabInside(event, pop, piece), event.defaultPrevented]).toEqual([false, false]);
        event = tab(true);
        expect([keepTabInside(event, pop, piece), event.defaultPrevented]).toEqual([false, false]);
        // A line after the piece's last control, with nothing after it in the pop-up: Tab wraps to the first.
        /** @type {HTMLElement} */ (root.getElementById('said')).focus();
        event = tab();
        expect([keepTabInside(event, pop, piece), document.activeElement?.id]).toEqual([true, 'a']);
    });

    test('SHOW-623 a piece whose inside the pop-up can\'t see (Salesforce may close a child\'s shadow root to its parent): nothing breaks, Tab is never blocked inside it, and it is a stop of its own', () => {
        const pop = dialog();
        pop.removeChild(/** @type {HTMLElement} */ (document.getElementById('c')));
        const piece = document.createElement('c-piece');
        const root = piece.attachShadow({ mode: 'open' });
        root.innerHTML = '<button id="in1">In 1</button>';
        Object.defineProperty(piece, 'shadowRoot', { get: () => null });
        drawn(piece);
        pop.appendChild(piece);
        expect(reachable(pop).map((el) => el.id)).toEqual(['a', 'b']);
        // From the last control the pop-up can see, Tab goes on into the piece (the browser's own).
        let event = tab();
        expect([keepTabInside(event, pop, document.getElementById('b')), event.defaultPrevented]).toEqual([false, false]);
        // Inside the piece: left to the browser either way, never blocked.
        /** @type {HTMLElement} */ (root.getElementById('in1')).focus();
        for (const shift of [false, true]) {
            event = tab(shift);
            expect([keepTabInside(event, pop, piece), event.defaultPrevented]).toEqual([false, false]);
        }
        // Shift+Tab from the first wraps to the last control it can see; from outside, focus comes back in.
        event = tab(true);
        expect([keepTabInside(event, pop, document.getElementById('a')), document.activeElement?.id]).toEqual([true, 'b']);
        expect([keepTabInside(tab(), pop, document.getElementById('behind')), document.activeElement?.id]).toEqual([true, 'a']);
    });

    test('SHOW-623 focus outside the pop-up is brought back in; other keys are left alone', () => {
        const pop = dialog();
        expect(keepTabInside(tab(), pop, document.getElementById('behind'))).toBe(true);
        expect(document.activeElement?.id).toBe('a');
        expect(keepTabInside(tab(true), pop, null)).toBe(true);
        expect(document.activeElement?.id).toBe('c');
        const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        expect([keepTabInside(escape, pop, null), escape.defaultPrevented]).toEqual([false, false]);
    });
});

describe('SHOW-623 a Tab the browser takes out of a piece the pop-up can\'t see into comes straight back', () => {
    /** @type {HTMLElement} */
    let pop;
    const guard = (event) => keepFocusIn(event, pop);
    beforeEach(() => window.addEventListener('focusin', guard));
    afterEach(() => window.removeEventListener('focusin', guard));

    test('SHOW-623 the piece last: Tab from its last control lands behind the scrim and is brought back to the first control', () => {
        pop = dialog();
        const { piece, root } = closedPiece('<button id="in1">In 1</button>');
        pop.appendChild(piece);
        const in1 = /** @type {HTMLElement} */ (root.getElementById('in1'));
        in1.focus();
        const event = tab();
        expect([keepTabInside(event, pop, piece), event.defaultPrevented]).toEqual([false, false]);
        // The browser's own Tab puts focus on the page behind.
        /** @type {HTMLElement} */ (document.getElementById('behind')).focus();
        expect(document.activeElement?.id).toBe('a');
    });

    test('SHOW-623 the piece first: Shift+Tab from its first control lands behind the scrim and is brought back to the last control', () => {
        pop = dialog();
        const { piece, root } = closedPiece('<button id="in1">In 1</button>');
        pop.insertBefore(piece, pop.firstChild);
        /** @type {HTMLElement} */ (root.getElementById('in1')).focus();
        const event = tab(true);
        expect([keepTabInside(event, pop, piece), event.defaultPrevented]).toEqual([false, false]);
        /** @type {HTMLElement} */ (document.getElementById('behind')).focus();
        expect(document.activeElement?.id).toBe('c');
    });

    test('SHOW-623 focus moved by the screen itself, not by a Tab, is left where it is; so is focus that stays inside', async () => {
        pop = dialog();
        /** @type {HTMLElement} */ (document.getElementById('behind')).focus();
        expect(document.activeElement?.id).toBe('behind');
        // A Tab inside, then (once the browser has moved focus) the screen moves it out: left alone.
        keepTabInside(tab(), pop, document.getElementById('a'));
        /** @type {HTMLElement} */ (document.getElementById('b')).focus();
        expect(document.activeElement?.id).toBe('b');
        keepTabInside(tab(), pop, document.getElementById('a'));
        await new Promise((resolve) => setTimeout(resolve, 0));
        /** @type {HTMLElement} */ (document.getElementById('behind')).focus();
        expect(document.activeElement?.id).toBe('behind');
    });

    test('SHOW-623 a pop-up whose only controls are in a piece it can\'t see into leaves Tab to the browser; one with nothing to reach keeps Tab still', () => {
        document.body.innerHTML = '<button id="behind">Behind</button><div id="pop" role="dialog"><h2 tabindex="-1" id="title">Title</h2></div>';
        pop = /** @type {HTMLElement} */ (document.getElementById('pop'));
        let event = tab();
        expect([keepTabInside(event, pop, document.getElementById('title')), event.defaultPrevented]).toEqual([false, true]);
        const { piece, root } = closedPiece('<button id="in1">In 1</button>');
        pop.appendChild(piece);
        /** @type {HTMLElement} */ (root.getElementById('in1')).focus();
        event = tab();
        expect([keepTabInside(event, pop, piece), event.defaultPrevented]).toEqual([false, false]);
        // Out behind the scrim: back to the title, the one place it can stand.
        /** @type {HTMLElement} */ (document.getElementById('behind')).focus();
        expect(document.activeElement?.id).toBe('title');
    });

    test('SHOW-623 a closed piece that draws nothing (no controls to reach) is no stop: Tab from the last control wraps past it', () => {
        pop = dialog();
        const piece = document.createElement('c-icon');
        Object.defineProperty(piece, 'shadowRoot', { get: () => null });
        pop.appendChild(piece);
        const event = tab();
        expect([keepTabInside(event, pop, document.getElementById('c')), document.activeElement?.id]).toEqual([true, 'a']);
    });
});
