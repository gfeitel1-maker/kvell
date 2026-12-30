import { createElement } from 'lwc';
import KvellLeave from 'c/kvellLeave';
import { MONDAY } from 'kvell-test/testCenters';
import { flush, saves, resetPage, watchBar } from 'kvell-test/testSupport';
import { typeInto, pressIn, isKvellField, descriptionOf, ariaInvalidOf } from 'kvell-test/fieldDriver';
import { render, $, $$, text, panel, rows, click, choose, setField, answer, deepAll, problems, inTeacher, chosenTeacher, marked, offered, pickTeacher, showAbsenceList, showAbsences, center, barFocusedOn } from './leaveKit';

// The Time off screen as a whole: never suggesting cover, the center's words, keyboard and screen reader, refusals tied to fields, odd data, and never losing a change (LEAVE-18 to 21, 24, SHOW-134).
// Every name, address and message here is invented. MONDAY is 2026-12-07.

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
    jest.restoreAllMocks();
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
        expect(text(inTeacher(panel(el, 'request'), 'label'))).toBe('Educator it is from (required)');
        await showAbsences(el);
        expect(text($(el, '[role="tab"][data-section="absences"]'))).toBe('Time offs');
        expect($$(el, 'thead th').map(text)).toEqual(['Date', 'Educator', 'Time', 'Why']);
        expect(text(panel(el, 'record').querySelector('h2'))).toBe('Record time off');
        expect(text(inTeacher(panel(el, 'record'), 'label'))).toBe('Educator (required)');
        await pickTeacher(panel(el, 'record'), 't-ana');
        await setField(panel(el, 'record'), '[data-field="date"]', '2026-12-08');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Ana Example is already off at that time on Tue, Dec 8.']);
    });

    test('the teacher form and the screen\'s name use the center\'s words', async () => {
        const words = { teacher: 'educator', absence: 'time off' };
        const el = render(center({ words }));
        expect($(el, 'section').getAttribute('aria-label')).toBe('Time off: requests and time off records');
        await click(el, '[role="tab"][data-tab="setAside"]');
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
        expect($$(el, '[role="radiogroup"]')).toEqual([]);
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
        expect(barFocusedOn(el, 'record')).toBe(true);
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
        expect($$(el, '.kv-panel-open')).toEqual([]);
        expect(barFocusedOn(el, 'add')).toBe(true);
        await click(el, '[data-action="add"]');
        await click(el, '[data-panel="add"] [data-action="close-panel"]');
        expect(panel(el, 'add')).toBeNull();
        expect(barFocusedOn(el, 'add')).toBe(true);
    });

    test('Escape in the editor closes it, with focus back on the row\'s name; other keys do nothing', async () => {
        const el = render();
        await showAbsences(el);
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        const date = () => panel(el, 'record').querySelector('[data-field="date"]');
        await pressIn(date(), 'Tab');
        expect(panel(el, 'record')).not.toBeNull();
        await pressIn(date(), 'Escape');
        expect([panel(el, 'record'), el.shadowRoot.activeElement === $(el, 'tr[data-id="a-1"] [data-action="change"]')]).toEqual([null, true]);
    });

    test('SETUP-77 SHOW-134 Escape while typing in a time or date takes what is typed first, then closes the editor', async () => {
        const el = render();
        const sent = saves(el);
        await showAbsences(el);
        await click(el, 'tr[data-id="a-2"] [data-action="change"]');
        await typeInto(panel(el, 'record').querySelector('[data-field="end"]'), '11:30a', { how: 'escape' });
        expect([panel(el, 'record'), sent().map((c) => [c.record.id, c.record.end])]).toEqual([null, [['a-2', '11:30']]]);
    });
});

