// The words of the move's page, over facts worked out by the move's own rules (centers/move.js); every name is invented.
import { moveView } from 'c/kvellMoveWords';
import { playMove } from 'kvell-test/centers/move';

const NOW = Date.parse('2026-12-07T14:00:00Z');
const ZONE = 'America/New_York';
const person = (Id, Name, more = {}) => ({ Id, Name, Email: `${Id}@example.com`, Uses: 'yes', Through: [], Old: false, Mail: false, Runner: false, CameIn: true, Changed: null, ...more });
const place = (Id, Name, Zone = ZONE) => ({ Id, Name, Zone });
const opens = (User, Location, ...How) => ({ User, Location, How });
const dana = person('dana', 'Dana Example', { Old: true, Runner: true });
const facts = (more = {}) => ({ Locations: [place('oak', 'Oak')], People: [dana, person('lee', 'Lee Example')], Opens: [opens('dana', 'oak', 'old'), opens('lee', 'oak', 'chosen')], Unusable: [], Shares: [], ...more });
const YES = { Keep: [{ User: 'dana', Yes: true }], Supers: [{ User: 'dana', Yes: true }], One: true };

/** The page in words, for these facts and answers; `page` over what the calls gave, `move` over what the desk holds. */
async function view(f, answers = YES, { page = {}, move = {} } = {}) {
    const given = { ...await playMove({ facts: f, answers }, NOW).page(), ...page };
    return moveView({ page: given, stage: given.stage, now: given.salesforce ?? null, before: null, answers, isKeeping: false, unkept: 0, answerProblem: '', reading: false, error: '', sending: '', answer: null, ranOut: false, ...move }, { now: NOW });
}
const legends = (v) => v.before.rows.flatMap((r) => r.sets.map((s) => s.legend));
const cloud = { salesforce: undefined, cloudflare: { thrownAway: false, oldSetting: true } };

test('the ordinary move: everything said, nothing different, and yes can be pressed', async () => {
    const { before, kind, until } = await view(facts());
    expect(before.lines).toEqual(['1 location: Oak.', 'People who can open Kvell today: 2.', 'People who will after: 2.', 'These count people, not sign-ins.']);
    expect([kind, until, before.looked]).toEqual(['Signed in: Dana Example, who runs the Salesforce account', 'This page stays for you until Dec 21.', 'Kvell last looked today at 8:40 AM.']);
    expect(before).toMatchObject({ left: 0, isSame: true, canGrow: false, canSayYes: true, held: '', topNote: '' });
    expect(before.places).toMatchObject([{ counts: 'Open today: 2. After: 2. The same people.', loses: '', more: '' }]);
    expect(before.everyone).toEqual(expect.arrayContaining([expect.stringMatching(/^The old permission stops working/), expect.stringMatching(/Today those with the old permission open it at once/)]));
});

test('names an erasure cleared are said to be, wherever one is typed, until something is answered', async () => {
    const two = facts({ Locations: [place('oak', 'Oak'), place('elm', 'Elm')] });
    const erased = (typedGone) => view(two, YES, { page: { ...cloud, cloudflare: { ...cloud.cloudflare, typedGone } } });
    const { before } = await erased(true);
    expect(before.typedGone).toBe("Someone's details were erased, so the names typed on this page were cleared. Please type them again.");
    expect(before.rows.find((r) => r.key === 'name').sets[0].whys).toEqual([before.typedGone, 'It sits above Oak and Elm.']);
    const { before: after } = await erased(false);
    expect([after.typedGone, after.rows.find((r) => r.key === 'name').sets[0].whys, (await view(two)).before.typedGone]).toEqual(['', ['It sits above Oak and Elm.'], '']);
});

test("where nobody holds the old permission it isn't mentioned, and the whole center's position says that nobody has it yet", async () => {
    const nobody = facts({ People: [person('dana', 'Dana Example', { Runner: true }), person('lee', 'Lee Example')], Opens: [opens('dana', 'oak', 'chosen'), opens('lee', 'oak', 'chosen')] });
    const { before } = await view(nobody);
    expect(JSON.stringify(before)).not.toMatch(/old permission/);
    expect(before.titles.map((t) => t.label)).toEqual(['Whole center', 'Oak']);
    expect(before.topNote).toMatch(/^Nobody holds the position for the whole center yet/);
    expect((await view(nobody, { Keep: YES.Keep })).before.rows.map((r) => r.key)).toEqual(['keep dana', 'nameSuper']);
});

