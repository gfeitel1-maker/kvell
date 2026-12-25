// The Calendar, the new year, messages and the form link on a department's sheet (docs/protocol/kinds.md): what a
// center that renamed nothing reads, held letter for letter to what was written on these screens before they asked for
// their words; then a center's own words, and a made-up sheet with no school year. Every name is invented.
import { createElement } from 'lwc';
import KvellSchoolYear from 'c/kvellSchoolYear';
import KvellNewYear from 'c/kvellNewYear';
import KvellFormLink, { NEW_LINK_QUESTION, newLinkQuestion } from 'c/kvellFormLink';
import KvellEarlyBreaks from 'c/kvellEarlyBreaks';
import KvellMessageWording from 'c/kvellMessageWording';
import { sheetOf, yearFirstMonth, LAST_RESORT } from 'c/kvellKinds';
import { wordsFor } from 'c/kvellWords';
import { KVELL_WORDING, kvellWording, wordingFor, composeRoom, checkWording } from 'c/kvellMessages';
import { programProblems } from 'c/kvellCalendarRules';
import { describeChange, recordName } from 'c/kvellChangeWords';
import { importPlan, eventKey } from 'c/kvellCalendarPlan';
import { readDate } from 'c/kvellDateTime';
import { readRows } from 'c/kvellCalendarFile';
import { programRows, programDraft } from '../programs';
import { smallCenter, programCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, flushTask, resetPage } from 'kvell-test/testSupport';
import { STRANGE } from '../../../../../scripts/lib/strangeSheet';

jest.mock('c/kvellKinds', () => {
    const kinds = jest.requireActual('c/kvellKinds');
    return { ...kinds, sheetOf: jest.fn(kinds.sheetOf) };
});
const { sheetOf: first } = jest.requireActual('c/kvellKinds');

/** A center's own words, so what a screen asks for shows. */
const RENAMED = { room: 'area', teacher: 'educator', cover: 'fill-in', ageGroup: 'bunch', program: 'clinic' };
const EARLY = /\bteachers?\b|\brooms?\b|\bage groups?\b|\bchild(ren)?\b|\bschool\b|\bspecial programs?\b|toddlers|pre-k/i;

