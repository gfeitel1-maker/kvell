import { createElement } from 'lwc';
import { frameHeard } from 'c/kvellAutosave';
import KvellSchoolYear from 'c/kvellSchoolYear';
import { specialDayProblems, specialDayWords } from 'c/kvellCalendarRules';
import { NO_NAME } from 'c/kvellGrid';
import { writeWorkbook, utf8Encode } from 'c/kvellSheets';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, tokenedSaves, resetPage, watchBar } from 'kvell-test/testSupport';
import { typeInto, shownError, descriptionOf, labelOf, markedWrong } from 'kvell-test/fieldDriver';

// Each change carries its own token; what was asked for is the rest of it.
const TOKEN = /^(year|special|program|placing)-\d+$/;

// An invented center with a few special days already on the calendar.
function center(extra = {}, rest = {}) {
    const data = smallCenter();
    data.center = {
        ...data.center,
        id: 'ctr',
        timeZone: 'America/New_York',
        specialDays: [
            { id: 's-thx', date: '2026-11-26', label: 'Thanksgiving', closed: true, roomIds: [] },
            { id: 's-pre', date: '2026-12-18', label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] },
            { id: 's-early', date: '2026-12-24', label: 'Early close', closed: false, openTime: null, closeTime: '13:00', roomIds: [] },
            { id: 's-late', date: '2027-01-11', label: 'Late start', closed: false, openTime: '09:30', closeTime: null, roomIds: [] }
        ],
        ...extra
    };
    return { ...data, ...rest };
}

// The first time: no special day for the whole center yet, only one room's trip (D112).
const FIRST_TIME = () => center({ specialDays: [{ id: 's-pre', date: '2026-12-18', label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] }] });

const tokensOf = new WeakMap();
function render(data = center(), today = MONDAY) {
    const el = watchBar(createElement('c-kvell-school-year', { is: KvellSchoolYear }));
    el.data = data;
    el.today = today;
    tokensOf.set(el, []);
    el.addEventListener('save', (e) => tokensOf.get(el).push(e.detail.change.token));
    document.body.appendChild(el);
    return el;
}

// The screen, the special-day editor inside it (D109) and the school's calendar dropped in (D112), searched as one page.
const PARTS = 'c-kvell-special-day-editor, c-kvell-calendar-file-drop';
const roots = (el) => [el.shadowRoot, ...[...el.shadowRoot.querySelectorAll(PARTS)].map((e) => e.shadowRoot)];
const $ = (el, s) => roots(el).map((r) => r.querySelector(s)).find(Boolean) ?? null;
const $$ = (el, s) => roots(el).flatMap((r) => [...r.querySelectorAll(s)]);
/** What has focus, inside the special-day editor and the calendar dropped in too. */
const focused = (el) => {
    const at = el.shadowRoot.activeElement;
    return ['C-KVELL-SPECIAL-DAY-EDITOR', 'C-KVELL-CALENDAR-FILE-DROP'].includes(at?.tagName) ? at.shadowRoot.activeElement : at;
};
const day = (el, date) => $(el, `.day[data-date="${date}"]`);
const text = (el, s) => $(el, s)?.textContent;
/** What a button's aria-describedby says, as a screen reader reads it. */
const describedBy = (el, b) => (b.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => b.getRootNode().querySelector(`[id="${id}"]`)?.textContent ?? '').join(' ');
/**
 * SHOW-134: no Save to press. Asked for by hand (Enter in a box, or the special-day editor's own
 * finish), the change is sent now, as a Save press did.
 */
// D218: the year moves by the frame's top bar: its arrows and today mark ask the screen (kvellBar).
const NAV = { '[data-nav="previous"]': 'previous', '[data-nav="next"]': 'next', '[data-nav="this"]': 'today' };
async function click(el, s) {
    if (NAV[s]) {
        el.barAction(NAV[s]);
        await flush();
        return;
    }
    const save = /^\[data-save="(\w+)"\]$/.exec(s);
    // A press: a new one's own button (Add special day, Add special program, Place it), else Enter.
    const press = save && el.shadowRoot.querySelector(save[1] === 'program' ? '[data-action="add-program-now"]' : '[data-action="place-it"]');
    if (save?.[1] === 'special') el.shadowRoot.querySelector('c-kvell-special-day-editor').dispatchEvent(new CustomEvent('finish', { detail: { focus: true, byHand: true } }));
    else if (press) press.click();
    else if (save) el.shadowRoot.querySelector(save[1] === 'program' ? '.program-form' : '.placing').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    else $(el, s).click();
    await flush();
}
async function key(target, k) {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));
    await flush();
}
// Kvell's time and date fields (U5) are typed into as a person does: the box, then leaving it.
// Kvell's time and date fields (U5) are typed into as a person does, then left; a plain control gets `kind` only.
const type = (input, value, kind = 'input') => typeInto(input, value, { native: [kind], settle: flush }); // a timer turn after, as this screen re-renders
async function tick(input, checked) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    // A choice among radios is finished once focus leaves the group (SHOW-134): picked, then left.
    if (input.type === 'radio') input.closest('fieldset').dispatchEvent(new CustomEvent('focusout'));
    await flush();
}
async function answer(el, data, ok = true, error = null) {
    el.data = data;
    el.saved = { token: tokensOf.get(el).at(-1), ok, error };
    await flush();
}
/** A file as the browser gives it (read with FileReader); `size` can be made larger than it is. */
function fakeFile(name, content, { size } = {}) {
    const file = new File([content], name);
    if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
    return file;
}
async function drop(el, file) {
    const event = new CustomEvent('drop', { cancelable: true });
    event.dataTransfer = { files: [file] };
    $(el, '.import').dispatchEvent(event); // the whole card takes a file (D112), the list read included
    for (let i = 0; i < 4; i++) await flush(); // the file's bytes, then its rows
}
/** SETUP-155: the records of the events added from files, once a change's saves of them are made. */
function eventsAfter(list, change, prefix = 'ce') {
    let out = [...(list ?? [])];
    change.changes.filter((c) => c.kind === 'calendarEvent').forEach((c, i) => {
        if (c.type === 'removeRecord') out = out.filter((a) => a.id !== c.id);
        else if (c.record.id) out = out.map((a) => (a.id === c.record.id ? { ...a, ...c.record } : a));
        else out.push({ ...c.record, id: `${prefix}${i}` });
    });
    return out;
}

const ics = (...lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines.flat(), 'END:VCALENDAR'].join('\r\n');
const ev = (summary, start, end, ...more) => ['BEGIN:VEVENT', `SUMMARY:${summary}`, `DTSTART;VALUE=DATE:${start}`, ...(end ? [`DTEND;VALUE=DATE:${end}`] : []), ...more, 'END:VEVENT'];
const rows = (el) => $$(el, '.events tbody tr').map((tr) => ({
    name: tr.querySelector('.event-name').textContent,
    facts: tr.querySelector('.event .event-days').textContent,
    kind: tr.querySelector('.guess-kind').value,
    said: tr.querySelector('.said').textContent,
    time: tr.querySelector('.guess-time')?.value ?? null,
    problem: tr.querySelector('.guess-time') ? shownError(tr.querySelector('.guess-time')) || null : null
}));

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
    jest.restoreAllMocks();
});

