import { planChange, canMove, currentBlocks, startedBefore, blockWhat, kindLabel, moveForm, planNotReturning } from 'c/kvellUsualSchedule';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Every name here is invented (core/preview/testCenters). Today is Monday 7 December 2026.
const YESTERDAY = '2026-12-06';
const LATER = '2026-12-14';

/** Ana's usual week: Toddlers Monday morning with a break, Pre-K Tuesday afternoon, one not started yet, one already ended. */
function center(extra = []) {
    return smallCenter({
        usualBlocks: [
            { id: 'm1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00' },
            { id: 'm2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '10:00', end: '10:15' },
            { id: 'm3', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 2, start: '13:00', end: '17:00', effectiveUntil: '2027-06-30' },
            { id: 'f1', teacherId: 't-ana', kind: 'planning', weekday: 3, start: '13:00', end: '14:00', effectiveFrom: LATER },
            { id: 'old', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 4, start: '08:00', end: '12:00', effectiveUntil: '2026-11-30' },
            ...extra
        ]
    });
}
const save = (record) => ({ type: 'saveRecord', kind: 'usualBlock', record });
const ended = (id) => save({ id, effectiveUntil: YESTERDAY });
const plan = (intent, data = center()) => planChange(data, MONDAY, intent);
const form = (block) => ({ action: 'save', teacherId: 't-ana', block: { kind: 'room', roomId: 'r-tod', weekday: '2', start: '08:00', end: '12:00', ...block } });

describe('TEACH-8 a block form refused in words, by field', () => {
    test.each([
        ['no day', { weekday: '9' }, { weekday: 'Choose a day.' }],
        ['a kind Kvell does not know', { kind: 'party' }, { kind: 'Choose what this block is.' }],
        ['a room block with no room', { roomId: '' }, { roomId: 'Choose the room.' }],
        ['a missing time', { end: '' }, { times: 'Give a start and an end time.' }],
        ['an unreadable time', { start: 'soon' }, { times: 'Write the times such as 7:30 AM or 2:15 PM.' }],
        ['a time off the 5-minute marks', { start: '08:03' }, { times: 'Use times on 5-minute marks, such as 7:30 or 7:35.' }],
        // FILE-4: "24:00" typed as an end is no time Salesforce keeps, nor one a Kvell file takes.
        ['24:00 typed as the end (SETUP-77 FILE-4)', { end: '24:00' }, { times: 'Write the times such as 7:30 AM or 2:15 PM.' }],
        ['an end not after the start', { end: '08:00' }, { times: 'The end time must be after the start time.' }],
        ['several at once, the first said', { weekday: '0', roomId: '' }, { weekday: 'Choose a day.', roomId: 'Choose the room.' }]
    ])('TEACH-8 %s', (_, block, errors) => {
        expect(plan(form(block))).toEqual({ ok: false, why: Object.values(errors)[0], errors });
    });

    test('TEACH-8 the center\'s word for a room; a block that is not a room block carries no room', () => {
        const data = { ...center(), words: { room: 'class' } };
        expect(plan(form({ roomId: '' }), data).errors.roomId).toBe('Choose the class.');
        expect(plan(form({ kind: 'break', roomId: 'r-tod' })).change.record.roomId).toBeNull();
    });
});

describe('TEACH-9 a block form saved: one change and its words', () => {
    test.each([
        ['a new block starts today', form({}), {
            change: save({ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00', effectiveFrom: MONDAY }),
            said: 'Adding to Tuesday.', failed: "The new block wasn't added"
        }],
        ['one already in use ends yesterday and a new one starts today, the new one first, keeping its end date', form({ id: 'm3', roomId: 'r-tod' }), {
            change: { type: 'saveRecords', changes: [save({ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00', effectiveFrom: MONDAY, effectiveUntil: '2027-06-30' }), ended('m3')] },
            said: 'Changing it from today on.', failed: "Your change to the block wasn't saved"
        }],
        ['one not started yet is changed in place', form({ id: 'f1', kind: 'planning', roomId: '', weekday: '3', start: '13:00', end: '14:30' }), {
            change: save({ id: 'f1', kind: 'planning', roomId: null, weekday: 3, start: '13:00', end: '14:30' }),
            said: 'Changing it.', failed: "Your change to the block wasn't saved"
        }]
    ])('TEACH-9 %s', (_, intent, expected) => {
        const { block } = intent;
        const lands = { kind: block.kind, roomId: block.kind === 'room' ? block.roomId : null, weekday: Number(block.weekday), start: block.start, end: block.end };
        expect(plan(intent)).toEqual({ ok: true, lands, ...expected });
    });

    test('TEACH-9 saved unchanged, nothing is sent', () => {
        expect(plan(form({ id: 'm1', weekday: '1' }))).toEqual({ ok: true, change: null, said: 'Nothing changed.' });
    });

    test.each([
        ['one already in use ends yesterday', 'm1', ended('m1'), 'Removing it from today on.'],
        ['one not started yet is removed', 'f1', { type: 'removeRecord', kind: 'usualBlock', id: 'f1' }, 'Removing it.']
    ])('TEACH-9 removed: %s', (_, blockId, change, said) => {
        expect(plan({ action: 'remove', blockId })).toEqual({ ok: true, change, said });
    });

    test('TEACH-9 startedBefore: a block with no start, or one before today, already applied', () => {
        expect([startedBefore({}, MONDAY), startedBefore({ effectiveFrom: YESTERDAY }, MONDAY), startedBefore({ effectiveFrom: MONDAY }, MONDAY)]).toEqual([true, true, false]);
    });
});

describe('TEACH-41 a move or copy refused in words, nothing to send', () => {
    test.each([
        ['a day the center is closed', 'move', 'm1', { weekday: 6, start: '08:00', end: '12:00' }, { weekday: 'The center is closed on Saturday.' }],
        ['no day', 'move', 'm1', { weekday: 0, start: '08:00', end: '12:00' }, { weekday: 'Choose a day.' }],
        ['a time TEACH-8 refuses', 'copy', 'm1', { weekday: 2, start: '08:00', end: '07:00' }, { times: 'The end time must be after the start time.' }],
        ['outside the center\'s usual hours', 'move', 'm1', { weekday: 2, start: '06:00', end: '12:00' },
            { times: "That's outside the center's hours, 7:00 AM to 6:00 PM." }],
        ['over another of the same layer', 'copy', 'm1', { weekday: 2, start: '12:00', end: '14:00' }, { times: 'That overlaps Pre-K, 1:00 PM to 5:00 PM, on Tuesday.' }],
        ['a copy over the block itself', 'copy', 'm1', { weekday: 1, start: '09:00', end: '13:00' }, { times: 'That overlaps Toddlers, 8:00 AM to 12:00 PM, on Monday.' }]
    ])('TEACH-41 %s', (_, action, blockId, to, errors) => {
        expect(plan({ action, blockId, to })).toEqual({ ok: false, why: Object.values(errors)[0], errors });
    });

    test.each([
        ['a break over a room block', 'm2', { weekday: 2, start: '14:00', end: '14:15' }],
        ['a move over its own old place', 'm1', { weekday: 1, start: '09:00', end: '13:00' }],
        ['over a block that already ended', 'm1', { weekday: 4, start: '08:00', end: '12:00' }]
    ])('TEACH-41 allowed: %s', (_, blockId, to) => {
        expect(plan({ action: 'move', blockId, to }).ok).toBe(true);
    });
});

describe('TEACH-42 a move or copy: one change by TEACH-9\'s rules, and its words', () => {
    const toddlers = { teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00' };
    test.each([
        ['a move of a block in use ends it yesterday and starts the new one today, new first', 'move', 'm1',
            { type: 'saveRecords', changes: [save({ ...toddlers, effectiveFrom: MONDAY }), ended('m1')] }, 'Toddlers to Tuesday, 8:00 AM to 12:00 PM, from today on'],
        ['a block not started yet moves in place', 'move', 'f1',
            save({ id: 'f1', weekday: 2, start: '08:00', end: '12:00' }), 'Planning time to Tuesday, 8:00 AM to 12:00 PM'],
        ['a copy is a new block from today', 'copy', 'm1', save({ ...toddlers, effectiveFrom: MONDAY }), 'Toddlers to Tuesday, 8:00 AM to 12:00 PM, from today on'],
        ['a copy of one not started yet starts when it does', 'copy', 'f1',
            save({ teacherId: 't-ana', kind: 'planning', roomId: null, weekday: 2, start: '08:00', end: '12:00', effectiveFrom: LATER }), 'Planning time to Tuesday, 8:00 AM to 12:00 PM, from Dec 14']
    ])('TEACH-42 %s', (_, action, blockId, change, place) => {
        const result = plan({ action, blockId, to: { weekday: '2', start: '08:00', end: '12:00' } });
        const [doing, not] = action === 'copy' ? ['Copying', 'copied'] : ['Moving', 'moved'];
        const what = place.split(' to ')[0];
        expect(result).toEqual({
            ok: true, change, said: `${doing} ${place}.`, failed: `${what} wasn't ${not}`,
            lands: { kind: blockId === 'm1' ? 'room' : 'planning', roomId: blockId === 'm1' ? 'r-tod' : null, weekday: 2, start: '08:00', end: '12:00' }
        });
    });

    test('TEACH-42 a copy keeps its end date; a move to where it already is sends nothing', () => {
        expect(plan({ action: 'copy', blockId: 'm3', to: { weekday: 3, start: '08:00', end: '12:00' } }).change.record.effectiveUntil).toBe('2027-06-30');
        expect(plan({ action: 'move', blockId: 'm3', to: { weekday: 2, start: '13:00', end: '17:00' } })).toEqual({ ok: true, change: null, said: 'Nothing changed.' });
    });
});

describe('TEACH-11 copying the first open weekday to the others', () => {
    test('TEACH-11 one change: every copy first, then the other days\' blocks taken off', () => {
        const result = plan({ action: 'copyFirstDay', teacherId: 't-ana' });
        const copy = (b, weekday) => save({ teacherId: 't-ana', kind: b.kind, roomId: b.roomId ?? null, weekday, start: b.start, end: b.end, effectiveFrom: MONDAY });
        const monday = center().usualBlocks.slice(0, 2);
        expect(result).toEqual({
            ok: true,
            source: 1,
            targets: [2, 3, 4, 5],
            said: 'Copying Monday to the other weekdays from today on.',
            change: { type: 'saveRecords', changes: [
                ...[2, 3, 4, 5].flatMap((d) => monday.map((b) => copy(b, d))),
                ended('m3'),
                { type: 'removeRecord', kind: 'usualBlock', id: 'f1' }
            ] }
        });
    });

    test.each([
        ['no block on the first day', [], 'Add a block to Monday first.'],
        ['a block that needs fixing', [{ id: 'x', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:03', end: '09:00' }],
            'Monday has a block that needs fixing first: Use times on 5-minute marks, such as 7:30 or 7:35.'],
        ['a block in an inactive room', [{ id: 'x', teacherId: 't-ana', kind: 'room', roomId: 'r-shut', weekday: 1, start: '08:00', end: '09:00' }],
            "Shut room is inactive. Please change Monday's block first."],
        ['a block whose room is not on the list', [{ id: 'x', teacherId: 't-ana', kind: 'room', roomId: 'r-gone', weekday: 1, start: '08:00', end: '09:00' }],
            'Monday has a block with a missing room. Please change it first.']
    ])('TEACH-11 refused, nothing sent: %s', (_, monday, why) => {
        const data = smallCenter({ usualBlocks: monday });
        data.rooms = [...data.rooms, { id: 'r-shut', name: 'Shut room', active: false, childCount: 0, ageGroupIds: ['tod'] }];
        expect(planChange(data, MONDAY, { action: 'copyFirstDay', teacherId: 't-ana' })).toEqual({ ok: false, why, errors: {}, source: 1, targets: [2, 3, 4, 5] });
    });
});

describe('TEACH-40 what can be moved, and how a block is named', () => {
    test('TEACH-40 only a block still on the schedule, of a known kind, on a weekday, with readable times', () => {
        const blocks = center().usualBlocks;
        expect(blocks.map((b) => canMove(b, MONDAY))).toEqual([true, true, true, true, false]);
        expect([
            canMove({ kind: 'room', weekday: 1, start: '9:00', end: '10:00' }, MONDAY),
            canMove({ kind: 'party', weekday: 1, start: '09:00', end: '10:00' }, MONDAY),
            canMove({ kind: 'break', weekday: 8, start: '09:00', end: '10:00' }, MONDAY)
        ]).toEqual([false, false, false]);
        expect(currentBlocks(center(), 't-ana', MONDAY).map((b) => b.id)).toEqual(['m1', 'm2', 'm3', 'f1']);
    });

    test('TEACH-43 blocks named in the center\'s words; the Move… and Copy… form', () => {
        const data = { ...center(), words: { room: 'class', planning: 'prep time' } };
        expect([blockWhat({ kind: 'room', roomId: 'r-pre' }, data), blockWhat({ kind: 'room' }, data), blockWhat({ kind: 'planning' }, data), blockWhat({ kind: 'room', roomId: 'gone' }, data)])
            .toEqual(['Pre-K', 'No class chosen', 'Prep time', '(no name)']);
        expect([kindLabel('onShift'), kindLabel('party'), kindLabel(undefined)]).toEqual(['On shift', 'party', 'No kind']);
        const moving = moveForm({ kind: 'room', roomId: 'r-tod', weekday: 6, mode: 'move' }, data, [1, 2]);
        expect([moving.title, moving.saveLabel, moving.weekdays.map((d) => `${d.label}${d.selected ? '*' : ''}`)]).toEqual(['Move Toddlers', 'Move the block', ['Monday', 'Tuesday', 'Saturday*']]);
        expect(moveForm({ kind: 'break', weekday: 1, mode: 'copy' }, data, [1]).saveLabel).toBe('Copy the block');
    });

    test('an intent Kvell does not know is a mistake in the screen, not a refusal', () => {
        expect(() => plan({ action: 'shuffle' })).toThrow('Unknown usual-schedule action: shuffle');
    });
});

describe('TEACH-58 a usual week changed for a new school year takes effect from its first day (D153)', () => {
    const FIRST = '2027-01-04';
    const inNewYear = (intent, data = center()) => planChange(data, FIRST, intent, MONDAY);

    test('TEACH-58 a change to a block in use ends it the day before the first day and starts the new one on it, said with that day', () => {
        const out = inNewYear(form({ id: 'm1', roomId: 'r-pre', weekday: '1' }));
        expect(out.said).toBe('Changing it from Jan 4.');
        expect(out.change.changes).toEqual([
            save({ teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '08:00', end: '12:00', effectiveFrom: FIRST }),
            save({ id: 'm1', effectiveUntil: '2027-01-03' })
        ]);
        // A new block starts on the first day; a block ending before it isn't on the week then.
        expect(inNewYear(form({})).change).toEqual(save({ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00', effectiveFrom: FIRST }));
        expect(currentBlocks(center(), 't-ana', FIRST).map((b) => b.id)).toEqual(['m1', 'm2', 'm3', 'f1']);
    });

    test('TEACH-58 Remove, Move and Copy the first day say the first day, not today', () => {
        expect(inNewYear({ action: 'remove', blockId: 'm1' })).toEqual({ ok: true, change: save({ id: 'm1', effectiveUntil: '2027-01-03' }), said: 'Removing it from Jan 4.' });
        expect(inNewYear({ action: 'move', blockId: 'm1', to: { weekday: 3, start: '08:00', end: '12:00' } }).said).toBe('Moving Toddlers to Wednesday, 8:00 AM to 12:00 PM, from Jan 4.');
        expect(inNewYear({ action: 'copyFirstDay', teacherId: 't-ana' }).said).toBe('Copying Monday to the other weekdays from Jan 4.');
        // Without a new school year, the words are today's as always.
        expect(plan({ action: 'remove', blockId: 'm1' }).said).toBe('Removing it from today on.');
    });
});

describe('SETUP-110 who isn\'t returning for a new school year (D153)', () => {
    const FIRST = '2027-01-04';

    test('SETUP-110 for a later first day: each one\'s blocks then end the day before it (or are removed), and they are inactive from it; nobody is deleted', () => {
        const out = planNotReturning(center(), MONDAY, FIRST, ['t-ana']);
        expect(out).toEqual({
            ok: true,
            inactiveNow: false,
            said: 'Saving 1 teacher not returning from Jan 4.',
            changed: ['t-ana'],
            unchanged: [],
            covers: [],
            coversTo: '2027-02-04',
            change: {
                type: 'saveRecords',
                how: 'notReturning',
                startDate: FIRST,
                teacherIds: ['t-ana'],
                changes: [
                    save({ id: 'm1', effectiveUntil: '2027-01-03' }),
                    save({ id: 'm2', effectiveUntil: '2027-01-03' }),
                    save({ id: 'm3', effectiveUntil: '2027-01-03' }),
                    save({ id: 'f1', effectiveUntil: '2027-01-03' }),
                    { type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', inactiveFrom: FIRST } }
                ]
            }
        });
        const later = planNotReturning(center([{ id: 'n1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 5, start: '08:00', end: '12:00', effectiveFrom: '2027-02-01' }]), MONDAY, FIRST, ['t-ana']);
        expect(later.change.changes.at(-2)).toEqual({ type: 'removeRecord', kind: 'usualBlock', id: 'n1' });
        expect(later.change.changes.filter((c) => c.kind === 'teacher').map((c) => c.record)).toEqual([{ id: 't-ana', inactiveFrom: FIRST }]);
    });

    test('SETUP-110 one with nothing left to change is left out; covers from the first day on are counted, not changed', () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: FIRST } : t));
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ben');
        data.covers = [
            { id: 'c0', teacherId: 't-ana', roomId: 'r-tod', date: '2027-01-03', start: '08:00', end: '09:00' },
            { id: 'c1', teacherId: 't-ana', roomId: 'r-tod', date: FIRST, start: '08:00', end: '09:00' }
        ];
        const out = planNotReturning(data, MONDAY, FIRST, ['t-ana', 't-ben']);
        expect([out.changed, out.unchanged, out.covers, out.change.teacherIds]).toEqual([['t-ana'], ['t-ben'], [{ teacherId: 't-ana', count: 1 }], ['t-ana']]);
        expect(out.change.changes.some((c) => c.type === 'removeRecord' && c.kind === 'cover')).toBe(false);
        expect(planNotReturning(data, MONDAY, FIRST, ['t-ben'])).toEqual({
            ok: false,
            why: 'Nothing needed changing: Ben Sample is already on no usual schedule and inactive from Jan 4.',
            unchanged: ['t-ben']
        });
    });

    test('SETUP-110 for a first day that is today: their blocks end yesterday and they are made inactive now', () => {
        const out = planNotReturning(center(), MONDAY, MONDAY, ['t-ana', 't-ben']);
        expect(out.inactiveNow).toBe(true);
        expect(out.said).toBe('Making 2 teachers inactive from today.');
        expect(out.change.changes.filter((c) => c.kind === 'teacher')).toEqual([
            { type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', active: false } },
            { type: 'saveRecord', kind: 'teacher', record: { id: 't-ben', active: false } }
        ]);
        expect(out.change.changes.filter((c) => c.kind === 'usualBlock').map((c) => c.record?.id ?? c.id)).toEqual(['m1', 'm2', 'm3', 'f1']);
    });

    test('SETUP-110 DATA-68 one whose first day is that day or later never starts: made inactive, not given an inactive day before their first; one already started by then stops as anyone does', () => {
        const stopOf = (firstDay) => {
            const data = center();
            data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, firstDay } : t));
            return planNotReturning(data, MONDAY, FIRST, ['t-ana', 't-ben']).change.changes.filter((c) => c.kind === 'teacher').map((c) => c.record);
        };
        const ana = { id: 't-ana', inactiveFrom: FIRST };
        expect(stopOf('2027-02-01')).toEqual([ana, { id: 't-ben', active: false }]);
        expect(stopOf(FIRST)).toEqual([ana, { id: 't-ben', active: false }]);
        expect(stopOf('2026-12-14')).toEqual([ana, { id: 't-ben', inactiveFrom: FIRST }]);
    });

    test('SETUP-110 nobody ticked, or only someone inactive or unknown, sends nothing and says why', () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t));
        expect(planNotReturning(data, MONDAY, FIRST, [])).toEqual({ ok: false, why: "Tick each teacher who isn't returning first.", unchanged: [] });
        expect(planNotReturning(data, MONDAY, FIRST, ['t-ben', 'nobody']).ok).toBe(false);
    });
});

describe('SETUP-110 R44 who isn\'t returning, and their meetings', () => {
    test('SETUP-110 R44 their meetings from the first day on end with their usual week; one not yet held is removed; another person\'s stays', () => {
        const FIRST = '2027-01-04';
        const meetings = [
            { id: 'mw', teacherId: 't-ana', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' },
            { id: 'md', teacherId: 't-ana', name: 'Training', key: 'k2', repeats: 'dates', dates: ['2027-01-06'], start: '10:00', end: '11:00' },
            { id: 'mp', teacherId: 't-ana', name: 'Past', key: 'k3', repeats: 'dates', dates: ['2026-12-01'], start: '10:00', end: '11:00' },
            { id: 'mb', teacherId: 't-ben', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' }
        ];
        const data = { ...center(), meetings };
        const out = planNotReturning(data, MONDAY, FIRST, ['t-ana']);
        const mine = out.change.changes.filter((c) => c.kind === 'meeting');
        expect(mine).toEqual([
            { type: 'saveRecord', kind: 'meeting', record: { id: 'mw', effectiveUntil: '2027-01-03' } },
            { type: 'removeRecord', kind: 'meeting', id: 'md' }
        ]);
    });
});

describe('TEACH-68 TEACH-69 R45 blocks in some weeks of the center\'s cycle (D197)', () => {
    // A center whose schedules repeat over 2 weeks; Ana's Monday Toddlers block is in week 1 only, her break every week,
    // a Pre-K block of hers in week 2 only (not started yet), and Wednesday planning in both weeks named.
    const cycled = (extra = []) => {
        const data = center([
            { id: 'w2', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '13:00', end: '17:00', weeks: [2], effectiveFrom: LATER },
            ...extra
        ]);
        data.usualBlocks = data.usualBlocks.map((b) => (b.id === 'm1' ? { ...b, weeks: [1] } : b));
        data.center = { ...data.center, cycleWeeks: 2 };
        return data;
    };

    test('TEACH-68 a block form\'s weeks: at least one, each a week of the cycle; saved with the block', () => {
        expect(plan(form({ weeks: 'none' }), cycled())).toEqual({ ok: false, why: 'Tick at least one week.', errors: { weeks: 'Tick at least one week.' } });
        expect(plan(form({ weeks: [1, 3] }), cycled()).errors).toEqual({ weeks: 'Weeks go from 1 to 2.' });
        const added = plan(form({ weeks: '2' }), cycled());
        expect(added.change).toEqual(save({ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00', weeks: [2], effectiveFrom: MONDAY }));
        // A center that repeats every week reads no weeks, and refuses none.
        expect(plan(form({ weeks: [1, 3] })).ok).toBe(true);
    });

    test('TEACH-68 TEACH-9 a block in use, changed to every week, ends yesterday and starts again today with its weeks cleared', () => {
        const changed = plan(form({ id: 'm1', weekday: '1', weeks: '' }), cycled());
        expect(changed.change).toEqual({ type: 'saveRecords', changes: [
            save({ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00', effectiveFrom: MONDAY }),
            ended('m1')
        ] });
        // The same weeks again: nothing changed.
        expect(plan(form({ id: 'm1', weekday: '1', weeks: [1] }), cycled())).toEqual({ ok: true, change: null, said: 'Nothing changed.' });
        // One not started yet is changed in place, its weeks cleared.
        expect(plan(form({ id: 'w2', weekday: '1', roomId: 'r-pre', start: '13:00', end: '17:00', weeks: '' }), cycled()).change)
            .toEqual(save({ id: 'w2', weeks: [], kind: 'room', roomId: 'r-pre', weekday: 1, start: '13:00', end: '17:00' }));
    });

    test('TEACH-68 Move… keeps a block\'s weeks, and a block in another week never clashes', () => {
        // Moving the week 2 block over Monday morning: Toddlers there is week 1 only, so no clash.
        const moved = plan({ action: 'move', blockId: 'w2', to: { weekday: 1, start: '08:00', end: '12:00' } }, cycled());
        expect(moved.ok).toBe(true);
        expect(moved.lands).toMatchObject({ weeks: [2] });
        // In the same week it clashes.
        const clash = plan({ action: 'move', blockId: 'w2', to: { weekday: 1, start: '08:00', end: '12:00' } }, cycled([{ id: 'x2', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '09:00', end: '10:00', weeks: [2] }]));
        expect(clash.ok).toBe(false);
    });

    test('TEACH-69 copy week 1 to the other weeks: a block in week 1 becomes every week, one only in other weeks is taken off, every-week blocks stay', () => {
        const copied = plan({ action: 'copyWeek', teacherId: 't-ana', week: 1 }, cycled());
        expect(copied).toEqual({ ok: true, said: 'Copying week 1 to the other weeks from today on.', change: { type: 'saveRecords', changes: [
            save({ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00', weeks: [], effectiveFrom: MONDAY }),
            ended('m1'),
            { type: 'removeRecord', kind: 'usualBlock', id: 'w2' }
        ] } });
        // Copying week 2: the week 1 block is taken off (ended yesterday) and the week 2 one, not started yet, made every week in place.
        expect(plan({ action: 'copyWeek', teacherId: 't-ana', week: 2 }, cycled()).change.changes).toEqual([ended('m1'), save({ id: 'w2', weeks: [] })]);
        // A block naming every week of the cycle is already every week's: nothing to send.
        const named = { ...center(), center: { ...center().center, cycleWeeks: 2 } };
        named.usualBlocks = named.usualBlocks.map((b) => (b.id === 'm1' ? { ...b, weeks: [1, 2] } : b));
        expect(plan({ action: 'copyWeek', teacherId: 't-ana', week: 1 }, named)).toEqual({ ok: true, change: null, said: 'Nothing changed.' });
        // Nothing in some weeks only: nothing to send.
        expect(plan({ action: 'copyWeek', teacherId: 't-ana', week: 1 }, { ...center(), center: { ...center().center, cycleWeeks: 2 } })).toEqual({ ok: true, change: null, said: 'Nothing changed.' });
        // A week the cycle doesn't have, or a center that repeats every week: refused.
        expect(plan({ action: 'copyWeek', teacherId: 't-ana', week: 3 }, cycled()).ok).toBe(false);
        expect(plan({ action: 'copyWeek', teacherId: 't-ana', week: 1 }).ok).toBe(false);
    });

    test('TEACH-68 copying Monday to the other weekdays keeps each block\'s weeks', () => {
        const copied = plan({ action: 'copyFirstDay', teacherId: 't-ana' }, cycled());
        const made = copied.change.changes.filter((c) => c.type === 'saveRecord' && !c.record.id && c.record.weekday === 2);
        expect(made.map((c) => [c.record.kind, c.record.weeks])).toEqual([['room', [1]], ['break', undefined], ['room', [2]]]);
    });
});
