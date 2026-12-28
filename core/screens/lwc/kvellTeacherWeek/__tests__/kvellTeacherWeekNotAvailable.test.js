import { createElement } from 'lwc';
import KvellTeacherWeek, { buildWeek } from 'c/kvellTeacherWeek';
import { smallCenter, programCenter, MONDAY, TUESDAY, SATURDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// When a teacher can't be here (R61), on their week. Ana is in Toddlers 7:00 to 6:00 on Monday; every name is invented.
const away = (teacherId, start = '00:00', end = '24:00', date = MONDAY) => ({ teacherId, date, start, end });

const week = (data, teacherId = 't-ana') => buildWeek({ data, today: MONDAY, teacherId, offset: 0 });
const day = (view, date) => view.columns.find((c) => c.date === date);
const shown = (column) => column.segments.filter((s) => !s.hidden);

afterEach(() => {
    clearPage();
});

describe('TEACH-820 the times someone isn\'t available, on their week', () => {
    test('TEACH-820 planned then, it is marked as a problem and said as not counted; the day\'s notes say when and where', () => {
        const monday = day(week(smallCenter({ notHere: [away('t-ana', '13:00', '16:00')] })), MONDAY);
        const seg = shown(monday).find((s) => /not available/i.test(s.label));
        expect(seg.className).toContain('kv-mark-double');
        expect(seg.said).toContain('1:00 PM to 4:00 PM');
        expect(seg.said).toContain('not available, not counted in Toddlers');
        expect(monday.problems.map((p) => p.text ?? p)).toEqual(["Not available 1:00 PM to 4:00 PM, so their time in Toddlers then doesn't count."]);
    });

    test('TEACH-820 not planned then, it is quiet, kept to the hours the day opens, with no note', () => {
        const tuesday = day(week(smallCenter({ notHere: [away('t-ana', '00:00', '24:00', TUESDAY)] })), TUESDAY);
        const [seg, ...rest] = shown(tuesday).filter((s) => /not available/i.test(s.label));
        expect(rest).toEqual([]);
        expect(seg.className).toContain('kv-mark-away');
        expect(seg.className).not.toContain('kv-mark-double');
        expect(tuesday.problems ?? []).toEqual([]);
    });

    test('TEACH-820 a closed day with a special program isn\'t shown for that time alone', () => {
        const view = week(programCenter({ notHere: [away('t-ben', '00:00', '24:00', SATURDAY)] }), 't-ben');
        expect(view.columns).toHaveLength(5);
    });

    test('SHOW-823 one quiet line above the week when their times may have changed, and none for anyone else', async () => {
        const render = async (teacherId) => {
            const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
            Object.assign(el, { data: smallCenter({ mayHaveChanged: ['t-ana'] }), today: MONDAY, teacherId });
            document.body.appendChild(el);
            await flush();
            return el.shadowRoot.querySelector('[data-note="older"]');
        };
        const note = await render('t-ana');
        expect([note.textContent, note.getAttribute('role')]).toEqual(["The times they aren't available may have changed.", 'note']);
        expect(await render('t-ben')).toBeNull();
    });
});

describe('SHOW-826 the week asked for', () => {
    test('SHOW-826 opened from another week on This week, their week is that week', async () => {
        const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
        Object.assign(el, { data: smallCenter({ notHere: [away('t-ana', '13:00', '16:00', '2026-12-14')] }), today: MONDAY, teacherId: 't-ana', weekOf: '2026-12-14' });
        document.body.appendChild(el);
        await flush();
        expect(el.shadowRoot.textContent).toContain('Not available 1:00 PM to 4:00 PM');
    });
});

describe('TEACH-820 inside the hours, and on a special program', () => {
    const seen = (view, date) => shown(day(view, date)).filter((s) => /not available/i.test(s.said));

    test('TEACH-820 a whole day, or one split round a planned time, never says or draws past the hours', () => {
        const view = week(smallCenter({ notHere: [away('t-ana', '00:00', '24:00', TUESDAY)] }));
        expect(seen(view, TUESDAY)[0].said).toContain('all day');
        const split = smallCenter({ notHere: [away('t-ana')] });
        const ana = split.usualBlocks.find((b) => b.teacherId === 't-ana' && b.kind === 'room');
        split.usualBlocks = split.usualBlocks.filter((b) => b.teacherId !== 't-ana').concat({ ...ana, start: '13:00', end: '16:00' });
        const parts = seen(week(split), MONDAY).map((s) => s.said);
        expect(parts).toHaveLength(3);
        expect(parts.join(' ')).not.toContain('12:00 AM');
    });

    test('TEACH-820 covering a special program then, the program is named', () => {
        const data = programCenter();
        const program = data.programs.find((p) => p.id === 'p-club');
        data.covers = [...(data.covers ?? []), { id: 'c-away', teacherId: 't-ben', date: MONDAY, start: '15:30', end: '18:00', programId: program.id }];
        data.notHere = [away('t-ben', '15:30', '18:00')];
        const view = week(data, 't-ben');
        expect(seen(view, MONDAY).map((s) => s.said).join(' ')).toContain(program.name);
        // And in the note under the open day, as under a closed one.
        expect(day(view, MONDAY).problems.map((p) => p.text ?? p).filter((t) => /^Not available/.test(t))).toEqual([`Not available 3:30 PM to 6:00 PM, so their time in ${program.name} then doesn't count.`]);
    });
});
