/**
 * Centers part way through their move to People and access (docs/engineering/access-move.md), for its page. Never offered in the picker, and left out
 * of the trial. Those played as Salesforce, which has more to say than a door in memory can know (someone who opens a location through its own
 * settings, what is left to put right there), answer from facts made up here, worked out by the move's own rules (core/door/moveAccess.ts); nothing in
 * the center's records moves:
 *   ?center=move            three locations and one of everything that needs an answer, four of them given
 *   ?center=move-ready      the same, everything answered
 *   ?center=move-ordinary   one location, open to every admin, nothing odd
 *   ?center=move-done       the first, moved over, with one thing left that only a person can do
 * And, over the door itself, as Cloudflare answers:
 *   ?center=move-door       one location and three admins; its yes really moves it over
 *   ?center=one-admin       a center moved over, where one person runs everything and opens everything
 * Every name is invented.
 */
import { move } from '../../door/moveAccess.ts';
import { smallExampleCenter } from './small.js';
import { withOwnIds } from './locations.js';

const ZONE = 'America/New_York';
const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const ME = 'dana';
const KEYS = ['move', 'move-ready', 'move-ordinary', 'move-done', 'move-door', 'one-admin'];

/** One of the keys above, or null. */
export function moveKey(key) {
    return KEYS.includes(key) ? key : null;
}

const person = (Id, Name, more = {}) => ({ Id, Name, Email: `${Id}@example.com`, Uses: 'yes', Through: [], Old: false, Mail: false, Runner: false, CameIn: true, Changed: null, ...more });
const place = (Id, Name) => ({ Id, Name, Zone: ZONE });
const open = (User, Location, ...How) => ({ User, Location, How });

const COMPLICATED = {
    Locations: [place('maple', 'Maple'), place('oak', 'Oak'), place('birch', 'Birch')],
    People: [
        person('dana', 'Dana Example', { Old: true, Runner: true }), person('morgan', 'Morgan Example', { Old: true }), person('casey', 'Casey Example'),
        person('lee', 'Lee Example', { Uses: 'otherSet', Through: ['Front Desk copy'] }), person('riley', 'Riley Example'), person('sam', 'Sam Example'),
        person('ana', 'Ana Example'), person('ana2', 'Ana Example', { Email: 'ana.example@example.org' }), person('jordan', 'Jordan Example', { Uses: 'no' })
    ],
    Opens: [
        ...['maple', 'oak', 'birch'].flatMap((l) => [open('dana', l, 'old'), open('morgan', l, 'old')]),
        open('casey', 'oak', 'owns'), open('lee', 'maple', 'chosen'), open('riley', 'oak', 'salesforce'), open('sam', 'maple', 'look'), open('ana', 'maple', 'chosen'), open('ana2', 'oak', 'chosen')
    ],
    Unusable: [{ User: 'jordan', Location: 'oak' }],
    Shares: [{ Id: 'share-sam', Location: 'maple', To: 'Sam Example' }]
};
const SOME = {
    Keep: [{ User: 'dana', Yes: true }, { User: 'lee', Yes: false }], Supers: [{ User: 'dana', Yes: true }], Places: [{ User: 'sam', Location: 'maple', As: 'letIn' }]
};
const ALL = {
    ...SOME, Supers: [...SOME.Supers, { User: 'morgan', Yes: true }], Places: [...SOME.Places, { User: 'riley', Location: 'oak', As: 'letIn' }],
    Same: [{ Users: ['ana', 'ana2'], Yes: true }], Name: 'Maple Community Center'
};
const ORDINARY = {
    Locations: [place('maple', 'Maple')],
    People: [person('dana', 'Dana Example', { Runner: true }), person('casey', 'Casey Example'), person('ana', 'Ana Example'), person('riley', 'Riley Example')],
    Opens: ['dana', 'casey', 'ana', 'riley'].map((who) => open(who, 'maple', 'everyone')),
    Unusable: [], Shares: []
};
const PLAYED = {
    move: { facts: COMPLICATED, answers: SOME },
    'move-ready': { facts: COMPLICATED, answers: ALL },
    'move-ordinary': { facts: ORDINARY, answers: { Keep: [{ User: 'dana', Yes: true }], Supers: [{ User: 'dana', Yes: true }, { User: 'casey', Yes: true }] } },
    'move-done': { facts: COMPLICATED, answers: ALL, isMoved: true }
};

/**
 * The page's two calls, played as Salesforce answers them over `facts`: answers kept, a yes that moves only once everything is answered, and after it
 * the check, with the old permission still held through a group. Said in the door's own words.
 */
