import { createElement } from 'lwc';
import KvellLeave from 'c/kvellLeave';
import KvellHome from 'c/kvellHome';
import KvellCalendar from 'c/kvellCalendar';
import KvellDailyView from 'c/kvellDailyView';
import KvellCoverPanel from 'c/kvellCoverPanel';
import KvellApp from 'c/kvellApp';
import KvellRooms from 'c/kvellRooms';
import KvellTeachers from 'c/kvellTeachers';
import KvellSetup from 'c/kvellSetup';
import KvellRoomWeek from 'c/kvellRoomWeek';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { planDay, coverOptions } from 'c/coverageRules';
import { utf8Encode } from 'c/kvellSheets';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// Every name, address and message here is invented. MONDAY is 2026-12-07.
const REASON = 'Private reason 7731';
const TEXT = 'Private message 4410: out Dec 9 1-5pm, doctor';

function center(overrides = {}) {
    const data = smallCenter();
    data.teachers = data.teachers.map((t) => ({ ...t, email: `${t.id.slice(2)}@center.test` }));
    data.center = { ...data.center, absenceReasons: ['Sick', 'Planned leave', '  '], specialDays: [] };
    data.requests = [
        { id: 'rq-1', teacherId: 't-ana', source: 'paste', reason: 'Sick', status: 'new', text: TEXT, from: 'ana@center.test', startDate: '2026-12-09', endDate: null, start: '13:00', end: '17:00' },
        { id: 'rq-2', teacherId: null, source: 'upload', reason: 'Vacation', status: 'new', text: 'Trip Dec 21-23', from: 'stranger@else.test', startDate: '2026-12-21', endDate: '2026-12-23', start: null, end: null },
        { id: 'rq-3', teacherId: 't-ben', source: 'form', reason: 'Other', status: 'setAside', text: 'Jury duty', from: null, startDate: '2026-12-10', endDate: null, start: null, end: null },
        { id: 'rq-4', teacherId: 't-dov', source: 'email', reason: 'Planned leave', status: 'accepted', text: 'Away', from: 'dov@center.test', startDate: '2026-12-14', endDate: '2026-12-15', start: null, end: null },
        { id: 'rq-5', teacherId: null, source: 'paste', reason: null, status: 'new', text: 'Can I have a day off?', from: null, startDate: null, endDate: null, start: null, end: null }
    ];
    data.absences = [
        { id: 'a-1', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: REASON },
        { id: 'a-2', teacherId: 't-ana', date: '2026-12-08', start: '09:00', end: '11:00', reason: 'Sick' },
        { id: 'a-3', teacherId: 't-cara', date: MONDAY, start: '13:00', end: '14:00', reason: null }
    ];
    return { ...data, ...overrides };
}

function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-leave', { is: KvellLeave });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const flush = () => Promise.resolve();
const CHIP = 'kv-chip kv-focus chip';
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
const panel = (el, key) => $(el, `[data-panel="${key}"]`);
const rows = (el) => $$(el, '[data-section="requests"] .kv-row');
const saves = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => c[0].detail.change);
};
async function click(el, sel) {
    $(el, sel).click();
    await flush();
}
async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
}
async function setField(root, sel, value, type = 'change') {
    const node = root.querySelector(sel);
    if (node.type === 'checkbox') node.checked = value;
    else node.value = value;
    node.dispatchEvent(new CustomEvent(type));
    await flush();
}
/** Whatever holds the records answers a change sent with a token (the Accept). */
async function answer(el, change, ok = true, error = null) {
    el.saved = { token: change.token, ok, error };
    await flush();
}
/** Every text under a node, through the shadow roots of the components inside it. */
function deepText(node) {
    let out = node.nodeType === 3 ? node.textContent : '';
    if (node.shadowRoot) out += deepText(node.shadowRoot);
    for (const child of node.childNodes ?? []) out += deepText(child);
    return out;
}
/**
 * Every refusal shown, in order: each field's own error (beside it, LEAVE-24), then whatever the
 * summary says about no one field. The summary's "Check the marked field" line is left out.
 */
function problems(el, scope = '') {
    const fields = $$(el, `${scope} .kv-error[id]`).map(text).filter(Boolean);
    return [...fields, ...$$(el, `${scope} .errors li:not([data-fields="true"])`).map(text)];
}
/** Record absence's teacher field: one type-ahead box (U19); `data-chosen` holds the teacher chosen. */
const teacherBox = (root) => root.querySelector('input[data-field="teacherId"]');
const chosenTeacher = (root) => teacherBox(root).dataset.chosen ?? '';
/** The names Record absence's teacher field offers once it has focus, for what is typed in it. */
async function offered(root) {
    teacherBox(root).dispatchEvent(new CustomEvent('focus'));
    await flush();
    return [...root.querySelectorAll('[role="option"]')].map(text);
}
/** Choose a teacher in a teacher field (Record absence's or the request's): empty the box, which lists everyone, and click their name. */
async function pickTeacher(root, id) {
    await setField(root, 'input[data-field="teacherId"]', '', 'input');
    root.querySelector(`[role="option"][data-id="${id}"]`).click();
    await flush();
}
/** The absences filter: a type-ahead whose cleared state is Everyone (U9); '' chooses Everyone. */
const filterBox = (el) => $(el, 'input[data-filter="teacher"]');
async function pickFilter(el, id) {
    await setField(el.shadowRoot, 'input[data-filter="teacher"]', '', 'input');
    el.shadowRoot.querySelector(`[data-combo="filter"][role="option"][data-id="${id}"]`).click();
    await flush();
}
/** The absences tab only: the panel shows "Choose an absence…" until Record absence or Change (U8). */
async function showAbsenceList(el) {
    await click(el, '[role="tab"][data-section="absences"]');
}
/** The absences tab with Record absence open, as most tests here need it. */
async function showAbsences(el) {
    await showAbsenceList(el);
    await click(el, '[data-action="record"]');
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    jest.restoreAllMocks();
});

describe('LEAVE-7 the requests list', () => {
    test('new requests by default, undated first then by first day, each with who, when, where from and reason', () => {
        const el = render();
        expect(rows(el).map((r) => [r.dataset.id, text(r.querySelector('b')), [...r.querySelectorAll('.kv-row-what span')].map(text), text(r.querySelector('.kv-tag'))])).toEqual([
            ['rq-5', 'No teacher matched', ['No dates yet', 'Pasted'], 'No reason yet'],
            ['rq-1', 'Ana Example', ['Wed, Dec 9, 1:00 PM to 5:00 PM', 'Pasted'], 'Sick'],
            ['rq-2', 'stranger@else.test (no teacher matched)', ['Mon, Dec 21 to Wed, Dec 23', 'From a file'], 'Planned leave']
        ]);
        expect([text($(el, '[role="tab"][data-section="requests"]')), $(el, '[role="tab"][data-section="requests"]').getAttribute('aria-label')]).toEqual(['Requests3', 'Requests, 3 new']);
        // "Out until Thursday": a last day with the first not given says so.
        el.data = { ...center(), requests: [{ id: 'rq-u', teacherId: 't-ana', source: 'paste', reason: 'Sick', status: 'new', text: 'Out until Thursday', startDate: null, endDate: '2026-12-10' }] };
        return flush().then(() => {
            expect(text(rows(el)[0].querySelector('.kv-row-what span'))).toBe('First day not given, until Thu, Dec 10');
        });
    });

    test('filter chips for reason and status say which is on: the shared chip, its tick drawn (never in its name), Status with All (U17)', async () => {
        const el = render();
        const chips = (f) => $$(el, `[data-filter="${f}"]`).map((c) => [text(c), c.getAttribute('aria-checked'), c.className]);
        expect(chips('reason')).toEqual([['All', 'true', CHIP], ['Sick', 'false', CHIP], ['Planned leave', 'false', CHIP]]);
        expect($(el, '[data-filter="reason"] .tick')).toBeNull();
        expect(chips('status').map((c) => [c[0], c[1]])).toEqual([['All', 'false'], ['New', 'true'], ['Set aside', 'false'], ['Accepted', 'false'], ['Replaced', 'false']]);
        // The shared chip: ink words on a grey line, the chosen one blue-50 with a blue outline and the drawn tick (kvellStyles).
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        // The rule for exactly this selector (alone, or first in a list), not one that only begins with it (":focus-visible").
        const rule = (sel) => shared.match(new RegExp(`\\n${sel.replace(/[.[\]'=]/g, '\\$&')}\\s*(?:,[^{]*)?\\{([^}]*)\\}`))[1];
        expect([/border: 1px solid var\(--kv-line\)/.test(rule('.kv-chip')), /color: var\(--kv-ink\)/.test(rule('.kv-chip')), /--kv-blue\b/.test(rule('.kv-chip'))]).toEqual([true, true, false]);
        expect([/var\(--kv-blue-50\)/.test(rule(".kv-chip[aria-pressed='true']")), /mask: var\(--kv-icon-tick\)/.test(rule(".kv-chip[aria-pressed='true']::before"))]).toEqual([true, true]);
        // All shows every request, of every status, and says so plainly; with none it says "No requests."
        await click(el, '[data-filter="status"][data-key="all"]');
        expect([rows(el).length, text($(el, '.list-count'))]).toEqual([5, '5 requests']);
        el.data = { ...center(), requests: [] };
        await flush();
        expect(text($(el, '[data-section="requests"] .kv-empty'))).toBe('No requests.');
        el.data = center();
        await flush();
        await click(el, '[data-filter="status"][data-key="new"]');
        await click(el, '[data-filter="reason"][data-key="Planned leave"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-2']);
        await click(el, '[data-filter="status"][data-key="accepted"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-4']);
        await click(el, '[data-filter="reason"][data-key="Sick"]');
        expect(rows(el)).toEqual([]);
        expect(text($(el, '[data-section="requests"] .kv-empty'))).toBe('No accepted requests with the reason Sick.');
        await click(el, '[data-filter="reason"][data-key="all"]');
        await click(el, '[data-filter="status"][data-key="setAside"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-3']);
        expect(chips('status')[2]).toEqual(['Set aside', 'true', CHIP]);
    });

    test('each filter row has its label in view and is a radio group; only the chosen filter is in the Tab order, arrows move the choice', async () => {
        const el = render();
        const groups = $$(el, '[role="radiogroup"]');
        expect(groups.map((g) => text($(el, `[id="${g.getAttribute('aria-labelledby')}"]`)))).toEqual(['Reason', 'Status']);
        expect(groups.map((g) => g.previousElementSibling.className)).toEqual(['filter-label', 'filter-label']);
        expect($$(el, '[data-filter]').every((b) => b.tagName === 'BUTTON' && b.getAttribute('role') === 'radio')).toBe(true);
        const tabStops = () => $$(el, '[data-filter="reason"]').map((b) => b.getAttribute('tabindex'));
        expect(tabStops()).toEqual(['0', '-1', '-1']);
        const key = async (node, k) => {
            node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            await flush();
        };
        await key($(el, '[data-filter="reason"][data-key="all"]'), 'ArrowRight');
        expect([tabStops(), el.shadowRoot.activeElement.dataset.key]).toEqual([['-1', '0', '-1'], 'Sick']);
        await key($(el, '[data-filter="reason"][data-key="Sick"]'), 'ArrowLeft');
        await key($(el, '[data-filter="reason"][data-key="all"]'), 'ArrowLeft');
        expect(el.shadowRoot.activeElement.dataset.key).toBe('Planned leave');
        await key($(el, '[data-filter="reason"][data-key="Planned leave"]'), 'Home');
        expect(el.shadowRoot.activeElement.dataset.key).toBe('all');
        await key($(el, '[data-filter="status"][data-key="new"]'), 'End');
        expect([el.shadowRoot.activeElement.dataset.key, $(el, '[data-filter="status"][data-key="replaced"]').getAttribute('aria-checked')]).toEqual(['replaced', 'true']);
        // Any other key is left alone.
        await key($(el, '[data-filter="status"][data-key="replaced"]'), 'a');
        expect($(el, '[data-filter="status"][data-key="replaced"]').getAttribute('aria-checked')).toBe('true');
    });

    test('a line above the list says how many requests are showing, of which status and reason', async () => {
        const el = render();
        const count = () => text($(el, '[data-note="count"]'));
        expect(count()).toBe('3 new requests');
        await click(el, '[data-filter="reason"][data-key="Sick"]');
        expect(count()).toBe('1 new request with the reason Sick');
        await click(el, '[data-filter="reason"][data-key="all"]');
        await click(el, '[data-filter="status"][data-key="setAside"]');
        expect(count()).toBe('1 request set aside');
        await click(el, '[data-filter="status"][data-key="accepted"]');
        expect(count()).toBe('1 accepted request');
        await click(el, '[data-filter="status"][data-key="replaced"]');
        expect($(el, '[data-note="count"]')).toBeNull();
    });

    test('Requests and Absence records are tabs with a look of their own, not the filters\' small button; arrows move between them', async () => {
        const el = render();
        const tabs = () => $$(el, '[role="tablist"][aria-label="Show"] [role="tab"]').map((b) => [b.dataset.section, b.getAttribute('aria-selected'), b.getAttribute('tabindex'), b.className]);
        // The shared tabs (kv-tabs, kv-tab): the chosen one is shown by aria-selected, never kv-selected (D68).
        expect($(el, '[role="tablist"]').className).toBe('kv-tabs');
        expect(tabs()).toEqual([
            ['requests', 'true', '0', 'kv-tab kv-focus'],
            ['absences', 'false', '-1', 'kv-tab kv-focus']
        ]);
        // Each tab names the panel it shows, and the panel is named by its tab.
        const tab = $(el, '[role="tab"][data-section="requests"]');
        const shown = $(el, `[id="${tab.getAttribute('aria-controls')}"]`);
        expect([shown.getAttribute('role'), shown.getAttribute('aria-labelledby')]).toEqual(['tabpanel', tab.id]);
        await showAbsences(el);
        expect(tabs().map((t) => t[1])).toEqual(['false', 'true']);
        $(el, '[role="tab"][data-section="absences"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        expect([tabs().map((t) => t[1]), el.shadowRoot.activeElement.dataset.section]).toEqual([['true', 'false'], 'requests']);
        // Real buttons, so Enter and Space press them; the tabs' look is the shared one, with no copy here.
        expect($$(el, '[role="tab"]').every((b) => b.tagName === 'BUTTON')).toBe(true);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css).not.toMatch(/\.tabs?\b/);
        expect(css).not.toMatch(/\.(switch|chip)\b/);
    });

    test('choosing a request shades it with a full outline and opens it beside the list, never an edge bar (D73)', async () => {
        const el = render();
        expect(panel(el, 'pick')).not.toBeNull();
        await choose(el, 'rq-1');
        const chosen = rows(el).find((r) => r.dataset.id === 'rq-1');
        expect([chosen.className, chosen.getAttribute('aria-pressed')]).toEqual(['kv-row kv-focus kv-selected', 'true']);
        expect(rows(el).filter((r) => r.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
        expect(text(panel(el, 'request').querySelector('h2'))).toBe('Ana Example');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8');
        expect(css).not.toMatch(/border-left|border-inline-start|inset \d+px 0 0/);
    });
});

describe('LEAVE-7 the lists use the shared row and don\'t repeat the switch', () => {
    test('a request is the shared list row, with the shared empty state, and no local copy of their rules', async () => {
        const el = render();
        expect(rows(el).map((r) => r.className)).toEqual(['kv-row kv-focus', 'kv-row kv-focus', 'kv-row kv-focus']);
        expect(rows(el).map((r) => [r.querySelector('.kv-row-what b') !== null, r.querySelector('.kv-tag') !== null])).toEqual([[true, true], [true, true], [true, true]]);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8');
        expect(css.match(/^\.(row|what|tag|empty|small|range|status)(?![\w-])/gm)).toBeNull();
    });

    test('U8 LEAVE-75 each list has the house head: its name, and its one outlined action on the right; how many it shows is said once, in the line over the list', async () => {
        const el = render();
        const head = () => $(el, '.list .kv-list-head');
        expect([text(head().querySelector('h2')), text(head().querySelector('button'))]).toEqual(['Requests', 'Add request']);
        expect($$(el, '[data-note="count"]').map(text)).toEqual(['3 new requests']);
        // The filters sit in the card's body, under the head, not in it.
        expect([head().querySelector('[role="radiogroup"]'), $$(el, '.list .filters [role="radiogroup"]').length]).toEqual([null, 2]);
        await click(el, '[data-filter="status"][data-key="setAside"]');
        expect([text(head().querySelector('h2')), text($(el, '[data-note="count"]'))]).toEqual(['Requests', '1 request set aside']);
        expect($(el, '.list').textContent).not.toMatch(/Requests ·/);
        await showAbsenceList(el);
        expect([text(head().querySelector('h2')), text(head().querySelector('button'))]).toEqual(['Absence records · 3', 'Record absence']);
        expect($(el, '.list table').className).toBe('kv-table');
    });
});

describe('LEAVE-8 a message shows only on this screen, like a reason', () => {
    test('the chosen request shows its message as it came, where it came from and its sender', async () => {
        const el = render();
        await choose(el, 'rq-1');
        expect(text($(el, '.message'))).toBe(TEXT);
        expect(text(panel(el, 'request').querySelector('.kv-panel-kind'))).toBe('Request · Sick · New');
        expect(text(panel(el, 'request').querySelector('.kv-panel-head + .kv-label'))).toBe('Pasted · From ana@center.test');
        await choose(el, 'rq-5');
        expect(text($(el, '.message'))).toBe('Can I have a day off?');
    });

    test('no other screen shows a request\'s message or an absence\'s reason', () => {
        const data = center();
        // The request's day, with the teacher's absence recorded there and its reason held.
        data.absences.push({ id: 'a-4', teacherId: 't-ana', date: '2026-12-09', start: '13:00', end: '17:00', reason: REASON });
        const day = '2026-12-09';
        const roomId = data.rooms[0].id;
        const screens = [
            [KvellHome, { data, today: day }],
            [KvellCalendar, { data, today: day }],
            [KvellDailyView, { plan: planDay(data, day), rooms: data.rooms, words: data.words }],
            [KvellCoverPanel, { request: { roomId, start: '13:00', end: '17:00' }, options: coverOptions(data, day, roomId, '13:00', '17:00'), rooms: data.rooms, words: data.words }],
            [KvellApp, { data, today: day }],
            [KvellRooms, { data, today: day }],
            [KvellTeachers, { data, today: day }],
            [KvellSetup, { data, today: day }],
            [KvellRoomWeek, { data, today: day, roomId }],
            [KvellTeacherWeek, { data, today: day, teacherId: 't-ana' }]
        ];
        for (const [is, props] of screens) {
            const el = createElement('c-x', { is });
            Object.assign(el, props);
            document.body.appendChild(el);
            const all = deepText(el);
            expect([is.name, all.length > 0, all.includes('4410'), all.includes('7731')]).toEqual([is.name, true, false, false]);
        }
    });
});