describe('SETUP-40 the school year', () => {
    test('SHOW-640 a single column opens at the next open month once, keeping the whole year available', async () => {
        const top = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function () {
            return this.dataset.month === '2026-09-01' ? 0 : 240;
        });
        const previous = HTMLElement.prototype.scrollIntoView;
        const seen = [];
        HTMLElement.prototype.scrollIntoView = function () { seen.push(this.dataset.month); };
        try {
            const el = render(center(), '2027-01-31');
            await flush();
            expect(seen).toEqual(['2027-02-01']);
            expect($$(el, '.month')).toHaveLength(12);
            el.data = center();
            await flush();
            expect(seen).toHaveLength(1);
        } finally {
            top.mockRestore();
            if (previous) HTMLElement.prototype.scrollIntoView = previous;
            else delete HTMLElement.prototype.scrollIntoView;
        }
    });

    test('SETUP-40 twelve months, September to August of the school year today is in', () => {
        const el = render();
        expect(text(el, '.year-title')).toBe('School year 2026 to 2027');
        expect($$(el, '.month-title').map((h) => h.textContent)).toEqual([
            'September 2026', 'October 2026', 'November 2026', 'December 2026', 'January 2027', 'February 2027',
            'March 2027', 'April 2027', 'May 2027', 'June 2027', 'July 2027', 'August 2027'
        ]);
        // SHOW-741: the top bar shows the year between its arrows; on this year, no today mark.
        expect(el.barSaid.dates).toEqual({ label: '2026 to 2027', previous: 'Previous year', next: 'Next year', group: 'Choose a school year', today: 'Back to this school year', away: false });
    });

    test('SETUP-40 in August the school year is the one that started the September before', () => {
        const el = render(center(), '2027-08-10');
        expect(text(el, '.year-title')).toBe('School year 2026 to 2027');
    });

    test('SETUP-40 SHOW-741 the top bar\'s arrows move a year either way, and its today mark comes back', async () => {
        const el = render();
        await click(el, '[data-nav="next"]');
        expect(text(el, '.year-title')).toBe('School year 2027 to 2028');
        expect([el.barSaid.dates.label, el.barSaid.dates.away]).toEqual(['2027 to 2028', true]);
        expect(day(el, '2027-09-01')).not.toBeNull();
        await click(el, '[data-nav="previous"]');
        await click(el, '[data-nav="previous"]');
        expect(text(el, '.year-title')).toBe('School year 2025 to 2026');
        await click(el, '[data-nav="this"]');
        expect(text(el, '.year-title')).toBe('School year 2026 to 2027');
    });

    test('SETUP-40 each day is marked by its special days: closed, closed for some rooms, closes early, opens late', () => {
        const el = render();
        expect(day(el, '2026-11-26').classList).toContain('day_closed');
        expect(day(el, '2026-12-18').classList).toContain('day_rooms');
        expect(day(el, '2026-12-24').classList).toContain('day_early');
        expect(day(el, '2027-01-11').classList).toContain('day_late');
        expect(day(el, '2026-12-08').className).toBe('day kv-focus');
    });

    test('SETUP-40 SETUP-81 days are plain numbers: closed in the sunken grey, other special days light blue with a dot, today a bold blue number that never looks chosen (U13, D102)', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSchoolYear.css'), 'utf8');
        expect(css).toMatch(/\n\.day \{[^}]*border: 0;[^}]*background: transparent;/);
        expect(css).toMatch(/\.day_closed \{\s*background: var\(--kv-well\);/);
        expect(css).toMatch(/\.day_rooms,\s*\.day_early,\s*\.day_late \{\s*background: var\(--kv-blue-50\);/);
        expect(css).toMatch(/\.day_rooms::after,\s*\.day_early::after,\s*\.day_late::after \{[^}]*border-radius: var\(--kv-radius-pill\);[^}]*background: var\(--kv-blue\);/);
        // Today is a bold blue number with no fill or outline, so it never looks like the chosen day (blue-50 with a blue outline).
        const sharedCss = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        const today = sharedCss.match(/\n:is\(button, td, div, span\)\.kv-today-number \{([^}]*)\}/)[1];
        expect([/color: var\(--kv-blue\);/.test(today), /font-weight: var\(--kv-weight-strong\);/.test(today), /background|box-shadow|outline|border/.test(today)]).toEqual([true, true, false]);
        expect(css).not.toMatch(/day_today|kv-today-number/);
        expect(css).not.toMatch(/linear-gradient/);
    });

    test('SETUP-40 every mark is said in words on hover and to screen readers, today included', () => {
        const el = render();
        expect(day(el, '2026-11-26').getAttribute('aria-label')).toBe('Thu, Nov 26, 2026: Thanksgiving · Closed day');
        expect(day(el, '2026-11-26').title).toBe(day(el, '2026-11-26').getAttribute('aria-label'));
        expect(day(el, '2026-12-18').getAttribute('aria-label')).toBe('Fri, Dec 18, 2026: Pre-K trip: Pre-K is closed');
        expect(day(el, '2026-12-24').getAttribute('aria-label')).toBe('Thu, Dec 24, 2026: Early close · Closes at 1:00 PM');
        expect(day(el, MONDAY).getAttribute('aria-label')).toBe('Mon, Dec 7, 2026, today: open as usual');
        expect(day(el, MONDAY).classList).toContain('kv-today-number');
        // Today is marked on a day the center doesn't open too (a weekend), as a bold blue number.
        const weekend = render(center(), '2026-12-06');
        expect([...day(weekend, '2026-12-06').classList]).toEqual(['day', 'day_off', 'kv-today-number']);
        expect(day(weekend, '2026-12-06').title).toBe('Sun, Dec 6, 2026, today: the center is closed on these days');
    });

    test('SETUP-40 SHOW-156 D151 the year\'s special days are the Calendar\'s summary, in the right column under its heading card, a run of open days with the same one on one line (U13)', () => {
        const data = center();
        const brk = (date, id) => ({ id, date, label: 'Winter break', closed: true, roomIds: [] });
        data.center.specialDays.push(brk('2026-12-28', 'b1'), brk('2026-12-29', 'b2'), brk('2026-12-30', 'b3'), brk('2026-12-31', 'b4'), brk('2027-01-01', 'b5'), brk('2027-01-04', 'b6'));
        data.words = { closedDay: 'no-school day' };
        const el = render(data);
        const all = [...$(el, '.kv-side .year-notes').querySelectorAll('.note')].map((n) => n.textContent);
        const notes = (prefix) => all.filter((n) => n.startsWith(prefix));
        expect(notes('Dec')).toEqual(['Dec 18 Pre-K trip: Pre-K is closed', 'Dec 24 Early close · Closes at 1:00 PM', 'Dec 28 to 31 Winter break · No-school day']);
        // Over the weekend, Friday and Monday are one run.
        expect(notes('Jan')).toEqual(['Jan 1 to 4 Winter break · No-school day', 'Jan 11 Late start · Opens at 9:30 AM']);
        expect(notes('Oct')).toEqual([]);
        expect(text(el, '.kv-side .year-notes-card h2')).toBe('Special days, 2026 to 2027');
        expect([$(el, '[data-panel="summary"]').parentElement.className, $(el, '.kv-head')]).toEqual(['kv-side', null]);
        // No month lists its own, so every month keeps the same height; the narrow card holds the same list.
        expect($$(el, '.month .note')).toHaveLength(0);
        expect([...$(el, '.year-notes-narrow').querySelectorAll('.note')].map((n) => n.textContent)).toEqual(all);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSchoolYear.css'), 'utf8');
        expect(css).toMatch(/\.year-notes-narrow \{\s*display: none;\s*\}\s*@media \(max-width: 900px\) \{\s*\.year-notes-narrow \{\s*display: grid;\s*\}\s*\.year-notes-card\.kv-side-summary \{\s*display: none;/);
        // A year with none says so.
        const empty = render(center({ specialDays: [] }));
        expect([$(empty, '.kv-side .year-notes'), text(empty, '.kv-side .year-notes-none')]).toEqual([null, 'No special days yet.']);
    });

    test('SETUP-40 D264 each special day in the year\'s list opens its day in the panel: its date a link, reached by Tab, its line said whole', async () => {
        const data = center();
        const brk = (date, id) => ({ id, date, label: 'Winter break', closed: true, roomIds: [] });
        data.center.specialDays.push(brk('2026-12-28', 'b1'), brk('2026-12-29', 'b2'));
        const el = render(data);
        const link = [...$(el, '.kv-side .year-notes').querySelectorAll('.note-date')].find((b) => b.textContent.startsWith('Dec 28'));
        // The house link (kv-link, the focus ring): a button, so Tab reaches it and Enter or Space opens it.
        expect([link.tagName, link.className, link.getAttribute('tabindex'), link.getAttribute('aria-label')])
            .toEqual(['BUTTON', 'kv-link kv-focus note-date', null, 'Open Dec 28 to 29: Winter break · Closed day']);
        // The narrow card's list opens the same way; the programs' lines stay words.
        expect($(el, '.year-notes-narrow .note-date').dataset.date).toBe($(el, '.kv-side .note-date').dataset.date);
        link.click();
        await flush();
        expect([text(el, '.kv-panel-title'), focused(el), day(el, '2026-12-28').classList.contains('kv-selected')]).toEqual(['Mon, Dec 28, 2026', $(el, '.kv-panel-title'), true]);
    });

    test('SETUP-40 D264 a special day on a weekday the center no longer opens: Close puts focus back on its link in the year list, the day being a quiet number', async () => {
        const data = center();
        data.center.specialDays.push({ id: 'sat', date: '2026-12-05', label: 'Old Saturday event', closed: true, roomIds: [] });
        const el = render(data);
        const link = [...$(el, '.kv-side .year-notes').querySelectorAll('.note-date')].find((b) => b.dataset.date === '2026-12-05');
        link.click();
        await flush();
        expect(text(el, '.kv-panel-title')).toBe('Sat, Dec 5, 2026');
        $$(el, 'button').find((b) => b.textContent.trim() === 'Close').click();
        await flush();
        expect([day(el, '2026-12-05').tagName, focused(el), focused(el)?.dataset.date]).toEqual(['SPAN', $(el, '.kv-side .note-date[data-date="2026-12-05"]'), '2026-12-05']);
    });

    test('SETUP-40 a day the center never opens is a quiet number that can\'t be chosen', () => {
        const el = render();
        expect(day(el, '2026-12-05').tagName).toBe('SPAN');
        expect(day(el, '2026-12-05').classList).toContain('day_off');
        expect(day(el, '2026-12-05').getAttribute('aria-hidden')).toBe('true');
        expect(day(el, '2026-12-04').tagName).toBe('BUTTON');
    });

    test('SETUP-40 the year is one Tab stop (today), and arrow keys, Home and End move through the open days', async () => {
        const el = render();
        expect($$(el, 'button.day[tabindex="0"]').map((b) => b.dataset.date)).toEqual([MONDAY]);
        await key(day(el, MONDAY), 'ArrowLeft'); // over the weekend to Friday
        expect(focused(el).dataset.date).toBe('2026-12-04');
        expect($$(el, 'button.day[tabindex="0"]').map((b) => b.dataset.date)).toEqual(['2026-12-04']);
        await key(day(el, '2026-12-04'), 'ArrowRight');
        expect(focused(el).dataset.date).toBe(MONDAY);
        await key(day(el, MONDAY), 'ArrowDown');
        expect(focused(el).dataset.date).toBe('2026-12-14');
        await key(day(el, '2026-12-14'), 'ArrowUp');
        expect(focused(el).dataset.date).toBe(MONDAY);
        await key(day(el, MONDAY), 'End');
        expect(focused(el).dataset.date).toBe('2026-12-31');
        await key(day(el, '2026-12-31'), 'Home');
        expect(focused(el).dataset.date).toBe('2026-12-01');
        await key(day(el, '2026-12-01'), 'a'); // another key does nothing
        expect(focused(el).dataset.date).toBe('2026-12-01');
    });

    test('SETUP-40 arrows stop at the year\'s edges; a key outside a day does nothing; a year without today starts on its first open day', async () => {
        const el = render();
        await key(day(el, MONDAY), 'Home');
        await key(day(el, '2026-12-01'), 'ArrowUp');
        await key(day(el, '2026-12-01'), 'ArrowUp');
        await key(day(el, '2026-11-17'), 'Home');
        await key(day(el, '2026-11-02'), 'ArrowUp');
        await key(day(el, '2026-10-26'), 'Home');
        await key(day(el, '2026-10-01'), 'ArrowUp');
        await key(day(el, '2026-09-24'), 'ArrowUp');
        await key(day(el, '2026-09-17'), 'ArrowUp');
        await key(day(el, '2026-09-10'), 'ArrowUp');
        await key(day(el, '2026-09-03'), 'ArrowUp'); // nothing before September
        expect(focused(el).dataset.date).toBe('2026-09-03');
        await key($(el, '.year-title'), 'ArrowLeft');
        await click(el, '[data-nav="next"]');
        expect($$(el, 'button.day[tabindex="0"]').map((b) => b.dataset.date)).toEqual(['2027-09-01']);
    });

    test('SHOW-640 on a closed today the year\'s Tab stop is the next open day', () => {
        expect($$(render(center(), '2026-12-12'), 'button.day[tabindex="0"]').map((b) => b.dataset.date)).toEqual(['2026-12-14']);
    });

    test('SHOW-640 a weekday a special day closes is passed over: on Thanksgiving the Tab stop is the Friday after', () => {
        expect($$(render(center(), '2026-11-26'), 'button.day[tabindex="0"]').map((b) => b.dataset.date)).toEqual(['2026-11-27']);
    });

    test('SETUP-40 a center open every day has no quiet days, and one open no day has no Tab stop', () => {
        const all = render(center({ openWeekdays: [1, 2, 3, 4, 5, 6, 7] }));
        expect($$(all, '.day_off')).toHaveLength(0);
        const none = render(center({ openWeekdays: [] }));
        expect($$(none, 'button.day')).toHaveLength(0);
    });
});

