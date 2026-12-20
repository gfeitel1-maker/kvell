import { draftsFor, touchedBy, channelFor, dayOf, compose, sameDay, parseDay, emailProblem, USUAL_DAYS } from 'c/kvellMessages';
import { clock, longDate } from 'c/kvellDateTime';
import { smallCenter, MONDAY, TUESDAY, NEXT_MONDAY } from 'kvell-test/testCenters';

// Every name is invented. smallCenter: Ana and Ben in Toddlers, Cara a float on shift, Dov in Pre-K, Mondays 7:00 to 6:00.
const SUNDAY = '2026-12-06';
const center = (overrides = {}) => {
    const data = smallCenter(overrides);
    return {
        ...data,
        center: { ...data.center, name: 'Sample Center', channels: ['email', 'copy'], defaultChannel: 'email' },
        teachers: data.teachers.map((t) => ({ ...t, email: t.id === 't-ben' ? undefined : `${t.id}@example.invalid` })),
        messages: []
    };
};
const cover = { id: 'v1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' };
const withCover = (data, c = cover) => ({ ...data, covers: [...data.covers, c] });
const records = (out) => out.map((d) => d.record);

describe('R18 MSG-1 a saved change that moves a teacher drafts a message; nothing is sent', () => {
    test('a cover added drafts one new message to its teacher, by their channel, with the day before kept', () => {
        const before = center();
        const after = withCover(before);
        const out = draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY });
        expect(out.map((d) => d.kind)).toEqual(['message']);
        const [m] = records(out);
        expect(m).toMatchObject({ teacherId: 't-cara', date: MONDAY, status: 'draft', kind: 'new', channel: 'email', edited: false, changedSinceEdit: false });
        expect(m.id).toBeUndefined();
        expect(parseDay(m.before)).toEqual([{ place: 'onShift', start: '07:00', end: '18:00' }]);
        expect(m.body).toBe(m.kvellText);
        expect(m.subject).toBe('A change to your day on Mon, Dec 7');
        expect(Object.keys(m)).not.toContain('sentAt');
    });

    test('what didn\'t save is not told: records the same before and after draft nothing', () => {
        const before = center();
        expect(draftsFor({ before, after: before, change: { type: 'addCover', cover }, today: SUNDAY })).toEqual([]);
    });

    test('a date before today, or one either set of records doesn\'t hold, drafts nothing; missing input drafts nothing', () => {
        const before = center();
        const after = withCover(before);
        expect(draftsFor({ before, after, change: { type: 'addCover', cover }, today: TUESDAY })).toEqual([]);
        expect(draftsFor({ before: { ...before, range: { from: TUESDAY, to: NEXT_MONDAY } }, after, change: { type: 'addCover', cover }, today: SUNDAY })).toEqual([]);
        expect(draftsFor({ before, after: undefined, change: { type: 'addCover', cover }, today: SUNDAY })).toEqual([]);
        expect(draftsFor({ before, after, change: { type: 'addCover', cover } })).toEqual([]);
    });

    test('a teacher no longer on the list is skipped', () => {
        const before = center();
        const after = { ...withCover(before), teachers: before.teachers.filter((t) => t.id !== 't-cara') };
        expect(draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY })).toEqual([]);
    });
});

