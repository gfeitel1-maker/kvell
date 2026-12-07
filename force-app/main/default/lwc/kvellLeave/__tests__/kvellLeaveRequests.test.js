import { createElement } from 'lwc';
import KvellLeave from 'c/kvellLeave';
import { MONDAY } from 'kvell-test/testCenters';
import { flush, saves, resetPage } from 'kvell-test/testSupport';
import { render, CHIP, $, $$, text, panel, rows, click, choose, setField, answer, problems, teacherBox, inTeacher, chosenTeacher, options, option, offered, pickTeacher, showAbsenceList, showAbsences, accepts, held, center } from './leaveKit';

// Time off's requests: the list, an unmatched sender, set aside and bring back, opening one, and its reason (LEAVE-7, 10, 12, 70 to 72).
// Every name, address and message here is invented. MONDAY is 2026-12-07.

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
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
        expect($(el, '[data-note="held"]')).toBeNull();
    });

    test('LEAVE-10 SHOW-134 the request\'s teacher is one type-ahead (U9): typing narrows, a full name chooses, and leaving the box saves it', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        const p = panel(el, 'request');
        const box = teacherBox(p);
        expect([box.getAttribute('role'), box.getAttribute('aria-required'), text(box.closest('.kv-field').querySelector('label'))]).toEqual(['combobox', 'true', 'Teacher it is from (required)']);
        await setField(p, '[data-field="teacherId"]', 'ca', 'input');
        expect([options(p).map(text), chosenTeacher(p)]).toEqual([['Cara Float'], '']);
        // Part of a name, left, with no teacher before either: nothing changed, nothing sent.
        box.dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect([sent(), problems(el)]).toEqual([[], []]);
        await setField(p, '[data-field="teacherId"]', 'cara float', 'input');
        expect([chosenTeacher(p), problems(el)]).toEqual(['t-cara', []]);
        // Leaving the box closes the list and finishes the change, which saves itself.
        box.dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(box.getAttribute('aria-expanded')).toBe('false');
        expect(sent().map((c) => c.record.teacherId)).toEqual(['t-cara']);
        // Picking the teacher already chosen is no change.
        const fresh = render();
        const freshSent = saves(fresh);
        await choose(fresh, 'rq-1');
        teacherBox(panel(fresh, 'request')).dispatchEvent(new CustomEvent('focus'));
        await flush();
        option(panel(fresh, 'request'), '[data-id="t-ana"]').click();
        await flush();
        expect([chosenTeacher(panel(fresh, 'request')), freshSent()]).toEqual(['t-ana', []]);
        // Part of a name left in place of a teacher isn't taken as clearing them: said, tied to the box, and nothing sent.
        const fp = panel(fresh, 'request');
        await setField(fp, '[data-field="teacherId"]', 'an', 'input');
        teacherBox(fp).dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect([freshSent(), problems(fresh), teacherBox(fp).getAttribute('aria-invalid')]).toEqual([[], ['Choose the teacher it is from.'], 'true']);
        expect(teacherBox(fp).getAttribute('aria-describedby')).toBe(inTeacher(fp, '.kv-error').id);
    });
});

