import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import KvellApp from 'c/kvellApp';
import { roundUp, daySheet, changedRooms, programWhere } from 'c/kvellRoundUp';
import { programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

// Special programs (D106) on Today: listed and counted like a room, said on a closed day, printed.

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const gymCover = (start, end) => ({ id: 'cg', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start, end });

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('special programs on Today', () => {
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
        // The lead check on: the club has no usual schedule, and that isn't a setup need.
        const lead = programCenter();
        lead.center = { ...lead.center, leadRequired: true };
        expect(roundUp({ data: lead, today: MONDAY }).groups.find((g) => g.key === 'setup').rows.map((r) => r.id)).not.toContain('nolead-home-p-club');
        // Where a program is, as the screens say it after its name.
        expect(programWhere(programCenter(), 'p-gym')).toBe('in the Gym');
        expect(programWhere(programCenter(), 'p-club')).toBe('in Pre-K');
        const typed = (place) => programWhere(programCenter({ programs: programs({ place }) }), 'p-gym');
        expect(typed('the big hall')).toBe('in the big hall');
        expect(typed('Room 4')).toBe('in Room 4');
        expect(typed('')).toBe('');
    });
});
