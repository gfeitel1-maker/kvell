import { createElement } from 'lwc';
import KvellCoverPanel from 'c/kvellCoverPanel';
import { coverOptions } from 'kvell-test/testRules';
import { leadCenter as smallCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage, mount } from 'kvell-test/testSupport';

function render(data, request, words) {
    return mount('c-kvell-cover-panel', KvellCoverPanel, { request, options: coverOptions(data, MONDAY, request.roomId, request.start, request.end), rooms: data.rooms, words });
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const factsOf = (el, id) => all(el, `.option[data-teacher-id="${id}"] .facts li`).map((li) => li.textContent);

afterEach(() => {
    clearPage();
});

describe('assign cover panel', () => {
    const data = smallCenter({
        absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00', reason: 'PRIVATE-REASON' }]
    });
    const request = { roomId: 'r-pre', start: '09:00', end: '10:00' };

    test('R14 SHOW-100 everyone active, grouped by the facts, alphabetically within each group, nobody ranked or picked', () => {
        const el = render(data, request);
        expect(el.shadowRoot.querySelector('h2.kv-panel-title').textContent).toBe('Pre-K');
        expect(el.shadowRoot.querySelector('.kv-panel-kind').textContent).toBe('Assign cover · 9:00 AM to 10:00 AM');
        expect(all(el, '.option-name').map((n) => n.textContent)).toEqual(['Cara Float', 'Ana Example', 'Ben Sample', 'Dov Test']);
        expect(all(el, '.option button').map((b) => b.textContent)).toEqual(['Assign', 'Assign', 'Assign', 'Assign']);
    });

    test('ACCESS-7 R14 plain facts and effects in words, and never an absence reason (D25, D36)', () => {
        const el = render(data, request);
        expect(factsOf(el, 't-cara')).toEqual(['On shift, not in a room, 9:00 AM to 10:00 AM']);
        expect(factsOf(el, 't-dov')).toEqual(['Absent, 9:00 AM to 10:00 AM']);
        expect(factsOf(el, 't-ana')).toEqual(['In Toddlers, 9:00 AM to 10:00 AM']);
        expect(all(el, '.option[data-teacher-id="t-ana"] .effects li').map((li) => li.textContent)).toEqual([
            'Toddlers would be 1 under, 9:00 AM to 10:00 AM',
            'Toddlers would have no lead, 9:00 AM to 10:00 AM'
        ]);
        expect(el.shadowRoot.querySelector('.option[data-teacher-id="t-cara"] .effects')).toBeNull();
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('SHOW-27 a teacher absent for the stretch is flagged: choosing them fills nothing, in the center\'s word', () => {
        const effectsOf = (el) => all(el, '.option[data-teacher-id="t-dov"] .effects li').map((li) => li.textContent);
        expect(effectsOf(render(data, request))).toEqual(["Absent then, so this won't count"]);
        expect(effectsOf(render(data, request, { absent: 'out' }))).toEqual(["Out then, so this won't count"]);
        expect(all(render(data, request), '.option[data-teacher-id="t-cara"] .effects li')).toEqual([]);
    });

    test('SHOW-2 every fact reads in the center\'s words', () => {
        const busy = smallCenter({
            usualBlocks: [
                ...smallCenter().usualBlocks,
                { id: 'k1', teacherId: 't-ben', kind: 'break', weekday: 1, start: '09:00', end: '09:30' },
                { id: 'k2', teacherId: 't-ana', kind: 'planning', weekday: 1, start: '09:00', end: '09:30' },
                { id: 'k3', teacherId: 't-dov', kind: 'room', roomId: 'r-tod', weekday: 1, start: '09:00', end: '10:00' }
            ],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '09:30' }]
        });
        const el = render(busy, request, { room: 'classroom', break: 'rest', covering: 'filling in', planning: 'prep' });
        expect(factsOf(el, 't-ben')).toEqual(['On rest 9:00 AM to 9:30 AM, then in Toddlers']);
        expect(factsOf(el, 't-ana')[0]).toBe('Prep 9:00 AM to 9:30 AM, then in Toddlers');
        expect(factsOf(el, 't-cara')).toEqual(['Filling in Toddlers 9:00 AM to 9:30 AM, then free']);
        expect(factsOf(el, 't-dov')).toEqual(['Double-booked, 9:00 AM to 10:00 AM']);
        // A word starting with a vowel takes "an".
        const area = render(smallCenter(), request, { room: 'area' });
        expect(factsOf(area, 't-cara')[0]).toBe('On shift, not in an area, 9:00 AM to 10:00 AM');
        const here = render(smallCenter(), { roomId: 'r-tod', start: '06:00', end: '07:30' });
        expect(factsOf(here, 't-ana')).toEqual(['Not scheduled 6:00 AM to 7:00 AM, then already in this room']);
    });

    test('ACT-5 SHOW-15 choosing a teacher, closing, or pressing Escape tells the screen around it', () => {
        const el = render(data, request);
        const chosen = jest.fn();
        const closed = jest.fn();
        el.addEventListener('choose', chosen);
        el.addEventListener('close', closed);
        el.shadowRoot.querySelector('button[aria-label="Assign Cara Float"]').click();
        expect(chosen.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara' });
        el.shadowRoot.querySelector('[data-close]').click();
        el.shadowRoot.querySelector('.assign-panel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        el.shadowRoot.querySelector('.assign-panel').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        expect(closed).toHaveBeenCalledTimes(2);
    });

    test('SHOW-8 no teachers, no names, missing rooms: it still reads sensibly', () => {
        const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        el.options = [{ teacherId: 'x', name: '  ', facts: [{ status: 'inRoom', roomId: 'gone', start: '09:00', end: '10:00' }], effects: [] }];
        document.body.appendChild(el);
        expect(el.shadowRoot.querySelector('.option-name').textContent).toBe('(no name)');
        expect(factsOf(el, 'x')).toEqual(['In (no name), 9:00 AM to 10:00 AM']);
        expect([el.shadowRoot.querySelector('h2').textContent, el.shadowRoot.querySelector('.kv-panel-kind').textContent]).toEqual(['(no name)', 'Assign cover']);
        const none = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        none.options = null;
        document.body.appendChild(none);
        expect(none.shadowRoot.querySelector('.body p.kv-empty').textContent).toBe('No active teachers.');
    });
});

describe('SHOW-1 assign cover in the one visual system', () => {
    test('SHOW-32 a working surface opened in place (the grid widens to it), named, with Close, focus rings, and one small secondary Choose per teacher (D45)', () => {
        const el = render(smallCenter(), { roomId: 'r-pre', start: '09:00', end: '10:00' });
        const section = el.shadowRoot.querySelector('section');
        expect([section.className, section.getAttribute('role'), section.getAttribute('aria-label')]).toEqual(['assign-panel kv-card kv-surface', 'region', 'Assign cover: Pre-K, 9:00 AM to 10:00 AM']);
        const close = el.shadowRoot.querySelector('[data-close]');
        // Small and outlined, saying Close as every panel does (D180).
        expect([close.className, close.textContent, close.querySelector('svg')]).toEqual(['kv-button kv-button_secondary kv-button_small kv-focus kv-panel-close kv-panel-close_always', 'Close', null]);
        // The shared panel head (SHOW-80): no local copy of it.
        expect(el.shadowRoot.querySelector('header').className).toBe('top kv-panel-head');
        const choose = [...el.shadowRoot.querySelectorAll('.option button')];
        expect([...new Set(choose.map((b) => b.className))]).toEqual(['kv-button kv-button_secondary kv-button_small kv-focus']);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCoverPanel.css'), 'utf8');
        // Its spacing and type are the shared rhythm's steps, never raw sizes (D68).
        expect(css).not.toMatch(/(padding|gap|margin|margin-bottom|font-size): [0-9.]+(px|rem)/);
        expect(css).not.toMatch(/panel-title/);
    });
});

describe('ACT-19 each Assign button carries its teacher\'s facts and effects for a screen reader', () => {
    const data = smallCenter({
        absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }]
    });
    const request = { roomId: 'r-pre', start: '09:00', end: '10:00' };
    // What a screen reader reads after the button's name: the text of each element it points at.
    const description = (el, teacherId) => {
        const button = el.shadowRoot.querySelector(`button[data-teacher-id="${teacherId}"]`);
        return button
            .getAttribute('aria-describedby')
            .split(' ')
            .map((id) => {
                const target = el.shadowRoot.querySelector(`[id="${id}"]`);
                return target.closest('.option').dataset.teacherId === teacherId ? target.textContent : `WRONG ROW ${id}`;
            });
    };

    test('the button is described by where the teacher is and what choosing them would do', () => {
        const el = render(data, request);
        expect(description(el, 't-ana')).toEqual(['In Toddlers, 9:00 AM to 10:00 AM', 'Toddlers would be 1 under, 9:00 AM to 10:00 AMToddlers would have no lead, 9:00 AM to 10:00 AM']);
        expect(description(el, 't-dov')).toEqual(['Absent, 9:00 AM to 10:00 AM', "Absent then, so this won't count"]);
        // No effects: only the facts, never a reference to nothing.
        expect(description(el, 't-cara')).toEqual(['On shift, not in a room, 9:00 AM to 10:00 AM']);
        expect(el.shadowRoot.querySelector('button[data-teacher-id="t-ana"]').getAttribute('aria-label')).toBe('Assign Ana Example');
    });

    test('each consequence is a problem tag with the drawn icon: no hatched box, no symbol typed in the words (U2, U5)', () => {
        const el = render(data, request);
        expect(new Set(all(el, '.effects').map((ul) => ul.className))).toEqual(new Set(['effects']));
        const tags = all(el, '.effects li');
        expect(new Set(tags.map((li) => li.className))).toEqual(new Set(['effect']));
        expect(tags.every((li) => li.querySelector('svg.icon').getAttribute('aria-hidden') === 'true')).toBe(true);
        // The times sit apart, so they never wrap in the middle; a warning with no times has none.
        expect(all(el, '.option[data-teacher-id="t-ana"] .effect .when').map((w) => w.textContent)).toEqual(['9:00 AM to 10:00 AM', '9:00 AM to 10:00 AM']);
        expect(el.shadowRoot.querySelector('.option[data-teacher-id="t-dov"] .effect .when')).toBeNull();
        expect(el.shadowRoot.querySelector('.kv-alert')).toBeNull();
        expect(el.shadowRoot.textContent).not.toContain('⚠');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCoverPanel.css'), 'utf8');
        // The small radius, so a tag that wraps to two lines isn't a lumpy capsule (U4).
        expect(css).toMatch(/\.effect \{[^}]*border-radius: var\(--kv-radius-small\);\s*background: var\(--kv-blue-50\);\s*color: var\(--kv-blue-deep\);/);
    });
});

describe('assign cover panel focus', () => {
    test('SHOW-32 opens with focus on Find, so typing and Escape work straight away; with nobody to choose, on Close', () => {
        const el = render(smallCenter(), { roomId: 'r-pre', start: '09:00', end: '10:00' });
        expect(el.shadowRoot.activeElement).toBe(el.shadowRoot.querySelector('[data-find]'));
        const covers = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        covers.request = { roomId: 'r-pre', start: '09:00', end: '10:00', assign: false };
        covers.covers = [{ id: 'c1', name: 'Cara Float', start: '09:00', end: '09:30' }];
        document.body.appendChild(covers);
        expect(covers.shadowRoot.activeElement).toBe(covers.shadowRoot.querySelector('[data-close]'));
    });

    // Opened in place, the panel can first render before the grid has drawn its slot, where nothing can
    // take focus: its first try fails (by mouse or by keyboard, the stretch's button is then drawn anew).
    // Where focus is, in words (an element in a failed expect can't be reported between Jest's workers).
    const focusIn = (el) => {
        const a = el.shadowRoot.activeElement;
        return a ? (a.hasAttribute('data-find') ? 'Find' : a.hasAttribute('data-close') ? 'Close' : a.tagName) : 'nothing in the panel';
    };
    const page = (away) => (document.activeElement === document.body ? 'the page itself' : document.activeElement === away ? 'elsewhere' : document.activeElement?.tagName);
    const tick = () => Promise.resolve();

    /** A panel whose first `fail` tries to take focus can't land; `laidOut()` is the grid giving its list a size. */
    function openedBeforeItsPlace(fail = 1) {
        const watched = [];
        global.ResizeObserver = class {
            constructor(callback) {
                this.callback = callback;
            }
            observe() {
                watched.push(this.callback);
            }
            unobserve() {}
            disconnect() {}
        };
        const real = HTMLElement.prototype.focus;
        let failing = fail;
        const focus = jest.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (...args) {
            if (this.hasAttribute('data-find') && failing > 0) {
                failing -= 1;
                return;
            }
            real.apply(this, args);
        });
        const el = render(smallCenter(), { roomId: 'r-pre', start: '09:00', end: '10:00' });
        return { el, laidOut: () => watched.at(-1)(), focus, failNext: () => (failing = 1) };
    }
    afterEach(() => {
        jest.restoreAllMocks();
        delete global.ResizeObserver;
    });

    test('SHOW-32 when the opening\'s try can\'t land, Find takes focus once the grid lays the panel out', () => {
        const { el, laidOut } = openedBeforeItsPlace();
        expect([focusIn(el), page()]).toEqual(['nothing in the panel', 'the page itself']);
        laidOut();
        expect(focusIn(el)).toBe('Find');
        // Once it has landed, never again: moved elsewhere, it stays there.
        el.shadowRoot.querySelector('[data-close]').focus();
        laidOut();
        expect(focusIn(el)).toBe('Close');
    });

    test('SHOW-32 only the one try once laid out: focus elsewhere then (the screen\'s title, say) stays, and a later click on blank space, render or size never pulls it into Find', async () => {
        const away = document.createElement('button');
        document.body.appendChild(away);
        try {
            const { el, laidOut } = openedBeforeItsPlace();
            away.focus();
            laidOut();
            expect([page(away), focusIn(el)]).toEqual(['elsewhere', 'nothing in the panel']);
            // A click on blank space: focus on the page itself. Then the panel draws again (a reload) and is resized.
            away.blur();
            el.words = { ...(el.words ?? {}) };
            await tick();
            laidOut();
            expect([page(away), focusIn(el)]).toEqual(['the page itself', 'nothing in the panel']);
        } finally {
            away.remove();
        }
    });

    test('SHOW-32 the one try once laid out is over, landed or not: a later size never takes focus', async () => {
        const { el, laidOut } = openedBeforeItsPlace(2);
        laidOut();
        expect([focusIn(el), page()]).toEqual(['nothing in the panel', 'the page itself']);
        el.words = { ...(el.words ?? {}) };
        await tick();
        laidOut();
        expect(focusIn(el)).toBe('nothing in the panel');
    });

    test('SHOW-32 its opening ends by telling the frame whether focus landed: at once when it does, after the one try at layout when it doesn\'t', () => {
        const heard = [];
        const real = EventTarget.prototype.dispatchEvent;
        jest.spyOn(EventTarget.prototype, 'dispatchEvent').mockImplementation(function (event) {
            if (event.type === 'opened') heard.push(event.detail.landed);
            return real.call(this, event);
        });
        const landing = openedBeforeItsPlace(0);
        expect(heard).toEqual([true]);
        landing.laidOut();
        heard.length = 0;
        const missing = openedBeforeItsPlace(2);
        expect(heard).toEqual([]);
        missing.laidOut();
        missing.laidOut();
        expect(heard).toEqual([false]);
    });

    test('SHOW-32 when the frame says it may not take focus, its opening ends without trying, and says so', () => {
        const heard = [];
        const real = EventTarget.prototype.dispatchEvent;
        jest.spyOn(EventTarget.prototype, 'dispatchEvent').mockImplementation(function (event) {
            if (event.type === 'opened') heard.push(event.detail.landed);
            return real.call(this, event);
        });
        const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        Object.assign(el, { request: { roomId: 'r-pre', start: '09:00', end: '10:00' }, mayTakeFocus: () => false });
        document.body.appendChild(el);
        expect([focusIn(el), heard]).toEqual(['nothing in the panel', [false]]);
    });

    test('SHOW-32 another stretch chosen while it is open is a new opening: Find takes focus for it', async () => {
        const { el, laidOut, failNext } = openedBeforeItsPlace(0);
        expect(focusIn(el)).toBe('Find');
        el.shadowRoot.activeElement.blur();
        // The same panel, kept; the new stretch's try can't land at once either, so the grid's new layout is heard.
        failNext();
        el.request = { roomId: 'r-pre', start: '10:00', end: '11:00' };
        await tick();
        expect(focusIn(el)).toBe('nothing in the panel');
        laidOut();
        expect(focusIn(el)).toBe('Find');
    });

});

