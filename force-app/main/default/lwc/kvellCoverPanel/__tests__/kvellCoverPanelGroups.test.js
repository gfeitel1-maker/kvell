import { createElement } from 'lwc';
import KvellCoverPanel from 'c/kvellCoverPanel';
import { coverOptions } from 'c/coverageRules';
import { groupOf, groupOptions, kindOf, GROUP_ORDER } from '../coverGroups';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// Invented people and rooms only.
const ROOMS = [
    { id: 'r-pre', name: 'Pre-K' },
    { id: 'r-three', name: 'Threes 2' },
    { id: 'r-tod', name: 'Toddlers 5' }
];
const fact = (status, start, end, roomId) => ({ status, start, end, ...(roomId ? { roomId } : {}) });
const option = (teacherId, name, facts, effects = []) => ({ teacherId, name, facts, effects });

// One teacher for every kind of fact, plus partial fits, given out of order to show the panel sorts.
const OPTIONS = [
    option('t-zed', 'Zed Free', [fact('onShift', '10:45', '11:15')]),
    option('t-amy', 'Amy Free', [fact('onShift', '10:45', '11:15')]),
    option('t-bea', 'Bea Break', [fact('break', '10:45', '11:15')]),
    option('t-pat', 'Pat Plan', [fact('planning', '10:45', '11:15')]),
    option('t-ida', 'Ida Room', [fact('inRoom', '10:45', '11:15', 'r-tod')], [{ roomId: 'r-tod', kind: 'under', short: 1, start: '10:45', end: '11:15' }]),
    option('t-cal', 'Cal Covering', [fact('covering', '10:45', '11:15', 'r-three')]),
    option('t-dee', 'Dee Double', [fact('doubleBooked', '10:45', '11:15')]),
    option('t-fay', 'Fay Partial', [fact('onShift', '10:45', '11:00'), fact('inRoom', '11:00', '11:15', 'r-three')]),
    option('t-sub', 'Sub Stitute', [fact('notScheduled', '10:45', '11:15')]),
    option('t-lea', 'Lea Leaving', [fact('onShift', '10:45', '11:00'), fact('notScheduled', '11:00', '11:15')]),
    option('t-hal', 'Hal Here', [fact('inThisRoom', '10:45', '11:15')]),
    option('t-abe', 'Abe Absent', [fact('absent', '10:45', '11:15')]),
    option('t-ari', 'Ari Arriving', [fact('absent', '10:45', '11:00'), fact('onShift', '11:00', '11:15')]),
    option('t-ron', 'Ron Resting', [fact('onShift', '10:45', '10:55'), fact('break', '10:55', '11:05'), fact('planning', '11:05', '11:15')])
];