test('nothing is chosen before it is answered, and each thing that can be asked is asked in words', async () => {
    const f = facts({
        Locations: [place('oak', 'Oak'), place('elm', 'Elm', 'America/Chicago')],
        People: [dana, person('morgan', 'Morgan Example', { Old: true, Uses: 'unknown', Changed: '2025-03-02' }), person('lee', 'Lee Example', { Uses: 'otherSet', Through: ['Desk'] }), person('riley', 'Riley Example'), person('sam', 'Sam Example'),
            person('ana', 'Ana Example'), person('ana2', 'Ana Example')],
        Opens: [opens('dana', 'oak', 'old'), opens('dana', 'elm', 'old'), opens('morgan', 'oak', 'old'), opens('morgan', 'elm', 'old'), opens('lee', 'oak', 'chosen'), opens('riley', 'oak', 'salesforce'), opens('sam', 'elm', 'look'), opens('ana', 'oak', 'chosen'), opens('ana2', 'elm', 'chosen')]
    });
    const none = (await view(f, {})).before;
    expect(none.rows.flatMap((r) => r.sets.flatMap((s) => s.options)).some((o) => o.isOn)).toBe(false);
    // Whether to be a super admin is asked once someone is kept, under the same name.
    const { before } = await view(f, { Keep: [{ User: 'dana', Yes: true }, { User: 'morgan', Yes: true }] });
    expect(before.rows[0]).toMatchObject({ heading: 'About you, Dana Example', lead: 'You are making this move, you open Kvell today, and you hold the old permission.' });
    expect(legends({ before })).toEqual([
        'Keep yourself in?', 'Be a super admin?', 'Keep Morgan Example?', 'Make Morgan Example a super admin?', 'Lee Example opens Oak today without Kvell Admin.', "Riley Example opens Oak only through Salesforce's own settings.",
        'Sam Example can look at Elm in Salesforce, but not save.', 'Are these two Ana Examples one person?', 'Which time zone is the whole center in?', 'What is the whole center called?'
    ]);
    expect(before).toMatchObject({ left: 8, canSayYes: false, held: 'Something still needs your answer: 8 questions, marked above.', canGrow: true });
    expect(before.rows[1].sets[0].whys).toEqual(['morgan@example.com. Last changed something Mar 2, 2025.', 'Opens Oak and Elm today.']);
    expect(before.lines[1]).toBe('People who can open Kvell today: 7, or 6 if the two Ana Examples are one person.');
});

test('someone who would open a location they do not open today is asked about, and said', async () => {
    const f = facts({ Locations: [place('oak', 'Oak'), place('elm', 'Elm')], Opens: [opens('dana', 'oak', 'old'), opens('lee', 'oak', 'chosen')] });
    const asked = (await view(f, { ...YES, Name: 'Maple' })).before;
    const row = asked.rows.find((r) => r.key === 'gain dana elm');
    expect(row.sets[0]).toMatchObject({ legend: "Dana Example would open Elm, and doesn't today.", isDone: false, options: [{ label: 'Yes, open Elm to them', isOn: false }], after: "If they shouldn't, don't make them a super admin above." });
    expect(row.sets[0].whys[0]).toMatch(/^Nobody opens it today/);
    const { before } = await view(f, { ...YES, Name: 'Maple', Gains: [{ User: 'dana', Location: 'elm' }] });
    expect(before.differences).toMatchObject([{ name: 'Dana Example will open Elm', tag: 'Opens more' }]);
    expect(before.places[1]).toMatchObject({ loses: '', more: "1 person will open it who doesn't today." });
    expect(before.left).toBe(0);
});

