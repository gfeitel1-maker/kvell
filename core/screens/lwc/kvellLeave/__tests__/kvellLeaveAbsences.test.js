import { createElement } from 'lwc';
import KvellLeave from 'c/kvellLeave';
import KvellApp from 'c/kvellApp';
import { MONDAY } from 'kvell-test/testCenters';
import { flush, saves, resetPage } from 'kvell-test/testSupport';
import { shownText, markedWrong } from 'kvell-test/fieldDriver';
import { render, $, $$, text, panel, click, choose, setField, answer, deepAll, problems, teacherBox, inTeacher, chosenTeacher, options, option, offered, pickTeacher, showAbsenceList, showAbsences, held, center, REASON, barFocusedOn } from './leaveKit';

// Time off's absences: the list, recording, changing and removing one, and how Time off is opened for one (LEAVE-15 to 17, 22, 23, SHOW-92, SETUP-77).
// Every name, address and message here is invented. MONDAY is 2026-12-07.

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
    jest.restoreAllMocks();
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
        // LEAVE-15: the table's roles said outright, so stacked on a phone it is still read as a table with its caption.
        expect([$(el, 'table.kv-table').getAttribute('role'), $$(el, 'table.kv-table > [role="rowgroup"]').length, $$(el, 'tbody tr').every((tr) => tr.getAttribute('role') === 'row'),
            $$(el, 'tbody td').every((td) => td.getAttribute('role') === 'cell'), $$(el, 'thead th').every((th) => th.getAttribute('role') === 'columnheader'), Boolean($(el, 'table.kv-table > caption'))])
            .toEqual(['table', 2, true, true, true, true]);
    });

    test('LEAVE-15 SHOW-71 on a phone each absence is a stacked row: the name over the whole row (its thumb target), the date at its right, then the time and the reason, no column heads', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellLeave.css'), 'utf8');
        const phone = css.slice(css.lastIndexOf('@media (max-width: 599.98px) {'));
        expect(phone).toMatch(/\.table-wrap thead \{\s*display: none;/);
        expect(phone).toMatch(/\.table-wrap tbody tr \{[^}]*position: relative;[^}]*display: grid;[^}]*min-height: var\(--kv-target-touch\);/);
        expect(phone).toMatch(/\.table-wrap tbody td:nth-child\(1\) \{\s*grid-row: 1;\s*grid-column: 2;/);
        expect(phone).toMatch(/\.table-wrap tbody td:nth-child\(2\) \{\s*grid-row: 1;\s*grid-column: 1;/);
        // No partial blue outline is left on a chosen row's cells: the rule is as strong as the shared ones.
        expect(phone).toMatch(/\.table-wrap \.kv-table tbody tr\.kv-selected > \* \{\s*box-shadow: none;/);
        expect(phone).toMatch(/\.pick::after \{\s*content: '';\s*position: absolute;\s*inset: 0;/);
        // The tabs' card never widens the middle past the screen for its words (the cards stay inside a phone).
        expect(css).toMatch(/\n\.views-card \{\s*min-width: 0;/);
        // Nothing of it reaches a wider screen: the table and its heads stay as they are.
        expect(css.slice(0, css.lastIndexOf('@media (max-width: 599.98px) {'))).not.toMatch(/\.pick::after/);
    });

    test('U8 U24 the list has the house head (its name, count and Record absence) and a caption; no column of buttons (U9)', async () => {
        const el = render();
        await showAbsenceList(el);
        const head = $(el, '[data-section="absences"] .kv-list-head');
        // D218: Record absence is in the top bar, outlined after Add request.
        expect([text(head.querySelector('h2')), el.barSaid.actions.map((a) => [a.label, Boolean(a.main)])]).toEqual(['Absence records · 3', [['Add request', true], ['Record absence', false]]]);
        expect([text($(el, 'caption')), $(el, 'caption').className, $$(el, 'tbody tr')[0].querySelectorAll('button').length]).toEqual(['Absence records, latest date first', 'sr', 1]);
        // D221: no search of its own; the top bar's one search narrows it.
        expect($(el, 'c-kvell-teacher-picker')).toBeNull();
    });

    test('SHOW-65 D221 the top bar\'s search narrows the list to the teachers whose name holds it; an empty list says so; emptied, everyone shows', async () => {
        const el = render();
        await showAbsenceList(el);
        el.query = 'BEN';
        await flush();
        expect($$(el, 'tbody tr').map((tr) => tr.dataset.id)).toEqual(['a-1']);
        // Part of a name, any case, accents ignored.
        el.query = 'cára f';
        await flush();
        expect($$(el, 'tbody tr').map((tr) => tr.dataset.id)).toEqual(['a-3']);
        el.query = 'zzz';
        await flush();
        expect(text($(el, '[data-section="absences"] .kv-empty'))).toBe('No absence records for "zzz" in these dates.');
        el.query = '';
        await flush();
        expect($$(el, 'tbody tr')).toHaveLength(3);
        el.data = { ...center(), absences: [] };
        await flush();
        expect(text($(el, '[data-section="absences"] .kv-empty'))).toBe('No absence records in these dates.');
    });

    test('LEAVE-15 LEAVE-77 D221 a teacher chosen from the search\'s matches narrows every tab\'s list to exactly them, says so, and Show everyone or typing again undoes it', async () => {
        const el = render();
        await flush();
        const ids = () => $$(el, '[data-section="requests"] .kv-row').map((b) => b.dataset.id);
        expect(ids()).toEqual(['rq-5', 'rq-1', 'rq-2']);
        // Typing narrows New by part of a name, a request no teacher matched by the address it came from.
        el.query = 'stranger';
        await flush();
        expect(ids()).toEqual(['rq-2']);
        el.query = 'zzz';
        await flush();
        expect(text($(el, '[data-section="requests"] .kv-empty'))).toBe('No new requests for "zzz".');
        el.query = '';
        await flush();
        // The status line is there from the start, empty, so its words are said as they arrive.
        expect(text($(el, '[data-said="person"][role="status"]'))).toBe('');
        // A request of someone else's open in the side panel is put away as the list narrows to Ana.
        await click(el, '.kv-row[data-id="rq-5"]');
        expect(Boolean($(el, '[data-panel="request"]'))).toBe(true);
        el.showPerson('t-ana');
        await flush();
        expect([ids(), text($(el, '[data-said="person"][role="status"]')), $(el, '[data-note="person"] [aria-hidden="true"]') !== null, Boolean($(el, '[data-panel="request"]'))]).toEqual([['rq-1'], 'Showing only Ana Example.', true, false]);
        // New's count beside its name stays every new request's.
        expect($(el, '[role="tab"][data-tab="new"]').getAttribute('aria-label')).toMatch(/3 requests/);
        await click(el, '[role="tab"][data-tab="setAside"]');
        expect(text($(el, '[data-section="requests"] .kv-empty'))).toBe('No requests set aside for Ana Example.');
        await click(el, '[role="tab"][data-tab="done"]');
        expect(text($(el, '[data-section="requests"] .kv-empty'))).toBe('No requests done for Ana Example yet.');
        await showAbsenceList(el);
        expect($$(el, 'tbody tr').map((tr) => tr.dataset.id)).toEqual(['a-2']);
        await click(el, '[data-action="everyone"]');
        expect([$(el, '[data-note="person"]'), $$(el, 'tbody tr').length, el.shadowRoot.activeElement]).toEqual([null, 3, $(el, '[role="tab"][data-section="absences"]')]);
        // An absence of someone else's open in the editor is put away too.
        await click(el, 'tbody tr[data-id="a-1"] button');
        expect(Boolean($(el, '[data-panel="record"]'))).toBe(true);
        el.showPerson('t-dov');
        await flush();
        expect([text($(el, '[data-section="absences"] .kv-empty')), Boolean($(el, '[data-panel="record"]'))]).toEqual(['No absence records for Dov Test in these dates.', false]);
        el.query = 'ben';
        await flush();
        expect([$(el, '[data-note="person"]'), $$(el, 'tbody tr').map((tr) => tr.dataset.id)]).toEqual([null, ['a-1']]);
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
        expect(el.barSaid.dates.label).toBe('Tue, Dec 1 to Thu, Dec 31');
        expect($$(el, 'tbody tr').map((tr) => [...tr.querySelectorAll('td')].slice(0, 4).map(text))).toEqual([
            ['not a date', '(no name)', 'Whole day', '—'],
            ['Wed, Dec 2', '(no name) (inactive)', '9am to ?', '—'],
            // R39 (LEAVE-78): one time alone is said as Kvell counts it; Ana has no shift on Wednesdays.
            ['Wed, Dec 2', 'Ana Example', "? to 10:00?This absence has only an end time, 10:00 AM, and no shift of theirs is then or before, so Kvell counts from the start of the day until then. Choose it to confirm or fix the times: enter both and save.", '—'],
            ['Wed, Dec 2', 'Ana Example', '8:00 AM to 9:00 AM', '—'],
            ['Wed, Dec 2', 'Ana Example', '10:00 AM to 11:00 AM', '—'],
            ['No date', 'Ana Example', 'Whole day', '—'],
            ['No date', 'Ana Example', 'Whole day', '—']
        ]);
        expect(await offered(panel(el, 'record'))).toEqual(['(no name)', 'Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
    });
});

describe('LEAVE-15 SHOW-741 D220 every absence can be reached: the top bar\'s arrows move the dates held', () => {
    const asks = (el) => {
        const handler = jest.fn();
        el.addEventListener('needdata', handler);
        return () => handler.mock.calls.map((c) => c[0].detail);
    };

    test('back asks for the dates just before those held, forward for those just after, today for those around it, and it says so until they arrive', async () => {
        const data = center({ range: { from: '2026-12-01', to: '2027-01-07' } });
        const el = render(data);
        const asked = asks(el);
        await showAbsences(el);
        expect(el.barSaid.dates).toEqual({ label: 'Tue, Dec 1 to Thu, Jan 7', previous: 'Show the absence records before Tue, Dec 1', next: 'Show the absence records after Thu, Jan 7', group: 'Choose the dates shown', today: 'Show the absence records around today', away: false });
        // No Earlier or Later of its own (D220).
        expect([$(el, '[data-action="earlier"]'), $(el, '[data-action="later"]'), $(el, '.range-row')]).toEqual([null, null, null]);
        el.barAction('previous');
        await flush();
        // A load around Oct 30 holds up to Nov 30, the day before those held now.
        expect(asked()).toEqual([{ date: '2026-10-30' }]);
        expect(el.barSaid.dates.label).toBe('Loading…');
        // Other records arriving for the same dates (a save's reload) don't end the wait.
        el.data = { ...data };
        await flush();
        expect(el.barSaid.dates.label).toBe('Loading…');
        el.data = { ...data, range: { from: '2026-10-01', to: '2026-11-30' }, absences: [{ id: 'old', teacherId: 't-ana', date: '2026-10-14', start: null, end: null, reason: 'Sick' }] };
        await flush();
        // Dates that leave out today: the today mark shows, and asks for those around today.
        expect([el.barSaid.dates.label, el.barSaid.dates.away]).toEqual(['Thu, Oct 1 to Mon, Nov 30', true]);
        expect($$(el, 'tbody tr').map((tr) => tr.dataset.id)).toEqual(['old']);
        el.barAction('next');
        await flush();
        // A load around Dec 8 starts by Dec 1, the day after those held now.
        expect(asked()[1]).toEqual({ date: '2026-12-08' });
        expect(el.barSaid.dates.label).toBe('Loading…');
        el.data = { ...data, range: { from: '2026-10-01', to: '2026-11-30' } };
        await flush();
        el.barAction('today');
        await flush();
        expect(asked()[2]).toEqual({ date: MONDAY });
    });

    test('with no dates held (the preview) there is nothing to move', async () => {
        const el = render(center({ range: { from: 'not a date', to: '2026-12-31' } }));
        await showAbsences(el);
        expect(el.barSaid.dates).toBeNull();
        const none = render(center());
        await showAbsences(none);
        expect(none.barSaid.dates).toBeNull();
    });
});

describe('LEAVE-16 recording an absence: checked in words, saved without a preview (D37)', () => {
    test('SHOW-134 a new absence is made only when Record absence is pressed, then the editor changes it as each field is finished', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await showAbsences(el);
        const form = panel(el, 'record');
        expect(text(form.querySelector('h2'))).toBe('Record absence');
        expect(form.querySelector('[data-field="date"]').value).toBe(MONDAY);
        // One type-ahead field: part of a name lists who has it; choosing one fills in their name.
        await setField(form, '[data-field="teacherId"]', 'BEN', 'input');
        expect(options(form).map(text)).toEqual(['Ben Sample']);
        expect(teacherBox(form).getAttribute('aria-expanded')).toBe('true');
        option(form, '[data-id="t-ben"]').click();
        await flush();
        expect([teacherBox(form).value, chosenTeacher(form), teacherBox(form).getAttribute('aria-expanded')]).toEqual(['Ben Sample', 't-ben', 'false']);
        expect(inTeacher(form, '[role="listbox"]').hidden).toBe(true);
        // Filling the form makes nothing: recording has consequences, so only the press does (LEAVE-16).
        expect([problems(el, '[data-panel="record"]'), sent()]).toEqual([[], []]);
        expect(text($(el, '[data-action="save-absence"]'))).toBe('Record absence');
        // Ben is already absent today: pressed, that is said in words and nothing is sent.
        await click(el, '[data-action="save-absence"]');
        expect([problems(el, '[data-panel="record"]'), sent()]).toEqual([['Ben Sample is already absent at that time on Mon, Dec 7.'], []]);
        // Another day can be: still nothing until pressed; then the absence is made, once.
        await setField(form, '[data-field="date"]', '2026-12-09');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ben', date: '2026-12-09', start: null, end: null, reason: null }, token: expect.stringMatching(/^absence-\d+$/) }]);
        expect(text($(el, '[data-status="record"]'))).toBe('Saving…');
        // Changed while it is being made: nothing more is sent until it is made.
        await setField(form, 'input[data-field="wholeDay"]', false);
        await setField(form, '[data-field="start"]', '09:00');
        await setField(form, '[data-field="end"]', '10:30');
        expect([...form.querySelector('select[data-field="reason"]').options].map((o) => o.textContent)).toEqual(['None given', 'Sick', 'Planned leave']);
        await setField(form, 'select[data-field="reason"]', 'Planned leave');
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toHaveLength(1);
        el.data = { ...data, absences: [...data.absences, { id: 'a-new', teacherId: 't-ben', date: '2026-12-09', start: null, end: null, reason: null }] };
        await flush();
        await answer(el, sent()[0]);
        // Made, but what was finished meanwhile is still being saved: "Saving…", never "Saved: …" yet (SHOW-134).
        expect(text($(el, '.note span'))).toBe('Saving…');
        // The new one is now the absence the editor changes; what was finished meanwhile goes as a change to it.
        expect([text(panel(el, 'record').querySelector('h2')), text(panel(el, 'record').querySelector('.kv-panel-kind')), $(el, '[data-action="save-absence"]')]).toEqual(['Ben Sample', 'Change absence · Wed, Dec 9', null]);
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'absence', record: { id: 'a-new', teacherId: 't-ben', date: '2026-12-09', start: '09:00', end: '10:30', reason: 'Planned leave' }, token: expect.stringMatching(/^absence-\d+$/) });
        await answer(el, sent()[1]);
        // What was saved is the frame's saved line's (SHOW-134); the note says what it does to that day.
        expect(text($(el, '.note span'))).toMatch(/ on Wed, Dec 9\.$/);
        expect([Boolean(panel(el, 'record')), text($(el, '[data-status="record"]')), el.shadowRoot.activeElement === $(el, '.note')]).toEqual([true, '', false]);
    });

    test('missing teacher, date or times, and a clash with one already recorded, are said in words', async () => {
        const el = render(center({ range: { from: '2026-12-01', to: '2026-12-31' } }));
        const sent = saves(el);
        await showAbsences(el);
        const form = panel(el, 'record');
        await setField(form, '[data-field="date"]', '');
        await setField(form, 'input[data-field="wholeDay"]', false);
        await setField(form, '[data-field="start"]', '10:00');
        await setField(form, '[data-field="end"]', '09:00');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Choose who is absent.', 'Enter the date.', 'The end time must be after the start time.']);
        await pickTeacher(form, 't-ana');
        await setField(form, '[data-field="date"]', '2026-12-08');
        await setField(form, '[data-field="start"]', '10:30');
        await setField(form, '[data-field="end"]', '12:00');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Ana Example is already absent at that time on Tue, Dec 8.']);
        expect(sent()).toEqual([]);
        await setField(form, '[data-field="start"]', '11:00');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toHaveLength(1);
        expect($(el, '[data-panel="record"] .errors')).toBeNull();
        await answer(el, sent()[0]);
        // Saved, but not in the records here: the frame's saved line says it saved, and the note adds nothing (SHOW-134).
        expect($(el, '.note')).toBeNull();
    });

    test('with no reasons set up it says where they are kept, and saves with none', async () => {
        const data = center();
        delete data.center.absenceReasons;
        delete data.absences;
        const el = render(data);
        const sent = saves(el);
        await showAbsences(el);
        expect(text($(el, '[data-panel="record"] select[data-field="reason"] + *') ?? $$(el, '[data-panel="record"] p.kv-label:not(.kv-status)')[0])).toBe('You can add reasons in Setup.');
        await pickTeacher(panel(el, 'record'), 't-dov');
        await click(el, '[data-action="save-absence"]');
        expect(sent()[0].record).toEqual({ teacherId: 't-dov', date: MONDAY, start: null, end: null, reason: null });
        el.data = { ...data, absences: [{ id: 'a-new', teacherId: 't-dov', date: MONDAY, start: null, end: null, reason: null }] };
        await flush();
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toMatch(/ on Mon, Dec 7\.$/);
        // SHOW-134: a refused Undo leaves the line; one that goes through takes it away.
        el.saved = { token: 'undo-1', ok: false, error: 'Someone changed it since.' };
        await flush();
        expect(text($(el, '.note span'))).toMatch(/ on Mon, Dec 7\.$/);
        el.saved = { token: 'undo-2', ok: true, said: 'Undone: added an absence.' };
        await flush();
        expect($(el, '.note span')).toBeNull();
    });

    test('inactive teachers are not offered for a new absence', async () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-dov' ? { ...t, active: false } : t));
        const el = render(data);
        await showAbsences(el);
        expect(await offered(panel(el, 'record'))).toEqual(['Ana Example', 'Ben Sample', 'Cara Float']);
        // Typed in full, an inactive teacher's name chooses no one.
        await setField(panel(el, 'record'), '[data-field="teacherId"]', 'Dov Test', 'input');
        expect([chosenTeacher(panel(el, 'record')), await offered(panel(el, 'record')), text(inTeacher(panel(el, 'record'), '[role="status"]'))]).toEqual(['', [], 'No active teachers match.']);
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
        await setField(form, '[data-field="date"]', '2027-01-20');
        await pickTeacher(form, 't-ana');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual(['Checking Wed, Jan 20 before saving…']);
        expect([sent(), asked()]).toEqual([[], ['2027-01-20']]);
        // Its records arrive, holding an absence that day: the clash is now seen, by itself.
        el.data = { ...data, range: { from: '2027-01-01', to: '2027-02-20' }, absences: [{ id: 'j1', teacherId: 't-ana', date: '2027-01-20', start: null, end: null }] };
        await flush();
        expect(problems(el, '[data-panel="record"]')).toEqual(['Ana Example is already absent at that time on Wed, Jan 20.']);
        el.data = { ...data, range: { from: '2027-01-01', to: '2027-02-20' }, absences: [] };
        await flush();
        expect(sent()).toEqual([]);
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
        expect(problems(el)).toEqual(['Still loading Mon, Jan 11 to Tue, Jan 12. Please try again in a moment.']);
        expect([sent(), asked()]).toEqual([[], ['2027-01-11 to 2027-01-12']]);
        el.data = { ...data, range: { from: '2027-01-01', to: '2027-02-11' }, absences: [{ id: 'j1', teacherId: 't-ana', date: '2027-01-11', start: null, end: null }] };
        await flush();
        await click(el, '[data-action="accept"]');
        expect(sent()[0].changes.map((c) => c.record.date ?? c.record.status)).toEqual(['2027-01-12', 'accepted']);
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
            el.shadowRoot.activeElement === form.querySelector('[data-field="teacherId"]')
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
        expect([plain.recordAbsence, panel(plain, 'record'), Boolean($(plain, '[data-section="requests"].split'))]).toEqual([null, null, true]);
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
        expect([chosenTeacher(panel(gone, 'record')), gone.shadowRoot.activeElement === panel(gone, 'record').querySelector('[data-field="teacherId"]')]).toEqual(['', true]);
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
        // Changing what the search narrows to drops the question.
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        el.query = 'ben';
        await flush();
        expect(form().querySelector('.kv-ask')).toBeNull();
        await click(el, '[data-panel="record"] [data-action="ask-remove"]');
        await click(el, '[data-panel="record"] [data-action="remove"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'absence', id: 'a-1', token: expect.stringMatching(/^leave-\d+$/) }]);
        expect([form(), $(el, '.note')]).toEqual([null, null]);
        // SHOW-135: said once its own answer comes back, or why not.
        await answer(el, { ...sent()[0], token: 'other' }, false, 'No.');
        expect($(el, '.note')).toBeNull();
        await answer(el, sent()[0]);
        // Removed: the frame's saved line says so, with Undo (SHOW-134); the note doesn't say it again, and
        // focus stays on Record absence, where it went when the row's editor closed.
        expect([$(el, '.note'), barFocusedOn(el, 'record')]).toEqual([null, true]);
        // Recording a new one offers no Remove.
        await click(el, '[data-action="record"]');
        expect(form().querySelector('[data-action="ask-remove"]')).toBeNull();
    });
});