describe('SETUP-41 a day\'s details in the side panel', () => {
    test('SETUP-41 choosing a day opens its details beside the year, with the day chosen and focus on the title', async () => {
        const el = render();
        expect(text(el, '.kv-side .year-notes-hint')).toBe('Choose a day to see or change it.');
        await click(el, '.day[data-date="2026-11-26"]');
        expect($(el, 'aside').className).toBe('side kv-panel kv-panel-open');
        expect($(el, 'aside').getAttribute('aria-label')).toBe('Thu, Nov 26, 2026: details');
        expect(text(el, '.kv-panel-title')).toBe('Thu, Nov 26, 2026');
        expect(text(el, '.kv-panel-kind')).toBe('1 special day (past)');
        expect(focused(el)).toBe($(el, '.kv-panel-title'));
        expect(day(el, '2026-11-26').classList).toContain('kv-selected');
        expect(day(el, '2026-11-26').getAttribute('aria-current')).toBe('date');
        expect($$(el, '.special-list .kv-row-what').map((r) => r.textContent)).toEqual(['ThanksgivingClosed day']);
    });

    test('SETUP-41 a day with no special day says the usual hours, or just open when they aren\'t set', async () => {
        const el = render();
        await click(el, `.day[data-date="${MONDAY}"]`);
        expect(text(el, '.kv-panel-kind')).toBe('Open as usual, 7:00 AM to 6:00 PM');
        expect($(el, '.special-list')).toBeNull();
        const bare = render(center({ openTime: null }));
        await click(bare, `.day[data-date="${MONDAY}"]`);
        expect(text(bare, '.kv-panel-kind')).toBe('Open as usual');
    });

    test('SETUP-41 Close and Escape close the panel and return focus to the day', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="close"]');
        expect($(el, 'aside').className).toBe('side kv-panel');
        expect(focused(el)).toBe(day(el, '2026-12-08'));
        await click(el, '.day[data-date="2026-12-09"]');
        await key($(el, '.kv-panel-title'), 'Escape');
        expect(focused(el)).toBe(day(el, '2026-12-09'));
        await key($(el, 'aside .kv-status'), 'Escape'); // nothing open: nothing happens
        await key($(el, 'aside .kv-status'), 'Enter');
        expect($(el, 'aside').className).toBe('side kv-panel');
    });

    test('SETUP-41 SHOW-134 Escape closes the editor; another day, or Close, never waits for it, and a draft that can\'t be saved is kept', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        expect(focused(el)).toBe($(el, '[data-special="label"]'));
        await key($(el, '[data-special="label"]'), 'Escape');
        expect($(el, '.editor')).toBeNull();
        expect($(el, 'aside').className).toContain('kv-panel-open'); // the editor's Escape closes the editor only
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow');
        await type($(el, '[data-special="label"]'), '');
        // Another day: the editor gives way without a word; nothing could be saved, so nothing is sent.
        await click(el, '.day[data-date="2026-12-09"]');
        expect([text(el, '.kv-panel-title'), $(el, '.editor'), text(el, '.kv-status'), sent()]).toEqual(['Wed, Dec 9, 2026', null, '', []]);
        // Back on the day, Add special day brings back what was kept.
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        expect($(el, '[data-special="label"]').value).toBe('');
        await click(el, '[data-action="close"]');
        expect([$(el, 'aside').className, focused(el)]).toEqual(['side kv-panel', day(el, '2026-12-08')]);
    });

    test('SETUP-41 the editor refuses what Setup refuses, in the same words', async () => {
        const data = center();
        data.rooms.push({ id: 'r-old', name: 'Old room', active: false });
        data.center.specialDays.push({ id: 's-old', date: '2026-12-08', label: 'Old', closed: true, roomIds: ['r-old'] });
        const el = render(data);
        await click(el, '.day[data-date="2026-11-26"]');
        await click(el, '[data-action="add-special"]');
        await click(el, '[data-save="special"]');
        const errors = () => $$(el, '.kv-error').map((e) => e.textContent);
        expect(errors()).toEqual(['2 things to fix before saving.', 'Thanksgiving already closes the center that day.', 'Give it a name, such as Staff training.']);
        expect(focused(el)).toBe($(el, '.focus-error'));
        // Same words as Setup's own check.
        expect(specialDayProblems({ date: '2026-11-26', label: 'X', closed: true, roomIds: [] }, { data, words: {}, others: data.center.specialDays.filter((d) => d.date === '2026-11-26') }).date).toBe(errors()[1]);
        await click(el, '[data-action="close-special"]');
        await click(el, '[data-action="close"]');
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-change="s-old"]');
        expect($$(el, '.rooms .kv-check').map((l) => l.textContent)).toEqual(['Toddlers', 'Pre-K', 'Old room (not in use)']);
        await type($(el, '[data-special="label"]'), '');
        await click(el, '[data-save="special"]');
        expect(errors()).toContain('Old room is no longer in use: untick it to save.');
        expect($(el, '.rooms input').getAttribute('aria-invalid')).toBe('true');
        expect($(el, '.rooms input').getAttribute('aria-describedby')).toMatch(/^special-rooms-error/);
        await tick($$(el, '.rooms input')[2], false);
        expect(errors()).not.toContain('Old room is no longer in use: untick it to save.');
        await type($(el, '[data-special="label"]'), 'Old');
        expect(errors()).not.toContain('Give it a name, such as Staff training.');
    });

    test('SETUP-41 the hours: times off the marks, outside the usual hours, or changing nothing are refused', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow');
        $$(el, 'input[name="change"]')[1].checked = true;
        $$(el, 'input[name="change"]')[1].dispatchEvent(new CustomEvent('change'));
        await flush();
        await click(el, '[data-save="special"]');
        expect($$(el, '.kv-error').map((e) => e.textContent)).toContain('Choose closed all day, or an opening or closing time.');
        await type($(el, '[data-special="closeTime"]'), '19:00');
        await click(el, '[data-save="special"]');
        const close = () => $(el, '[data-special="closeTime"]');
        expect(shownError(close())).toBe("This can't be later than the usual 6:00 PM.");
        // Its error describes the box (inside Kvell's time field, SETUP-77).
        expect(descriptionOf(close())).toEqual(["This can't be later than the usual 6:00 PM."]);
        await type($(el, '[data-special="closeTime"]'), '12:02');
        await click(el, '[data-save="special"]');
        expect(shownError(close())).toBe('Use a time on a 5-minute mark, such as 7:30 or 7:35.');
        await type($(el, '[data-special="label"]'), 'Snow day');
        expect(shownError(close())).toBe('Use a time on a 5-minute mark, such as 7:30 or 7:35.');
    });

    test('SETUP-41 SHOW-135 Change opens a special day as it is; Remove asks first, Keep and Escape keep it', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        expect(text(el, '.editor .kv-title')).toBe('Change Early close');
        expect($(el, '[data-special="closeTime"]').value).toBe('13:00');
        expect($(el, '.special-list li').classList).toContain('kv-selected');
        await click(el, '[data-action="close-special"]');
        await click(el, '[data-remove="s-early"]');
        expect(text(el, '.row-actions .kv-label')).toBe('Remove it?');
        expect(focused(el)).toBe($(el, '[data-confirm="s-early"]'));
        await click(el, '[data-keep="s-early"]');
        expect(focused(el)).toBe($(el, '[data-remove="s-early"]'));
        await click(el, '[data-remove="s-early"]');
        await key($(el, '[data-confirm="s-early"]'), 'Escape');
        expect(focused(el)).toBe($(el, '[data-remove="s-early"]'));
        expect($(el, 'aside').className).toContain('kv-panel-open'); // Escape answered the question only
        await key($(el, '[data-remove="s-early"]'), 'Tab');
    });

    test('SETUP-41 the link to Setup goes there, for the usual hours', async () => {
        const el = render();
        const go = jest.fn();
        el.addEventListener('navigate', go);
        await click(el, `.day[data-date="${MONDAY}"]`);
        await click(el, '[data-action="setup"]');
        expect(go.mock.calls[0][0].detail).toEqual({ screen: 'setup' });
    });

    test('SETUP-41 the center\'s own words name the rooms and the closed day', async () => {
        const data = center();
        data.words = { rooms: 'classes', closedDay: 'no-school day' };
        const el = render(data);
        el.words = { rooms: 'groups' };
        await flush();
        await click(el, `.day[data-date="${MONDAY}"]`);
        await click(el, '[data-action="add-special"]');
        expect($$(el, '.editor legend')[1].textContent).toBe('Groups');
        expect(text(el, '.editor fieldset:last-of-type .kv-label')).toBe('Leave all unticked for the whole center.');
        expect($$(el, '.editor .kv-check')[0].textContent).toBe('Closed all day');
        expect(specialDayWords({ closed: false }, {})).toBe('Changes nothing');
    });
});

describe('SETUP-41 a center with no open day', () => {
    test('SETUP-41 a center with no open day still lists its special days, each on its own line; the last answer is kept', () => {
        const data = center({ openWeekdays: [] });
        data.center.specialDays.push({ id: 's-fri', date: '2026-11-27', label: 'Thanksgiving', closed: true, roomIds: [] });
        const el = render(data);
        expect([...$(el, '.kv-side .year-notes').querySelectorAll('.note')].map((n) => n.textContent).filter((n) => n.startsWith('Nov'))).toEqual(['Nov 26 Thanksgiving · Closed day', 'Nov 27 Thanksgiving · Closed day']);
        el.saved = { token: 'nothing', ok: true };
        expect(el.saved).toEqual({ token: 'nothing', ok: true });
    });
});

describe('SETUP-42 saving from the Calendar', () => {
    async function addSnow(el) {
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow');
        const rooms = $$(el, '.rooms input');
        await tick(rooms[0], true);
        await tick(rooms[1], true);
        await tick(rooms[1], false);
        // A new day is made only by its press, Add special day (SHOW-134).
        await click(el, '[data-save="special"]');
    }
    const snow = { date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: ['r-tod'] };

    test('SETUP-42 SHOW-134 a special day is sent with a token once it can be saved; it is saved only when the answer says yes and the records hold it', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await addSnow(el);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: snow }]);
        expect(text(el, '.kv-status')).toBe('Saving…');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        el.saved = { token: 'year-999', ok: true };
        await flush();
        expect(text(el, '.kv-status')).toBe('Saving…');
        const held = center();
        held.center.specialDays.push({ ...snow, id: 'new-1' });
        await answer(el, held);
        expect(text(el, '.editor .kv-title')).toBe('Change Snow');
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        expect(day(el, '2026-12-08').classList).toContain('day_rooms');
    });

    test('SETUP-42 SHOW-134 a refusal keeps what was typed, Not saved yet with Try again; a yes the records don\'t show is not saved', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await addSnow(el);
        await answer(el, center(), false, 'Insufficient access.');
        expect(text(el, '.kv-status')).toBe('');
        expect($(el, '[data-special="label"]').value).toBe('Snow');
        expect(text(el, '.editor .not-saved')).toBe('Not saved yet');
        await click(el, '[data-action="add-special-day"]');
        expect(sent()).toHaveLength(2);
        await answer(el, center(), true);
        expect(text(el, '.kv-status')).toBe("Snow wasn't saved.");
        expect($(el, '.editor')).not.toBeNull();
    });

    test('SETUP-42 a change keeps its id, and the opening and closing times go when closed all day', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2027-01-11"]');
        await click(el, '[data-change="s-late"]');
        await type($(el, '[data-special="openTime"]'), '10:00');
        expect(sent()[0].record).toEqual({ id: 's-late', date: '2027-01-11', label: 'Late start', closed: false, openTime: '10:00', closeTime: null, roomIds: [] });
        const held = center();
        held.center.specialDays[3].openTime = '10:00';
        await answer(el, held);
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        $$(el, 'input[name="change"]')[0].checked = true;
        $$(el, 'input[name="change"]')[0].dispatchEvent(new CustomEvent('change'));
        // The choice is finished once focus leaves the group.
        $$(el, 'input[name="change"]')[0].closest('fieldset').dispatchEvent(new CustomEvent('focusout'));
        await flush();
        expect(sent()[1].record).toEqual({ id: 's-late', date: '2027-01-11', label: 'Late start', closed: true, openTime: null, closeTime: null, roomIds: [] });
        await click(el, '[data-action="close-special"]');
        expect(focused(el)).toBe($(el, '[data-action="add-special"]'));
    });

    test('SETUP-42 an answer for an editor since closed only says it saved', async () => {
        const el = render();
        await addSnow(el);
        $(el, '[data-action="close-special"]').click();
        await flush();
        const held = center();
        held.center.specialDays.push({ ...snow, id: 'new-1' });
        await answer(el, held);
        expect(text(el, '.kv-status')).toBe('');
        expect($(el, '.editor')).toBeNull();
    });

    test('SETUP-42 Remove goes with a token and says it was removed, or why not', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-remove="s-early"]');
        await click(el, '[data-confirm="s-early"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'specialDay', id: 's-early' }]);
        expect(focused(el)).toBe($(el, '.kv-panel-title'));
        await answer(el, center(), false, 'No.');
        expect(text(el, '.kv-status')).toBe("Early close wasn't removed: No.");
        await click(el, '[data-remove="s-early"]');
        await click(el, '[data-confirm="s-early"]');
        const gone = center();
        gone.center.specialDays = gone.center.specialDays.filter((d) => d.id !== 's-early');
        await answer(el, gone);
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        expect(text(el, '.kv-panel-kind')).toBe('Open as usual, 7:00 AM to 6:00 PM');
    });
});

