import { coverGroupOf, groupCoverOptions, COVER_GROUPS } from 'kvell-test/testRules';

// Assign cover's groups live beside coverOptions in the rules, so the screen and the connector group alike.
const fact = (status, start, end, roomId) => ({ status, start, end, ...(roomId ? { roomId } : {}) });
const option = (teacherId, name, facts, effects = []) => ({ teacherId, name, facts, effects });

describe('R14 SHOW-100 SHOW-101 the grouping rules, plain JavaScript for the Windows version too', () => {
    test('SHOW-100 each fact kind belongs to one group', () => {
        expect(['onShift', 'break', 'planning', 'inRoom', 'covering', 'doubleBooked', 'notScheduled', 'inThisRoom', 'absent', 'anythingElse'].map((status) => coverGroupOf([fact(status, '09:00', '10:00')]).group)).toEqual([
            'free',
            'away',
            'away',
            'elsewhere',
            'elsewhere',
            'elsewhere',
            'off',
            'here',
            'absent',
            'elsewhere'
        ]);
        expect(COVER_GROUPS).toEqual(['free', 'away', 'elsewhere', 'off', 'here', 'absent']);
    });

    test('SHOW-101 one kind is that group; several kinds go by the partial order; no facts read as not scheduled', () => {
        expect(coverGroupOf([fact('break', '09:00', '09:30'), fact('planning', '09:30', '10:00')])).toEqual({ group: 'away', partial: false });
        expect(coverGroupOf([fact('inThisRoom', '09:00', '09:30'), fact('notScheduled', '09:30', '10:00')])).toEqual({ group: 'here', partial: true });
        expect(coverGroupOf([fact('break', '09:00', '09:30'), fact('absent', '09:30', '10:00')])).toEqual({ group: 'absent', partial: true });
        expect(coverGroupOf([fact('notScheduled', '09:00', '09:30'), fact('onShift', '09:30', '10:00')])).toEqual({ group: 'off', partial: true });
        expect(coverGroupOf([fact('onShift', '09:00', '09:30'), fact('inRoom', '09:30', '10:00', 'r-1')])).toEqual({ group: 'elsewhere', partial: true });
        expect(coverGroupOf([])).toEqual({ group: 'off', partial: false });
        expect(coverGroupOf(undefined)).toEqual({ group: 'off', partial: false });
    });

    test('SHOW-100 groupCoverOptions sorts within a group by name (ignoring case and spaces), then by id, and leaves out empty groups', () => {
        const free = (id, name) => option(id, name, [fact('onShift', '09:00', '10:00')]);
        const grouped = groupCoverOptions([free('t2', 'bo'), free('t1', ' Bo '), free('t3', undefined), free('t0', 'Al')]);
        expect(grouped.map((g) => [g.key, g.options.map((o) => o.teacherId)])).toEqual([['free', ['t3', 't0', 't1', 't2']]]);
        expect(grouped[0].options.every((o) => o.partial === false)).toBe(true);
        expect(groupCoverOptions(null)).toEqual([]);
    });

    test('R35 SHOW-100 names in a group are read as a person reads them: "Sub 2" before "Sub 10", letter case aside', () => {
        const free = (id, name) => option(id, name, [fact('onShift', '09:00', '10:00')]);
        const grouped = groupCoverOptions([free('t1', 'Sub 10'), free('t2', 'sub 2'), free('t3', 'Sub 1')]);
        expect(grouped[0].options.map((o) => o.name)).toEqual(['Sub 1', 'sub 2', 'Sub 10']);
    });

    test('R14 every option comes back in exactly one group, in the groups\' order, never ranked or dropped', () => {
        const options = [
            option('t-a', 'Zed', [fact('absent', '09:00', '10:00')]),
            option('t-b', 'Yan', [fact('inThisRoom', '09:00', '10:00')]),
            option('t-c', 'Xia', [fact('notScheduled', '09:00', '10:00')]),
            option('t-d', 'Wil', [fact('inRoom', '09:00', '10:00', 'r-2')]),
            option('t-e', 'Val', [fact('break', '09:00', '10:00')]),
            option('t-f', 'Uma', [fact('onShift', '09:00', '10:00')])
        ];
        const grouped = groupCoverOptions(options);
        expect(grouped.map((g) => g.key)).toEqual(COVER_GROUPS);
        expect(grouped.flatMap((g) => g.options.map((o) => o.teacherId)).sort()).toEqual(options.map((o) => o.teacherId).sort());
    });
});
