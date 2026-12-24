// The access question in JavaScript (docs/engineering/access-question.md): every case of the table all three
// answers are held to (KvellAccessCases.json), then odd input of its own. Every name is invented.
import { may } from '../mayAccess.ts';
import table from '../cases/staticresources/KvellAccessCases.json';

const DAY = '2026-12-07';

/** One part under another, a super admin in charge of the top one. */
function center() {
    return {
        parts: [{ Id: 'c', Under: null }, { Id: 'kids', Under: 'c' }],
        users: [{ Id: 'u1', Person: 'p1', Super: true, Removed: false }],
        positions: [{ Id: 'h1', Part: 'c', Holders: [{ User: 'u1', From: '2026-12-01', To: null }] }],
        letIns: []
    };
}
const open = (part) => ({ do: 'open', part });

describe('ACCESS-54 ACCESS-56 ACCESS-58 ACCESS-59 the access question, the shared cases', () => {
    test('the table has cases, each named once and about a center it holds', () => {
        expect(table.cases.length).toBeGreaterThan(0);
        expect(new Set(table.cases.map((c) => c.name)).size).toBe(table.cases.length);
        expect(table.cases.filter((c) => !Object.hasOwn(table.centers, c.center)).map((c) => c.name)).toEqual([]);
    });

    test.each(table.cases)('$name', (c) => {
        expect(may(table.centers[c.center], c.user, c.action, c.day)).toBe(c.answer);
    });
});

describe('the access question, the rules by hand', () => {
    /** Dana (u1) and Jordan (u2) are super admins, Dana with a second sign-in (u5); Sam (u3) is in charge of Kids. */
    function two() {
        return {
            parts: [{ Id: 'c' }, { Id: 'kids', Under: 'c' }, { Id: 'pool' }],
            users: [
                { Id: 'u1', Person: 'dana', Super: true },
                { Id: 'u2', Person: 'jordan', Super: true },
                { Id: 'u3', Person: 'sam' },
                { Id: 'u4', Person: 'riley' },
                { Id: 'u5', Person: 'dana' }
            ],
            positions: [{ Id: 'h1', Part: 'kids', Holders: [{ User: 'u3', From: '2026-12-01' }] }],
            letIns: [{ User: 'u4', Part: 'kids', From: '2026-12-01' }]
        };
    }
    const decide = (askedBy, forPerson, part) => ({ do: 'decide', askedBy, forPerson, part });
    const decideSuper = (askedBy, forPerson) => ({ do: 'decideSuper', askedBy, forPerson });

    test('ACCESS-58 a request lapses when its asker may no longer ask for that part', () => {
        const c = two();
        expect(may(c, 'u1', decide('u3', 'riley', 'kids'), DAY)).toBe('yes');
        expect(may(c, 'u1', decide('u3', 'riley', 'c'), DAY)).toBe('no');
        expect(may(c, 'u1', decide('u3', 'riley'), DAY)).toBe('no');
        expect(may(c, 'u1', decide('u4', 'riley', 'kids'), DAY)).toBe('no');
        expect(may(c, 'u1', decide('u2', 'riley', 'pool'), DAY)).toBe('yes');
        expect(may(c, 'u1', decide('u2', 'riley', 'kids'), DAY)).toBe('no');
        c.positions[0].Holders[0].To = '2026-12-06';
        expect(may(c, 'u1', decide('u3', 'riley', 'kids'), DAY)).toBe('no');
    });

    test('ACCESS-59 ACCESS-63 only a super admin asks for a super admin, and another person decides', () => {
        const c = two();
        expect(may(c, 'u1', { do: 'askSuper' }, DAY)).toBe('yes');
        expect(may(c, 'u3', { do: 'askSuper' }, DAY)).toBe('no');
        expect(may(c, 'u1', decideSuper('u2', 'sam'), DAY)).toBe('yes');
        expect(may(c, 'u1', decideSuper('u3', 'sam'), DAY)).toBe('no');
        expect(may(c, 'u1', decideSuper('u1', 'sam'), DAY)).toBe('no');
        expect(may(c, 'u3', decideSuper('u2', 'riley'), DAY)).toBe('no');
        c.users[1].Removed = true;
        expect(may(c, 'u1', decideSuper('u1', 'sam'), DAY)).toBe('alone');
    });

    test('ACCESS-62 the last super admin is a person, whichever of their sign-ins is named', () => {
        const c = two();
        c.users[4].Super = true;
        // Whoever else is named, stepping down is for the one asking.
        expect(may(c, 'u1', { do: 'stepDown', user: 'u3' }, DAY)).toBe('yes');
        expect(may(c, 'u3', { do: 'stepDown', user: 'u1' }, DAY)).toBe('no');
        expect(may(c, 'u2', { do: 'remove', user: 'u5' }, DAY)).toBe('yes');
        c.users[1].Removed = true;
        for (const named of ['u1', 'u5']) {
            expect(may(c, named, { do: 'stepDown' }, DAY)).toBe('no');
            expect(may(c, 'u1', { do: 'remove', user: named }, DAY)).toBe('no');
        }
        c.users[4].Super = false;
        expect(may(c, 'u1', { do: 'remove', user: 'u5' }, DAY)).toBe('no');
        expect(may(c, 'u1', { do: 'remove', user: 'u3' }, DAY)).toBe('yes');
    });

    test('an entry in doubt keeps anyone from deciding alone, and is nobody to leave the center to', () => {
        const own = decide('u1', 'riley', 'pool');
        const withSecond = (second) => {
            const c = two();
            c.users[1] = second;
            return [may(c, 'u1', own, DAY), may(c, 'u1', { do: 'stepDown' }, DAY)];
        };
        const jordan = { Id: 'u2', Person: 'jordan', Super: true };
        for (const doubt of [{ Removed: 'true' }, { Removed: 1 }, { Super: 'true' }, { Super: 0 }, { Person: 7 }, { Person: undefined }, { Id: 'u4' }, { Id: '' }]) {
            expect([doubt, ...withSecond({ ...jordan, ...doubt })]).toEqual([doubt, 'no', 'no']);
        }
        for (const gone of [{ Removed: true }, { Super: false }, { Super: null }, { Super: undefined }]) {
            expect([gone, ...withSecond({ ...jordan, ...gone })]).toEqual([gone, 'alone', 'no']);
        }
        expect(withSecond(jordan)).toEqual(['no', 'yes']);
    });

    test('a position whose id is missing or held twice puts nobody in charge', () => {
        for (const id of [undefined, '', 7]) {
            const c = two();
            c.positions[0].Id = id;
            expect([id, may(c, 'u3', open('kids'), DAY), may(c, 'u1', { do: 'ask', part: 'kids' }, DAY)]).toEqual([id, 'no', 'yes']);
        }
        const c = two();
        c.positions.push({ Id: 'h1', Part: 'pool' });
        expect(may(c, 'u3', open('kids'), DAY)).toBe('no');
    });
});