const SCHOOL = ics(
    ev('Labor Day', '20260907', '20260908'),
    ev('Picture day', '20260917', '20260918'),
    ev('Thanksgiving break', '20261125', '20261128'),
    ev('Winter break', '20261221', '20270102'),
    ['BEGIN:VEVENT', 'SUMMARY:Early release', 'DTSTART;TZID=America/New_York:20261023T120000', 'END:VEVENT'],
    ev('Early dismissal', '20261218', '20261219'),
    ev('Last year\'s picnic', '20260601', '20260602'),
    ev('Staff meeting', '20260915', null, 'RRULE:FREQ=MONTHLY;BYDAY=3TU'),
    ev('No school', '20261221', '20261222')
);

describe('SETUP-93 the Calendar shows the one special-day editor (D109)', () => {
    test('SETUP-93 SETUP-7 a day sent from an editor since closed, and not yet saved: adding on that day again brings it back as sent, never sent twice', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        await click(el, '[data-action="add-special"]');
        expect($(el, '[data-special="label"]').value).toBe('Snow');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-93 a change finished while a save waits is still checked: a draft with something wrong says so, and nothing more is sent', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow');
        await click(el, '[data-save="special"]');
        await type($(el, '[data-special="label"]'), '');
        await click(el, '[data-save="special"]');
        expect($$(el, '.editor .kv-error').map((e) => e.textContent)).toEqual(['One thing to fix before saving.', 'Give it a name, such as Staff training.']);
        expect(sent()).toHaveLength(1);
    });
});