test('two sign-ins of one person who would be the only super admin still need a second, or a yes to one', async () => {
    const f = facts({ People: [dana, person('dana2', 'Dana Example', { Old: true }), person('lee', 'Lee Example')], Opens: [opens('dana', 'oak', 'old'), opens('dana2', 'oak', 'old')] });
    const answers = { Keep: [{ User: 'dana', Yes: true }], Supers: [{ User: 'dana', Yes: true }, { User: 'dana2', Yes: true }], Same: [{ Users: ['dana', 'dana2'], Yes: true }] };
    const { before } = await view(f, answers);
    expect(before.rows.find((r) => r.key === 'one').sets[0].whys[0]).toMatch(/are one person, so that is one super admin/);
    expect(before.lines[3]).toBe('These count people, not sign-ins. Dana Example has 2 sign-ins and is counted once.');
});

test("what goes is said: someone left out, someone with no name, who isn't brought over, a share, a location from a file, and one nobody opens", async () => {
    const f = facts({
        Locations: [place('oak', 'Oak'), place('elm', 'Elm')],
        People: [dana, person('lee', 'Lee Example'), person('x', null), person('jordan', 'Jordan Example', { Uses: 'no' })],
        Opens: [opens('dana', 'oak', 'old'), opens('lee', 'oak', 'salesforce'), opens('x', 'oak', 'chosen')], Unusable: [{ User: 'jordan', Location: 'oak' }], Shares: [{ Id: 's', Location: 'oak', To: 'Lee Example' }]
    });
    const { before } = await view(f, { ...YES, Name: 'Maple', Places: [{ User: 'lee', Location: 'oak', As: 'leaveOut' }], Gains: [{ User: 'dana', Location: 'elm' }] }, { page: { salesforce: { queue: 'ready', stopped: null, fromFile: ['elm'] } } });
    expect(before.differences.map((d) => [d.name, d.tag])).toEqual(expect.arrayContaining([['Lee Example will no longer open Oak', 'Loses access'], ['A sign-in Kvell has no name for will no longer open Oak', 'Loses access']]));
    expect(before.groups.map((g) => [g.key, g.rows.map((r) => r.name)])).toEqual([['notOver', ['A sign-in Kvell has no name for', 'Jordan Example']], ['shares', ['Oak']], ['files', ['Elm']]].map(([k, n]) => [k, expect.arrayContaining(n)]));
    expect(before.places[1].lines).toEqual(['Nobody opens it today. After the move only whoever is in charge of the whole center does.']);
    expect(JSON.stringify(before.differences.map((d) => d.name))).not.toMatch(/\bx\b/);
});

