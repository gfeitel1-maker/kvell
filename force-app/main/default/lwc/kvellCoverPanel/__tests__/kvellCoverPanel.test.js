import { createElement } from 'lwc';
import KvellCoverPanel from 'c/kvellCoverPanel';
import { coverOptions } from 'c/coverageRules';
import { leadCenter as smallCenter, MONDAY } from '../../../../../../preview/testCenters';

function render(data, request, words) {
    const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
    el.request = request;
    el.options = coverOptions(data, MONDAY, request.roomId, request.start, request.end);
    el.rooms = data.rooms;
    el.words = words;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const factsOf = (el, id) => all(el, `.option[data-teacher-id="${id}"] .facts li`).map((li) => li.textContent);

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('assign cover panel', () => {
    const data = smallCenter({
        absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00', reason: 'PRIVATE-REASON' }]
    });
    const request = { roomId: 'r-pre', start: '09:00', end: '10:00' };

    test('R14 everyone active, alphabetically, nobody ranked or picked', () => {
        const el = render(data, request);
        expect(el.shadowRoot.querySelector('h2.kv-title').textContent).toBe('Assign cover: Pre-K, 9:00 AM to 10:00 AM');
        expect(all(el, '.option-name').map((n) => n.textContent)).toEqual(['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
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
        expect(effectsOf(render(data, request))).toEqual(['Choosing them fills nothing while they are absent']);
        expect(effectsOf(render(data, request, { absent: 'out' }))).toEqual(['Choosing them fills nothing while they are out']);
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
        expect(factsOf(el, 't-ben')).toEqual(['On rest, 9:00 AM to 9:30 AM', 'In Toddlers, 9:30 AM to 10:00 AM']);
        expect(factsOf(el, 't-ana')[0]).toBe('Prep, 9:00 AM to 9:30 AM');
        expect(factsOf(el, 't-cara')).toEqual(['Filling in Toddlers, 9:00 AM to 9:30 AM', 'On shift, not in a classroom, 9:30 AM to 10:00 AM']);
        expect(factsOf(el, 't-dov')).toEqual(['Double-booked, 9:00 AM to 10:00 AM']);
        // A word starting with a vowel takes "an".
        const area = render(busy, request, { room: 'area' });
        expect(factsOf(area, 't-cara')[1]).toBe('On shift, not in an area, 9:30 AM to 10:00 AM');
        const here = render(smallCenter(), { roomId: 'r-tod', start: '06:00', end: '07:30' });
        expect(factsOf(here, 't-ana')).toEqual(['Not scheduled, 6:00 AM to 7:00 AM', 'Already in this room, 7:00 AM to 7:30 AM']);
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
        el.shadowRoot.querySelector('.panel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        el.shadowRoot.querySelector('.panel').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        expect(closed).toHaveBeenCalledTimes(2);
    });

    test('SHOW-8 no teachers, no names, missing rooms: it still reads sensibly', () => {
        const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        el.options = [{ teacherId: 'x', name: '  ', facts: [{ status: 'inRoom', roomId: 'gone', start: '09:00', end: '10:00' }], effects: [] }];
        document.body.appendChild(el);
        expect(el.shadowRoot.querySelector('.option-name').textContent).toBe('(no name)');
        expect(factsOf(el, 'x')).toEqual(['In (no name), 9:00 AM to 10:00 AM']);
        expect(el.shadowRoot.querySelector('h2.kv-title').textContent).toBe('Assign cover: (no name), ');
        const none = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        none.options = null;
        document.body.appendChild(none);
        expect(none.shadowRoot.querySelector('p').textContent).toBe('No active teachers.');
    });
});

describe('SHOW-1 assign cover in the one visual system', () => {
    test('SHOW-32 a working surface opened in place (the grid widens to it), named, with Collapse, focus rings, and one small secondary Choose per teacher (D45)', () => {
        const el = render(smallCenter(), { roomId: 'r-pre', start: '09:00', end: '10:00' });
        const section = el.shadowRoot.querySelector('section');
        expect([section.className, section.getAttribute('role'), section.getAttribute('aria-label')]).toEqual(['panel kv-card kv-surface', 'region', 'Assign cover: Pre-K, 9:00 AM to 10:00 AM']);
        const close = el.shadowRoot.querySelector('[data-close]');
        expect([close.className, close.textContent]).toEqual(['kv-button kv-button_secondary kv-focus', 'Collapse']);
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
        expect(description(el, 't-dov')).toEqual(['Absent, 9:00 AM to 10:00 AM', 'Choosing them fills nothing while they are absent']);
        // No effects: only the facts, never a reference to nothing.
        expect(description(el, 't-cara')).toEqual(['On shift, not in a room, 9:00 AM to 10:00 AM']);
        expect(el.shadowRoot.querySelector('button[data-teacher-id="t-ana"]').getAttribute('aria-label')).toBe('Assign Ana Example');
    });

    test('each consequence is one calm line after the warning symbol: no hatched box, no symbol typed in the words (U5)', () => {
        const el = render(data, request);
        expect(new Set(all(el, '.effects').map((ul) => ul.className))).toEqual(new Set(['effects']));
        expect(new Set(all(el, '.effects li').map((li) => li.className))).toEqual(new Set(['kv-warning']));
        expect(el.shadowRoot.querySelector('.kv-alert')).toBeNull();
        expect(el.shadowRoot.textContent).not.toContain('⚠');
    });
});

describe('assign cover panel focus', () => {
    test('opens with focus on it, so Escape works straight away', () => {
        const el = render(smallCenter(), { roomId: 'r-pre', start: '09:00', end: '10:00' });
        expect(el.shadowRoot.activeElement).toBe(el.shadowRoot.querySelector('[data-close]'));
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
            expect(all(el, 'h3').map((h) => h.textContent)).toEqual(['Already covering here', 'Assign a teacher']);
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
        expect(el.shadowRoot.querySelector('h2').textContent).toBe('Who is subbing Pre-K, 9:00 AM to 10:00 AM');
        expect(el.shadowRoot.querySelector('h3')).toBeNull();
        expect(all(el, '.option[data-teacher-id]').length).toBe(0);
        expect(el.shadowRoot.querySelector('p.kv-muted')).toBeNull();
        el.covers = [];
        return flush()
            .then(() => {
                expect(el.shadowRoot.querySelector('p.kv-muted').textContent).toBe('Nobody is subbing here now.');
                el.covers = undefined;
                el.options = undefined;
                el.request = undefined;
                return flush();
            })
            .then(() => {
                expect(el.shadowRoot.querySelector('h2').textContent).toBe('Assign sub: (no name), ');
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
                expect(q('.option[data-cover-id="c1"] .kv-label').textContent).toBe('Remove this cover?');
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
});