describe('SETUP-43 dropping in the school\'s calendar', () => {
    test('SETUP-43 a dropped .ics is read here in the browser: listed, nothing sent anywhere', async () => {
        global.fetch = jest.fn();
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('school.ics', SCHOOL));
        expect(global.fetch).not.toHaveBeenCalled();
        expect(sent()).toEqual([]);
        expect(text(el, '.review-title')).toBe('From school.ics: 8 events in this school year');
        expect(focused(el)).toBe($(el, '.review-title'));
        delete global.fetch;
    });

    test('SETUP-43 Choose a file opens the browser\'s file picker and reads the file chosen', async () => {
        const el = render();
        const input = $(el, 'input[type="file"]');
        input.click = jest.fn();
        await click(el, '[data-action="choose-file"]');
        expect(input.click).toHaveBeenCalled();
        Object.defineProperty(input, 'files', { value: [fakeFile('dates.csv', 'Date,Name\n9/7/2026,Labor Day')], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
        for (let i = 0; i < 4; i++) await flush();
        expect(rows(el).map((r) => [r.name, r.kind])).toEqual([['Labor Day', 'closed']]);
        Object.defineProperty(input, 'files', { value: [], configurable: true });
        input.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(rows(el)).toHaveLength(1);
    });

    test('SETUP-43 an Excel workbook (.xlsx) is read like a CSV; the picker offers it, and the button\'s description says so', async () => {
        const el = render();
        expect($(el, 'input[type="file"]').getAttribute('accept')).toBe('.ics,.xlsx,.xlsm,.csv,.tsv,text/calendar,text/csv');
        expect(describedBy(el, $(el, '[data-action="choose-file"]'))).toMatch(/a spreadsheet \(\.xlsx or \.csv\)/);
        const book = writeWorkbook([{ name: 'Calendar', columns: [{ header: 'Date' }, { header: 'Event' }], rows: [['9/7/2026', 'Labor Day'], [], ['TBD', 'Field day'], ['12/23/2026', 'Early release at noon']] }]);
        await drop(el, fakeFile('year.xlsx', book));
        expect(text(el, '.file-problem')).toBeUndefined();
        expect(rows(el).map((r) => [r.name, r.kind])).toEqual([['Labor Day', 'closed'], ['Early release at noon', 'early']]);
        expect($$(el, '.review-notes li').map((li) => li.textContent)).toEqual(['1 row has no readable date (row 4).']);
    });

    test('SETUP-43 of two files dropped quickly, the later one is listed even if the first finishes last; a file dropped on a list replaces it', async () => {
        const readers = [];
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function hold() {
            readers.push(this);
        });
        const release = async (i, text) => {
            Object.defineProperty(readers[i], 'result', { value: utf8Encode(text).buffer });
            readers[i].onload();
            for (let k = 0; k < 4; k++) await flush();
        };
        const el = render();
        await drop(el, fakeFile('first.csv', 'x'));
        await drop(el, fakeFile('second.csv', 'x'));
        await release(1, 'Date,Name\n9/7/2026,Labor Day');
        await release(0, 'Date,Name\n10/12/2026,Columbus Day');
        expect(text(el, '.review-title')).toBe('From second.csv: 1 event in this school year');
        expect(rows(el).map((r) => r.name)).toEqual(['Labor Day']);
        await drop(el, fakeFile('third.csv', 'x'));
        expect($(el, '.review')).toBeNull();
        expect(text(el, '.drop-words')).toBe('Reading third.csv…');
        await release(2, 'Date,Name\n11/11/2026,Veterans Day');
        expect(text(el, '.review-title')).toBe('From third.csv: 1 event in this school year');
        expect(rows(el).map((r) => r.name)).toEqual(['Veterans Day']);
    });

    test('SETUP-43 an older Excel file (.xls) or a damaged workbook is refused in words saying what to do', async () => {
        const el = render();
        await drop(el, fakeFile('year.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])));
        expect(text(el, '.file-problem')).toBe('year.xls: This is an older Excel file. Save it as .xlsx and try again.');
        await drop(el, fakeFile('year.xlsx', 'PK'));
        expect(text(el, '.file-problem')).toMatch(/^year\.xlsx: This workbook couldn't be read\./);
        expect($(el, '.review')).toBeNull();
    });

    test('SETUP-43 another kind of file, one that isn\'t a calendar, one too big, or one that won\'t open is refused in words', async () => {
        const el = render();
        await drop(el, fakeFile('notes.pdf', '%PDF'));
        expect(text(el, '.file-problem')).toMatch(/^notes\.pdf: Choose a calendar file \(\.ics/);
        await drop(el, fakeFile('cal.ics', 'not a calendar'));
        expect(text(el, '.file-problem')).toMatch(/: This calendar couldn't be read\. Try exporting it again as \.ics\.$/);
        await drop(el, fakeFile('big.ics', SCHOOL, { size: 5 * 1024 * 1024 }));
        expect(text(el, '.file-problem')).toBe("big.ics is too big. Try exporting just this school year.");
        await drop(el, { name: 'broken.ics', size: 0 }); // not a file the browser can read
        expect(text(el, '.file-problem')).toBe("broken.ics couldn't be read. Try saving it again.");
        expect($(el, '.review')).toBeNull();
    });

    test('SETUP-43 a file held over the card shades its drop box; moving within it keeps the shade, leaving or dropping nothing changes nothing', async () => {
        const el = render(FIRST_TIME());
        const card = $(el, '.import');
        const zone = $(el, '.drop');
        const enter = new CustomEvent('dragenter', { cancelable: true });
        card.dispatchEvent(enter);
        const over = new CustomEvent('dragover', { cancelable: true });
        card.dispatchEvent(over);
        await flush();
        expect(enter.defaultPrevented).toBe(true);
        expect(over.defaultPrevented).toBe(true);
        expect(zone.className).toBe('drop drop_over');
        // From the box onto its button: the button is entered before the box is left (no relatedTarget,
        // as Safari gives none), so the card stays shaded.
        $(el, '[data-action="choose-file"]').dispatchEvent(new CustomEvent('dragenter', { cancelable: true, bubbles: true }));
        card.dispatchEvent(new CustomEvent('dragleave'));
        await flush();
        expect(zone.className).toBe('drop drop_over');
        $(el, '[data-action="choose-file"]').dispatchEvent(new CustomEvent('dragleave', { bubbles: true }));
        await flush();
        expect(zone.className).toBe('drop');
        card.dispatchEvent(new CustomEvent('dragleave')); // a stray leave never counts below none
        card.dispatchEvent(new CustomEvent('dragenter', { cancelable: true }));
        await flush();
        expect(zone.className).toBe('drop drop_over');
        card.dispatchEvent(new CustomEvent('dragleave'));
        await flush();
        expect(zone.className).toBe('drop');
        const empty = new CustomEvent('drop', { cancelable: true });
        card.dispatchEvent(empty);
        await flush();
        expect($(el, '.review')).toBeNull();
    });
});

describe('SETUP-43 D112 the drop box shows what it is, and steps aside once a calendar is in', () => {
    test('SETUP-43 the first time, one line and Choose a file: the kinds of file and that nothing is uploaded are said to screen readers, not on the screen', () => {
        const el = render(FIRST_TIME());
        expect($(el, '.import').className).toBe('import import_panel');
        expect($(el, '.import').getAttribute('aria-label')).toBe("The school's calendar");
        expect(text(el, '.drop-words')).toBe("Drop the school's calendar here");
        const choose = $(el, '[data-action="choose-file"]');
        expect(choose.textContent).toBe('Choose a file');
        expect(choose.className).toBe('kv-button kv-button_secondary kv-focus');
        expect(describedBy(el, choose)).toBe("A calendar file (.ics) or a spreadsheet (.xlsx or .csv).");
        // No explainer on the screen: the box is its one line and its button.
        expect($$(el, '.import p').map((p) => p.textContent)).toEqual(["Drop the school's calendar here"]);
        expect($(el, '.drop').querySelectorAll('button')).toHaveLength(1);
    });

    test('SETUP-43 with a calendar in (a special day for the whole center in the year shown), the box is one slim line; a year without one, or only rooms\' days, has the full box', async () => {
        const el = render(); // Thanksgiving and others, for the whole center
        expect($(el, '.import').className).toBe('import import_panel import_small');
        expect($(el, '.drop').className).toBe('drop drop_small');
        expect(text(el, '.drop-words')).toBe('Drop a calendar here');
        expect($(el, '[data-action="choose-file"]').className).toBe('kv-button kv-button_secondary kv-focus kv-button_small');
        expect(describedBy(el, $(el, '[data-action="choose-file"]'))).toMatch(/^A calendar file \(\.ics/);
        await click(el, '[data-nav="next"]');
        expect(text(el, '.drop-words')).toBe("Drop the school's calendar here");
        expect($(el, '.import').className).toBe('import import_panel');
        const rooms = render(FIRST_TIME());
        expect(text(rooms, '.drop-words')).toBe("Drop the school's calendar here");
    });

    test('SETUP-43 SETUP-48 once the days from a file are added, the box is the slim line', async () => {
        const el = render(FIRST_TIME());
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('x.csv', 'Date,Name\n11/26/2026,Thanksgiving'));
        expect($(el, '.drop')).toBeNull();
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        const held = FIRST_TIME();
        held.center.specialDays.push({ ...sent()[0].changes[0].record, id: 'n1' });
        held.calendarEvents = eventsAfter([], sent()[0]); // SETUP-155
        await answer(el, held);
        expect(text(el, '.kv-status')).toBe(''); // added: said by the frame's saved line (SHOW-790)
        expect(text(el, '.drop-words')).toBe('Drop a calendar here');
        expect($(el, '.import').className).toBe('import import_panel import_small');
    });

    test('SETUP-43 while a file is read, the box names it, full size, and the status line says so; read, the list takes its place and focus goes to its title', async () => {
        const readers = [];
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function hold() {
            readers.push(this);
        });
        const el = render();
        await drop(el, fakeFile('school.ics', 'x'));
        expect(text(el, '.drop-words')).toBe('Reading school.ics…');
        expect($(el, '.drop').className).toBe('drop');
        expect(text(el, '.kv-status')).toBe('Reading school.ics…');
        Object.defineProperty(readers[0], 'result', { value: utf8Encode(SCHOOL).buffer });
        readers[0].onload();
        for (let k = 0; k < 4; k++) await flush();
        expect($(el, '.drop')).toBeNull();
        expect(text(el, '.review-title')).toBe('From school.ics: 8 events in this school year');
        expect($(el, '.review-title').tagName).toBe('H2');
        expect(focused(el)).toBe($(el, '.review-title'));
        expect(text(el, '.kv-status')).toBe('');
        // One short line (D112): each row already says it was read from the file and not checked yet.
        expect($(el, '.review-intro')).toBeNull();
    });

    test('SETUP-43 the list read has its file\'s name and Choose another file; a file dropped on it or chosen replaces it', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        const another = $(el, '[data-action="choose-file"]');
        expect(another.textContent).toBe('Choose another file');
        expect(describedBy(el, another)).toMatch(/^A calendar file \(\.ics/);
        const input = $(el, 'input[type="file"]');
        input.click = jest.fn();
        await click(el, '[data-action="choose-file"]');
        expect(input.click).toHaveBeenCalled();
        await drop(el, fakeFile('dates.csv', 'Date,Name\n9/7/2026,Labor Day'));
        expect(text(el, '.review-title')).toBe('From dates.csv: 1 event in this school year');
        expect(rows(el).map((r) => r.name)).toEqual(['Labor Day']);
    });

    test('SETUP-43 a file held over a list shades the whole card and says it would replace the list; a drop replaces it', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        const card = $(el, '.import');
        expect($(el, '.replace-over')).toBeNull();
        card.dispatchEvent(new CustomEvent('dragenter', { cancelable: true }));
        await flush();
        expect(text(el, '.replace-over')).toBe('Drop to replace this list');
        expect($(el, '.replace-over').getAttribute('aria-hidden')).toBe('true');
        card.dispatchEvent(new CustomEvent('dragleave'));
        await flush();
        expect($(el, '.replace-over')).toBeNull();
        expect(text(el, '.review-title')).toBe('From school.ics: 8 events in this school year');
        card.dispatchEvent(new CustomEvent('dragenter', { cancelable: true }));
        await drop(el, fakeFile('dates.csv', 'Date,Name\n9/7/2026,Labor Day'));
        expect($(el, '.replace-over')).toBeNull();
        expect(text(el, '.review-title')).toBe('From dates.csv: 1 event in this school year');
    });

    test('SETUP-43 a file taken from the list and refused leaves focus on the box\'s Choose a file, never lost', async () => {
        const el = render();
        for (const bad of [fakeFile('big.ics', SCHOOL, { size: 5 * 1024 * 1024 }), fakeFile('notes.pdf', '%PDF'), fakeFile('year.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), { name: 'broken.ics', size: 0 }]) {
            await drop(el, fakeFile('school.ics', SCHOOL));
            $(el, '[data-action="choose-file"]').focus(); // Choose another file, on the list
            await drop(el, bad);
            expect($(el, '.review')).toBeNull();
            expect(text(el, '.file-problem')).toContain(bad.name);
            expect(focused(el)).toBe($(el, '.drop [data-action="choose-file"]'));
        }
    });

    test('SETUP-43 a file too big, taken while another is read, leaves no "Reading…" behind', async () => {
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(() => {});
        const el = render();
        await drop(el, fakeFile('slow.ics', 'x'));
        expect(text(el, '.kv-status')).toBe('Reading slow.ics…');
        await drop(el, fakeFile('big.ics', SCHOOL, { size: 5 * 1024 * 1024 }));
        expect(text(el, '.kv-status')).toBe('');
        expect(text(el, '.drop-words')).toBe('Drop a calendar here');
        expect(text(el, '.file-problem')).toBe("big.ics is too big. Try exporting just this school year.");
    });

    test('SETUP-43 a file refused is said in place, in the box, with the box ready for another', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        await drop(el, fakeFile('notes.pdf', '%PDF'));
        expect($(el, '.review')).toBeNull();
        expect(text(el, '.drop-words')).toBe('Drop a calendar here');
        expect($(el, '.import-body .file-problem').getAttribute('role')).toBe('alert');
        expect(text(el, '.file-problem')).toMatch(/^notes\.pdf: Choose a calendar file/);
        await drop(el, fakeFile('school.ics', SCHOOL));
        expect($(el, '.file-problem')).toBeNull();
    });
});

describe('SETUP-190 D217 the drop box sits in the right column; a list read opens atop the middle', () => {
    const part = (el) => el.shadowRoot.querySelector('c-kvell-calendar-file-drop');
    const inPanel = (el) => Boolean(part(el)?.closest('.kv-side-actions'));
    const atopMiddle = (el) => el.shadowRoot.querySelector('.work').firstElementChild === part(el);

    test('SETUP-190 the box is in the action card under Add special program, with no card of its own; the year heads the middle', () => {
        const el = render(FIRST_TIME());
        const card = el.shadowRoot.querySelector('.kv-side-actions');
        expect([...card.children].map((c) => c.dataset.action ?? c.tagName.toLowerCase())).toEqual(['add-program', 'c-kvell-calendar-file-drop']);
        expect(el.shadowRoot.querySelectorAll('c-kvell-calendar-file-drop')).toHaveLength(1);
        expect($(el, '.import').className).toBe('import import_panel');
        expect(text(el, '.drop-words')).toBe("Drop the school's calendar here");
        expect(el.shadowRoot.querySelector('.work').firstElementChild.classList).toContain('year');
    });

    test('SETUP-190 a file read opens its list atop the middle, focus on its title; cleared, the box is back in the action card, focus on Choose a file', async () => {
        const el = render(FIRST_TIME());
        await drop(el, fakeFile('school.ics', SCHOOL));
        expect(inPanel(el)).toBe(false);
        expect(atopMiddle(el)).toBe(true);
        expect(el.shadowRoot.querySelectorAll('c-kvell-calendar-file-drop')).toHaveLength(1);
        expect($(el, '.import').className).toBe('kv-card kv-surface import');
        expect(text(el, '.review-title')).toBe('From school.ics: 8 events in this school year');
        expect(focused(el)).toBe($(el, '.review-title'));
        await click(el, '[data-action="clear-file"]');
        expect(inPanel(el)).toBe(true);
        expect($(el, '.review')).toBeNull();
        expect(text(el, '.kv-status')).toBe('List cleared.');
        expect(focused(el)).toBe($(el, '.drop [data-action="choose-file"]'));
    });

    test('SETUP-190 a file refused over a list brings the box back in the action card, saying why, focus on Choose a file', async () => {
        const el = render(FIRST_TIME());
        await drop(el, fakeFile('school.ics', SCHOOL));
        await drop(el, fakeFile('notes.pdf', '%PDF'));
        expect(inPanel(el)).toBe(true);
        expect(text(el, '.file-problem')).toMatch(/^notes\.pdf: Choose a calendar file/);
        expect(focused(el)).toBe($(el, '.drop [data-action="choose-file"]'));
    });

    test('SETUP-190 a file being read stays where it was taken until it is read', async () => {
        const readers = [];
        jest.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function hold() {
            readers.push(this);
        });
        const el = render(FIRST_TIME());
        await drop(el, fakeFile('school.ics', 'x'));
        expect(inPanel(el)).toBe(true);
        expect(text(el, '.drop-words')).toBe('Reading school.ics…');
        Object.defineProperty(readers[0], 'result', { value: utf8Encode(SCHOOL).buffer });
        readers[0].onload();
        for (let k = 0; k < 4; k++) await flush();
        expect(atopMiddle(el)).toBe(true);
        expect(focused(el)).toBe($(el, '.review-title'));
    });

    test('SETUP-190 its days added, the box is back in the action card and focus is on the year\'s title', async () => {
        const el = render(FIRST_TIME());
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('x.csv', 'Date,Name\n11/26/2026,Thanksgiving'));
        expect(atopMiddle(el)).toBe(true);
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        const held = FIRST_TIME();
        held.center.specialDays.push({ ...sent()[0].changes[0].record, id: 'n1' });
        held.calendarEvents = eventsAfter([], sent()[0]);
        await answer(el, held);
        expect(inPanel(el)).toBe(true);
        expect(focused(el)).toBe($(el, '.year-title'));
    });

    test('SETUP-190 a list not added, with the admin\'s changes, comes back atop the middle when the Calendar is shown again', async () => {
        const el = render(FIRST_TIME());
        await drop(el, fakeFile('school.ics', SCHOOL));
        await type($(el, '.guess-kind'), 'none', 'change');
        el.remove();
        const again = render(FIRST_TIME());
        await flush();
        expect(atopMiddle(again)).toBe(true);
        expect(text(again, '.review-title')).toBe('From school.ics: 8 events in this school year');
        expect(rows(again)[0].said).toBe('Changed by you');
        expect(text(again, '.kv-status')).toBe("school.ics hasn't been added yet.");
    });
});

describe('SETUP-46 the guesses, marked as not checked', () => {
    test('SETUP-46 each event is a row with Kvell\'s guess, marked as read from the file and not checked yet', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        const r = rows(el);
        expect(r.map((x) => [x.name, x.kind, x.time])).toEqual([
            ['Labor Day', 'closed', null],
            ['Picture day', 'none', null],
            ['Thanksgiving break', 'closed', null],
            ['Winter break', 'closed', null],
            ['Early release', 'early', '12:00'],
            ['Early dismissal', 'early', ''],
            ['Staff meeting', 'none', null],
            ['No school', 'closed', null]
        ]);
        expect(r.every((x) => x.said === 'Not checked yet')).toBe(true);
        expect($(el, '.guess-kind').getAttribute('aria-describedby')).toMatch(/^ev-0-said/);
        expect($(el, 'tr[data-key="ev-1"]').className).toBe('row_ignored');
        expect(text(el, 'tr[data-key="ev-4"] .when')).toBe('Fri, Oct 2312:00 PM');
    });

    test('SETUP-46 a guess can be changed, kind and time, and then says so', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        await type($(el, 'tr[data-key="ev-1"] .guess-kind'), 'late', 'change');
        expect(rows(el)[1]).toMatchObject({ kind: 'late', said: 'Changed by you', problem: 'Choose the time it opens.' });
        await type($(el, 'tr[data-key="ev-1"] .guess-time'), '09:30');
        expect(rows(el)[1]).toMatchObject({ time: '09:30', problem: null });
        expect(labelOf($(el, 'tr[data-key="ev-1"] .guess-time'))).toBe('Opens at');
        await type($(el, 'tr[data-key="ev-0"] .guess-kind'), 'none', 'change');
        expect(rows(el)[0]).toMatchObject({ kind: 'none', facts: '1 day' });
    });
});