describe('LEAVE-9 what was read from a message is marked until checked (D66)', () => {
    test('a pasted, uploaded or emailed request is marked, in a quiet grey box headed by the words (not the dashed problem look, not the chosen blue, U23)', async () => {
        const el = render();
        await choose(el, 'rq-1');
        expect(text($(el, '[data-note="unchecked"]'))).toBe('?Read from the message, not checked yet');
        expect($(el, 'fieldset').className).toBe('kv-fieldset kv-box fields fields_guessed');
        // The "?" line is the frame's first line, its header (U8).
        expect($(el, 'fieldset .guess')).toBe($(el, 'fieldset legend').nextElementSibling);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css.match(/\.fields_guessed \{[^}]*\}/)[0]).not.toMatch(/dashed/);
        // U23: a grey line on the sunken well, never the blue outline that means chosen (D73), and no inner divider.
        expect(css.match(/\.fields_guessed \{([^}]*)\}/)[1].replace(/\s+/g, ' ').trim()).toBe('border-color: var(--kv-line); background: var(--kv-well);');
        expect(css).not.toMatch(/\.fields_guessed > \.guess/);
        expect($(el, 'input[data-field="startDate"]').value).toBe('2026-12-09');
        expect($(el, 'input[data-field="start"]').value).toBe('13:00');
        expect($(el, 'input[data-field="wholeDay"]').checked).toBe(false);
    });

    test('D85 Accept is the check: the mark stays until Accept (or Save changes) is answered yes, with no separate "These are right"; a checked request stays unmarked after a reload', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        expect([$(el, '[data-action="confirm"]'), el.shadowRoot.textContent.includes('These are right')]).toEqual([null, false]);
        expect(text($(el, '[data-note="accept-checks"]'))).toBe('Accepting also marks what was read from the message as checked.');
        // Accept saves the check with the request; until its yes, and after a refusal, the mark stays.
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.at(-1)).toMatchObject({ type: 'saveRecord', kind: 'request', record: { id: 'rq-1', status: 'accepted', checked: true } });
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        await answer(el, sent()[0], false, 'No.');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[1]);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        const before = sent().length;
        await choose(el, 'rq-5');
        await setField(panel(el, 'request'), 'input[data-field="startDate"]', '2026-12-11');
        await click(el, '[data-action="save-changes"]');
        expect(sent()[before].record).toMatchObject({ id: 'rq-5', checked: true });
        await answer(el, sent()[before]);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        // A fresh screen (a reload, another tab) reads the check from the record.
        const again = render({ ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, checked: true } : r)) });
        await choose(again, 'rq-2');
        expect($(again, '[data-note="unchecked"]')).toBeNull();
        await choose(again, 'rq-1');
        expect($(again, '[data-note="unchecked"]')).not.toBeNull();
    });

    test('changing a field hides the mark until it saves; left unsaved, the mark comes back; saved, it stays away', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), 'input[data-field="end"]', '16:00');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        expect($(el, 'fieldset').className).toBe('kv-fieldset kv-box fields');
        // Leaving it unsaved (choosing another twice) brings the mark back: nothing was checked.
        await choose(el, 'rq-2');
        await choose(el, 'rq-2');
        await choose(el, 'rq-1');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        expect($(el, 'input[data-field="end"]').value).toBe('17:00');
        // A change saved, and answered yes, takes the mark away for good.
        await setField(panel(el, 'request'), 'input[data-field="end"]', '16:00');
        await click(el, '[data-action="save-changes"]');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await answer(el, sent()[0]);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await choose(el, 'rq-2');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
        await choose(el, 'rq-1');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
    });

    test('a teacher form request was typed by the teacher, so it isn\'t marked; an accepted one is settled', async () => {
        const el = render();
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-3');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await click(el, '[data-filter="status"][data-key="accepted"]');
        await choose(el, 'rq-4');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        expect($(el, 'fieldset')).toBeNull();
        expect($(el, '[data-action="accept"]')).toBeNull();
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: Mon, Dec 14 to Tue, Dec 15, whole day. Its days are in the absence records.');
    });
});

describe('LEAVE-10 an unmatched sender: the admin chooses who it is from', () => {
    test('it says no teacher has the address, offers active teachers by name, and Accept asks for one in words', async () => {
        const data = center();
        data.teachers = [...data.teachers, { id: 't-old', name: 'Old Gone', active: false }];
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-2');
        expect(text($(el, '[data-panel="request"] h2'))).toBe('stranger@else.test (no teacher matched)');
        expect(text(panel(el, 'request').querySelectorAll('fieldset > p.kv-label')[0])).toBe('No active teacher has the address stranger@else.test. Choose who it is from.');
        // The same type-ahead as Record absence (U9): empty, it offers every active teacher by name.
        expect([teacherBox(panel(el, 'request')).value, await offered(panel(el, 'request'))]).toEqual(['', ['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']]);
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Choose the teacher it is from.']);
        expect($(el, '.errors').getAttribute('role')).toBe('alert');
        expect(sent()).toEqual([]);
        await choose(el, 'rq-5');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Choose the teacher it is from.', 'Enter the first day.']);
    });

    test('a request naming a teacher who is no longer active still shows them as chosen', async () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, active: false } : t));
        const el = render(data);
        await choose(el, 'rq-1');
        const box = teacherBox(panel(el, 'request'));
        expect([box.value, chosenTeacher(panel(el, 'request'))]).toEqual(['Ana Example (inactive)', 't-ana']);
        // Shown as chosen, the list opens on everyone active; nothing changes until one is picked.
        expect(await offered(panel(el, 'request'))).toEqual(['Ben Sample', 'Cara Float', 'Dov Test']);
        expect($(el, '[data-action="save-changes"]')).toBeNull();
    });

    test('LEAVE-10 the request\'s teacher is one type-ahead (U9): typing narrows, a full name chooses, and it is a change to save', async () => {
        const el = render();
        await choose(el, 'rq-2');
        const p = panel(el, 'request');
        const box = teacherBox(p);
        expect([box.getAttribute('role'), box.getAttribute('aria-required'), text(box.closest('.kv-field').querySelector('label'))]).toEqual(['combobox', 'true', 'Teacher it is from (required)']);
        await setField(p, 'input[data-field="teacherId"]', 'ca', 'input');
        expect([[...p.querySelectorAll('[role="option"]')].map(text), chosenTeacher(p)]).toEqual([['Cara Float'], '']);
        await setField(p, 'input[data-field="teacherId"]', 'cara float', 'input');
        expect([chosenTeacher(p), Boolean($(el, '[data-action="save-changes"]'))]).toEqual(['t-cara', true]);
        // Leaving the box keeps what was typed; choosing another request and coming back shows the saved teacher.
        box.dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(box.getAttribute('aria-expanded')).toBe('false');
        // Picking the teacher already chosen is no change.
        const fresh = render();
        await choose(fresh, 'rq-1');
        teacherBox(panel(fresh, 'request')).dispatchEvent(new CustomEvent('focus'));
        await flush();
        panel(fresh, 'request').querySelector('[role="option"][data-id="t-ana"]').click();
        await flush();
        expect([chosenTeacher(panel(fresh, 'request')), $(fresh, '[data-action="save-changes"]')]).toEqual(['t-ana', null]);
    });
});

describe('LEAVE-11 Accept records one absence per open day, then marks the request accepted', () => {
    test('LEAVE-73 one day with its times, the request\'s reason as the reason, then the request with what was checked', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        // One change: the absences, then the request, so the request is saved only after them.
        expect(sent()).toEqual([{ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: '2026-12-09', start: '13:00', end: '17:00', reason: 'Sick', requestId: 'rq-1' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-1', teacherId: 't-ana', reason: 'Sick', startDate: '2026-12-09', endDate: null, start: '13:00', end: '17:00', status: 'accepted', checked: true } }
        ], token: expect.stringMatching(/^accept-\d+$/) }]);
        // Nothing is claimed until whatever holds the records answers this Accept's own token.
        expect(text($(el, '.note span'))).toBe('Saving 1 day for Ana Example…');
        expect($(el, '[data-action="accept"]').disabled).toBe(true);
        await click(el, '[data-action="accept"]');
        expect(sent()).toHaveLength(1);
        // An answer to some other change settles nothing.
        await answer(el, { token: 'other' });
        expect(el.saved).toEqual({ token: 'other', ok: true, error: null });
        expect(text($(el, '.note span'))).toBe('Saving 1 day for Ana Example…');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Accepted. Recorded for Ana Example on 1 day (Wed, Dec 9).');
        // Accepted: shown so at once, so Accept isn't offered again even before the records reload.
        expect($(el, '[data-action="accept"]')).toBeNull();
        const opened = jest.fn();
        el.addEventListener('openday', opened);
        await click(el, '[data-action="openday"]');
        expect(opened.mock.calls[0][0].detail).toEqual({ date: '2026-12-09' });
    });

    test('a range skips days the center is closed and days already recorded, and says so', async () => {
        const data = center();
        data.center.specialDays = [{ id: 's1', date: '2026-12-22', closed: true }, { id: 's2', date: '2026-12-23', closed: true, roomIds: ['r-pre'] }];
        data.requests[1] = { ...data.requests[1], teacherId: 't-cara', endDate: '2026-12-28' };
        data.absences.push({ id: 'a-9', teacherId: 't-cara', date: '2026-12-21', start: null, end: null, reason: 'Sick' });
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-2');
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.map((c) => [c.kind, c.record.date ?? c.record.status, c.record.reason])).toEqual([
            ['absence', '2026-12-23', 'Planned leave'],
            ['absence', '2026-12-24', 'Planned leave'],
            ['absence', '2026-12-25', 'Planned leave'],
            ['absence', '2026-12-28', 'Planned leave'],
            ['request', 'accepted', 'Planned leave']
        ]);
        expect(text($(el, '.note span'))).toBe('Saving 4 days for Cara Float…');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Accepted. Recorded for Cara Float on 4 days (Wed, Dec 23 to Mon, Dec 28); 3 closed days skipped, 1 day already recorded.');
    });

    test('one closed day and two days already recorded are counted in plain words', async () => {
        const data = center();
        data.center.specialDays = [{ id: 's1', date: '2026-12-22', closed: true, roomIds: [] }];
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-21', endDate: '2026-12-24', start: '13:00', end: '15:00' };
        // Held for the whole day, and for a stretch that takes in all of 1 PM to 3 PM.
        data.absences.push({ id: 'a-8', teacherId: 't-ana', date: '2026-12-21', start: null, end: null }, { id: 'a-9', teacherId: 't-ana', date: '2026-12-23', start: '12:00', end: '15:00' });
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Accepted. Recorded for Ana Example on 1 day (Thu, Dec 24); 1 closed day skipped, 2 days already recorded.');
    });

    test('a day only partly recorded is refused in words, never skipped as already recorded', async () => {
        const data = center();
        // 9 to 11 is held for Ana on Wednesday; the request asks for the whole day.
        data.absences.push({ id: 'a-7', teacherId: 't-ana', date: '2026-12-09', start: '09:00', end: '11:00' });
        data.requests[0] = { ...data.requests[0], start: null, end: null, endDate: '2026-12-10' };
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual([
            'Wed, Dec 9: part of this is already recorded (Ana Example, 9:00 AM to 11:00 AM). Change or remove that row in the absence records first, or change the times here.'
        ]);
        expect(sent()).toEqual([]);
        // Times that fit inside what is held count as already recorded.
        const p = panel(el, 'request');
        await setField(p, 'input[data-field="wholeDay"]', false);
        await setField(p, 'input[data-field="start"]', '09:30');
        await setField(p, 'input[data-field="end"]', '11:00');
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.map((c) => c.record.date ?? c.record.status)).toEqual(['2026-12-10', 'accepted']);
    });

    test('LEAVE-73 the absences get exactly the reason chosen, with no mapping, or none given; the hint about mapping is gone', async () => {
        const data = center();
        data.center.absenceReasons = ['Illness', ' vacation ', 'Other leave'];
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-10' };
        const el = render(data);
        const sent = saves(el);
        const reasonFor = async (reason) => {
            await choose(el, 'rq-1');
            await setField(panel(el, 'request'), 'select[data-field="reason"]', reason);
            await click(el, '[data-action="accept"]');
            const change = sent().at(-1).changes;
            await answer(el, sent().at(-1), false); // answered, so another Accept can go
            return [change[0].record.reason, change.at(-1).record.reason];
        };
        expect(await reasonFor('vacation')).toEqual(['vacation', 'vacation']);
        expect(await reasonFor('Other leave')).toEqual(['Other leave', 'Other leave']);
        expect(await reasonFor('')).toEqual([null, null]);
        expect(text(panel(el, 'request'))).not.toContain('when one matches');
        expect(text(panel(el, 'request'))).toContain('Accept records the absence for each open day.');
    });

    test('while one Accept is saving, no other Accept is sent', async () => {
        const data = center();
        data.requests[1] = { ...data.requests[1], teacherId: 't-cara' };
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await choose(el, 'rq-2');
        expect($(el, '[data-action="accept"]').disabled).toBe(false);
        await click(el, '[data-action="accept"]');
        expect(sent()).toHaveLength(1);
    });

    test('if a save fails, the screen says it was not accepted and what went wrong, in words', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[0], false, 'Insufficient access to create absences.');
        expect(text($(el, '.note span'))).toBe(
            'Not accepted: Insufficient access to create absences. Any days that did save are in the absence records; Accept again records the rest.'
        );
        expect($(el, '[data-action="openday"]')).toBeNull();
        expect($(el, '[data-action="accept"]').disabled).toBe(false);
        // With no words for what went wrong, it still says so plainly.
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[1], false, '  ');
        expect(text($(el, '.note span'))).toBe('Not accepted: not everything could be saved. Any days that did save are in the absence records; Accept again records the rest.');
    });

    test('records reloaded for another change in the middle of an Accept settle nothing', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        // Records reloaded for someone else's change land while the Accept is still saving.
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, checked: true } : r)) };
        await flush();
        expect(text($(el, '.note span'))).toBe('Saving 1 day for Ana Example…');
        expect($(el, '[data-action="accept"]').disabled).toBe(true);
        await click(el, '[data-action="accept"]');
        expect(sent().filter((c) => c.type === 'saveRecords')).toHaveLength(1);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Accepted. Recorded for Ana Example on 1 day (Wed, Dec 9).');
    });

    test('LEAVE-10 a teacher who is no longer active is refused in words', async () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, active: false } : t));
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Ana Example is no longer an active teacher. Choose who it is from.']);
        expect(sent()).toEqual([]);
    });

    test('a refused Accept keeps the admin\'s corrections, even after its reload; a yes shows the request as accepted', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), 'input[data-field="end"]', '16:00');
        await click(el, '[data-action="accept"]');
        el.data = { ...data };
        await flush();
        await answer(el, sent()[0], false, 'Record locked');
        expect(text($(el, '.note span'))).toMatch(/^Not accepted: Record locked\./);
        expect($(el, 'input[data-field="end"]').value).toBe('16:00');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await click(el, '[data-action="accept"]');
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, end: '16:00', status: 'accepted', checked: true } : r)) };
        await flush();
        await answer(el, sent()[1]);
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: Wed, Dec 9, 1:00 PM to 4:00 PM. Its days are in the absence records.');
    });

    test('changed dates, times and kind are what is recorded; a whole day has no times', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        await setField(p, 'select[data-field="reason"]', 'Planned leave');
        await setField(p, 'input[data-field="endDate"]', '2026-12-10');
        await setField(p, 'input[data-field="wholeDay"]', true);
        expect(p.querySelector('input[data-field="start"]')).toBeNull();
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.slice(0, 2).map((c) => c.record)).toEqual([
            { teacherId: 't-ana', date: '2026-12-09', start: null, end: null, reason: 'Planned leave', requestId: 'rq-1' },
            { teacherId: 't-ana', date: '2026-12-10', start: null, end: null, reason: 'Planned leave', requestId: 'rq-1' }
        ]);
        expect(sent()[0].changes[2].record).toMatchObject({ reason: 'Planned leave', endDate: '2026-12-10', start: null, end: null, status: 'accepted' });
    });

    test('nothing is recorded when the dates or times are wrong, and each problem is said in words', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        const errorsAfter = async (sel, value) => {
            await setField(p, sel, value);
            await click(el, '[data-action="accept"]');
            return problems(el);
        };
        expect(await errorsAfter('input[data-field="start"]', '13:02')).toEqual(['Times must be on five-minute marks, like 9:05.']);
        expect(await errorsAfter('input[data-field="start"]', '18:00')).toEqual(['The end time must be after the start time.']);
        expect(await errorsAfter('input[data-field="start"]', '')).toEqual(['Enter a start and an end time, or choose whole day.']);
        await setField(p, 'input[data-field="wholeDay"]', true);
        expect(await errorsAfter('input[data-field="endDate"]', '2026-12-01')).toEqual(['The last day is before the first day.']);
        expect(await errorsAfter('input[data-field="endDate"]', '2027-03-01')).toEqual(['That is more than 60 days. Check the dates.']);
        await setField(p, 'input[data-field="endDate"]', '');
        expect(await errorsAfter('input[data-field="startDate"]', '2026-12-12')).toEqual(['The center is closed on every one of these days.']);
        expect(sent()).toEqual([]);
    });

    test('stored days that aren\'t dates are refused in words', async () => {
        const data = center();
        data.requests[0] = { ...data.requests[0], startDate: 'soon', endDate: '2026-13-01' };
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['The first day is not a date.', 'The last day is not a date.']);
        expect(sent()).toEqual([]);
    });

    test('R34 a center without open weekdays set opens Monday to Friday, as the rules plan it', async () => {
        const data = center();
        delete data.center;
        delete data.absences;
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-12', endDate: '2026-12-14', start: null, end: null };
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.filter((c) => c.kind === 'absence').map((c) => c.record.date)).toEqual(['2026-12-14']);
    });
});

describe('LEAVE-5 days listed that are not in a row are left for the admin to check', () => {
    test('only the first day is filled in, and the screen says so until the days are checked: a change to them saved (D85)', async () => {
        const data = center();
        data.requests[0] = { ...data.requests[0], text: 'Out Dec 9 and 11', startDate: '2026-12-09', start: null, end: null };
        const el = render(data);
        await choose(el, 'rq-1');
        expect(text($(el, '[data-note="scattered"]'))).toBe('More than one day is mentioned, not all in a row. Only the first is filled in; check the days.');
        expect($(el, 'input[data-field="endDate"]').value).toBe('');
        await choose(el, 'rq-2');
        expect($(el, '[data-note="scattered"]')).toBeNull();
        await choose(el, 'rq-1');
        const sent = saves(el);
        await setField(panel(el, 'request'), 'input[data-field="endDate"]', '2026-12-09');
        await click(el, '[data-action="save-changes"]');
        await answer(el, sent()[0]);
        expect($(el, '[data-note="scattered"]')).toBeNull();
    });
});