describe('LEAVE-23 given a teacher, the Time off screen opens on recording their absence', () => {
    test('the absences open with that teacher chosen in Record absence, even with nothing recorded', async () => {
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
        // D221: the list isn't narrowed to him (only the top bar's search narrows it): everyone's show.
        expect($$(el, 'tbody tr')).toHaveLength(3);
        const sent = saves(el);
        await click(el, '[data-action="save-absence"]');
        expect(sent()[0].record).toEqual({ teacherId: 't-dov', date: MONDAY, start: null, end: null, reason: null });
    });

    test('with no teacher given it opens on the requests; an inactive teacher is not chosen and Save refuses in words', async () => {
        const el = render();
        el.teacherId = null;
        await flush();
        expect([el.teacherId, Boolean($(el, '[data-section="requests"].split'))]).toEqual([null, true]);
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

describe('LEAVE-16 a reason taken out of the list is not saved', () => {
    test('LEAVE-16 a reason removed in Setup while chosen is cleared, and the absence saves with none given', async () => {
        const data = center();
        data.center.absenceReasons = ['Sick', 'Planned leave', 'Jury duty'];
        const el = render(data);
        const sent = saves(el);
        await showAbsences(el);
        const form = () => panel(el, 'record');
        await pickTeacher(form(), 't-ben');
        await setField(form(), '[data-field="date"]', '2026-12-09');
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

describe('SETUP-77 Time off\'s days and times are Kvell\'s own date and time fields (U5)', () => {
    test('a request\'s days and times are read however they are typed, and shown the Kvell way', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        const shown = (field) => shownText(p.querySelector(`[data-field="${field}"]`));
        expect([shown('startDate'), shown('start'), shown('end')]).toEqual(['Wed, Dec 9', '1:00 PM', '5:00 PM']);
        await setField(p, '[data-field="end"]', '4p');
        await setField(p, '[data-field="endDate"]', '12/10');
        expect([shown('end'), shown('endDate')]).toEqual(['4:00 PM', 'Thu, Dec 10']);
        expect(sent().map((c) => [c.record.end, c.record.endDate])).toEqual([['16:00', null]]);
    });

    test('a time that can\'t be read is kept as typed, marked, said how to write, and never saved', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        await setField(p, '[data-field="end"]', 'later');
        const end = p.querySelector('[data-field="end"]');
        expect([shownText(end), end.dataset.invalid, problems(el), sent()]).toEqual(['later', 'true', ['Write the times such as 7:30 AM or 2:15 PM.'], []]);
        expect(held(el)).toEqual(['Cancel', 'Not saved yet']);
        // Record absence's times the same, with nothing sent on the press.
        await showAbsences(el);
        const form = panel(el, 'record');
        await pickTeacher(form, 't-ana');
        await setField(form, '[data-field="date"]', 'Dec 9');
        await setField(form, 'input[data-field="wholeDay"]', false);
        await setField(form, '[data-field="start"]', '9');
        await setField(form, '[data-field="end"]', 'noonish');
        await click(el, '[data-action="save-absence"]');
        const shown = (field) => shownText(form.querySelector(`[data-field="${field}"]`));
        expect([shown('date'), shown('start'), shown('end'), problems(el, '[data-panel="record"]'), sent()]).toEqual([
            'Wed, Dec 9',
            '9:00 AM',
            'noonish',
            ['Write the times such as 7:30 AM or 2:15 PM.'],
            []
        ]);
    });

    test('a date that can\'t be read is kept as typed, marked and never saved', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        await setField(p, '[data-field="endDate"]', 'soon');
        const end = p.querySelector('[data-field="endDate"]');
        expect([shownText(end), end.dataset.invalid, problems(el), held(el), sent()]).toEqual(['soon', 'true', ['The last day is not a date.'], ['Cancel', 'Not saved yet'], []]);
    });

    test('SHOW-134 a kept draft\'s unreadable day shows as typed when the request is chosen again or reopened, and emptying it saves no last day', async () => {
        const el = render();
        const sent = saves(el);
        const endDate = () => panel(el, 'request').querySelector('[data-field="endDate"]');
        await choose(el, 'rq-2'); // its last day is Wed, Dec 23
        await setField(panel(el, 'request'), '[data-field="endDate"]', 'soon');
        // Another request, then back: the kept draft shows "soon", marked, never an empty box.
        await choose(el, 'rq-1');
        await choose(el, 'rq-2');
        expect([shownText(endDate()), markedWrong(endDate()), problems(el), sent()]).toEqual(['soon', true, ['The last day is not a date.'], []]);
        // Closed and opened again: the same.
        await click(el, '[data-panel="request"] [data-action="close-panel"]');
        await choose(el, 'rq-2');
        expect([shownText(endDate()), problems(el), sent()]).toEqual(['soon', ['The last day is not a date.'], []]);
        // Emptying the box is a change: the request saved with no last day, nothing held.
        await setField(panel(el, 'request'), '[data-field="endDate"]', '');
        expect([sent().map((c) => [c.record.id, c.record.endDate]), problems(el), shownText(endDate())]).toEqual([[['rq-2', null]], [], '']);
    });
});

describe('LEAVE-16 required fields say so, and Remove is quieter than Change (U22, U23)', () => {
    test('Teacher and Date are marked required in words and for screen readers; Remove is a quiet text button set apart', async () => {
        const el = render();
        await showAbsences(el);
        const form = panel(el, 'record');
        expect([text(inTeacher(form, 'label')), teacherBox(form).getAttribute('aria-required')]).toEqual(['Teacher (required)', 'true']);
        // The date shows in its box as Kvell writes it (U16, SETUP-77).
        const date = form.querySelector('[data-field="date"]').shadowRoot;
        expect([text(date.querySelector('label')), date.querySelector('input').getAttribute('aria-required'), date.querySelector('input').value]).toEqual(['Date (required)', 'true', 'Mon, Dec 7']);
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
            form.querySelector('[data-field="date"]').value,
            form.querySelector('[data-field="start"]').value,
            form.querySelector('[data-field="end"]').value,
            form.querySelector('select[data-field="reason"]').value
        ]).toEqual(['t-ana', 'Ana Example', '2026-12-08', '09:00', '11:00', 'Sick']);
        const row = $(el, 'tr[data-id="a-2"]');
        const change = row.querySelector('[data-action="change"]');
        expect([row.className, change.getAttribute('aria-pressed'), change.getAttribute('aria-label')]).toEqual(['kv-selected', 'true', "Change Ana Example's absence on Tue, Dec 8"]);
        // Its own times don't clash with itself; the change saves as the field is finished (SHOW-134), with no Save.
        expect($(el, '[data-action="save-absence"]')).toBeNull();
        await setField(form, '[data-field="end"]', '12:00');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'absence', record: { id: 'a-2', teacherId: 't-ana', date: '2026-12-08', start: '09:00', end: '12:00', reason: 'Sick' }, token: expect.any(String) }]);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toMatch(/ on Tue, Dec 8\.$/);
        // The editor stays on it, where the admin is working.
        expect([Boolean(panel(el, 'record')), $(el, 'tr[data-id="a-2"]').className]).toEqual([true, 'kv-selected']);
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
        await setField(panel(el, 'record'), '[data-field="start"]', '10:00');
        expect([problems(el, '[data-panel="record"]'), sent()]).toEqual([['Ana Example is already absent at that time on Tue, Dec 8.'], []]);
    });

    test('SHOW-134 Close keeps a change that can\'t be saved yet, focus back on its row; opened again it is there with its error, and Cancel puts back what is saved', async () => {
        const el = render();
        const sent = saves(el);
        await showAbsences(el);
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        await setField(panel(el, 'record'), 'input[data-field="wholeDay"]', false);
        expect([...panel(el, 'record').querySelectorAll('.kv-actions > *')].map(text)).toEqual(['Cancel', 'Not saved yet', 'Remove']);
        await click(el, '[data-action="close-panel"]');
        expect([panel(el, 'record'), sent(), el.shadowRoot.activeElement === $(el, 'tr[data-id="a-1"] [data-action="change"]')]).toEqual([null, [], true]);
        // Opened again, it is as the admin left it, with why it can't be saved.
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        expect([panel(el, 'record').querySelector('input[data-field="wholeDay"]').checked, problems(el, '[data-panel="record"]')]).toEqual([false, ['Enter a start and an end time, or choose whole day.']]);
        // Cancel is a content-width button in the actions row, as in the other editors; it puts back what is saved.
        expect($(el, '[data-panel="record"] [data-action="cancel-changes"]').parentElement.className).toBe('kv-actions');
        await click(el, '[data-panel="record"] [data-action="cancel-changes"]');
        expect([panel(el, 'record').querySelector('input[data-field="wholeDay"]').checked, problems(el, '[data-panel="record"]'), sent()]).toEqual([true, [], []]);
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
        await setField(form, 'select[data-field="reason"]', 'Sick');
        expect(sent()[0].record).toEqual({ id: 'a-1', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: 'Sick' });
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
        expect([chosenTeacher(form), teacherBox(form).value, form.querySelector('[data-field="date"]').value]).toEqual(['', '(no name)', '']);
    });
});