describe('SETUP-47 which days are added', () => {
    test('SETUP-47 only open days in the school year; days on the calendar, or added by an earlier event in the file, aren\'t added again', async () => {
        const data = center();
        data.center.specialDays.push({ id: 's-lab', date: '2026-09-07', label: 'labor day', closed: false, closeTime: '12:00', roomIds: [] });
        const el = render(data);
        await drop(el, fakeFile('school.ics', SCHOOL));
        const r = rows(el);
        expect(r[0].facts).toBe('1 day · already on the calendar'); // the same name
        expect(r[2].facts).toBe('3 days · 1 already on the calendar'); // Thanksgiving closes the 26th
        expect(r[3].facts).toBe('10 days, plus 2 already closed');
        expect(r[7].facts).toBe('1 day · already added from this file');
        expect(text(el, '[data-action="add-days"]')).toBe('Add 13 days to the calendar');
    });

    test('SETUP-47 an early release or late opening needs a time on a 5-minute mark inside the usual hours', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        expect(rows(el)[5].problem).toBe('Choose the time it closes.');
        expect(text(el, '.kv-actions .kv-label')).toBe('1 row needs a time.');
        const time = () => $(el, 'tr[data-key="ev-5"] .guess-time');
        await type(time(), '12:03');
        expect(rows(el)[5].problem).toBe('Use a time on a 5-minute mark, such as 7:30 or 7:35.');
        // The problem is said under the box and describes it (inside Kvell's time field, SETUP-77).
        expect(markedWrong(time())).toBe(true);
        expect(descriptionOf(time())).toEqual(['Use a time on a 5-minute mark, such as 7:30 or 7:35.']);
        await type(time(), '06:30');
        expect(rows(el)[5].problem).toBe('Choose a time inside the usual hours (7:00 AM to 6:00 PM).');
        await type(time(), '13:00');
        expect(rows(el)[5].problem).toBeNull();
        expect(text(el, '[data-action="add-days"]')).toBe('Add 15 days to the calendar');
        const bare = render(center({ openTime: null, closeTime: null }));
        await drop(bare, fakeFile('x.csv', 'Date,Name,Time\n12/8/2026,Early release,23:59'));
        expect(rows(bare)[0].problem).toBe('Use a time on a 5-minute mark, such as 7:30 or 7:35.');
        await drop(bare, fakeFile('x.csv', 'Date,Name,Time\n12/8/2026,Early release,00:00'));
        expect(rows(bare)[0].problem).toBe('Choose a time inside the usual hours.');
    });

    test('SETUP-47 a late opening already as late, or an early release already as early, is on the calendar', async () => {
        const el = render();
        await drop(el, fakeFile('x.csv', 'Date,Name,Time\n1/11/2027,Delayed opening,9:00 AM\n12/24/2026,Early release,2:00 PM\n12/24/2026,Early release again,12:00 PM\n12/24/2026,Early release once more,11:00 AM'));
        expect(rows(el).map((r) => r.facts)).toEqual(['1 day · already on the calendar', '1 day · already on the calendar', '1 day', '1 day · already added from this file']);
    });

    test('SETUP-13 SETUP-47 days before the dates Kvell holds are added like any other', async () => {
        const el = render(center({}, { range: { from: '2026-11-01', to: '2027-12-31' } }));
        await drop(el, fakeFile('school.ics', SCHOOL));
        expect(rows(el)[0].facts).toBe('1 day');
    });

    test('SETUP-47 events outside the school year are counted and said, and listed when the year is switched to theirs', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        const notes = () => $$(el, '.review-notes li').map((li) => li.textContent);
        expect(notes()).toEqual([
            '1 event in another school year.',
            'Only the first day of Staff meeting is listed. Add the rest by hand.'
        ]);
        await click(el, '[data-nav="previous"]');
        expect(rows(el).map((r) => r.name)).toEqual(["Last year's picnic"]);
        expect(notes()[0]).toBe('8 events in other school years.');
    });

    test('SETUP-45 CSV rows with no date Kvell can read are counted and said, by their rows in the file', async () => {
        const el = render();
        await drop(el, fakeFile('x.csv', 'Date,Name\nTBD,Field day\nsoon,Other\n9/7/2026,Labor Day\n,'));
        expect($$(el, '.review-notes li').map((li) => li.textContent)).toEqual(['2 rows have no readable date (rows 2 and 3).']);
        await drop(el, fakeFile('x.csv', 'Date,Name\n\nTBD,Field day\n9/7/2026,Labor Day'));
        expect($$(el, '.review-notes li').map((li) => li.textContent)).toEqual(['1 row has no readable date (row 3).']);
        const many = ['Date,Name', ...Array.from({ length: 10 }, (_, i) => `TBD,Event ${i}`), '9/7/2026,Labor Day'].join('\n');
        await drop(el, fakeFile('x.csv', many));
        expect($$(el, '.review-notes li').map((li) => li.textContent)).toEqual(['10 rows have no readable date (rows 2, 3, 4, 5, 6, 7, 8 and 3 more).']);
        await drop(el, fakeFile('x.csv', 'Date,Name\n9/7/2030,Far'));
        expect(text(el, '.review-title')).toBe('From x.csv: 0 events in this school year');
        expect($(el, '.events')).toBeNull();
        await drop(el, fakeFile('x.csv', 'Date\n9/8/2026'));
        expect(rows(el)[0].name).toBe('No name');
    });
});

describe('SETUP-48 adding the days, asked first', () => {
    test('SETUP-48 Add asks on the line; Keep and Escape keep checking', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('school.ics', SCHOOL));
        await click(el, '[data-action="add-days"]');
        expect(text(el, '.confirm p')).toBe('Add 14 days for the whole center?');
        expect(focused(el)).toBe($(el, '[data-action="add-yes"]'));
        await click(el, '[data-action="add-keep"]');
        expect(focused(el)).toBe($(el, '[data-action="add-days"]'));
        await click(el, '[data-action="add-days"]');
        await key($(el, '[data-action="add-yes"]'), 'Escape');
        expect($(el, '.confirm')).toBeNull();
        await click(el, '[data-action="add-days"]');
        await key($(el, '[data-action="add-yes"]'), 'Enter');
        expect($(el, '.confirm')).not.toBeNull();
        await type($(el, '.guess-kind'), 'none', 'change'); // a change closes the question
        expect($(el, '.confirm')).toBeNull();
        expect(sent()).toEqual([]);
    });

    test('SETUP-48 yes sends the days as one change with a token; the list stays until the records hold them all', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('x.csv', 'Date,Name,End date,Time\n12/21/2026,Winter break,12/22/2026,\n12/8/2026,Early release,,12:00\n1/12/2027,Delayed opening,,10:00\n9/17/2026,Picture day,,'));
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        // SETUP-150: each day carries the mark of the event it came from.
        const day1 = (date, label, closed, openTime, closeTime) => ({ type: 'saveRecord', kind: 'specialDay', record: { date, label, closed, openTime, closeTime, roomIds: [], fromCalendar: expect.any(String) } });
        const changes = [
            day1('2026-12-21', 'Winter break', true, null, null),
            day1('2026-12-22', 'Winter break', true, null, null),
            day1('2026-12-08', 'Early release', false, null, '12:00'),
            day1('2027-01-12', 'Delayed opening', false, '10:00', null)
        ];
        // D115: no messages drafted for a file's days; SETUP-155: a record of each event they came from goes with them.
        const event = (name) => ({ type: 'saveRecord', kind: 'calendarEvent', record: expect.objectContaining({ name, key: expect.stringMatching(/^name:/) }) });
        expect(sent()).toEqual([{ type: 'saveRecords', fromFile: true, how: 'calendarAdded', count: 4, changes: [...changes, event('Winter break'), event('Early release'), event('Delayed opening')] }]);
        expect(text(el, '.kv-status')).toBe('Adding 4 days…');
        expect($(el, '[data-action="add-days"]').getAttribute('aria-disabled')).toBe('true');
        await click(el, '[data-action="add-days"]');
        expect(text(el, '.kv-status')).toBe('Still adding…');
        await drop(el, fakeFile('other.csv', 'Date,Name\n9/7/2026,X'));
        expect(text(el, '.file-problem')).toBe('Still saving. Please try again in a moment.');
        const saved = sent()[0].changes.filter((c) => c.kind === 'specialDay');
        const half = center();
        half.center.specialDays.push({ ...saved[0].record, fromCalendar: null, id: 'n1' }); // as a day with no mark, so the list stays as it was
        await answer(el, half, false, 'One was refused.');
        expect(text(el, '.kv-status')).toBe("Not every day was added: One was refused.");
        expect(rows(el)[0].facts).toBe('2 days · 1 already on the calendar');
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        const all = center();
        all.center.specialDays.push(...saved.map((c, i) => ({ ...c.record, id: `n${i}` })));
        all.calendarEvents = eventsAfter([], sent()[1]);
        await answer(el, all);
        expect(text(el, '.kv-status')).toBe(''); // added: said by the frame's saved line (SHOW-790)
        expect($(el, '.review')).toBeNull();
        expect(focused(el)).toBe($(el, '.year-title'));
    });

    test('SETUP-48 with nothing to add, Add is unavailable and says why; Clear the list drops it, adding nothing', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('x.csv', 'Date,Name\n9/17/2026,Picture day'));
        expect(text(el, '[data-action="add-days"]')).toBe('Add 0 days to the calendar');
        expect(text(el, '.kv-actions .kv-label')).toBe('Nothing new to add.');
        expect($(el, '[data-action="add-days"]').getAttribute('aria-disabled')).toBe('true');
        await click(el, '[data-action="add-days"]');
        expect(text(el, '.kv-status')).toBe('Nothing new to add.');
        expect($(el, '.confirm')).toBeNull();
        await type($(el, '.guess-kind'), 'closed', 'change');
        expect(text(el, '[data-action="add-days"]')).toBe('Add 1 day to the calendar');
        await click(el, '[data-action="clear-file"]');
        expect($(el, '.review')).toBeNull();
        expect(text(el, '.kv-status')).toBe('List cleared.');
        expect(focused(el)).toBe($(el, '[data-action="choose-file"]'));
        expect(sent()).toEqual([]);
    });

    test('SHOW-35 SHOW-134 an open editor, or a list not added, never holds the frame: the Calendar has no question before leaving', async () => {
        const el = render();
        expect(el.hasUnsavedChanges).toBeUndefined();
        await click(el, `.day[data-date="${MONDAY}"]`);
        await click(el, '[data-action="add-special"]');
        expect(el.isStillSaving).toBeUndefined();
    });
});