function center(words) {
    const data = programCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: [] };
    return words ? { ...data, words } : data;
}
function bare(words) {
    const data = center(words);
    return { ...data, programs: [], programDays: [], ageGroups: [], rooms: [], teachers: [], usualBlocks: [], covers: [] };
}
function show(tag, is, props) {
    const el = createElement(tag, { is });
    Object.assign(el, props);
    document.body.appendChild(el);
    return el;
}
/** The Calendar, with the last thing it told the top bar as `barSaid`. */
function calendar(data) {
    const el = createElement('c-kvell-school-year', { is: KvellSchoolYear });
    Object.assign(el, { data, today: MONDAY });
    el.addEventListener('bar', (e) => (el.barSaid = e.detail));
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const text = (el, s) => $(el, s)?.textContent.trim();
/** Everything a screen and its parts show or have read out. */
function said(root) {
    const own = [...root.querySelectorAll('*')].flatMap((n) => [
        ...[...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent),
        ...['aria-label', 'title', 'placeholder'].map((a) => n.getAttribute(a) ?? ''),
        ...(n.shadowRoot ? [said(n.shadowRoot)] : [])
    ]);
    return own.join('\n');
}
async function addProgram(el) {
    $(el, '[data-action="add-program"]').click();
    await flushTask();
    const who = $(el, '[data-program="who"][value="group"]');
    who.checked = true;
    who.dispatchEvent(new CustomEvent('change'));
    await flushTask();
}
const programForm = (el) => [
    $(el, '[data-program="who"][value="group"]').closest('label').textContent.trim(),
    text(el, '[data-program="ageGroupId"] option'),
    $(el, '[data-program="ageGroupId"]').closest('.kv-field').querySelector('label').textContent,
    $(el, '[data-program="childCount"]').closest('.kv-field').querySelector('label').textContent
];
async function dropped(el, name, content) {
    const event = new CustomEvent('drop', { cancelable: true });
    event.dataTransfer = { files: [new File([content], name)] };
    fileDrop(el).shadowRoot.querySelector('.import').dispatchEvent(event);
    for (let i = 0; i < 6; i++) await flushTask();
}
const fileDrop = (el) => $(el, 'c-kvell-calendar-file-drop');
const drawn = (el) => fileDrop(el).shadowRoot;

beforeEach(() => sheetOf.mockImplementation(first));
afterEach(() => resetPage());

describe('a center that renamed nothing reads what it read before', () => {
    test('SETUP-40 KIND-3 the Calendar: its year, its bar, its file box and a program\'s form, letter for letter', async () => {
        const el = calendar(center());
        await flushTask();
        expect([text(el, '.year-title'), text(el, '.year-notes-card h2')]).toEqual(['School year 2026 to 2027', 'Special days, 2026 to 2027']);
        expect([el.barSaid.dates.label, el.barSaid.dates.group, el.barSaid.dates.today]).toEqual(['2026 to 2027', 'Choose a school year', 'Back to this school year']);
        expect($$(el, '.month-title').map((m) => m.textContent)).toEqual(['September 2026', 'October 2026', 'November 2026', 'December 2026', 'January 2027', 'February 2027', 'March 2027', 'April 2027', 'May 2027', 'June 2027', 'July 2027', 'August 2027']);
        expect([drawn(el).querySelector('section').getAttribute('aria-label'), drawn(el).querySelector('.drop-words').textContent]).toEqual(["The school's calendar", "Drop the school's calendar here"]);
        await addProgram(el);
        expect(programForm(el)).toEqual(['An age group', 'Choose an age group', 'Age group (required)', 'Children (required)']);
    });

    test('SETUP-82 a program\'s days, with none and with some', () => {
        const row = (days) => programRows({ data: { ...center(), programDays: days }, from: '2026-09-01', to: '2027-08-31', today: MONDAY })[0].placed;
        const id = programRows({ data: center(), from: '2026-09-01', to: '2027-08-31', today: MONDAY })[0].id;
        expect(row([])).toBe('No days this school year');
        expect(row([{ id: 'd', programId: id, date: MONDAY, repeatUntil: null, skippedDates: [] }])).toBe('1 day this school year, the next is today');
    });

    test('SETUP-43 a file read: its title and the events outside the year', async () => {
        const el = calendar(center());
        await flushTask();
        await dropped(el, 'dates.csv', 'Date,Name\n10/12/2026,Staff day\n10/12/2028,Later day\n');
        expect(drawn(el).querySelector('.review-title').textContent).toBe('From dates.csv: 1 event in this school year');
        expect([...drawn(el).querySelectorAll('.review-notes li')].map((li) => li.textContent)).toEqual(['1 event in another school year.']);
    });

    test('SETUP-83 SETUP-46 HIST-6 what is refused, a day with no name, and two changes in the history', () => {
        const data = center();
        const problems = programProblems({ ...programDraft(null), who: 'group' }, { data });
        expect([problems.ageGroupId, problems.childCount, programProblems(programDraft(null), { data }).who]).toEqual(['Choose an age group.', 'Enter how many children, a whole number from 1 to 999.', 'Choose an age group or a number of staff.']);
        const plan = importPlan({ events: [{ name: '', start: '2026-10-12', end: '2026-10-12' }] }, { data, from: '2026-09-01', to: '2027-08-31', edits: { 'ev-0': { kind: 'closed' } } });
        expect(plan.rows[0].records[0].label).toBe('From the school calendar');
        expect(describeChange({ type: 'saveRecord', kind: 'override', record: { roomId: 'r-pre' } }, data).label).toMatch(/: fewer children$/);
        expect(recordName({ kind: 'messageTemplate', type: 'saveRecord', record: { kind: 'room' } }, data)).toBe("Kvell's wording for a cover in their room");
    });

    test('MSG-502 Kvell\'s wording of the room message and its title', async () => {
        const room = {
            subject: "Who's in your room on {Day}",
            body: "Hi {First name},\n\nThere's a change to who's in your room on {Day}.\n\n{Covers in their room}\n\nThank you,\n{Center}"
        };
        expect([KVELL_WORDING.room, kvellWording({}).room, wordingFor(center(), 'room')]).toEqual([room, room, { ...room, own: false }]);
        const el = show('c-kvell-message-wording', KvellMessageWording, { data: { ...center(), messageTemplates: [] }, today: MONDAY });
        await flush();
        expect(text(el, '[data-kind="room"] b')).toBe('A cover in their room');
        $(el, '[data-kind="room"]').click();
        await flush();
        expect(text(el, '[data-editor-title]')).toBe('A cover in their room');
        expect(text(el, '[data-preview="body"]')).toContain('Sam Example will be in ');
    });

    test('SETUP-109 FORM-29 SETUP-186 SHOW-620 the new year, the form link and a day that closes early', async () => {
        const year = show('c-kvell-new-year', KvellNewYear, { data: smallCenter(), today: MONDAY, from: '2027-01-04' });
        await flush();
        expect($(year, '[data-field="from"]').label).toBe('First day of the new school year');
        expect(text(year, '[data-plain]')).toMatch(/^Changes here are for the new school year, starting Mon, Jan 4, 2027\. Today's coverage is unaffected: who is in which room changes on that day\.$/);
        year.from = MONDAY;
        await flush();
        expect(text(year, '[data-plain]')).toMatch(/^Changes here are for the new school year, starting today, /);

        const link = show('c-kvell-form-link', KvellFormLink, {});
        link.link = { location: 'c', state: 'set', link: 'https://example.test/f' };
        await flush();
        expect([text(link, '.link-field label'), text(link, '.link-field > span')]).toEqual(["The form's link for teachers", 'Teachers open it to ask for time off, with no sign-in. Share it only with staff.']);
        expect([NEW_LINK_QUESTION, newLinkQuestion({})]).toEqual(Array(2).fill('Make a new link? The old link stops working at once, and teachers who have it will need the new one.'));

        const data = center();
        data.center.specialDays = [{ id: 's', date: TUESDAY, label: 'Early release', closed: false, closeTime: '13:00', roomIds: ['gone'] }];
        const early = show('c-kvell-early-breaks', KvellEarlyBreaks, { data, today: MONDAY, date: TUESDAY });
        await flush();
        expect(text(early, '.early-day')).toBe('Early release: A room no longer here closes at 1:00 PM');
    });
});

describe('KIND-6 what else is asked for', () => {
    test('KIND-6 SETUP-186 the special day\'s note on the form, and the preview\'s made-up rooms where the center has none', async () => {
        const note = async (data) => {
            const el = calendar(data);
            await flushTask();
            $(el, `.day[data-date="${TUESDAY}"]`).click();
            await flushTask();
            $(el, '[data-action="add-special"]').click();
            await flushTask();
            const said = $(el, 'c-kvell-special-day-editor').shadowRoot.textContent;
            resetPage();
            return said.match(/The \w+ form turns away requests for this day, except sick time\./)[0];
        };
        expect([await note(center()), await note(center(RENAMED))]).toEqual(['The teacher form turns away requests for this day, except sick time.', 'The educator form turns away requests for this day, except sick time.']);
        const preview = async (data) => {
            const el = show('c-kvell-message-wording', KvellMessageWording, { data: { ...data, rooms: [], messageTemplates: [] }, today: MONDAY });
            await flush();
            $(el, '[data-kind="room"]').click();
            await flush();
            const said = text(el, '[data-preview="body"]');
            resetPage();
            return said;
        };
        expect(await preview(center())).toContain('Sam Example will be in Toddlers 1 from 9:00 to 11:00 AM.');
        sheetOf.mockReturnValue(STRANGE);
        expect(await preview(bare(wordsFor({}, STRANGE)))).toContain('Sam Example will be in Glimmers 1 from');
    });
});

describe('KIND-6 a center\'s own words', () => {
    test('KIND-6 are said on the Calendar, in what is refused, in the history, in the form\'s link and in Kvell\'s room message', async () => {
        const data = center(RENAMED);
        const el = calendar(data);
        await flushTask();
        await addProgram(el);
        expect(programForm(el)).toEqual(['A bunch', 'Choose a bunch', 'Bunch (required)', 'Children (required)']);
        expect(programProblems(programDraft(null), { data, words: data.words }).who).toBe('Choose a bunch or a number of staff.');
        expect(recordName({ kind: 'messageTemplate', type: 'saveRecord', record: { kind: 'room' } }, data)).toBe("Kvell's wording for a fill-in in their area");
        expect(newLinkQuestion(data.words)).toContain('and educators who have it');
        expect(kvellWording(data.words).room.subject).toBe("Who's in your area on {Day}");
        expect(composeRoom({ data, teacher: { name: 'Ana Example' }, date: MONDAY }, [], []).subject).toBe("Who's in your area on Mon, Dec 7");
        data.center.specialDays = [{ id: 's', date: TUESDAY, label: 'Early release', closed: false, closeTime: '13:00', roomIds: ['gone'] }];
        const early = show('c-kvell-early-breaks', KvellEarlyBreaks, { data, today: MONDAY, date: TUESDAY });
        await flush();
        expect(text(early, '.early-day')).toBe('Early release: An area no longer here closes at 1:00 PM');
    });
});

describe('MSG-502 a center\'s word with { or } in it', () => {
    test('MSG-502 MSG-501 goes into Kvell\'s room wording without them, so it saves and nothing is filled into it', () => {
        for (const room of ['room {A}', 'room {Day}']) {
            const wording = kvellWording({ room }).room;
            expect(checkWording(wording, { kind: 'room' })).toEqual({});
            expect(composeRoom({ data: { ...center(), words: { room } }, teacher: { name: 'Ana Example' }, date: MONDAY }, [], []).subject).toBe(`Who's in your ${room.replace(/[{}]/g, '')} on Mon, Dec 7`);
        }
        expect(kvellWording({ room: '{}' }).room.subject).toBe("Who's in your room on {Day}");
    });
});

describe('KIND-11 a sheet with no school year', () => {
    const strange = () => bare(wordsFor({}, STRANGE));
    beforeEach(() => sheetOf.mockReturnValue(STRANGE));

    test('KIND-11 the Calendar runs January to December, moves a year at a time and calls it a year, with nothing of early childhood', async () => {
        expect([yearFirstMonth(STRANGE), yearFirstMonth(LAST_RESORT)]).toEqual([1, 9]);
        const el = calendar(strange());
        await flushTask();
        expect([text(el, '.year-title'), text(el, '.year-notes-card h2')]).toEqual(['Year 2026', 'Special days, 2026']);
        const months = () => $$(el, '.month-title').map((m) => m.textContent);
        expect([months().length, months()[0], months().at(-1)]).toEqual([12, 'January 2026', 'December 2026']);
        expect($(el, '.day[data-date="2026-12-31"]')).not.toBeNull();
        el.barAction('next');
        await flushTask();
        expect([text(el, '.year-title'), months()[0]]).toEqual(['Year 2027', 'January 2027']);
        el.barAction('today');
        await flushTask();
        expect(text(el, '.year-title')).toBe('Year 2026');
        expect(drawn(el).querySelector('.drop-words').textContent).toBe("Drop the grangle's calendar here");
        expect(said(el.shadowRoot)).not.toMatch(EARLY);
        expect(el.barSaid.dates).toEqual({ label: '2026', previous: 'Previous year', next: 'Next year', group: 'Choose a year', today: 'Back to this year', away: false });
    });

    test('KIND-11 a file is read for that year, a date with no year falling in it, and what is outside it is in another year', async () => {
        expect([readDate('Jun 11', { yearStart: 2026, firstMonth: 1 }), readDate('Jun 11', { yearStart: 2026 }), readDate('Oct 11', { yearStart: 2026, firstMonth: 1 })]).toEqual(['2026-06-11', '2027-06-11', '2026-10-11']);
        expect(readRows([['Date', 'Name'], ['Jun 11', 'Break']], { yearStart: 2026, firstMonth: 1 }).events[0].start).toBe('2026-06-11');
        const el = calendar(strange());
        await flushTask();
        await dropped(el, 'dates.csv', 'Date,Name\nDec 21,Winter day\n10/12/2028,Later day\n');
        expect(drawn(el).querySelector('.review-title').textContent).toBe('From dates.csv: 1 event in this year');
        expect([...drawn(el).querySelectorAll('.review-notes li')].map((li) => li.textContent)).toEqual(['1 event in another year.']);
        expect(drawn(el).querySelector('tbody .when').textContent).toBe('Mon, Dec 21');
    });

    test('KIND-11 an end with no year written, in a month before its start, is in the next year; a September year reads as it did', () => {
        const span = (start, end, firstMonth, yearStart = 2026) => {
            const [e] = readRows([['Start', 'End', 'Name'], [start, end, 'Break']], { yearStart, firstMonth }).events;
            return [e.start, e.end];
        };
        expect(span('Dec 21', 'Jan 1', 1)).toEqual(['2026-12-21', '2027-01-01']);
        expect(span('12/21', '1/1', 1)).toEqual(['2026-12-21', '2027-01-01']);
        expect(span('Dec 21', 'Jan 1', 9)).toEqual(['2026-12-21', '2027-01-01']);
        // A year written, or an earlier day of the same month, is taken as a slip: one day, as before.
        expect(span('Dec 21', 'Jan 1 2026', 1)).toEqual(['2026-12-21', '2026-12-21']);
        expect(span('Dec 21', 'Dec 1', 1)).toEqual(['2026-12-21', '2026-12-21']);
        expect(span('Aug 28', 'Sep 2', 9)).toEqual(['2027-08-28', '2027-08-28']);
    });

    test('KIND-6 the sheet\'s words for a program\'s form, a day with no name and Kvell\'s room message', async () => {
        const data = strange();
        const el = calendar(data);
        await flushTask();
        await addProgram(el);
        expect(programForm(el)).toEqual(['A quib', 'Choose a quib', 'Quib (required)', 'Moppiti (required)']);
        expect(said(el.shadowRoot)).not.toMatch(EARLY);
        const plan = importPlan({ events: [{ name: '', start: '2026-10-12', end: '2026-10-12' }] }, { data, from: '2026-01-01', to: '2026-12-31', edits: { 'ev-0': { kind: 'closed' } } });
        expect(plan.rows[0].records[0].label).toBe('From the grangle calendar');
        expect(eventKey({ name: '', start: '2026-10-12' }, data.words)).toBe('name:from the grangle calendar@2026-10-12');
        expect(kvellWording(data.words).room.body).toContain("who's in your plim on {Day}");
    });
});
