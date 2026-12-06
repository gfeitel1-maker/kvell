import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

function render() {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = smallCenter();
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const flush = () => Promise.resolve();
const undoButton = (el) => el.shadowRoot.querySelector('[data-action="undo"]');
const note = (el) => el.shadowRoot.querySelector('[data-note="frame"]').textContent;
const go = (el, screen) => el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('R15 HIST-7 HIST-9 Undo in the frame', () => {
    test('Undo is on every screen, says what it would undo, and is unavailable with nothing to undo', async () => {
        const el = render();
        await flush();
        expect(undoButton(el).getAttribute('aria-disabled')).toBe('true');
        expect(undoButton(el).getAttribute('title')).toBe('Undo: nothing to undo since you opened Kvell');
        const saves = jest.fn();
        el.addEventListener('save', saves);
        undoButton(el).click();
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect(note(el)).toBe('Nothing to undo since you opened Kvell.');
        el.undoable = { label: 'Added a cover, Ana Example in Pre-K' };
        await flush();
        expect(undoButton(el).getAttribute('aria-disabled')).toBe('false');
        expect(undoButton(el).getAttribute('aria-label')).toBe('Undo: Added a cover, Ana Example in Pre-K');
        for (const screen of ['day', 'rooms', 'history', 'setup']) {
            go(el, screen);
            await flush();
            expect([screen, Boolean(undoButton(el))]).toEqual([screen, true]);
        }
    });

    test('Undo sends one undo with its token, waits for its answer, then says what it undid or why not', async () => {
        const el = render();
        el.undoable = { label: 'Changed Pre-K' };
        await flush();
        const saves = jest.fn();
        el.addEventListener('save', saves);
        undoButton(el).click();
        await flush();
        const { change } = saves.mock.calls[0][0].detail;
        expect(change).toEqual({ type: 'undo', token: expect.stringMatching(/^undo-/) });
        expect(undoButton(el).getAttribute('aria-disabled')).toBe('true');
        expect(undoButton(el).getAttribute('title')).toBe('Undo: undoing…');
        undoButton(el).click();
        expect(saves).toHaveBeenCalledTimes(1);
        // Another change's answer settles nothing here.
        el.saved = { token: 'cover-99', ok: true, error: null };
        await flush();
        expect(note(el)).toBe('');
        el.saved = { token: change.token, ok: true, error: null, said: 'Undone: changed Pre-K.' };
        await flush();
        expect(note(el)).toBe('Undone: changed Pre-K.');
        expect(undoButton(el).getAttribute('aria-disabled')).toBe('false');
        undoButton(el).click();
        const second = saves.mock.calls[1][0].detail.change;
        el.saved = { token: second.token, ok: false, error: 'Jordan changed Pre-K at 9:20 AM after your change. Nothing was undone.' };
        await flush();
        expect(note(el)).toBe('Jordan changed Pre-K at 9:20 AM after your change. Nothing was undone.');
        undoButton(el).click();
        el.saved = { token: saves.mock.calls[2][0].detail.change.token, ok: true, error: null };
        await flush();
        expect(note(el)).toBe('Undone.');
        undoButton(el).click();
        el.saved = { token: saves.mock.calls[3][0].detail.change.token, ok: false, error: null };
        await flush();
        expect(note(el)).toBe("It couldn't be undone.");
        // The note goes with the screen.
        go(el, 'rooms');
        await flush();
        expect(note(el)).toBe('');
    });

    test('Ctrl+Z or Cmd+Z is Undo anywhere but in a text field, which keeps its own undo', async () => {
        const el = render();
        el.undoable = { label: 'Changed Pre-K' };
        await flush();
        const saves = jest.fn();
        el.addEventListener('save', saves);
        const press = (init, target = window) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true, composed: true, cancelable: true, ...init }));
        press({ ctrlKey: false });
        press({ ctrlKey: true, shiftKey: true });
        press({ key: 'y', ctrlKey: true });
        expect(saves).not.toHaveBeenCalled();
        const field = document.createElement('input');
        document.body.appendChild(field);
        press({ ctrlKey: true }, field);
        const box = document.createElement('div');
        box.contentEditable = 'true';
        Object.defineProperty(box, 'isContentEditable', { value: true });
        document.body.appendChild(box);
        press({ metaKey: true }, box);
        expect(saves).not.toHaveBeenCalled();
        const event = new KeyboardEvent('keydown', { key: 'Z', metaKey: true, cancelable: true });
        window.dispatchEvent(event);
        expect(saves).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
        // Gone from the page: the key is no longer heard.
        el.saved = { token: saves.mock.calls[0][0].detail.change.token, ok: true, error: null, said: 'Undone.' };
        document.body.removeChild(el);
        press({ ctrlKey: true });
        expect(saves).toHaveBeenCalledTimes(1);
    });
});

describe('HIST-11 HIST-12 D93 notices and the History screen in the frame', () => {
    test('changes made elsewhere are said in the frame until the next screen', async () => {
        const el = render();
        el.notice = { text: "Jordan's changes are in: 2 covers added." };
        await flush();
        expect(note(el)).toBe("Jordan's changes are in: 2 covers added.");
        expect(el.notice).toEqual({ text: "Jordan's changes are in: 2 covers added." });
        el.notice = null;
        await flush();
        expect(note(el)).toBe("Jordan's changes are in: 2 covers added.");
        go(el, 'tosend');
        await flush();
        expect(note(el)).toBe('');
    });

    test('History is a screen in the list; it asks for its day through the frame and is handed the answer', async () => {
        const el = render();
        const asked = jest.fn();
        el.addEventListener('needhistory', asked);
        go(el, 'history');
        await flush();
        expect(el.shadowRoot.querySelector('.title').textContent).toBe('History');
        expect(asked.mock.calls[0][0].detail).toEqual({ day: MONDAY, area: null });
        const history = { day: MONDAY, area: null, entries: [], more: false, me: 'u1', loading: false };
        el.history = history;
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-history').history).toEqual(history);
    });
});