function render(options = OPTIONS, words) {
    const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
    el.request = { roomId: 'r-pre', start: '10:45', end: '11:15' };
    el.options = options;
    el.rooms = ROOMS;
    el.words = words;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const groupNames = (el) => all(el, '.group').map((g) => [g.querySelector('h3').textContent, [...g.querySelectorAll('.option-name')].map((n) => n.textContent)]);
const factsOf = (el, id) => all(el, `.option[data-teacher-id="${id}"] .facts li`).map((li) => li.textContent);
const flush = () => Promise.resolve();

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-100 Assign cover groups teachers by the facts for the stretch (D98)', () => {
    test('SHOW-100 the groups in order, each headed with its count, alphabetical within, absent last', () => {
        const el = render();
        expect(groupNames(el)).toEqual([
            ['Free then · 2', ['Amy Free', 'Zed Free']],
            ['On a break or planning time then · 3', ['Bea Break', 'Pat Plan', 'Ron Resting']],
            ['In another room then · 4', ['Cal Covering', 'Dee Double', 'Fay Partial', 'Ida Room']],
            ['Not scheduled then · 2', ['Lea Leaving', 'Sub Stitute']],
            ['Already in this room then · 1', ['Hal Here']],
            ['Absent then · 2', ['Abe Absent', 'Ari Arriving']]
        ]);
        // Nobody hidden: every teacher given is listed once.
        expect(all(el, '.option[data-teacher-id]').length).toBe(OPTIONS.length);
        // The effect line and the lost-break line stay on their rows.
        expect(all(el, '.option[data-teacher-id="t-ida"] .effects li').map((li) => li.textContent)).toEqual(['Toddlers 5 would be 1 under, 10:45 AM to 11:15 AM']);
        expect(all(el, '.option[data-teacher-id="t-bea"] .lost li').map((li) => li.textContent)).toEqual(['Their break, 10:45 AM to 11:15 AM, would be lost']);
    });

    test('SHOW-100 each group is a list named for a screen reader by its name and count', () => {
        const el = render();
        const groups = all(el, '.group');
        const named = groups.map((g) => {
            const list = g.querySelector('ul.options');
            const heading = el.shadowRoot.querySelector(`[id="${list.getAttribute('aria-labelledby')}"]`);
            return [heading.tagName, heading.getAttribute('aria-label'), g.dataset.group];
        });
        expect(named).toEqual([
            ['H3', 'Free then, 2 teachers', 'free'],
            ['H3', 'On a break or planning time then, 3 teachers', 'away'],
            ['H3', 'In another room then, 4 teachers', 'elsewhere'],
            ['H3', 'Not scheduled then, 2 teachers', 'off'],
            ['H3', 'Already in this room then, 1 teacher', 'here'],
            ['H3', 'Absent then, 2 teachers', 'absent']
        ]);
        // The shared group head (SHOW-80), its title the shared card-title size.
        expect(new Set(groups.map((g) => g.querySelector('h3').parentElement.className))).toEqual(new Set(['kv-group-head']));
        expect(new Set(groups.map((g) => g.querySelector('h3').className))).toEqual(new Set(['kv-title']));
    });

    test('SHOW-100 SHOW-2 the headings read in the center\'s words', () => {
        const el = render(OPTIONS, { room: 'classroom', break: 'rest', planning: 'prep', absent: 'out', teacher: 'staffer', teachers: 'staff' });
        expect(groupNames(el).map(([h]) => h)).toEqual([
            'Free then · 2',
            'On a rest or prep then · 3',
            'In another classroom then · 4',
            'Not scheduled then · 2',
            'Already in this classroom then · 1',
            'Out then · 2'
        ]);
        expect(all(el, '.group h3')[4].getAttribute('aria-label')).toBe('Already in this classroom then, 1 staffer');
        expect(all(el, '.group h3')[0].getAttribute('aria-label')).toBe('Free then, 2 staff');
    });

    test('SHOW-100 R14 a real day from the coverage rules: free first, the absent teacher last', () => {
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] });
        const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
        el.request = { roomId: 'r-pre', start: '09:00', end: '10:00' };
        el.options = coverOptions(data, MONDAY, 'r-pre', '09:00', '10:00');
        el.rooms = data.rooms;
        document.body.appendChild(el);
        const heads = groupNames(el).map(([h]) => h);
        expect(heads[0]).toBe('Free then · 1');
        expect(heads.at(-1)).toBe('Absent then · 1');
        expect(groupNames(el).at(-1)[1]).toEqual(['Dov Test']);
    });
});

describe('SHOW-101 partial fits', () => {
    test('SHOW-101 a partial fit goes in the first group any part of the stretch has, never under Free then', () => {
        const el = render();
        const groupOfRow = (id) => el.shadowRoot.querySelector(`.option[data-teacher-id="${id}"]`).closest('.group').dataset.group;
        expect(['t-fay', 't-lea', 't-ari', 't-ron'].map(groupOfRow)).toEqual(['elsewhere', 'off', 'absent', 'away']);
    });

    test('SHOW-101 its row says each part on one line, each with its times but the last', () => {
        const el = render();
        expect(factsOf(el, 't-fay')).toEqual(['Free 10:45 AM to 11:00 AM, then in Threes 2']);
        expect(factsOf(el, 't-lea')).toEqual(['Free 10:45 AM to 11:00 AM, then not scheduled']);
        expect(factsOf(el, 't-ari')).toEqual(['Absent 10:45 AM to 11:00 AM, then free']);
        expect(factsOf(el, 't-ron')).toEqual(['Free 10:45 AM to 10:55 AM, then on break 10:55 AM to 11:05 AM, then planning time']);
        // Whole-stretch rows keep their facts as before.
        expect(factsOf(el, 't-amy')).toEqual(['On shift, not in a room, 10:45 AM to 11:15 AM']);
        // A screen reader hears the same line with the Assign button (ACT-19).
        const button = el.shadowRoot.querySelector('button[data-teacher-id="t-fay"]');
        expect(el.shadowRoot.querySelector(`[id="${button.getAttribute('aria-describedby')}"]`).textContent).toBe('Free 10:45 AM to 11:00 AM, then in Threes 2');
    });

    test('SHOW-101 SHOW-2 every kind of part reads in the center\'s words', () => {
        const parts = [
            fact('inThisRoom', '10:45', '10:50'),
            fact('covering', '10:50', '10:55', 'r-tod'),
            fact('doubleBooked', '10:55', '11:00'),
            fact('notScheduled', '11:00', '11:05'),
            fact('absent', '11:05', '11:10'),
            fact('inRoom', '11:10', '11:15', 'gone')
        ];
        const el = render([option('t-mix', 'Mix Many', parts)], { room: 'classroom', covering: 'filling in', absent: 'out' });
        expect(factsOf(el, 't-mix')).toEqual([
            'Already in this classroom 10:45 AM to 10:50 AM, then filling in Toddlers 5 10:50 AM to 10:55 AM, then double-booked 10:55 AM to 11:00 AM, then not scheduled 11:00 AM to 11:05 AM, then out 11:05 AM to 11:10 AM, then in (no name)'
        ]);
    });
});

