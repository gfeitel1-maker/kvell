import { whereWords, whereKind, toTeacher, groupHeading, factLines, absentText, plannedAwayText, WHERE_KINDS } from 'c/kvellWhere';

// Invented rooms only.
const NAMES = { 'r-1': 'Twos 2', 'r-2': 'Infants 1', 'r-3': 'Threes 1', 'p-gym': 'Saturday Family Gym' };
const places = { name: (id) => NAMES[id] ?? '(no name)', isProgram: (id) => id === 'p-gym' };
const RENAMED = { room: 'area', covering: 'filling in', break: 'rest', planning: 'prep time', absent: 'out', program: 'event' };

describe('SHOW-2 TEACH-14 TEACH-24 TEACH-54 where a teacher is, worded once in the center\'s words', () => {
    test.each([
        // [where, kind, mark, label, text, said]
        [{ place: 'room', roomId: 'r-1' }, 'room', 'kv-mark-ok', 'Twos 2', 'In Twos 2', 'in Twos 2'],
        [{ place: 'room', roomId: 'r-1', coverId: 'c1' }, 'cover', 'kv-mark-cover', 'Covering Twos 2', 'Covering Twos 2', 'covering Twos 2'],
        [{ place: 'room', roomId: 'p-gym', covering: true }, 'cover', 'kv-mark-cover', 'Covering Saturday Family Gym', 'Covering Saturday Family Gym', 'covering Saturday Family Gym, a special program'],
        [{ place: 'break' }, 'break', 'kv-mark-break', 'Break', 'On break', 'on break'],
        [{ place: 'planning' }, 'planning', 'kv-mark-break', 'Planning time', 'Planning time', 'planning time'],
        [{ place: 'onShift' }, 'onShift', 'kv-mark-shift', 'On shift', 'On shift, not in a room', 'on shift, in no room'],
        [{ place: 'absent' }, 'absent', 'kv-mark-absent', 'Absent', 'Absent', 'absent'],
        [{ place: 'conflict', roomIds: ['r-1', 'r-2'] }, 'conflict', 'kv-mark-double', 'Double-booked: Twos 2 and Infants 1', 'Double-booked (Twos 2 and Infants 1)', 'double-booked in Twos 2 and Infants 1, counted in neither'],
        [{ place: 'conflict', roomIds: ['r-1', 'r-2', 'r-3'] }, 'conflict', 'kv-mark-double', 'Double-booked: Twos 2, Infants 1 and Threes 1', 'Double-booked (Twos 2, Infants 1 and Threes 1)', 'double-booked in Twos 2, Infants 1 and Threes 1, counted in neither']
    ])('a stretch of the day %j is %s', (where, kind, mark, label, text, said) => {
        expect(whereWords(where, {}, places)).toEqual({ kind, mark, label, text, said });
    });

    test.each([
        // Assign cover's facts (coverOptions' statuses): [status, kind, text]
        ['onShift', 'onShift', 'On shift, not in a room'],
        ['notScheduled', 'notScheduled', 'Not scheduled'],
        ['inThisRoom', 'here', 'Already in this room'],
        ['inRoom', 'room', 'In Twos 2'],
        ['covering', 'cover', 'Covering Twos 2'],
        ['break', 'break', 'On break'],
        ['planning', 'planning', 'Planning time'],
        ['absent', 'absent', 'Absent'],
        ['doubleBooked', 'conflict', 'Double-booked']
    ])('an Assign cover fact %s is the kind %s, said "%s"', (status, kind, text) => {
        const said = whereWords({ status, roomId: 'r-1' }, {}, places);
        expect([said.kind, said.text]).toEqual([kind, text]);
        expect(WHERE_KINDS).toContain(said.kind);
    });

    test('every term is the center\'s, never a room word guessed with "a" (the connector once said "a room" whatever the center called it)', () => {
        const at = (where) => whereWords(where, RENAMED, places);
        expect(at({ status: 'onShift' }).text).toBe('On shift, not in an area');
        expect(at({ place: 'onShift' }).said).toBe('on shift, in no area');
        expect(at({ place: 'break' })).toMatchObject({ label: 'Rest', text: 'On rest', said: 'on rest' });
        expect(at({ place: 'planning' })).toMatchObject({ label: 'Prep time', text: 'Prep time' });
        expect(at({ place: 'absent' })).toMatchObject({ label: 'Out', said: 'out' });
        expect(at({ place: 'room', roomId: 'p-gym', coverId: 'c' })).toMatchObject({ label: 'Filling in Saturday Family Gym', said: 'filling in Saturday Family Gym, an event' });
        expect(at({ status: 'inThisRoom' }).text).toBe('Already in this area');
        expect(whereWords({ status: 'inThisRoom' }, RENAMED, { ...places, here: 'event' }).text).toBe('Already in this event');
    });

    test('the same kinds for a stretch and a fact; anything unknown reads as double-booked; no places given still says something', () => {
        expect([{ place: 'room' }, { place: 'room', covering: true }, { place: 'break' }, { place: 'weird' }, undefined, { status: 'weird' }].map(whereKind)).toEqual(['room', 'cover', 'break', 'conflict', 'conflict', 'conflict']);
        expect(whereWords({ place: 'room', roomId: 'r-9' }, {}).text).toBe('In r-9');
        expect(whereWords({ place: 'conflict' }, {}).label).toBe('Double-booked');
    });

    test('MSG to a teacher: in a sentence or on a list line, as the messages say it', () => {
        const told = (where, sentence) => toTeacher(where, {}, places, sentence);
        expect([true, false].map((s) => told({ place: 'room', roomId: 'r-1' }, s))).toEqual(['in Twos 2', 'Twos 2']);
        expect([true, false].map((s) => told({ place: 'room', roomId: 'r-1', covering: true }, s))).toEqual(['covering Twos 2', 'covering Twos 2']);
        expect([true, false].map((s) => told({ place: 'break' }, s))).toEqual(['on break', 'break']);
        expect([true, false].map((s) => told({ place: 'planning' }, s))).toEqual(['on planning time', 'planning time']);
        expect([true, false].map((s) => told({ place: 'onShift' }, s))).toEqual(['on shift', 'on shift, not placed in a room']);
        expect(told({ place: 'absent' }, true)).toBe('marked absent');
        expect(told({ place: 'conflict', roomIds: ['r-1', 'r-2'] }, true)).toBe('placed in Twos 2 and Infants 1 at once');
        expect(told({ place: 'mystery' }, false)).toBe('mystery');
        expect(toTeacher({ place: 'onShift' }, RENAMED, places, false)).toBe('on shift, not placed in an area');
    });
});