describe('SETUP-49 the school year\'s records', () => {
    test('SETUP-49 the Calendar asks for no other dates, whichever school year it shows; nothing shows without data and today', async () => {
        const el = createElement('c-kvell-school-year', { is: KvellSchoolYear });
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        document.body.appendChild(el);
        await flush();
        expect($(el, '.school-year')).toBeNull();
        el.data = center({}, { range: { from: '2026-11-30', to: '2027-01-31' } });
        el.today = MONDAY;
        await flush();
        expect($(el, '.school-year')).not.toBeNull();
        await click(el, '[data-nav="next"]');
        await click(el, '[data-nav="previous"]');
        expect(asked).not.toHaveBeenCalled();
        // A day earlier in the year than the records held shows all the same (SETUP-13).
        const labor = center({}, { range: { from: '2026-11-30', to: '2027-01-31' } });
        labor.center.specialDays = [{ id: 's-labor', date: '2026-09-07', label: 'Labor Day', closed: true, roomIds: [] }];
        el.data = labor;
        await flush();
        expect($(el, 'button.day[data-date="2026-09-07"]').getAttribute('aria-label')).toContain('Labor Day');
    });
});

describe('SETUP-80 one way to word a special day (D104)', () => {
    test('SETUP-80 a closed day is "Name · Closed day"; an early close for chosen rooms names them once, as the subject', async () => {
        const data = center({ specialDays: [
            { id: 'a', date: '2026-12-09', label: 'Pre-K field trip', closed: false, openTime: null, closeTime: '13:00', roomIds: ['r-pre'] },
            { id: 'b', date: '2026-12-10', label: 'Staff morning', closed: false, openTime: '09:30', closeTime: '13:00', roomIds: ['r-tod', 'r-pre'] },
            { id: 'c', date: '2026-12-11', label: 'Pipes', closed: true, roomIds: ['r-tod', 'r-pre', 'r-gone'] },
            { id: 'd', date: '2026-12-14', label: '', closed: true, roomIds: [] }
        ] });
        const el = render(data);
        const notes = $$(el, '.kv-side .year-notes .note').map((n) => n.textContent);
        expect(notes).toEqual([
            'Dec 9 Pre-K field trip: Pre-K closes at 1:00 PM',
            'Dec 10 Staff morning: Toddlers and Pre-K open at 9:30 AM and close at 1:00 PM',
            `Dec 11 Pipes: Toddlers, Pre-K and ${NO_NAME} are closed`,
            'Dec 14 Special day · Closed day'
        ]);
        await click(el, '.day[data-date="2026-12-09"]');
        expect($$(el, '.special-list .kv-row-what').map((r) => r.textContent)).toEqual(['Pre-K field tripPre-K closes at 1:00 PM']);
        expect(el.shadowRoot.textContent).not.toMatch(/closed all day\)|Closed day:|\(Pre-K\)/);
        expect(specialDayWords({ closed: false, openTime: '09:30' }, {}, ['Pre-K'])).toBe('Pre-K opens at 9:30 AM');
    });
});

describe('SHOW-134 the Calendar holds a file read and not added', () => {
    test('SETUP-42 SHOW-134 a special day\'s editor closed while its save waits: the answer is still said, and a refusal keeps what was typed', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow', 'change');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        expect($(el, '.editor')).toBeNull();
        await answer(el, center(), false, 'No.');
        expect(text(el, '.kv-status')).toBe("Snow wasn't saved. Open it again to finish.");
        await click(el, '[data-action="add-special"]');
        expect($(el, '[data-special="label"]').value).toBe('Snow');
        // Back still refused: nothing is sent until it is edited or Try again is pressed.
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="add-special-day"]');
        expect(sent()).toHaveLength(2);
    });


    test('SETUP-43 SETUP-48 SHOW-134 a file read and not added comes back, with the admin\'s changes, when the Calendar is shown again; cleared, it doesn\'t', async () => {
        const el = render();
        await drop(el, fakeFile('school.ics', SCHOOL));
        await type($(el, 'tr[data-key="ev-0"] .guess-kind'), 'none', 'change');
        // The Calendar goes (another screen is chosen): nothing asks, nothing is sent.
        document.body.removeChild(el);
        const back = render();
        await flush();
        expect(text(back, '.review-title')).toBe('From school.ics: 8 events in this school year');
        expect(rows(back)[0]).toMatchObject({ kind: 'none', said: 'Changed by you' });
        expect(text(back, '.kv-status')).toBe("school.ics hasn't been added yet.");
        await click(back, '[data-action="clear-file"]');
        document.body.removeChild(back);
        const again = render();
        await flush();
        expect($(again, '.review-title')).toBeNull();
    });

    test('SETUP-48 SHOW-134 a file whose days are being added when the Calendar goes is not held: it doesn\'t come back as a list still to add', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('school.ics', SCHOOL));
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        expect(sent()).toHaveLength(1);
        // The Calendar goes before the answer: the days are on their way, so the list isn't kept.
        document.body.removeChild(el);
        const back = render();
        await flush();
        expect($(back, '.review-title')).toBeNull();
        expect(text(back, '.kv-status')).not.toContain('still here');
    });
});

describe('SHOW-134 review: the Calendar\'s special-day editor', () => {
    const withDay = (data, id, fields) => ({ ...data, center: { ...data.center, specialDays: data.center.specialDays.map((x) => (x.id === id ? { ...x, ...fields } : x)) } });

    test('SETUP-42 SHOW-134 a change finished while a special day\'s save waits is not lost by Close: sent once that save is answered', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        await type($(el, '[data-special="label"]'), 'Early', 'change');
        expect(sent()).toHaveLength(1);
        await type($(el, '[data-special="label"]'), 'Earlier', 'change');
        await click(el, '[data-action="close-special"]');
        await answer(el, withDay(center(), 's-early', { label: 'Early' }));
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 's-early', label: 'Earlier' });
    });

    test('SETUP-42 SHOW-134 refused over another admin\'s change: the fields not typed take theirs; Try again sends with them (D93)', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        await type($(el, '[data-special="label"]'), 'Early', 'change');
        await answer(el, withDay(center(), 's-early', { closeTime: '14:00' }), false, 'Jordan changed it.');
        await type($(el, '[data-special="label"]'), 'Early', 'change');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="try-again"]');
        expect(sent()[1].record).toMatchObject({ id: 's-early', label: 'Early', closeTime: '14:00' });
    });

    test('SETUP-42 SETUP-93 a new special day is made only by its press, Add special day', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow', 'change');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="add-special-day"]');
        expect(sent()[0]).toMatchObject({ type: 'saveRecord', kind: 'specialDay', record: { label: 'Snow', date: '2026-12-08' } });
    });

    test('SETUP-93 SHOW-134 what changes (closed, or other hours) saves when the choice is left, not on each arrow step', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        // Moved with the arrow keys: each step a change event, focus staying in the group.
        const closed = $(el, 'input[value="closed"]');
        closed.checked = true;
        closed.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent()).toEqual([]);
        $(el, 'input[name="change"]').closest('fieldset').dispatchEvent(new CustomEvent('focusout'));
        await flush();
        expect(sent()).toHaveLength(1);
        expect(sent()[0].record).toMatchObject({ id: 's-early', closed: true });
    });
});

describe('SHOW-134 a special day opened again while its save still waits', () => {
    test('SETUP-42 SHOW-134 opening it again takes the save back: answered there, never sent twice; a change after it goes once it is answered', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-24"]');
        await click(el, '[data-change="s-early"]');
        await type($(el, '[data-special="label"]'), 'Early go', 'change');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        await click(el, '[data-change="s-early"]');
        expect([$(el, '[data-special="label"]').value, sent().length]).toEqual(['Early go', 1]);
        await type($(el, '[data-special="label"]'), 'Early home', 'change');
        expect(sent()).toHaveLength(1);
        const saved = center();
        saved.center.specialDays = saved.center.specialDays.map((x) => (x.id === 's-early' ? { ...x, label: 'Early go' } : x));
        await answer(el, saved);
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 's-early', label: 'Early home' });
    });

    test('SETUP-42 SHOW-134 a new special day opened again while it is being made comes back as sent: never added twice', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow', 'change');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-special"]');
        await click(el, '[data-action="add-special"]');
        expect([$(el, '[data-special="label"]').value, sent().length]).toEqual(['Snow', 1]);
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
    });
});

describe('SHOW-134 re-review: the Calendar\'s special days outlive the screen', () => {
    test('SETUP-42 SHOW-134 a new special day pressed before the Calendar goes, answered meanwhile: back, Add opens the day made with the change after the press, never a second add', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow', 'change');
        await click(el, '[data-save="special"]');
        await type($(el, '[data-special="label"]'), 'Snow day', 'change');
        expect(sent()).toHaveLength(1);
        const token = tokensOf.get(el)[0];
        document.body.removeChild(el);
        frameHeard({ token, ok: true });
        const made = center();
        made.center.specialDays = [...made.center.specialDays, { id: 's-snow', date: '2026-12-08', label: 'Snow', closed: true, roomIds: [] }];
        const back = render(made);
        const again = tokenedSaves(back, TOKEN);
        await click(back, '.day[data-date="2026-12-08"]');
        await click(back, '[data-action="add-special"]');
        expect(again()).toEqual([expect.objectContaining({ kind: 'specialDay', record: expect.objectContaining({ id: 's-snow', label: 'Snow day' }) })]);
        expect(text(back, '.kv-status') ?? '').not.toMatch(/press Add/);
    });

    test('SETUP-42 SHOW-134 back before its answer: Add takes the save back, never a second add', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow', 'change');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(1);
        document.body.removeChild(el);
        const back = render();
        const again = tokenedSaves(back, TOKEN);
        await click(back, '.day[data-date="2026-12-08"]');
        await click(back, '[data-action="add-special"]');
        expect($(back, '[data-special="label"]').value).toBe('Snow');
        await click(back, '[data-save="special"]');
        expect(again()).toEqual([]);
    });
});