describe('ACT-18 who is covering, and removing a cover', () => {
    const data = smallCenter();
    const covers = [{ id: 'c1', name: 'Cara Float', start: '09:00', end: '09:30' }, { id: 'c2', name: '  ', start: '09:15', end: '10:00' }];
    const flush = () => Promise.resolve();

    test('Assign cover lists who is already covering above the teachers to choose from', () => {
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' });
        el.covers = covers;
        return flush().then(() => {
            // Find a teacher is the teachers' only label, set apart from who is covering (U4).
            expect(all(el, 'h3.section-head').map((h) => h.textContent)).toEqual(['Already covering here']);
            expect([el.shadowRoot.querySelector('.find').className, el.shadowRoot.querySelector('.find > span').textContent]).toEqual(['find kv-field find_after', 'Find a teacher']);
            const coverRows = all(el, '.option[data-cover-id]');
            expect(coverRows.map((r) => r.querySelector('.option-name').textContent)).toEqual(['Cara Float', '(no name)']);
            expect(coverRows[0].querySelector('.facts li').textContent).toBe('9:00 AM to 9:30 AM');
            expect(coverRows[0].querySelector('button').getAttribute('aria-label')).toBe("Remove Cara Float's cover, 9:00 AM to 9:30 AM");
            expect(all(el, '.option[data-teacher-id]').length).toBe(4);
        });
    });

    test('a stretch chosen for its covers shows only who is covering, in the center\'s words', () => {
        const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        el.request = { roomId: 'r-pre', start: '09:00', end: '10:00', assign: false };
        el.covers = covers;
        el.rooms = data.rooms;
        el.words = { covering: 'subbing', cover: 'sub' };
        document.body.appendChild(el);
        expect([el.shadowRoot.querySelector('h2').textContent, el.shadowRoot.querySelector('.kv-panel-kind').textContent]).toEqual(['Pre-K', 'Who is subbing · 9:00 AM to 10:00 AM']);
        expect(el.shadowRoot.querySelector('section').getAttribute('aria-label')).toBe('Who is subbing Pre-K, 9:00 AM to 10:00 AM');
        expect(el.shadowRoot.querySelector('[data-find], [data-summary]')).toBeNull();
        expect(el.shadowRoot.querySelector('h3')).toBeNull();
        expect(all(el, '.option[data-teacher-id]').length).toBe(0);
        expect(el.shadowRoot.querySelector('p.kv-empty')).toBeNull();
        el.covers = [];
        return flush()
            .then(() => {
                expect(el.shadowRoot.querySelector('p.kv-empty').textContent).toBe('Nobody is subbing here now.');
                el.covers = undefined;
                el.options = undefined;
                el.request = undefined;
                return flush();
            })
            .then(() => {
                expect([el.shadowRoot.querySelector('h2').textContent, el.shadowRoot.querySelector('.kv-panel-kind').textContent]).toEqual(['(no name)', 'Assign sub']);
            });
    });

    test('Remove asks first in its row; Keep and Escape send nothing; Remove sends the cover', () => {
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' });
        el.covers = covers;
        const removed = jest.fn();
        const closed = jest.fn();
        el.addEventListener('remove', removed);
        el.addEventListener('close', closed);
        const q = (s) => el.shadowRoot.querySelector(s);
        return flush()
            .then(() => {
                q('[data-action="ask-remove"][data-cover-id="c1"]').click();
                return flush();
            })
            .then(() => {
                expect(q('.option[data-cover-id="c1"] .kv-ask p').textContent).toBe('Remove this cover?');
                expect(el.shadowRoot.activeElement).toBe(q('[data-action="remove"][data-cover-id="c1"]'));
                q('[data-action="keep"]').click();
                return flush();
            })
            .then(() => {
                expect(q('[data-action="remove"]')).toBeNull();
                expect(el.shadowRoot.activeElement).toBe(q('[data-action="ask-remove"][data-cover-id="c1"]'));
                q('[data-action="ask-remove"][data-cover-id="c2"]').click();
                return flush();
            })
            .then(() => {
                q('section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                return flush();
            })
            .then(() => {
                expect(q('[data-action="remove"]')).toBeNull();
                expect(closed).not.toHaveBeenCalled();
                expect(removed).not.toHaveBeenCalled();
                q('[data-action="ask-remove"][data-cover-id="c2"]').click();
                return flush();
            })
            .then(() => {
                q('[data-action="remove"][data-cover-id="c2"]').click();
                expect(removed.mock.calls.map((c) => c[0].detail)).toEqual([{ coverId: 'c2' }]);
                return flush();
            })
            .then(() => {
                expect(q('[data-action="remove"]')).toBeNull();
                q('section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                expect(closed).toHaveBeenCalledTimes(1);
            });
    });

    // Rust-plan follow-up 16: the question held focus, and a reload took its cover away.
    test('SHOW-24 focus moved out of Assign cover on purpose (a click on the page) is never pulled back by a later reload', async () => {
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' });
        el.covers = covers;
        const q = (s) => el.shadowRoot.querySelector(s);
        await flush();
        q('[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        expect(el.shadowRoot.activeElement === q('[data-action="remove"][data-cover-id="c1"]')).toBe(true);
        // A click on blank page: focus moves to the page, the window keeping it (jsdom's hasFocus says no).
        const focusedDoc = jest.spyOn(document, 'hasFocus').mockReturnValue(true);
        q('[data-action="remove"][data-cover-id="c1"]').blur();
        await new Promise((r) => setTimeout(r, 0));
        focusedDoc.mockRestore();
        el.covers = covers.filter((c) => c.id !== 'c1'); // then removed elsewhere, and read again
        await flush();
        await flush();
        expect([el.shadowRoot.activeElement === null, document.activeElement === document.body]).toEqual([true, true]);
    });

    test('SHOW-24 another window or tab chosen keeps what had focus, so a reload that takes it away still leaves focus in Assign cover', async () => {
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' });
        el.covers = covers;
        const q = (s) => el.shadowRoot.querySelector(s);
        await flush();
        q('[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        const remove = q('[data-action="remove"][data-cover-id="c1"]');
        // As a browser does when the window loses focus: focusout, the element still focused, the document not.
        const focusedDoc = jest.spyOn(document, 'hasFocus').mockReturnValue(false);
        remove.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
        await new Promise((r) => setTimeout(r, 0));
        focusedDoc.mockRestore();
        el.covers = covers.filter((c) => c.id !== 'c1'); // removed elsewhere while away, then read again
        await flush();
        await flush();
        const on = el.shadowRoot.activeElement;
        expect([on === null, on === q('[data-find]') || on === q('[data-close]')]).toEqual([false, true]);
    });

    test('SHOW-24 the admin\'s own Remove, whose button is drawn away, leaves focus on Find, else Close', async () => {
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' });
        el.covers = covers;
        const q = (s) => el.shadowRoot.querySelector(s);
        await flush();
        q('[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        const remove = q('[data-action="remove"][data-cover-id="c1"]');
        remove.focus();
        remove.click();
        await flush();
        await flush();
        const on = el.shadowRoot.activeElement;
        expect([on === null, on === q('[data-find]') || on === q('[data-close]')]).toEqual([false, true]);
    });

    test('SHOW-24 a Remove question holding focus, taken away by a reload, leaves focus in Assign cover, so Escape still works', async () => {
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' });
        el.covers = covers;
        const closed = jest.fn();
        el.addEventListener('close', closed);
        const q = (s) => el.shadowRoot.querySelector(s);
        await flush();
        q('[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        expect(el.shadowRoot.activeElement === q('[data-action="remove"][data-cover-id="c1"]')).toBe(true);
        el.covers = covers.filter((c) => c.id !== 'c1'); // removed in another window, then read again
        await flush();
        await flush();
        const on = el.shadowRoot.activeElement;
        expect([on === null, on === q('[data-find]') || on === q('[data-close]')]).toEqual([false, true]);
        on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(closed).toHaveBeenCalledTimes(1);
    });
});

describe('SHOW-32 Assign cover as in the approved Option B (D80, U2)', () => {
    const data = smallCenter();
    const request = { roomId: 'r-pre', start: '09:00', end: '10:00' };
    const flush = () => Promise.resolve();

    test('a line says where the stretch stands, in the center\'s words', () => {
        const el = render(data, request, { teacher: 'educator', teachers: 'educators' });
        const summary = () => el.shadowRoot.querySelector('[data-summary]');
        expect(summary()).toBeNull();
        el.staffing = { have: 1, need: 2 };
        return flush()
            .then(() => {
                expect(summary().textContent).toBe('1 of 2 educators');
                el.staffing = { have: 0, need: 2 };
                return flush();
            })
            .then(() => {
                expect(summary().textContent).toBe('0 of 2 educators');
                el.staffing = { have: 2, need: 2 };
                return flush();
            })
            .then(() => {
                expect(summary().textContent).toBe('2 of 2 educators');
                el.staffing = { have: 0, need: 1 };
                return flush();
            })
            .then(() => {
                expect(summary().textContent).toBe('0 of 1 educator');
                el.staffing = { have: 1, need: null };
                return flush();
            })
            .then(() => {
                expect(summary()).toBeNull();
            });
    });

    test('Find narrows the teachers by name as the admin types, across every group, and says how many are shown', () => {
        const el = render(data, request);
        const find = el.shadowRoot.querySelector('[data-find]');
        const names = () => all(el, '.option-name').map((n) => n.textContent);
        const shown = () => el.shadowRoot.querySelector('.shown').textContent;
        expect([find.closest('label').textContent.trim(), find.type, shown()]).toEqual(['Find a teacher', 'search', '']);
        expect(el.shadowRoot.querySelector('.shown').getAttribute('role')).toBe('status');
        find.value = ' a ';
        find.dispatchEvent(new CustomEvent('input'));
        return flush()
            .then(() => {
                expect([names(), shown()]).toEqual([['Cara Float', 'Ana Example', 'Ben Sample'], '3 teachers shown']);
                find.value = 'DOV';
                find.dispatchEvent(new CustomEvent('input'));
                return flush();
            })
            .then(() => {
                expect([names(), shown()]).toEqual([['Dov Test'], '1 teacher shown']);
                find.value = 'zz';
                find.dispatchEvent(new CustomEvent('input'));
                return flush();
            })
            .then(() => {
                expect([names(), shown(), el.shadowRoot.querySelector('.no-match').textContent]).toEqual([[], '0 teachers shown', 'No teachers match.']);
            });
    });

    test('SHOW-32 the fade shows from the start once the grid gives the panel its height (U4)', async () => {
        const watched = [];
        const disconnect = jest.fn();
        global.ResizeObserver = class {
            constructor(callback) {
                this.callback = callback;
            }
            observe(node) {
                watched.push({ node, callback: this.callback });
            }
            disconnect() {
                disconnect();
            }
        };
        try {
            const el = render(data, request);
            const body = el.shadowRoot.querySelector('.body');
            const panel = el.shadowRoot.querySelector('section');
            expect([watched.length, watched[0].node, panel.className]).toEqual([1, body, 'assign-panel kv-card kv-surface']);
            // Laid out beside the stretch after its first render: the list's box changes size.
            Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
            Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 400 });
            watched[0].callback();
            await flush();
            expect([panel.className, watched.length]).toEqual(['assign-panel kv-card kv-surface assign-panel_more', 1]);
            document.body.removeChild(el);
            expect(disconnect).toHaveBeenCalledTimes(1);
        } finally {
            delete global.ResizeObserver;
        }
    });

    test('a fade at the bottom while more of the list lies below', () => {
        const el = render(data, request);
        const body = el.shadowRoot.querySelector('.body');
        const panel = el.shadowRoot.querySelector('section');
        expect(panel.className).toBe('assign-panel kv-card kv-surface');
        Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
        Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 400 });
        body.dispatchEvent(new CustomEvent('scroll'));
        return flush()
            .then(() => {
                expect(panel.className).toBe('assign-panel kv-card kv-surface assign-panel_more');
                body.scrollTop = 300;
                body.dispatchEvent(new CustomEvent('scroll'));
                return flush();
            })
            .then(() => {
                expect(panel.className).toBe('assign-panel kv-card kv-surface');
            });
    });
});

describe('ACT-77 a stand-in\'s cover in Assign cover (D163)', () => {
    test('ACT-77 it offers Take out, named for whose place it is, asks first, then sends remove for it', async () => {
        const el = render(smallCenter(), { roomId: 'r-pre', start: '09:00', end: '10:00', assign: false });
        el.covers = [{ id: 's1', name: 'Cara Float', start: '07:00', end: '12:00', standIn: 'Ana Example' }, { id: 'c2', name: 'Dov Test', start: '09:00', end: '10:00' }];
        const removed = jest.fn();
        el.addEventListener('remove', removed);
        await Promise.resolve();
        const asks = all(el, '[data-action="ask-remove"]');
        expect(asks.map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
            ['Take out', 'Take Cara Float out of Ana Example\'s place'],
            ['Remove', 'Remove Dov Test\'s cover, 9:00 AM to 10:00 AM']
        ]);
        asks[0].click();
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.option[data-cover-id="s1"] .kv-ask p').textContent).toBe('Take Cara Float out of Ana Example\'s place?');
        el.shadowRoot.querySelector('[data-action="remove"]').click();
        expect(removed.mock.calls[0][0].detail).toEqual({ coverId: 's1' });
    });

    test('SHOW-166 the stand-in\'s row says whose place they are in; asking, the question has its own line and the two buttons stay together', async () => {
        const el = render(smallCenter(), { roomId: 'r-pre', start: '09:00', end: '10:00', assign: false });
        el.covers = [{ id: 's1', name: 'Cara Float', start: '07:00', end: '12:00', standIn: 'Ana Example' }, { id: 'c2', name: 'Dov Test', start: '09:00', end: '10:00' }];
        await Promise.resolve();
        const facts = (id) => [...el.shadowRoot.querySelectorAll(`.option[data-cover-id="${id}"] .facts li`)].map((li) => li.textContent);
        expect([facts('s1'), facts('c2')]).toEqual([['In Ana Example\'s place', '7:00 AM to 12:00 PM'], ['9:00 AM to 10:00 AM']]);
        const actions = () => el.shadowRoot.querySelector('.option[data-cover-id="s1"] .option-actions');
        expect(actions().dataset.asking).toBe('false');
        actions().querySelector('[data-action="ask-remove"]').click();
        await Promise.resolve();
        expect([actions().dataset.asking, actions().querySelector('.kv-ask > p').textContent, [...actions().querySelectorAll('button')].map((b) => b.textContent)])
            .toEqual(['true', 'Take Cara Float out of Ana Example\'s place?', ['Take out', 'Keep']]);
    });
});