describe('LEAVE-12 set aside, bring back, and save changes without accepting', () => {
    test('Set aside and Move back to new change only the status', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="set-aside"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-1', status: 'setAside' } }]);
        expect(text($(el, '.note span'))).toBe('Set aside. Find it under Set aside.');
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-3');
        expect(text($(el, '[data-action="set-aside"]'))).toBe('Move back to new');
        await click(el, '[data-action="set-aside"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'request', record: { id: 'rq-3', status: 'new' } });
        expect(text($(el, '.note span'))).toBe('Moved back to new.');
    });

    test('a set-aside request with no dates is still found under Set aside after a reload', async () => {
        const data = center();
        data.requests[4] = { ...data.requests[4], status: 'setAside' };
        const el = render(data);
        await click(el, '[data-filter="status"][data-key="setAside"]');
        expect(rows(el).map((r) => [r.dataset.id, text(r.querySelectorAll('.kv-row-what span')[0])])).toEqual([['rq-5', 'No dates yet'], ['rq-3', 'Thu, Dec 10']]);
        await choose(el, 'rq-5');
        expect(text($(el, '[data-action="set-aside"]'))).toBe('Move back to new');
    });

    test('Save changes shows only after a change (U8), keeps the status, and refuses wrong dates', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-5');
        expect($(el, '[data-action="save-changes"]')).toBeNull();
        const p = panel(el, 'request');
        await setField(p, 'input[data-field="startDate"]', '2026-12-11');
        await setField(p, 'input[data-field="endDate"]', '2026-12-10');
        await click(el, '[data-action="save-changes"]');
        expect(problems(el)).toEqual(['The last day is before the first day.']);
        await setField(p, 'input[data-field="endDate"]', '2026-12-11');
        await pickTeacher(p, 't-cara');
        await click(el, '[data-action="save-changes"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-5', teacherId: 't-cara', reason: null, startDate: '2026-12-11', endDate: null, start: null, end: null, status: 'new', checked: true }, token: expect.stringMatching(/^save-\d+$/) }]);
        // Nothing is claimed until the answer to its own token arrives, and it isn't sent twice.
        expect(text($(el, '.note span'))).toBe('Saving…');
        expect($(el, '[data-action="save-changes"]').disabled).toBe(true);
        // Even pressed while saving (the button forced on), nothing more is sent.
        const button = $(el, '[data-action="save-changes"]');
        button.disabled = false;
        await click(el, '[data-action="save-changes"]');
        button.disabled = true;
        expect(sent()).toHaveLength(1);
        await answer(el, { token: 'other' });
        expect(text($(el, '.note span'))).toBe('Saving…');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Changes saved.');
        expect($(el, '[data-action="save-changes"]')).toBeNull();
    });

    test('until Salesforce answers yes the corrections stay: a reload doesn\'t reset them, and a refusal keeps them with its words', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-2');
        const p = panel(el, 'request');
        await pickTeacher(p, 't-cara');
        await setField(p, 'input[data-field="endDate"]', '2026-12-22');
        await click(el, '[data-action="save-changes"]');
        // The save's reload, with the request as it was (Salesforce refused it), lands before the answer.
        el.data = { ...data };
        await flush();
        expect([chosenTeacher(el.shadowRoot), $(el, 'input[data-field="endDate"]').value]).toEqual(['t-cara', '2026-12-22']);
        await answer(el, sent()[0], false, 'Insufficient access to change requests.');
        expect(text($(el, '.note span'))).toBe('Not saved: Insufficient access to change requests. Your changes are still here; Save changes tries again.');
        expect([chosenTeacher(el.shadowRoot), $(el, 'input[data-field="endDate"]').value]).toEqual(['t-cara', '2026-12-22']);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        expect($(el, '[data-action="save-changes"]').disabled).toBe(false);
        // Without words it still says so; then a yes shows the request as saved.
        await click(el, '[data-action="save-changes"]');
        await answer(el, sent()[1], false, null);
        expect(text($(el, '.note span'))).toBe('Not saved: the changes could not be saved. Your changes are still here; Save changes tries again.');
        await click(el, '[data-action="save-changes"]');
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, teacherId: 't-cara', endDate: '2026-12-22', checked: true } : r)) };
        await flush();
        await answer(el, sent()[2]);
        expect(text($(el, '.note span'))).toBe('Changes saved.');
        expect($(el, '[data-action="save-changes"]')).toBeNull();
    });

    test('typing while a save is under way is kept; an answer for a request left behind changes only the words', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        const p = panel(el, 'request');
        await setField(p, 'input[data-field="endDate"]', '2026-12-22');
        await click(el, '[data-action="save-changes"]');
        await setField(p, 'select[data-field="reason"]', 'Planned leave');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Changes saved.');
        expect($(el, 'select[data-field="reason"]').value).toBe('Planned leave');
        expect($(el, '[data-action="save-changes"]').disabled).toBe(false);
        // Saved, then left for another request before the answer: a refusal doesn't claim the changes are here.
        await click(el, '[data-action="save-changes"]');
        await choose(el, 'rq-1');
        await choose(el, 'rq-1');
        await answer(el, sent()[1], false, 'Record locked');
        expect(text($(el, '.note span'))).toBe('Not saved: Record locked.');
        expect(text(panel(el, 'request').querySelector('h2'))).toBe('Ana Example');
        await setField(panel(el, 'request'), 'input[data-field="end"]', '16:00');
        await click(el, '[data-action="save-changes"]');
        await choose(el, 'rq-2');
        await choose(el, 'rq-2');
        await answer(el, sent()[2]);
        expect(text($(el, '.note span'))).toBe('Changes saved.');
        expect(text(panel(el, 'request').querySelector('h2'))).toBe('stranger@else.test (no teacher matched)');
    });

    test('choosing another request with changes not saved says so and stays; choosing it again moves without them', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), 'input[data-field="end"]', '16:00');
        await choose(el, 'rq-2');
        expect(text($(el, '.note span'))).toBe("Some changes to this request aren't saved. Save changes first, or choose the other request again to leave without them.");
        expect([text(panel(el, 'request').querySelector('h2')), $(el, 'input[data-field="end"]').value]).toEqual(['Ana Example', '16:00']);
        // Choosing the one already open keeps the typing; typing more asks again.
        await choose(el, 'rq-1');
        expect($(el, 'input[data-field="end"]').value).toBe('16:00');
        await setField(panel(el, 'request'), 'input[data-field="end"]', '15:00');
        await choose(el, 'rq-2');
        expect(text(panel(el, 'request').querySelector('h2'))).toBe('Ana Example');
        await choose(el, 'rq-2');
        expect(text(panel(el, 'request').querySelector('h2'))).toBe('stranger@else.test (no teacher matched)');
        expect($(el, '.note')).toBeNull();
        await choose(el, 'rq-1');
        expect($(el, 'input[data-field="end"]').value).toBe('17:00');
        expect(sent()).toEqual([]);
        // With nothing typed, choosing another moves at once; the open one chosen while adding closes Add a request.
        await click(el, '[data-action="add"]');
        await choose(el, 'rq-1');
        expect([panel(el, 'add'), Boolean(panel(el, 'request'))]).toEqual([null, true]);
    });

    test('Add a request with changes not saved says so and stays; pressed again, it goes on without them', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), 'input[data-field="end"]', '16:00');
        await click(el, '[data-action="add"]');
        expect(text($(el, '.note span'))).toBe("Some changes to this request aren't saved. Save changes first, or press Add request again to leave without them.");
        expect([panel(el, 'add'), $(el, 'input[data-field="end"]').value]).toEqual([null, '16:00']);
        // Pressed again: Add a request opens, and the corrections are dropped, never saved.
        await click(el, '[data-action="add"]');
        expect(Boolean(panel(el, 'add'))).toBe(true);
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect($(el, 'input[data-field="end"]').value).toBe('17:00');
        expect($(el, '[data-action="save-changes"]')).toBeNull();
        expect(sent()).toEqual([]);
    });

    test('a saved change arriving in new data refreshes what the request shows; an unsaved edit is kept', async () => {
        const data = center();
        const el = render(data);
        await choose(el, 'rq-2');
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, teacherId: 't-dov' } : r)) };
        await flush();
        expect(chosenTeacher(el.shadowRoot)).toBe('t-dov');
        await setField(panel(el, 'request'), 'input[data-field="startDate"]', '2026-12-22');
        el.data = { ...data };
        await flush();
        expect($(el, 'input[data-field="startDate"]').value).toBe('2026-12-22');
    });
});

describe('LEAVE-13 Add a request: paste it or choose its file', () => {
    test('LEAVE-13 U20 the panel is "New request", its one button "Read the message", and Close puts it away, with no Cancel', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const add = panel(el, 'add');
        expect([text(add.querySelector('h2')), text(add.querySelector('[data-action="save-request"]')), add.querySelector('[data-action="close-panel"]').getAttribute('aria-label'), add.querySelector('[data-action="cancel"]')])
            .toEqual(['New request', 'Read the message', 'Close New request', null]);
        expect($$(el, 'button').filter((b) => text(b) === 'Add request').length).toBe(1);
    });

    test('pasted text is saved as a new request with what was read from it', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        await setField(panel(el, 'add'), 'textarea', 'From: Ben <BEN@center.test>\n\nSick tomorrow', 'input');
        await click(el, '[data-action="save-request"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: {
            source: 'paste', status: 'new', text: 'From: Ben <BEN@center.test>\n\nSick tomorrow',
            from: 'BEN@center.test', teacherId: 't-ben', startDate: '2026-12-08', endDate: null, start: null, end: null, reason: 'Sick'
        } }]);
        expect(panel(el, 'add')).toBeNull();
        // Once saved, it arrives with its id and opens to be checked.
        el.data = { ...data, requests: [...data.requests, { ...sent()[0].record, id: 'rq-new' }] };
        await flush();
        expect(rows(el).find((r) => r.dataset.id === 'rq-new').getAttribute('aria-pressed')).toBe('true');
        expect($(el, '[data-note="unchecked"]')).not.toBeNull();
    });

    test('LEAVE-2 R34 "next week" runs over the center\'s own open days, pasted or read from an email', async () => {
        const data = center();
        data.center = { ...data.center, openWeekdays: [1, 2, 3, 4, 5, '6'] };
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        await setField(panel(el, 'add'), 'textarea', 'From: ana@center.test\n\nI am out all next week', 'input');
        await click(el, '[data-action="save-request"]');
        expect(sent()[0].record).toMatchObject({ teacherId: 't-ana', startDate: '2026-12-14', endDate: '2026-12-19' });
        // An email not yet read is read the same way when it is shown.
        const mailed = render(center({ center: data.center, requests: [{ id: 'rq-m', source: 'email', status: 'new', text: 'From: ana@center.test\n\nI am out all next week' }] }));
        await choose(mailed, 'rq-m');
        expect([$(mailed, 'input[data-field="startDate"]').value, $(mailed, 'input[data-field="endDate"]').value]).toEqual(['2026-12-14', '2026-12-19']);
    });

    test('LEAVE-1 only an active teacher is matched to the sender', async () => {
        const data = center();
        data.teachers = [...data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t)), { id: 't-new', name: 'Ana Again', active: true, email: 'shared@center.test' }, { id: 't-gone', name: 'Old Ana', active: false, email: 'SHARED@center.test' }];
        const el = render(data);
        const sent = saves(el);
        const add = async (message) => {
            await click(el, '[data-action="add"]');
            await setField(panel(el, 'add'), 'textarea', message, 'input');
            await click(el, '[data-action="save-request"]');
            return sent().at(-1).record;
        };
        expect(await add('From: Ben <BEN@center.test>\n\nSick tomorrow')).toMatchObject({ from: 'BEN@center.test', teacherId: null });
        // An active and an inactive teacher sharing an address: the active one is matched.
        expect(await add('From: shared@center.test\n\nSick tomorrow')).toMatchObject({ teacherId: 't-new' });
    });

    test('LEAVE-3 "out Thursday afternoon from 1 to close" ends at the center\'s usual closing time', async () => {
        const add = async (data) => {
            const el = render(data);
            const sent = saves(el);
            await click(el, '[data-action="add"]');
            await setField(panel(el, 'add'), 'textarea', 'From: Ben <ben@center.test>\n\nout Thursday afternoon from 1 to close', 'input');
            await click(el, '[data-action="save-request"]');
            document.body.removeChild(el);
            return sent()[0].record;
        };
        const data = center();
        expect(await add({ ...data, center: { ...data.center, closeTime: '17:30' } })).toMatchObject({ teacherId: 't-ben', startDate: '2026-12-10', endDate: null, start: '13:00', end: '17:30' });
        // With no closing time known, no times are guessed.
        expect(await add({ ...data, center: { ...data.center, closeTime: undefined } })).toMatchObject({ startDate: '2026-12-10', start: null, end: null });
    });

    test('nothing pasted, or too much, is refused in words; Close closes it', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        await click(el, '[data-action="save-request"]');
        expect(problems(el, '[data-panel="add"]')).toEqual(['Paste the message, or choose its file.']);
        await setField(panel(el, 'add'), 'textarea', 'x'.repeat(32001), 'input');
        expect(problems(el, '[data-panel="add"]')).toEqual([]);
        await click(el, '[data-action="save-request"]');
        expect(problems(el, '[data-panel="add"]')).toEqual(['The message is longer than 32,000 characters. Paste only the part about the time off.']);
        expect(sent()).toEqual([]);
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect(panel(el, 'add')).toBeNull();
    });

    function chooseFile(el, file) {
        const input = $(el, 'input[type="file"]');
        Object.defineProperty(input, 'files', { value: file ? [file] : [], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
    }
    // FileReader answers later; wait (up to a second) until the box shows something.
    async function settle(el) {
        for (let i = 0; i < 100 && !$(el, 'textarea').value; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    }

    test('an .eml file is read in the browser: its readable part fills the box, saved as an upload', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        const eml = 'From: Dov <dov@center.test>\r\nTo: office@center.test\r\nSubject: Trip\r\nDate: Fri, 4 Dec 2026 09:00:00 -0500\r\n\r\nAway Dec 21-23.\r\n';
        chooseFile(el, new File([eml], 'Away.EML', { type: 'message/rfc822' }));
        await settle(el);
        expect($(el, 'textarea').value).toBe('From: Dov <dov@center.test>\nDate: Fri, 4 Dec 2026 09:00:00 -0500\nSubject: Trip\n\nAway Dec 21-23.');
        expect(text($(el, '[data-panel="add"] p.kv-label'))).toBe('Read from Away.EML. You can change the text before adding it.');
        await click(el, '[data-action="save-request"]');
        expect(sent()[0].record).toMatchObject({ source: 'upload', teacherId: 't-dov', reason: 'Planned leave', startDate: '2026-12-21', endDate: '2026-12-23' });
    });

    test('a .txt file; another kind of file, a file over 1 MB, an unreadable file and no file are handled in words', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        chooseFile(el, new File(['Out tomorrow'], 'note.txt', { type: 'text/plain' }));
        await settle(el);
        expect($(el, 'textarea').value).toBe('Out tomorrow');
        chooseFile(el, new File(['x'], 'photo.png', { type: 'image/png' }));
        await flush();
        expect(problems(el, '[data-panel="add"]')).toEqual(['Choose a .txt or .eml file.']);
        const big = new File(['x'], 'big.txt');
        Object.defineProperty(big, 'size', { value: 2 * 1024 * 1024 });
        chooseFile(el, big);
        await flush();
        expect(problems(el, '[data-panel="add"]')).toEqual(['That file is larger than 1 MB. Paste the message instead.']);
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function fail() {
            this.onerror();
        });
        chooseFile(el, new File(['x'], 'broken.txt'));
        await new Promise((resolve) => setTimeout(resolve, 0)); // the read's answer comes a few steps later
        expect(problems(el, '[data-panel="add"]')).toEqual(["That file couldn't be read. Paste the message instead."]);
        chooseFile(el, null);
        await flush();
        expect($(el, 'textarea').value).toBe('Out tomorrow');
    });

    test('a .txt saved by Notepad as UTF-16 ("Unicode"), as UTF-8 with a byte-order mark, or as Windows-1252 ("ANSI") reads as written', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const message = 'Out Dec 9 \u2013 caf\u00e9 trip, \u201cback\u201d Dec 10';
        const utf16 = Uint8Array.from([0xff, 0xfe, ...Array.from(message).flatMap((ch) => [ch.charCodeAt(0) & 255, ch.charCodeAt(0) >> 8])]);
        chooseFile(el, new File([utf16], 'unicode.txt'));
        await settle(el);
        expect($(el, 'textarea').value).toBe(message);
        await setField(panel(el, 'add'), 'textarea', '', 'input');
        // The byte-order mark isn't part of the message, so an email file starting with one still reads as an email.
        const eml = 'From: Dov <dov@center.test>\r\nSubject: Trip\r\nDate: Fri, 4 Dec 2026 09:00:00 -0500\r\n\r\nAway Dec 21-23.\r\n';
        chooseFile(el, new File([utf8Encode(`\uFEFF${eml}`)], 'bom.eml'));
        await settle(el);
        expect($(el, 'textarea').value).toBe('From: Dov <dov@center.test>\nDate: Fri, 4 Dec 2026 09:00:00 -0500\nSubject: Trip\n\nAway Dec 21-23.');
        await setField(panel(el, 'add'), 'textarea', '', 'input');
        const cp1252 = Uint8Array.from(Array.from(message, (ch) => ({ '\u2013': 0x96, '\u201c': 0x93, '\u201d': 0x94 })[ch] ?? ch.charCodeAt(0)));
        chooseFile(el, new File([cp1252], 'ansi.txt'));
        await settle(el);
        expect($(el, 'textarea').value).toBe(message);
    });

    test('a file reader that gives nothing leaves the box empty, not "null"', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function nothing() {
            Object.defineProperty(this, 'result', { value: null });
            this.onload();
        });
        chooseFile(el, new File([''], 'empty.txt'));
        await flush();
        expect($(el, 'textarea').value).toBe('');
    });
});

describe('LEAVE-53 the note says what is true: forwarding isn\'t set up and the teacher form isn\'t turned on yet (D100, D101)', () => {
    test('LEAVE-53 where requests are chosen and where one is added', async () => {
        const el = render();
        expect(text($(el, '[data-panel="pick"] [data-note="not-built"]'))).toBe("Forwarding emails to Kvell isn't set up yet, and the teacher form isn't turned on yet. For now, paste a message or add its file in Add request.");
        await click(el, '[data-action="add"]');
        expect(text($(el, '[data-panel="add"] [data-note="not-built"]'))).toBe("Forwarding emails to Kvell isn't set up yet, and the teacher form isn't turned on yet. For now, paste a message or add its file here.");
    });
});