describe('SHOW-102 Find a teacher narrows every group', () => {
    test('SHOW-102 Find filters across the groups, keeps the headings of those with anyone left, and counts who is shown', () => {
        const el = render();
        const find = el.shadowRoot.querySelector('[data-find]');
        find.value = 'ab';
        find.dispatchEvent(new CustomEvent('input'));
        return flush()
            .then(() => {
                expect(groupNames(el)).toEqual([['Absent then · 1', ['Abe Absent']]]);
                find.value = 'a';
                find.dispatchEvent(new CustomEvent('input'));
                return flush();
            })
            .then(() => {
                expect(groupNames(el)).toEqual([
                    ['Free then · 1', ['Amy Free']],
                    ['On a break or planning time then · 2', ['Bea Break', 'Pat Plan']],
                    ['In another room then · 3', ['Cal Covering', 'Fay Partial', 'Ida Room']],
                    ['Not scheduled then · 1', ['Lea Leaving']],
                    ['Already in this room then · 1', ['Hal Here']],
                    ['Absent then · 2', ['Abe Absent', 'Ari Arriving']]
                ]);
                expect(el.shadowRoot.querySelector('.shown').textContent).toBe('10 teachers shown');
                find.value = 'nobody';
                find.dispatchEvent(new CustomEvent('input'));
                return flush();
            })
            .then(() => {
                expect(all(el, '.group')).toEqual([]);
                // Nothing matches: the shared empty state, the same on every screen (SHOW-80).
                expect(el.shadowRoot.querySelector('.no-match').className).toBe('kv-empty no-match');
            });
    });
});

describe('SHOW-103 nobody ranked, starred or suggested', () => {
    test('SHOW-103 no ranking words, no marks, nobody pre-selected, everyone listed', () => {
        const el = render();
        const text = el.shadowRoot.textContent.toLowerCase();
        for (const w of ['best', 'suggest', 'recommend', 'top pick', 'ideal', '★', '☆']) expect(text).not.toContain(w);
        expect(all(el, '[aria-pressed="true"], [aria-selected="true"], .kv-selected')).toEqual([]);
        expect(all(el, '.asked input').every((i) => !i.checked)).toBe(true);
        expect(new Set(all(el, '.option button').map((b) => b.className))).toEqual(new Set(['kv-button kv-button_secondary kv-button_small kv-focus']));
        expect(all(el, '.option[data-teacher-id]').map((li) => li.dataset.teacherId).sort()).toEqual(OPTIONS.map((o) => o.teacherId).sort());
    });
});

describe('SHOW-100 SHOW-101 the grouping rules, plain JavaScript for the Windows version too', () => {
    test('SHOW-100 each fact kind belongs to one group', () => {
        expect(['onShift', 'break', 'planning', 'inRoom', 'covering', 'doubleBooked', 'notScheduled', 'inThisRoom', 'absent', 'anythingElse'].map(kindOf)).toEqual([
            'free',
            'away',
            'away',
            'elsewhere',
            'elsewhere',
            'elsewhere',
            'off',
            'here',
            'absent',
            'elsewhere'
        ]);
        expect(GROUP_ORDER).toEqual(['free', 'away', 'elsewhere', 'off', 'here', 'absent']);
    });

    test('SHOW-101 one kind is that group; several kinds go by the partial order; no facts read as not scheduled', () => {
        expect(groupOf([fact('break', '09:00', '09:30'), fact('planning', '09:30', '10:00')])).toEqual({ group: 'away', partial: false });
        expect(groupOf([fact('inThisRoom', '09:00', '09:30'), fact('notScheduled', '09:30', '10:00')])).toEqual({ group: 'here', partial: true });
        expect(groupOf([fact('break', '09:00', '09:30'), fact('absent', '09:30', '10:00')])).toEqual({ group: 'absent', partial: true });
        expect(groupOf([])).toEqual({ group: 'off', partial: false });
        expect(groupOf(undefined)).toEqual({ group: 'off', partial: false });
    });

    test('SHOW-100 groupOptions sorts within a group by name (ignoring case and spaces), then by id, and leaves out empty groups', () => {
        const free = (id, name) => option(id, name, [fact('onShift', '09:00', '10:00')]);
        const grouped = groupOptions([free('t2', 'bo'), free('t1', ' Bo '), free('t3', undefined), free('t0', 'Al')]);
        expect(grouped.map((g) => [g.key, g.options.map((o) => o.teacherId)])).toEqual([['free', ['t3', 't0', 't1', 't2']]]);
        expect(grouped[0].options.every((o) => o.partial === false)).toBe(true);
        expect(groupOptions(null)).toEqual([]);
    });
});