describe('SHOW-134 round 4: a new special day made after all is adopted on the Calendar', () => {
    const snowMade = () => {
        const data = center();
        data.center.specialDays.push({ id: 's-snow', date: '2026-12-08', label: 'Snow', closed: true, roomIds: [] });
        return data;
    };
    const pressSnow = async (el) => {
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Snow', 'change');
        await click(el, '[data-action="add-special-day"]');
    };

    test('SETUP-42 SHOW-134 a slow add answered late adopts the day made: no second add', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await pressSnow(el);
        el.data = center();
        await flush();
        await click(el, '[data-action="add-special-day"]');
        expect(sent()).toHaveLength(1);
        await answer(el, snowMade());
        expect($(el, '[data-action="add-special-day"]')).toBeNull();
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-42 SHOW-134 an add whose outcome can\'t be told is adopted once the day appears: its Add gone, never added twice', async () => {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await pressSnow(el);
        await answer(el, center(), false, "That may not have saved. Please check before trying again.");
        expect($(el, '[data-action="add-special-day"]')).not.toBeNull();
        el.data = snowMade();
        await flush();
        await flush();
        expect($(el, '[data-action="add-special-day"]')).toBeNull();
        expect($(el, '[data-special="label"]').value).toBe('Snow');
        expect(sent()).toHaveLength(1);
    });
});


describe('D158 the school\'s calendar imported again', () => {
    const uid = (u) => `UID:${u}@school.example`;
    const V1 = ics(ev('Winter break', '20261221', '20261224', uid('a')), ev('Teacher planning day', '20270104', null, uid('c')));
    const V2 = ics(ev('Winter break', '20261221', '20261225', uid('a')), ev('No school, staff day', '20270301', null, uid('e')), ev('Thanksgiving', '20261126', null, uid('f')));
    const groupRows = (el) => $$(el, '.events tbody tr').map((tr) => (tr.classList.contains('file-group') ? tr.textContent
        : [tr.querySelector('.apply input').getAttribute('aria-label'), tr.querySelector('.apply input').checked, tr.querySelector('.when').textContent, tr.querySelector('.was')?.textContent ?? '']));

    /** The first version dropped in and added, the records answering with its days. */
    async function firstVersion() {
        const el = render();
        const sent = tokenedSaves(el, TOKEN);
        await drop(el, fakeFile('school.ics', V1));
        expect($(el, '.apply input')).toBeNull(); // SETUP-154: the first time, as before
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        const after = center();
        after.center.specialDays.push(...sent()[0].changes.filter((c) => c.kind === 'specialDay').map((c, i) => ({ ...c.record, id: `n${i}` })));
        after.calendarEvents = eventsAfter([], sent()[0]);
        await answer(el, after);
        expect(text(el, '.kv-status')).toBe(''); // added: said by the frame's saved line (SHOW-790)
        return { el, sent, after };
    }

    test('SETUP-152 a new version lists New, Changed (was and now) and No longer in the file, each ticked as the owner\'s rule says', async () => {
        const { el } = await firstVersion();
        await drop(el, fakeFile('school-v2.ics', V2));
        expect(text(el, '.review-title')).toBe('From school-v2.ics: 3 events in this school year');
        expect($$(el, '.review-notes li').map((li) => li.textContent)).toEqual(['1 event not added: not closures, or already on the calendar.']);
        expect(groupRows(el)).toEqual([
            'New · 1',
            ['Add No school, staff day', true, 'Mon, Mar 1', ''],
            'Changed · 1',
            ['Change Winter break', true, 'Mon, Dec 21 to Thu, Dec 24', 'Was Mon, Dec 21 to Wed, Dec 23, Closed'],
            'No longer in the file · 1',
            ['Remove Teacher planning day', false, 'Mon, Jan 4', '']
        ]);
        // A gone row says what it was, with nothing to choose; the others keep their choice of kind.
        expect(text(el, 'tr[data-key="gone-n3"] .guess')).toBe('Closed');
        expect($(el, 'tr[data-key="gone-n3"] .guess-kind')).toBeNull();
        expect(text(el, '[data-action="add-days"]')).toBe('Apply 2 changes to the calendar');
    });

    test('SETUP-153 the rows ticked go as one change with a token, removing only what is ticked and never a day added by hand', async () => {
        const { el, sent, after } = await firstVersion();
        await drop(el, fakeFile('school-v2.ics', V2));
        await tick($(el, 'tr[data-key="ev-0"] .apply input'), false);
        expect(text(el, '[data-action="add-days"]')).toBe('Apply 1 change to the calendar');
        await tick($(el, 'tr[data-key="ev-0"] .apply input'), true);
        await tick($(el, 'tr[data-key="gone-n3"] .apply input'), true);
        expect(text(el, '[data-action="add-days"]')).toBe('Apply 3 changes to the calendar');
        await click(el, '[data-action="add-days"]');
        expect(text(el, '.confirm p')).toBe('Add 1 day, change 1 event and remove 1 event for the whole center?');
        expect(text(el, '[data-action="add-yes"]')).toBe('Apply 3 changes');
        await click(el, '[data-action="add-yes"]');
        const change = sent()[1];
        expect(change.fromFile).toBe(true); // D115: no messages drafted
        expect(change.changes.filter((c) => c.type === 'removeRecord' && c.kind === 'specialDay').map((c) => c.id)).toEqual(['n0', 'n1', 'n2', 'n3']);
        // SETUP-155: the records of the events go with the days: one made for the new event, the changed one's and the gone one's kept up.
        const events = change.changes.filter((c) => c.kind === 'calendarEvent');
        expect(events).toContainEqual({ type: 'saveRecord', kind: 'calendarEvent', record: expect.objectContaining({ key: 'uid:e@school.example', first: '2027-03-01' }) });
        expect(events.find((c) => c.type === 'removeRecord')?.id).toBe(after.calendarEvents.find((a) => a.name === 'Teacher planning day').id);
        expect(change.changes.filter((c) => c.kind === 'specialDay' && c.type === 'saveRecord').map((c) => [c.record.date, c.record.label, /^1 \S+ \S+ uid:/.test(c.record.fromCalendar)])).toEqual([
            ['2027-03-01', 'No school, staff day', true],
            ['2026-12-21', 'Winter break', true], ['2026-12-22', 'Winter break', true], ['2026-12-23', 'Winter break', true], ['2026-12-24', 'Winter break', true]
        ]);
        expect(text(el, '.kv-status')).toBe('Applying 3 changes…');
        // Done only once the records hold it all: the days removed gone, the days added there.
        const next = center();
        next.center.specialDays.push(...change.changes.filter((c) => c.kind === 'specialDay' && c.type === 'saveRecord').map((c, i) => ({ ...c.record, id: `m${i}` })));
        next.calendarEvents = eventsAfter(after.calendarEvents, change, 'cf');
        await answer(el, after); // the records as they were: not done
        expect(text(el, '.kv-status')).toBe("Not every change was applied: Kvell couldn't confirm it.");
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        await answer(el, next);
        expect(text(el, '.kv-status')).toBe(''); // applied: said by the frame's saved line (SHOW-790)
        expect($(el, '.review')).toBeNull();
        // The days added by hand were in no step.
        expect(sent()[2].changes.some((c) => ['s-thx', 's-early', 's-late', 's-pre'].includes(c.id))).toBe(false);
    });

    test('SETUP-152 SETUP-153 nothing ticked, nothing to apply; the ticks are kept with the list while the admin is away', async () => {
        const { el } = await firstVersion();
        await drop(el, fakeFile('school-v2.ics', V2));
        await tick($(el, 'tr[data-key="ev-0"] .apply input'), false);
        await tick($(el, 'tr[data-key="ev-1"] .apply input'), false);
        expect(text(el, '[data-action="add-days"]')).toBe('Apply 0 changes to the calendar');
        expect(text(el, '.kv-actions .kv-label')).toBe('Nothing ticked to apply.');
        expect($(el, '[data-action="add-days"]').getAttribute('aria-disabled')).toBe('true');
        await tick($(el, 'tr[data-key="gone-n3"] .apply input'), true);
        const data = el.data;
        el.remove();
        const back = render(data);
        await flush();
        expect(groupRows(back).filter((r) => Array.isArray(r)).map((r) => r[1])).toEqual([false, false, true]);
        expect(text(back, '[data-action="add-days"]')).toBe('Apply 1 change to the calendar');
    });
});

describe('SHOW-741 the year in the top bar, never links in the page', () => {
    test('SHOW-741 no Previous year, This school year or Next year links of its own; the title stays in the page', () => {
        const el = render();
        expect([$(el, '[data-nav]'), $(el, '.year-nav'), text(el, '.year-title')]).toEqual([null, null, 'School year 2026 to 2027']);
        expect($(el, '.year-title').getAttribute('aria-live')).toBeNull();
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellSchoolYear.css'), 'utf8');
        expect(css).not.toMatch(/\.year-nav|\.year-word/);
    });
});

test('assignment Calendar keeps one month and one tab stop through frame arrows and keyboard travel', async () => {
    const el = render(center(), '2026-12-31');
    el.season = { title: 'Winter', dates: ['2026-12-30', '2026-12-31', '2027-01-04'] };
    const opened = jest.fn();
    el.addEventListener('openday', opened);
    await flush();
    const visible = () => $$(el, '.months button').map(button => button.dataset.date);
    expect(visible()).toEqual(['2026-12-30', '2026-12-31']);
    const changed = jest.fn();
    el.addEventListener('monthchange', changed);
    expect($(el, '[data-season-month], .month-title')).toBeNull();
    expect(el.monthBar).toMatchObject({ label: 'December 2026', previousDisabled: true, nextDisabled: false });
    el.stepMonth('previous');
    expect(changed).not.toHaveBeenCalled();
    el.stepMonth('next');
    expect(changed.mock.calls[0][0].detail).toMatchObject({ label: 'January 2027', previousDisabled: false, nextDisabled: true });
    el.stepMonth('next');
    expect(changed).toHaveBeenCalledTimes(1);
    await flush();
    expect(visible()).toEqual(['2027-01-04']);
    expect(day(el, '2027-01-04').tabIndex).toBe(0);
    await key(day(el, '2027-01-04'), 'ArrowLeft');
    expect(changed.mock.calls[1][0].detail.label).toBe('December 2026');
    expect(focused(el)).toBe(day(el, '2026-12-31'));
    expect(opened).not.toHaveBeenCalled();
    focused(el).click();
    expect(opened.mock.calls[0][0].detail).toEqual({ date: '2026-12-31' });
});