export function playMove({ facts, answers: given = {}, isMoved = false }, now) {
    const at = new Date(now).toISOString();
    const until = new Date(now + 14 * DAY).toISOString().slice(0, 10);
    let answers = given;
    let draft = 1;
    let looked = null;
    let moved = null;
    const worked = () => move(facts, answers, { day: at.slice(0, 10), at, id: 'made', by: ME, account: 'salesforce' });
    const no = (why, message, kind = 'refused') => ({ ok: false, kind, why, message });
    const switchOver = () => (moved = worked());
    if (isMoved) switchOver();

    function page() {
        const base = { ok: true, me: ME, until, zone: ZONE, locations: facts.Locations };
        if (moved) {
            const supers = moved.Center.users.filter((u) => u.Super).map((u) => u.Id);
            return {
                ...base, stage: 'moved', people: facts.People.map(({ Id, Name, Email }) => ({ Id, Name, Email })),
                check: { opens: moved.Opens.filter((o) => o.After).map(({ User, Location, After }) => ({ User, Location, After, Now: After, Entry: null })), supers: { said: supers, now: supers }, leftOut: moved.Center.leftOut.filter((id) => facts.People.find((p) => p.Id === id)?.Uses === 'yes') },
                salesforce: { queue: 'ready', running: false, left: facts.People.filter((p) => p.Id === 'morgan').map((p) => ({ What: 'oldPermission', User: p.Id, Group: 'Office Staff' })), seesAll: null, seenPast: null, looked }
            };
        }
        const { Ask, Center, Opens, NotOver, Nobody } = worked();
        return {
            ...base, stage: 'draft', zone: Center.zone, people: facts.People, shares: facts.Shares, answers, draft, ask: Ask, opens: Opens, notOver: NotOver, nobody: Nobody,
            center: { parts: Center.parts, users: Center.users, positions: Center.positions.map(({ Id, Part, Title }) => ({ Id, Part, Title })) },
            lookedAt: new Date(now - 20 * MINUTE).toISOString(), mark: `mark ${draft}`, salesforce: { queue: 'ready', stopped: null, fromFile: [] }
        };
    }

    async function change(asked) {
        if (asked.do === 'answer') {
            if (moved) return no('moved', 'This center is moved over already. Nothing was saved.');
            if (asked.draft !== draft) return no('shown', 'Something changed since you read this. Please look at it again. Nothing was saved.', 'changed');
            answers = asked.answers;
            draft += 1;
        } else if (asked.do === 'yes') {
            if (moved) return no('moved', 'This center is moved over already. Nothing was moved.');
            if (asked.mark !== `mark ${draft}`) return no('shown', 'Something changed since you read this. Please look at it again. Nothing was moved.', 'changed');
            if (worked().Ask.length) return no('unanswered', 'Something still needs your answer. Nothing was moved.');
            switchOver();
        } else if (asked.do === 'sayLooked') looked = { at, by: ME };
        return { ok: true };
    }
    return { shows: () => true, page: async () => page(), change };
}

/** One of these centers, built around the day shown and the moment given: { me, users, emails, data (its locations), access, move }, as previewCenter takes them. */
export function moveCenter(key, day, now) {
    const located = (id, name) => {
        const data = withOwnIds(smallExampleCenter(day), id);
        return { id, data: { ...data, center: { ...data.center, name, timeZone: ZONE } } };
    };
    const played = PLAYED[key];
    const facts = played?.facts ?? ORDINARY;
    const people = key === 'one-admin' ? facts.People.slice(0, 1) : facts.People;
    const data = facts.Locations.map((l) => located(l.Id, l.Name));
    const center = { me: ME, users: Object.fromEntries(people.map((p) => [p.Id, p.Name])), emails: Object.fromEntries(people.map((p) => [p.Id, p.Email])), data };
    if (played) return { ...center, move: { calls: playMove(played, now) } };
    if (key === 'move-door') return { ...center, move: { setting: `${new Date(now).toISOString().slice(0, 10)} dana@example.com`, old: ['dana@example.com'] } };
    const From = new Date(now - 30 * DAY).toISOString().slice(0, 10);
    return {
        ...center,
        access: {
            zone: ZONE, parts: [{ Id: 'whole', Under: null, Name: 'Maple Community Center' }, { Id: 'maple', Under: 'whole' }], users: [{ Id: ME, Person: ME, Super: true, Removed: false }],
            positions: [{ Id: 'whole-lead', Part: 'whole', Title: 'Whole center', Holders: [{ User: ME, From, To: null }] }, { Id: 'maple-lead', Part: 'maple', Title: 'Department admin', Holders: [] }],
            letIns: [], requests: [], record: []
        }
    };
}