describe('LEAVE-15 the absences list', () => {
    test('newest first, with date, teacher, time or whole day, and reason: the only place a reason shows', async () => {
        const el = render();
        await showAbsences(el);
        expect($$(el, 'thead th').map(text)).toEqual(['Date', 'Teacher', 'Time', 'Reason']);
        expect($$(el, 'tbody tr').map((tr) => [...tr.querySelectorAll('td')].slice(0, 4).map(text))).toEqual([
            ['Tue, Dec 8', 'Ana Example', '9:00 AM to 11:00 AM', 'Sick'],
            ['Mon, Dec 7', 'Ben Sample', 'Whole day', REASON],
            ['Mon, Dec 7', 'Cara Float', '1:00 PM to 2:00 PM', '—']
        ]);
        expect($(el, '[role="tab"][data-section="absences"]').getAttribute('aria-selected')).toBe('true');
    });

    test('U8 U24 the list has the house head (its name, count and Record absence) and a caption; no column of buttons (U9)', async () => {
        const el = render();
        await showAbsenceList(el);
        const head = $(el, '[data-section="absences"] .kv-list-head');
        expect([text(head.querySelector('h2')), text(head.querySelector('button')), head.querySelector('button').className]).toEqual(['Absence records · 3', 'Record absence', 'kv-button kv-button_secondary kv-focus']);
        expect([text($(el, 'caption')), $(el, 'caption').className, $$(el, 'tbody tr')[0].querySelectorAll('button').length]).toEqual(['Absence records, latest date first', 'sr', 1]);
        // The filter sits in the card's body, under the head.
        expect(filterBox(el).closest('.filters')).not.toBeNull();
    });

    test('filtered by teacher; an empty list says so', async () => {
        const el = render();
        await showAbsences(el);
        // One type-ahead (U9), named for what it does, with Everyone as its cleared state.
        const box = filterBox(el);
        expect([text(box.closest('.kv-field').querySelector('label')), box.getAttribute('placeholder'), box.value, box.getAttribute('role')]).toEqual(['Show absence records for', 'Everyone', '', 'combobox']);
        box.dispatchEvent(new CustomEvent('focus'));
        await flush();
        expect($$(el, '[data-combo="filter"][role="option"]').map(text)).toEqual(['Everyone', 'Ana Example', 'Ben Sample', 'Cara Float']);
        await pickFilter(el, 't-ben');
        expect([$$(el, 'tbody tr').map((tr) => tr.dataset.id), box.value, box.dataset.chosen]).toEqual([['a-1'], 'Ben Sample', 't-ben']);
        el.data = { ...center(), absences: [] };
        await flush();
        expect(text($(el, '[data-section="absences"] .kv-empty'))).toBe('No absence records for this teacher in these dates.');
        await pickFilter(el, '');
        expect([text($(el, '[data-section="absences"] .kv-empty')), filterBox(el).value]).toEqual(['No absence records in these dates.', '']);
    });

    test('U9 typing in the filter narrows the names; a full name filters, part of one shows everyone, and leaving the box shows who it filters by', async () => {
        const el = render();
        await showAbsences(el);
        await setField(el.shadowRoot, 'input[data-filter="teacher"]', 'an', 'input');
        expect($$(el, '[data-combo="filter"][role="option"]').map(text)).toEqual(['Ana Example']);
        expect($$(el, 'tbody tr')).toHaveLength(3);
        await setField(el.shadowRoot, 'input[data-filter="teacher"]', 'cara float', 'input');
        expect($$(el, 'tbody tr').map((tr) => tr.dataset.id)).toEqual(['a-3']);
        await setField(el.shadowRoot, 'input[data-filter="teacher"]', 'cara f', 'input');
        expect($$(el, 'tbody tr')).toHaveLength(3);
        await setField(el.shadowRoot, 'input[data-filter="teacher"]', 'zzz', 'input');
        expect(text($(el, '.filter [role="status"]'))).toBe('No teacher with an absence here is called that.');
        filterBox(el).dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect([filterBox(el).value, filterBox(el).getAttribute('aria-expanded')]).toEqual(['', 'false']);
        // The keyboard works as in Record absence: Down opens on the one chosen, Enter chooses.
        await pickFilter(el, 't-cara');
        const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
        filterBox(el).dispatchEvent(down);
        await flush();
        expect(text($$(el, '[data-combo="filter"][role="option"]').find((o) => o.getAttribute('aria-selected') === 'true'))).toBe('Cara Float');
        filterBox(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
        await flush();
        filterBox(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await flush();
        expect([filterBox(el).dataset.chosen, filterBox(el).value]).toEqual(['t-ben', 'Ben Sample']);
    });

    test('the dates held are named; odd records show as stored, never an id', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2026-12-31' } });
        data.teachers.push({ id: 't-gone', name: '  ', active: false });
        data.absences = [
            { id: 'x1', teacherId: 't-gone', date: '2026-12-02', start: '9am', end: null, reason: '  ' },
            { id: 'x2', teacherId: 't-missing', date: 'not a date' },
            { id: 'x3', teacherId: 't-ana', date: '2026-12-02', start: '10:00', end: '11:00' },
            { id: 'x4', teacherId: 't-ana', date: '2026-12-02', start: '08:00', end: '09:00' },
            { id: 'x5', teacherId: 't-ana', date: '2026-12-02', start: null, end: '10:00' },
            { id: 'x6', teacherId: 't-ana' },
            { id: 'x7', teacherId: 't-ana' }
        ];
        data.teachers.push({ id: 't-blank', name: '', active: true });
        const el = render(data);
        await showAbsences(el);
        expect(text($(el, '.range-row .kv-status'))).toBe('Showing what is held from Tue, Dec 1 to Thu, Dec 31.');
        expect($$(el, 'tbody tr').map((tr) => [...tr.querySelectorAll('td')].slice(0, 4).map(text))).toEqual([
            ['not a date', '(no name)', 'Whole day', '—'],
            ['Wed, Dec 2', '(no name) (inactive)', '9am to ?', '—'],
            ['Wed, Dec 2', 'Ana Example', '? to 10:00', '—'],
            ['Wed, Dec 2', 'Ana Example', '8:00 AM to 9:00 AM', '—'],
            ['Wed, Dec 2', 'Ana Example', '10:00 AM to 11:00 AM', '—'],
            ['No date', 'Ana Example', 'Whole day', '—'],
            ['No date', 'Ana Example', 'Whole day', '—']
        ]);
        expect(await offered(panel(el, 'record'))).toEqual(['(no name)', 'Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
    });
});

describe('LEAVE-15 every absence can be reached: Earlier and Later move the dates held', () => {
    const asks = (el) => {
        const handler = jest.fn();
        el.addEventListener('needdata', handler);
        return () => handler.mock.calls.map((c) => c[0].detail);
    };

    test('Earlier asks for the dates just before those held, Later for those just after, and it says so until they arrive', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2027-01-07' } });
        const el = render(data);
        const asked = asks(el);
        await showAbsences(el);
        const earlier = $(el, '[data-action="earlier"]');
        expect([text(earlier), earlier.getAttribute('aria-label')]).toEqual(['Earlier', 'Show the absence records before Tue, Dec 1']);
        expect($(el, '[data-action="later"]').getAttribute('aria-label')).toBe('Show the absence records after Thu, Jan 7');
        expect($(el, '.range-row .kv-status').getAttribute('role')).toBe('status');
        await click(el, '[data-action="earlier"]');
        // A load around Oct 30 holds up to Nov 30, the day before those held now.
        expect(asked()).toEqual([{ date: '2026-10-30' }]);
        expect(text($(el, '.range-row .kv-status'))).toBe('Loading the absence records before Tue, Dec 1…');
        // Other records arriving for the same dates (a save's reload) don't end the wait.
        el.data = { ...data };
        await flush();
        expect(text($(el, '.range-row .kv-status'))).toBe('Loading the absence records before Tue, Dec 1…');
        el.data = { ...data, range: { from: '2026-10-01', to: '2026-11-30' }, absences: [{ id: 'old', teacherId: 't-ana', date: '2026-10-14', start: null, end: null, reason: 'Sick' }] };
        await flush();
        expect(text($(el, '.range-row .kv-status'))).toBe('Showing what is held from Thu, Oct 1 to Mon, Nov 30.');
        expect($$(el, 'tbody tr').map((tr) => tr.dataset.id)).toEqual(['old']);
        await click(el, '[data-action="later"]');
        // A load around Dec 8 starts by Dec 1, the day after those held now.
        expect(asked()[1]).toEqual({ date: '2026-12-08' });
        expect(text($(el, '.range-row .kv-status'))).toBe('Loading the absence records after Mon, Nov 30…');
    });

    test('with no dates held (the preview) there is nothing to move', async () => {
        const el = render(center({ range: { from: 'not a date', to: '2026-12-31' } }));
        await showAbsences(el);
        expect($(el, '[data-action="earlier"]')).toBeNull();
        const none = render(center());
        await showAbsences(none);
        expect($(none, '.range-row .kv-status')).toBeNull();
    });
});

describe('LEAVE-16 recording an absence: checked in words, saved without a preview (D37)', () => {
    test('teacher found by search, date, times and a reason from the center\'s list; one click saves it', async () => {
        const el = render();
        const sent = saves(el);
        await showAbsences(el);
        const form = panel(el, 'record');
        expect(text(form.querySelector('h2'))).toBe('Record absence');
        expect(form.querySelector('input[data-field="date"]').value).toBe(MONDAY);
        // One type-ahead field: part of a name lists who has it; choosing one fills in their name.
        await setField(form, 'input[data-field="teacherId"]', 'BEN', 'input');
        expect([...form.querySelectorAll('[role="option"]')].map(text)).toEqual(['Ben Sample']);
        expect(teacherBox(form).getAttribute('aria-expanded')).toBe('true');
        form.querySelector('[role="option"][data-id="t-ben"]').click();
        await flush();
        expect([teacherBox(form).value, chosenTeacher(form), teacherBox(form).getAttribute('aria-expanded')]).toEqual(['Ben Sample', 't-ben', 'false']);
        expect(form.querySelector('[role="listbox"]').hidden).toBe(true);
        await setField(form, 'input[data-field="date"]', '2026-12-09');
        await setField(form, 'input[data-field="wholeDay"]', false);
        await setField(form, 'input[data-field="start"]', '09:00');
        await setField(form, 'input[data-field="end"]', '10:30');
        expect([...form.querySelector('select[data-field="reason"]').options].map((o) => o.textContent)).toEqual(['None given', 'Sick', 'Planned leave']);
        await setField(form, 'select[data-field="reason"]', 'Planned leave');
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ben', date: '2026-12-09', start: '09:00', end: '10:30', reason: 'Planned leave' }, token: expect.any(String) }]);
        expect(text($(el, '.note span'))).toBe('Saving: Ben Sample, Wed, Dec 9, 9:00 AM to 10:30 AM…');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toMatch(/^Saved: Ben Sample, Wed, Dec 9, 9:00 AM to 10:30 AM\. /);
        // LEAVE-60: the form closes after a save; opened again, it is empty on the same date.
        expect(panel(el, 'record')).toBeNull();
        await click(el, '[data-action="record"]');
        expect([teacherBox(panel(el, 'record')).value, chosenTeacher(panel(el, 'record'))]).toEqual(['', '']);
        expect(panel(el, 'record').querySelector('input[data-field="date"]').value).toBe('2026-12-09');
    });

    test('missing teacher, date or times, and a clash with one already recorded, are said in words', async () => {
        const el = render(center({ range: { from: '2026-12-01', to: '2026-12-31' } }));
        const sent = saves(el);
        await showAbsences(el);
        const form = panel(el, 'record');
        await setField(form, 'input[data-field="date"]', '');
        await setField(form, 'input[data-field="wholeDay"]', false);
        await setField(form, 'input[data-field="start"]', '10:00');
        await setField(form, 'input[data-field="end"]', '09:00');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Choose who is absent.', 'Enter the date.', 'The end time must be after the start time.']);
        await pickTeacher(form, 't-ana');
        await setField(form, 'input[data-field="date"]', '2026-12-08');
        await setField(form, 'input[data-field="start"]', '10:30');
        await setField(form, 'input[data-field="end"]', '12:00');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Ana Example is already absent at that time on Tue, Dec 8.']);
        expect(sent()).toEqual([]);
        await setField(form, 'input[data-field="start"]', '11:00');
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toHaveLength(1);
        expect($(el, '[data-panel="record"] .errors')).toBeNull();
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toMatch(/^Saved: Ana Example, Tue, Dec 8, 11:00 AM to 12:00 PM\. /);
    });

    test('with no reasons set up it says where they are kept, and saves with none', async () => {
        const data = center();
        delete data.center.absenceReasons;
        delete data.absences;
        const el = render(data);
        const sent = saves(el);
        await showAbsences(el);
        expect(text($(el, '[data-panel="record"] select[data-field="reason"] + *') ?? $$(el, '[data-panel="record"] p.kv-label')[0])).toBe('No reason list is set up yet; it is kept in Setup.');
        await pickTeacher(panel(el, 'record'), 't-dov');
        await click(el, '[data-action="save-absence"]');
        expect(sent()[0].record).toEqual({ teacherId: 't-dov', date: MONDAY, start: null, end: null, reason: null });
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toMatch(/^Saved: Dov Test, Mon, Dec 7, whole day\. /);
    });

    test('inactive teachers are not offered for a new absence', async () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-dov' ? { ...t, active: false } : t));
        const el = render(data);
        await showAbsences(el);
        expect(await offered(panel(el, 'record'))).toEqual(['Ana Example', 'Ben Sample', 'Cara Float']);
        // Typed in full, an inactive teacher's name chooses no one.
        await setField(panel(el, 'record'), 'input[data-field="teacherId"]', 'Dov Test', 'input');
        expect([chosenTeacher(panel(el, 'record')), await offered(panel(el, 'record')), text($(el, '[data-panel="record"] .combo [role="status"]'))]).toEqual(['', [], 'No active teacher is called that.']);
    });
});

describe('LEAVE-22 a day outside the records held is checked before anything is saved', () => {
    const asks = (el) => {
        const handler = jest.fn();
        el.addEventListener('needdata', handler);
        return () => handler.mock.calls.map((c) => (c[0].detail.to ? `${c[0].detail.date} to ${c[0].detail.to}` : c[0].detail.date));
    };

    test('Record absence: a date outside them is asked for and refused in words, then saved once it is held', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2026-12-31' } });
        const el = render(data);
        const sent = saves(el);
        const asked = asks(el);
        await showAbsences(el);
        const form = panel(el, 'record');
        await pickTeacher(form, 't-ana');
        await setField(form, 'input[data-field="date"]', '2027-01-20');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Kvell is loading the absence records for Wed, Jan 20 to check it against what is already recorded. Press Save again in a moment.']);
        expect([sent(), asked()]).toEqual([[], ['2027-01-20']]);
        // Its records arrive, holding an absence that day: the clash is now seen.
        el.data = { ...data, range: { from: '2027-01-01', to: '2027-02-20' }, absences: [{ id: 'j1', teacherId: 't-ana', date: '2027-01-20', start: null, end: null }] };
        await flush();
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Ana Example is already absent at that time on Wed, Jan 20.']);
        el.data = { ...data, range: { from: '2027-01-01', to: '2027-02-20' }, absences: [] };
        await flush();
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: '2027-01-20', start: null, end: null, reason: null }, token: expect.any(String) }]);
    });

    test('Accept: days outside them are asked for and refused in words; once held, they are checked and recorded', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2027-01-07' } });
        data.requests[0] = { ...data.requests[0], startDate: '2027-01-11', endDate: '2027-01-12', start: null, end: null };
        const el = render(data);
        const sent = saves(el);
        const asked = asks(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Kvell is loading the absence records for Mon, Jan 11 to Tue, Jan 12 to check them against what is already recorded. Press Accept again in a moment.']);
        expect([sent(), asked()]).toEqual([[], ['2027-01-11 to 2027-01-12']]);
        el.data = { ...data, range: { from: '2027-01-01', to: '2027-02-11' }, absences: [{ id: 'j1', teacherId: 't-ana', date: '2027-01-11', start: null, end: null }] };
        await flush();
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.map((c) => c.record.date ?? c.record.status)).toEqual(['2027-01-12', 'accepted']);
    });

    test('Accept: a request starting inside them and ending just outside asks for its first day to its last, and one more press accepts it', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2026-12-31' } });
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-28', endDate: '2027-01-05', start: null, end: null };
        const el = render(data);
        const sent = saves(el);
        const asked = asks(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Kvell is loading the absence records for Fri, Jan 1 to Tue, Jan 5 to check them against what is already recorded. Press Accept again in a moment.']);
        expect([sent(), asked()]).toEqual([[], ['2026-12-28 to 2027-01-05']]);
        // Still loading: pressed again, it says so again rather than giving up.
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Kvell is loading the absence records for Fri, Jan 1 to Tue, Jan 5 to check them against what is already recorded. Press Accept again in a moment.']);
        // The load around the first day holds it to 31 days after: the next press accepts.
        el.data = { ...data, range: { from: '2026-12-01', to: '2027-01-28' } };
        await flush();
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.map((c) => c.record.date ?? c.record.status)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-04', '2027-01-05', 'accepted']);
        await answer(el, sent()[0]);
        // One day outside is named on its own.
        await choose(el, 'rq-2');
        await pickTeacher(panel(el, 'request'), 't-cara');
        await setField(panel(el, 'request'), 'input[data-field="startDate"]', '2027-01-28');
        await setField(panel(el, 'request'), 'input[data-field="endDate"]', '2027-01-29');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Kvell is loading the absence records for Fri, Jan 29 to check them against what is already recorded. Press Accept again in a moment.']);
    });

    test('Accept: a request longer than one load can hold is refused at once, saying what to do', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2026-12-31' } });
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-28', endDate: '2027-01-29', start: null, end: null };
        const el = render(data);
        const sent = saves(el);
        const asked = asks(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual([
            "Kvell can't hold all of these days at once to check them against the absence records (it can hold Mon, Dec 28 to Thu, Jan 28). Shorten this request to those dates and accept it, then add the rest as a request of its own."
        ]);
        expect([sent(), asked()]).toEqual([[], []]);
        // To the 31st day after the first, it asks instead.
        await setField(panel(el, 'request'), 'input[data-field="endDate"]', '2027-01-28');
        await click(el, '[data-action="accept"]');
        expect(asked()).toEqual(['2026-12-28 to 2027-01-28']);
    });

    test('the frame passes the ask on to whatever holds the records, as asked', async () => {
        // Today's records are held (the month from its 1st and 31 days on), so only Accept asks.
        const data = center({ range: { from: '2026-12-01', to: '2027-01-07' } });
        data.requests[0] = { ...data.requests[0], startDate: '2027-02-02', start: null, end: null };
        const app = createElement('c-kvell-app', { is: KvellApp });
        app.data = data;
        app.today = MONDAY;
        document.body.appendChild(app);
        const asked = jest.fn();
        app.addEventListener('needdata', asked);
        app.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave' } }));
        await flush();
        const leave = app.shadowRoot.querySelector('c-kvell-leave');
        leave.shadowRoot.querySelector('.kv-row[data-id="rq-1"]').click();
        await flush();
        leave.shadowRoot.querySelector('[data-action="accept"]').click();
        await flush();
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2027-02-02', to: '2027-02-02' }]);
    });
});

describe('opened for a request or a teacher', () => {
    test('SHOW-17 a request opened from the home is chosen on Requests, under New, whatever was showing', async () => {
        const el = render();
        await showAbsences(el);
        el.requestId = 'rq-2';
        await flush();
        expect(rows(el).find((r) => r.getAttribute('aria-pressed') === 'true').dataset.id).toBe('rq-2');
        expect($(el, '[data-filter="status"][data-key="new"]').getAttribute('aria-checked')).toBe('true');
        el.requestId = null;
        await flush();
        expect([el.requestId, rows(el).find((r) => r.getAttribute('aria-pressed') === 'true').dataset.id]).toEqual([null, 'rq-2']);
    });

    test('TEACH-23 a teacher sent to Leave is chosen in Record absence once the records show them active; nobody otherwise', async () => {
        const el = createElement('c-kvell-leave', { is: KvellLeave });
        el.teacherId = 't-cara'; // before the records arrive: chosen when they do
        el.data = center();
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        const select = () => ({ value: chosenTeacher(panel(el, 'record')) });
        expect([el.teacherId, select().value, teacherBox(panel(el, 'record')).value]).toEqual(['t-cara', 't-cara', 'Cara Float']);
        // The admin chooses someone else; new records don't put the first teacher back.
        await pickTeacher(panel(el, 'record'), 't-dov');
        el.data = center();
        await flush();
        expect(select().value).toBe('t-dov');
        const inactive = render(center({ teachers: [...center().teachers, { id: 't-gone', name: 'Gone Away', active: false }] }));
        inactive.teacherId = 't-gone';
        await flush();
        expect(chosenTeacher(panel(inactive, 'record'))).toBe('');
        inactive.teacherId = '';
        expect(inactive.teacherId).toBeNull();
    });
});

describe('SHOW-92 asked by Today, Time off opens Record absence dated today with focus on the teacher field', () => {
    test('SHOW-92 the absences open on a new absence, its date as asked, the reason chosen only when the center\'s list has it', async () => {
        const el = createElement('c-kvell-leave', { is: KvellLeave });
        el.recordAbsence = { date: MONDAY, reason: 'Sick' }; // before the records arrive: opened when they do
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        expect(panel(el, 'record')).toBeNull();
        el.data = center();
        await flush();
        const form = panel(el, 'record');
        expect([
            $(el, '[role="tab"][data-section="absences"]').getAttribute('aria-selected'),
            text(form.querySelector('h2')),
            form.querySelector('[data-field="date"]').value,
            form.querySelector('[data-field="reason"]').value,
            chosenTeacher(form),
            el.shadowRoot.activeElement === teacherBox(form)
        ]).toEqual(['true', 'Record absence', MONDAY, 'Sick', '', true]);
        // A reason the center's list doesn't have is not chosen; the date asked for is kept.
        const other = render();
        other.recordAbsence = { date: '2026-12-08', reason: 'Flu' };
        await flush();
        const otherForm = panel(other, 'record');
        expect([otherForm.querySelector('[data-field="date"]').value, otherForm.querySelector('[data-field="reason"]').value, other.recordAbsence]).toEqual(['2026-12-08', '', { date: '2026-12-08', reason: 'Flu' }]);
        // Nothing asked: it opens as usual, on the requests.
        const plain = render();
        plain.recordAbsence = null;
        await flush();
        expect([plain.recordAbsence, panel(plain, 'record'), Boolean($(plain, '[data-section="requests"].kv-split'))]).toEqual([null, null, true]);
    });
});

describe('SHOW-92 a teacher found on Today comes chosen in Record absence (U8)', () => {
    test('SHOW-92 the teacher found is chosen, with today\'s date and the reason, and focus goes on to the date; someone not active is not chosen', async () => {
        const el = render();
        el.recordAbsence = { date: MONDAY, reason: 'Sick', teacherId: 't-ben' };
        await flush();
        await flush();
        const form = panel(el, 'record');
        expect([chosenTeacher(form), form.querySelector('[data-field="date"]').value, form.querySelector('[data-field="reason"]').value, el.shadowRoot.activeElement === form.querySelector('[data-field="date"]')])
            .toEqual(['t-ben', MONDAY, 'Sick', true]);
        const gone = render();
        gone.recordAbsence = { date: MONDAY, reason: '', teacherId: 't-nobody' };
        await flush();
        expect([chosenTeacher(panel(gone, 'record')), gone.shadowRoot.activeElement === teacherBox(panel(gone, 'record'))]).toEqual(['', true]);
    });
});