describe('LEAVE-24 a refusal is tied to the field it is about, and focus moves there', () => {
    // A field may be described by a hint as well; its error is the description that is a .kv-error.
    // One of Kvell's fields (date, time, teacher: a component) holds its box and its error inside it.
    const errorOf = (el, control) => {
        // Kvell's date and time fields: marked, and described by their own error or the pair's one
        // error read with them (From, kvellTimeField's sharedError), the hint left out.
        if (isKvellField(control)) return [ariaInvalidOf(control), descriptionOf(control).slice(control.hint ? 1 : 0).map((t) => t.replace(/\s+/g, ' ').trim()).join(' ')];
        // A teacher field (kvellTeacherPicker) holds its box and error in its own root.
        const root = control.shadowRoot ?? el.shadowRoot;
        const box = control.shadowRoot ? root.querySelector('input') : control;
        return [
            box.getAttribute('aria-invalid'),
            (box.getAttribute('aria-describedby') ?? '')
                .split(' ')
                .filter(Boolean)
                .map((id) => root.querySelector(`[id="${id}"]`))
                // Its own error, or the words of the pair's one error read with it (From, kvellTimeField's sharedError).
                .filter((node) => node.classList.contains('kv-error') || node.classList.contains('sr'))
                .map(text)
                .join(' ')
        ];
    };
    const summary = (el, scope) => $$(el, `${scope} [role="alert"] li, ${scope} p[role="alert"]`).map(text);

    test('Record absence: each field marked and described by its error, a short summary, and focus on the first one', async () => {
        const el = render(center({ range: { from: '2026-12-01', to: '2026-12-31' } }));
        await showAbsences(el);
        const form = panel(el, 'record');
        const field = (name) => form.querySelector(`[data-field="${name}"]`);
        expect(errorOf(el, field('teacherId'))).toEqual(['false', '']);
        await setField(form, '[data-field="date"]', '');
        await setField(form, 'input[data-field="wholeDay"]', false);
        await click(el, '[data-action="save-absence"]');
        await flush();
        expect([errorOf(el, field('teacherId')), errorOf(el, field('date')), errorOf(el, field('start')), errorOf(el, field('end'))]).toEqual([
            ['true', 'Choose who is absent.'],
            ['true', 'Enter the date.'],
            // The times' one error is shown under To; From is marked and reads the same words.
            ['true', 'Enter a start and an end time, or choose whole day.'],
            ['true', 'Enter a start and an end time, or choose whole day.']
        ]);
        expect(summary(el, '[data-panel="record"]')).toEqual(['3 things to fix before saving.']);
        expect(el.shadowRoot.activeElement).toBe(field('teacherId'));
        // Fixed fields lose their mark on the next press; a clash is the date's.
        await pickTeacher(form, 't-ana');
        await setField(form, '[data-field="date"]', '2026-12-08');
        await setField(form, '[data-field="start"]', '10:30');
        await setField(form, '[data-field="end"]', '12:00');
        await click(el, '[data-action="save-absence"]');
        await flush();
        expect([errorOf(el, field('teacherId')), errorOf(el, field('date')), errorOf(el, field('start'))]).toEqual([['false', ''], ['true', 'Ana Example is already absent at that time on Tue, Dec 8.'], ['false', '']]);
        expect(summary(el, '[data-panel="record"]')).toEqual(['One thing to fix before saving.']);
        expect(el.shadowRoot.activeElement).toBe(field('date'));
    });

    test('a refusal about no one field (records still loading) is said in full in the summary and leaves focus where it is', async () => {
        const el = render(center({ range: { from: '2026-12-01', to: '2026-12-31' } }));
        await showAbsences(el);
        const form = panel(el, 'record');
        await setField(form, '[data-field="date"]', '2027-01-20');
        await pickTeacher(form, 't-ana');
        const save = $(el, '[data-action="save-absence"]');
        save.focus();
        save.click();
        await flush();
        await flush();
        expect(summary(el, '[data-panel="record"]')).toEqual(['Checking Wed, Jan 20 before saving…']);
        expect(marked(el, '[data-panel="record"]')).toEqual([]);
        expect(el.shadowRoot.activeElement).toBe(save);
    });

    test('SHOW-134 Accept, and a change that can\'t be saved: the teacher, days and times are marked; days partly recorded stay in the summary', async () => {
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
        expect(summary(el, '[data-panel="request"]')).toEqual(['2 things to fix before saving.']);
        expect(el.shadowRoot.activeElement).toBe(field('teacherId'));
        await setField(p, '[data-field="startDate"]', '2026-12-10');
        await setField(p, '[data-field="endDate"]', '2026-12-09');
        await setField(p, 'input[data-field="wholeDay"]', false);
        await setField(p, '[data-field="start"]', '10:00');
        await setField(p, '[data-field="end"]', '09:00');
        await flush();
        // Finished, it can't be saved: each problem beside its field (a change saves with no teacher yet; Accept needs one), nothing sent.
        expect([errorOf(el, field('teacherId')), errorOf(el, field('endDate')), errorOf(el, field('start')), errorOf(el, field('end'))]).toEqual([
            ['false', ''],
            ['true', 'The last day is before the first day.'],
            ['true', 'The end time must be after the start time.'],
            ['true', 'The end time must be after the start time.']
        ]);
        // A day already partly recorded is about the request's days as a whole: summary only.
        const data = center();
        data.absences.push({ id: 'a-7', teacherId: 't-ana', date: '2026-12-09', start: '09:00', end: '11:00' });
        data.requests[0] = { ...data.requests[0], start: null, end: null };
        const other = render(data);
        await choose(other, 'rq-1');
        await click(other, '[data-action="accept"]');
        expect([summary(other, '[data-panel="request"]').length, marked(other, '[data-panel="request"]')]).toEqual([1, []]);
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
        expect([errorOf(el, box), errorOf(el, file), summary(el, '[data-panel="add"]')]).toEqual([['true', 'Paste the message, or choose its file.'], ['false', ''], ['One thing to fix before saving.']]);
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
            for (const f of deepAll(el.shadowRoot, '.kv-input, .kv-select, .kv-textarea')) expect([f.outerHTML.slice(0, 60), f.classList.contains('kv-focus')]).toEqual([f.outerHTML.slice(0, 60), false]);
            for (const c of $$(el, 'input[type="checkbox"]')) expect(c.classList.contains('kv-focus')).toBe(true);
        };
        await choose(el, 'rq-1');
        check();
        await click(el, '[data-action="add"]');
        check();
        await showAbsences(el);
        await setField(panel(el, 'record'), 'input[data-field="wholeDay"]', false);
        check();
        expect(deepAll(el.shadowRoot, '.kv-input, .kv-select').length).toBeGreaterThan(4);
    });
});