describe('LEAVE-12 set aside, bring back, and save changes without accepting', () => {
    test('SHOW-135 Set aside and Move back to new change only the status, each with its own token, said once answered', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="set-aside"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-1', status: 'setAside' }, token: expect.stringMatching(/^leave-\d+$/) }]);
        expect($(el, '.note')).toBeNull();
        await answer(el, { token: 'other' });
        expect($(el, '.note')).toBeNull();
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Set aside. Find it under Set aside.');
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-3');
        expect(text($(el, '[data-action="set-aside"]'))).toBe('Move back to new');
        await click(el, '[data-action="set-aside"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'request', record: { id: 'rq-3', status: 'new' }, token: expect.stringMatching(/^leave-\d+$/) });
        await answer(el, sent()[1], false, 'Record locked.');
        expect(text($(el, '.note span'))).toBe('Not moved back to new: Record locked.');
        await click(el, '[data-action="set-aside"]');
        await answer(el, sent()[2]);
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

    test('SHOW-134 a finished change saves itself once it can be saved, keeping the status; wrong dates are held, not sent', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-5');
        expect([$(el, '[data-action="save-changes"]'), $(el, '[data-note="held"]'), text($(el, '[data-status="request"]'))]).toEqual([null, null, '']);
        const p = panel(el, 'request');
        await setField(p, '[data-field="startDate"]', '2026-12-11');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-5', teacherId: null, reason: null, startDate: '2026-12-11', endDate: null, start: null, end: null, checked: true }, token: expect.stringMatching(/^request-\d+$/) }]);
        expect([text($(el, '[data-status="request"]')), $(el, '[data-status="request"]').getAttribute('role')]).toEqual(['Saving…', 'status']);
        // A last day before the first can't be saved: it is said beside the field, held, and nothing is sent.
        await setField(p, '[data-field="endDate"]', '2026-12-10');
        expect(problems(el)).toEqual(['The last day is before the first day.']);
        const endDay = p.querySelector('[data-field="endDate"]').shadowRoot;
        expect(endDay.querySelector('input').getAttribute('aria-describedby')).toContain(endDay.querySelector('.kv-error').id);
        expect(sent()).toHaveLength(1);
        // An answer to another change settles nothing; its own says saved, the wrong day still held.
        await answer(el, { token: 'other' });
        expect(text($(el, '[data-status="request"]'))).not.toBe('Saved.');
        await answer(el, sent()[0]);
        expect([text($(el, '[data-status="request"]')), held(el)]).toEqual(['Saved.', ['Cancel', 'Not saved yet']]);
        await setField(p, '[data-field="endDate"]', '2026-12-11');
        expect(sent()[1].record).toMatchObject({ startDate: '2026-12-11', endDate: null });
        // A teacher chosen while that save waits goes once it is answered, as one more change.
        await pickTeacher(p, 't-cara');
        expect(sent()).toHaveLength(2);
        await answer(el, sent()[1]);
        expect(sent()[2].record).toMatchObject({ id: 'rq-5', teacherId: 't-cara', startDate: '2026-12-11' });
        expect(sent()[2].record.status).toBeUndefined();
        await answer(el, sent()[2]);
        expect([text($(el, '[data-status="request"]')), $(el, '[data-note="held"]')]).toEqual(['Saved.', null]);
    });

    test('SHOW-134 a refusal keeps what was typed, says it wasn\'t saved (Salesforce\'s words are the frame\'s), and Try again sends it again', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-2');
        const p = panel(el, 'request');
        await pickTeacher(p, 't-cara');
        await setField(p, '[data-field="endDate"]', '2026-12-22');
        expect(sent()).toHaveLength(1);
        // The save's reload, with the request as it was (Salesforce refused it), lands before the answer.
        el.data = { ...data };
        await flush();
        expect([chosenTeacher(el.shadowRoot), $(el, '[data-field="endDate"]').value]).toEqual(['t-cara', '2026-12-22']);
        await answer(el, sent()[0], false, 'Insufficient access to change requests.');
        expect(text($(el, '[data-status="request"]'))).toBe("The request wasn't saved. What you typed is still here.");
        expect(text(el.shadowRoot)).not.toContain('Insufficient access');
        expect([chosenTeacher(el.shadowRoot), $(el, '[data-field="endDate"]').value]).toEqual(['t-cara', '2026-12-22']);
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        expect(held(el)).toEqual(['Try again', 'Cancel', 'Not saved yet']);
        expect(sent()).toHaveLength(1); // a refused save isn't sent again by itself
        await click(el, '[data-action="try-again"]');
        expect(sent()[1].record).toMatchObject({ id: 'rq-2', teacherId: 't-cara', endDate: '2026-12-22' });
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, teacherId: 't-cara', endDate: '2026-12-22', checked: true } : r)) };
        await flush();
        await answer(el, sent()[1]);
        expect([text($(el, '[data-status="request"]')), $(el, '[data-note="held"]')]).toEqual(['Saved.', null]);
    });

    test('SHOW-134 Undo takes back an autosave: the records arriving with the old values make the form follow', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, end: '16:00', checked: true } : r)) };
        await flush();
        await answer(el, sent()[0]);
        expect($(el, '[data-field="end"]').value).toBe('16:00');
        // Undo (in the frame) puts the request back; its reload reaches the form, with nothing held.
        el.data = { ...data };
        await flush();
        expect([$(el, '[data-field="end"]').value, $(el, '[data-note="held"]'), sent()]).toEqual(['17:00', null, [sent()[0]]]);
    });

    test('SHOW-134 a change just refused is not sent again by Close or choosing another; a new edit or Try again sends it', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Sick');
        await answer(el, sent()[0], false, 'Record locked');
        await click(el, '[data-panel="request"] [data-action="close-panel"]');
        expect(sent()).toHaveLength(1);
        // Chosen again, it comes back as typed, still refused, and sends nothing until Try again.
        await choose(el, 'rq-2');
        expect([$(el, 'select[data-field="reason"]').value, sent()]).toEqual(['Sick', [sent()[0]]]);
        await click(el, '[data-panel="request"] [data-action="try-again"]');
        expect(sent()[1]).toEqual(expect.objectContaining({ record: expect.objectContaining({ reason: 'Sick' }) }));
        await answer(el, sent()[1], false, 'Record locked');
        await choose(el, 'rq-1');
        expect(sent()).toHaveLength(2);
    });

    test('SHOW-134 typing while a save is under way goes once it is answered; an answer for a request left behind is still said, and its typing kept', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        const p = panel(el, 'request');
        await setField(p, '[data-field="endDate"]', '2026-12-22');
        await setField(p, 'select[data-field="reason"]', 'Sick');
        expect(sent()).toHaveLength(1);
        await answer(el, sent()[0]);
        expect(sent()[1].record).toMatchObject({ endDate: '2026-12-22', reason: 'Sick' });
        expect($(el, 'select[data-field="reason"]').value).toBe('Sick');
        // Left for another request before the answer: the refusal is still said, the request open
        // here is left as it is, and what was typed there is kept for when it is chosen again.
        await choose(el, 'rq-1');
        await answer(el, sent()[1], false, 'Record locked');
        expect([text($(el, '.note')), text($(el, '[data-status="request"]')), text(panel(el, 'request').querySelector('h2'))])
            .toEqual(["The request wasn't saved. What you typed is kept; open it again to finish.", '', 'Ana Example']);
        // Chosen again: back as typed, still refused, nothing sent until Try again.
        await choose(el, 'rq-2');
        expect($(el, 'select[data-field="reason"]').value).toBe('Sick');
        expect(sent()).toHaveLength(2);
        await click(el, '[data-panel="request"] [data-action="try-again"]');
        expect(sent()[2].record).toMatchObject({ endDate: '2026-12-22', reason: 'Sick' });
        // Answered yes after being left: "Saved." is said where the admin now is.
        await choose(el, 'rq-1');
        await answer(el, sent()[2]);
        expect(text($(el, '.note'))).toBe('Saved.');
    });

    test('SHOW-134 choosing another request never asks: a finished change is saved, one that can\'t be saved yet is kept for when it is chosen again', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="end"]', '12:00');
        await choose(el, 'rq-2');
        expect([text(panel(el, 'request').querySelector('h2')), $(el, '.note')]).toEqual(['stranger@else.test (no teacher matched)', null]);
        // Back on it, what was typed is there, with why it can't be saved, tied to its field.
        await choose(el, 'rq-1');
        expect([$(el, '[data-field="end"]').value, problems(el), $(el, '[data-field="end"]').dataset.invalid]).toEqual(['12:00', ['The end time must be after the start time.'], 'true']);
        expect(sent()).toEqual([]);
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        expect(sent().map((c) => c.record.end)).toEqual(['16:00']);
        // The open one chosen while adding closes Add a request.
        await click(el, '[data-action="add"]');
        await choose(el, 'rq-1');
        expect([panel(el, 'add'), Boolean(panel(el, 'request'))]).toEqual([null, true]);
    });

    test('SHOW-134 Add request never asks; what can\'t be saved yet stays on the request', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="end"]', '12:00');
        await click(el, '[data-action="add"]');
        expect([Boolean(panel(el, 'add')), $(el, '.note')]).toEqual([true, null]);
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect([$(el, '[data-field="end"]').value, held(el)]).toEqual(['12:00', ['Cancel', 'Not saved yet']]);
        expect(sent()).toEqual([]);
    });

    test('a saved change arriving in new data refreshes what the request shows; an unsaved edit is kept', async () => {
        const data = center();
        const el = render(data);
        await choose(el, 'rq-2');
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, teacherId: 't-dov' } : r)) };
        await flush();
        expect(chosenTeacher(el.shadowRoot)).toBe('t-dov');
        await setField(panel(el, 'request'), '[data-field="startDate"]', '2026-12-22');
        el.data = { ...data };
        await flush();
        expect($(el, '[data-field="startDate"]').value).toBe('2026-12-22');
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