describe('LEAVE-17 removing an absence asks first', () => {
    test('LEAVE-16 U9 a row is chosen to open it in the side panel; Remove there asks first, Keep or Escape leaves it, Remove removes it', async () => {
        const el = render();
        const sent = saves(el);
        await showAbsences(el);
        // The whole row is pressable; its one Tab stop is the teacher's name.
        $(el, 'tr[data-id="a-1"] td').click();
        await flush();
        const form = () => panel(el, 'record');
        expect([text(form().querySelector('h2')), $(el, 'tr[data-id="a-1"]').className]).toEqual(['Ben Sample', 'kv-selected']);
        const ask = form().querySelector('[data-action="ask-remove"]');
        expect([ask.getAttribute('aria-label'), ask.className]).toEqual(["Remove Ben Sample's absence on Mon, Dec 7", 'kv-button kv-button_text kv-focus remove']);
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        expect([text(form().querySelector('.kv-ask p')), form().querySelector('.kv-ask').getAttribute('aria-label'), el.shadowRoot.activeElement === form().querySelector('[data-action="remove"]')]).toEqual(['Remove this absence?', 'Remove this absence?', true]);
        await click(el, '[data-panel="record"] [data-action="keep"]');
        expect([form().querySelector('.kv-ask'), el.shadowRoot.activeElement === form().querySelector('[data-action="ask-remove"]'), sent()]).toEqual([null, true, []]);
        // Escape on the question keeps it, and keeps the panel open.
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        form().querySelector('[data-action="remove"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flush();
        expect([form().querySelector('.kv-ask'), text(form().querySelector('h2')), sent()]).toEqual([null, 'Ben Sample', []]);
        // Changing the filter drops the question.
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        await pickFilter(el, '');
        expect(form().querySelector('.kv-ask')).toBeNull();
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        await click(el, '[data-panel="record"] [data-action="remove"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'absence', id: 'a-1' }]);
        expect(text($(el, '.note span'))).toBe('Absence removed.');
        expect([form(), $(el, '[data-action="openday"]')]).toEqual([null, null]);
        // Recording a new one offers no Remove.
        await click(el, '[data-action="record"]');
        expect(form().querySelector('[data-action="ask-remove"]')).toBeNull();
    });
});

describe('LEAVE-18 Kvell never suggests who should cover (D23)', () => {
    test('neither section names anyone to cover or ranks anyone', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        const words = () => el.shadowRoot.textContent.toLowerCase();
        expect(words()).not.toMatch(/suggest|recommend|best|could cover|should cover|available to cover/);
        await showAbsences(el);
        expect(words()).not.toMatch(/suggest|recommend|best|could cover|should cover|available to cover/);
        expect(sent()[0].changes.every((c) => c.type === 'saveRecord' && ['absence', 'request'].includes(c.kind))).toBe(true);
    });
});

describe('LEAVE-19 the center\'s own words', () => {
    test('teacher, absence, absent and reason are the center\'s', async () => {
        const words = { teacher: 'educator', teachers: 'educators', absence: 'time off', absent: 'off', reason: 'why' };
        const el = render(center({ words }));
        await choose(el, 'rq-2');
        expect(text($(el, '[data-panel="request"] h2'))).toBe('stranger@else.test (no educator matched)');
        expect(text(panel(el, 'request').querySelector('.combo label'))).toBe('Educator it is from (required)');
        expect(text($$(el, '[data-panel="request"] .panel > p.kv-label').at(-2))).toBe('Accept records the time off for each open day.');
        await showAbsences(el);
        expect(text($(el, '[role="tab"][data-section="absences"]'))).toBe('Time off records');
        expect($$(el, 'thead th').map(text)).toEqual(['Date', 'Educator', 'Time', 'Why']);
        expect(text(panel(el, 'record').querySelector('h2'))).toBe('Record time off');
        expect(text(panel(el, 'record').querySelector('.combo label'))).toBe('Educator (required)');
        await pickTeacher(panel(el, 'record'), 't-ana');
        await setField(panel(el, 'record'), 'input[data-field="date"]', '2026-12-08');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Ana Example is already off at that time on Tue, Dec 8.']);
    });

    test('the teacher form, the note that it is not built and the screen\'s name use the center\'s words', async () => {
        const words = { teacher: 'educator', absence: 'time off' };
        const el = render(center({ words }));
        expect($(el, 'section').getAttribute('aria-label')).toBe('Time off: requests and time off records');
        expect(text($(el, '[data-panel="pick"] [data-note="not-built"]'))).toBe("Forwarding emails to Kvell isn't set up yet, and the educator form isn't turned on yet. For now, paste a message or add its file in Add request.");
        await click(el, '[data-filter="status"][data-key="setAside"]');
        expect([...rows(el)[0].querySelectorAll('.kv-row-what span')].map(text)).toEqual(['Thu, Dec 10', 'Educator form']);
        await choose(el, 'rq-3');
        expect(text(panel(el, 'request').querySelector('.kv-panel-head + .kv-label'))).toBe('Educator form');
        const plain = render();
        expect(plain.shadowRoot.querySelector('section').getAttribute('aria-label')).toBe('Time off: requests and absence records');
    });
});

describe('LEAVE-20 usable by keyboard and screen reader', () => {
    async function everyState(check) {
        const el = render();
        check(el);
        await choose(el, 'rq-1');
        check(el);
        await click(el, '[data-action="add"]');
        check(el);
        await showAbsences(el);
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        await setField(panel(el, 'record'), 'input[data-field="wholeDay"]', false);
        check(el);
    }

    test('every control is a real button with a name, and every input has a label', async () => {
        await everyState((el) => {
            for (const b of $$(el, 'button')) expect([b.outerHTML, Boolean((b.getAttribute('aria-label') || b.textContent).trim())]).toEqual([b.outerHTML, true]);
            // The browser's own file chooser is hidden from everyone (its button is named instead, U16).
            for (const field of $$(el, 'input:not([aria-hidden="true"]), select, textarea')) {
                // Wrapped in its label, or (the teacher type-ahead) named by a label for it.
                const label = field.closest('label') ?? $(el, `label[for="${field.id}"]`);
                expect([field.outerHTML, Boolean(label && (label.querySelector('span') ?? label).textContent.trim())]).toEqual([field.outerHTML, true]);
            }
            for (const b of $$(el, 'button')) expect([b.outerHTML, /kv-focus|kv-button/.test(b.className)]).toEqual([b.outerHTML, true]);
        });
    });

    test('groups of toggles are named, and what was done is announced', async () => {
        const el = render();
        expect($$(el, '[role="tablist"]').map((g) => g.getAttribute('aria-label'))).toEqual(['Show']);
        expect($$(el, '[role="radiogroup"]').map((g) => text($(el, `[id="${g.getAttribute('aria-labelledby')}"]`)))).toEqual(['Reason', 'Status']);
        await choose(el, 'rq-1');
        // The message is a named region that can be reached and scrolled by keyboard.
        expect([$(el, '.message').getAttribute('tabindex'), $(el, '.message').getAttribute('role'), $(el, '.message').getAttribute('aria-label')]).toEqual(['0', 'region', 'The message']);
        await click(el, '[data-action="accept"]');
        expect($(el, '.note').getAttribute('role')).toBe('status');
        // The button pressed may be gone afterwards (accepted, removed): focus moves to what was done.
        expect(el.shadowRoot.activeElement).toBe($(el, '.note'));
        await showAbsences(el);
        // Remove asks in place of the button pressed, so focus moves to its answer; Keep brings it back.
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-panel="record"] [data-action="remove"]'));
        await click(el, '[data-panel="record"] [data-action="keep"]');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-panel="record"] [data-action="ask-remove"]'));
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        await click(el, '[data-panel="record"] [data-action="remove"]');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="record"]'));
    });

    const key = async (node, k) => {
        node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));
        await flush();
    };

    test('Escape closes Add a request, with focus back on Add a request; Close does the same', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const box = panel(el, 'add').querySelector('textarea');
        await key(box, 'a');
        expect(panel(el, 'add')).not.toBeNull();
        await key(box, 'Escape');
        expect(panel(el, 'add')).toBeNull();
        expect(panel(el, 'pick')).not.toBeNull();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="add"]'));
        await click(el, '[data-action="add"]');
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect(panel(el, 'add')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="add"]'));
    });

    test('Escape in the editor closes it, with focus back on the row\'s name; other keys do nothing', async () => {
        const el = render();
        await showAbsences(el);
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        await key(panel(el, 'record').querySelector('input[data-field="date"]'), 'Tab');
        expect(panel(el, 'record')).not.toBeNull();
        await key(panel(el, 'record').querySelector('input[data-field="date"]'), 'Escape');
        expect([panel(el, 'record'), el.shadowRoot.activeElement === $(el, 'tr[data-id="a-1"] [data-action="change"]')]).toEqual([null, true]);
    });
});

describe('LEAVE-23 given a teacher, the Time off screen opens on recording their absence', () => {
    test('the absences open with that teacher chosen in Record absence and in the list, even with nothing recorded', async () => {
        const el = createElement('c-kvell-leave', { is: KvellLeave });
        el.data = center();
        el.today = MONDAY;
        el.teacherId = 't-dov';
        document.body.appendChild(el);
        await flush();
        expect(el.teacherId).toBe('t-dov');
        expect([$(el, '[role="tab"][data-section="absences"]').getAttribute('aria-selected'), Boolean(panel(el, 'record')), $(el, '[data-section="requests"].kv-split')]).toEqual(['true', true, null]);
        const form = panel(el, 'record');
        expect([chosenTeacher(form), teacherBox(form).value]).toEqual(['t-dov', 'Dov Test']);
        // Dov has nothing recorded in these dates: the filter still names him, and the list says so.
        const filter = filterBox(el);
        expect([filter.dataset.chosen, filter.value]).toEqual(['t-dov', 'Dov Test']);
        expect(text($(el, '[data-section="absences"] .kv-empty'))).toBe('No absence records for this teacher in these dates.');
        const sent = saves(el);
        await click(el, '[data-action="save-absence"]');
        expect(sent()[0].record).toEqual({ teacherId: 't-dov', date: MONDAY, start: null, end: null, reason: null });
    });

    test('with no teacher given it opens on the requests; an inactive teacher is not chosen and Save refuses in words', async () => {
        const el = render();
        el.teacherId = null;
        await flush();
        expect([el.teacherId, Boolean($(el, '[data-section="requests"].kv-split'))]).toEqual([null, true]);
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-dov' ? { ...t, active: false } : t));
        const old = render(data);
        old.teacherId = 't-dov';
        await flush();
        const sent = saves(old);
        expect([chosenTeacher(panel(old, 'record')), teacherBox(panel(old, 'record')).value]).toEqual(['', '']);
        await click(old, '[data-action="save-absence"]');
        expect([problems(old, '[data-panel="record"]'), sent()]).toEqual([['Choose who is absent.'], []]);
    });
});

describe('LEAVE-24 a refusal is tied to the field it is about, and focus moves there', () => {
    // A field may be described by a hint as well; its error is the description that is a .kv-error.
    const errorOf = (el, control) => [
        control.getAttribute('aria-invalid'),
        control
            .getAttribute('aria-describedby')
            .split(' ')
            .map((id) => $(el, `[id="${id}"]`))
            .filter((node) => node.classList.contains('kv-error'))
            .map(text)
            .join(' ')
    ];
    const summary = (el, scope) => $$(el, `${scope} [role="alert"] li, ${scope} p[role="alert"]`).map(text);

    test('Record absence: each field marked and described by its error, a short summary, and focus on the first one', async () => {
        const el = render(center({ range: { from: '2026-12-01', to: '2026-12-31' } }));
        await showAbsences(el);
        const form = panel(el, 'record');
        const field = (name) => form.querySelector(`[data-field="${name}"]`);
        expect(errorOf(el, field('teacherId'))).toEqual(['false', '']);
        await setField(form, 'input[data-field="date"]', '');
        await setField(form, 'input[data-field="wholeDay"]', false);
        await click(el, '[data-action="save-absence"]');
        await flush();
        expect([errorOf(el, field('teacherId')), errorOf(el, field('date')), errorOf(el, field('start')), errorOf(el, field('end'))]).toEqual([
            ['true', 'Choose who is absent.'],
            ['true', 'Enter the date.'],
            ['true', 'Enter a start and an end time, or choose whole day.'],
            ['true', 'Enter a start and an end time, or choose whole day.']
        ]);
        expect(summary(el, '[data-panel="record"]')).toEqual(['Check the 3 marked fields.']);
        expect(el.shadowRoot.activeElement).toBe(field('teacherId'));
        // Fixed fields lose their mark on the next press; a clash is the date's.
        await pickTeacher(form, 't-ana');
        await setField(form, 'input[data-field="date"]', '2026-12-08');
        await setField(form, 'input[data-field="start"]', '10:30');
        await setField(form, 'input[data-field="end"]', '12:00');
        await click(el, '[data-action="save-absence"]');
        await flush();
        expect([errorOf(el, field('teacherId')), errorOf(el, field('date')), errorOf(el, field('start'))]).toEqual([['false', ''], ['true', 'Ana Example is already absent at that time on Tue, Dec 8.'], ['false', '']]);
        expect(summary(el, '[data-panel="record"]')).toEqual(['Check the marked field.']);
        expect(el.shadowRoot.activeElement).toBe(field('date'));
    });

    test('a refusal about no one field (records still loading) is said in full in the summary and leaves focus where it is', async () => {
        const el = render(center({ range: { from: '2026-12-01', to: '2026-12-31' } }));
        await showAbsences(el);
        const form = panel(el, 'record');
        await pickTeacher(form, 't-ana');
        await setField(form, 'input[data-field="date"]', '2027-01-20');
        const save = $(el, '[data-action="save-absence"]');
        save.focus();
        save.click();
        await flush();
        await flush();
        expect(summary(el, '[data-panel="record"]')).toEqual(['Kvell is loading the absence records for Wed, Jan 20 to check it against what is already recorded. Press Save again in a moment.']);
        expect($$(el, '[data-panel="record"] [aria-invalid="true"]')).toEqual([]);
        expect(el.shadowRoot.activeElement).toBe(save);
    });

    test('Accept and Save changes: the teacher, days and times are marked; days partly recorded stay in the summary', async () => {
        const el = render();
        await choose(el, 'rq-5');
        const p = panel(el, 'request');
        const field = (name) => p.querySelector(`[data-field="${name}"]`);
        await click(el, '[data-action="accept"]');
        await flush();
        expect([errorOf(el, field('teacherId')), errorOf(el, field('startDate')), errorOf(el, field('endDate'))]).toEqual([
            ['true', 'Choose the teacher it is from.'],
            ['true', 'Enter the first day.'],
            ['false', '']
        ]);
        expect(summary(el, '[data-panel="request"]')).toEqual(['Check the 2 marked fields.']);
        expect(el.shadowRoot.activeElement).toBe(field('teacherId'));
        await setField(p, 'input[data-field="startDate"]', '2026-12-10');
        await setField(p, 'input[data-field="endDate"]', '2026-12-09');
        await setField(p, 'input[data-field="wholeDay"]', false);
        await setField(p, 'input[data-field="start"]', '10:00');
        await setField(p, 'input[data-field="end"]', '09:00');
        await click(el, '[data-action="save-changes"]');
        await flush();
        expect([errorOf(el, field('teacherId')), errorOf(el, field('endDate')), errorOf(el, field('start')), errorOf(el, field('end'))]).toEqual([
            ['false', ''],
            ['true', 'The last day is before the first day.'],
            ['true', 'The end time must be after the start time.'],
            ['true', 'The end time must be after the start time.']
        ]);
        expect(el.shadowRoot.activeElement).toBe(field('endDate'));
        // A day already partly recorded is about the request's days as a whole: summary only.
        const data = center();
        data.absences.push({ id: 'a-7', teacherId: 't-ana', date: '2026-12-09', start: '09:00', end: '11:00' });
        data.requests[0] = { ...data.requests[0], start: null, end: null };
        const other = render(data);
        await choose(other, 'rq-1');
        await click(other, '[data-action="accept"]');
        expect([summary(other, '[data-panel="request"]').length, $$(other, '[data-panel="request"] [aria-invalid="true"]')]).toEqual([1, []]);
    });

    test('Add a request: the message box or the file chooser is marked and focused', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const box = $(el, 'textarea[data-field="text"]');
        // The file chooser the admin uses is its button (U16); the browser's own input is hidden.
        const input = $(el, 'input[data-field="file"]');
        const file = $(el, '[data-action="choose-file"]');
        expect([errorOf(el, box), errorOf(el, file), summary(el, '[data-panel="add"]')]).toEqual([['false', ''], ['false', ''], []]);
        await click(el, '[data-action="save-request"]');
        await flush();
        expect([errorOf(el, box), errorOf(el, file), summary(el, '[data-panel="add"]')]).toEqual([['true', 'Paste the message, or choose its file.'], ['false', ''], ['Check the marked field.']]);
        expect(el.shadowRoot.activeElement).toBe(box);
        Object.defineProperty(input, 'files', { value: [new File(['x'], 'photo.png')], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
        await flush();
        await flush();
        expect([errorOf(el, box), errorOf(el, file)]).toEqual([['false', ''], ['true', 'Choose a .txt or .eml file.']]);
        expect(el.shadowRoot.activeElement).toBe(file);
        await setField(panel(el, 'add'), 'textarea', 'Out tomorrow', 'input');
        expect([errorOf(el, file), summary(el, '[data-panel="add"]')]).toEqual([['false', ''], []]);
    });

    test('fields show only their own focus look; buttons, checkboxes and the message take the ring', async () => {
        const el = render();
        const check = () => {
            for (const f of $$(el, '.kv-input, .kv-select, .kv-textarea')) expect([f.outerHTML.slice(0, 60), f.classList.contains('kv-focus')]).toEqual([f.outerHTML.slice(0, 60), false]);
            for (const c of $$(el, 'input[type="checkbox"]')) expect(c.classList.contains('kv-focus')).toBe(true);
        };
        await choose(el, 'rq-1');
        check();
        await click(el, '[data-action="add"]');
        check();
        await showAbsences(el);
        await setField(panel(el, 'record'), 'input[data-field="wholeDay"]', false);
        check();
        expect($$(el, '.kv-input, .kv-select').length).toBeGreaterThan(5);
    });
});

describe('LEAVE-21 odd or missing data never breaks the screen', () => {
    test('no data shows nothing; a center with no lists shows empty sections in words', async () => {
        const el = render(null, undefined);
        expect($(el, '.screen')).toBeNull();
        el.data = {};
        await flush();
        expect(text($(el, '[data-section="requests"] .kv-empty'))).toBe('No new requests.');
        expect(text($(el, '[role="tab"][data-section="requests"]'))).toBe('Requests');
        el.today = MONDAY;
        await showAbsences(el);
        expect(text($(el, '[data-section="absences"] .kv-empty'))).toBe('No absence records in these dates.');
        expect(await offered(panel(el, 'record'))).toEqual([]);
        expect(panel(el, 'record').querySelector('input[data-field="date"]').value).toBe(MONDAY);
    });

    test('an unknown kind, status or source, a blank message, a missing sender and a teacher not on the list', async () => {
        const data = center();
        data.requests = [
            { id: 'q1', teacherId: 't-nobody', kind: 'jury', status: 'weird', source: 'fax', text: '   ', startDate: '2026-12-09', start: '9am', end: '10:00' },
            { id: 'q2', kind: 'sick' },
            { id: 'q0', kind: 'sick' },
            { id: 'q4', kind: 'other', teacherId: 't-ana', startDate: '2026-12-09' }
        ];
        const el = render(data);
        expect(rows(el).map((r) => [text(r.querySelector('b')), [...r.querySelectorAll('.kv-row-what span')].map(text), text(r.querySelector('.kv-tag'))])).toEqual([
            ['No teacher matched', ['No dates yet', 'Pasted'], 'Sick'],
            ['No teacher matched', ['No dates yet', 'Pasted'], 'Sick'],
            ['(no name)', ['Wed, Dec 9, 9am to 10:00', 'Pasted'], 'No reason yet'],
            ['Ana Example', ['Wed, Dec 9', 'Pasted'], 'No reason yet']
        ]);
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['q0', 'q2', 'q1', 'q4']);
        const sent = saves(el);
        await choose(el, 'q2');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Planned leave');
        await click(el, '[data-action="save-changes"]');
        expect(sent()[0].record.status).toBe('new');
        await answer(el, sent()[0]);
        await click(el, '[data-filter="reason"][data-key="Sick"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['q0', 'q2']);
        await click(el, '[data-filter="reason"][data-key="all"]');
        await choose(el, 'q1');
        expect(text($(el, '.message'))).toBe('There is no message text.');
        expect(text(panel(el, 'request').querySelector('.kv-panel-kind'))).toBe('Request · No reason yet · New');
        expect(text(panel(el, 'request').querySelector('.kv-panel-head + .kv-label'))).toBe('Pasted');
        await pickTeacher(panel(el, 'request'), 't-ana');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Those times could not be read.']);
        // The request vanishing (removed elsewhere) goes back to choosing.
        el.data = { ...data, requests: [] };
        await flush();
        expect(panel(el, 'pick')).not.toBeNull();
    });

    test('a chosen request removed elsewhere goes back to choosing; data and today read back as given', async () => {
        const data = center();
        const el = render(data);
        await choose(el, 'rq-1');
        el.data = { ...data, requests: [] };
        await flush();
        expect(panel(el, 'request')).toBeNull();
        expect(panel(el, 'pick')).not.toBeNull();
        expect([el.data.requests, el.today]).toEqual([[], MONDAY]);
        const blank = createElement('c-kvell-leave', { is: KvellLeave });
        blank.today = null;
        blank.data = center();
        document.body.appendChild(blank);
        await showAbsences(blank);
        expect(blank.shadowRoot.querySelector('input[data-field="date"]').value).toBe('');
    });

    test('SHOW-21 a request with a blank status is new: in the New list and its count, as on the home', () => {
        const el = render(center({ requests: [{ id: 'b', status: '', text: 'x' }, { id: 'u', status: 'odd', text: 'y' }, { id: 'n', text: 'z' }, { id: 'd', status: 'accepted', text: 'w' }] }));
        expect(rows(el).map((r) => r.dataset.id).sort()).toEqual(['b', 'n', 'u']);
        expect([text($(el, '[role="tab"][data-section="requests"]')), $(el, '[role="tab"][data-section="requests"]').getAttribute('aria-label')]).toEqual(['Requests3', 'Requests, 3 new']);
    });

    test('long names and long messages wrap instead of spilling', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8');
        for (const sel of ['.list', '.message', '.name']) {
            expect([sel, new RegExp(`\\${sel} \\{[^}]*overflow-wrap: anywhere`).test(css)]).toEqual([sel, true]);
        }
    });
});

