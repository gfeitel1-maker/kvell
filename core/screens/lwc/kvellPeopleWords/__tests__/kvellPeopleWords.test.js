import { PART } from 'c/kvellPart';
import { peopleView, listed } from 'c/kvellPeopleWords';
import { isToSeeAbout } from '../../../../door/changeAccess.ts';

const NOW = { now: Date.parse('2026-12-22T20:00:00Z') };
const names = { alex: 'Alex Example', casey: 'Casey Example', dana: 'Dana Example', jordan: 'Jordan Example', lee: 'Lee Example', morgan: 'Morgan Example', riley: 'Riley Example', sam: 'Sam Example' };
const person = (id, more = {}) => ({ id, name: names[id] ?? null, standing: 'user', ...more });
const hold = (User, more = {}) => ({ User, From: '2026-09-01', To: null, ...more });
const shows = (more) => ({ opens: [], to: [], who: 'user', person: null, removedAt: null, users: 8, ...more });

// What only this part does (these tests run with Salesforce's c/kvellPart).
const IN_SALESFORCE = (first) => PART.people.removing(first)[0];

/** A super admin's page, as the door gives it; `more` over it. */
const page = (more = {}) => ({
    ok: true, me: 'dana', day: '2026-12-22', zone: 'America/New_York',
    parts: [{ Id: 'maple', Under: null, Name: 'Maple' }, { Id: 'kids', Under: 'maple', Name: 'Children' }, { Id: 'early', Under: 'kids', Name: 'Early childhood' }, { Id: 'after', Under: 'kids', Name: 'After school' }],
    users: ['alex', 'jordan', 'lee', 'sam'].map((Id) => ({ Id, Person: Id })).concat(['dana', 'morgan'].map((Id) => ({ Id, Person: Id, Super: true }))),
    positions: [
        { Id: 'p-maple', Part: 'maple', Title: 'Executive Director', Holders: [hold('alex')] },
        { Id: 'p-kids', Part: 'kids', Title: 'Sr. Director', Holders: [hold('sam')] },
        { Id: 'p-early', Part: 'early', Title: 'Department admin', Holders: [hold('jordan'), hold('lee')] },
        { Id: 'p-after', Part: 'after', Title: 'Department admin', Holders: [] }
    ],
    letIns: [{ Id: 'l1', User: 'jordan', Part: 'after', From: '2026-09-01', To: '2027-06-30' }],
    requests: [], record: [], pointOut: [],
    people: ['alex', 'dana', 'jordan', 'lee', 'morgan', 'sam'].map((id) => person(id)).concat(person('riley', { standing: 'new' })),
    ...more
});
const view = (more) => peopleView(page(more), NOW);
const facts = (d) => Object.fromEntries(d.facts.map((f) => [f.name, f.isEmpty ? `${f.text}[Empty]` : f.text]));

test('names in a sentence', () => {
    expect([listed([]), listed(['A']), listed(['A', 'B']), listed(['A', 'B', 'C'])]).toEqual(['', 'A', 'A and B', 'A, B and C']);
});

