// A center's move to People and access in JavaScript (docs/engineering/access-move.md): every case of the shared
// table (KvellAccessMoveCases.json), then odd input, and what must hold of any answer. Every name is invented.
import { move } from '../moveAccess.ts';
import { may } from '../mayAccess.ts';
import table from '../cases/staticresources/KvellAccessMoveCases.json';

const DAY = '2027-03-02';
const now = (more = {}) => ({ day: DAY, at: '2027-03-02T14:00:00.000Z', id: 'n', by: 'pat', account: 'salesforce', ...more });
const copy = (x) => JSON.parse(JSON.stringify(x));
/** Freezes a value and everything in it, so altering any of it throws. */
function freeze(x) {
    if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
        Object.freeze(x);
        Object.values(x).forEach(freeze);
    }
    return x;
}
const facts = () => copy(table.facts['Three locations']);
const answers = () => ({ Supers: [{ User: 'dana', Yes: true }], One: true, Name: 'Maple Street' });

describe('the shared table', () => {
    it.each(table.cases.map((c) => [`${c.proves}: ${c.name}`, c]))('%s', (_, c) => {
        expect(table.facts).toHaveProperty([c.facts]);
        const given = [copy(table.facts[c.facts]), copy(c.answers), copy(c.now)];
        const before = JSON.stringify(given);
        expect(move(...freeze(given))).toStrictEqual(c.answer);
        expect(JSON.stringify(given)).toBe(before);
    });

    it('has every question, every reason and every way to stop', () => {
        const all = table.cases.map((c) => c.answer).filter((a) => a.Stop !== 'unreadable');
        const seen = (values) => [...new Set(values)].map(String).sort();
        expect(seen(all.flatMap((a) => a.Ask.map((q) => q.What)))).toEqual(
            ['comeIn', 'gain', 'keep', 'location', 'name', 'nameSuper', 'one', 'place', 'same', 'super', 'title', 'zone']);
        expect(seen(all.flatMap((a) => a.Opens.flatMap((o) => ('Why' in o ? [o.Why] : []))))).toEqual(['gain', 'leftOut', 'noName', 'notSuper', 'null']);
        expect(seen(all.flatMap((a) => a.Opens.map((o) => o.After)))).toEqual(['above', 'inCharge', 'letIn', 'null']);
        expect(seen(all.flatMap((a) => a.NotOver.map((o) => o.Why)))).toEqual(['noName', 'off']);
        expect(seen(table.cases.map((c) => c.answer.Stop))).toEqual(['null', 'unexplained', 'unreadable']);
    });
});

describe('odd input', () => {
    const ODD = [undefined, null, 0, 7, NaN, true, '', 'x', [], [null], ['x'], {}, { Id: 7 }, () => 1, Symbol('x'), 1n];

    it('never throws, whatever it is given in place of each of the three', () => {
        for (const odd of ODD) {
            expect(move(odd, answers(), now())).toEqual({ Stop: 'unreadable' });
            expect(move(facts(), odd, now()).Stop).toBe(typeof odd === 'object' && odd !== null && !Array.isArray(odd) ? null : 'unreadable');
            expect(move(facts(), answers(), odd)).toEqual({ Stop: 'unreadable' });
        }
        expect(move()).toEqual({ Stop: 'unreadable' });
    });

    it('never throws for any value in any place, and never moves on one it can\'t read', () => {
        const full = {
            ...answers(), Keep: [{ User: 'riley', Yes: false }], Places: [{ User: 'lee', Location: 'oak', As: 'letIn' }],
            Same: [{ Users: ['kim', 'lee'], Yes: false }], Gains: [{ User: 'dana', Location: 'oak' }], Zone: 'America/Chicago', Titles: [{ Location: 'oak', Title: 'Lead' }]
        };
        /** The path to every value in it. */
        const paths = (x) => (typeof x === 'object' && x !== null ? Object.keys(x).flatMap((k) => [[k], ...paths(x[k]).map((p) => [k, ...p])]) : []);
        const given = { facts: facts(), answers: full, now: now() };
        let unreadable = 0;
        for (const path of paths(given)) {
            for (const odd of ODD) {
                const one = copy(given);
                const into = path.slice(0, -1).reduce((x, k) => x[k], one);
                into[path.at(-1)] = odd;
                const answer = move(one.facts, one.answers, one.now);
                if (answer.Stop === 'unreadable') {
                    expect(answer).toEqual({ Stop: 'unreadable' });
                    unreadable++;
                } else expect(Array.isArray(answer.Ask)).toBe(true);
                // Nothing but text is ever a name, an id or a reason, and only true or false says yes or no.
                if (typeof odd === 'number' || typeof odd === 'symbol' || typeof odd === 'bigint' || typeof odd === 'function') expect(answer.Stop).toBe('unreadable');
            }
        }
        expect(unreadable).toBeGreaterThan(1000);
    });

    it('takes a field that throws as unreadable', () => {
        expect(move({ get Locations() { throw new Error('no'); } }, answers(), now())).toEqual({ Stop: 'unreadable' });
    });

    it('reads names an object has of its own as any other id', () => {
        const names = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];
        const person = facts().People[1];
        const given = {
            Locations: names.map((Id) => ({ Id, Name: Id, Zone: 'America/New_York' })),
            People: names.map((Id) => ({ ...person, Id, Name: `${Id} Example`, Email: null })),
            Opens: names.map((id) => ({ User: id, Location: id, How: ['chosen'] })), Unusable: [], Shares: []
        };
        const answer = move(given, { Supers: [{ User: '__proto__', Yes: true }], One: true, Name: 'Maple Street' }, now());
        expect(answer.Ask).toEqual([]);
        expect(answer.Opens.map((o) => [o.User, o.Location, o.After])).toEqual(names.map((id) => [id, id, 'letIn']));
        expect(answer.Center.users.filter((u) => u.Super).map((u) => u.Id)).toEqual(['__proto__']);
    });
});

