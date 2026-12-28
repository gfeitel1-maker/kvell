/**
 * Kvell's words that are true of one part alone (SHOW-800), here Salesforce's. The shared screens
 * (core/screens/lwc) read them from `c/kvellPart` and name no part themselves. Salesforce takes this file
 * as the component c/kvellPart; every other part's build gives the same name its own file
 * (core/build/screens.mjs: windows/part.ts, cloudflare/part.ts, core/preview/part.js), with the same
 * keys (scripts/partWords.test.js holds them to that).
 *
 * channels: the ways to send Kvell can send by here (D276); every other way is "not available now" (kvellMessages).
 * emailIn: whether Kvell takes email in here (forwarded and emailed time-off requests, its own address; D276).
 * emailHow: how Email goes, said once under Setup's ways to send ('' says nothing).
 * otherAccess: the note by someone who opens a location through the part's own settings (KvellAccess's 'other').
 * hostCopies: the copies the part's host keeps that erasing a person can't reach, said after "Kvell also can't reach" (TEACH-669).
 * formNotOnline(center): where the time-off form's page isn't online, in the center's own word (FORM-29).
 * people: what People and access says of the part itself (docs/engineering/access-salesforce.md), each a list of lines or none:
 *   fromAccount: the title over what was done from the account and no super admin has seen yet;
 *   outside(more): who sees past Kvell; `more` is what the page says of Salesforce, null elsewhere;
 *   removing(first): what removing someone also does there; stays(first): what of theirs is still there afterwards;
 *   nameOut: what taking out the name of someone removed also does there; nameStays: what there still has their name;
 *   left(what, first): what is still left there of someone removed, as the page looked it up; notListed: who isn't in the list to
 *   choose from; late: said when its nightly check is late, '' where there is none.
 * move(page): what the page of a center's move to People and access says of the part itself (docs/engineering/access-move.md; c/kvellMoveWords reads it):
 *   runs: whoever makes the move; unnamed, tried: a super admin named from the account by nobody Kvell can tell, and one that came to nothing; looking, waitsFor(queue, isLooking): said until it is ready, with no button named while Kvell looks, since none is there; unusual, only, look: someone opening a location some other way, asked and in short;
 *   through, toKeep: someone without Kvell's own permission; mail: the account mail runs as; shares, share(to), files: what goes, and what can't be removed after;
 *   everyone: more of what changes for everyone; settingUnread: the old setting holds no email; add: whether someone who never signed in can be added;
 *   notDone, unfinished, left(what) (read by any super admin too, so it names who can do it), outOf(names), settings(names), byHand: after the move, what is left, who may still sign in, and what only a person can do or look at.
 */
/** What the page says of Salesforce alone (docs/engineering/access-salesforce.md), as far as it is said here. */
type PeopleMore = { seesAll?: { count: number, people: { name: string | null }[] }, seenPast?: { people: number, most: { name: string | null, count: number, first: string[] }[] } | null };
type PeopleLeft = { sets?: boolean, shares?: boolean, group?: boolean, reads?: string[], on?: boolean };

type MoveLeft = { What: string, name: string, place: string, group: string };
type MoveStep = { title: string, lines: string[], byHand: boolean };

