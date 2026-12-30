import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, clearPage, placeIn } from 'kvell-test/testSupport';

// Ben is out 9 to 11, so Toddlers is under then; Cara is free to cover. Invented names only.
const busy = (extra = {}) => {
    const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }], messages: [], ...extra });
    return { ...data, center: { ...data.center, timeZone: 'America/New_York' } };
};

let phoneQuery;
/** The window's width as matchMedia reports it: a phone (below 600px) or not, with its change listener. */
function mockWidth(phone) {
    phoneQuery = { matches: phone, listeners: [], addEventListener: jest.fn((type, fn) => phoneQuery.listeners.push(fn)), removeEventListener: jest.fn() };
    window.matchMedia = jest.fn(() => phoneQuery);
}

async function render(data = busy()) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    // Kvell opens on Today (SHOW-638); these choose it again, as from the list of screens.
    el.shadowRoot.querySelector('c-kvell-nav')?.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'home' } }));
    await Promise.resolve();
    el.shadowRoot.activeElement?.blur(); // as Kvell opens, focus on the page itself
    return el;
}

const q = (el, selector) => el.shadowRoot.querySelector(selector);
const go = (el, screen) => q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
const key = (k, extra = {}) => {
    const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra });
    window.dispatchEvent(event);
    return event;
};

afterEach(() => {
    clearPage();
    delete window.matchMedia;
});

describe('search at the top', () => {
    test('SHOW-65 every screen has the search in its title row; a teacher found opens their week, a room its week', async () => {
        const el = await render();
        for (const screen of ['home', 'day', 'calendar', 'rooms', 'teachers', 'leave', 'tosend', 'history', 'setup']) {
            go(el, screen);
            await flush();
            const search = q(el, '.toolbar c-kvell-search.search');
            expect([screen, Boolean(search), search.shortcut, search.rooms.length, search.teachers.length]).toEqual([screen, true, true, 2, 4]);
        }
        q(el, 'c-kvell-search.search').dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-cara' } }));
        await flush();
        expect([q(el, '.title').textContent, q(el, 'c-kvell-teacher-week').teacherId, el.shadowRoot.activeElement]).toEqual(['Cara Float', 't-cara', q(el, '.title')]);
        q(el, 'c-kvell-search.search').dispatchEvent(new CustomEvent('choose', { detail: { kind: 'room', id: 'r-pre' } }));
        await flush();
        expect([q(el, '.title').textContent, q(el, 'c-kvell-room-week').roomId]).toEqual(['Pre-K', 'r-pre']);
    });

    test('SHOW-65 SHOW-35 a search choice goes at once, even with something typed; only an import still saving says so and stays', async () => {
        const el = await render();
        go(el, 'setup');
        await flush();
        q(el, 'c-kvell-setup').isStillSaving = () => true;
        const search = () => q(el, 'c-kvell-search.search');
        search().dispatchEvent(new CustomEvent('choose', { detail: { kind: 'room', id: 'r-tod' } }));
        await flush();
        expect([q(el, '.title').textContent, q(el, '.leave-status').textContent]).toEqual(['Setup', 'The import is still saving. Choosing Toddlers again will stop it partway.']);
        search().dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ana' } }));
        await flush();
        expect(q(el, '.leave-status').textContent).toBe('The import is still saving. Choosing Ana Example again will stop it partway.');
        search().dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ana' } }));
        await flush();
        expect(q(el, '.title').textContent).toBe('Ana Example');
        go(el, 'rooms');
        await flush();
        search().dispatchEvent(new CustomEvent('choose', { detail: { kind: 'room', id: 'r-tod' } }));
        await flush();
        expect([q(el, '.title').textContent, q(el, '.leave-status').textContent]).toEqual(['Toddlers', '']);
    });

    test('SHOW-67 Ctrl+K or Cmd+K puts focus in the search from anywhere; other keys are left alone', async () => {
        const el = await render();
        const box = () => q(el, 'c-kvell-search.search').shadowRoot.querySelector('input');
        const event = key('k', { ctrlKey: true });
        expect([event.defaultPrevented, q(el, 'c-kvell-search.search').shadowRoot.activeElement]).toEqual([true, box()]);
        box().blur();
        key('K', { metaKey: true });
        expect(q(el, 'c-kvell-search.search').shadowRoot.activeElement).toBe(box());
        box().blur();
        expect([key('k').defaultPrevented, key('k', { ctrlKey: true, shiftKey: true }).defaultPrevented, key('k', { metaKey: true, altKey: true }).defaultPrevented]).toEqual([false, false, false]);
        expect(q(el, 'c-kvell-search.search').shadowRoot.activeElement).toBe(null);
    });
});