describe('opened from a teacher\'s week', () => {
    const chosen = (record) => chosenTeacher(record);

    test('TEACH-23 Leave opens on Record absence with the teacher sent already chosen, on its Date field', async () => {
        const el = createElement('c-kvell-leave', { is: KvellLeave });
        el.today = MONDAY;
        el.teacherId = 't-dov'; // before the records arrive: chosen once they do
        document.body.appendChild(el);
        el.data = center();
        await flush();
        const record = panel(el, 'record');
        expect(el.teacherId).toBe('t-dov');
        expect($(el, '[data-section="absences"]').getAttribute('aria-selected')).toBe('true');
        expect(chosen(record)).toBe('t-dov');
        expect(el.shadowRoot.activeElement).toBe(record.querySelector('[data-field="date"]'));
        // Records arriving later don't choose them again over the admin's own choice.
        await pickTeacher(record, 't-ana');
        el.data = center();
        await flush();
        expect(chosen(panel(el, 'record'))).toBe('t-ana');
    });

    test('TEACH-23 an inactive or unknown teacher sent here opens Record absence with nobody chosen', async () => {
        for (const id of ['t-gone', 't-eve']) {
            const el = createElement('c-kvell-leave', { is: KvellLeave });
            el.data = center({ teachers: [...center().teachers, { id: 't-eve', name: 'Eve Former', role: 'assistant', active: false }] });
            el.today = MONDAY;
            el.teacherId = id;
            document.body.appendChild(el);
            await flush();
            expect([id, chosen(panel(el, 'record'))]).toEqual([id, '']);
        }
        const none = render();
        none.teacherId = null;
        await flush();
        expect($(none, '[data-section="requests"]').getAttribute('aria-selected')).toBe('true');
    });
});

describe('LEAVE-11 an Accept is finished once, and only one saves at a time', () => {
    const note = (el) => text($(el, '.note span'));

    test('LEAVE-11 every open day already recorded marks the request accepted with nothing more recorded', async () => {
        const data = center();
        // Dec 8 holds 9:00 to 11:00 for Ana, which takes in 9:30 to 11:00.
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-08', start: '09:30', end: '11:00' };
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual([]);
        expect(sent()[0].changes).toEqual([{ type: 'saveRecord', kind: 'request', record: expect.objectContaining({ id: 'rq-1', status: 'accepted' }) }]);
        expect(note(el)).toBe('Saving…');
        await answer(el, sent()[0]);
        expect(note(el)).toBe('Accepted. Nothing new to record for Ana Example; 1 day already recorded.');
        expect($(el, '[data-action="openday"]')).toBeNull();
    });

    test('LEAVE-11 when the absences saved but the request did not, Accept again sends only the request', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        el.data = { ...data, absences: [...data.absences, { id: 'a-new', teacherId: 't-ana', date: '2026-12-09', start: '13:00', end: '17:00', reason: 'Sick' }] };
        await answer(el, sent()[0], false, 'Request save failed.');
        expect(note(el)).toMatch(/Accept again records the rest/);
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual([]);
        expect(sent()).toHaveLength(2);
        expect(sent()[1].changes).toEqual([{ type: 'saveRecord', kind: 'request', record: expect.objectContaining({ id: 'rq-1', status: 'accepted' }) }]);
    });

    test('LEAVE-11 two back-to-back absences together cover the time asked for', async () => {
        const data = center();
        data.requests[1] = { ...data.requests[1], teacherId: 't-ana', startDate: '2026-12-08', endDate: '2026-12-09', start: '13:00', end: '17:00' };
        data.absences = [
            { id: 'a-x', teacherId: 't-ana', date: '2026-12-08', start: '15:00', end: '17:00' },
            { id: 'a-y', teacherId: 't-ana', date: '2026-12-08', start: '13:00', end: '15:00' }
        ];
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-2');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual([]);
        expect(sent()[0].changes.map((c) => c.record.date ?? c.record.status)).toEqual(['2026-12-09', 'accepted']);
        // A gap between them (1-2:30 and 3-5) still leaves part unrecorded: refused.
        data.absences[1] = { ...data.absences[1], end: '14:30' };
        const gap = render(data);
        await choose(gap, 'rq-2');
        await click(gap, '[data-action="accept"]');
        expect(problems(gap)).toEqual(['Tue, Dec 8: part of this is already recorded (Ana Example, 3:00 PM to 5:00 PM). Change or remove that row in the absence records first, or change the times here.']);
    });

    test('LEAVE-11 after an Accepted answer whose reload failed, the request shows accepted and Accept is not offered again', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[0]); // the records held are not reloaded
        expect($(el, '[data-action="accept"]')).toBeNull();
        expect($(el, '[data-action="set-aside"]')).toBeNull();
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: Wed, Dec 9, 1:00 PM to 5:00 PM. Its days are in the absence records.');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-5', 'rq-2']);
        expect(sent()).toHaveLength(1);
        // Once the records show it accepted, they speak for it again.
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, status: 'accepted' } : r)) };
        await flush();
        expect($(el, '[data-action="accept"]')).toBeNull();
        await click(el, '[data-filter="status"][data-key="accepted"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-1', 'rq-4']);
    });

    test('LEAVE-11 the first records after an Accepted answer speak for the request, even when they show another status', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[0]);
        expect($(el, '[data-action="accept"]')).toBeNull();
        // Someone moved it back to new meanwhile: the records say new, so it is new here too.
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, status: 'new' } : r)) };
        await flush();
        expect(rows(el).map((r) => r.dataset.id)).toContain('rq-1');
        await choose(el, 'rq-1');
        expect($(el, '[data-action="accept"]')).not.toBeNull();
    });

    test('LEAVE-11 LEAVE-20 Accept on another request while one is still saving says so and sends nothing', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await choose(el, 'rq-2');
        await pickTeacher(panel(el, 'request'), 't-cara');
        await click(el, '[data-action="accept"]');
        expect(sent()).toHaveLength(1);
        expect(note(el)).toBe('Still saving the last Accept. Press Accept again once it says it is done.');
    });
});

describe('LEAVE-12 Set aside waits for Accept and keeps unsaved changes in mind', () => {
    const note = (el) => text($(el, '.note span'));

    test('LEAVE-12 Set aside and Save changes are unavailable while this request\'s Accept is saving', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Planned leave');
        await click(el, '[data-action="accept"]');
        expect([$(el, '[data-action="set-aside"]').disabled, $(el, '[data-action="save-changes"]').disabled]).toEqual([true, true]);
        // Even if pressed some other way, neither is sent.
        $(el, '[data-action="set-aside"]').disabled = false;
        $(el, '[data-action="save-changes"]').disabled = false;
        await click(el, '[data-action="set-aside"]');
        await click(el, '[data-action="save-changes"]');
        expect(sent()).toHaveLength(1);
        await answer(el, sent()[0], false, 'Nope');
        expect([$(el, '[data-action="set-aside"]').disabled, $(el, '[data-action="save-changes"]').disabled]).toEqual([false, false]);
    });

    test('LEAVE-12 Set aside with changes not saved says so and stays; pressed again it goes ahead without them', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        const end = () => panel(el, 'request').querySelector('input[data-field="endDate"]').value;
        await setField(panel(el, 'request'), 'input[data-field="endDate"]', '2026-12-24');
        await click(el, '[data-action="set-aside"]');
        expect(sent()).toEqual([]);
        expect(note(el)).toBe("Some changes to this request aren't saved. Save changes first, or press Set aside again to go ahead without them.");
        expect([end(), $(el, '[data-action="save-changes"]').disabled]).toEqual(['2026-12-24', false]);
        await click(el, '[data-action="set-aside"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-2', status: 'setAside' } }]);
        expect(note(el)).toBe('Set aside. Find it under Set aside.');
        // The form shows what is saved, not the change left behind.
        expect(end()).toBe('2026-12-23');
        // Move back to new asks the same way.
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-3');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Planned leave');
        await click(el, '[data-action="set-aside"]');
        expect(note(el)).toBe("Some changes to this request aren't saved. Save changes first, or press Move back to new again to go ahead without them.");
    });
});

describe('LEAVE-13 only the latest file read fills the box', () => {
    function chooseFile(el, file) {
        const input = $(el, 'input[type="file"]');
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
    }
    /** File reads that finish only when released, in any order; null fails the read. */
    function manualReader() {
        const readers = [];
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function hold() {
            readers.push(this);
        });
        return async (i, result) => {
            const r = readers[i];
            if (result === null) r.onerror();
            else {
                Object.defineProperty(r, 'result', { value: utf8Encode(result).buffer });
                r.onload();
            }
            await flush();
        };
    }

    test('LEAVE-13 a file read that finishes after Close does not replace what was pasted next', async () => {
        const release = manualReader();
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        chooseFile(el, new File(['x'], 'old.eml'));
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        await click(el, '[data-action="add"]');
        await setField(panel(el, 'add'), 'textarea', 'From: ana@center.test\n\nSick Dec 9', 'input');
        await release(0, 'From: ben@center.test\n\nVacation Dec 21-23');
        await click(el, '[data-action="save-request"]');
        expect(sent()[0].record).toMatchObject({ source: 'paste', text: 'From: ana@center.test\n\nSick Dec 9' });
    });

    test('LEAVE-13 of two files chosen quickly, the second is shown even if the first finishes last; a late failure says nothing', async () => {
        const release = manualReader();
        const el = render();
        await click(el, '[data-action="add"]');
        chooseFile(el, new File(['x'], 'first.txt'));
        chooseFile(el, new File(['x'], 'second.txt'));
        await release(1, 'Second file: out Dec 10');
        await release(0, 'First file: out Dec 9');
        expect($(el, 'textarea').value).toBe('Second file: out Dec 10');
        expect(text($(el, '[data-panel="add"] p.kv-label'))).toBe('Read from second.txt. You can change the text before adding it.');
        chooseFile(el, new File(['x'], 'third.txt'));
        await setField(panel(el, 'add'), 'textarea', 'Typed instead', 'input');
        await release(2, null);
        expect(problems(el, '[data-panel="add"]')).toEqual([]);
        expect($(el, 'textarea').value).toBe('Typed instead');
    });
});

describe('LEAVE-16 a reason taken out of the list is not saved', () => {
    test('LEAVE-16 a reason removed in Setup while chosen is cleared, and the absence saves with none given', async () => {
        const data = center();
        data.center.absenceReasons = ['Sick', 'Planned leave', 'Jury duty'];
        const el = render(data);
        const sent = saves(el);
        await showAbsences(el);
        const form = () => panel(el, 'record');
        await pickTeacher(form(), 't-ben');
        await setField(form(), 'input[data-field="date"]', '2026-12-09');
        await setField(form(), 'select[data-field="reason"]', 'Jury duty');
        // A reload with the list unchanged keeps the choice.
        el.data = { ...data };
        await flush();
        expect(form().querySelector('select[data-field="reason"]').value).toBe('Jury duty');
        el.data = { ...data, center: { ...data.center, absenceReasons: ['Sick', 'Planned leave'] } };
        await flush();
        expect(form().querySelector('select[data-field="reason"]').value).toBe('');
        await click(el, '[data-action="save-absence"]');
        expect(sent()[0].record).toMatchObject({ teacherId: 't-ben', date: '2026-12-09', reason: null });
    });
});

// ---------- duplicates, redos and updates (LEAVE-25 to LEAVE-28) ----------

const ADDED_FRI = '2026-12-04T15:00:00.000Z'; // Fri, Dec 4
const ADDED_SUN = '2026-12-06T15:00:00.000Z';
const EARLIER_TEXT = 'Subject: Time off\nI need Dec 14 to 16 off.';

/**
 * Ana's request from Fri, Dec 4 for Mon Dec 14 to Wed Dec 16 was accepted: its three absences
 * name it. `later` is a newer request from her; `extra` adds fields to the center data.
 */
function changeCenter(later = {}, extra = {}) {
    const data = center();
    data.requests = [
        ...data.requests,
        { id: 'rq-e', teacherId: 't-ana', source: 'paste', reason: 'Planned leave', status: 'accepted', text: EARLIER_TEXT, from: 'ana@center.test',
            startDate: '2026-12-14', endDate: '2026-12-16', start: null, end: null, added: ADDED_FRI, checked: true },
        { id: 'rq-c', teacherId: 't-ana', source: 'paste', reason: 'Planned leave', status: 'new', text: 'Subject: Re: Time off\nCan I make it Dec 15 to 18 instead?',
            from: 'ana@center.test', startDate: '2026-12-15', endDate: '2026-12-18', start: null, end: null, added: ADDED_SUN, ...later }
    ];
    data.absences = [
        ...data.absences,
        { id: 'a-e1', teacherId: 't-ana', date: '2026-12-14', start: null, end: null, reason: 'Planned leave', requestId: 'rq-e' },
        { id: 'a-e2', teacherId: 't-ana', date: '2026-12-15', start: null, end: null, reason: 'Planned leave', requestId: 'rq-e' },
        { id: 'a-e3', teacherId: 't-ana', date: '2026-12-16', start: '09:00', end: '12:00', reason: 'Planned leave', requestId: 'rq-e' }
    ];
    return { ...data, ...extra };
}
const related = (el) => $(el, '[data-note="related"]');
const relatedText = (el) => text(related(el).querySelector('p'));
const relatedButtons = (el) => [...related(el).querySelectorAll('button')].map((b) => [b.dataset.action, text(b), b.className]);
const plan = (el) => $(el, '[data-plan]');
const planText = (el) => [text(plan(el).querySelector('p')), ...[...plan(el).querySelectorAll('li')].map(text)];
const SMALL = 'kv-focus kv-button_small';

describe('LEAVE-25 LEAVE-26 a request that may repeat or change an earlier one says so, and the admin decides', () => {
    test('a likely change names the earlier request; Treat as a change links it, and the link can be undone', async () => {
        const el = render(changeCenter());
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe("This may change Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted).");
        expect(relatedButtons(el)).toEqual([
            ['link', 'Treat as a change', `kv-button ${SMALL}`],
            ['separate', "It's a separate request", `kv-button kv-button_secondary ${SMALL}`]
        ]);
        expect(related(el).getAttribute('role')).toBe('group');
        await click(el, '[data-action="link"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', replacesId: 'rq-e' } }]);
        expect(text($(el, '.note span'))).toBe('Linked as a change to the earlier request. Accept shows what will change before anything is saved.');
        el.data = changeCenter({ replacesId: 'rq-e' });
        await flush();
        expect(relatedText(el)).toBe("This changes Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted). Accept shows what will change before anything is saved.");
        expect(relatedButtons(el).map((b) => b[1])).toEqual(["It's a separate request"]);
        await click(el, '[data-action="unlink"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', replacesId: null, separate: true } });
        expect(text($(el, '.note span'))).toBe("Kept as a separate request. Accept records only this request's days.");
        el.data = changeCenter({ separate: true });
        await flush();
        expect(related(el)).toBeNull();
    });

    test('the same message again is a likely duplicate: set aside, never deleted, or kept as its own', async () => {
        const copy = { id: 'rq-c', text: `From: ana@center.test\n${EARLIER_TEXT}\n\n`, startDate: '2026-12-14', endDate: '2026-12-16' };
        const el = render(changeCenter(copy));
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe('This looks like the same message as the request added Fri, Dec 4.');
        expect(relatedButtons(el).map((b) => b[1])).toEqual(['Set aside as a duplicate', 'Keep both']);
        await click(el, '[data-action="separate"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', separate: true } }]);
        expect(text($(el, '.note span'))).toBe('Kept as a request of its own.');
        await click(el, '[data-action="duplicate"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', status: 'setAside' } });
        expect(sent().some((c) => c.type === 'removeRecord')).toBe(false);
        expect(text($(el, '.note span'))).toBe('Set aside as a duplicate. Find it under Set aside.');
    });

    test('with changes not saved, Set aside as a duplicate says so first and goes ahead when pressed again', async () => {
        const el = render(changeCenter({ text: EARLIER_TEXT }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Planned leave');
        await click(el, '[data-action="duplicate"]');
        expect(sent()).toEqual([]);
        expect(text($(el, '.note span'))).toBe("Some changes to this request aren't saved. Save changes first, or press Set aside as a duplicate again to go ahead without them.");
        await click(el, '[data-action="duplicate"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', status: 'setAside' } }]);
    });

    test('a request with no teacher matched is compared once the admin chooses the teacher', async () => {
        const el = render(changeCenter({ teacherId: null, from: 'someone@else.test' }));
        await choose(el, 'rq-c');
        expect(related(el)).toBeNull();
        await pickTeacher(panel(el, 'request'), 't-ana');
        expect(relatedText(el)).toBe("This may change Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted).");
    });

    test('no note on a set aside, accepted or replaced request, or one with nothing related', async () => {
        const el = render(changeCenter({ status: 'setAside' }));
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-c');
        expect(related(el)).toBeNull();
        await click(el, '[data-filter="status"][data-key="accepted"]');
        await choose(el, 'rq-e');
        expect(related(el)).toBeNull();
        el.data = changeCenter({ startDate: '2027-01-20', endDate: null, text: 'Out Jan 20' });
        await click(el, '[data-filter="status"][data-key="new"]');
        await choose(el, 'rq-c');
        expect(related(el)).toBeNull();
    });

    test('the day added is in the center\'s time zone; without one, or a day Kvell can\'t read, it says "earlier request"', async () => {
        // 03:00 on Dec 5 by the clock is still Fri, Dec 4 in New York.
        const late = changeCenter();
        late.center = { ...late.center, timeZone: 'America/New_York' };
        late.requests = late.requests.map((r) => (r.id === 'rq-e' ? { ...r, added: '2026-12-05T03:00:00.000Z' } : r));
        const el = render(late);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toContain('request from Fri, Dec 4 (');
        const withEarlier = (fields, timeZone) => {
            const data = changeCenter();
            data.center = { ...data.center, timeZone };
            data.requests = data.requests.map((r) => (r.id === 'rq-e' ? { ...r, ...fields } : r));
            return data;
        };
        el.data = withEarlier({ added: '2026-12-04' }, 'Not/AZone');
        await flush();
        expect(relatedText(el)).toContain('request from Fri, Dec 4 (');
        el.data = withEarlier({ added: ADDED_FRI }, 'Not/AZone');
        await flush();
        expect(relatedText(el)).toContain('request from Fri, Dec 4 (');
        el.data = withEarlier({ added: '2026-00-00T00:00', status: 'Pending' });
        await flush();
        expect(relatedText(el)).toBe("This may change Ana Example's earlier request (Mon, Dec 14 to Wed, Dec 16, new).");
        el.data = withEarlier({ added: '' });
        await flush();
        expect(relatedText(el)).toBe("This may change Ana Example's earlier request (Mon, Dec 14 to Wed, Dec 16, accepted).");
        // A duplicate of a request with no day added (one made before Kvell kept it, say).
        const data = withEarlier({ added: undefined });
        data.requests = data.requests.map((r) => (r.id === 'rq-c' ? { ...r, text: EARLIER_TEXT } : r));
        el.data = data;
        await flush();
        expect(relatedText(el)).toBe('This looks like the same message as an earlier request.');
    });
});