describe('LEAVE-21 odd or missing data never breaks the screen', () => {
    test('no data shows nothing; a center with no lists shows empty sections in words', async () => {
        const el = render(null, undefined);
        expect($(el, '.screen')).toBeNull();
        el.data = {};
        await flush();
        expect(text($(el, '[data-section="requests"] .kv-empty'))).toBe('No new requests.');
        expect(text($(el, '[role="tab"][data-section="requests"]'))).toBe('New');
        el.today = MONDAY;
        await showAbsences(el);
        expect(text($(el, '[data-section="absences"] .kv-empty'))).toBe('No absence records in these dates.');
        expect(await offered(panel(el, 'record'))).toEqual([]);
        expect(panel(el, 'record').querySelector('[data-field="date"]').value).toBe(MONDAY);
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
        // Saved as it was finished; its status is left as it is.
        expect(sent()[0].record.status).toBeUndefined();
        await answer(el, sent()[0]);
        await choose(el, 'q1');
        expect(text($(el, '.message'))).toBe('There is no message text.');
        expect(text(panel(el, 'request').querySelector('.kv-panel-kind'))).toBe('Request · No reason yet · New');
        expect(text(panel(el, 'request').querySelector('.kv-panel-head + .kv-label'))).toBe('Pasted');
        await pickTeacher(panel(el, 'request'), 't-ana');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual(['Write the times such as 7:30 AM or 2:15 PM.']);
        // The request vanishing (removed elsewhere) goes back to choosing.
        el.data = { ...data, requests: [] };
        await flush();
        expect($$(el, '.kv-panel-open')).toEqual([]);
    });

    test('a chosen request removed elsewhere goes back to choosing; data and today read back as given', async () => {
        const data = center();
        const el = render(data);
        await choose(el, 'rq-1');
        el.data = { ...data, requests: [] };
        await flush();
        expect(panel(el, 'request')).toBeNull();
        expect($$(el, '.kv-panel-open')).toEqual([]);
        expect([el.data.requests, el.today]).toEqual([[], MONDAY]);
        const blank = watchBar(createElement('c-kvell-leave', { is: KvellLeave }));
        blank.today = null;
        blank.data = center();
        document.body.appendChild(blank);
        await showAbsences(blank);
        expect(blank.shadowRoot.querySelector('[data-field="date"]').value).toBe('');
    });

    test('SHOW-21 a request with a blank status is new: in the New list and its count, as on the home', () => {
        const el = render(center({ requests: [{ id: 'b', status: '', text: 'x' }, { id: 'u', status: 'odd', text: 'y' }, { id: 'n', text: 'z' }, { id: 'd', status: 'accepted', text: 'w' }] }));
        expect(rows(el).map((r) => r.dataset.id).sort()).toEqual(['b', 'n', 'u']);
        expect([text($(el, '[role="tab"][data-section="requests"]')), $(el, '[role="tab"][data-section="requests"]').getAttribute('aria-label')]).toEqual(['New3', 'New, 3 requests']);
    });

    test('long names and long messages wrap instead of spilling', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8');
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect($(render(center()), '.list').classList.contains('kv-records')).toBe(true);
        expect(shared).toMatch(/\.kv-records \{[^}]*overflow-wrap: anywhere/);
        for (const sel of ['.message', '.name']) {
            expect([sel, new RegExp(`\\${sel} \\{[^}]*overflow-wrap: anywhere`).test(css)]).toEqual([sel, true]);
        }
    });
});

