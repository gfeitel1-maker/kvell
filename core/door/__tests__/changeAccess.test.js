// Changes to access in JavaScript (docs/engineering/access-changes.md): every case of the shared table
// (KvellAccessChangeCases.json), then rules by hand, odd input, and what must hold after any change.
// Every name is invented.
import { change, isToSeeAbout, nameSuper, toSee } from '../changeAccess.ts';
import { may } from '../mayAccess.ts';
import table from '../cases/staticresources/KvellAccessChangeCases.json';

const DAY = '2026-12-23';
const AT = '2026-12-23T19:04:00.000Z';
const at = (id = 'new1', more = {}) => ({
    day: DAY,
    at: AT,
    id,
    known: ['u1', 'u2', 'u3', 'u4', 'u5', 'u9'].map((Id) => ({ Id, Name: `${Id} Example` })),
    ...more
});
const why = (word) => ({ ok: false, why: word });

const copy = (x) => JSON.parse(JSON.stringify(x));
/** Freezes a value and everything in it, so altering any of it throws. */
function freeze(x) {
    if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
        Object.freeze(x);
        Object.values(x).forEach(freeze);
    }
    return x;
}
/** The change made on frozen records, which are checked to be as they were. */
function make(center, by, asked, now = at()) {
    const before = JSON.stringify([center, asked, now]);
    const answer = change(freeze(center), by, freeze(asked), freeze(now));
    expect(JSON.stringify([center, asked, now])).toBe(before);
    return answer;
}

/** Dana (u1, u5) and Jordan (u2) are super admins, Sam (u3) is in charge of Kids, Riley (u4) is let in to the pool. */
const center = () => ({
    parts: [{ Id: 'c', Under: null }, { Id: 'kids', Under: 'c' }, { Id: 'pool', Under: 'c' }, { Id: 'annex', Under: null }],
    users: [
        { Id: 'u1', Person: 'dana', Super: true, Removed: false },
        { Id: 'u2', Person: 'jordan', Super: true, Removed: false },
        { Id: 'u3', Person: 'sam', Super: false, Removed: false },
        { Id: 'u4', Person: 'riley', Super: false, Removed: false },
        { Id: 'u5', Person: 'dana', Super: false, Removed: false }
    ],
    positions: [{ Id: 'h1', Part: 'kids', Title: 'Director', Holders: [{ User: 'u3', From: '2026-12-01', To: null }] }],
    letIns: [{ Id: 'l1', User: 'u4', Part: 'pool', From: '2026-12-01', To: null }]
});
const letIn = (user, more = {}) => ({ do: 'ask', want: 'letIn', part: 'kids', user, from: DAY, ...more });

describe('ACCESS-58 ACCESS-59 ACCESS-60 ACCESS-65 changes to access, the shared cases', () => {
    test('the table has cases, each named once and about a center it holds', () => {
        expect(table.cases.length).toBeGreaterThan(0);
        expect(new Set(table.cases.map((c) => c.name)).size).toBe(table.cases.length);
        expect(table.cases.filter((c) => !Object.hasOwn(table.centers, c.center)).map((c) => c.name)).toEqual([]);
    });

    test.each(table.cases)('$name', (c) => {
        expect(make(table.centers[c.center], c.by, c.change, c.now)).toStrictEqual(c.answer);
    });
});