describe('LEAVE-16 the teacher is one type-ahead field (U19)', () => {
    // As the browser sends it: a key press crosses out of the teacher field to the panel unless the field keeps it.
    const key = async (node, k) => {
        node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true }));
        await flush();
    };

    test('arrow keys open the list and move through it, Enter chooses, Escape closes it; the active one is said', async () => {
        const el = render();
        await showAbsences(el);
        const form = panel(el, 'record');
        const box = teacherBox(form);
        expect([box.getAttribute('role'), box.getAttribute('aria-expanded'), box.getAttribute('aria-autocomplete')]).toEqual(['combobox', 'false', 'list']);
        await key(box, 'ArrowDown');
        const active = () => options(form).find((o) => o.getAttribute('aria-selected') === 'true');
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
        expect(deepAll(el.shadowRoot, '[role="listbox"]').map((l) => l.getAttribute('tabindex'))).toEqual(['-1']);
        // Escape with the list closed is the panel's: it puts Record absence away (LEAVE-20).
        await key(box, 'Escape');
        expect(panel(el, 'record')).toBeNull();
    });

    test('a name typed in full chooses that teacher; part of one waits for a choice; leaving the box closes the list', async () => {
        const el = render();
        await showAbsences(el);
        const form = panel(el, 'record');
        await setField(form, '[data-field="teacherId"]', ' cara float ', 'input');
        expect(chosenTeacher(form)).toBe('t-cara');
        await setField(form, '[data-field="teacherId"]', 'Car', 'input');
        expect(chosenTeacher(form)).toBe('');
        teacherBox(form).dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(teacherBox(form).getAttribute('aria-expanded')).toBe('false');
        // A press on a match keeps focus in the box, so the click lands.
        await offered(form);
        const press = new CustomEvent('mousedown', { cancelable: true });
        options(form)[0].dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        // Enter with no match left does nothing.
        await setField(form, '[data-field="teacherId"]', 'zzz', 'input');
        await key(teacherBox(form), 'Enter');
        expect(chosenTeacher(form)).toBe('');
    });
});