describe('the frame on a phone', () => {
    test('SHOW-68 below 600px the list of screens folds into Menu in the top bar; Menu opens a full-screen dialog with the search and the screens', async () => {
        mockWidth(true);
        const el = await render();
        await flush();
        expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 599.98px)');
        const menu = q(el, '.menu-button');
        expect([menu.getAttribute('aria-label'), menu.getAttribute('aria-haspopup'), menu.getAttribute('aria-expanded'), q(el, '.side').getAttribute('role')]).toEqual(['Menu', 'dialog', 'false', null]);
        expect([q(el, '[data-search="menu"]'), q(el, '.main').inert, q(el, 'c-kvell-home').phone]).toEqual([null, false, true]);
        menu.click();
        await flush();
        const side = q(el, '.side');
        expect([side.className, side.getAttribute('role'), side.getAttribute('aria-modal'), side.getAttribute('aria-labelledby'), menu.getAttribute('aria-expanded')]).toEqual(['side side_open', 'dialog', 'true', q(el, '[data-menu-title]').id, 'true']);
        // Focus goes to its title (no keyboard pops up on a phone); what lies behind is out of reach.
        expect([el.shadowRoot.activeElement, q(el, '.main').inert, q(el, '[data-search="menu"]').labelShown, Boolean(side.querySelector('c-kvell-nav'))]).toEqual([q(el, '[data-menu-title]'), true, true, true]);
        // A screen chosen closes it and goes there.
        go(el, 'leave');
        await flush();
        expect([q(el, '.side').className, q(el, '.title').textContent, el.shadowRoot.activeElement]).toEqual(['side', 'Time off', q(el, '.title')]);
    });

    test('SHOW-68 Close or Escape closes the menu with focus back on Menu; a search choice there closes it too; growing past a phone closes it', async () => {
        mockWidth(true);
        const el = await render();
        await flush();
        q(el, '.menu-button').click();
        await flush();
        q(el, '[data-action="close-menu"]').click();
        await flush();
        expect([q(el, '.side').className, el.shadowRoot.activeElement]).toEqual(['side', q(el, '.menu-button')]);
        q(el, '.menu-button').click();
        await flush();
        q(el, '.side').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        await flush();
        expect(q(el, '.side').className).toBe('side side_open');
        q(el, '.side').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([q(el, '.side').className, el.shadowRoot.activeElement]).toEqual(['side', q(el, '.menu-button')]);
        // Escape with the menu closed does nothing here.
        q(el, '.side').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        q(el, '.menu-button').click();
        await flush();
        q(el, '[data-search="menu"]').dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-dov' } }));
        await flush();
        expect([q(el, '.side').className, q(el, '.title').textContent]).toEqual(['side', 'Dov Test']);
        q(el, '.menu-button').click();
        await flush();
        phoneQuery.listeners.forEach((fn) => fn({ matches: false }));
        await flush();
        expect([q(el, '.side').className, q(el, 'c-kvell-home')]).toEqual(['side', null]);
        go(el, 'home');
        await flush();
        expect(q(el, 'c-kvell-home').phone).toBe(false);
        phoneQuery.listeners.forEach((fn) => fn({ matches: true }));
        await flush();
        expect(q(el, 'c-kvell-home').phone).toBe(true);
        document.body.removeChild(el);
        expect(phoneQuery.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });

    test('SHOW-67 SHOW-68 on a phone Ctrl/Cmd+K opens the menu with focus in its search; with changes not saved a menu choice stays, focus back on Menu', async () => {
        mockWidth(true);
        const el = await render();
        await flush();
        key('k', { metaKey: true });
        await flush();
        const search = q(el, '[data-search="menu"]');
        expect([q(el, '.side').className, search.shadowRoot.activeElement]).toEqual(['side side_open', search.shadowRoot.querySelector('input')]);
        go(el, 'setup');
        await flush();
        q(el, 'c-kvell-setup').isStillSaving = () => true;
        q(el, '.menu-button').click();
        await flush();
        go(el, 'rooms');
        await flush();
        expect([q(el, '.side').className, q(el, '.title').textContent, el.shadowRoot.activeElement]).toEqual(['side', 'Setup', q(el, '.menu-button')]);
    });

    test('SHOW-143 SHOW-600 wider than 720px the title row sits over the screen alone, beside the list of screens running the full height; narrower it sits above', async () => {
        const el = await render();
        // The screen under the title row is held in one block, the frame's second row.
        expect([...q(el, 'main').children].map((c) => c.className)).toEqual(['toolbar', 'screen']);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        const wide = css.slice(0, css.indexOf('@media'));
        expect(wide).toMatch(/\.app \{[^}]*grid-template-rows: auto minmax\(0, 1fr\);/);
        expect(wide).toMatch(/\.main \{[^}]*grid-template-rows: subgrid;\s*grid-row: 1 \/ span 2;/);
        // D206: the rail spans both rows, past the frame's padding at the top, the bottom and the left, pinned below the host's header.
        expect(wide).toMatch(/\.side \{\s*position: sticky;\s*top: var\(--kv-host-top, 0px\);\s*grid-row: 1 \/ span 2;\s*grid-column: 1;\s*height: calc\(100vh - var\(--kv-host-top, 0px\)\);\s*margin: calc\(-1 \* var\(--kv-space-4\)\) 0 calc\(-1 \* var\(--kv-space-4\)\) calc\(-1 \* var\(--kv-space-4\)\);/);
        expect(wide).toMatch(/\.app \{[^}]*grid-template-columns: auto minmax\(0, 1fr\);/);
        const narrow = css.slice(css.indexOf('@media (max-width: 720px)'));
        expect(narrow).toMatch(/\.side \{\s*position: static;\s*grid-row: auto;\s*height: auto;\s*margin: 0;/);
        expect(narrow).toMatch(/\.main \{\s*display: block;/);
    });

    test('SHOW-71 the frame\'s phone layout: the top bar kept at the top, the menu a full-screen sheet, the search moved into it', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        const phone = css.slice(css.indexOf('@media (max-width: 599.98px)'));
        expect(phone).toMatch(/\.side \{\s*display: none;/);
        expect(phone).toMatch(/\.side_open \{\s*position: fixed;\s*inset: 0;/);
        expect(phone).toMatch(/\.toolbar \{\s*position: sticky;\s*top: var\(--kv-host-top, 0px\);/);
        expect(phone).toMatch(/\.toolbar \.search \{\s*display: none;/);
        expect(phone).toMatch(/\.menu-button \{\s*display: inline-flex;/);
        expect(css).toMatch(/@media \(min-width: 721px\) and \(max-width: 1179\.98px\)/);
        const nav = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellNav', 'kvellNav.css'), 'utf8');
        expect(nav).toMatch(/@media \(max-width: 599\.98px\) \{[\s\S]*\.nav-item \{\s*min-height: var\(--kv-target-touch\);/);
        expect(nav).not.toMatch(/\b9px|\b7px|font-weight: 500/);
        const search = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellSearch', 'kvellSearch.css'), 'utf8');
        expect(search).toMatch(/@media \(max-width: 599\.98px\) \{[\s\S]*min-height: var\(--kv-target-touch\);/);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        const block = [...shared.matchAll(/@media \(max-width: 599\.98px\) \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map(m => m[1]).join('\n');
        expect(block).toMatch(/\.kv-button,\s*\.kv-link,\s*\.kv-fold-head,\s*\.kv-tab,\s*\.kv-row,\s*\.kv-check,\s*\.kv-input,\s*\.kv-select \{\s*min-height: var\(--kv-target-touch\);/);
        expect(block).toMatch(/\.kv-panel-link \{[^}]*min-height: var\(--kv-target-touch\);/);
        expect(block).toMatch(/\.kv-panel\.kv-panel-open \{\s*width: 100%;/);
    });
});

describe('Today\'s room pop-up on a phone', () => {
    // The center's clock at 7:00 AM, before Ben's gap: Toddlers is short from now on, wherever the tests run.
    beforeEach(() => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 7, 12, 0));
    });
    afterEach(() => {
        jest.restoreAllMocks();
    });

    async function openSheet(el) {
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' } }));
        await flush();
    }

    test('SHOW-70 ACT-61 the sheet shows the mark as the records have it, and drops it when it is removed elsewhere', async () => {
        mockWidth(true);
        const mark = { id: 'o1', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '11:00', by: 'Dana', note: '' };
        const el = await render(busy({ overrides: [mark] }));
        await flush();
        await openSheet(el);
        const sheet = () => q(el, 'c-kvell-room-popup');
        const said = () => sheet().shadowRoot.querySelector('.fine-words')?.textContent.trim() ?? (sheet().shadowRoot.querySelector('[data-action="mark-fine"]') ? 'offers It\'s fine' : 'neither');
        expect(said()).toBe('Marked fine by Dana until 11:00 AM: fewer children.');
        el.data = busy();
        await flush();
        expect(said()).toBe('offers It\'s fine');
    });

    test('SHOW-70 SHOW-88 a short room\'s square chosen on Today opens the room\'s pop-up as a full-screen sheet over Today, everything behind out of reach', async () => {
        mockWidth(true);
        const el = await render();
        await flush();
        await openSheet(el);
        const panel = q(el, 'c-kvell-room-popup');
        const dialog = panel.shadowRoot.querySelector('[role="dialog"]');
        expect([q(el, '.title').textContent, dialog.getAttribute('aria-modal'), panel.shadowRoot.querySelector('.kv-panel-title').textContent]).toEqual(['This week', 'true', 'Toddlers']);
        expect([panel.request, panel.date, panel.shadowRoot.querySelector('.kv-dialog-sub').textContent]).toEqual([{ roomId: 'r-tod', start: '09:00', end: '11:00', fine: null }, MONDAY, '9:00 AM to 11:00 AM, 1 of 2 teachers']);
        expect([q(el, '.main').inert, q(el, '.side').inert]).toEqual([true, true]);
        // It fills the screen and closes with Close (SHOW-88), with the teachers' records for a substitute's phone (SHOW-206).
        const close = [...panel.shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Close');
        expect([panel.sheet, dialog.className.includes('kv-dialog_sheet'), Boolean(close), panel.teachers.length]).toEqual([true, true, true, 4]);
        // Closing it puts focus back on that room on Today.
        panel.dispatchEvent(new CustomEvent('close'));
        await flush();
        const home = q(el, 'c-kvell-home');
        expect([q(el, 'c-kvell-room-popup'), q(el, '.main').inert, home.shadowRoot.activeElement]).toEqual([null, false, home.shadowRoot.querySelector('.room[data-room-id="r-tod"]')]);
    });

    test('SHOW-70 choosing a teacher saves the cover; Today then says it saved and that a message waits, with the way to To send', async () => {
        mockWidth(true);
        const el = await render();
        await flush();
        const saves = jest.fn();
        el.addEventListener('save', saves);
        await openSheet(el);
        placeIn(q(el, 'c-kvell-room-popup'), 't-cara');
        await flush();
        const { change } = saves.mock.calls[0][0].detail;
        expect([change.type, change.cover]).toEqual(['addCover', { teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '11:00' }]);
        expect(q(el, 'c-kvell-room-popup')).toBe(null);
        // The holder saves it and a message to Cara waits; the room is covered, so focus goes to the title.
        el.data = busy({ covers: [{ id: 'c1', ...change.cover }], messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft' }] });
        el.saved = { token: change.token, ok: true, error: null };
        await flush();
        // The cover saved is the frame's saved line's to say (D200, SHOW-291); This week says only the message waiting.
        expect(q(el, '[data-note="cover"]').textContent).toBe('A message to Cara Float is ready to send.');
        q(el, '.home-ways .kv-link').click();
        await flush();
        expect([q(el, '.title').textContent, q(el, '[data-note="cover"]').textContent]).toEqual(['To send', '']);
    });

    test('SHOW-70 a cover that did not save, or one removed in the sheet, is answered on Today too; elsewhere it is not said', async () => {
        mockWidth(true);
        const el = await render(busy({ covers: [{ id: 'c1', teacherId: 't-dov', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }] }));
        await flush();
        const saves = jest.fn();
        el.addEventListener('save', saves);
        await openSheet(el);
        q(el, 'c-kvell-room-popup').dispatchEvent(new CustomEvent('remove', { detail: { coverId: 'c1' } }));
        await flush();
        const removed = saves.mock.calls[0][0].detail.change;
        expect([removed.type, removed.id, q(el, 'c-kvell-room-popup')]).toEqual(['removeRecord', 'c1', null]);
        el.saved = { token: removed.token, ok: false, error: 'Salesforce did not answer' };
        await flush();
        expect(q(el, '[data-note="cover"]').textContent).toBe("Cover for Dov Test in Toddlers wasn't removed: Salesforce did not answer.");
        expect(q(el, '.home-ways')).toBe(null);
        await openSheet(el);
        placeIn(q(el, 'c-kvell-room-popup'), 't-cara');
        await flush();
        const added = saves.mock.calls[1][0].detail.change;
        go(el, 'rooms');
        await flush();
        el.saved = { token: added.token, ok: true, error: null };
        await flush();
        expect(q(el, '[data-note="cover"]').textContent).toBe('');
    });

    test('SHOW-70 SHOW-641 D236 at every width, for whichever day This week shows: wider than a phone the pop-up opens over This week, a dialog not a sheet, and closing stays there', async () => {
        mockWidth(false);
        const wide = await render();
        await flush();
        await openSheet(wide);
        const popup = q(wide, 'c-kvell-room-popup');
        expect([q(wide, 'c-kvell-heading').heading, popup?.sheet, popup.shadowRoot.querySelector('[role="dialog"]').getAttribute('aria-modal'), q(wide, '.main').inert]).toEqual(['This week', false, 'true', true]);
        // Placing someone saves the cover and closes the pop-up; the saved line says it (D200), This week the message waiting, with the way to To send.
        const saves = jest.fn();
        wide.addEventListener('save', saves);
        placeIn(popup, 't-cara');
        await flush();
        const { change } = saves.mock.calls[0][0].detail;
        wide.data = busy({ covers: [{ id: 'c1', ...change.cover }], messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft' }] });
        wide.saved = { token: change.token, ok: true, error: null };
        await flush();
        expect([q(wide, 'c-kvell-room-popup'), q(wide, 'c-kvell-heading').heading, q(wide, '[data-note="cover"]').textContent, q(wide, '.home-ways .kv-link')?.textContent]).toEqual([
            null,
            'This week',
            'A message to Cara Float is ready to send.',
            'Open in To send'
        ]);
        // Toddlers is no longer short: focus went to the rooms row's title.
        const home = q(wide, 'c-kvell-home');
        expect(home.shadowRoot.activeElement?.dataset.roomsTitle).toBe('');
        document.body.removeChild(wide);
        mockWidth(true);
        const phone = await render();
        await flush();
        q(phone, 'c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: TUESDAY, roomId: 'r-tod', start: '09:00', end: '11:00' } }));
        await flush();
        expect([q(phone, 'c-kvell-room-popup')?.sheet, q(phone, '.title').textContent]).toEqual([true, 'This week']);
    });

    test('SHOW-631 SHOW-70 SHOW-783 D236 D289 This week keeps the center\'s clock after a room\'s pop-up on another day: back on today, a gap already over stays put away', async () => {
        // 12:00 PM in the center: Ben's 9:00 to 11:00 gap is over.
        Date.now.mockReturnValue(Date.UTC(2026, 11, 7, 17, 0));
        mockWidth(false);
        const el = await render();
        await flush();
        const home = () => q(el, 'c-kvell-home').shadowRoot;
        const listed = () => [...home().querySelectorAll('.room')].map((r) => r.dataset.roomId);
        expect(listed()).not.toContain('r-tod');
        expect(home().querySelector('[data-note="over"]').textContent).toBe('Nothing left to cover today.');
        // Tuesday chosen, a room opened there (the frame's date moves to Tuesday) and closed.
        home().querySelector(`button.day[data-date="${TUESDAY}"]`).click();
        await flush();
        home().querySelector('.room[data-room-id="r-tod"]').click();
        await flush();
        q(el, 'c-kvell-room-popup').dispatchEvent(new CustomEvent('close'));
        await flush();
        // Tuesday has no clock: its short room is all there.
        expect(listed()).toContain('r-tod');
        // Monday again: still judged by the clock, so Toddlers' shortage is over and put away.
        home().querySelector(`button.day[data-date="${MONDAY}"]`).click();
        await flush();
        expect([listed().includes('r-tod'), home().querySelector('[data-note="calm"]'), home().querySelector('[data-note="over"]').textContent]).toEqual([false, null, 'Nothing left to cover today.']);
    });

    test('ACT-16 SHOW-70 D236 the saved line on This week goes once another day or week is chosen there', async () => {
        mockWidth(false);
        const el = await render();
        await flush();
        await openSheet(el);
        const saves = jest.fn();
        el.addEventListener('save', saves);
        placeIn(q(el, 'c-kvell-room-popup'), 't-cara');
        await flush();
        const { change } = saves.mock.calls[0][0].detail;
        el.data = busy({ covers: [{ id: 'c1', ...change.cover }], messages: [{ id: 'm1', teacherId: 't-cara', date: MONDAY, status: 'draft' }] });
        el.saved = { token: change.token, ok: true, error: null };
        await flush();
        expect(q(el, '[data-note="cover"]').textContent).toBe('A message to Cara Float is ready to send.');
        q(el, 'c-kvell-home').shadowRoot.querySelector(`button.day[data-date="${TUESDAY}"]`).click();
        await flush();
        expect([q(el, '[data-note="cover"]')?.textContent ?? '', !!q(el, '.home-ways')]).toEqual(['', false]);
    });
});

describe('Today\'s room pop-up on a phone, marking a room fine', () => {
    test('ACT-60 SHOW-70 "It\'s fine: fewer children" in the phone sheet saves the mark for that day and closes the sheet', async () => {
        mockWidth(true);
        const el = await render();
        await flush();
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' } }));
        await flush();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        const panel = q(el, 'c-kvell-room-popup');
        panel.shadowRoot.querySelector('[data-action="mark-fine"]').click();
        await flush();
        panel.shadowRoot.querySelector('[data-action="save-fine"]').click();
        await flush();
        expect(saved.mock.calls.map((c) => c[0].detail.change)).toEqual([{ type: 'saveRecord', kind: 'override', record: { roomId: 'r-tod', date: MONDAY, start: '09:00', end: '11:00', note: '' } }]);
        expect(q(el, 'c-kvell-room-popup')).toBe(null);
    });
});

describe('SHOW-65 D155 on a phone the menu\'s search narrows Rooms and Teachers; the box shown and the list always agree', () => {
    const roomRows = (el) => [...q(el, 'c-kvell-rooms').shadowRoot.querySelectorAll('[data-list="rooms"] button.kv-row')].map((r) => r.dataset.id);

    test('typed in the menu, the list is narrowed once the menu is closed; the menu opened again, with its new empty box, shows all', async () => {
        mockWidth(true);
        const el = await render();
        await flush();
        go(el, 'rooms');
        await flush();
        q(el, '[data-action="menu"]').click();
        await flush();
        q(el, 'c-kvell-search[data-search="menu"]').dispatchEvent(new CustomEvent('query', { detail: { text: 'pre' } }));
        q(el, '[data-action="close-menu"]').click();
        await flush();
        expect([q(el, 'c-kvell-rooms').query, roomRows(el)]).toEqual(['pre', ['r-pre']]);
        q(el, '[data-action="menu"]').click();
        await flush();
        expect([q(el, 'c-kvell-rooms').query, roomRows(el)]).toEqual(['', ['r-tod', 'r-pre']]);
    });

    test('crossing 900px or 600px empties the search, the box that takes its place being empty', async () => {
        mockWidth(false);
        const el = await render();
        await flush();
        go(el, 'teachers');
        await flush();
        q(el, '.toolbar c-kvell-search.search, c-kvell-heading').dispatchEvent(new CustomEvent('query', { detail: { text: 'ben' } }));
        await flush();
        expect(q(el, 'c-kvell-teachers').query).toBe('ben');
        phoneQuery.matches = true;
        phoneQuery.listeners.forEach((fn) => fn({ matches: true }));
        await flush();
        expect(q(el, 'c-kvell-teachers').query).toBe('');
        phoneQuery.matches = false;
        phoneQuery.listeners.forEach((fn) => fn({ matches: false }));
        await flush();
        expect(q(el, 'c-kvell-teachers').query).toBe('');
    });
});