describe('ACCESS-77 the way back in, the shared cases', () => {
    test('the table has some, each named once and about a center it holds', () => {
        expect(table.named.length).toBeGreaterThan(0);
        expect(new Set(table.named.map((c) => c.name)).size).toBe(table.named.length);
        expect(table.named.filter((c) => !Object.hasOwn(table.centers, c.center)).map((c) => c.name)).toEqual([]);
    });

    test.each(table.named)('$name', (c) => {
        expect(nameSuper(freeze(copy(table.centers[c.center])), c.user, freeze(c.now))).toStrictEqual(c.answer);
    });

    test('ACCESS-63 no change anyone can ask for names a super admin', () => {
        for (const what of ['nameSuper', 'named', 'putBack', 'triedToName']) expect(make(center(), 'u1', { do: what, user: 'u9' })).toEqual(why('unreadable'));
    });

    test('odd records name nobody', () => {
        for (const odd of [null, undefined, 5, 'odd', []]) expect(nameSuper(odd, 'u9', at())).toEqual(why('unreadable'));
        expect(nameSuper(center(), 'u9', null)).toEqual(why('unreadable'));
    });

    test('what waits to be seen is all that was done from the account since a super admin last said so', () => {
        const [named, put, tried, seen] = [{ What: 'named', WayBack: true }, { What: 'putBack' }, { What: 'triedToName' }, { What: 'seen' }];
        const byMove = { What: 'named' };
        expect([[], [byMove, named], [named, seen], [named, seen, put, byMove, tried], [null, 5, tried], undefined].map(toSee)).toEqual([[], [1], [], [2, 4], [2], []]);
    });

    test('some of it is about whoever it named or who did it, by any sign-in of theirs, while there is a super admin none of it is about', () => {
        const users = [{ Id: 'a', Person: 'p1', Super: true }, { Id: 'a2', Person: 'p1' }, { Id: 'b', Person: 'p2', Super: true }, { Id: 'c', Person: 'p3' }];
        const about = (record, by, some = users) => isToSeeAbout({ users: some, record }, by);
        const named = { What: 'named', WayBack: true, User: 'a', By: 'c' };
        const tried = { What: 'triedToName' };
        const putBack = { What: 'putBack', By: 'b' };
        expect(['a', 'b', 'c'].map((by) => about([named, tried], by))).toEqual([true, false, false]); // c, who did it, is no super admin
        expect(about([{ ...named, User: 'a2' }], 'a')).toBe(true);
        expect(about([putBack], 'b')).toBe(true);
        expect([about([tried], 'a'), about([named, { What: 'seen' }, tried], 'a'), about([{ What: 'named', User: 'a' }], 'a')]).toEqual([false, false, false]);
        // With nobody left whom none of it is about, whoever is there may: one it names, or who did it, by any sign-in, is no such other.
        const all = [[named, putBack], [{ ...named, User: 'a2', By: 'b' }]];
        for (const record of all) expect(['a', 'b'].map((by) => about(record, by))).toEqual([false, false]);
        const third = [...users, { Id: 'd', Person: 'p4', Super: true }];
        for (const record of all) expect(['a', 'b', 'd'].map((by) => about(record, by, third))).toEqual([true, true, false]);
        for (const gone of [{ Removed: true }, { Super: false }]) expect(about([named], 'a', users.map((u) => (u.Id === 'b' ? { ...u, ...gone } : u)))).toBe(false);
        for (const odd of [null, 5, {}, { users: 'odd', record: 'odd' }]) expect(isToSeeAbout(odd, 'a')).toBe(false);
    });
});