describe('LEAVE-27 accepting a change shows what will happen and waits for a yes', () => {
    test('days to record, the earlier absences no longer covered, and the earlier request marked replaced; nothing until the yes', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        expect(sent()).toEqual([]);
        expect(planText(el)).toEqual([
            "Accepting this changes Ana Example's earlier request. It will:",
            'Record 3 days: Wed, Dec 16 to Fri, Dec 18 (1 day already recorded).',
            'Remove the absence records from the earlier request that the new dates no longer cover: Mon, Dec 14; Wed, Dec 16 (9:00 AM to 12:00 PM).',
            'Mark the earlier request (Mon, Dec 14 to Wed, Dec 16) as replaced.'
        ]);
        expect([plan(el).getAttribute('role'), plan(el).getAttribute('aria-label')]).toEqual(['group', 'What will happen']);
        expect(el.shadowRoot.activeElement).toBe(plan(el));
        // While it asks, the usual buttons and the note about an earlier request make way for it.
        expect([$(el, '[data-action="accept"]'), related(el)]).toEqual([null, null]);
        await click(el, '[data-action="keep-plan"]');
        expect(sent()).toEqual([]);
        expect(plan(el)).toBeNull();
        expect(text($(el, '.note span'))).toBe('Nothing was changed.');
        await click(el, '[data-action="accept"]');
        expect(text($(el, '[data-action="confirm-plan"]'))).toBe('Accept and update');
        await click(el, '[data-action="confirm-plan"]');
        const absence = (date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date, start: null, end: null, reason: 'Planned leave', requestId: 'rq-c' } });
        expect(sent()).toEqual([{ type: 'saveRecords', token: expect.stringMatching(/^accept-\d+$/), changes: [
            { type: 'removeRecord', kind: 'absence', id: 'a-e1' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e3' },
            absence('2026-12-16'), absence('2026-12-17'), absence('2026-12-18'),
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-e', status: 'replaced' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-c', teacherId: 't-ana', reason: 'Planned leave', startDate: '2026-12-15', endDate: '2026-12-18', start: null, end: null, status: 'accepted', checked: true } }
        ] }]);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe(
            'Accepted. Recorded for Ana Example on 3 days (Wed, Dec 16 to Fri, Dec 18); 1 day already recorded; removed 2 days from the earlier request. The earlier request is marked replaced.'
        );
    });

    test('nothing new and nothing to remove is said so, and still asked', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e', startDate: '2026-12-14', endDate: '2026-12-15' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        expect(planText(el).slice(1)).toEqual([
            'Nothing new to record.',
            'Remove the absence records from the earlier request that the new dates no longer cover: Wed, Dec 16 (9:00 AM to 12:00 PM).',
            'Mark the earlier request (Mon, Dec 14 to Wed, Dec 16) as replaced.'
        ]);
        await click(el, '[data-action="confirm-plan"]');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Accepted. Nothing new to record for Ana Example; 2 days already recorded; removed 1 day from the earlier request. The earlier request is marked replaced.');
        // With nothing of the earlier one's to remove (its absences were removed by hand).
        const bare = changeCenter({ replacesId: 'rq-e', startDate: '2026-12-14', endDate: '2026-12-15' });
        bare.absences = bare.absences.filter((a) => a.id !== 'a-e3');
        const el2 = render(bare);
        await choose(el2, 'rq-c');
        await click(el2, '[data-action="accept"]');
        expect(planText(el2).slice(1, 3)).toEqual(['Nothing new to record.', 'Nothing recorded from the earlier request needs removing.']);
    });

    test('if the records change before the yes, the new outcome is shown instead of saving; a change here closes it', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        const moved = changeCenter({ replacesId: 'rq-e' });
        moved.absences.push({ id: 'a-x', teacherId: 't-ana', date: '2026-12-17', start: null, end: null, reason: 'Sick' });
        el.data = moved;
        await flush();
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()).toEqual([]);
        expect(text($(el, '.note span'))).toBe('The records changed since this was shown. Check what will happen now.');
        expect(planText(el)[1]).toBe('Record 2 days: Wed, Dec 16 to Fri, Dec 18 (2 days already recorded).');
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()).toHaveLength(1);
        // A change to a field closes what was shown: it depended on the old dates.
        const el2 = render(changeCenter({ replacesId: 'rq-e' }));
        await choose(el2, 'rq-c');
        await click(el2, '[data-action="accept"]');
        await setField(panel(el2, 'request'), 'input[data-field="endDate"]', '2026-12-17');
        expect(plan(el2)).toBeNull();
        expect($(el2, '[data-action="accept"]')).not.toBeNull();
    });

    test('a refusal arriving with new records closes what was shown and says why', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        const clash = changeCenter({ replacesId: 'rq-e' });
        clash.absences.push({ id: 'a-y', teacherId: 't-ana', date: '2026-12-18', start: '09:00', end: '10:00', reason: 'Sick' });
        el.data = clash;
        await flush();
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()).toEqual([]);
        expect(plan(el)).toBeNull();
        expect(problems(el, '[data-panel="request"]')).toEqual([
            'Fri, Dec 18: part of this is already recorded (Ana Example, 9:00 AM to 10:00 AM). Change or remove that row in the absence records first, or change the times here.'
        ]);
    });

    test('LEAVE-22 the earlier request\'s days are asked for when they are not held, and it is refused in words until then', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e' }, { range: { from: '2026-12-15', to: '2027-01-15' } }));
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        expect(sent()).toEqual([]);
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2026-12-14', to: '2026-12-18' }]);
        expect(problems(el, '[data-panel="request"]')).toEqual([
            'Kvell is loading the absence records for Mon, Dec 14 to check them against what is already recorded. Press Accept again in a moment.'
        ]);
        // An earlier request with only a last day is held by that day.
        const lastOnly = changeCenter({ replacesId: 'rq-e' }, { range: { from: '2026-12-15', to: '2027-01-15' } });
        lastOnly.requests = lastOnly.requests.map((r) => (r.id === 'rq-e' ? { ...r, startDate: null, endDate: '2026-12-16' } : r));
        el.data = lastOnly;
        await flush();
        await click(el, '[data-action="accept"]');
        expect(planText(el)[3]).toBe('Mark the earlier request (First day not given, until Wed, Dec 16) as replaced.');
    });

    test('an earlier request not in the records held is said so, and Accept is refused in words', async () => {
        const el = render(changeCenter({ replacesId: 'rq-gone' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe('This changes an earlier request that is not in the records held. Accept shows what will change before anything is saved.');
        await click(el, '[data-action="accept"]');
        expect(sent()).toEqual([]);
        expect(problems(el, '[data-panel="request"]')).toEqual([
            "Kvell can't find the earlier request this changes in the records held. Choose It's a separate request to accept this one on its own."
        ]);
    });

    test('an earlier request whose dates can\'t be read is still replaced, by what it recorded', async () => {
        const data = changeCenter({ replacesId: 'rq-e' });
        data.requests = data.requests.map((r) => (r.id === 'rq-e' ? { ...r, startDate: 'soon', endDate: null } : r));
        const el = render(data);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        expect(planText(el)[3]).toBe('Mark the earlier request (soon) as replaced.');
    });
});

describe('LEAVE-28 a change with no days cancels the earlier request, after asking', () => {
    const cancelling = (fields = {}) => changeCenter({ replacesId: 'rq-e', text: "Subject: Re: Time off\nNever mind, I won't need those days.", startDate: null, endDate: null, ...fields });

    test('Cancel the earlier request in place of Accept: it lists what will be removed and does it on the yes', async () => {
        const el = render(cancelling());
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect($(el, '[data-action="accept"]')).toBeNull();
        await click(el, '[data-action="cancel-earlier"]');
        expect(sent()).toEqual([]);
        expect(planText(el)).toEqual([
            "Cancelling Ana Example's earlier request will:",
            'Remove the absence records from the earlier request that it no longer needs: Mon, Dec 14; Tue, Dec 15; Wed, Dec 16 (9:00 AM to 12:00 PM).',
            'Mark the earlier request (Mon, Dec 14 to Wed, Dec 16) as replaced.'
        ]);
        expect(text($(el, '[data-action="confirm-plan"]'))).toBe('Yes, cancel it');
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()[0].changes).toEqual([
            { type: 'removeRecord', kind: 'absence', id: 'a-e1' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e2' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e3' },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-e', status: 'replaced' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-c', teacherId: 't-ana', reason: 'Planned leave', startDate: null, endDate: null, start: null, end: null, status: 'accepted', checked: true } }
        ]);
        expect(text($(el, '.note span'))).toBe('Saving…');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe("Cancelled Ana Example's earlier request. Removed 3 days (Mon, Dec 14; Tue, Dec 15; Wed, Dec 16 (9:00 AM to 12:00 PM)).");
    });

    test('with nothing recorded for the earlier request, it says nothing needs removing', async () => {
        const data = cancelling();
        data.absences = data.absences.filter((a) => a.requestId !== 'rq-e');
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="cancel-earlier"]');
        expect(planText(el)[1]).toBe('Nothing recorded from the earlier request needs removing.');
        await click(el, '[data-action="confirm-plan"]');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe("Cancelled Ana Example's earlier request. Nothing recorded for it needed removing.");
    });

    test('afterwards the cancellation says what it did, and the earlier request shows as replaced and is not new', async () => {
        const data = cancelling({ status: 'accepted' });
        data.requests = data.requests.map((r) => (r.id === 'rq-e' ? { ...r, status: 'replaced' } : r));
        const el = render(data);
        expect([text($(el, '[role="tab"][data-section="requests"]')), $(el, '[role="tab"][data-section="requests"]').getAttribute('aria-label')]).toEqual(['Requests3', 'Requests, 3 new']);
        await click(el, '[data-filter="status"][data-key="accepted"]');
        await choose(el, 'rq-c');
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: it cancelled the earlier request.');
        await click(el, '[data-filter="status"][data-key="replaced"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-e']);
        await choose(el, 'rq-e');
        expect(text($(el, '.kv-panel-head'))).toContain('Replaced');
        expect(text($(el, '[data-note="replaced"]'))).toBe('Replaced by a later request (a cancellation). Nothing more to do here.');
        expect([$(el, '[data-action="accept"]'), $(el, 'fieldset'), related(el)]).toEqual([null, null, null]);
        // Replaced by a change with dates; or by one not held.
        el.data = changeCenter({ replacesId: 'rq-e', status: 'accepted' });
        el.data = { ...el.data, requests: el.data.requests.map((r) => (r.id === 'rq-e' ? { ...r, status: 'replaced' } : r)) };
        await flush();
        expect(text($(el, '[data-note="replaced"]'))).toBe('Replaced by a later request (Tue, Dec 15 to Fri, Dec 18). Nothing more to do here.');
        el.data = { ...el.data, requests: el.data.requests.filter((r) => r.id !== 'rq-c') };
        await flush();
        expect(text($(el, '[data-note="replaced"]'))).toBe('Replaced by a later request. Nothing more to do here.');
    });

    test('a cancellation not yet linked is suggested as a change to the earlier request', async () => {
        const el = render(cancelling({ replacesId: undefined }));
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe("This may change Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted).");
        expect($(el, '[data-action="cancel-earlier"]')).toBeNull();
    });

    test('LEAVE-11 while another Accept is saving, Cancel the earlier request says so and sends nothing', async () => {
        const el = render(cancelling());
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await choose(el, 'rq-c');
        await click(el, '[data-action="cancel-earlier"]');
        expect(sent()).toHaveLength(1);
        expect(text($(el, '.note span'))).toBe('Still saving the last Accept. Press Accept again once it says it is done.');
    });
});

describe('LEAVE-13 while Add a request is open, no request shows as chosen (U18)', () => {
    test('the chosen row loses its shade and pressed state when Add opens, and gets them back on Close', async () => {
        const el = render();
        await choose(el, 'rq-1');
        const pressed = () => rows(el).filter((r) => r.getAttribute('aria-pressed') === 'true' || r.classList.contains('kv-selected')).map((r) => r.dataset.id);
        expect(pressed()).toEqual(['rq-1']);
        await click(el, '[data-action="add"]');
        expect([pressed(), Boolean(panel(el, 'add'))]).toEqual([[], true]);
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect([pressed(), Boolean(panel(el, 'request'))]).toEqual([['rq-1'], true]);
        // Choosing it again while adding also brings it back.
        await click(el, '[data-action="add"]');
        await choose(el, 'rq-1');
        expect([pressed(), Boolean(panel(el, 'add'))]).toEqual([['rq-1'], false]);
    });

    test('Add request is an outlined button at the right of the list\'s head; solid blue stays for Save and Accept (U7, U22)', () => {
        const el = render();
        const add = $(el, '[data-action="add"]');
        expect([add.className, add.parentElement.className, text(add)]).toEqual(['kv-button kv-button_secondary kv-focus', 'kv-list-head', 'Add request']);
    });
});

describe('LEAVE-9 the request\'s days, with the last day\'s hint under it (U8)', () => {
    test('"Last day" is labelled in a few words, "If more than one" a hint under its box that describes it', async () => {
        const el = render();
        await choose(el, 'rq-1');
        const end = $(el, 'input[data-field="endDate"]');
        expect(text(end.closest('label').querySelector('span'))).toBe('Last day');
        const hint = end.nextElementSibling;
        expect([text(hint), end.getAttribute('aria-describedby').split(' ')[0]]).toEqual(['If more than one', hint.id]);
    });

    test('U16 U23 each date is echoed as Kvell writes it, with the year only when it differs; the first day is marked required', async () => {
        const data = center();
        data.requests[1] = { ...data.requests[1], endDate: '2027-01-04' };
        const el = render(data);
        await choose(el, 'rq-2');
        const start = $(el, 'input[data-field="startDate"]');
        const end = $(el, 'input[data-field="endDate"]');
        const echo = (input) => text($(el, `[id="${input.getAttribute('aria-describedby').split(' ').find((id) => id.includes('echo'))}"]`));
        expect([echo(start), echo(end)]).toEqual(['Mon, Dec 21', 'Mon, Jan 4, 2027']);
        expect([text(start.closest('label').querySelector('span')), start.getAttribute('aria-required')]).toEqual(['First day (required)', 'true']);
        await choose(el, 'rq-5');
        expect([echo($(el, 'input[data-field="startDate"]')), echo($(el, 'input[data-field="endDate"]'))]).toEqual(['', '']);
    });
});

describe('LEAVE-20 below 1180px the panel is a drawer over the list, put away by Close or Escape (U2, U7)', () => {
    /** The page's layout: below 1180px the shared rule makes the open panel a fixed drawer. */
    function drawer(on) {
        const real = window.getComputedStyle;
        jest.spyOn(window, 'getComputedStyle').mockImplementation((node) => (node.classList?.contains('kv-panel') ? { position: on ? 'fixed' : 'sticky' } : real(node)));
    }

    test('every panel is the shared kv-panel beside the list, marked open while something is in it; "Choose one…" never is', async () => {
        const el = render();
        const cls = (key) => panel(el, key).className;
        expect([cls('pick'), panel(el, 'pick').parentElement.className]).toEqual(['kv-card kv-surface kv-panel', 'kv-split split']);
        await choose(el, 'rq-1');
        expect(cls('request')).toBe('kv-card kv-surface kv-panel kv-panel-open');
        await click(el, '[data-action="add"]');
        expect(cls('add')).toBe('kv-card kv-surface kv-panel kv-panel-open');
        await showAbsenceList(el);
        expect([cls('choose-absence'), text(panel(el, 'choose-absence')), panel(el, 'record')]).toEqual(['kv-card kv-surface kv-panel', 'Choose an absence to change it, or record one.', null]);
        await click(el, '[data-action="record"]');
        expect([cls('record'), panel(el, 'choose-absence')]).toEqual(['kv-card kv-surface kv-panel kv-panel-open', null]);
        // The shared rule places the panel; this screen sets no position or display on it, and its list goes full width below 1180px (the shared kv-split).
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8');
        expect([/position:\s*(sticky|fixed)/.test(css), /\.kv-panel\s*\{/.test(css), $$(el, '.kv-split').length > 0]).toEqual([false, false, true]);
    });

    test('in the drawer, a request chosen or Add request moves focus to the drawer\'s heading; beside the list it stays on the row', async () => {
        drawer(true);
        const el = render();
        await choose(el, 'rq-1');
        await flush();
        expect(el.shadowRoot.activeElement).toBe(panel(el, 'request').querySelector('h2'));
        $(el, '.kv-row[data-id="rq-1"]').focus();
        await choose(el, 'rq-1');
        await flush();
        expect(el.shadowRoot.activeElement).toBe(panel(el, 'request').querySelector('h2'));
        await click(el, '[data-action="add"]');
        await flush();
        expect(el.shadowRoot.activeElement).toBe(panel(el, 'add').querySelector('h2'));
        jest.restoreAllMocks();
        drawer(false);
        const wide = render();
        $(wide, '.kv-row[data-id="rq-2"]').focus();
        await choose(wide, 'rq-2');
        await flush();
        expect(wide.shadowRoot.activeElement).toBe($(wide, '.kv-row[data-id="rq-2"]'));
    });

    test('Close (top right, named) or Escape puts a request away, focus back on its row; changes not saved are said first', async () => {
        const el = render();
        await choose(el, 'rq-1');
        const close = panel(el, 'request').querySelector('.kv-panel-head [data-action="close-panel"]');
        expect([close.className, close.getAttribute('aria-label'), text(panel(el, 'request').querySelector('h2')), panel(el, 'request').querySelector('h2').className]).toEqual([
            'kv-button kv-button_secondary kv-button_small kv-focus kv-panel-close kv-panel-close_always',
            "Close Ana Example's request",
            'Ana Example',
            'kv-panel-title kv-focus'
        ]);
        close.click();
        await flush();
        expect([panel(el, 'request'), Boolean(panel(el, 'pick')), el.shadowRoot.activeElement]).toEqual([null, true, $(el, '.kv-row[data-id="rq-1"]')]);
        expect(rows(el).filter((r) => r.getAttribute('aria-pressed') === 'true')).toEqual([]);
        // With changes not saved: said, and it stays; pressed again, it goes without them.
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), 'input[data-field="endDate"]', '2026-12-10');
        await click(el, '[data-panel="request"] [data-action="close-panel"]');
        expect([text($(el, '.note span')), Boolean(panel(el, 'request'))]).toEqual(["Some changes to this request aren't saved. Save changes first, or press Close again to leave without them.", true]);
        await click(el, '[data-panel="request"] [data-action="close-panel"]');
        expect(panel(el, 'request')).toBeNull();
        // Escape anywhere in the panel does the same.
        await choose(el, 'rq-2');
        panel(el, 'request').querySelector('.message').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([panel(el, 'request'), el.shadowRoot.activeElement]).toEqual([null, $(el, '.kv-row[data-id="rq-2"]')]);
        // Other keys leave it open.
        await choose(el, 'rq-2');
        panel(el, 'request').querySelector('.message').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        await flush();
        expect(Boolean(panel(el, 'request'))).toBe(true);
    });

    test('Close on Add request closes it as Cancel does; Close or Escape on Record absence puts it away, focus back on what opened it', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect([panel(el, 'add'), el.shadowRoot.activeElement]).toEqual([null, $(el, '[data-action="add"]')]);
        await showAbsences(el);
        expect([el.shadowRoot.activeElement, panel(el, 'record').querySelector('[data-action="close-panel"]').getAttribute('aria-label')]).toEqual([panel(el, 'record').querySelector('h2'), 'Close Record absence']);
        await click(el, '[data-panel="record"] [data-action="close-panel"]');
        expect([panel(el, 'record'), Boolean(panel(el, 'choose-absence')), el.shadowRoot.activeElement]).toEqual([null, true, $(el, '[data-action="record"]')]);
        await click(el, 'tr[data-id="a-2"] [data-action="change"]');
        expect(el.shadowRoot.activeElement).toBe(panel(el, 'record').querySelector('h2'));
        panel(el, 'record').querySelector('select[data-field="reason"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([panel(el, 'record'), $(el, 'tr[data-id="a-2"]').className, el.shadowRoot.activeElement]).toEqual([null, '', $(el, 'tr[data-id="a-2"] [data-action="change"]')]);
        // Record absence while one is being changed starts a new one instead.
        await click(el, 'tr[data-id="a-2"] [data-action="change"]');
        await click(el, '[data-action="record"]');
        expect([text(panel(el, 'record').querySelector('h2')), chosenTeacher(panel(el, 'record')), $(el, 'tr[data-id="a-2"]').className]).toEqual(['Record absence', '', '']);
    });
});

