import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

function render() {
    return mount('c-kvell-app', KvellApp, { data: smallCenter(), today: MONDAY });
}

const undoButton = (el) => el.shadowRoot.querySelector('[data-action="undo"]');
const note = (el) => el.shadowRoot.querySelector('[data-note="frame"]').textContent;
const go = (el, screen) => el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));

afterEach(() => {
    clearPage();
});

describe('R15 HIST-7 HIST-9 Undo in the frame', () => {
    test('SHOW-291 D194 R15 HIST-7 a change saved on the screen shown is said in the saved line, "Saved", with Undo, until another screen', async () => {
        const el = render();
        await flush();
        // Nothing done here yet: no Undo in the line; Ctrl+Z says there is nothing to undo.
        expect([undoButton(el), note(el)]).toEqual([null, '']);
        const saves = jest.fn();
        el.addEventListener('save', saves);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
        await flush();
        expect([saves.mock.calls.length, note(el), undoButton(el)]).toEqual([0, 'Nothing to undo.', null]);
        // A change saved: what was done, "Saved", with Undo saying what it would undo.
        el.undoable = { label: 'Added a cover, Ana Example in Pre-K' };
        await flush();
        expect([note(el), undoButton(el).getAttribute('aria-label'), undoButton(el).getAttribute('aria-disabled')]).toEqual(['Added a cover, Ana Example in Pre-K. Saved.', 'Undo: Added a cover, Ana Example in Pre-K', 'false']);
        // Another screen: the line goes, Undo with it, on every screen; the next change there brings them back.
        for (const screen of ['day', 'rooms', 'history', 'setup']) {
            go(el, screen);
            await flush();
            expect([screen, note(el), undoButton(el)]).toEqual([screen, '', null]);
        }
        el.undoable = { label: 'Changed Pre-K' };
        await flush();
        expect([note(el), Boolean(undoButton(el))]).toEqual(['Changed Pre-K. Saved.', true]);
        // The same undoable handed again (a reload, a change refused) is no new change.
        el.notice = { text: 'Updated by Jordan.' };
        await flush();
        el.undoable = { label: 'Changed Pre-K' };
        await flush();
        expect(note(el)).toBe('Updated by Jordan.');
        // Two changes worded the same are two entries: the second is said again, after another screen too.
        el.undoable = { label: 'Changed Pre-K', entryId: 'h-1' };
        await flush();
        go(el, 'rooms');
        await flush();
        el.undoable = { label: 'Changed Pre-K', entryId: 'h-2' };
        await flush();
        expect([note(el), Boolean(undoButton(el))]).toEqual(['Changed Pre-K. Saved.', true]);
    });

    test('Undo sends one undo with its token, waits for its answer, then says what it undid or why not, offering Undo while there is more', async () => {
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
        // The holder says what Undo would take back next before it answers: that is no new change.
        el.undoable = { label: 'Added Pre-K' };
        el.saved = { token: change.token, ok: true, error: null, said: 'Undone: changed Pre-K.' };
        await flush();
        expect([note(el), undoButton(el).getAttribute('aria-disabled'), undoButton(el).getAttribute('aria-label')]).toEqual(['Undone: changed Pre-K.', 'false', 'Undo: Added Pre-K']);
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
        // Nothing left to take back: the line says what Undo did, without Undo.
        el.undoable = null;
        await flush();
        expect(undoButton(el)).toBeNull();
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

describe('HIST-11 HIST-12 D93 notices, and History in Setup', () => {
    test('changes made elsewhere are said in the frame until the next screen', async () => {
        const el = render();
        el.notice = { text: 'Updated by Jordan: 2 covers added.' };
        await flush();
        expect(note(el)).toBe('Updated by Jordan: 2 covers added.');
        expect(el.notice).toEqual({ text: 'Updated by Jordan: 2 covers added.' });
        el.notice = null;
        await flush();
        expect(note(el)).toBe('Updated by Jordan: 2 covers added.');
        go(el, 'tosend');
        await flush();
        expect(note(el)).toBe('');
    });

    test('SHOW-134 SHOW-291 D194 a refusal said in the saved line has the warning\'s look, never the saved tick or Undo; the next change saved brings them back', async () => {
        const el = render();
        await flush();
        const line = () => el.shadowRoot.querySelector('[data-note="frame"]');
        const heading = () => el.shadowRoot.querySelector('c-kvell-heading');
        const tick = () => el.shadowRoot.querySelector('.saved-mark');
        el.undoable = { label: 'Changed Ana Example', entryId: 'h-1' };
        await flush();
        expect([note(el), Boolean(tick()), Boolean(undoButton(el)), line().classList.contains('kv-warning')]).toEqual(['Changed Ana Example. Saved.', true, true, false]);
        // The next change refused: its words in the line, as a warning, with no tick and no Undo beside them.
        el.notice = { text: 'Not saved: Jordan changed Ana Example at 1:48 PM since you opened it. Nothing was saved.', refused: true };
        await flush();
        expect([note(el), tick(), undoButton(el), line().classList.contains('kv-warning')]).toEqual(['Not saved: Jordan changed Ana Example at 1:48 PM since you opened it. Nothing was saved.', null, null, true]);
        expect([heading()?.refused ?? true, heading()?.undoShown ?? false]).toEqual([true, false]);
        // A change saved after it: "Saved", the tick and Undo again, in the line's own look.
        el.undoable = { label: 'Changed Ana Example', entryId: 'h-2' };
        await flush();
        expect([note(el), Boolean(tick()), Boolean(undoButton(el)), line().classList.contains('kv-warning')]).toEqual(['Changed Ana Example. Saved.', true, true, false]);
        expect(heading()?.refused ?? false).toBe(false);
    });

    test('HIST-12 D151 History is Setup\'s last section: asked for by name it opens Setup there, asks for its day through the frame and is handed the answer', async () => {
        const el = render();
        const asked = jest.fn();
        el.addEventListener('needhistory', asked);
        go(el, 'history');
        await flush();
        const setup = el.shadowRoot.querySelector('c-kvell-setup');
        expect([el.shadowRoot.querySelector('.title').textContent, setup.startSection, el.shadowRoot.querySelector(':scope > * c-kvell-history')]).toEqual(['Setup', 'history', null]);
        expect(asked.mock.calls[0][0].detail).toEqual({ day: MONDAY, area: null });
        const history = { day: MONDAY, area: null, entries: [], more: false, me: 'u1', loading: false };
        el.history = history;
        await flush();
        expect(setup.shadowRoot.querySelector('c-kvell-history').history).toEqual(history);
    });
});