describe('the access question, odd input', () => {
    test('anything that is not records, an action or a day is a no, and nothing is thrown', () => {
        const odd = [undefined, null, 0, 1, true, '', 'x', [], {}, () => {}, Symbol('s'), 10n];
        for (const x of odd) {
            expect(may(x, 'u1', open('c'), DAY)).toBe('no');
            expect(may(center(), x, open('c'), DAY)).toBe('no');
            expect(may(center(), 'u1', x, DAY)).toBe('no');
            expect(may(center(), 'u1', open(x), DAY)).toBe('no');
            expect(may(center(), 'u1', open('c'), x)).toBe('no');
        }
    });

    test('lists that are not lists are empty, and entries that are not records are skipped', () => {
        const records = center();
        for (const list of ['parts', 'users', 'positions', 'letIns']) records[list] = [null, 7, 'u1', [], ...records[list]];
        records.positions.push({ Id: 'h2', Part: 'c', Holders: 'u1' });
        expect(may(records, 'u1', open('kids'), DAY)).toBe('yes');
        expect(may({ ...records, positions: { 0: records.positions[4] }, letIns: 'all' }, 'u1', open('kids'), DAY)).toBe('no');
    });

    test('a record that cannot be read is a no', () => {
        const records = center();
        Object.defineProperty(records, 'users', {
            get() {
                throw new Error('unreadable');
            }
        });
        expect(may(records, 'u1', open('c'), DAY)).toBe('no');
    });

    test.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'prototype'])('%s is an id like any other', (name) => {
        const records = JSON.parse(
            JSON.stringify({
                parts: [{ Id: name }],
                users: [{ Id: name, Person: name }],
                positions: [{ Id: name, Part: name, Holders: [{ User: name, From: '2026-12-01' }] }]
            })
        );
        expect(may(records, name, open(name), DAY)).toBe('yes');
        // The same name, in records that don't hold it, is nobody and nowhere.
        expect(may(center(), name, open('c'), DAY)).toBe('no');
        expect(may(center(), 'u1', open(name), DAY)).toBe('no');
        expect(may(center(), 'u1', { do: 'remove', user: name }, DAY)).toBe('no');
        expect(may(center(), 'u1', { do: name }, DAY)).toBe('no');
    });

    test('a key "__proto__" in JSON gives a record nothing', () => {
        const records = center();
        records.users = [JSON.parse('{ "Id": "u1", "Person": "p1", "__proto__": { "Super": true } }')];
        expect(may(records, 'u1', { do: 'runAccess' }, DAY)).toBe('no');
    });

    test('a day that is not a real date answers no to everything, and a leap day is one', () => {
        for (const day of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-12-00', '2026-1-05', '2026-12-07T00:00:00Z', ' 2026-12-07', '2026-12-07\n']) {
            expect([day, may(center(), 'u1', { do: 'runAccess' }, day)]).toEqual([day, 'no']);
        }
        expect(may(center(), 'u1', { do: 'runAccess' }, '2028-02-29')).toBe('yes');
    });

    test('a From that is not a real date, or a To that is not one and not blank, means it never runs', () => {
        const holding = (From, To) => {
            const records = center();
            records.positions[0].Holders = [{ User: 'u1', From, To }];
            return may(records, 'u1', open('c'), DAY);
        };
        expect(holding(DAY, DAY)).toBe('yes');
        expect(holding('2026-12-01', undefined)).toBe('yes');
        for (const from of [null, undefined, '', '2026-02-30', 20261201]) expect(holding(from, null)).toBe('no');
        for (const to of ['', '2027-02-30', 'never', 0, false]) expect(holding('2026-12-01', to)).toBe('no');
    });
});