describe('LEAVE-13 the file chooser is a button like every other, its file named beside it (U16)', () => {
    test('Choose a file opens the hidden chooser; the name of the file read shows beside it', async () => {
        const el = render();
        await click(el, '[data-action="add"]');
        const input = $(el, 'input[data-field="file"]');
        expect([input.className, input.getAttribute('tabindex'), input.getAttribute('aria-hidden'), text($(el, '[data-action="choose-file"]')), text($(el, '.file-row .kv-label'))]).toEqual(['sr', '-1', 'true', 'Choose a file', 'No file chosen']);
        const opened = jest.spyOn(input, 'click').mockImplementation(() => {});
        await click(el, '[data-action="choose-file"]');
        expect(opened).toHaveBeenCalled();
        const reads = [];
        jest.spyOn(window, 'FileReader').mockImplementation(function reader() {
            this.readAsArrayBuffer = () => reads.push(this);
        });
        Object.defineProperty(input, 'files', { value: [new File(['Out Dec 9'], 'note.txt')], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
        reads[0].result = utf8Encode('Out Dec 9').buffer;
        reads[0].onload();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(text($(el, '.file-row .kv-label'))).toBe('note.txt');
    });
});

describe('LEAVE-16 required fields say so, and Remove is quieter than Change (U22, U23)', () => {
    test('Teacher and Date are marked required in words and for screen readers; Remove is a quiet text button set apart', async () => {
        const el = render();
        await showAbsences(el);
        const form = panel(el, 'record');
        expect([text(form.querySelector('.combo label')), teacherBox(form).getAttribute('aria-required')]).toEqual(['Teacher (required)', 'true']);
        const date = form.querySelector('input[data-field="date"]');
        expect([text(date.closest('label').querySelector('span')), date.getAttribute('aria-required'), text($(el, '[id="' + date.getAttribute('aria-describedby').split(' ')[0] + '"]'))]).toEqual(['Date (required)', 'true', 'Mon, Dec 7']);
        // U9: the row's one button is its teacher's name; Remove is in the editor, quiet and set apart from Save.
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        expect([$(el, 'tr[data-id="a-1"] [data-action="change"]').className, $(el, '[data-panel="record"] [data-action="ask-remove"]').className]).toEqual([
            'pick kv-focus',
            'kv-button kv-button_text kv-focus remove'
        ]);
    });
});

describe('LEAVE-16 a recorded absence can be changed in the editor, which has Save and Close (U19, U20)', () => {
    test('Change opens the row in the editor, shaded; Save sends the change to that absence, said in words', async () => {
        const el = render(center({ range: { from: '2026-12-01', to: '2026-12-31' } }));
        const sent = saves(el);
        await showAbsences(el);
        await click(el, 'tr[data-id="a-2"] [data-action="change"]');
        const form = panel(el, 'record');
        // U7: named by its teacher, with what it is and its date on the kind line, and Close at the top right.
        expect([text(form.querySelector('h2')), text(form.querySelector('.kv-panel-kind')), form.querySelector('[data-action="close-panel"]').getAttribute('aria-label')]).toEqual(['Ana Example', 'Change absence · Tue, Dec 8', "Close Ana Example's absence"]);
        expect([
            chosenTeacher(form),
            teacherBox(form).value,
            form.querySelector('input[data-field="date"]').value,
            form.querySelector('input[data-field="start"]').value,
            form.querySelector('input[data-field="end"]').value,
            form.querySelector('select[data-field="reason"]').value
        ]).toEqual(['t-ana', 'Ana Example', '2026-12-08', '09:00', '11:00', 'Sick']);
        const row = $(el, 'tr[data-id="a-2"]');
        const change = row.querySelector('[data-action="change"]');
        expect([row.className, change.getAttribute('aria-pressed'), change.getAttribute('aria-label')]).toEqual(['kv-selected', 'true', "Change Ana Example's absence on Tue, Dec 8"]);
        // Its own times don't clash with itself.
        await setField(form, 'input[data-field="end"]', '12:00');
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'absence', record: { id: 'a-2', teacherId: 't-ana', date: '2026-12-08', start: '09:00', end: '12:00', reason: 'Sick' }, token: expect.any(String) }]);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toMatch(/^Changed: Ana Example, Tue, Dec 8, 9:00 AM to 12:00 PM\. /);
        expect([panel(el, 'record'), $(el, 'tr[data-id="a-2"]').className]).toEqual([null, '']);
        await click(el, '[data-action="record"]');
        expect([text(panel(el, 'record').querySelector('h2')), chosenTeacher(panel(el, 'record'))]).toEqual(['Record absence', '']);
    });

    test('a change that clashes with another absence of that teacher is refused in words', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2026-12-31' } });
        data.absences = [...data.absences, { id: 'a-4', teacherId: 't-ana', date: '2026-12-08', start: '13:00', end: '14:00', reason: null }];
        const el = render(data);
        const sent = saves(el);
        await showAbsences(el);
        await click(el, 'tr[data-id="a-4"] [data-action="change"]');
        await setField(panel(el, 'record'), 'input[data-field="start"]', '10:00');
        await click(el, '[data-action="save-absence"]');
        expect([problems(el, '[data-panel="record"]'), sent()]).toEqual([['Ana Example is already absent at that time on Tue, Dec 8.'], []]);
    });

    test('Close leaves a change as it was with focus back on its row; the editor has no Cancel (U20)', async () => {
        const el = render();
        const sent = saves(el);
        await showAbsences(el);
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        await setField(panel(el, 'record'), 'input[data-field="wholeDay"]', false);
        expect(panel(el, 'record').querySelector('[data-action="cancel-absence"]')).toBeNull();
        await click(el, '[data-action="close-panel"]');
        expect([panel(el, 'record'), sent(), el.shadowRoot.activeElement === $(el, 'tr[data-id="a-1"] [data-action="change"]')]).toEqual([null, [], true]);
        // Opened again, it is as saved.
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        expect(panel(el, 'record').querySelector('input[data-field="wholeDay"]').checked).toBe(true);
        // Save is the content-width main button, as in the other editors.
        expect($(el, '[data-action="save-absence"]').parentElement.className).toBe('kv-actions');
    });

    test('an inactive teacher\'s absence can be changed and keeps them; one removed while open sends the editor back to recording', async () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t));
        const el = render(data);
        const sent = saves(el);
        await showAbsences(el);
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        const form = panel(el, 'record');
        // A reason no longer on the center's list shows as none given.
        expect([teacherBox(form).value, form.querySelector('select[data-field="reason"]').value, form.querySelector('input[data-field="wholeDay"]').checked]).toEqual(['Ben Sample (inactive)', '', true]);
        await click(el, '[data-action="save-absence"]');
        expect(sent()[0].record).toEqual({ id: 'a-1', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: null });
        // Removing the absence being changed, here or elsewhere, puts the editor back to recording.
        await click(el, 'tr[data-id="a-3"] [data-action="change"]');
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        await click(el, '[data-panel="record"] [data-action="remove"]');
        expect(panel(el, 'record')).toBeNull();
        await click(el, 'tr[data-id="a-2"] [data-action="change"]');
        el.data = { ...data, absences: data.absences.filter((a) => a.id !== 'a-2') };
        await flush();
        expect([text(panel(el, 'record').querySelector('h2')), chosenTeacher(panel(el, 'record'))]).toEqual(['Record absence', '']);
        // Records arriving with it still there keep it open.
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        el.data = { ...data };
        await flush();
        expect(text(panel(el, 'record').querySelector('.kv-panel-kind'))).toBe('Change absence · Mon, Dec 7');
    });

    test('an odd record (no teacher, no date) opens with nothing filled in rather than breaking', async () => {
        const el = render(center({ absences: [{ id: 'odd', teacherId: null, date: null }] }));
        await showAbsences(el);
        await click(el, 'tr[data-id="odd"] [data-action="change"]');
        const form = panel(el, 'record');
        expect([chosenTeacher(form), teacherBox(form).value, form.querySelector('input[data-field="date"]').value]).toEqual(['', '(no name)', '']);
    });
});

describe('LEAVE-16 the teacher is one type-ahead field (U19)', () => {
    const key = async (node, k) => {
        node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        await flush();
    };

    test('arrow keys open the list and move through it, Enter chooses, Escape closes it; the active one is said', async () => {
        const el = render();
        await showAbsences(el);
        const form = panel(el, 'record');
        const box = teacherBox(form);
        expect([box.getAttribute('role'), box.getAttribute('aria-expanded'), box.getAttribute('aria-autocomplete')]).toEqual(['combobox', 'false', 'list']);
        await key(box, 'ArrowDown');
        const options = () => [...form.querySelectorAll('[role="option"]')];
        const active = () => options().find((o) => o.getAttribute('aria-selected') === 'true');
        expect([box.getAttribute('aria-expanded'), text(active()), box.getAttribute('aria-activedescendant')]).toEqual(['true', 'Ana Example', active().id]);
        expect(active().className).toBe('option kv-selected');
        await key(box, 'ArrowDown');
        expect(text(active())).toBe('Ben Sample');
        await key(box, 'ArrowUp');
        await key(box, 'ArrowUp');
        expect(text(active())).toBe('Dov Test');
        await key(box, 'Enter');
        expect([chosenTeacher(form), box.value, box.getAttribute('aria-expanded')]).toEqual(['t-dov', 'Dov Test', 'false']);
        // Opened again, the list starts on the one chosen.
        await key(box, 'ArrowUp');
        expect(text(active())).toBe('Dov Test');
        // Escape closes the list, and nothing else.
        await key(box, 'Escape');
        expect([box.getAttribute('aria-expanded'), chosenTeacher(form)]).toEqual(['false', 't-dov']);
        // Enter with the list closed, and other keys, do nothing.
        await key(box, 'Enter');
        await key(box, 'a');
        expect([box.getAttribute('aria-expanded'), chosenTeacher(form), Boolean(panel(el, 'record'))]).toEqual(['false', 't-dov', true]);
        // The list of names scrolls but is never a Tab stop: Tab from the box goes on to the next field,
        // never to the list, which closes as the box loses focus and would drop focus to the page (LEAVE-20).
        expect($$(el, '[role="listbox"]').map((l) => l.getAttribute('tabindex'))).toEqual(['-1', '-1']);
        // Escape with the list closed is the panel's: it puts Record absence away (LEAVE-20).
        await key(box, 'Escape');
        expect(panel(el, 'record')).toBeNull();
    });

    test('a name typed in full chooses that teacher; part of one waits for a choice; leaving the box closes the list', async () => {
        const el = render();
        await showAbsences(el);
        const form = panel(el, 'record');
        await setField(form, 'input[data-field="teacherId"]', ' cara float ', 'input');
        expect(chosenTeacher(form)).toBe('t-cara');
        await setField(form, 'input[data-field="teacherId"]', 'Car', 'input');
        expect(chosenTeacher(form)).toBe('');
        teacherBox(form).dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(teacherBox(form).getAttribute('aria-expanded')).toBe('false');
        // A press on a match keeps focus in the box, so the click lands.
        await offered(form);
        const press = new CustomEvent('mousedown', { cancelable: true });
        form.querySelector('[role="option"]').dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        // Enter with no match left does nothing.
        await setField(form, 'input[data-field="teacherId"]', 'zzz', 'input');
        await key(teacherBox(form), 'Enter');
        expect(chosenTeacher(form)).toBe('');
    });
});

describe('LEAVE-52 a forwarded email is read on the screen, as pasted text is when added, and stays unchecked', () => {
    // As Kvell's email address keeps it (LEAVE-50): the subject, then the body with the forwarded lines.
    const FORWARD = 'Subject: Fwd: Out tomorrow\n\nCan you add this?\n\n---------- Forwarded message ---------\nFrom: Ana Example <ana@center.test>\nTo: office@center.test\nSubject: Out tomorrow\n\nI am sick, out tomorrow from 1 to 5pm.';
    const forwarded = (overrides = {}) => ({
        id: 'rq-mail', teacherId: null, source: 'email', kind: null, status: 'new', text: FORWARD, from: 'office.admin@center.test',
        startDate: null, endDate: null, start: null, end: null, checked: false, added: '2026-12-07T15:00:00.000Z', ...overrides
    });
    const withMail = (requests, centerOverrides = {}) => {
        const data = center();
        return { ...data, center: { ...data.center, ...centerOverrides }, requests: [...data.requests, ...requests] };
    };
    const when = (el, id) => text($(el, `.kv-row[data-id="${id}"] .kv-row-what span`));

    test('the teacher, days, times and kind are read from the text, counting from the day it arrived, marked unchecked, and Accept saves them', async () => {
        // Shown two days after it arrived: "tomorrow" is still the day after it arrived.
        const el = render(withMail([forwarded()]), '2026-12-09');
        const sent = saves(el);
        const row = $(el, '.kv-row[data-id="rq-mail"]');
        expect(text(row.querySelector('b'))).toBe('Ana Example');
        expect([...row.querySelectorAll('.kv-row-what span')].map(text)).toEqual(['Tue, Dec 8, 1:00 PM to 5:00 PM', 'Forwarded by email']);
        expect(text(row.querySelector('.kv-tag'))).toBe('Sick');
        await choose(el, 'rq-mail');
        const form = panel(el, 'request');
        expect(chosenTeacher(form)).toBe('t-ana');
        expect(form.querySelector('input[data-field="startDate"]').value).toBe('2026-12-08');
        expect(form.querySelector('input[data-field="start"]').value).toBe('13:00');
        expect(form.querySelector('input[data-field="end"]').value).toBe('17:00');
        expect(text($(el, '[data-note="unchecked"]'))).toBe('?Read from the message, not checked yet');
        expect(text(form.querySelector('.kv-panel-head + .kv-label'))).toBe('Forwarded by email · From ana@center.test');
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.at(-1)).toMatchObject({
            type: 'saveRecord',
            kind: 'request',
            record: { id: 'rq-mail', teacherId: 't-ana', reason: 'Sick', startDate: '2026-12-08', start: '13:00', end: '17:00', status: 'accepted', checked: true }
        });
    });

    test("the sender is the teacher's own From line, never the admin who forwarded it", async () => {
        const stranger = forwarded({ id: 'rq-m2', text: 'Subject: Fwd: Off\n\n---------- Forwarded message ---------\nFrom: Someone <someone@else.test>\n\nOff Dec 9.' });
        const bare = forwarded({ id: 'rq-m3', text: 'Out Dec 10, sick.' });
        const el = render(withMail([stranger, bare]));
        expect(text($(el, '.kv-row[data-id="rq-m2"] b'))).toBe('someone@else.test (no teacher matched)');
        expect(text($(el, '.kv-row[data-id="rq-m3"] b'))).toBe('No teacher matched');
        await choose(el, 'rq-m2');
        expect(text(panel(el, 'request'))).toContain('No active teacher has the address someone@else.test.');
        expect(text(panel(el, 'request'))).not.toContain('office.admin@center.test');
    });

    test("the day it arrived is the center's day, and a date alone, a time it can't read or a time zone it can't read still give an answer", () => {
        // 03:00 on Dec 8 in UTC is still Dec 7 in New York: "tomorrow" is Dec 8.
        const late = forwarded({ added: '2026-12-08T03:00:00.000Z' });
        expect(when(render(withMail([late], { timeZone: 'America/New_York' })), 'rq-mail')).toBe('Tue, Dec 8, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([late], { timeZone: 'Not/A_Zone' })), 'rq-mail')).toBe('Wed, Dec 9, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([forwarded({ added: '2026-12-10' })])), 'rq-mail')).toBe('Fri, Dec 11, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([forwarded({ added: 'soon' })]), '2026-12-08'), 'rq-mail')).toBe('Wed, Dec 9, 1:00 PM to 5:00 PM');
        expect(when(render(withMail([forwarded({ added: null })]), '2026-12-08'), 'rq-mail')).toBe('Wed, Dec 9, 1:00 PM to 5:00 PM');
    });

    test('once anything on it is saved, or it is checked, the saved request speaks for it', async () => {
        const saved = forwarded({ id: 'rq-m4', teacherId: 't-ben', startDate: '2026-12-15', checked: true, reason: 'Other' });
        const checkedEmpty = forwarded({ id: 'rq-m5', checked: true });
        const el = render(withMail([saved, checkedEmpty]));
        expect(text($(el, '.kv-row[data-id="rq-m4"] b'))).toBe('Ben Sample');
        expect(when(el, 'rq-m4')).toBe('Tue, Dec 15');
        expect(when(el, 'rq-m5')).toBe('No dates yet');
        await choose(el, 'rq-m4');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
    });

    test('two forwards of the same message are compared by the teacher read from them (LEAVE-25)', async () => {
        const first = forwarded({ id: 'rq-m6', added: '2026-12-07T13:00:00.000Z' });
        const again = forwarded({ id: 'rq-m7', added: '2026-12-07T14:00:00.000Z' });
        const el = render(withMail([first, again]));
        await choose(el, 'rq-m7');
        expect(text($(el, '[data-note="related"]'))).toContain('This looks like the same message as the request added');
    });
});

describe('LEAVE-70 LEAVE-71 LEAVE-72 a request\'s reason is one of the center\'s own (D99)', () => {
    test('LEAVE-71 the reason field offers the center\'s reasons in its word for reason, with None given', async () => {
        const el = render(center({ words: { reason: 'why' } }));
        await choose(el, 'rq-1');
        const field = panel(el, 'request').querySelector('select[data-field="reason"]');
        expect(text(panel(el, 'request').querySelector('select[data-field="reason"]').previousElementSibling)).toBe('Why');
        expect([...field.options].map((o) => [o.value, o.textContent, o.selected])).toEqual([['', 'None given', false], ['Sick', 'Sick', true], ['Planned leave', 'Planned leave', false]]);
        expect($(el, '[data-note="reason-was"]')).toBeNull();
    });

    test('LEAVE-71 an old Vacation shows the closest reason with a hint, and nothing is saved until the admin saves or accepts', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        expect(panel(el, 'request').querySelector('select[data-field="reason"]').value).toBe('Planned leave');
        expect(text($(el, '[data-note="reason-was"]'))).toBe('It came as "Vacation". Kvell chose the closest reason on the center\'s list; check it.');
        expect($(el, 'select[data-field="reason"]').getAttribute('aria-describedby')).toBe($(el, '[data-note="reason-was"]').id);
        // Shown only: no change sent, and Save changes not offered.
        expect([sent(), $(el, '[data-action="save-changes"]')]).toEqual([[], null]);
        // Choosing another reason takes the hint away; saving sends exactly it.
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Sick');
        expect($(el, '[data-note="reason-was"]')).toBeNull();
        await click(el, '[data-action="save-changes"]');
        expect(sent()[0].record.reason).toBe('Sick');
    });

    test('LEAVE-71 FORM-21 a teacher form\'s Other with nothing close is left for the admin to choose, and says so', async () => {
        const el = render();
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-3');
        expect(panel(el, 'request').querySelector('select[data-field="reason"]').value).toBe('');
        expect(text($(el, '[data-note="reason-was"]'))).toBe('It came as "Other", which isn\'t on the center\'s reason list. Choose one.');
        expect(text(panel(el, 'request').querySelector('.kv-panel-kind'))).toBe('Request · No reason yet · Set aside');
        // A request held only with its old kind (the form's sick) reads the same way.
        const old = render(center({ requests: [{ id: 'q', teacherId: 't-ana', source: 'form', kind: 'sick', status: 'new', startDate: '2026-12-09' }] }));
        expect(text($(old, '.kv-row .kv-tag'))).toBe('Sick');
    });

    test('LEAVE-71 a reason named in another case is the center\'s own; with no list set up it says where it is kept', async () => {
        const el = render(center({ requests: [{ ...center().requests[0], reason: ' planned LEAVE ' }] }));
        await choose(el, 'rq-1');
        expect([$(el, 'select[data-field="reason"]').value, $(el, '[data-note="reason-was"]')]).toEqual(['Planned leave', null]);
        const none = center();
        delete none.center.absenceReasons;
        const bare = render(none);
        await choose(bare, 'rq-1');
        expect([...$(bare, 'select[data-field="reason"]').options].map((o) => o.textContent)).toEqual(['None given']);
        expect(text($(bare, '[data-note="no-reasons"]'))).toBe('No reason list is set up yet; it is kept in Setup.');
    });

    test('LEAVE-72 with no reason list there is no reason filter; a reason taken out of the list filters by All again', async () => {
        const none = center();
        none.center.absenceReasons = [];
        const bare = render(none);
        expect([$(bare, '[data-filter="reason"]'), $$(bare, '[role="radiogroup"]').length]).toEqual([null, 1]);
        const el = render();
        await click(el, '[data-filter="reason"][data-key="Sick"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-1']);
        el.data = { ...center(), center: { ...center().center, absenceReasons: ['Planned leave'] } };
        await flush();
        expect([rows(el).length, $(el, '[data-filter="reason"][data-key="all"]').getAttribute('aria-checked'), text($(el, '[data-note="count"]'))]).toEqual([3, 'true', '3 new requests']);
    });

    test('LEAVE-70 a pasted or forwarded message gets the closest of the center\'s reasons, or none, still marked unchecked', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-action="add"]');
        await setField(panel(el, 'add'), 'textarea', 'Family trip Dec 21-23', 'input');
        await click(el, '[data-action="save-request"]');
        expect(sent()[0].record.reason).toBe('Planned leave');
        const mail = (text) => render(center({ requests: [{ id: 'rq-mail', source: 'email', status: 'new', reason: null, kind: null, text, checked: false }] }));
        const sick = mail('From: ana@center.test\n\nSick on Dec 9');
        expect(text($(sick, '.kv-row .kv-tag'))).toBe('Sick');
        await choose(sick, 'rq-mail');
        expect([$(sick, 'select[data-field="reason"]').value, text($(sick, '[data-note="unchecked"]'))]).toEqual(['Sick', '?Read from the message, not checked yet']);
        // Nothing close among the center's reasons: left empty for the admin.
        expect(text($(mail('From: ana@center.test\n\nDentist on Dec 9'), '.kv-row .kv-tag'))).toBe('No reason yet');
    });
});
