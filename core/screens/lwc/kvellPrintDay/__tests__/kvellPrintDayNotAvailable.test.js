import { daySheet } from 'c/kvellPrintDay';
import { roundUp } from 'c/kvellRoundUp';
import { programCenter, smallCenter, MONDAY } from 'kvell-test/testCenters';

// The Daily summary and the round-up when someone isn't available (R61). Every name is invented.
test('SETUP-820 covering a special program then, they are named on the program\'s line', () => {
    const data = programCenter();
    data.covers = [...(data.covers ?? []), { id: 'c-away', teacherId: 't-ben', date: MONDAY, start: '15:30', end: '18:00', programId: 'p-club' }];
    data.notHere = [{ teacherId: 't-ben', date: MONDAY, start: '15:30', end: '18:00' }];
    const line = daySheet(data, MONDAY).rooms.find((r) => r.id === 'p-club');
    expect(line.today).toContain('; not available: Ben Sample');
});

test('SHOW-826 a cover partly while absent and partly while not available is listed once', () => {
    const data = smallCenter();
    data.covers = [{ id: 'c-both', teacherId: 't-ben', date: MONDAY, start: '13:00', end: '17:00', roomId: 'r-tod' }];
    data.absences = [{ id: 'a-both', teacherId: 't-ben', date: MONDAY, start: '13:00', end: '15:00', reason: null }];
    data.notHere = [{ teacherId: 't-ben', date: MONDAY, start: '15:00', end: '17:00' }];
    const rows = roundUp({ data, today: MONDAY }).groups.flatMap((g) => g.rows).filter((r) => r.id === 'absent-cover-c-both');
    expect(rows).toHaveLength(1);
});