describe('LEAVE-20 below 1180px the panel is a drawer over the list, put away by Close or Escape (U2, U7)', () => {
    /** The page's layout: below 1180px the shared rule makes the open panel a fixed drawer. */
    function drawer(on) {
        const real = window.getComputedStyle;
        jest.spyOn(window, 'getComputedStyle').mockImplementation((node) => (node.classList?.contains('kv-panel') ? { position: on ? 'fixed' : 'sticky' } : real(node)));
    }

    test('SHOW-743 every panel is the shared kv-panel in the side panel, marked open while something is in it; with nothing open no card is there (D155, D218)', async () => {
        const el = render();
        const cls = (key) => panel(el, key).className;
        expect([$(el, '.kv-side .kv-card'), panel(el, 'actions'), panel(el, 'summary'), panel(el, 'pick')]).toEqual([null, null, null, null]);
        await choose(el, 'rq-1');
        expect([cls('request'), panel(el, 'request').parentElement.className, panel(el, 'summary')]).toEqual(['kv-panel kv-panel-open', 'kv-side', null]);
        await click(el, '[data-action="add"]');
        expect(cls('add')).toBe('kv-panel kv-panel-open');
        await showAbsenceList(el);
        expect([$$(el, '.kv-panel-open').length, panel(el, 'record')]).toEqual([0, null]);
        await click(el, '[data-action="record"]');
        expect([cls('record'), panel(el, 'summary')]).toEqual(['kv-panel kv-panel-open', null]);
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
        expect([panel(el, 'request'), $$(el, '.kv-panel-open').length, el.shadowRoot.activeElement]).toEqual([null, 0, $(el, '.kv-row[data-id="rq-1"]')]);
        expect(rows(el).filter((r) => r.getAttribute('aria-pressed') === 'true')).toEqual([]);
        // SHOW-134: with a change that can't be saved yet it still closes at once; chosen again, the change is there.
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="endDate"]', '2026-12-01');
        await click(el, '[data-panel="request"] [data-action="close-panel"]');
        expect([$(el, '.note'), panel(el, 'request')]).toEqual([null, null]);
        await choose(el, 'rq-1');
        expect([$(el, '[data-field="endDate"]').value, problems(el)]).toEqual(['2026-12-01', ['The last day is before the first day.']]);
        await click(el, '[data-panel="request"] [data-action="close-panel"]');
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
        expect([panel(el, 'add'), barFocusedOn(el, 'add')]).toEqual([null, true]);
        await showAbsences(el);
        expect([el.shadowRoot.activeElement, panel(el, 'record').querySelector('[data-action="close-panel"]').getAttribute('aria-label')]).toEqual([panel(el, 'record').querySelector('h2'), 'Close Record absence']);
        await click(el, '[data-panel="record"] [data-action="close-panel"]');
        expect([panel(el, 'record'), $$(el, '.kv-panel-open').length, barFocusedOn(el, 'record')]).toEqual([null, 0, true]);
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

describe('SHOW-134 D93 Time off never loses a change, and never writes back old values', () => {
    const withRequest = (data, id, fields) => ({ ...data, requests: data.requests.map((r) => (r.id === id ? { ...r, ...fields } : r)) });

    test('SHOW-134 a change finished while the request saves is not lost when the admin moves on: sent once the first is answered', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        await setField(p, '[data-field="end"]', '16:00');
        await setField(p, '[data-field="start"]', '12:00');
        expect(sent()).toHaveLength(1);
        await choose(el, 'rq-2');
        el.data = withRequest(data, 'rq-1', { end: '16:00', checked: true });
        await answer(el, sent()[0]);
        expect(sent()[1].record).toMatchObject({ id: 'rq-1', start: '12:00', end: '16:00' });
        expect(text($(el, '.note'))).toBe('Saving…');
    });

    test('SHOW-134 refused after the admin moved on, the request keeps every change typed, not only the first', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        await setField(p, '[data-field="end"]', '16:00');
        await setField(p, '[data-field="start"]', '12:00');
        await choose(el, 'rq-2');
        await answer(el, sent()[0], false, 'No.');
        expect(text($(el, '.note'))).toBe("Ana Example's request wasn't saved. Open it again to finish.");
        await choose(el, 'rq-1');
        expect([$(el, '[data-field="start"]').value, $(el, '[data-field="end"]').value, sent().length]).toEqual(['12:00', '16:00', 1]);
    });

    test('D93 a refusal follows the records: a field changed by someone else shows their value, and Try again sends it, never the old one', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        // Jordan changed the start meanwhile: the records reload, then the refusal comes.
        el.data = withRequest(data, 'rq-1', { start: '10:00' });
        await flush();
        await answer(el, sent()[0], false, 'Jordan changed it since you opened it.');
        expect([$(el, '[data-field="start"]').value, $(el, '[data-field="end"]').value]).toEqual(['10:00', '16:00']);
        await click(el, '[data-panel="request"] [data-action="try-again"]');
        expect(sent()[1].record).toMatchObject({ start: '10:00', end: '16:00' });
    });

    test('D93 another admin changes a field typed here: said, and leaving it sends nothing until it is edited again or Try again', async () => {
        const data = center();
        data.center.absenceReasons = ['Sick', 'Planned leave', 'Other'];
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        const select = () => panel(el, 'request').querySelector('select[data-field="reason"]');
        // Picked in the list, focus still on it: kept, not yet sent.
        select().value = 'Planned leave';
        select().dispatchEvent(new CustomEvent('change'));
        el.data = withRequest(data, 'rq-1', { reason: 'Other' });
        await flush();
        expect(text($(el, '[data-status="request"]'))).toBe("Ana Example's request was changed elsewhere. Please check it before saving.");
        expect(select().value).toBe('Planned leave');
        select().dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(sent()).toEqual([]);
        await click(el, '[data-panel="request"] [data-action="try-again"]');
        expect(sent()[0].record).toMatchObject({ reason: 'Planned leave' });
    });

    test('SHOW-134 a reason picked in the list is saved once focus leaves it, never on each arrow step', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const select = panel(el, 'request').querySelector('select[data-field="reason"]');
        select.value = 'Planned leave';
        select.dispatchEvent(new CustomEvent('change'));
        select.value = 'Sick';
        select.dispatchEvent(new CustomEvent('change'));
        select.value = 'Planned leave';
        select.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent()).toEqual([]);
        select.dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(sent().map((c) => c.record.reason)).toEqual(['Planned leave']);
    });

    test('SHOW-134 an Undo reaching the form, and an edit that can\'t be saved, clear "Saved."', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        el.data = withRequest(data, 'rq-1', { end: '16:00', checked: true });
        await answer(el, sent()[0]);
        expect(text($(el, '[data-status="request"]'))).toBe('');
        el.data = { ...data };
        await flush();
        expect(text($(el, '[data-status="request"]'))).toBe('');
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        el.data = withRequest(data, 'rq-1', { end: '16:00', checked: true });
        await answer(el, sent()[1]);
        await setField(panel(el, 'request'), '[data-field="start"]', '18:00');
        expect(text($(el, '[data-status="request"]'))).toBe('');
    });
});

describe('SHOW-634 D256 This week\'s links open Time off on the tab they name', () => {
    test('SHOW-634 startTab "absences" opens the Absences tab; "new" the New requests, from another tab too', async () => {
        const selected = (el) => $$(el, '[role="tab"]').filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.dataset.tab);
        const el = render();
        el.startTab = 'absences';
        await flush();
        expect(selected(el)).toEqual(['absences']);
        el.startTab = 'new';
        await flush();
        expect(selected(el)).toEqual(['new']);
        // On another requests tab, "new" brings it back to New.
        await click(el, '[role="tab"][data-tab="setAside"]');
        expect(selected(el)).toEqual(['setAside']);
        el.startTab = 'absences';
        el.startTab = 'new';
        await flush();
        expect([selected(el), el.startTab]).toEqual([['new'], 'new']);
        // Anything else leaves the tab as it is.
        el.startTab = 'other';
        await flush();
        expect(selected(el)).toEqual(['new']);
    });
});