describe('R14 SHOW-101 the cover groups\' headings and fact lines, for the connector and the stand-in list alike', () => {
    test('each group\'s heading in the center\'s words', () => {
        expect(['free', 'away', 'elsewhere', 'off', 'here', 'absent'].map((k) => groupHeading(k, {}))).toEqual([
            'Free then', 'On a break or planning time then', 'In another room then', 'Not scheduled then', 'Already in this room then', 'Absent then'
        ]);
        expect(['away', 'elsewhere', 'here', 'absent'].map((k) => groupHeading(k, RENAMED, 'event'))).toEqual([
            'On a rest or prep time then', 'In another area then', 'Already in this event then', 'Out then'
        ]);
    });

    test('whole facts one per line with times; a partial fit one line, part by part, "free" for on shift', () => {
        const facts = [
            { status: 'onShift', start: '10:45', end: '11:00' },
            { status: 'inRoom', roomId: 'r-3', start: '11:00', end: '11:30' }
        ];
        expect(factLines(facts, false, {}, places)).toEqual(['On shift, not in a room, 10:45 AM to 11:00 AM', 'In Threes 1, 11:00 AM to 11:30 AM']);
        expect(factLines(facts, true, {}, places)).toEqual(['Free 10:45 AM to 11:00 AM, then in Threes 1']);
        const covering = [{ status: 'covering', roomId: 'p-gym', start: '09:00', end: '09:30' }, { status: 'doubleBooked', start: '09:30', end: '10:00' }];
        // A program isn't named as one in a partial fit's line: the row already says where.
        expect(factLines(covering, true, {}, places)).toEqual(['Covering Saturday Family Gym 9:00 AM to 9:30 AM, then double-booked']);
        expect([factLines([], true, {}, places), factLines(undefined, false, {}, places)]).toEqual([[], []]);
    });
});

describe('R44 a meeting, in words', () => {
    test('TEACH-67 SHOW-294 a meeting is named for itself when the caller knows its name, else in the center\'s word', () => {
        const where = { place: 'meeting', meetingId: 'm1' };
        expect(whereWords(where, undefined, { meeting: () => 'Staff meeting' })).toMatchObject({ kind: 'meeting', mark: 'kv-mark-break', label: 'Staff meeting', text: 'In "Staff meeting"', said: 'in "Staff meeting"' });
        expect(whereWords(where, { meeting: 'huddle' })).toMatchObject({ label: 'Huddle', text: 'In a huddle', said: 'in a huddle' });
        expect(whereWords({ status: 'meeting' }, undefined).kind).toBe('meeting');
        expect(toTeacher(where, undefined, { meeting: () => 'Staff meeting' }, true)).toBe('in Staff meeting');
        expect(toTeacher(where, undefined, {}, false)).toBe('a meeting');
    });
});

describe('R44 the away group with someone in a meeting', () => {
    test('R44 SHOW-294 the away heading names a meeting only when someone in the group is in one', () => {
        expect(groupHeading('away', undefined)).toBe('On a break or planning time then');
        expect(groupHeading('away', undefined, undefined, true)).toBe('On a break, planning time or in a meeting then');
    });
});

describe('SHOW-820 a time someone can\'t be here is said as not available, and never why', () => {
    test('SHOW-820 the same two words for a stretch and a fact, quiet, whatever the center calls an absence', () => {
        expect(whereWords({ place: 'notHere' }, RENAMED, places)).toEqual({ kind: 'notHere', mark: 'kv-mark-away', label: 'Not available', text: 'Not available', said: 'not available' });
        expect(whereWords({ status: 'notHere' }, RENAMED, places).text).toBe('Not available');
        expect(WHERE_KINDS).toContain('notHere');
        expect(absentText([{ status: 'notHere' }], RENAMED)).toBe("Not available then, so this won't count");
    });

    test('SHOW-820 planned then, it says the times and the room it doesn\'t count in, and no more', () => {
        const at = (roomIds) => plannedAwayText({ teacherId: 't', roomIds, coverIds: [], start: '13:00', end: '16:00' }, places.name);
        expect(at(['r-1'])).toBe("Not available 1:00 PM to 4:00 PM, so their time in Twos 2 then doesn't count.");
        expect(at([])).not.toContain('(no name)');
    });
});