describe('changes to access, the rules by hand', () => {
    test('ACCESS-58 someone new is asked for, and a yes that says who they are adds them and lets them in', () => {
        const asked = make(center(), 'u3', letIn('u9'));
        const request = { Want: 'letIn', Part: 'kids', User: 'u9', From: DAY, AskedBy: 'u3', AskedAt: AT };
        expect(asked).toStrictEqual({
            ok: true,
            center: { ...center(), requests: [{ Id: 'new1', ...request }], record: [{ At: AT, By: 'u3', What: 'asked', ...request }] },
            alone: false,
            warn: null
        });
        const yes = { do: 'decide', request: 'new1', yes: true };
        for (const sameAs of [undefined, 'u4', '']) expect(make(asked.center, 'u1', { ...yes, sameAs }, at('new2'))).toEqual(why('whichPerson'));
        const { center: after } = make(asked.center, 'u1', { ...yes, sameAs: null }, at('new2'));
        expect(after.users.at(-1)).toEqual({ Id: 'u9', Person: 'new2', Super: false, Removed: false });
        expect(after.letIns.at(-1)).toEqual({ Id: 'new2', User: 'u9', Part: 'kids', From: DAY, To: null });
        expect(after.requests).toEqual([]);
        expect(after.record.at(-1)).toEqual({ At: AT, By: 'u1', What: 'approved', ...request, NewPerson: true });
        expect(may(after, 'u9', { do: 'open', part: 'kids' }, DAY)).toBe('yes');
        expect(may(after, 'u9', { do: 'open', part: 'pool' }, DAY)).toBe('no');
    });

    test('another sign-in of someone here shares their person, and what was left in its name goes first', () => {
        const c = center();
        c.positions.push({ Id: 'h2', Part: 'pool', Holders: [{ User: 'u9', From: '2026-12-01' }] });
        c.letIns.push({ Id: 'l2', User: 'u9', Part: 'annex', From: '2026-12-01' });
        c.requests = [{ Id: 'r1', Want: 'super', User: 'u4', AskedBy: 'u9', AskedAt: AT }];
        const asked = make(c, 'u3', letIn('u9', { sameAs: 'u4' })).center;
        const { center: after } = make(asked, 'u1', { do: 'decide', request: 'new1', yes: true, sameAs: 'u4' }, at('new2'));
        expect(after.users.at(-1).Person).toBe('riley');
        expect(after.record.at(-1)).not.toHaveProperty('NewPerson');
        expect([after.positions[1].Holders, after.letIns.map((l) => l.Id), after.requests]).toEqual([[], ['l1', 'new2'], []]);
    });

    test('a new sign-in of someone whose old one is removed or turned off is the same person, never a second one', () => {
        const c = center();
        c.users.push({ Id: 'u6', Person: 'kim', Super: true, Removed: false });
        // What a door hands over when both of Dana's sign-ins are turned off.
        const off = copy(c);
        for (const u of off.users) if (u.Person === 'dana') u.Removed = true;
        const asked = make(off, 'u2', { do: 'ask', want: 'super', user: 'u9', sameAs: 'u1' });
        const { center: after } = make(asked.center, 'u6', { do: 'decide', request: 'new1', yes: true, sameAs: 'u1' }, at('new2'));
        expect(after.users.map((u) => [u.Id, u.Person, u.Removed])).toEqual([
            ['u1', 'dana', true], ['u2', 'jordan', false], ['u3', 'sam', false], ['u4', 'riley', false], ['u5', 'dana', true], ['u6', 'kim', false], ['u9', 'dana', false]
        ]);
        expect(after.record.at(-1)).not.toHaveProperty('NewPerson');
        // Turned on again, the old sign-in is still Dana's: neither decides for the other, and removing one removes both.
        const on = copy(after);
        for (const u of on.users) if (u.Person === 'dana') u.Removed = false;
        const own = make(on, 'u1', { do: 'ask', want: 'letIn', part: 'annex', user: 'u1', from: DAY }, at('new3'));
        expect(make(own.center, 'u9', { do: 'decide', request: 'new3', yes: true }, at('new4'))).toEqual(why('notAllowed'));
        const gone = make(on, 'u2', { do: 'remove', user: 'u9' }, at('new3'));
        expect(gone.center.users.filter((u) => u.Removed).map((u) => u.Id)).toEqual(['u1', 'u5', 'u9']);
    });

    test('a move that would open a part to whoever decides is their own to gain', () => {
        const place = { Id: 'r1', Want: 'place', Part: 'kids', Under: 'annex', AskedBy: 'u3', AskedAt: AT };
        const yes = { do: 'decide', request: 'r1', yes: true };
        const c = center();
        c.requests = [place];
        // Sam must be in charge of both.
        expect(make(c, 'u1', yes)).toEqual(why('notAllowed'));
        const both = center();
        both.positions.push({ Id: 'h2', Part: 'annex', Holders: [{ User: 'u3', From: '2026-12-01' }] });
        both.requests = [place];
        expect(make(copy(both), 'u1', yes).center.parts[1]).toEqual({ Id: 'kids', Under: 'annex' });
        // Dana's other sign-in will hold the annex one day, so only Jordan may decide.
        both.positions[1].Holders.push({ User: 'u5', From: '2027-06-01' });
        expect(make(copy(both), 'u1', yes)).toEqual(why('notAllowed'));
        expect(make(copy(both), 'u2', yes).ok).toBe(true);
        both.positions[1].Holders[1].To = '2026-12-22';
        expect(make(both, 'u1', yes).ok).toBe(true);
    });

    test('ACCESS-60 ACCESS-62 removing takes every sign-in, and warns when one super admin is left', () => {
        const c = center();
        c.letIns.push({ Id: 'l2', User: 'u5', Part: 'kids', From: '2026-12-01' });
        c.requests = [{ Id: 'r1', Want: 'letIn', User: 'u9', SameAs: 'u5', Part: 'kids', From: DAY, AskedBy: 'u3', AskedAt: AT }];
        const gone = make(c, 'u2', { do: 'remove', user: 'u5' });
        expect(gone.warn).toBe('oneSuperAdmin');
        expect(gone.center.users.filter((u) => u.Removed).map((u) => [u.Id, u.Super])).toEqual([['u1', false], ['u5', false]]);
        expect([gone.center.letIns.map((l) => l.Id), gone.center.requests]).toEqual([['l1'], []]);
        expect(make(gone.center, 'u2', { do: 'stepDown' }, at('new2'))).toEqual(why('lastSuperAdmin'));
        expect(make(gone.center, 'u2', { do: 'remove', user: 'u1' }, at('new2'))).toEqual(why('gone'));
        expect(make(gone.center, 'u1', { do: 'stepDown' }, at('new2'))).toEqual(why('notAUser'));
    });

    /** The records as a door hands them over (the page's "What a door must do"), these sign-ins being turned off. */
    function handOver(stored, off, asked) {
        const removing = ['remove', 'eraseName'].includes(asked.do) ? stored.users.find((u) => u.Id === asked.user)?.Person : undefined;
        return { ...stored, users: stored.users.map((u) => (off.includes(u.Id) && u.Person !== removing ? { ...u, Removed: true } : u)) };
    }

    test('someone whose sign-in was turned off first is removed, and has nothing when it is turned on again', () => {
        const asked = { do: 'remove', user: 'u3' };
        // Handed over as removed, they would stay in the records with all they hold.
        expect(make({ ...center(), users: center().users.map((u) => (u.Id === 'u3' ? { ...u, Removed: true } : u)) }, 'u1', asked)).toEqual(why('gone'));
        const { center: after } = make(handOver(center(), ['u3'], asked), 'u1', asked);
        expect(may(center(), 'u3', { do: 'open', part: 'kids' }, DAY)).toBe('yes');
        expect(may(after, 'u3', { do: 'open', part: 'kids' }, DAY)).toBe('no');
        expect(after.positions[0].Holders).toEqual([]);
        // Someone else's turned off sign-in still doesn't count: Dana would be the last super admin.
        const self = { do: 'remove', user: 'u1' };
        expect(make(handOver(center(), ['u2'], self), 'u1', self)).toEqual(why('lastSuperAdmin'));
        expect(make(handOver(center(), ['u2'], asked), 'u2', asked)).toEqual(why('notAUser'));
    });

    test('someone removed is back by a request and a decision, with only what was approved, and can be removed again', () => {
        const { center: gone } = make(center(), 'u1', { do: 'remove', user: 'u3' });
        const asked = make(gone, 'u1', { do: 'ask', want: 'letIn', part: 'pool', user: 'u3', from: DAY }, at('new2'));
        const back = make(asked.center, 'u2', { do: 'decide', request: 'new2', yes: true }, at('new3'));
        expect(back.center.record.at(-1).Back).toBe(true);
        expect(['pool', 'kids'].map((part) => may(back.center, 'u3', { do: 'open', part }, DAY))).toEqual(['yes', 'no']);
        const again = make(back.center, 'u1', { do: 'remove', user: 'u3' }, at('new4'));
        expect(again.center.record.at(-1).LetIns).toEqual([{ LetIn: 'new3', User: 'u3', Part: 'pool', From: DAY, To: null }]);
        expect(may(again.center, 'u3', { do: 'open', part: 'pool' }, DAY)).toBe('no');
    });

    test('a super admin who stepped down is not made one again by an older request for another sign-in of theirs', () => {
        const c = center();
        c.users.push({ Id: 'u6', Person: 'kim', Super: true, Removed: false });
        const asked = make(c, 'u2', { do: 'ask', want: 'super', user: 'u9', sameAs: 'u1' });
        const down = make(asked.center, 'u1', { do: 'stepDown' }, at('new2'));
        expect(down.center.record.at(-1).Requests).toEqual([{ Want: 'super', User: 'u9', SameAs: 'u1', AskedBy: 'u2', AskedAt: AT }]);
        expect(make(down.center, 'u6', { do: 'decide', request: 'new1', yes: true, sameAs: 'u1' }, at('new3'))).toEqual(why('gone'));
    });

    test('next season is asked for and approved while this one runs, and both open their own days alone', () => {
        const c = center();
        c.positions[0].Holders[0].To = '2026-12-31';
        const next = { do: 'ask', want: 'hold', position: 'h1', user: 'u3', from: '2027-01-02', to: '2027-06-30' };
        const { center: after } = make(make(c, 'u3', next).center, 'u1', { do: 'decide', request: 'new1', yes: true }, at('new2'));
        const days = ['2026-12-31', '2027-01-01', '2027-01-02', '2027-06-30', '2027-07-01'];
        expect(days.map((day) => may(after, 'u3', { do: 'open', part: 'kids' }, day))).toEqual(['yes', 'no', 'yes', 'yes', 'no']);
        const ended = make(after, 'u1', { do: 'end', position: 'h1', user: 'u3' }, at('new3')).center.record.at(-1);
        expect(ended.Times).toEqual([{ From: '2026-12-01', To: '2026-12-31' }, { From: '2027-01-02', To: '2027-06-30' }]);
    });

    test('a super admin a move would open a part to may decide on it once their own place there has ended, and gains nothing', () => {
        const c = center();
        c.positions.push({ Id: 'h2', Part: 'annex', Holders: [{ User: 'u3', From: '2026-12-01' }, { User: 'u1', From: '2026-12-01' }] });
        c.requests = [{ Id: 'r1', Want: 'place', Part: 'kids', Under: 'annex', AskedBy: 'u3', AskedAt: AT }];
        const yes = { do: 'decide', request: 'r1', yes: true };
        expect(make(c, 'u1', yes)).toEqual(why('notAllowed'));
        const { center: ended } = make(c, 'u1', { do: 'end', position: 'h2', user: 'u1' });
        const { center: after } = make(ended, 'u1', yes, at('new2'));
        expect(['kids', 'annex'].map((part) => may(after, 'u1', { do: 'open', part }, DAY))).toEqual(['no', 'no']);
    });

    test('fields and entries it does not know stay as they are, in their places', () => {
        const c = { note: 'kept', ...center() };
        c.letIns.unshift(null, 7, { Colour: 'blue' });
        c.positions.push({ Id: 'h2', Part: 'pool', Holders: 'none' });
        const { center: after } = make(c, 'u1', { do: 'end', position: 'h1', user: 'u3' });
        expect(after).toEqual({ ...c, positions: [{ ...c.positions[0], Holders: [] }, c.positions[1]], record: [{ At: AT, By: 'u1', What: 'ended', Position: 'h1', User: 'u3', Times: [{ From: '2026-12-01', To: null }] }] });
    });
});

