import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import KvellApp from 'c/kvellApp';
import { roundUp, startPlace, weekPlace, weekCounts } from 'c/kvellRoundUp';
import { daySheet, planText } from 'c/kvellPrintDay';
import { buildWeek } from 'c/kvellTeacherWeek';
import { planDay } from 'kvell-test/testRules';
import { dayStatus } from 'c/kvellRules';
import { problemStretches, problemWords, programPlaceText } from 'c/kvellGrid';
import { programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage } from 'kvell-test/testSupport';

// Special programs (D106) on This week: in the rooms short and counted like a room, said on a closed day, printed.

const gymCover = (start, end) => ({ id: 'cg', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start, end });

afterEach(() => {
    clearPage();
});

describe('special programs on Today', () => {
    test('SHOW-122 a cover of a special program during its teacher\'s absence names the program and counts it once', () => {
        const data = programCenter({ covers: [gymCover('09:00', '12:00')], absences: [{ id: 'a1', teacherId: 't-ana', date: SATURDAY }] });
        const view = roundUp({ data, today: SATURDAY });
        const row = view.groups.find((g) => g.key === 'coverage').rows.find((r) => r.id === 'absent-cover-cg');
        expect([row.title, row.detail, row.actions[0].roomId]).toEqual(['Ana Example', 'Covering Saturday Family Gym, 9:00 AM to 12:00 PM, but absent', 'p-gym']);
        expect(view.roomsShort).toBe(1);
    });

    test('SHOW-121 SHOW-631 a closed day with a special program running says the closed-day sentence, then the program, and shows it in the row when short', async () => {
        const data = programCenter({ covers: [gymCover('09:00', '10:00')] });
        const view = roundUp({ data, today: SATURDAY });
        expect(view.todayNote).toBe("Not open today. Saturday Family Gym runs today in the Gym, 9:00 AM to 12:00 PM.");
        const start = startPlace({ data, today: SATURDAY });
        expect([start.title, start.short.map((q) => [q.id, q.name, q.className, q.label, q.start, q.end])]).toEqual([
            'Special programs short today',
            [['p-gym', 'Saturday Family Gym', 'kv-row kv-focus room', 'Saturday Family Gym, short on coverage: up to 2 under, 9:00 AM to 12:00 PM', '09:00', '12:00']]
        ]);
        expect(view.nextOpenDay).toBe('2026-12-14');

        // Covered in full: one line saying so, in the center's words.
        const covered = programCenter({ covers: [gymCover('09:00', '12:00'), { ...gymCover('09:00', '12:00'), id: 'cg2', teacherId: 't-ben' }], words: { program: 'event', programs: 'events' } });
        // None short: the calm line, in the center's word for programs.
        const calm = startPlace({ data: covered, today: SATURDAY });
        expect([calm.title, calm.short, calm.calm]).toEqual(['Events short today', [], 'Every event is fully staffed.']);

        // Two running: both named, in time order.
        const two = programCenter({ programDays: [...programCenter().programDays, { id: 'pd-club2', programId: 'p-club', date: SATURDAY, start: '13:00', end: '15:00' }] });
        expect(roundUp({ data: two, today: SATURDAY }).todayNote).toBe("Not open today. 2 special programs run today: Saturday Family Gym in the Gym, 9:00 AM to 12:00 PM; After-School Club in Pre-K, 1:00 PM to 3:00 PM.");

        // On an open day the programs short come after the rooms short; the calm line, shown when none is short, names both.
        const both = programCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] });
        const monday = startPlace({ data: both, today: MONDAY });
        expect([monday.title, monday.short.map((q) => q.name)]).toEqual(['Rooms short today', ['Toddlers', 'After-School Club']]);
        const open = programCenter({ childCount: 0 });
        const fine = startPlace({ data: open, today: MONDAY });
        expect([fine.short.map((q) => q.name), fine.calm]).toEqual([['After-School Club'], 'Every room and special program is fully staffed.']);
        // Only a program short on an open day: the row is titled for programs.
        expect(fine.title).toBe('Special programs short today');

        // Drawn on This week: the sentence, then the program in the rooms short.
        const el = createElement('c-kvell-home', { is: KvellHome });
        Object.assign(el, { data, today: SATURDAY });
        document.body.appendChild(el);
        await flush();
        expect(el.shadowRoot.querySelector('.today-note p').textContent).toContain('Saturday Family Gym runs today in the Gym');
        expect([el.shadowRoot.querySelector('.room').textContent, el.shadowRoot.querySelector('.room').getAttribute('aria-label')]).toEqual(['Saturday Family Gym9 AM–12 PM2 under', 'Saturday Family Gym, short on coverage: up to 2 under, 9:00 AM to 12:00 PM']);
    });

    test('SHOW-122 SHOW-634 D237 This week\'s Coverage count and Coverage\'s count include special programs short, each named', async () => {
        const saturday = roundUp({ data: programCenter(), today: SATURDAY });
        expect(saturday.roomsShort).toBe(1);
        // The week holding Saturday, its program day shown: the gym short Saturday, the club on Monday, each room once
        // however many days (Toddlers and Pre-K, with no usual schedule after Monday).
        const data = programCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] });
        const week = weekPlace({ data, today: MONDAY, week: MONDAY, chosen: SATURDAY });
        expect([week.roomsShort, week.programsShort]).toEqual([2, 2]);
        // The same whichever day is chosen: Saturday, outside the open weekdays and running only its program, counts
        // with Monday chosen, or none, as Coverage's Week counts it (SHOW-634).
        expect(dayStatus(planDay(data, SATURDAY))).toBe('programsOnly');
        for (const chosen of [MONDAY, null]) {
            const other = weekPlace({ data, today: MONDAY, week: MONDAY, chosen });
            expect([chosen, other.roomsShort, other.programsShort, other.days.some((d) => d.date === SATURDAY)]).toEqual([chosen, 2, 2, false]);
        }
        expect(weekCounts({ data, week, view: roundUp({ data, today: MONDAY }) }).coverage).toEqual({ number: '4', words: '2 rooms, 2 special programs short this week', go: 'Coverage', numberClass: 'kv-figure kv-figure_problem', also: '', label: "2 rooms and 2 special programs short this week, open Coverage's week" });
        const monday = roundUp({ data, today: MONDAY });
        expect(monday.roomsShort).toBe(2);

        const el = createElement('c-kvell-app', { is: KvellApp });
        Object.assign(el, { data: programCenter(), today: SATURDAY });
        document.body.appendChild(el);
        await flush();
        const nav = el.shadowRoot.querySelector('c-kvell-nav');
        const coverage = nav.items.find((i) => i.key === 'day');
        expect(coverage.badge).toBe('1');
        expect(coverage.badgeWords).toBe(', 1 special program to cover today');
        // Counted beside Coverage only, not again beside Today (D155).
        expect(nav.items.find((i) => i.key === 'home').badge).toBeFalsy();
    });

    test('SHOW-123 a special program prints: said in the plan\'s choices, and on a closed day only it, with the closed-day sentence', () => {
        const monday = roundUp({ data: programCenter(), today: MONDAY }).plan;
        expect(monday.choices.find((c) => c.value === 'all')).toEqual({ value: 'all', label: 'All rooms', note: 'One page per room or special program.' });
        const data = programCenter({ covers: [gymCover('09:00', '10:00')] });
        const saturday = roundUp({ data, today: SATURDAY });
        expect(saturday.nothingToPrint).toBe('');
        expect(saturday.plan.disabled).toBe(false);
        expect(saturday.plan.choices.map((c) => [c.label, c.note])).toEqual([
            ['All special programs', 'One page per special program.'],
            ['Daily summary', 'The day on one page.']
        ]);
        expect(planText(data, SATURDAY, 'summary').text).toContain('Saturday Family Gym runs today in the Gym');
        const sheet = daySheet(data, SATURDAY);
        expect(sheet.closed).toBe(false);
        expect(sheet.note).toBe("Not open on Sat, Dec 12. Saturday Family Gym runs today in the Gym, 9:00 AM to 12:00 PM.");
        expect(sheet.rooms.map((r) => [r.name, r.needs])).toEqual([['Saturday Family Gym', 'Needs 2']]);
        expect(sheet.covers.map((c) => c.text)).toEqual(['Ana Example in Saturday Family Gym, 9:00 AM to 10:00 AM']);
        // A closed day with no program still has nothing to print.
        expect(roundUp({ data: programCenter({ programDays: [] }), today: SATURDAY }).nothingToPrint).toBe('No plan today.');
    });

    test('SHOW-124 SHOW-158 a special program whose need can\'t be worked out is a setup need fixed on the Calendar, and never a no-lead setup need', () => {
        const programs = (change) => programCenter().programs.map((p) => (p.id === 'p-gym' ? { ...p, ...change } : p));
        const both = roundUp({ data: programCenter({ programs: programs({ ageGroupId: 'pre', childCount: 5 }) }), today: SATURDAY });
        const need = both.setup.find((r) => r.id === 'unknown-p-gym');
        expect(need.detail).toBe("Enter a number of staff, or an age group and its number of children");
        expect([need.actions[0].screen, both.calendarCount, both.groups.some((g) => g.key === 'setup')]).toEqual(['calendar', 1, false]);
        const ratio = programCenter({ ageGroups: programCenter().ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g)) });
        expect(roundUp({ data: ratio, today: MONDAY }).setup.find((r) => r.id === 'unknown-p-club').detail).toBe("The ratio needs fixing");
        // R28: why comes from the plan, so Today and Coverage agree: a missing age group is said as missing on both
        // (Coverage once said the ratio), and a bad child count as the child count (Today once said the ratio).
        const club = (change) => {
            const data = programCenter({ programs: programCenter().programs.map((p) => (p.id === 'p-club' ? { ...p, ...change } : p)) });
            const planned = planDay(data, MONDAY).rooms.find((r) => r.roomId === 'p-club');
            const [stretch] = problemStretches(planned, { start: 15.5 * 60, end: 18 * 60 });
            return [roundUp({ data, today: MONDAY }).setup.find((r) => r.id === 'unknown-p-club').detail, problemWords(stretch, planned)];
        };
        expect(club({ ageGroupId: 'gone' })).toEqual(["Its age group isn't on the list; choose another", "Need unknown: its age group isn't on the list"]);
        expect(club({ childCount: 'many' })).toEqual(["The child count needs fixing", "Need unknown: the child count can't be worked out"]);
        expect(club({ ageGroupId: null, staffNeeded: -1 })).toEqual(["The number of staff it needs must be a whole number", "Need unknown: the staff it needs can't be worked out"]);
        // The lead check on: the club has no usual schedule, and that isn't a setup need.
        const lead = programCenter();
        lead.center = { ...lead.center, leadRequired: true };
        expect(roundUp({ data: lead, today: MONDAY }).setup.map((r) => r.id)).not.toContain('nolead-home-p-club');
        // Where a program is, as the screens say it after its name.
        expect(programPlaceText(programCenter(), 'p-gym')).toBe('in the Gym');
        expect(programPlaceText(programCenter(), 'p-club')).toBe('in Pre-K');
        const typed = (place) => programPlaceText(programCenter({ programs: programs({ place }) }), 'p-gym');
        expect(typed('the big hall')).toBe('in the big hall');
        expect(typed('Room 4')).toBe('in Room 4');
        expect(typed('')).toBe('');
    });

    test('SHOW-129 D237 with only special programs short in the week, This week\'s Coverage count says "special programs short", never rooms', () => {
        const data = programCenter();
        const view = roundUp({ data, today: MONDAY });
        const count = (week, words) => weekCounts({ data: { ...data, words }, week: { out: [], ...week }, view }).coverage;
        expect(count({ roomsShort: 0, programsShort: 2 })).toMatchObject({ number: '2', words: 'special programs short this week', label: "2 special programs short this week, open Coverage's week" });
        expect(count({ roomsShort: 0, programsShort: 1 }, { program: 'event', programs: 'events' })).toMatchObject({ words: 'event short this week', label: "1 event short this week, open Coverage's week" });
        // Rooms short too, or none short: rooms.
        // D285: with both, what it counts is said, each singular or plural right ("1 room, 1 special program", "2 rooms, 1 special program").
        expect(count({ roomsShort: 1, programsShort: 1 })).toMatchObject({ number: '2', words: '1 room, 1 special program short this week' });
        expect(count({ roomsShort: 2, programsShort: 1 })).toMatchObject({ number: '3', words: '2 rooms, 1 special program short this week' });
        expect(count({ roomsShort: 1, programsShort: 2 })).toMatchObject({ words: '1 room, 2 special programs short this week' });
        expect(count({ roomsShort: 0, programsShort: 0 })).toMatchObject({ number: '0', words: 'rooms short this week', numberClass: 'kv-figure', label: "0 rooms short this week, open Coverage's week" });
        // Counted from the week's plans: with only the gym placed, one program short, on Saturday.
        const gymOnly = programCenter({ programDays: programCenter().programDays.filter((d) => d.programId === 'p-gym') });
        expect(weekPlace({ data: gymOnly, today: MONDAY, week: MONDAY, chosen: MONDAY }).programsShort).toBe(1);
    });

    test('SHOW-130 SHOW-158 a cover naming a special program on a day it doesn\'t run, or naming a room too, and a day naming no program, are setup needs in plain words, counted beside the Calendar', () => {
        const stranded = { id: 'cs', teacherId: 't-cara', programId: 'p-gym', date: '2026-12-26', start: '09:00', end: '12:00' };
        const both = { id: 'cb', teacherId: 't-ben', programId: 'p-club', roomId: 'r-tod', date: MONDAY, start: '15:30', end: '16:00' };
        const past = { ...stranded, id: 'cp', date: '2026-12-05' };
        const lost = { id: 'pd-lost', programId: 'p-gone', date: '2026-12-15', repeatUntil: null, skippedDates: [] };
        const data = programCenter({ covers: [stranded, both, past], programDays: [...programCenter().programDays, lost] });
        const setup = { rows: roundUp({ data, today: MONDAY }).setup };
        expect(setup.rows.map((r) => [r.id, r.title, r.detail])).toEqual([
            ['program-cover-cb', 'Ben Sample', 'Covering both Toddlers and After-School Club on Mon, Dec 7, 3:30 PM to 4:00 PM'],
            ['program-cover-cs', 'Cara Float', "Covering Saturday Family Gym on Sat, Dec 26, 9:00 AM to 12:00 PM, but it isn't running"],
            ['program-day-pd-lost', 'Special program on Tue, Dec 15', 'This special program no longer exists']
        ]);
        expect(setup.rows.every((r) => r.actions[0].screen === 'calendar' && r.tag === 'Setup')).toBe(true);
        expect(roundUp({ data, today: MONDAY }).calendarCount).toBeGreaterThanOrEqual(3);
        // Placed twice on one date: said once, as the program placed twice.
        const twice = programCenter({ programDays: [...programCenter().programDays, { id: 'pd-club-2', programId: 'p-club', date: MONDAY, repeatUntil: null, skippedDates: [] }] });
        expect(roundUp({ data: twice, today: MONDAY }).setup.map((r) => [r.title, r.detail])).toEqual([['After-School Club', 'Placed twice on Mon, Dec 7']]);
        // The teacher's own week says it too, on the day.
        const week = buildWeek({ data: programCenter({ covers: [{ ...stranded, date: '2026-12-08', start: '15:30', end: '16:00', programId: 'p-club' }] }), today: MONDAY, teacherId: 't-cara', offset: 0 });
        expect(week.columns.find((d) => d.date === '2026-12-08').problems.map((p) => p.text)).toEqual(["Their cover in After-School Club doesn't count: the special program doesn't run that day."]);
    });
});