describe('what holds the yes off', () => {
    test.each([
        ['an answer being kept', { move: { isKeeping: true } }, 'Keeping your answer…'],
        ['an answer not kept', { move: { unkept: 1 } }, "Your last answer isn't kept yet."],
        ['no look finished', { page: { lookedAt: null, mark: null } }, 'Kvell hasn\'t finished looking at this center yet, so nothing else can be shown. Press "Look again".'],
        ['the queue being made', { page: { salesforce: { queue: 'making' } } }, expect.stringMatching(/^Kvell is still making the place/)],
        ['the queue not made', { page: { salesforce: { queue: 'failed' } } }, expect.stringMatching(/^Kvell couldn't make the place/)],
        ['someone in the queue', { page: { salesforce: { queue: 'hasPeople' } } }, expect.stringMatching(/^Someone is in the Kvell Departments queue/)],
        ['a center too large', { page: { lookedAt: null, mark: null, salesforce: { queue: 'ready', stopped: { at: '', why: 'tooLarge', message: 'Too many people.' } } } }, 'Too many people.']
    ])('%s', async (_, more, held) => {
        const { before } = await view(facts(), YES, more);
        expect([before.canSayYes, before.held]).toEqual([false, held]);
    });

    test('questions left', async () => {
        expect((await view(facts(), { ...YES, One: false })).before).toMatchObject({ canSayYes: false, held: 'Something still needs your answer: 1 question, marked above.' });
    });
    test('the queue that failed is tried again', async () => {
        expect((await view(facts(), YES, { page: { salesforce: { queue: 'failed' } } })).before.canTryQueue).toBe(true);
    });
});

test('a yes that moved nothing says why, at the top', async () => {
    const top = async (more) => (await view(facts(), YES, more)).before.notices;
    expect(await top({ page: { salesforce: { queue: 'ready', stopped: { at: '', why: 'shown', message: 'Something changed since you read this.' } } } })).toEqual(['Your last yes moved nothing. Something changed since you read this.']);
    expect(await top({ move: { ranOut: true } })).toEqual(['Your last yes ran out of time, so nothing was moved. Please press yes again.']);
    expect(await top({ page: { ...cloud, cloudflare: { thrownAway: true, oldSetting: true } } })).toEqual(["This took the place of a move someone else had begun. Their answers are gone."]);
});

test('a difference nobody can explain is said beside the yes, which is still offered', async () => {
    const f = facts();
    const page = await playMove({ facts: f, answers: YES }, NOW).page();
    const { before } = await view(f, YES, { page: { opens: page.opens.map((o) => (o.User === 'lee' ? { ...o, After: null, Why: null } : o)) } });
    expect(before.canSayYes).toBe(true);
    expect(before.yesNote).toMatch(/you get a code to send for support/);
});

test('what is new since the last look is marked, and what is gone is said', async () => {
    const before = await playMove({ facts: facts({ People: [dana, person('sam', 'Sam Example')], Opens: [opens('dana', 'oak', 'old'), opens('sam', 'oak', 'chosen')] }), answers: YES }, NOW).page();
    const f = facts({ People: [dana, person('sam', 'Sam Example'), person('lee', 'Lee Example')], Opens: [opens('dana', 'oak', 'old'), opens('lee', 'oak', 'look')] });
    const v = (await view(f, YES, { move: { before } })).before;
    expect(v).toMatchObject({ changed: expect.stringMatching(/What is new is marked/), gone: ['Sam Example no longer opens Oak today.'] });
    expect(v.rows.filter((r) => r.isNew).map((r) => r.key)).toEqual(['place lee oak']);
});

describe('since the last look', () => {
    const page = (f) => playMove({ facts: f, answers: YES }, NOW).page();
    const since = async (was, f, answers = YES) => (await view(f, answers, { move: { before: await page(was) } })).before;
    const two = (...sam) => facts({ People: [dana, person('sam', 'Sam Example')], Opens: [opens('dana', 'oak', 'old'), ...(sam.length ? [opens('sam', 'oak', ...sam)] : [])] });

    test('someone who newly opens a location is named there and marked, whatever way it is', async () => {
        const before = await since(two(), two('chosen'));
        expect(before.changed).toMatch(/What is new is marked\.$/);
        expect(before.places).toMatchObject([{ isNew: true, lines: ['New here since you last looked: Sam Example.'], people: [{ isNew: false }, { name: 'Sam Example', isNew: true }] }]);
    });

    test('someone who opens it another way now is named and marked too, and an answer to leave them out that no longer holds is said for as long as it is so', async () => {
        const answers = { ...YES, Places: [{ User: 'sam', Location: 'oak', As: 'leaveOut' }] };
        expect((await since(two('owns'), two('chosen'))).places).toMatchObject([{ isNew: true, lines: ['Opens it another way than when you last looked: Sam Example.'] }]);
        const over = 'You answered "Leave out" for Sam Example. That no longer holds: they open it another way now, so they will go on opening it.';
        expect((await since(two('salesforce'), two('chosen'), answers)).places).toMatchObject([{ isNew: true, lines: [expect.any(String), over] }]);
        expect((await view(two('chosen'), answers)).before.places).toMatchObject([{ isNew: false, lines: [over] }]);
    });

    test('a change that marks nothing says so', async () => {
        const f = facts();
        const before = await since(f, { ...f, People: [...f.People, person('kim', 'Kim Example')] });
        expect(before.changed).toMatch(/, but not who opens what\.$/);
    });

    test('what went away is said by the email too, where two have one name', async () => {
        const anas = [person('ana', 'Ana Example'), person('ana2', 'Ana Example')];
        const f = facts({ People: [dana, ...anas], Opens: [opens('dana', 'oak', 'old'), opens('ana', 'oak', 'chosen'), opens('ana2', 'oak', 'chosen')] });
        expect((await since(f, facts({ People: [dana], Opens: [opens('dana', 'oak', 'old')] }))).gone).toEqual(['Ana Example (ana@example.com) no longer opens Oak today.', 'Ana Example (ana2@example.com) no longer opens Oak today.']);
    });
});

test('keeping someone who opens nothing today says that nothing is brought over for them', async () => {
    const f = facts({ People: [dana, person('sam', 'Sam Example', { Uses: 'unknown' }), person('lee', 'Lee Example', { Uses: 'unknown' })] });
    const { before } = await view(f, { ...YES, Keep: [...YES.Keep, { User: 'sam', Yes: true }, { User: 'lee', Yes: true }] });
    const whys = (id) => before.rows.find((r) => r.key === `keep ${id}`).sets[0].whys.join(' ');
    expect(whys('sam')).toMatch(/Opens nothing today\. So even with "Keep" they won't be brought over\. To let them in, ask for them in People and access after the move\.$/);
    expect(whys('lee')).not.toMatch(/brought over/);
});

test('two joined through someone left out are still asked about, with why, so it can be changed', async () => {
    const f = facts({ People: [dana, person('casey', 'Casey Example'), person('lee', 'Lee Example')], Opens: [opens('dana', 'oak', 'old'), opens('casey', 'oak', 'chosen'), opens('lee', 'oak', 'chosen')] });
    const out = { ...YES, Keep: [...YES.Keep, { User: 'casey', Yes: false }], Same: [{ Users: ['dana', 'casey'], Yes: true }, { Users: ['casey', 'lee'], Yes: true }] };
    const { before } = await view(f, out);
    const same = before.rows.filter((r) => r.key.startsWith('same')).flatMap((r) => r.sets);
    expect(same.map((s) => s.legend)).toEqual(['Are Dana Example and Casey Example one person?', 'Are Casey Example and Lee Example one person?']);
    expect(same[0].whys[1]).toBe('Casey Example is left out, but this still makes Dana Example and Lee Example one person.');
    expect(before.lines[3]).toMatch(/Dana Example has 3 sign-ins and is counted once\.$/);
    // Said of one who is left out and one who isn't, it joins nobody.
    expect((await view(f, { ...out, Same: [out.Same[0]] })).before.rows.some((r) => r.key.startsWith('same'))).toBe(false);
});

test('a last super admin being unticked leaves the question where it was, not answered, while that is kept', async () => {
    const f = facts({ People: [person('dana', 'Dana Example', { Runner: true }), person('lee', 'Lee Example')], Opens: [opens('dana', 'oak', 'chosen'), opens('lee', 'oak', 'chosen')] });
    const { before } = await view(f, { ...YES, One: false }, { move: { answers: { ...YES, Supers: [], One: false }, unkept: 1 } });
    expect(before.rows.find((r) => r.key === 'nameSuper')).toMatchObject({ isDone: false });
});

test('a look that never finished says so where it is seen', async () => {
    const never = { page: { lookedAt: null, mark: null } };
    expect((await view(facts(), YES, never)).before.notices).toEqual(['Kvell hasn\'t finished looking at this center yet, so nothing else can be shown. Press "Look again".']);
    expect((await view(facts(), YES, { ...never, move: { stage: 'looking' } })).before.notices).toEqual([]);
});

test('while it looks no button is named that isn\'t there; beside the button it is', async () => {
    for (const queue of ['making', 'hasPeople']) {
        const at = async (stage) => view(facts(), YES, { page: { salesforce: { queue } }, move: { stage, now: { queue } } });
        expect((await at('looking')).waiting.lines.slice(0, 2).join(' ')).not.toMatch(/look again/i);
        expect((await at('draft')).before.notices[0]).toMatch(/[Pp]ress "Look again"/);
    }
});

test('while it looks or holds, what it is doing is said, and that nothing is moved until the page says so', async () => {
    const looking = await view(facts(), YES, { move: { stage: 'looking', now: { queue: 'making' } } });
    expect(looking.waiting).toMatchObject({ title: 'Getting ready', lines: [expect.stringMatching(/looking at who opens what/), expect.stringMatching(/queue called Kvell Departments/), expect.any(String)] });
    const holding = await view(facts(), YES, { move: { stage: 'holding' } });
    expect(holding.waiting).toMatchObject({ title: "It's being moved now.", lines: [expect.stringMatching(/^Nothing is moved until this page says so/), expect.any(String)] });
});

describe('after it', () => {
    const CHECK = { opens: [{ User: 'dana', Location: 'oak', After: 'inCharge', Now: 'inCharge', Entry: null }, { User: 'lee', Location: 'oak', After: 'letIn', Now: null, Entry: { At: '2026-12-07T14:00:00Z', By: 'dana', What: 'ended' } }], supers: { said: ['dana'], now: ['dana', 'lee'] }, leftOut: ['gone'] };
    const after = (more = {}, checked = {}) => view(facts(), YES, { page: { stage: 'moved', check: { ...CHECK, ...checked }, people: [{ Id: 'dana', Name: 'Dana Example' }, { Id: 'lee', Name: 'Lee Example' }, { Id: 'gone', Name: null, Erased: true }], salesforce: { running: false, left: [], ...more } } });

    test('each location, against what the yes said, with what changed it since', async () => {
        const v = (await after()).after;
        expect(v.locations).toMatchObject([{ name: 'Oak', tag: 'Changed since', lines: ['2 were to open it. 1 does.', "Lee Example was to open it, and doesn't. Changed in People and access today at 9:00 AM, by Dana Example."] }]);
        expect(v.supers.map((s) => s.lines[0])).toEqual(['You. Named in your yes.', 'Became one since.']);
        expect(v.leftOut.map((p) => p.name)).toEqual(['An erased person']);
        const outside = await after({}, { opens: [{ ...CHECK.opens[1], Entry: null }] });
        expect(outside.after.locations[0].lines[1]).toMatch(/Changed outside People and access\.$/);
    });

    test('what is left, and whether only a person can do it', async () => {
        const group = { What: 'oldPermission', User: 'lee', Group: 'Office Staff' };
        const byHand = (await after({ left: [group] })).after;
        expect(byHand).toMatchObject({ isByHand: true, line: 'One thing is left to put right in Salesforce. Kvell already opens each location only to the right people.' });
        expect(byHand.steps[0].lines.join(' ')).toContain('the Kvell permission set that isn\'t "Kvell Admin" or "Kvell Time Off Form"');
        const mixed = (await after({ left: [{ What: 'job' }, { What: 'location', Location: 'oak' }, group, { What: 'matching' }] })).after;
        expect([mixed.isByHand, mixed.steps.map((s) => s.key.split(' ')[0])]).toEqual([false, ['job', 'location', 'oldPermission']]);
        expect((await after({ left: [{ What: 'matching' }] })).after.steps).toHaveLength(1);
        expect((await after({ running: true, left: [{ What: 'job' }] })).after).toMatchObject({ isRunning: true, line: expect.stringMatching(/^Kvell is putting the rest right now/) });
        const lineOf = async (more) => (await after(more)).after.line;
        expect(await lineOf()).toMatch(/^Kvell has nothing left to put right\. 2 things below are only for you to do or check\. Kvell already/);
        expect(await lineOf({ looked: { at: '2026-12-07T14:00:00Z', by: 'dana' } })).toMatch(/^Kvell has nothing left to put right\. One thing below is only for you to do\. Kvell already/);
    });

    test('what comes through a group says who can take it away, and names a button only where it is there', async () => {
        const group = { What: 'oldPermission', User: 'lee', Group: 'Office Staff' };
        const words = async (left) => (await after({ left })).after.steps.find((s) => s.byHand).lines.join(' ');
        expect(await words([group])).toMatch(/only whoever runs the Salesforce account can take it away.*Then press "Check again"\.$/);
        expect(await words([{ What: 'job' }, group])).not.toMatch(/Check again/);
    });

    test('who looked at the dashboards, and when', async () => {
        const step = async (more) => (await after(more)).after.byHand.find((s) => s.key === 'reports');
        expect(await step()).toMatchObject({ canTick: true, ticked: '' });
        expect(await step({ looked: { at: '2026-12-07T14:00:00Z', by: 'dana' } })).toMatchObject({ canTick: false, ticked: 'Dana Example looked today at 9:00 AM.' });
    });
});