describe('MSG-2 what may move a teacher, and what never does', () => {
    test('covers added, changed and removed, before and after the change', () => {
        const before = withCover(center());
        expect(touchedBy({ type: 'removeRecord', kind: 'cover', id: 'v1' }, before, SUNDAY)).toEqual([{ teacherId: 't-cara', date: MONDAY }]);
        expect(touchedBy({ type: 'saveRecord', kind: 'cover', record: { id: 'v1', teacherId: 't-ana', date: TUESDAY } }, before, SUNDAY)).toEqual([
            { teacherId: 't-cara', date: MONDAY }, { teacherId: 't-ana', date: TUESDAY }
        ]);
        expect(touchedBy({ type: 'saveRecord', kind: 'cover', record: { teacherId: 't-dov', date: MONDAY } }, before, SUNDAY)).toEqual([{ teacherId: 't-dov', date: MONDAY }]);
    });

    test('a special day moves anyone on its date, old and new; several changes add up', () => {
        const before = { ...center(), center: { ...center().center, specialDays: [{ id: 's1', date: MONDAY, closed: true }] } };
        expect(touchedBy({ type: 'saveRecord', kind: 'specialDay', record: { id: 's1', date: TUESDAY } }, before, SUNDAY)).toEqual([
            { teacherId: null, date: MONDAY }, { teacherId: null, date: TUESDAY }
        ]);
        expect(touchedBy({ type: 'saveRecords', changes: [{ type: 'removeRecord', kind: 'specialDay', id: 's1' }, { type: 'addCover', cover }] }, before, SUNDAY)).toEqual([
            { teacherId: null, date: MONDAY }, { teacherId: 't-cara', date: MONDAY }
        ]);
    });

    test('child counts, absences, requests, teachers\' details, the center and messages move nobody', () => {
        const before = center();
        for (const change of [
            { type: 'saveRecord', kind: 'room', record: { id: 'r-tod', childCount: 20 } },
            { type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: MONDAY } },
            { type: 'saveRecord', kind: 'request', record: { id: 'q1', status: 'accepted' } },
            { type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', email: 'x@example.invalid' } },
            { type: 'saveRecord', kind: 'center', record: { openTime: '08:00' } },
            { type: 'saveRecord', kind: 'message', record: { id: 'm1', body: 'Hi' } },
            { type: 'sendMessages', ids: ['m1'] },
            { type: 'saveRecords' },
            undefined
        ]) expect(touchedBy(change, before, SUNDAY)).toEqual([]);
        const busier = { ...before, rooms: before.rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount: 20 } : r)) };
        expect(draftsFor({ before, after: busier, change: { type: 'saveRecord', kind: 'room', record: { id: 'r-tod', childCount: 20 } }, today: SUNDAY })).toEqual([]);
    });

    test('a special day that closes the center drafts for everyone working that day, saying it is closed', () => {
        const before = center();
        const after = { ...before, center: { ...before.center, specialDays: [{ id: 's1', date: MONDAY, closed: true }] } };
        const out = records(draftsFor({ before, after, change: { type: 'saveRecord', kind: 'specialDay', record: { date: MONDAY, closed: true } }, today: SUNDAY }));
        expect(out.map((m) => m.teacherId)).toEqual(['t-ana', 't-ben', 't-cara', 't-dov']);
        expect(out[0].body).toContain('The center is closed that day.');
    });

    test('SETUP-191 a drafted message names the center by its own word for itself, and still signs with its name', () => {
        const before = { ...center(), words: { center: 'co-op' } };
        const after = { ...before, center: { ...before.center, specialDays: [{ id: 's1', date: MONDAY, closed: true }] } };
        const out = records(draftsFor({ before, after, change: { type: 'saveRecord', kind: 'specialDay', record: { date: MONDAY, closed: true } }, today: SUNDAY }));
        expect(out[0].body).toContain('The co-op is closed that day.');
        expect(out[0].body).not.toContain('center');
    });
});