describe('changes to access, odd input', () => {
    const odd = [undefined, null, 0, 1, NaN, true, '', 'x', [], [null], {}, () => {}, Symbol('s'), 10n];
    const changes = [
        letIn('u9'),
        { do: 'ask', want: 'hold', position: 'h1', user: 'u4', sameAs: null, from: DAY, to: null },
        { do: 'ask', want: 'super', user: 'u3' },
        { do: 'ask', want: 'place', part: 'kids', under: 'annex' },
        { do: 'decide', request: 'r1', yes: true, sameAs: null },
        { do: 'withdraw', request: 'r1' },
        { do: 'end', position: 'h1', user: 'u3' },
        { do: 'end', letIn: 'l1' },
        { do: 'remove', user: 'u3' },
        { do: 'stepDown' },
        { do: 'addPosition', part: 'kids', title: 'Assistant' },
        { do: 'eraseName', user: 'u3' }
    ];
    const waiting = () => ({ ...center(), requests: [{ Id: 'r1', Want: 'letIn', Part: 'kids', User: 'u9', From: DAY, AskedBy: 'u3', AskedAt: AT }] });

    test('whatever is not records, a user, a change or a moment is refused in a word', () => {
        for (const x of odd) {
            expect(change(x, 'u1', changes[8], at())).toEqual(why(typeof x === 'object' && x !== null && !Array.isArray(x) ? 'notAUser' : 'unreadable'));
            expect(change(center(), x, changes[8], at())).toEqual(why('notAUser'));
            expect(change(center(), 'u1', x, at())).toEqual(why('unreadable'));
            expect(change(center(), 'u1', { do: x }, at())).toEqual(why('unreadable'));
            expect(change(center(), 'u1', changes[8], x)).toEqual(why('unreadable'));
        }
    });

    test('odd input in any field of a change, a moment, a list or an entry never throws', () => {
        const answers = (...given) => {
            const answer = change(...given);
            expect(answer.ok ? Object.keys(answer) : typeof answer.why).toEqual(answer.ok ? ['ok', 'center', 'alone', 'warn'] : 'string');
        };
        for (const x of odd) {
            for (const asked of changes) {
                for (const field of Object.keys(asked)) answers(waiting(), 'u1', { ...asked, [field]: x }, at());
                for (const field of ['day', 'at', 'id', 'known']) answers(waiting(), 'u1', asked, at('new1', { [field]: x }));
                for (const list of ['parts', 'users', 'positions', 'letIns', 'requests', 'record']) {
                    answers({ ...waiting(), [list]: x }, 'u1', asked, at());
                    for (const field of Object.keys(waiting()[list]?.[0] ?? {})) {
                        const c = waiting();
                        c[list][list === 'users' ? 2 : 0][field] = x;
                        answers(c, 'u1', asked, at());
                    }
                }
            }
        }
    });

    test('records that cannot be read are unreadable, not a fault', () => {
        const thrower = { get users() { throw new Error('unreadable'); } };
        expect(change(thrower, 'u1', { do: 'stepDown' }, at())).toEqual(why('unreadable'));
    });

    test('an id something already has is refused, wherever it is', () => {
        for (const id of ['kids', 'u4', 'riley', 'h1', 'l1', 'r1']) expect([id, make(waiting(), 'u1', { do: 'stepDown' }, at(id))]).toEqual([id, why('unreadable')]);
    });

    test.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'prototype'])('%s is an id like any other', (name) => {
        const known = { known: [{ Id: name, Name: 'Morgan Example' }] };
        const asked = make(center(), 'u3', letIn(name), at('new1', known));
        const added = make(asked.center, 'u1', { do: 'decide', request: 'new1', yes: true, sameAs: null }, at('new2', known));
        expect(may(added.center, name, { do: 'open', part: 'kids' }, DAY)).toBe('yes');
        const gone = make(added.center, 'u1', { do: 'remove', user: name }, at('new3'));
        expect(gone.center.users.at(-1)).toEqual({ Id: name, Person: 'new2', Super: false, Removed: true });
        expect(gone.center.letIns.map((l) => l.Id)).toEqual(['l1']);
        // As the new id of a position; and, in records that don't hold it, nobody and nothing.
        expect(make(center(), 'u1', { do: 'addPosition', part: 'kids', title: 'Assistant' }, at(name)).center.positions.at(-1).Id).toBe(name);
        expect(make(center(), name, { do: 'stepDown' })).toEqual(why('notAUser'));
        expect(make(center(), 'u1', { do: 'remove', user: name })).toEqual(why('gone'));
        expect(make(center(), 'u1', { do: 'withdraw', request: name })).toEqual(why('gone'));
        expect(make(center(), 'u1', { do: name })).toEqual(why('unreadable'));
        expect(make(center(), 'u1', { do: 'ask', want: name })).toEqual(why('unreadable'));
    });

    test('a key "__proto__" in JSON gives nothing, and is kept as it was', () => {
        const c = JSON.parse(JSON.stringify(center()).replace('"Id":"u3"', '"Id":"u3","__proto__":{"Super":true}'));
        expect(make(c, 'u3', { do: 'stepDown' })).toEqual(why('notAllowed'));
        const { center: after } = make(c, 'u1', { do: 'remove', user: 'u3' });
        expect(Object.hasOwn(after.users[2], '__proto__')).toBe(true);
    });
});