it('shares nothing it answers with what it was given', () => {
    const [f, a, n] = [facts(), answers(), now()];
    const before = JSON.stringify([f, a, n]);
    const empty = (x) => {
        if (typeof x !== 'object' || x === null) return;
        Object.values(x).forEach(empty);
        for (const key of Object.keys(x)) delete x[key];
    };
    empty(move(f, a, n));
    expect(JSON.stringify([f, a, n])).toBe(before);
});

// core/engine/access/tests/random_moves.rs holds the move to a second version of the page. Here, what must hold of any answer.
it('says of random centers only what the question says of their records, and moves none with a difference unexplained', () => {
    let seed = 7;
    const roll = (n) => {
        seed = (seed * 48271) % 2147483647;
        return seed % n;
    };
    let [moved, stopped] = [0, 0];
    for (let round = 0; round < 600; round++) {
        const locations = ['a', 'b', 'c'].slice(0, 1 + roll(3));
        const people = ['u', 'v', 'w', 'x'].slice(0, 1 + roll(4)).map((Id) => ({
            Id, Name: roll(12) === 0 ? null : `${Id} Example`, Email: null, Uses: ['yes', 'yes', 'yes', 'yes', 'otherSet', 'no'][roll(6)], Through: [], Old: roll(3) === 0,
            Mail: roll(9) === 0, Runner: false, CameIn: true, Changed: null
        }));
        const how = () => [['old'], ['owns'], ['old', 'everyone'], ['everyone', 'chosen'], ['chosen'], ['salesforce'], ['look']][roll(7)];
        const given = {
            Locations: locations.map((Id) => ({ Id, Name: Id, Zone: 'America/New_York' })), People: people,
            Opens: locations.flatMap((Location) => people.filter((p) => p.Uses !== 'no' && roll(3) > 0).map((p) => ({ User: p.Id, Location, How: how() }))),
            Unusable: [], Shares: []
        };
        const said = (chance) => people.filter(() => roll(10) < 9).map((p) => ({ User: p.Id, Yes: roll(100) < chance }));
        const pairs = locations.flatMap((Location) => people.map((p) => ({ User: p.Id, Location })));
        const answer = move(given, {
            Keep: said(60), Supers: said(60), One: true, Name: 'Maple Street', Gains: pairs.filter(() => roll(10) < 9),
            Places: pairs.filter(() => roll(10) < 9).map((p) => ({ ...p, As: ['letIn', 'leaveOut'][roll(2)] }))
        }, now());
        for (const Location of locations) {
            for (const { Id: User } of people) {
                const row = answer.Opens.find((o) => o.User === User && o.Location === Location);
                const today = given.Opens.find((o) => o.User === User && o.Location === Location)?.How ?? [];
                const after = may(answer.Center, User, { do: 'open', part: Location }, DAY) === 'yes';
                expect(row !== undefined).toBe(today.length > 0 || after);
                if (!row) continue;
                expect([row.Today, row.After !== null, 'Why' in row]).toEqual([today, after, after !== today.length > 0]);
                if (row.Why === null) expect(answer.Ask.length > 0 || answer.Stop === 'unexplained').toBe(true);
            }
        }
        if (answer.Stop === null && answer.Ask.length === 0) {
            moved++;
            expect(answer.Center.users.some((u) => may(answer.Center, u.Id, { do: 'runAccess' }, DAY) === 'yes')).toBe(true);
        } else stopped++;
    }
    expect(Math.min(moved, stopped)).toBeGreaterThan(100);
});

it('moves 60 locations open to 300 admins', () => {
    const ids = (letter, count) => Array.from({ length: count }, (_, i) => `${letter}${String(i).padStart(3, '0')}`);
    const [locations, users] = [ids('l', 60), ids('p', 300)];
    const person = facts().People[1];
    const answer = move({
        Locations: locations.map((Id) => ({ Id, Name: Id, Zone: 'America/New_York' })),
        People: users.map((Id) => ({ ...person, Id, Name: `Person ${Id}`, Email: null })),
        Opens: locations.flatMap((Location) => users.map((User) => ({ User, Location, How: ['everyone'] }))), Unusable: [], Shares: []
    }, { Supers: [{ User: 'p000', Yes: true }], One: true, Name: 'Maple Street' }, now());
    expect([answer.Stop, answer.Ask, answer.Opens.length]).toEqual([null, [], 18000]);
    // Each entry fits where Salesforce keeps one (131,072 characters).
    expect(Math.max(...answer.Entries.map((e) => JSON.stringify(e).length))).toBeLessThan(131072);
});