describe('MSG-3 a usual-schedule change is told for the next 7 days', () => {
    test('each matching weekday from today through 6 days on, for the block before and after', () => {
        const before = center();
        expect(USUAL_DAYS).toBe(7);
        expect(touchedBy({ type: 'saveRecord', kind: 'usualBlock', record: { id: 'b1', weekday: 2 } }, before, SUNDAY)).toEqual([
            { teacherId: 't-ana', date: MONDAY }, { teacherId: 't-ana', date: TUESDAY }
        ]);
        expect(touchedBy({ type: 'removeRecord', kind: 'usualBlock', id: 'b1' }, before, MONDAY)).toEqual([{ teacherId: 't-ana', date: MONDAY }]);
        expect(touchedBy({ type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', weekday: 1, kind: 'break' } }, before, TUESDAY)).toEqual([{ teacherId: 't-ana', date: NEXT_MONDAY }]);
        expect(touchedBy({ type: 'saveRecord', kind: 'usualBlock', record: { weekday: 1 } }, before, TUESDAY)).toEqual([]);
    });

    test('a break added to a usual Monday drafts one message about the coming Monday', () => {
        const before = center();
        const block = { id: 'b9', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30' };
        const after = { ...before, usualBlocks: [...before.usualBlocks, block] };
        const out = records(draftsFor({ before, after, change: { type: 'saveRecord', kind: 'usualBlock', record: block }, today: SUNDAY }));
        expect(out.map((m) => [m.teacherId, m.date])).toEqual([['t-ana', MONDAY]]);
        expect(out[0].body).toContain('- 12:00 PM to 12:30 PM: now on break, instead of in Toddlers');
    });
});

describe('MSG-4 R19 the channel a new message goes by', () => {
    const c = { channels: ['email', 'copy'], defaultChannel: 'email' };
    test('the teacher\'s own when set up, else the default, else Copy; email needs an address', () => {
        expect(channelFor({ preferredChannel: 'copy', email: 'a@example.invalid' }, c)).toBe('copy');
        expect(channelFor({ email: 'a@example.invalid' }, c)).toBe('email');
        expect(channelFor({ preferredChannel: 'teams', email: 'a@example.invalid' }, { ...c, channels: ['email', 'copy', 'teams'] })).toBe('email');
        expect(channelFor({ email: ' ' }, c)).toBe('copy');
        expect(channelFor({ email: 'a@example.invalid' }, { channels: ['copy'], defaultChannel: 'email' })).toBe('copy');
        expect(channelFor(undefined, undefined)).toBe('copy');
    });

    test('a teacher with no address gets a Copy draft', () => {
        const before = center();
        const c2 = { ...cover, teacherId: 't-ben', roomId: 'r-pre' };
        const out = records(draftsFor({ before, after: withCover(before, c2), change: { type: 'addCover', cover: c2 }, today: SUNDAY }));
        expect(out[0].channel).toBe('copy');
    });
});

describe('MSG-5 one unsent message per teacher and date', () => {
    const first = () => {
        const before = center();
        const after = withCover(before);
        const [m] = records(draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY }));
        return { after: { ...after, messages: [{ ...m, id: 'm1' }] }, m };
    };

    test('a further change changes the draft\'s text, keeping the day it began from', () => {
        const { after: held } = first();
        const c2 = { id: 'v2', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' };
        const out = records(draftsFor({ before: held, after: withCover(held, c2), change: { type: 'addCover', cover: c2 }, today: SUNDAY }));
        expect(out).toHaveLength(1);
        expect(out[0]).toMatchObject({ id: 'm1' });
        expect(out[0].body).toContain('1:00 PM to 2:00 PM: now covering Toddlers, instead of on shift');
        expect(out[0].body).toContain('9:00 AM to 10:00 AM: now covering Pre-K, instead of on shift');
        expect(out[0].kvellText).toBe(out[0].body);
        expect(out[0]).not.toHaveProperty('before');
    });

    test('an edited draft keeps the admin\'s text: Kvell\'s goes beside it, marked changed since edited', () => {
        const { after: held } = first();
        const edited = { ...held, messages: [{ ...held.messages[0], body: 'My own words', edited: true }] };
        const c2 = { id: 'v2', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' };
        const [out] = records(draftsFor({ before: edited, after: withCover(edited, c2), change: { type: 'addCover', cover: c2 }, today: SUNDAY }));
        expect(out).not.toHaveProperty('body');
        expect(out.changedSinceEdit).toBe(true);
        expect(out.kvellText).toContain('Toddlers');
    });

    test('a failed message counts as unsent: it goes back to a draft with its reason cleared', () => {
        const { after: held } = first();
        const failed = { ...held, messages: [{ ...held.messages[0], status: 'failed', result: 'No email address' }] };
        const c2 = { id: 'v2', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' };
        const [out] = records(draftsFor({ before: failed, after: withCover(failed, c2), change: { type: 'addCover', cover: c2 }, today: SUNDAY }));
        expect(out).toMatchObject({ id: 'm1', status: 'draft', result: null });
    });
});

describe('MSG-6 a change undone before sending leaves nothing to tell', () => {
    test('the draft is discarded; an edited one is marked, with Kvell saying it is back to how it was', () => {
        const before = center();
        const after = withCover(before);
        const [m] = records(draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY }));
        const held = { ...after, messages: [{ ...m, id: 'm1' }] };
        const undone = { ...held, covers: [] };
        expect(records(draftsFor({ before: held, after: undone, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }))).toEqual([{ id: 'm1', status: 'discarded' }]);
        const edited = { ...held, messages: [{ ...held.messages[0], edited: true }] };
        const [out] = records(draftsFor({ before: edited, after: { ...undone, messages: edited.messages }, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }));
        expect(out).toEqual({ id: 'm1', changedSinceEdit: true, kvellText: 'Hi Cara,\n\nYour day on Mon, Dec 7 is back to how it was. Nothing has changed after all.\n\nThank you,\nSample Center' });
    });
});

describe('MSG-61 drafting turned off', () => {
    const off = (data) => ({ ...data, center: { ...data.center, draftsOff: true } });
    test('starts no new message', () => {
        const before = off(center());
        expect(draftsFor({ before, after: withCover(before), change: { type: 'addCover', cover }, today: SUNDAY })).toEqual([]);
    });

    test('a message of Kvell\'s already waiting is still kept true: discarded when the day is back, rewritten when it changes again', () => {
        const before = center();
        const after = withCover(before);
        const [m] = records(draftsFor({ before, after, change: { type: 'addCover', cover }, today: SUNDAY }));
        const held = off({ ...after, messages: [{ ...m, id: 'm1' }] });
        const undone = { ...held, covers: [] };
        expect(records(draftsFor({ before: held, after: undone, change: { type: 'removeRecord', kind: 'cover', id: 'v1' }, today: SUNDAY }))).toEqual([{ id: 'm1', status: 'discarded' }]);
        const later = { ...cover, start: '10:00', end: '11:00' };
        const moved = { ...held, covers: [later] };
        const [again] = records(draftsFor({ before: held, after: moved, change: { type: 'saveRecord', kind: 'cover', record: later }, today: SUNDAY }));
        expect([again.id, again.body.includes('10:00')]).toEqual(['m1', true]);
    });
});

describe('MSG-7 after a message has gone, a further change is an update', () => {
    test('a sent message about the date makes the new draft an update', () => {
        const before = { ...center(), messages: [{ id: 'm0', teacherId: 't-cara', date: MONDAY, status: 'sent' }] };
        const [m] = records(draftsFor({ before, after: withCover(before), change: { type: 'addCover', cover }, today: SUNDAY }));
        expect([m.kind, m.subject]).toEqual(['update', 'Update: your day on Mon, Dec 7']);
        expect(m.body).toContain('Another change to your day on Mon, Dec 7.');
    });
});

describe('MSG-8 the text: plain, short, in the center\'s words, never a reason', () => {
    test('greeting, date, what changed, where they are with times, and the center\'s name', () => {
        const before = center();
        const after = withCover(before);
        const { text } = compose({ data: after, teacher: after.teachers[2], date: MONDAY }, dayOf(before, 't-cara', MONDAY), dayOf(after, 't-cara', MONDAY));
        expect(text).toBe([
            'Hi Cara,', '', "There's a change to your day on Mon, Dec 7.", '',
            'What changed:', '- 9:00 AM to 10:00 AM: now covering Pre-K, instead of on shift', '',
            'Where you are that day:', '- 7:00 AM to 9:00 AM: on shift, not placed in a room', '- 9:00 AM to 10:00 AM: covering Pre-K', '- 10:00 AM to 6:00 PM: on shift, not placed in a room',
            '', 'Thank you,', 'Sample Center'
        ].join('\n'));
    });

    test('the center\'s own words; a partial absence says only "marked absent", never why', () => {
        const base = center();
        const words = { covering: 'filling in at', absent: 'out', room: 'class', teacher: 'educator', break: 'rest' };
        const before = { ...base, words, absences: [{ id: 'a1', teacherId: 't-cara', date: MONDAY, start: '15:00', end: '18:00', reason: 'Dentist' }] };
        const after = withCover(before);
        const { text } = compose({ data: after, teacher: after.teachers[2], date: MONDAY }, dayOf(before, 't-cara', MONDAY), dayOf(after, 't-cara', MONDAY));
        expect(text).toContain('now filling in at Pre-K');
        expect(text).toContain('3:00 PM to 6:00 PM: marked out');
        expect(text).toContain('not placed in a class');
        expect(text).not.toContain('Dentist');
    });

    test('a teacher taken off the plan, a break, planning, two rooms at once, a room gone; no name falls back', () => {
        const data = center();
        const was = [{ place: 'room', roomId: 'r-tod', start: '07:00', end: '08:00' }];
        const odd = [
            { place: 'break', start: '08:00', end: '08:30' }, { place: 'planning', start: '08:30', end: '09:00' },
            { place: 'conflict', roomIds: ['r-tod', 'r-pre'], start: '09:00', end: '09:30' }, { place: 'room', roomId: 'gone', start: '09:30', end: '10:00' },
            { place: 'mystery', start: '10:00', end: '10:30' }
        ];
        const off = compose({ data: { ...data, center: {} }, teacher: { name: '' }, date: MONDAY }, was, [], 'new').text;
        expect(off).toContain('Hi teacher,');
        expect(off).toContain("You aren't on the plan that day.");
        expect(off).toContain('7:00 AM to 8:00 AM: now off the plan, instead of in Toddlers');
        expect(off.endsWith('Thank you,\nKvell')).toBe(true);
        const many = compose({ data, teacher: { name: 'Ana Example' }, date: MONDAY }, [], odd).text;
        for (const said of ['8:00 AM to 8:30 AM: break', '8:30 AM to 9:00 AM: planning time', 'placed in Toddlers and Pre-K at once', 'a room no longer listed', '10:00 AM to 10:30 AM: mystery', "(you weren't on the plan then)"]) {
            expect([said, many.includes(said)]).toEqual([said, true]);
        }
        // Time newly on the plan is never said as "instead of not on the plan".
        expect(many).not.toContain('instead of not on the plan');
        expect(compose({ data, teacher: { name: 'Ana' }, date: MONDAY }, [], []).text).not.toContain('What changed');
    });

    test('times, dates and kept days read as people say them', () => {
        expect([clock('00:05'), clock('12:00'), clock('13:30'), clock('24:00')]).toEqual(['12:05 AM', '12:00 PM', '1:30 PM', '12:00 AM']);
        expect(longDate(NEXT_MONDAY)).toBe('Mon, Dec 14');
        expect([parseDay('not json'), parseDay('{"a":1}'), parseDay(undefined), parseDay([{ place: 'break' }])]).toEqual([[], [], [], [{ place: 'break' }]]);
        expect([sameDay(undefined, []), sameDay([{ a: 1 }], [])]).toEqual([true, false]);
    });

    test('a cover beside the same usual room reads as one stretch, and a missing teacher has no day', () => {
        const data = center();
        const same = withCover(data, { id: 'v3', teacherId: 't-ana', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' });
        expect(dayOf(same, 't-ana', MONDAY).map((s) => [s.start, s.end, Boolean(s.covering)])).toEqual([['07:00', '09:00', false], ['09:00', '10:00', true], ['10:00', '18:00', false]]);
        expect(dayOf(data, 'nobody', MONDAY)).toEqual([]);
    });
});

describe('MSG-9 a message that can\'t go by email says why', () => {
    test('Email not set up, no address, or fine; Copy has nothing to say', () => {
        const c = { channels: ['email', 'copy'] };
        expect(emailProblem({ channel: 'email' }, { name: 'Ana', email: 'a@example.invalid' }, c)).toBe('');
        expect(emailProblem({ channel: 'email' }, { name: 'Ana' }, c, { teachers: 'educators' })).toBe('Ana has no email address.');
        expect(emailProblem({ channel: 'email' }, undefined, c)).toBe('This teacher has no email address.');
        expect(emailProblem({ channel: 'email' }, { name: 'Ana', email: 'a@example.invalid' }, { channels: ['copy'] })).toBe("Email isn't set up yet. You can turn it on in Setup.");
        expect(emailProblem({ channel: 'copy' }, {}, c)).toBe('');
    });
});