describe('changes to access, what is always true', () => {
    /** The same numbers every run. */
    function numbers(seed) {
        let n = seed;
        return (most) => {
            n = (Math.imul(n, 1103515245) + 12345) >>> 0;
            return (n >>> 8) % most;
        };
    }
    const PARTS = ['c', 'kids', 'pool', 'annex'];
    const USERS = ['u1', 'u2', 'u3', 'u4', 'u5', 'u8', 'u9'];
    const opened = (c) => USERS.flatMap((u) => PARTS.filter((part) => may(c, u, { do: 'open', part }, DAY) === 'yes').map((part) => `${u} ${part}`));
    const supers = (c) => c.users.filter((u) => may(c, u.Id, { do: 'runAccess' }, DAY) === 'yes');

    test('ACCESS-62 ACCESS-65 through many changes: the record grows by one, a super admin stays, and only an approved request opens anything', () => {
        const next = numbers(7);
        const pick = (list) => list[next(list.length)];
        const done = {};
        for (let run = 0; run < 120; run++) {
            let c = center();
            for (let step = 0; step < 25; step++) {
                const request = pick(c.requests?.length ? c.requests : [{}]);
                const gone = c.users.filter((u) => u.Removed).map((u) => u.Id);
                const asked = pick([
                    { ...letIn(pick(USERS)), part: pick(PARTS), sameAs: pick([null, null, 'u4']) },
                    { do: 'ask', want: 'hold', position: pick(c.positions).Id, user: pick(USERS), from: DAY },
                    { do: 'ask', want: 'super', user: pick(USERS) },
                    { do: 'ask', want: 'place', part: pick(PARTS), under: pick(PARTS) },
                    ...[1, 2, 3].map(() => ({ do: 'decide', request: request.Id, yes: next(4) > 0, sameAs: request.SameAs ?? null })),
                    { do: 'withdraw', request: request.Id },
                    { do: 'end', position: pick(c.positions).Id, user: pick(USERS) },
                    { do: 'end', letIn: pick(c.letIns.length ? c.letIns : [{}]).Id },
                    { do: 'remove', user: pick(USERS) },
                    { do: 'stepDown' },
                    { do: 'eraseName', user: pick(gone.length ? gone : USERS) },
                    { do: 'eraseName', user: pick(USERS) },
                    { do: 'addPosition', part: pick(PARTS), title: 'Assistant' }
                ]);
                const by = pick(USERS);
                const now = at(`n${run}-${step}`, { known: USERS.map((Id) => ({ Id })) });
                const answer = make(c, by, asked, now);
                if (!answer.ok) continue;
                const after = answer.center;
                const { What } = after.record.at(-1);
                done[What] = (done[What] ?? 0) + 1;
                expect(after.record.slice(0, -1)).toEqual(c.record ?? []);
                expect(supers(after).length).toBeGreaterThan(0);
                const had = opened(c);
                const gained = opened(after).filter((x) => !had.includes(x));
                if (What !== 'approved') expect([asked, gained]).toEqual([asked, []]);
                else if (!answer.alone) {
                    const personOf = (id) => after.users.find((u) => u.Id === id)?.Person;
                    expect([asked, gained.filter((x) => personOf(x.split(' ')[0]) === personOf(by))]).toEqual([asked, []]);
                }
                if (What === 'removed') {
                    const ids = after.users.filter((u) => u.Removed).map((u) => u.Id);
                    const named = [...after.positions.flatMap((p) => p.Holders), ...after.letIns, ...(after.requests ?? [])].flatMap((e) => [e.User, e.SameAs, e.AskedBy]);
                    expect(named.filter((id) => ids.includes(id))).toEqual([]);
                }
                if (What === 'erasedName') {
                    // Nothing but the mark changed, and only on that one person, who is nobody here.
                    const bare = (users) => users.map((u) => Object.fromEntries(Object.entries(u).filter(([field]) => field !== 'Erased')));
                    const { Person } = after.users.find((u) => u.Id === asked.user);
                    expect({ ...after, record: c.record, users: bare(after.users) }).toEqual({ ...c, users: bare(c.users) });
                    expect(after.users.filter((u, i) => u !== c.users[i]).every((u) => u.Person === Person && u.Removed && u.Erased)).toBe(true);
                }
                // Whoever's name is out is out by every sign-in of theirs, and not here by any.
                const out = after.users.filter((u) => u.Erased).map((u) => u.Person);
                expect(after.users.filter((u) => out.includes(u.Person) && !(u.Erased === true && u.Removed === true))).toEqual([]);
                c = after;
            }
        }
        expect(Object.keys(done).sort()).toEqual(['addedPosition', 'approved', 'asked', 'ended', 'erasedName', 'refused', 'removed', 'steppedDown', 'withdrew']);
    });
});