describe('who opens what', () => {
    test('each part under the one above it, who is in charge, and who opens an empty one all the same', () => {
        const tree = view().tree();
        expect(tree.map((p) => [p.level, p.name, p.above])).toEqual([[0, 'Maple', ''], [1, 'Children', 'Under Maple'], [2, 'Early childhood', 'Under Children'], [2, 'After school', 'Under Children']]);
        expect(tree[2].positions).toEqual([{ id: 'p-early', title: 'Department admin', names: 'Jordan Example, Lee Example', isEmpty: false, holders: [{ id: 'jordan', name: 'Jordan Example', text: 'Jordan Example' }, { id: 'lee', name: 'Lee Example', text: 'Lee Example' }] }]);
        expect(tree[3]).toMatchObject({ positions: [{ names: 'nobody', isEmpty: true }], note: 'Still opened by positions above, and by one person let in by hand.' });
        expect(tree[2].note).toBe('');
    });

    test('a holder not begun, ended or turned off leaves the position empty, and is said as they are; no position at all says so', () => {
        const positions = [{ Id: 'p-after', Part: 'after', Title: null, Holders: [hold('lee', { From: '2027-01-04' }), hold('sam', { To: '2026-12-21' }), hold('jordan')] }];
        const people = page().people.map((p) => (p.id === 'jordan' ? { ...p, standing: 'off' } : p));
        const tree = view({ positions, people, letIns: [] }).tree();
        expect(tree[3]).toMatchObject({ positions: [{ title: 'In charge', names: 'Lee Example, from Jan 4, 2027; Jordan Example, sign-in turned off', isEmpty: true }], note: 'Nobody opens it now.' });
        expect(tree[0].note).toBe('It has no position to be in charge of it. Nobody opens it now.');
    });

    test('parts that only lead back to themselves are still listed, once', () => {
        const parts = [{ Id: 'a', Under: 'b', Name: 'A' }, { Id: 'b', Under: 'a', Name: 'B' }, { Id: 'c', Under: 'gone', Name: null }];
        expect(view({ parts, positions: [] }).tree().map((p) => p.name)).toEqual(['A department with no name', 'A', 'B']);
    });

    test('everyone let in to Kvell, by name, with what they have; none removed or only signing in; nobody removes themselves', () => {
        const v = view();
        expect(v.everyone().map((p) => [p.name, p.text, p.canRemove])).toEqual([
            ['Alex Example', 'Executive Director', true], ['Dana Example (you)', 'Super admin', false], ['Jordan Example', 'Early childhood, and let in to After school', true],
            ['Lee Example', 'Early childhood', true], ['Morgan Example', 'Super admin', true], ['Sam Example', 'Children', true]
        ]);
        expect(v.letInRows()).toEqual([{ id: 'l1', name: 'Jordan Example', text: 'After school, until Jun 30, 2027' }]);
        expect(v.superAdmins()).toEqual([{ id: 'dana', name: 'Dana Example (you)', text: 'Runs access. Holds no position.' }, { id: 'morgan', name: 'Morgan Example', text: 'Runs access. Holds no position.' }]);
        expect(v.kind).toBe('Signed in: Dana Example, super admin');
    });

    test('what only begins later is said to, with its day, and nobody is in charge before then', () => {
        const positions = page().positions.map((p) => (p.Id === 'p-after' ? { ...p, Holders: [hold('lee', { From: '2027-01-07' }), hold('morgan', { From: '2027-01-07', To: '2027-06-30' })] } : p));
        const letIns = [...page().letIns, { Id: 'l2', User: 'jordan', Part: 'kids', From: '2026-12-25', To: null }];
        const requests = [{ Id: 'r', Want: 'letIn', Part: 'after', User: 'riley', From: '2026-12-22', AskedBy: 'lee', AskedAt: '2026-12-22T19:10:00Z', may: 'yes', shows: shows({ who: 'new' }) }];
        const v = view({ positions, letIns, requests });
        const has = Object.fromEntries(v.everyone().map((p) => [p.id, p.text]));
        expect(has.lee).toBe('Early childhood, and After school from Jan 7, 2027');
        expect(has.jordan).toBe('Early childhood, and let in to After school, and let in to Children from Dec 25');
        expect(v.superAdmins()[1].text).toBe('Runs access. Also holds a position: Department admin, After school, from Jan 7, 2027 until Jun 30, 2027.');
        expect(facts(v.decision('r'))['Asked by']).toBe('Lee Example, in charge of Early childhood, Dec 22');
        const own = peopleView({ ...page({ positions }), me: 'lee', users: undefined }, NOW);
        expect(own.kind).toBe('Signed in: Lee Example, in charge of Early childhood');
    });

    test('another sign-in of the same person is said to be, and yours can\'t be removed; one Kvell can\'t read says so', () => {
        const users = [{ Id: 'dana', Person: 'D', Super: true }, { Id: 'morgan', Person: 'D' }, { Id: 'lee' }];
        const people = [person('dana'), person('morgan'), person('lee', { standing: 'unclear' })];
        const rows = view({ users, people, positions: [], letIns: [] }).everyone();
        expect(rows[0]).toMatchObject({ text: 'Super admin; also signs in as Morgan Example' });
        expect(rows[1].canRemove).toBe(false);
        expect(rows[1].text).toContain("Kvell can't read what they have");
        expect(rows[2]).toMatchObject({ name: 'Morgan Example (another sign-in of yours)', canRemove: false });
    });

    test('two people of one name are told apart by their email, or said to be two; one with no name is never shown by id', () => {
        const people = [person('dana'), { id: 'x1', name: 'Alex', standing: 'user', email: 'a@example.invalid' }, { id: 'x2', name: 'Alex', standing: 'user' }, { id: 'x3', name: null, standing: 'user' }];
        const v = view({ people });
        expect([v.nameOf('x1'), v.nameOf('x2'), v.nameOf('x3'), v.nameOf('nobody')]).toEqual(['Alex (a@example.invalid)', 'Alex (one of 2 with this name)', 'Someone with no name here', 'Someone with no name here']);
        expect(v.removal('x1').first).toBe('Alex (a@example.invalid)');
    });

    test('ACCESS-66 what is said of Salesforce comes only with its page: who sees past Kvell, and a check gone late', () => {
        expect(view().late).toBe('');
        const with_ = (sharesAt) => view({ salesforce: { from: 0, left: {}, sharesAt } }).late;
        expect(with_('2026-12-22T18:00:00Z')).toBe('');
        expect(with_('2026-12-22T16:00:00Z')).toContain('over 3 hours');
        expect(with_(null)).toContain('over 3 hours');
        const v = view({ salesforce: { from: 0, sharesAt: null, left: { gus: { sets: true, on: true }, hal: { group: true } }, seesAll: { count: 3, people: [{ name: 'Pat Example' }, { name: 'Kim Example' }] }, seenPast: { people: 1, most: [{ name: 'Lee Example', count: 3, first: ['Camp', 'Early childhood'] }] } } });
        expect(v.outside.join(' ')).toContain('Pat Example, Kim Example, and 1 more');
        expect(v.outside.join(' ')).toContain('Lee Example (Camp, Early childhood, and 1 more)');
        expect(v.leftBehind()).toMatchObject([{ canTry: true, lines: [expect.stringContaining('permission'), expect.stringContaining('account is still on')] }, { canTry: false, lines: [expect.stringContaining('through a group')] }]);
        expect(v.staysOf('jordan')).toEqual([]);
        expect(view().staysOf('jordan')).toHaveLength(1);
        expect(view({ people: page().people.map((p) => (p.id === 'jordan' ? { ...p, name: null } : p)) }).staysOf('jordan')[0]).toMatch(/^Someone with no name here's /);
    });
});

describe('a request', () => {
    const riley = { Id: 'r1', Want: 'hold', Position: 'p-after', User: 'riley', SameAs: null, From: '2027-01-04', To: null, AskedBy: 'sam', AskedAt: '2026-12-22T19:10:00Z', may: 'yes', shows: shows({ opens: ['after'], who: 'new' }) };

    test('waits with who it is for, what it asks and who asked; one about you is another\'s to decide', () => {
        const requests = [riley, { Id: 'r2', Want: 'letIn', Part: 'early', User: 'dana', AskedBy: 'alex', AskedAt: '2026-12-21T21:40:00Z', From: '2026-12-22', may: 'no', shows: shows() },
            { Id: 'r3', Want: 'super', User: 'lee', AskedBy: 'dana', AskedAt: '2026-12-21T21:40:00Z', may: 'no', shows: shows() }, { Id: 'r4', Want: 'letIn', Part: 'zzz', User: 'lee', AskedBy: 'sam', AskedAt: 'x', may: 'no', shows: shows() }];
        expect(view({ requests }).waiting()).toEqual([
            { id: 'r1', title: 'Riley Example: in charge of After school', line: 'Asked by Sam Example, Dec 22', isMine: false, canWithdraw: false, tag: '' },
            { id: 'r2', title: 'You: let in to Early childhood', line: 'Asked by Alex Example, Dec 21', isMine: true, canWithdraw: false, tag: 'Another super admin decides' },
            { id: 'r3', title: 'Lee Example: made a super admin', line: 'You asked, Dec 21', isMine: true, canWithdraw: true, tag: 'Another super admin decides' },
            { id: 'r4', title: 'Lee Example: let in to a department that is gone', line: 'Asked by Sam Example, ', isMine: false, canWithdraw: false, tag: "Can't be approved now" }
        ]);
    });

    test('is another super admin\'s to decide only when there is one who could', () => {
        const mine = { Id: 'r', Want: 'letIn', Part: 'early', User: 'dana', AskedBy: 'alex', AskedAt: '2026-12-21T21:40:00Z', From: '2026-12-22', may: 'no', shows: shows() };
        const tag = (r, more) => view({ requests: [{ ...mine, ...r }], ...more }).waiting()[0];
        expect(tag({})).toMatchObject({ isMine: true, tag: 'Another super admin decides' });
        // The other's sign-in is turned off; the other asked for it; it is for the other; a move that would open it to them.
        const off = { people: page().people.map((p) => (p.id === 'morgan' ? { ...p, standing: 'off' } : p)) };
        for (const [r, more] of [[{}, off], [{ AskedBy: 'morgan' }], [{ AskedBy: 'dana', User: 'morgan' }], [{ Want: 'place', AskedBy: 'dana', User: undefined, shows: shows({ who: null, to: ['morgan'] }) }]]) {
            expect(tag(r, more)).toMatchObject({ isMine: false, tag: "Can't be approved now" });
        }
        expect(view({ requests: [{ ...mine, AskedBy: 'morgan' }] }).decision('r').why).toContain("You can't approve a request of your own");
        expect(view({ requests: [mine], ...off }).decision('r').why).toContain("This can't be approved as things are now");
    });

    test('is decided on what a yes would open, and the yes says back what was shown just as it came', () => {
        const d = view({ requests: [riley] }).decision('r1');
        expect(facts(d)).toEqual({ 'Asked by': 'Sam Example, in charge of Children, Dec 22', For: 'Riley Example', 'Who that is': "Sam Example says this is someone new, not another sign-in of someone already here. Kvell can't tell, so please check. It has 8 sign-ins, with those of people removed before.", Starts: 'Jan 4, 2027', Ends: 'No end date', 'Riley could then': 'Open After school and plan in it', 'In charge now': '[Empty]' });
        expect(d).toMatchObject({ canApprove: true, notes: [], why: '' });
        expect(d.yes).toEqual({ do: 'decide', request: 'r1', yes: true, sameAs: null, shows: riley.shows });
        expect(d.yes.shows).toBe(riley.shows);
    });

    test('says who someone is said to be, and that they were removed before; decided alone, that too', () => {
        const same = { ...riley, SameAs: 'lee', may: 'alone', shows: shows({ opens: ['after', 'early'], who: 'sameAs', person: 'lee', removedAt: '2026-12-08T20:15:00Z' }) };
        const d = view({ requests: [same] }).decision('r1');
        expect(facts(d)).toMatchObject({ 'Who that is': "Sam Example says this is the same person as Lee Example. Kvell can't tell, so please check.", 'Removed before': 'Dec 8. A yes lets them back in.', 'Riley could then': 'Open After school and Early childhood and plan in them' });
        expect(d.notes[0]).toContain('you decide alone');
        expect(d.yes.sameAs).toBe('lee');
        expect(facts(view({ requests: [{ ...riley, shows: shows({ who: 'removed' }) }] }).decision('r1'))['Removed before']).toBe('Yes. A yes lets them back in.');
    });

    test('for someone already here says back no person; one that lapsed can only be refused; one gone is none', () => {
        const d = view({ requests: [{ ...riley, User: 'lee', may: 'no', shows: shows() }] }).decision('r1');
        expect(d.yes).not.toHaveProperty('sameAs');
        expect(d).toMatchObject({ canApprove: false, why: expect.stringContaining('You can refuse it') });
        expect(facts(d)['Lee could then']).toBe('Open nothing, as things are now');
        expect(view().decision('r1')).toBeNull();
    });

    test('to move a department names everyone it would open to; to be a super admin opens no department', () => {
        const move = { Id: 'm', Want: 'place', Part: 'after', Under: 'early', AskedBy: 'morgan', AskedAt: '2026-12-22T19:10:00Z', may: 'yes', shows: shows({ who: null, opens: ['after'], to: ['jordan', 'lee'] }) };
        const v = view({ requests: [move] });
        expect(v.waiting()[0].title).toBe('After school: moved under Early childhood');
        expect(facts(v.decision('m'))).toEqual({ 'Asked by': 'Morgan Example, super admin, Dec 22', Department: 'After school', 'Now under': 'Children', 'Would go under': 'Early childhood', 'It would open': 'After school', To: 'Jordan Example; Lee Example' });
        const out = view({ requests: [{ ...move, Under: null, shows: shows({ who: null }) }] }).decision('m');
        expect(facts(out)).toMatchObject({ 'Would go under': 'Nothing', To: 'Nobody new' });
        const top = view({ requests: [{ ...riley, Want: 'super', User: 'lee' }] }).decision('r1');
        expect(facts(top)['Lee could then']).toContain('It opens no department.');
    });
});

test('removing someone lists all that goes with them, and who stays', () => {
    const requests = [{ Id: 'r', Want: 'letIn', Part: 'early', User: 'jordan', AskedBy: 'sam' }, { Id: 's', Want: 'letIn', Part: 'after', User: 'lee', AskedBy: 'jordan' }];
    expect(view({ requests }).removal('jordan')).toEqual({
        id: 'jordan', name: 'Jordan Example', first: 'Jordan',
        now: ['Refuses Jordan from their next click.', 'Takes Jordan out of charge of Early childhood. Lee Example stays.', 'Ends the let-in to After school.', 'Closes the waiting request: Jordan Example, let in to Early childhood.', 'Closes the request they asked for: Lee Example, let in to After school.', IN_SALESFORCE('Jordan')],
        stays: ['The history.', 'Their job, if they have one here. Their department ends it.']
    });
    expect(view().removal('sam').now[1]).toBe('Takes Sam out of charge of Children. Nobody else is in charge there, so it will be empty.');
    expect(view().removal('morgan').now).toEqual(['Refuses Morgan from their next click.', 'Stops them being a super admin.', IN_SALESFORCE('Morgan')]);
    expect(view({ users: [{ Id: 'jordan', Person: 'J' }, { Id: 'lee', Person: 'J' }] }).removal('jordan').now[0]).toBe('Refuses Jordan from their next click, by each of their 2 sign-ins: Jordan Example, Lee Example.');
    expect(view().removal('nobody')).toBeNull();
});

describe('ending one thing someone has', () => {
    const holding = (position, user) => ({ do: 'end', position, user });

    test('a position: who stays in charge, what they no longer open, and that the rest stays', () => {
        expect(view().taking(holding('p-early', 'jordan'))).toEqual({
            title: 'Take Jordan Example out of charge of Early childhood?',
            now: ['Takes Jordan out of charge of Early childhood. Lee Example stays.', 'Jordan can no longer open Early childhood.', 'Jordan can no longer ask for others to get in there.'],
            stays: ['Anything else they have in Kvell.', 'The history.'],
            yes: 'End it', done: 'Ended. Jordan Example is no longer in charge of Early childhood.'
        });
        expect(view().taking(holding('p-kids', 'sam')).now).toEqual(['Takes Sam out of charge of Children. Nobody else is in charge there, so it will be empty.', 'Sam can no longer open Children, Early childhood and After school.', 'Sam can no longer ask for others to get in there.']);
    });

    test('a let-in, and what they still open by something else', () => {
        expect(view().taking({ do: 'end', letIn: 'l1' })).toMatchObject({
            title: 'Stop letting Jordan Example in to After school?', done: 'Ended. Jordan Example is no longer let in to After school.',
            now: ['Stops letting Jordan in to After school, until Jun 30, 2027.', 'Jordan can no longer open After school.']
        });
        const letIns = [...page().letIns, { Id: 'l2', User: 'jordan', Part: 'kids', From: '2026-09-01', To: null }];
        const one = view({ letIns }).taking({ do: 'end', letIn: 'l1' });
        expect(one.now).toEqual(['Stops letting Jordan in to After school, until Jun 30, 2027.']);
        expect(one.stays[0]).toBe('Jordan can still open After school, by something else they have here.');
        const both = view({ letIns }).taking({ do: 'end', letIn: 'l2' });
        expect(both.now[1]).toBe('Jordan can no longer open Children.');
        expect(both.stays[0]).toBe('Jordan can still open Early childhood and After school, by something else they have here.');
    });

    test('every time they hold it goes at once, and is said; one not begun opens nothing yet, and nor does one turned off', () => {
        const positions = page().positions.map((p) => (p.Id === 'p-after' ? { ...p, Holders: [hold('lee', { To: '2026-12-31' }), hold('lee', { From: '2027-09-01' })] } : p));
        const v = view({ positions });
        expect(v.tree()[3].positions[0].holders).toEqual([{ id: 'lee', name: 'Lee Example', text: 'Lee Example, until Dec 31; Lee Example, from Sep 1, 2027' }]);
        expect(v.taking(holding('p-after', 'lee')).now).toContain('Takes away each time they have there: until Dec 31; from Sep 1, 2027.');
        const later = view({ letIns: [{ Id: 'l3', User: 'lee', Part: 'after', From: '2027-01-04', To: null }] });
        expect(later.taking({ do: 'end', letIn: 'l3' }).now).toEqual(['Stops letting Lee in to After school, from Jan 4, 2027.']);
        const people = page().people.map((p) => (p.id === 'jordan' ? { ...p, standing: 'off' } : p));
        expect(view({ people }).taking({ do: 'end', letIn: 'l1' }).now).toHaveLength(1);
    });

    test('of your own, it says you; of someone with no name, never an id', () => {
        const letIns = [{ Id: 'l4', User: 'dana', Part: 'after', From: '2026-09-01', To: null }];
        const mine = view({ letIns }).taking({ do: 'end', letIn: 'l4' });
        expect([mine.title, ...mine.now, mine.done]).toEqual(['Stop letting yourself in to After school?', 'Stops letting you in to After school.', 'You can no longer open After school.', 'Ended. You are no longer let in to After school.']);
        expect(mine.own).toEqual(['after']);
        const people = page().people.map((p) => (p.id === 'jordan' ? { ...p, name: null } : p));
        expect(view({ people }).taking({ do: 'end', letIn: 'l1' }).now[1]).toBe('They can no longer open After school.');
    });

    test('who stays is only whoever is in charge now: one still to begin is said with their day, one turned off not at all', () => {
        const early = (Holders) => page().positions.map((p) => (p.Id === 'p-early' ? { ...p, Holders } : p));
        const later = early([hold('jordan'), hold('lee', { From: '2027-09-01' })]);
        const gone = 'Takes Jordan out of charge of Early childhood. Nobody else is in charge there, so it will be empty.';
        expect(view({ positions: later }).taking(holding('p-early', 'jordan')).now[0]).toBe(`${gone} Lee Example is in charge from Sep 1, 2027.`);
        expect(view({ positions: later }).removal('jordan').now[1]).toBe(`${gone} Lee Example is in charge from Sep 1, 2027.`);
        const people = page().people.map((p) => (p.id === 'lee' ? { ...p, standing: 'off' } : p));
        expect(view({ people }).taking(holding('p-early', 'jordan')).now[0]).toBe(gone);
        // One that hasn't begun is said to be, and takes nothing from today.
        expect(view({ positions: later }).taking(holding('p-early', 'lee')).now).toEqual(['Takes Lee out of charge of Early childhood, from Sep 1, 2027. Jordan Example stays.']);
        expect(view({ positions: early([hold('lee', { From: '2027-09-01' })]) }).taking(holding('p-early', 'lee')).now).toEqual(['Takes Lee out of charge of Early childhood, from Sep 1, 2027. Nobody is in charge there now.']);
    });

    test('what the same person opens by another sign-in is said, and another sign-in of yours is said to be', () => {
        const users = [...page().users.filter((u) => u.Id !== 'lee'), { Id: 'lee', Person: 'jordan' }, { Id: 'riley', Person: 'dana' }];
        const letIns = [...page().letIns, { Id: 'l5', User: 'lee', Part: 'after', From: '2026-09-01', To: null }, { Id: 'l6', User: 'riley', Part: 'after', From: '2026-09-01', To: null }];
        const v = view({ users, letIns, people: page().people.map((p) => (p.id === 'riley' ? { ...p, standing: 'user' } : p)) });
        const one = v.taking({ do: 'end', letIn: 'l1' });
        expect(one.now).toEqual(['Stops letting Jordan in to After school, until Jun 30, 2027.']);
        expect(one.stays[0]).toBe('Jordan can still open After school, by another sign-in of theirs.');
        expect(v.taking({ do: 'end', letIn: 'l6' })).toMatchObject({ title: 'Stop letting Riley Example (another sign-in of yours) in to After school?' });
        expect(v.taking({ do: 'end', letIn: 'l6' })).not.toHaveProperty('own');
        // In charge there by both: the other may still ask, so nothing says they can't.
        const both = view({ users }).taking(holding('p-early', 'jordan'));
        expect(both.now).toEqual(['Takes Jordan out of charge of Early childhood. Lee Example stays.']);
        expect(both.stays[0]).toBe('Jordan can still open Early childhood, by another sign-in of theirs.');
    });

    test('a request they made there that can then only be refused is said, and none of a super admin, who may still ask', () => {
        const requests = [{ Id: 'r', Want: 'letIn', Part: 'after', User: 'lee', AskedBy: 'sam' }, { Id: 's', Want: 'hold', Position: 'p-maple', User: 'lee', AskedBy: 'sam' }, { Id: 't', Want: 'letIn', Part: 'after', User: 'lee', AskedBy: 'alex' }];
        expect(view({ requests }).taking(holding('p-kids', 'sam')).now.filter((l) => l.startsWith('Leaves'))).toEqual(['Leaves a request they made that can then only be refused: Lee Example, let in to After school.']);
        const positions = page().positions.map((p) => (p.Id === 'p-kids' ? { ...p, Holders: [hold('morgan')] } : p));
        expect(view({ positions }).taking(holding('p-kids', 'morgan')).now.join(' ')).not.toContain('ask for others');
    });

    test('gone meanwhile, or over, there is nothing to end', () => {
        const letIns = [{ Id: 'l1', User: 'jordan', Part: 'after', From: '2026-09-01', To: '2026-12-21' }];
        for (const t of [holding('p-early', 'sam'), holding('nowhere', 'jordan'), { do: 'end', letIn: 'l1' }, { do: 'end', letIn: 'l9' }]) expect(view({ letIns }).taking(t)).toBeNull();
        expect(view({ people: [person('dana'), person('jordan', { standing: 'removed' })] }).taking({ do: 'remove', user: 'jordan' })).toBeNull();
    });
});

describe('stepping down', () => {
    const down = { do: 'stepDown' };

    test('what goes, what stays, and that it can\'t be undone by oneself', () => {
        const requests = [{ Id: 'r', Want: 'super', User: 'lee', AskedBy: 'dana' }, { Id: 's', Want: 'super', User: 'sam', AskedBy: 'morgan' }, { Id: 't', Want: 'letIn', Part: 'after', User: 'lee', AskedBy: 'dana' }];
        const letIns = [{ Id: 'l4', User: 'dana', Part: 'after', From: '2026-09-01', To: null }];
        expect(view({ requests, letIns }).taking(down)).toEqual({
            title: 'Step down as a super admin?', yes: 'Step down', done: 'You are no longer a super admin.', own: [],
            now: ['Stops you being a super admin. You can no longer decide who has access, remove people or see the access record.', 'Closes the waiting request: Lee Example, made a super admin.', "You can't undo it yourself: a super admin would have to ask for you again."],
            stays: ['You stay let in to After school.', 'The history.']
        });
        expect(view().taking(down).now[1]).toMatch(/^Kvell then opens nothing to you/);
    });

    test('what of yours only begins later is said with its day, and opens nothing until then', () => {
        const letIns = [{ Id: 'l4', User: 'dana', Part: 'after', From: '2027-09-01', To: null }];
        const take = view({ letIns }).taking(down);
        expect(take.now[1]).toBe('Kvell then opens nothing to you until what you have begins.');
        expect(take.stays).toEqual(['You are let in to After school from Sep 1, 2027.', 'The history.']);
    });

    test('what another sign-in of yours has while it is turned off isn\'t said to stay', () => {
        const users = [...page().users, { Id: 'riley', Person: 'dana' }];
        const letIns = [{ Id: 'l6', User: 'riley', Part: 'after', From: '2026-09-01', To: null }];
        const people = page().people.map((p) => (p.id === 'riley' ? { ...p, standing: 'off' } : p));
        expect(view({ users, letIns, people }).taking(down).stays).toEqual(['The history.']);
    });

    test('only while another super admin who can sign in is left, whoever else has a sign-in of yours', () => {
        expect(view().canStepDown).toBe(true);
        const off = page().people.map((p) => (p.id === 'morgan' ? { ...p, standing: 'off' } : p));
        const same = page().users.map((u) => (u.Id === 'morgan' ? { ...u, Person: 'dana' } : u));
        for (const more of [{ people: off }, { users: same }]) {
            expect(view(more).canStepDown).toBe(false);
            expect(view(more).taking(down)).toBeNull();
        }
        expect(peopleView({ ...page(), me: 'lee', users: undefined }, NOW).canStepDown).toBe(false);
    });
});

describe('the access record', () => {
    const At = '2026-12-22T19:10:00Z';
    const want = { Want: 'hold', Position: 'p-after', User: 'riley', From: '2027-01-04', To: null, AskedBy: 'sam', AskedAt: At };
    const said = (e, more = {}) => {
        const [r] = view({ record: [e], ...more }).record(10).rows;
        return [r.head, r.line, ...r.details];
    };

    test('what a center was moved over with, in as many entries as it took, and who was named from the account itself', () => {
        expect(said({
            At, By: 'morgan', What: 'moved', Parts: [{ Id: 'early', Under: 'maple' }], Users: [{ Id: 'dana', Person: 'dana', Super: true }, { Id: 'lee', Person: 'lee', Super: false }],
            Positions: [{ Id: 'p-early', Part: 'early', Title: 'Department admin', Holders: [hold('jordan'), hold('lee')] }, { Id: 'p-after', Part: 'after', Title: 'Department admin', Holders: [] }],
            LetIns: [{ Id: 'l1', User: 'sam', Part: 'after' }, { Id: 'l2', User: 'riley', Part: 'after' }], LeftOut: [{ User: 'alex', Parts: ['early', 'after'], Why: 'leftOut' }]
        })).toEqual([
            'Moved to People and access', 'Morgan Example moved this center over · Dec 22, 2:10 PM', 'Super admins: Dana Example', 'In charge of Early childhood: Jordan Example and Lee Example',
            'Let in to After school: Sam Example and Riley Example', 'Alex Example no longer opens Early childhood and After school'
        ]);
        // A center of one location gives the whole center its name.
        const one = [{ Id: 'top', Name: 'Maple', Under: null }, { Id: 'only', Name: 'Maple', Under: 'top' }];
        const both = [{ Id: 'p1', Part: 'top', Holders: [hold('dana')] }, { Id: 'p2', Part: 'only', Holders: [hold('lee')] }];
        expect(said({ At, By: 'morgan', What: 'moved', Parts: one, Positions: both }, { parts: one }).slice(2)).toEqual(['In charge of the whole center: Dana Example', 'In charge of Maple: Lee Example']);
        expect(said({ At, By: 'morgan', What: 'moved' })).toEqual(['Moved to People and access', 'Morgan Example moved this center over · Dec 22, 2:10 PM']);
        expect(said({ At, By: 'casey', What: 'named', User: 'dana', Account: 'salesforce' }, { people: page().people.concat(person('casey')) })).toEqual(['Dana Example, the first super admin', 'Casey Example, who runs the Salesforce account, named them · Dec 22, 2:10 PM']);
    });

    test('what the way back in writes: who was named and by whom where that is known, the copy put back, one that came to nothing, and all of it seen', () => {
        const named = { At, What: 'named', User: 'riley', WayBack: true };
        const people = page().people.concat(person('casey'));
        expect(said({ ...named, By: 'casey', Account: 'salesforce', NewPerson: true }, { people })).toEqual(['Riley Example made a super admin from the account', 'Casey Example, who runs the Salesforce account, named them · Dec 22, 2:10 PM', 'Someone new to Kvell']);
        expect(said({ ...named, Back: true, LetIns: [{ Part: 'after', User: 'riley' }] })).toEqual(['Riley Example made a super admin from the account', 'Dec 22, 2:10 PM', "Named from the Salesforce account. Kvell can't tell by whom.", 'Let back in after being removed', 'Was let in to After school']);
        expect(said({ At, By: 'casey', What: 'putBack', Account: 'salesforce' }, { people })).toEqual(["Who has access was put back from Kvell's own copy", 'Casey Example, who runs the Salesforce account, put it back · Dec 22, 2:10 PM']);
        expect(said({ At, By: 'casey', What: 'putBack', Account: 'salesforce', Behind: true }, { people })[2]).toBe('The copy was behind, so nobody in it kept what they had. Ask for each of them again.');
        expect(said({ At, What: 'triedToName', Account: 'cloudflare' })).toEqual(['Someone who runs the Salesforce account tried to name a new super admin', 'Nobody was named · Dec 22, 2:10 PM']); // the words are the part's own
        expect(said({ At, By: 'dana', What: 'seen' })).toEqual(['What was done from the account was seen', 'Dana Example said they have seen it · Dec 22, 2:10 PM']);
    });

    describe('what waits to be seen', () => {
        const named = (User, By) => ({ At, ...(By ? { By } : {}), What: 'named', User, Account: 'salesforce', WayBack: true });
        const tried = { At, What: 'triedToName', Account: 'cloudflare' };

        test('newest first, and the newest place to say; nothing for anyone else, or with nothing waiting', () => {
            const record = [{ At, By: 'dana', What: 'steppedDown' }, named('morgan'), tried];
            expect(view({ record, toSee: [1, 2] }).toSee()).toMatchObject({ to: 2, older: 0, canSay: true, rows: [{ key: '2' }, { key: '1', head: 'Morgan Example made a super admin from the account' }] });
            expect([view({ record, toSee: [] }).toSee(), view({ record }).toSee(), view({ record, toSee: [1], users: undefined }).toSee()]).toEqual([null, null, null]);
        });

        test('one it is about is told so just where the door would refuse them, by any sign-in and whoever is turned off', () => {
            const users = [...page().users, { Id: 'dana2', Person: 'dana' }];
            const people = page().people.concat(person('dana2'));
            const turnedOff = people.map((p) => (p.id === 'morgan' ? { ...p, standing: 'off' } : p));
            const removed = { users: users.map((u) => (u.Id === 'morgan' ? { ...u, Removed: true } : u)), people: people.map((p) => (p.id === 'morgan' ? { ...p, standing: 'removed' } : p)) };
            for (const [record, more, canSay] of [
                [[tried], {}, true], [[named('morgan')], {}, true], [[named('dana')], {}, false], [[named('dana2')], {}, false], [[named('riley', 'dana')], {}, false],
                [[named('dana'), tried], {}, false], [[named('dana')], { people: turnedOff }, false], [[named('dana', 'morgan')], {}, true], [[named('dana')], removed, true]
            ]) {
                const given = { users, people, record, toSee: record.map((_, i) => i), ...more };
                expect([record, view(given).toSee().canSay]).toEqual([record, canSay]);
                expect([record, isToSeeAbout({ users: given.users, record }, 'dana')]).toEqual([record, !canSay]);
            }
        });

        test('where some of it is in older entries the page can\'t tell, so the door is asked', () => {
            const salesforce = { from: 7, sharesAt: null };
            expect(view({ record: [named('dana')], toSee: [3, 7], salesforce }).toSee()).toMatchObject({ older: 1, to: 7, canSay: true, rows: [{ key: '7' }] });
        });
    });

    test('what the move left to do there, for a super admin alone, until nothing is', () => {
        const left = (moveLeft, more = {}) => view({ salesforce: { from: 0, sharesAt: '2026-12-22T19:30:00Z', moveLeft }, ...more }).moveUnfinished();
        expect(left([{ What: 'location', Location: 'early' }, { What: 'matching' }])).toMatchObject({ title: "The move isn't finished in Salesforce", isByHand: false, steps: [{ title: 'Early childhood still has its old owner or shares in Salesforce' }] });
        expect(left([{ What: 'oldPermission', User: 'lee', Group: 'Office Staff' }])).toMatchObject({ isByHand: true, steps: [{ title: 'Lee Example still has the old permission', lines: [expect.stringMatching(/only whoever runs the Salesforce account can take it away/), expect.stringMatching(/^They do it in Salesforce: Setup.*Then press "Check again"\.$/)] }] });
        expect([left([]), left(undefined), view().moveUnfinished(), left([{ What: 'job' }], { users: undefined })]).toEqual([null, null, null, null]);
    });

    test('every kind of entry in words, with what went with it', () => {
        expect(said({ At, By: 'sam', What: 'asked', ...want })).toEqual(['Riley Example in charge of After school', 'Sam Example asked · Dec 22, 2:10 PM', 'Jan 4, 2027, no end date']);
        expect(said({ At, By: 'dana', What: 'approved', ...want, NewPerson: true })).toEqual(['Riley Example in charge of After school', 'Dana Example approved, Sam Example asked · Dec 22, 2:10 PM', 'Jan 4, 2027, no end date', 'Someone new to Kvell']);
        expect(said({ At, By: 'dana', What: 'approved', Want: 'super', User: 'morgan', AskedBy: 'dana', Alone: true, Back: true, SameAs: 'lee' })).toEqual(['Morgan Example made a super admin', 'Dana Example asked and approved · Dec 22, 2:10 PM', 'Let back in after being removed', 'The same person as Lee Example']);
        expect(said({ At, By: 'dana', What: 'refused', ...want, User: 'gone' })[0]).toBe("Sam Example's request: someone with no name here in charge of After school");
        expect(said({ At, By: 'sam', What: 'withdrew', ...want }).slice(0, 2)).toEqual(['Own request: Riley Example in charge of After school', 'Sam Example withdrew it · Dec 22, 2:10 PM']);
        expect(said({ At, By: 'dana', What: 'ended', LetIn: 'l1', User: 'lee', Part: 'after' })[0]).toBe('Lee Example no longer let in to After school');
        expect(said({ At, By: 'dana', What: 'ended', Position: 'p-early', User: 'lee' })[0]).toBe('Lee Example no longer in charge of Early childhood');
        expect(said({ At, By: 'dana', What: 'removed', User: 'lee', Holders: [{ Position: 'p-early', User: 'lee' }], LetIns: [{ Part: 'after', User: 'lee' }], Requests: [{ ...want }] })).toEqual(['Lee Example', 'Dana Example removed them · Dec 22, 2:10 PM', 'Lee Example was in charge of Early childhood', 'Was let in to After school', 'Closed the request: Riley Example, in charge of After school']);
        expect(said({ At, By: 'dana', What: 'steppedDown' })[0]).toBe('Dana Example no longer a super admin');
        expect(said({ At, By: 'dana', What: 'addedPosition', Part: 'after', Title: 'Lead', Position: 'p9' })[0]).toBe('A new position at After school: Lead');
        expect(said({ At, By: 'dana', What: 'addedPart', Part: 'after' })[0]).toBe('After school, a new department');
        expect(said({ At, By: 'dana', What: 'removedPart', Part: 'gone', Name: 'Swim', Positions: [{ Position: 'p8', Title: 'Lead' }] })).toEqual(['Swim, a department removed', 'Dana Example removed it · Dec 22, 2:10 PM', 'Its position went: Lead']);
    });

    test('an entry it has no words for, or can\'t read, is still there; a part gone since keeps its name', () => {
        expect(said({ At, By: 'dana', What: 'somethingNew' })[0]).toBe('A change this version of Kvell has no words for');
        expect(view({ record: [null] }).record(10).rows[0].head).toBe("An entry Kvell can't read");
        const record = [{ At, By: 'sam', What: 'asked', ...want, Want: 'letIn', Part: 'swim' }, { At, By: 'dana', What: 'removedPart', Part: 'swim', Name: 'Swim', Positions: [{ Position: 'p8', Title: 'Lead' }] }, { At, By: 'dana', What: 'asked', ...want, Position: 'p8' }];
        expect(view({ record }).record(10).rows.map((r) => r.head)).toEqual(['Riley Example in charge of Swim', 'Swim, a department removed', 'Riley Example let in to Swim']);
    });

    test('newest first, some at a time, and more while there are any, here or older', () => {
        const record = [1, 2, 3].map((n) => ({ At: `2026-12-0${n}T15:00:00Z`, By: 'dana', What: 'steppedDown' }));
        const v = view({ record });
        expect(v.record(2)).toMatchObject({ isMore: true, rows: [{ key: '2' }, { key: '1' }] });
        expect(v.record(3).isMore).toBe(false);
        expect(view({ record, salesforce: { from: 7, sharesAt: null } }).record(3)).toMatchObject({ isMore: true, rows: [{ key: '9' }, { key: '8' }, { key: '7' }] });
    });

    test('a super admin made by one alone is pointed out, and one in an older entry counted', () => {
        const record = [{ At, By: 'dana', What: 'approved', Want: 'super', User: 'morgan', AskedBy: 'dana', Alone: true }];
        expect(view({ record, pointOut: [0] }).madeAlone()).toMatchObject({ older: 0, rows: [{ head: 'Morgan Example made a super admin' }] });
        expect(view({ record, pointOut: [3, 7], salesforce: { from: 7, sharesAt: null } }).madeAlone()).toMatchObject({ older: 1, rows: [{ key: '7' }] });
    });

    test('a time zone the browser doesn\'t know, or none, still says a day', () => {
        const record = [{ At, By: 'dana', What: 'steppedDown' }];
        expect(view({ record, zone: 'Mars/Base' }).record(1).rows[0].line).toMatch(/Dec 2[23]/);
        expect(view({ record, zone: undefined }).record(1).rows[0].line).toMatch(/Dec 2[23]/);
    });
});

describe('asking', () => {
    test('someone in charge asks for each part on their page, and says nothing of others', () => {
        const mine = { ok: true, me: 'sam', day: '2026-12-22', zone: 'America/New_York', parts: page().parts.slice(1), positions: page().positions.slice(1), requests: [], people: page().people };
        const v = peopleView(mine, NOW);
        expect(v.places().map((p) => p.name)).toEqual(['Children', 'Early childhood', 'After school']);
        expect(v.places()[1].positions).toEqual([{ id: 'p-early', label: 'In charge of Early childhood' }]);
        expect([v.isAll, v.kind]).toEqual([false, 'Signed in: Sam Example, in charge of Children']);
        expect(v.tree()[2].note).toBe('');
    });

    test('someone in charge is told who can open each part on their page, and only by which way; a super admin\'s page has none', () => {
        const people = [person('lee'), person('sam'), person('alex'), person('jordan'), { id: 'x', name: null, standing: 'user' }];
        const openers = [{ part: 'early', people: [{ id: 'lee', how: 'inCharge' }, { id: 'sam', how: 'above' }, { id: 'x', how: 'above' }, { id: 'jordan', how: 'letIn' }] }, { part: 'z', people: [] }];
        const mine = { ok: true, me: 'lee', day: '2026-12-22', zone: 'America/New_York', parts: [{ Id: 'early', Name: 'Early childhood' }, { Id: 'z', Name: null }], positions: [], requests: [], openers, people };
        const cards = peopleView(mine, NOW).openers();
        expect(cards.map((c) => [c.id, c.title])).toEqual([['early', 'Who can open Early childhood'], ['z', 'Who can open a department with no name']]);
        expect(cards[0].people.map((p) => [p.name, p.text])).toEqual([
            ['Lee Example (you)', 'In charge of Early childhood'], ['Sam Example', 'Through a position above'], ['Someone with no name here', 'Through a position above'], ['Jordan Example', 'Let in by hand']
        ]);
        expect(view().openers()).toEqual([]);
    });

    test('a super admin asks only where nobody is in charge, for a part they are in charge of, or anywhere when alone', () => {
        expect(view().places()).toEqual([]);
        const open = { positions: page().positions.map((p) => (p.Part === 'early' ? p : { ...p, Holders: [] })) };
        expect(view(open).places().map((p) => p.name)).toEqual(['Maple', 'Children', 'After school']);
        const only = { users: page().users.filter((u) => u.Id !== 'morgan') };
        expect(view(only).places()).toHaveLength(4);
        // One whose sign-in is turned off decides nothing, so the other is the only one.
        expect(view({ people: page().people.map((p) => (p.id === 'morgan' ? { ...p, standing: 'off' } : p)) }).places()).toHaveLength(4);
        expect(view({ positions: page().positions.concat({ Id: 'p2', Part: 'early', Title: 'Lead', Holders: [hold('dana')] }) }).places().map((p) => p.positions.map((x) => x.label))).toEqual([['In charge of Early childhood, as Department admin', 'In charge of Early childhood, as Lead']]);
    });

    test('anyone who can sign in, or was removed, can be asked for; someone new may be anyone here', () => {
        const people = [person('dana'), person('lee', { standing: 'off' }), person('sam', { standing: 'removed' }), person('riley', { standing: 'new' }), person('alex', { standing: 'unclear' }), { id: 'x', name: null, standing: 'new' }];
        const v = view({ people });
        expect(v.choices().map((c) => [c.name, c.standing])).toEqual([['Dana Example (you)', 'user'], ['Riley Example', 'new'], ['Sam Example', 'removed']]);
        expect(v.alreadyHere().map((c) => c.name)).toEqual(['Dana Example (you)', 'Lee Example', 'Sam Example, removed']);
    });
});

describe('a name taken out', () => {
    const At = '2026-12-22T19:10:00Z';
    const removed = (Id, more = {}) => ({ Id, Person: Id, Super: false, Removed: true, ...more });
    const erased = (id, removedAt, more = {}) => ({ id, name: null, standing: 'removed', erased: true, removedAt, ...more });
    /** A page with these people removed too: `gone`, [the entry in users, the person] each. */
    const without = (gone, more = {}) => view({ users: [...page().users, ...gone.map(([u]) => u)], people: [...page().people, ...gone.map(([, p]) => p)], ...more });
    const pat = [removed('pat', { Erased: true }), erased('pat', '2027-01-04T15:00:00Z')];
    const kim = [removed('kim', { Erased: true }), erased('kim', '2026-12-08T15:00:00Z')];

    test('one is an erased person; several are told apart by the day they were removed, and by a number where that is the same', () => {
        expect(without([pat]).nameOf('pat')).toBe('an erased person');
        const v = without([pat, kim]);
        expect([v.nameOf('pat'), v.nameOf('kim')]).toEqual(['an erased person (removed Jan 4, 2027)', 'an erased person (removed Dec 8)']);
        const lou = [removed('lou', { Erased: true }), erased('lou', '2026-12-08T21:00:00Z')];
        const three = without([kim, pat, lou]);
        expect(['kim', 'lou', 'pat'].map(three.nameOf)).toEqual(['an erased person (removed Dec 8, 1 of 2 that day)', 'an erased person (removed Dec 8, 2 of 2 that day)', 'an erased person (removed Jan 4, 2027)']);
        // Two sign-ins of one person are that one person; a removal the record says nothing of leaves only the number.
        const both = without([kim, [removed('kim2', { Person: 'kim', Erased: true }), erased('kim2', '2026-12-08T15:00:00Z')]]);
        expect([both.nameOf('kim'), both.nameOf('kim2')]).toEqual(['an erased person', 'an erased person']);
        expect(without([[kim[0], erased('kim', null)], [pat[0], erased('pat', null)]]).nameOf('pat')).toBe('an erased person (2 of 2)');
    });

    test('every line of the record says so, old ones too, and none a name the door gives again', () => {
        const again = [pat[0], { ...pat[1], name: 'Pat Example', email: 'pat@example.invalid' }];
        const want = { Want: 'letIn', Part: 'after', User: 'pat', From: '2026-12-22', To: null, AskedBy: 'sam', AskedAt: At };
        const record = [
            { At, By: 'pat', What: 'asked', ...want, User: 'lee', AskedBy: 'pat' }, { At, By: 'dana', What: 'refused', ...want, AskedBy: 'pat' }, { At, By: 'pat', What: 'approved', ...want, User: 'lee', SameAs: 'pat' },
            { At, By: 'dana', What: 'removed', User: 'pat', LetIns: [{ Part: 'after', User: 'pat' }], Requests: [want] }, { At, By: 'dana', What: 'erasedName', User: 'pat' }, { At, By: 'pat', What: 'steppedDown' }
        ];
        for (const gone of [pat, again]) {
            const rows = without([gone], { record }).record(10).rows.map((r) => [r.head, r.line, ...r.details]).reverse();
            const when = ' · Dec 22, 2:10 PM';
            expect(rows).toEqual([
                ['Lee Example let in to After school', `An erased person asked${when}`, 'Dec 22, no end date'],
                ['The request of an erased person: an erased person let in to After school', `Dana Example refused${when}`, 'Dec 22, no end date'],
                ['Lee Example let in to After school', `An erased person approved, Sam Example asked${when}`, 'Dec 22, no end date', 'The same person as an erased person'],
                ['An erased person', `Dana Example removed them${when}`, 'Was let in to After school', 'Closed the request: an erased person, let in to After school'],
                ['An erased person', `Dana Example took their name out${when}`],
                ['An erased person no longer a super admin', `An erased person stepped down${when}`]
            ]);
        }
    });

    test('only the list to ask from says the name of one who can sign in again; whoever decides is told a yes puts it back', () => {
        const back = [pat[0], { ...pat[1], name: 'Pat Example' }];
        const v = without([back, kim, [removed('kim2', { Person: 'kim', Erased: true }), erased('kim2', '2026-12-08T15:00:00Z')]]);
        expect(v.choices().filter((c) => c.standing === 'removed')).toEqual([{ id: 'pat', name: 'Pat Example, removed Jan 4, 2027, name taken out', standing: 'removed' }]);
        expect(v.alreadyHere().filter((c) => c.standing === 'removed').map((c) => c.name)).toEqual(['An erased person (removed Dec 8), removed', 'An erased person (removed Jan 4, 2027), removed']);

        const request = { Id: 'r', Want: 'letIn', Part: 'after', User: 'pat', From: '2026-12-22', AskedBy: 'sam', AskedAt: At, may: 'yes', shows: shows({ who: 'removed', opens: ['after'], person: 'pat', removedAt: '2027-01-04T15:00:00Z' }) };
        const asked = without([back], { requests: [request] });
        expect(asked.waiting()[0].title).toBe('An erased person: let in to After school');
        expect(facts(asked.decision('r'))).toMatchObject({ For: 'An erased person', 'Removed before': 'Jan 4, 2027. A yes lets them back in.', 'Name taken out': 'Yes. A yes puts it back, on the old lines of the access record too.', 'They could then': 'Open After school and plan in it' });
        // By a new sign-in said to be theirs, that is told too; and of nobody else.
        const same = without([kim], { requests: [{ ...request, User: 'riley', SameAs: 'kim', shows: shows({ who: 'sameAs', person: 'kim', removedAt: '2026-12-08T15:00:00Z' }) }] });
        expect(facts(same.decision('r'))).toMatchObject({ 'Who that is': "Sam Example says this is the same person as an erased person. Kvell can't tell, so please check.", 'Name taken out': expect.any(String) });
        expect(facts(without([kim], { requests: [{ ...request, User: 'riley', shows: shows({ who: 'new' }) }] }).decision('r'))).not.toHaveProperty('Name taken out');
        // Let back in by it, their old sign-in, whose name is forgotten, is said by the new one's.
        expect(without([[{ Id: 'kim', Person: 'kim' }, { id: 'kim', name: null, standing: 'user' }], [{ Id: 'kim2', Person: 'kim' }, { id: 'kim2', name: 'Kim Example', standing: 'user' }]]).nameOf('kim')).toBe('Kim Example');
    });

    test('can be done for whoever is removed by every sign-in, and is known by a name', () => {
        const named = (id, name, more) => [removed(id, more), { id, name, standing: 'removed' }];
        const record = [{ At: '2026-12-08T15:00:00Z', By: 'dana', What: 'removed', User: 'gus2' }];
        const v = without([
            named('gus', 'Gus Example'), named('gus2', 'G Example', { Person: 'gus' }), named('noname', null), kim, [pat[0], { ...pat[1], name: 'Pat Example' }],
            named('alexold', 'Alex Old', { Person: 'alex' }) // Alex is still here, by another sign-in
        ], { record });
        expect(v.removedPeople().map((p) => [p.id, p.name, p.text, p.isAgain])).toEqual([
            ['pat', 'An erased person (removed Jan 4, 2027)', 'Kvell knows their name again, as they can sign in. It can be taken out again.', true],
            ['gus', 'Gus Example', 'Removed Dec 8; also signed in as G Example', false]
        ]);
        const card = v.taking({ do: 'eraseName', user: 'gus' });
        expect(card).toMatchObject({ title: "Take Gus Example's name out?", yes: 'Take their name out', done: 'Taken out. Kvell now says "an erased person" in place of their name.' });
        expect(card.now[0]).toBe('Says "an erased person" in place of their name everywhere on People and access, in the old lines of the access record too, for each of their 2 sign-ins: Gus Example, G Example.');
        expect(card.now).toEqual(expect.arrayContaining(PART.people.nameOut));
        expect(card.stays).toEqual(['The history of each department: it still says who made each past change.', 'The messages they sent: each still says who sent it.', "Their job's record, if they have one here. You can erase it under \"Erase a person's details\" on this page.", ...PART.people.nameStays, 'Kvell files already saved.']);
        const again = v.taking({ do: 'eraseName', user: 'pat' });
        expect(again).toMatchObject({ title: 'Take their name out again?', yes: 'Take it out again' });
        expect(JSON.stringify(again)).not.toContain('Pat Example');
        for (const user of ['kim', 'noname', 'alexold', 'lee', 'nobody']) expect([user, v.taking({ do: 'eraseName', user })]).toEqual([user, null]);
    });

    test('what Salesforce shows them is said of an erased person', () => {
        const v = without([pat], { salesforce: { from: 0, sharesAt: null, left: { pat: { on: true } }, seesAll: { count: 1, people: [{ id: 'pat', name: null }] }, seenPast: { people: 1, most: [{ id: 'pat', name: null, count: 1, first: ['Camp'] }] } } });
        expect(v.outside.join(' ')).toContain('all data: an erased person.');
        expect(v.outside.join(' ')).toContain('an erased person (Camp)');
        expect(v.leftBehind()[0].name).toBe('An erased person');
    });
});