const MOVE = Object.freeze({
    runs: 'who runs the Salesforce account',
    unnamed: "Named from the Salesforce account. Kvell can't tell by whom.",
    tried: 'Someone who runs the Salesforce account tried to name a new super admin',
    looking: 'Kvell is looking at who opens what in Salesforce. This can take a few minutes.',
    waitsFor: (queue: string, isLooking = false) => ({
        making: `Kvell is still making the place in Salesforce that will own the locations, a queue called Kvell Departments.${isLooking ? '' : ' Press "Look again" in a few minutes.'}`,
        failed: "Kvell couldn't make the place in Salesforce that will own the locations, a queue called Kvell Departments.",
        hasPeople: `Someone is in the Kvell Departments queue in Salesforce. Take them out first: Setup, Queues, "Kvell Departments", Edit, and take everyone out of its members.${isLooking ? '' : ' Then press "Look again".'}`
    }[queue] ?? ''),
    unusual: (name: string, place: string) => ({ title: `${name} opens ${place} only through Salesforce's own settings.`, why: 'A role above, a sharing rule or a share by hand. Nobody in Kvell decided it.' }),
    look: (name: string, place: string) => ({ title: `${name} can look at ${place} in Salesforce, but not save.`, why: 'Kvell has no "look only".' }),
    only: "Through Salesforce's own settings",
    through: (sets: string[]) => (sets.length ? `It comes from ${sets.length === 1 ? 'the permission set or profile' : 'the permission sets and profiles'} ${sets.map((s) => `"${s}"`).join(', ')}. After the move Kvell answers only people who have Kvell Admin.` : 'After the move Kvell answers only people who have Kvell Admin.'),
    toKeep: (who: string) => `To keep ${who}, give them Kvell Admin in Salesforce first, then press "Look again".`,
    without: 'without Kvell Admin',
    mail: "This is the account Kvell's own email runs as in Salesforce. It may not be a person's.",
    shares: "Shares in Salesforce that Kvell didn't make, and will delete",
    share: (to: string) => (/^00G/.test(to) ? 'A share to a group, a role or a queue.' : `A share to ${to}.`),
    files: 'Opened from a Kvell file, and never changed in Kvell since. After the move it can\'t be taken away whole any more. If it was only for a look, remove it in Setup first.',
    everyone: [] as string[],
    settingUnread: '',
    add: false,
    notDone: 'left to put right in Salesforce',
    unfinished: "The move isn't finished in Salesforce",
    left: ({ What, name, place, group }: MoveLeft): MoveStep => {
        if (What === 'job') return { title: "Kvell's hourly check in Salesforce isn't running", lines: ['It starts and ends what has a first or last day, and keeps what Salesforce shows people right.'], byHand: false };
        if (What === 'location') return { title: `${place} still has its old owner or shares in Salesforce`, lines: ["Kvell already opens it only to the right people. Until this is done, Salesforce's own pages may show it to someone else."], byHand: false };
        if (What === 'matching') return { title: "Salesforce's shares haven't all been checked yet", lines: ['Kvell checks them last, once everything else here is done.'], byHand: false };
        if (!group) return { title: `${name} still has the old permission`, lines: [`Until it is taken away, Salesforce's own pages still show ${name} every location.`], byHand: false };
        return {
            title: `${name} still has the old permission`,
            lines: [
                `It comes through the permission set group "${group}", so only whoever runs the Salesforce account can take it away. Until then, Salesforce's own pages still show ${name} every location.`,
                `They do it in Salesforce: Setup, Permission Set Groups, "${group}". In that group, take out the Kvell permission set that isn't "Kvell Admin" or "Kvell Time Off Form".`
            ],
            byHand: true
        };
    },
    outOf: 'Left out, and they still have Kvell Admin in Salesforce. Kvell refuses them either way. If they need it no longer, take it away in Setup, Users.',
    settings: (() => []) as (names: string[]) => string[],
    byHand: Object.freeze([
        Object.freeze({ key: 'roles', title: 'Only you can do: people above others in Salesforce', lines: ["Salesforce shows a location to whoever is above someone who opens it. Kvell refuses them, but Salesforce's own pages don't.", 'In Salesforce: Setup, Sharing Settings, Edit. At Kvell Center, untick "Grant Access Using Hierarchies", then Save. Kvell can\'t see whether this is done.'], tick: false }),
        Object.freeze({ key: 'reports', title: 'Only you can check: dashboards and emailed reports', lines: ["A dashboard that runs as one chosen person, or a report sent by email, can still show a location to others. Kvell can't check this."], tick: true })
    ])
});

export const PART = Object.freeze({
    channels: Object.freeze(['email', 'copy']),
    emailIn: true,
    emailHow: 'Email is sent through Salesforce, which has a daily limit.',
    otherAccess: 'Through Salesforce',
    hostCopies: "Salesforce's own backups of your org, or anything Kvell deleted that is still in Salesforce's recycle bin, which keeps it for about 15 days",
    formNotOnline: (center: string) =>
        `The form's page isn't online yet, so there is no link to give out. Putting it online is your ${center}'s own step: `
        + `a Salesforce Site, whose terms your ${center} accepts. Whoever looks after your Kvell does it by the deploy-to-org skill, step 7, "Turn on the teacher's time-off form".`,
    people: Object.freeze({
        fromAccount: 'Done by whoever runs your Salesforce account',
        outside: (more: PeopleMore | null) => {
            const all = more?.seesAll;
            const named = (all?.people ?? []).slice(0, 10).map((p) => p.name).filter(Boolean);
            const others = (all?.count ?? named.length) - named.length;
            const past = more?.seenPast?.people;
            return [
                "Whoever runs your Salesforce account, and anyone Salesforce lets see all data, can see your records. Kvell can't stop them.",
                named.length ? `Salesforce lets these people see all data: ${named.join(', ')}${others > 0 ? `, and ${others} more` : ''}.` : '',
                past ? `Salesforce also shows ${past === 1 ? 'one person' : `${past} people`} a department Kvell refuses them: ${(more?.seenPast?.most ?? []).map((m) => `${m.name ?? 'someone with no name here'} (${m.first.join(', ')}${m.count > m.first.length ? `, and ${m.count - m.first.length} more` : ''})`).join('; ')}. Whoever runs Salesforce can take that away.` : ''
            ].filter(Boolean);
        },
        removing: (first: string) => [`In Salesforce, takes back every share naming ${first}, moves any department they own to a holding place nobody is in, and takes their Kvell permissions.`],
        stays: (first: string) => [`${first}'s Salesforce account is still there. Whoever runs Salesforce can turn it off.`],
        nameOut: ["Takes their Kvell permissions in Salesforce, if they have been given any again."],
        nameStays: ['Their Salesforce account, with their name. It is yours, and Kvell only stops showing it.'],
        left: (what: PeopleLeft) => [
            what.sets ? "Still has Kvell's permission in Salesforce." : '',
            what.shares ? 'Salesforce still shows them a department.' : '',
            what.group ? "Has Kvell's permission through a group in Salesforce. Whoever runs Salesforce has to take them out of it." : '',
            what.reads?.length ? `Can still read Kvell's records through ${what.reads.join(', ')}. Whoever runs Salesforce has to take that away.` : '',
            what.on ? 'Their Salesforce account is still on. Whoever runs Salesforce can turn it off.' : ''
        ].filter(Boolean),
        notListed: "Someone who isn't listed needs the Kvell Admin permission set in Salesforce first.",
        late: "Kvell hasn't been able to check for over 3 hours that Salesforce shows each department only to those who may open it."
    }),
    move: (() => MOVE) as (page?: unknown) => typeof MOVE
});
