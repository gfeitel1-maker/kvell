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
 *   outside(more): who sees past Kvell; `more` is what the page says of Salesforce, null elsewhere;
 *   removing(first): what removing someone also does there; stays(first): what of theirs is still there afterwards;
 *   nameOut: what taking out the name of someone removed also does there; nameStays: what there still has their name;
 *   left(what, first): what is still left there of someone removed, as the page looked it up; notListed: who isn't in the list to
 *   choose from; late: said when its nightly check is late, '' where there is none.
 */
/** What the page says of Salesforce alone (docs/engineering/access-salesforce.md), as far as it is said here. */
type PeopleMore = { seesAll?: { count: number, people: { name: string | null }[] }, seenPast?: { people: number, most: { name: string | null, count: number, first: string[] }[] } | null };
type PeopleLeft = { sets?: boolean, shares?: boolean, group?: boolean, reads?: string[], on?: boolean };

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
    })
});
