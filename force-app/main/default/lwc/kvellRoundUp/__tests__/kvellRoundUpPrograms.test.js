import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import KvellApp from 'c/kvellApp';
import { roundUp } from 'c/kvellRoundUp';
import { daySheet, changedRooms } from 'c/kvellPrintDay';
import { buildWeek } from 'c/kvellTeacherWeek';
import { planDay } from 'c/coverageRules';
import { problemStretches, problemWords, programPlaceText } from 'c/kvellGrid';
import { programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

// Special programs (D106) on Today: listed and counted like a room, said on a closed day, printed.

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const gymCover = (start, end) => ({ id: 'cg', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start, end });

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('special programs on Today', () => {
    test('SHOW-17 a cover of a special program during its teacher\'s absence names the program, opens it, and counts it once', () => {
        const data = programCenter({ covers: [gymCover('09:00', '12:00')], absences: [{ id: 'a1', teacherId: 't-ana', date: SATURDAY }] });
        const view = roundUp({ data, today: SATURDAY });
        const row = view.groups.find((g) => g.key === 'coverage').rows.find((r) => r.id === 'absent-cover-cg');
        expect([row.title, row.detail, row.actions[0].roomId]).toEqual(['Ana Example', 'Covering Saturday Family Gym, 9:00 AM to 12:00 PM, while absent: it fills nothing', 'p-gym']);
        expect(view.roomsShort).toBe(1);
    });

    test('SHOW-121 a closed day with a special program running says the closed-day sentence, then the program, and lists it short under coverage', async () => {
        const data = programCenter({ covers: [gymCover('09:00', '10:00')] });
        const view = roundUp({ data, today: SATURDAY });
        expect(view.todayNote).toBe("Today is a closed day. The center doesn't open on Saturdays. Saturday Family Gym runs today in the Gym, 9:00 AM to 12:00 PM.");
        const coverage = view.groups.find((g) => g.key === 'coverage');
        expect(coverage.rows.map((r) => [r.title, r.detail])).toEqual([['Saturday Family Gym', 'up to 2 under, 9:00 AM to 12:00 PM']]);
        expect(coverage.rows[0].actions[0]).toMatchObject({ key: 'assign', roomId: 'p-gym', start: '09:00', end: '12:00' });
        expect(view.nextOpenDay).toBe('2026-12-14');
        expect(view.updates.map((u) => u.detail)).toEqual(['Ana Example in Saturday Family Gym']);

        // Covered in full: one line saying so, in the center's words.
        const covered = programCenter({ covers: [gymCover('09:00', '12:00'), { ...gymCover('09:00', '12:00'), id: 'cg2', teacherId: 't-ben' }], words: { program: 'event', programs: 'events' } });
        expect(roundUp({ data: covered, today: SATURDAY }).groups.find((g) => g.key === 'coverage').empty).toBe('✓ Every event is fully staffed today.');

        // Two running: both named, in time order.
        const two = programCenter({ programDays: [...programCenter().programDays, { id: 'pd-club2', programId: 'p-club', date: SATURDAY, start: '13:00', end: '15:00' }] });
        expect(roundUp({ data: two, today: SATURDAY }).todayNote).toBe("Today is a closed day. The center doesn't open on Saturdays. 2 special programs run today: Saturday Family Gym in the Gym, 9:00 AM to 12:00 PM; After-School Club in Pre-K, 1:00 PM to 3:00 PM.");

        // On an open day a program short comes after the rooms.
        const monday = roundUp({ data: programCenter({ childCount: 0 }), today: MONDAY }).groups.find((g) => g.key === 'coverage');
        expect(monday.rows.at(-1).title).toBe('After-School Club');

        // Drawn on Today: the sentence, then the coverage group with the program.
        const el = createElement('c-kvell-home', { is: KvellHome });
        Object.assign(el, { data, today: SATURDAY });
        document.body.appendChild(el);
        await flush();
        expect(el.shadowRoot.querySelector('.today-note p').textContent).toContain('Saturday Family Gym runs today in the Gym');
        expect(el.shadowRoot.querySelector('[data-group="coverage"] .kv-row b').textContent).toBe('Saturday Family Gym');
    });

    test('SHOW-122 Today\'s and Coverage\'s counts include special programs short, each named', async () => {
        const saturday = roundUp({ data: programCenter(), today: SATURDAY });
        expect(saturday.roomsShort).toBe(1);
        expect(saturday.needs).toBe(1);
        expect(saturday.groups.find((g) => g.key === 'coverage').count).toBe('· 1 special program');
        // Monday: Toddlers short while Ben is out, and the club short.
        const data = programCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] });
        const monday = roundUp({ data, today: MONDAY });
        expect(monday.groups.find((g) => g.key === 'coverage').count).toBe('· 1 room and 1 special program');
        expect(monday.roomsShort).toBe(2);

        const el = createElement('c-kvell-app', { is: KvellApp });
        Object.assign(el, { data: programCenter(), today: SATURDAY });
        document.body.appendChild(el);
        await flush();
        const nav = el.shadowRoot.querySelector('c-kvell-nav');
        const coverage = nav.items.find((i) => i.key === 'day');
        expect(coverage.badge).toBe('1');
        expect(coverage.badgeWords).toBe(', 1 special program to cover today');
        expect(nav.items.find((i) => i.key === 'home').badge).toBe('1');
    });

    test('SHOW-123 a special program prints: counted in the print choices, and on a closed day only it, with the closed-day sentence', () => {
        const monday = roundUp({ data: programCenter(), today: MONDAY }).plan.find((p) => p.key === 'print');
        expect(monday.choices.find((c) => c.value === 'all').label).toBe('Every room and special program (3)');
        expect(monday.note).toBe('Prints one page per room or special program, with no absence reason.');
        const data = programCenter({ covers: [gymCover('09:00', '10:00')] });
        const saturday = roundUp({ data, today: SATURDAY });
        expect(saturday.nothingToPrint).toBe('');
        const print = saturday.plan.find((p) => p.key === 'print');
        expect(print.disabled).toBe(false);
        expect(print.choices.map((c) => c.label)).toEqual(['Every special program (1)', 'A one-page day summary']);
        expect(saturday.plan.find((p) => p.key === 'copy').note).toBe('Copies covers and special programs under, for a message.');
        expect(saturday.plan.find((p) => p.key === 'copy').disabled).toBe(false);
        expect(saturday.summaryText).toContain('Saturday Family Gym: up to 2 under, 9:00 AM to 12:00 PM');
        expect(changedRooms(data, SATURDAY)).toEqual(['p-gym']);
        const sheet = daySheet(data, SATURDAY);
        expect(sheet.closed).toBe(false);
        expect(sheet.note).toBe("Saturday, December 12 is a closed day. The center doesn't open on Saturdays. Saturday Family Gym runs today in the Gym, 9:00 AM to 12:00 PM.");
        expect(sheet.rooms.map((r) => [r.name, r.needs])).toEqual([['Saturday Family Gym', 'Needs 2']]);
        expect(sheet.covers.map((c) => c.text)).toEqual(['Ana Example in Saturday Family Gym, 9:00 AM to 10:00 AM']);
        // A closed day with no program still has nothing to print.
        expect(roundUp({ data: programCenter({ programDays: [] }), today: SATURDAY }).nothingToPrint).toBe('There is nothing to print or copy today.');
    });

    test('SHOW-124 a special program whose need can\'t be worked out is a setup need fixed on the Calendar, and never a no-lead setup need', () => {
        const programs = (change) => programCenter().programs.map((p) => (p.id === 'p-gym' ? { ...p, ...change } : p));
        const both = roundUp({ data: programCenter({ programs: programs({ ageGroupId: 'pre', childCount: 5 }) }), today: SATURDAY });
        const need = both.groups.find((g) => g.key === 'setup').rows.find((r) => r.id === 'unknown-p-gym');
        expect(need.detail).toBe("Its need can't be worked out: give it either how many staff it needs or an age group with how many children");
        expect(need.actions[0]).toMatchObject({ label: 'Fix it on the Calendar', screen: 'calendar' });
        const ratio = programCenter({ ageGroups: programCenter().ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g)) });
        expect(roundUp({ data: ratio, today: MONDAY }).groups.find((g) => g.key === 'setup').rows.find((r) => r.id === 'unknown-p-club').detail).toBe("Its need can't be worked out: the ratio needs fixing");
        // R28: why comes from the plan, so Today and Coverage agree: a missing age group is said as missing on both
        // (Coverage once said the ratio), and a bad child count as the child count (Today once said the ratio).
        const club = (change) => {
            const data = programCenter({ programs: programCenter().programs.map((p) => (p.id === 'p-club' ? { ...p, ...change } : p)) });
            const planned = planDay(data, MONDAY).rooms.find((r) => r.roomId === 'p-club');
            const [stretch] = problemStretches(planned, { start: 15.5 * 60, end: 18 * 60 });
            return [roundUp({ data, today: MONDAY }).groups.find((g) => g.key === 'setup').rows.find((r) => r.id === 'unknown-p-club').detail, problemWords(stretch, planned)];
        };
        expect(club({ ageGroupId: 'gone' })).toEqual(["Its need can't be worked out: its age group isn't on the list; choose another", "Need unknown: its age group isn't on the list"]);
        expect(club({ childCount: 'many' })).toEqual(["Its need can't be worked out: the child count needs fixing", "Need unknown: the child count can't be worked out"]);
        expect(club({ ageGroupId: null, staffNeeded: -1 })).toEqual(["Its need can't be worked out: the number of staff it needs must be a whole number", "Need unknown: the staff it needs can't be worked out"]);
        // The lead check on: the club has no usual schedule, and that isn't a setup need.
        const lead = programCenter();
        lead.center = { ...lead.center, leadRequired: true };
        expect(roundUp({ data: lead, today: MONDAY }).groups.find((g) => g.key === 'setup').rows.map((r) => r.id)).not.toContain('nolead-home-p-club');
        // Where a program is, as the screens say it after its name.
        expect(programPlaceText(programCenter(), 'p-gym')).toBe('in the Gym');
        expect(programPlaceText(programCenter(), 'p-club')).toBe('in Pre-K');
        const typed = (place) => programPlaceText(programCenter({ programs: programs({ place }) }), 'p-gym');
        expect(typed('the big hall')).toBe('in the big hall');
        expect(typed('Room 4')).toBe('in Room 4');
        expect(typed('')).toBe('');
    });

    test('SHOW-129 on a closed day with only special programs running and none short, Today\'s coverage counts "0 special programs"', () => {
        const covered = programCenter({ covers: [gymCover('09:00', '12:00'), { ...gymCover('09:00', '12:00'), id: 'cg2', teacherId: 't-ben' }] });
        const view = roundUp({ data: covered, today: SATURDAY });
        const coverage = view.groups.find((g) => g.key === 'coverage');
        expect([coverage.count, coverage.name]).toEqual(['· 0 special programs', 'Coverage today, 0 special programs to look at']);
        expect(view.shortSaid).toBe('0 special programs');
        const renamed = roundUp({ data: { ...covered, words: { program: 'event', programs: 'events' } }, today: SATURDAY });
        expect(renamed.groups.find((g) => g.key === 'coverage').count).toBe('· 0 events');
        // An open day with none short still counts rooms.
        expect(roundUp({ data: programCenter({ programDays: [] }), today: MONDAY }).groups.find((g) => g.key === 'coverage').count).toBe('· 0 rooms');
    });

    test('SHOW-130 a cover naming a special program on a day it doesn\'t run, or naming a room too, and a day naming no program, are setup needs in plain words', () => {
        const stranded = { id: 'cs', teacherId: 't-cara', programId: 'p-gym', date: '2026-12-26', start: '09:00', end: '12:00' };
        const both = { id: 'cb', teacherId: 't-ben', programId: 'p-club', roomId: 'r-tod', date: MONDAY, start: '15:30', end: '16:00' };
        const past = { ...stranded, id: 'cp', date: '2026-12-05' };
        const lost = { id: 'pd-lost', programId: 'p-gone', date: '2026-12-15', repeatUntil: null, skippedDates: [] };
        const data = programCenter({ covers: [stranded, both, past], programDays: [...programCenter().programDays, lost] });
        const setup = roundUp({ data, today: MONDAY }).groups.find((g) => g.key === 'setup');
        expect(setup.rows.map((r) => [r.id, r.title, r.detail])).toEqual([
            ['program-cover-cb', 'Ben Sample', 'Their cover on Mon, Dec 7, 3:30 PM to 4:00 PM names both Toddlers and After-School Club, so it staffs neither'],
            ['program-cover-cs', 'Cara Float', "Covering Saturday Family Gym on Sat, Dec 26, 9:00 AM to 12:00 PM, a day it doesn't run, so it staffs nothing"],
            ['program-day-pd-lost', 'Special program on Tue, Dec 15', "It names a special program that isn't there, so it doesn't run"]
        ]);
        expect(setup.rows.every((r) => r.actions[0].screen === 'calendar' && r.tag === 'Setup')).toBe(true);
        expect(roundUp({ data, today: MONDAY }).needs).toBeGreaterThanOrEqual(3);
        // Placed twice on one date: said once, as the program placed twice.
        const twice = programCenter({ programDays: [...programCenter().programDays, { id: 'pd-club-2', programId: 'p-club', date: MONDAY, repeatUntil: null, skippedDates: [] }] });
        expect(roundUp({ data: twice, today: MONDAY }).groups.find((g) => g.key === 'setup').rows.map((r) => [r.title, r.detail])).toEqual([['After-School Club', 'Placed twice on Mon, Dec 7; it counts once']]);
        // The teacher's own week says it too, on the day.
        const week = buildWeek({ data: programCenter({ covers: [{ ...stranded, date: '2026-12-08', start: '15:30', end: '16:00', programId: 'p-club' }] }), today: MONDAY, teacherId: 't-cara', offset: 0 });
        expect(week.columns.find((d) => d.date === '2026-12-08').problems.map((p) => p.text)).toEqual(["Their cover in After-School Club doesn't count: the special program doesn't run that day."]);
    });
});