describe('LEAVE-12 Set aside waits for Accept and keeps unsaved changes in mind', () => {
    const note = (el) => text($(el, '.note span'));

    test('LEAVE-12 Set aside is unavailable, and changes wait, while this request\'s Accept is saving', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Planned leave');
        await click(el, '[data-action="accept"]');
        expect(sent().map((c) => c.type)).toEqual(['saveRecord', 'saveRecords']);
        await answer(el, sent()[0]);
        expect($(el, '[data-action="set-aside"]').disabled).toBe(true);
        // Even if pressed some other way, nothing is sent; a change finished meanwhile waits for the Accept's answer.
        $(el, '[data-action="set-aside"]').disabled = false;
        await click(el, '[data-action="set-aside"]');
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        expect(sent()).toHaveLength(2);
        await answer(el, accepts(sent)[0], false, 'Nope');
        expect($(el, '[data-action="set-aside"]').disabled).toBe(false);
        expect(sent()[2].record).toMatchObject({ id: 'rq-1', end: '16:00' });
    });

    test('SHOW-134 Set aside never asks: a finished change has already saved itself, and one that can\'t be saved stays held', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        const end = () => panel(el, 'request').querySelector('[data-field="endDate"]').value;
        await setField(panel(el, 'request'), '[data-field="endDate"]', '2026-12-24');
        await click(el, '[data-action="set-aside"]');
        expect(sent().map((c) => c.record)).toEqual([
            { id: 'rq-2', teacherId: null, reason: 'Planned leave', startDate: '2026-12-21', endDate: '2026-12-24', start: null, end: null, checked: true },
            { id: 'rq-2', status: 'setAside' }
        ]);
        await answer(el, sent()[1]);
        expect([note(el), end()]).toEqual(['Set aside. Find it under Set aside.', '2026-12-24']);
        // Move back to new goes the same way, leaving a change that can't be saved held on the form.
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-3');
        await setField(panel(el, 'request'), '[data-field="endDate"]', '2026-12-01');
        await click(el, '[data-action="set-aside"]');
        expect(sent()[2].record).toEqual({ id: 'rq-3', status: 'new' });
        expect([panel(el, 'request').querySelector('[data-field="endDate"]').value, held(el)]).toEqual(['2026-12-01', ['Cancel', 'Not saved yet']]);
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
        // Choosing another reason takes the hint away and saves exactly it (SHOW-134).
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Sick');
        expect($(el, '[data-note="reason-was"]')).toBeNull();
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