// R39 (D174): an absence with only one of its two times, which only the door on one computer or in the
// cloud, or older records, can hold. Ana works two shifts on Mondays here: 7:00 to 12:00 and 15:00 to 18:00.
function twoShifts() {
    const data = center({ range: { from: '2026-12-01', to: '2026-12-31' } });
    data.usualBlocks = [
        ...data.usualBlocks.filter((b) => b.teacherId !== 't-ana'),
        { id: 'b-am', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
        { id: 'b-pm', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '15:00', end: '18:00' }
    ];
    data.absences = [{ id: 'a-one', teacherId: 't-ana', date: MONDAY, start: '09:00', end: null, reason: 'Sick' }];
    return data;
}

describe('LEAVE-78 an absence with only one of its two times says how Kvell counts it, asking for the times', () => {
    test('LEAVE-78 its times as stored, then the whole shift Kvell counts and what to do; nothing changed by Kvell', async () => {
        const el = render(twoShifts());
        const sent = saves(el);
        await showAbsenceList(el);
        const row = $(el, 'tbody tr[data-id="a-one"]');
        const note = row.querySelector('[data-note="one-time"]');
        expect([row.querySelectorAll('td')[2].firstChild.textContent, note.querySelector('[aria-hidden="true"]').textContent, note.lastChild.textContent]).toEqual([
            '09:00 to ?',
            '?',
            'This absence has only a start time, so Kvell counts their whole shift, 7:00 AM to 12:00 PM. Choose it to confirm or fix the times: enter both and save.'
        ]);
        expect(sent()).toEqual([]);
    });

    test('LEAVE-78 both times, a whole day, or a time that can\'t be read: nothing more is said', async () => {
        const data = twoShifts();
        data.absences = [
            { id: 'a-both', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'a-whole', teacherId: 't-ben', date: MONDAY, start: null, end: null },
            { id: 'a-odd', teacherId: 't-cara', date: MONDAY, start: 'nine', end: null }
        ];
        const el = render(data);
        await showAbsenceList(el);
        expect($$(el, 'tbody tr')).toHaveLength(3);
        expect($$(el, '[data-note="one-time"]')).toHaveLength(0);
    });
});

describe('LEAVE-79 a clash with an absence held with one time is judged by the shift it counts as', () => {
    test('LEAVE-79 Record absence: inside the shift counted is already absent; the other shift is not', async () => {
        const el = render(twoShifts());
        const sent = saves(el);
        await showAbsences(el);
        const form = panel(el, 'record');
        await pickTeacher(form, 't-ana');
        await setField(form, '[data-field="date"]', MONDAY);
        await setField(form, 'input[data-field="wholeDay"]', false);
        await setField(form, '[data-field="start"]', '10:00');
        await setField(form, '[data-field="end"]', '11:00');
        await click(el, '[data-action="save-absence"]');
        expect([problems(el, '[data-panel="record"]'), sent()]).toEqual([['Ana Example is already absent at that time on Mon, Dec 7.'], []]);
        await setField(form, '[data-field="start"]', '15:00');
        await setField(form, '[data-field="end"]', '16:00');
        await click(el, '[data-action="save-absence"]');
        expect(problems(el, '[data-panel="record"]')).toEqual([]);
        expect(sent()[0]).toMatchObject({ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: MONDAY, start: '15:00', end: '16:00' } });
    });
});
