import { PART } from 'c/kvellPart';
import { clock, monthDay } from 'c/kvellDateTime';
import { listed, moveSteps, onClock } from 'c/kvellPeopleWords';
import { superIds } from 'c/kvellMoveDesk';
import type { Id } from 'kvell/types';
import type { After, Answers, Edit, Move, MoveAsk, MoveOpen, MovePage, MovePerson, Reason } from 'c/kvellMoveDesk';

// ---------- what the screen shows ----------

/** one choice of a question, and what choosing it says */
export type Option = { key: string, label: string, isOn: boolean, on: Edit, off: Edit | null };
/** one question: radios, ticks, or one line to type in (`text`), with nothing chosen before it is answered; none of those where it is put right somewhere else */
export type Asked = { key: string, legend: string, whys: string[], options: Option[], isTick: boolean, text: { label: string, value: string, error: string } | null, after: string, isDone: boolean, isNew: boolean };
/** a row of questions: one, or both about whoever makes the move, under their name */
export type QuestionRow = { key: string, heading: string, lead: string, sets: Asked[], isDone: boolean, isNew: boolean };
export type Row = { key: string, name: string, lines: string[], tag: string, isProblem: boolean, isNew: boolean };
export type PlacePerson = { key: string, name: string, text: string, isNew: boolean, change: { label: string, says: string, edit: Edit } | null };
/** `loses`, how many lose it; `more`, who will save or open it who doesn't today */
export type PlaceRow = { id: Id, name: string, counts: string, loses: string, more: string, lines: string[], people: PlacePerson[], isNew: boolean };
export type TitleField = { key: string, label: string, value: string, location: Id | null, error: string };
export type Group = { key: string, title: string, rows: Row[] };
export type Step = { key: string, title: string, lines: string[], canTick: boolean, ticked: string };

/** what every page before the yes holds */
type DraftPage = MovePage & Required<Pick<MovePage, 'ask' | 'opens' | 'notOver' | 'shares' | 'nobody' | 'center' | 'locations'>>;

const NAMELESS = 'A sign-in Kvell has no name for';
const ONE_WAY = "Once you say yes, this center can't go back to how it is now. If something is wrong afterwards, a super admin changes who has access in People and access.";
const NOT_LOOKED = 'Kvell hasn\'t finished looking at this center yet, so nothing else can be shown. Press "Look again".';
const LONGEST = 80; // as the move itself takes a name or a title
const THREE_WORDS = [
    { word: 'Super admin:', says: "decides who can open what, and can take anyone's access away." },
    { word: 'In charge:', says: 'opens a location, and can ask for others to get in.' },
    { word: 'Let in:', says: "opens a location, and can't ask for others." }
];

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const isUsual = (today: Reason[]): boolean => today.length > 0 && today[0] !== 'salesforce' && today[0] !== 'look';
const plain = (text: string | null): string => (text ?? '').toLowerCase();

/**
 * The page of a center's move in words (docs/engineering/access-move.md, "What they are shown first" and "The check"; the pictures agreed are
 * the owner's), worked out from what the calls gave and the answers given, and nothing else. Before the yes: that nothing has changed, what
 * needs an answer, what will be different, what changes for everyone, each location, the super admins, and what holds the yes off. After it:
 * what is left to do, who was to open each location and who does, and what only a person can look at.
 *
 * Two people of one name are told apart by their emails. Someone who can't be named is said to be, never shown by an id. What is true of one part alone is
 * c/kvellPart's to say (`move`). A question stays where it was once it is answered, so an answer can be changed, and nothing is chosen
 * before it is said. What is new since the center itself last changed is marked, against the page held then.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export function moveView(move: Move, { now }: { now: number }) {
    const page = move.page as MovePage; // asked only with one
    const own = PART.move(page);
    const people = new Map((page.people ?? []).map((p) => [p.Id, p]));
    const places = new Map((page.locations ?? []).map((l) => [l.Id, l]));
    const today = onClock(new Date(now).toISOString(), page.zone)?.date ?? '';

    // ---------- names ----------

    const shared = new Set((page.people ?? []).filter((p, i, all) => p.Name && all.some((x, j) => j !== i && plain(x.Name) === plain(p.Name))).map((p) => p.Id));
    function nameOf(id: Id | null | undefined): string {
        const p = id ? people.get(id) : undefined;
        if (p?.Erased) return 'An erased person';
        if (!p?.Name) return NAMELESS;
        return shared.has(p.Id) && p.Email ? `${p.Name} (${p.Email})` : p.Name;
    }
    const withYou = (id: Id): string => (id === page.me ? `${nameOf(id)} (you)` : nameOf(id));
    const placeName = (id: Id | null | undefined): string => (id && places.get(id)?.Name?.trim()) || 'A location with no name';
    const placesOf = (ids: Id[]): string => listed(ids.map(placeName));
    /** "today at 9:40 AM", "Dec 8 at 9:40 AM". */
    function at(instant: string | null | undefined): string {
        const found = onClock(instant, page.zone);
        return found ? `${found.date === today ? 'today' : `on ${monthDay(found.date)}`} at ${clock(found.time)}` : '';
    }

    const me = people.get(page.me);
    const said = { kind: `Signed in: ${[me ? nameOf(page.me) : '', own.runs].filter(Boolean).join(', ')}`, until: `This page stays for you until ${monthDay(page.until)}.` };

    // ---------- while Kvell looks, or holds ----------

    const waiting = (() => {
        if (move.stage === 'holding') return { title: "It's being moved now.", lines: ['Nothing is moved until this page says so. You can leave it and come back.', 'Until it is done, nobody can change who opens a location, or add or remove one. Planning goes on as ever.'] };
        if (move.stage === 'looking') return { title: 'Getting ready', lines: [own.looking, own.waitsFor(move.now?.queue ?? '', true), 'This page looks again by itself. You can leave it and come back.'].filter(Boolean) };
        return null;
    })();

    return { ...said, waiting, threeWords: THREE_WORDS, oneWay: ONE_WAY, before: page.stage === 'draft' ? beforeTheYes() : null, after: page.check ? afterTheYes() : null };

    // ---------- before the yes ----------

    function beforeTheYes() {
        const answers: Answers = move.answers;
        const { ask: asks, opens, notOver, shares, nobody, center, locations } = page as DraftPage; // a page before the yes has them all
        const { users } = center;
        const top = center.parts.find((p) => !p.Under)?.Id ?? null;
        const was = move.before;
        const isAsked = (What: string, is: (a: MoveAsk) => boolean = () => true): boolean => asks.some((a) => a.What === What && is(a));
        const keepOf = (id: Id): boolean | undefined => answers.Keep?.find((k) => k.User === id)?.Yes;
        const superOf = (id: Id): boolean | undefined => answers.Supers?.find((s) => s.User === id)?.Yes;
        const todayOf = (id: Id): MoveOpen[] => opens.filter((o) => o.User === id && o.Today.length > 0);
        /** Asked by the door, unless it has just been answered here and isn't kept yet. */
        const isDone = (asked: boolean, hasAnswer: boolean): boolean => !asked || (move.unkept > 0 && hasAnswer);
        const isWaitingFor = (id: Id): boolean => asks.some((a) => ['keep', 'place', 'super'].includes(a.What) && a.User === id);

        // What is new against the page held when the center itself last changed.
        const factOf = (p: MovePerson | undefined): string => JSON.stringify(p && [p.Name, p.Email, p.Uses, p.Through, p.Old]);
        const isNewPerson = (id: Id): boolean => Boolean(was) && factOf(was?.people?.find((p) => p.Id === id)) !== factOf(people.get(id));
        const isNewPair = (user: Id, location: Id): boolean => {
            const how = (list: MoveOpen[] | undefined) => JSON.stringify(list?.find((o) => o.User === user && o.Location === location)?.Today ?? []);
            return Boolean(was) && how(was?.opens) !== how(opens);
        };

        // Whom an id counts as: the first of those said to be one person.
        const oneOf = (id: Id): Id => {
            const same = new Set([id]);
            for (let size = 0; size !== same.size;) {
                size = same.size;
                for (const s of answers.Same ?? []) if (s.Yes && s.Users.some((x) => same.has(x))) s.Users.forEach((x) => same.add(x));
            }
            return [...same].sort()[0]!;
        };

        const settled = !asks.some((a) => ['keep', 'place', 'super'].includes(a.What));
        const named = [...people.values()].filter((p) => p.Name && p.Uses !== 'no');
        const holders = named.filter((p) => p.Old && (p.Uses === 'yes' || p.Uses === 'unknown'));
        const hasOld = [...people.values()].some((p) => p.Old);
        const supers = users.filter((u) => u.Super);

        // ---------- the questions ----------

        const option = (key: string, label: string, isOn: boolean, on: Edit, off: Edit | null = null): Option => ({ key, label, isOn, on, off });
        const question = (more: Partial<Asked> & Pick<Asked, 'key' | 'legend' | 'isDone'>): Asked => ({ whys: [], options: [], isTick: false, text: null, after: '', isNew: false, ...more });
        const opensText = (id: Id): string => (todayOf(id).length ? `Opens ${placesOf(todayOf(id).map((o) => o.Location))} today.` : 'Opens nothing today.');

        function keepQuestion(p: MovePerson, legend: string, whys: string[]): Asked {
            const yes = keepOf(p.Id);
            // Nobody is brought over for nothing, so "Keep" alone lets nobody in.
            const isForNothing = !todayOf(p.Id).length && !p.Old;
            return question({
                key: `keep ${p.Id}`, legend, whys: isForNothing ? [...whys, `${p.Id === page.me ? 'You open nothing today, so' : 'So'} even with "Keep" ${p.Id === page.me ? 'you' : 'they'} won't be brought over. To let them in, ask for them in People and access after the move.`] : whys, isNew: isNewPerson(p.Id), isDone: isDone(isAsked('keep', (a) => a.User === p.Id), yes !== undefined),
                options: [option('yes', 'Keep', yes === true, { q: 'keep', users: [p.Id], yes: true }), option('no', 'Leave out', yes === false, { q: 'keep', users: [p.Id], yes: false })]
            });
        }
        function superQuestion(p: MovePerson, legend: string, whys: string[]): Asked {
            const yes = superOf(p.Id);
            return question({
                key: `super ${p.Id}`, legend, whys, isNew: isNewPerson(p.Id), isDone: isDone(isAsked('super', (a) => a.User === p.Id), yes !== undefined),
                options: [option('yes', 'Yes', yes === true, { q: 'super', user: p.Id, yes: true }), option('no', 'No', yes === false, { q: 'super', user: p.Id, yes: false })]
            });
        }
        const isKeepShown = (p: MovePerson): boolean => p.Uses !== 'otherSet' && (isAsked('keep', (a) => a.User === p.Id) || keepOf(p.Id) !== undefined);
        const isSuperShown = (p: MovePerson): boolean => holders.includes(p) && keepOf(p.Id) !== false && (isAsked('super', (a) => a.User === p.Id) || superOf(p.Id) !== undefined);
        /** What tells whoever answers who this is, where Kvell can't tell who may still sign in. */
        const whoTheyAre = (p: MovePerson): string[] => {
            const day = p.Changed ? `Last changed something ${monthDay(p.Changed)}${p.Changed.slice(0, 4) === today.slice(0, 4) ? '' : `, ${p.Changed.slice(0, 4)}`}.` : 'Has never changed anything.';
            return [...(p.Mail ? [own.mail] : []), ...(p.Uses === 'unknown' ? [[p.Email ? `${p.Email}.` : '', day].filter(Boolean).join(' ')] : []), ...(p.Mail || p.Uses === 'unknown' ? [opensText(p.Id)] : [])];
        };

        const rows: QuestionRow[] = [];
        const add = (sets: Asked[], heading = '', lead = '') => {
            if (sets.length) rows.push({ key: sets[0]!.key, heading, lead, sets, isDone: sets.every((s) => s.isDone), isNew: sets.some((s) => s.isNew) });
        };

        // Whoever makes the move first, both questions about them together.
        for (const p of named.filter((x) => x.Runner)) {
            const isBoth = isKeepShown(p) && isSuperShown(p);
            const lead = `You are making this move${todayOf(p.Id).length ? ', you open Kvell today' : ''}, and you hold the old permission.`;
            if (isBoth) add([keepQuestion(p, 'Keep yourself in?', p.Mail ? [own.mail] : []), superQuestion(p, 'Be a super admin?', [])], `About you, ${nameOf(p.Id)}`, lead);
            else {
                if (isKeepShown(p)) add([keepQuestion(p, `You are making this move${todayOf(p.Id).length ? ', and you open Kvell today' : ''}. Keep yourself in?`, p.Mail ? [own.mail] : [])]);
                if (isSuperShown(p)) add([superQuestion(p, 'Be a super admin yourself?', ['You hold the old permission today.'])]);
            }
        }
        for (const p of named.filter((x) => !x.Runner)) {
            if (isKeepShown(p)) add([keepQuestion(p, `Keep ${nameOf(p.Id)}?`, whoTheyAre(p))]);
            if (isSuperShown(p)) add([superQuestion(p, `Make ${nameOf(p.Id)} a super admin?`, ['Holds the old permission today.', ...(p.Mail && !isKeepShown(p) ? [own.mail] : [])])]);
        }
        // Everyone a permission set or a profile brings, answered at once, with every name.
        const bySets = new Map<string, MovePerson[]>();
        for (const p of named.filter((x) => x.Uses === 'otherSet')) bySets.set(JSON.stringify(p.Through ?? []), [...(bySets.get(JSON.stringify(p.Through ?? [])) ?? []), p]);
        for (const [sets, brought] of bySets) {
            const [only] = brought;
            const isOne = brought.length === 1;
            const users_ = brought.map((p) => p.Id);
            const isOut = users_.every((id) => keepOf(id) === false);
            const theirs = todayOf(only!.Id).map((o) => o.Location);
            add([question({
                key: `through ${sets}`, isNew: users_.some(isNewPerson),
                legend: isOne ? `${nameOf(only!.Id)} ${theirs.length ? `opens ${placesOf(theirs)} today` : 'holds the old permission'} ${own.without}.` : `${brought.length} people use Kvell today ${own.without}: ${listed(users_.map(nameOf))}.`,
                whys: [own.through(only!.Through ?? [])],
                options: [option('no', isOne ? 'Leave out' : `Leave all ${brought.length} out`, isOut, { q: 'keep', users: users_, yes: false })],
                after: own.toKeep(isOne ? nameOf(only!.Id) : 'any of them'), isDone: isDone(users_.some((id) => isAsked('keep', (a) => a.User === id)), isOut)
            })]);
        }
        // Who opens a location only by the part's own settings.
        for (const o of opens.filter((x) => x.Today.length > 0 && !isUsual(x.Today) && keepOf(x.User) !== false && people.get(x.User)?.Uses !== 'otherSet')) {
            const as = answers.Places?.find((p) => p.User === o.User && p.Location === o.Location)?.As;
            const isAskedHere = isAsked('place', (a) => a.User === o.User && a.Location === o.Location);
            if (!isAskedHere && as === undefined) continue;
            const [name, place] = [nameOf(o.User), placeName(o.Location)];
            const isLook = o.Today[0] === 'look';
            const { title, why } = (isLook ? own.look : own.unusual)(name, place);
            add([question({
                key: `place ${o.User} ${o.Location}`, legend: title, whys: [why], isNew: isNewPair(o.User, o.Location), isDone: isDone(isAskedHere, as === 'letIn' || as === 'leaveOut'),
                options: [
                    option('letIn', isLook ? `Let in to ${place}. ${name} will be able to change things too.` : `Let in to ${place}`, as === 'letIn', { q: 'place', user: o.User, location: o.Location, as: 'letIn' }),
                    option('leaveOut', `Leave out of ${place}`, as === 'leaveOut', { q: 'place', user: o.User, location: o.Location, as: 'leaveOut' })
                ]
            })]);
        }
        // A super admin named by hand, where nobody who holds the old permission is one.
        const isConfirmed = holders.some((p) => superOf(p.Id) === true && keepOf(p.Id) !== false);
        const canBeNamed = named.filter((p) => !holders.includes(p) && (users.some((u) => u.Id === p.Id) || superOf(p.Id) === true) && keepOf(p.Id) !== false);
        const isNamed = canBeNamed.some((p) => superOf(p.Id));
        // The last one unticked: still there while that is being kept.
        const isUnnaming = move.unkept > 0 && canBeNamed.some((p) => page.answers?.Supers?.some((s) => s.User === p.Id && s.Yes));
        if (!isConfirmed && (isAsked('nameSuper') || isNamed || isUnnaming)) {
            const why = holders.length ? 'You said no to everyone who holds the old permission, so name at least one.' : 'Name at least one.';
            add([question({
                key: 'nameSuper', legend: 'Who will be a super admin?', isTick: true, isDone: isNamed && isDone(isAsked('nameSuper'), true),
                whys: canBeNamed.length ? [`${why} Two is better: each can check the other. Whoever you name can change who has access, and erase a person's details.`] : ['Nobody who is kept opens a location, so there is nobody to name yet. Keep someone who does, or make someone above a super admin.'],
                options: canBeNamed.map((p) => option(p.Id, withYou(p.Id), superOf(p.Id) === true, { q: 'super', user: p.Id, yes: true }, { q: 'super', user: p.Id, yes: null }))
            })]);
        }
        const superPersons = new Set(supers.map((u) => u.Person));
        if (isAsked('one') || (answers.One === true && superPersons.size === 1)) {
            // Whoever the answers make the only one now, whom the yes is kept for. The page read last may be older than those.
            const said = superIds(answers);
            const isRead = JSON.stringify(said) === JSON.stringify(superIds(page.answers ?? {}));
            const who = (isRead ? supers.map((u) => u.Id) : said).map(nameOf);
            if (!isRead && said.length !== 1) add([question({ key: 'one', legend: 'Is one super admin enough?', whys: ['Who will be a super admin has changed above. You can answer this once that is kept and Kvell has read the page again.'], isDone: false })]);
            else add([question({
                key: 'one', legend: 'Is one super admin enough?', isTick: true, isDone: isDone(isAsked('one'), answers.One === true),
                whys: [...(who.length > 1 ? [`${listed(who)} are one person, so that is one super admin.`] : []), 'Two is better: each can check the other.'],
                options: [option('yes', `${who[0]} will decide alone, on their own access too. Each time is marked in the access record.`, answers.One === true, { q: 'one', yes: true }, { q: 'one', yes: false })]
            })]);
        }
        // Whether two sign-ins are one person: those asked about, and those said. One of them left out still joins two others who aren't.
        const isKept = (id: Id): boolean => keepOf(id) !== false;
        const joinedBy = (users_: Id[]): Id[] => named.map((p) => p.Id).filter((id) => isKept(id) && oneOf(id) === oneOf(users_[0]!));
        const asksSame = asks.filter((a) => a.What === 'same').map((a) => a.Users ?? []);
        const pairs = new Map<string, [Id, Id]>();
        for (const [users_, isThere] of [...asksSame.map((u) => [u, true] as const), ...(answers.Same ?? []).map((s) => [s.Users, s.Users.every(isKept) || (s.Yes && joinedBy(s.Users).length > 1)] as const)]) {
            if (isThere && users_.length === 2 && users_.every((id) => people.has(id))) pairs.set([...users_].sort().join(' '), users_ as [Id, Id]);
        }
        const order = [...people.keys()];
        const byPeople = ([a, b]: [Id, Id], [c, d]: [Id, Id]) => order.indexOf(a) - order.indexOf(c) || order.indexOf(b) - order.indexOf(d);
        const isPair = (users_: Id[], two: [Id, Id]): boolean => two.every((id) => users_.includes(id));
        for (const two of [...pairs.values()].map((p) => [...p].sort((a, b) => order.indexOf(a) - order.indexOf(b)) as [Id, Id]).sort(byPeople)) {
            const yes = answers.Same?.find((s) => isPair(s.Users, two))?.Yes;
            const [one, other] = two.map((id) => people.get(id)!) as [MovePerson, MovePerson];
            const isOneName = plain(one.Name) === plain(other.Name);
            const out = two.filter((id) => !isKept(id));
            add([question({
                key: `same ${[...two].sort().join(' ')}`, legend: isOneName ? `Are these two ${one.Name}s one person?` : `Are ${nameOf(one.Id)} and ${nameOf(other.Id)} one person?`,
                whys: [two.map((id) => `${(isOneName && people.get(id)?.Email) || nameOf(id)} ${todayOf(id).length ? `opens ${placesOf(todayOf(id).map((o) => o.Location))}` : 'opens nothing today'}.`).join(' '),
                    out.length && yes ? `${listed(out.map(nameOf))} ${out.length === 1 ? 'is' : 'are'} left out, but this still makes ${listed(joinedBy(two).map(nameOf))} one person.` : ''].filter(Boolean),
                options: [option('yes', 'Yes, one person with two sign-ins', yes === true, { q: 'same', users: two, yes: true }), option('no', 'No, two people', yes === false, { q: 'same', users: two, yes: false })],
                after: 'Check before you answer. No single change puts a wrong answer right afterwards.', isNew: two.some(isNewPerson), isDone: isDone(isAsked('same', (a) => isPair(a.Users ?? [], two)), yes !== undefined)
            })]);
        }
        // Someone who would open a location they don't open today: only ever with a yes to it.
        for (const o of opens.filter((x) => x.Today.length === 0 && x.After !== null)) {
            const yes = answers.Gains?.some((g) => g.User === o.User && g.Location === o.Location) === true;
            add([question({
                key: `gain ${o.User} ${o.Location}`, legend: `${nameOf(o.User)} would open ${placeName(o.Location)}, and doesn't today.`, isTick: true, isNew: isNewPair(o.User, o.Location),
                whys: [[nobody.includes(o.Location) ? 'Nobody opens it today.' : '', o.After === 'above' ? 'A super admin who held the old permission is in charge of the whole center, so they open every location.' : ''].filter(Boolean).join(' ')].filter(Boolean),
                options: [option('yes', `Yes, open ${placeName(o.Location)} to them`, yes, { q: 'gain', user: o.User, location: o.Location, yes: true }, { q: 'gain', user: o.User, location: o.Location, yes: false })],
                after: o.After === 'above' ? `If they shouldn't, don't make them a super admin above.` : '', isDone: isDone(isAsked('gain', (a) => a.User === o.User && a.Location === o.Location), yes)
            })]);
        }
        const zones = [...new Set(locations.map((l) => l.Zone).filter((z): z is string => Boolean(z)))];
        if (isAsked('zone') || (zones.length > 1 && answers.Zone)) {
            const choices = zones.length ? zones : [Intl.DateTimeFormat().resolvedOptions().timeZone];
            add([question({
                key: 'zone', legend: 'Which time zone is the whole center in?', isDone: isDone(isAsked('zone'), Boolean(answers.Zone)),
                whys: ["The locations don't all have the same one. A first or last day starts and ends by it."],
                options: choices.map((zone) => option(zone, zone.replace(/_/g, ' '), answers.Zone === zone, { q: 'zone', zone })), after: 'Nothing can change this yet after the move.'
            })]);
        }
        /** Said wherever a name is typed, until one is typed again. */
        const typedGone = page.cloudflare?.typedGone ? "Someone's details were erased, so the names typed on this page were cleared. Please type them again." : '';
        if (isAsked('name') || answers.Name !== undefined) {
            const name = answers.Name ?? '';
            const isGood = name.trim() !== '' && name.length <= LONGEST;
            add([question({
                key: 'name', legend: 'What is the whole center called?', whys: [typedGone, locations.length ? `It sits above ${placesOf(locations.map((l) => l.Id as Id))}.` : ''].filter(Boolean), isDone: isDone(isAsked('name'), isGood),
                text: { label: 'Name of the center', value: name, error: name && !isGood ? `Write a name of ${LONGEST} characters or fewer.` : '' }, after: 'Nothing can change this name yet after the move.'
            })]);
        }
        for (const a of asks.filter((x) => x.What === 'location')) {
            add([question({ key: `location ${a.Location ?? ''}`, legend: a.Location ? 'A location has no name.' : "A location can't be read.", whys: [a.Location ? 'Give it one in Setup, then press "Look again".' : 'The move waits until whoever looks after your Kvell has put it right.'], isDone: false })]);
        }
        if (isAsked('comeIn')) {
            add([question({
                key: 'comeIn', legend: 'No super admin has opened Kvell since this move was opened.', isDone: false,
                whys: [`Ask ${listed(supers.map((u) => nameOf(u.Id)))} to open Kvell once, so you know that a super admin can sign in. Then press "Look again".`]
            })]);
        }

        // ---------- the titles ----------

        const titleOf = (location: Id | null): string => answers.Titles?.find((t) => t.Location === location)?.Title ?? center.positions.find((p) => p.Part === (location ?? top))?.Title ?? '';
        const titleField = (location: Id | null): TitleField => ({
            key: location ?? 'whole', location, label: location ? placeName(location) : 'Whole center', value: titleOf(location),
            error: isAsked('title', (a) => (a.Location ?? null) === location) && move.unkept === 0 ? `This can't be used. Write what the position is called, not anyone's name, in ${LONGEST} characters or fewer.` : ''
        });
        const titles = [null, ...locations.flatMap((l) => (l.Id ? [l.Id] : []))].map(titleField);
        // The rules always make the position, so its title is always asked for.
        const isTopHeld = supers.some((u) => people.get(u.Id)?.Old);
        const topNote = isTopHeld || !settled ? '' : 'Nobody holds the position for the whole center yet. A super admin can ask for someone afterwards.';
        const wrongTitles = asks.filter((a) => a.What === 'title').length;

        const sets = rows.flatMap((r) => r.sets);
        const left = sets.filter((s) => !s.isDone).length + (move.unkept ? 0 : wrongTitles);

        // ---------- what will be different ----------

        const differences: Row[] = [];
        const lost = new Map<string, { user: Id, why: string, at: Id[] }>();
        for (const o of opens.filter((x) => x.Today.length > 0 && x.After === null && !(x.Why === null && asks.length > 0))) {
            const key = `${o.User} ${o.Why}`;
            lost.set(key, { user: o.User, why: o.Why ?? '', at: [...(lost.get(key)?.at ?? []), o.Location] });
        }
        const LOST: Record<string, string> = {
            leftOut: 'You answered "Leave out".', notSuper: "They hold the old permission, and you said they won't be a super admin. Nothing else opens it to them.",
            noName: "Kvell can't bring over a sign-in it has no name for.", '': "Kvell can't explain this. You can still press yes: nothing is moved, and you get a code to send for support."
        };
        for (const [key, { user, why, at: where }] of lost) differences.push({ key: `lost ${key}`, name: `${nameOf(user)} will no longer open ${placesOf(where)}`, lines: [LOST[why]!], tag: 'Loses access', isProblem: true, isNew: where.some((l) => isNewPair(user, l)) });
        for (const o of opens.filter((x) => x.Today[0] === 'look' && x.After !== null)) {
            differences.push({ key: `save ${o.User} ${o.Location}`, name: `${nameOf(o.User)} will be able to save in ${placeName(o.Location)}`, lines: ['Today they can only look. You answered "Let in".'], tag: 'Can now save', isProblem: false, isNew: isNewPair(o.User, o.Location) });
        }
        for (const o of opens.filter((x) => x.Today.length === 0 && x.After !== null && x.Why === 'gain')) {
            differences.push({ key: `gain ${o.User} ${o.Location}`, name: `${nameOf(o.User)} will open ${placeName(o.Location)}`, lines: ["They don't open it today. You said yes to it."], tag: 'Opens more', isProblem: false, isNew: isNewPair(o.User, o.Location) });
        }
        const groups: Group[] = [
            {
                key: 'notOver', title: 'Not brought over',
                rows: notOver.map((n) => ({
                    key: `over ${n.User}`, name: nameOf(n.User), tag: '', isProblem: false, isNew: Boolean(was) && !was?.notOver?.some((x) => x.User === n.User && x.Why === n.Why),
                    lines: [n.Why === 'off'
                        ? `${n.Locations.length ? `Still named at ${placesOf(n.Locations)}. ` : ''}Can't sign in today. If they come back, ask for them in People and access.`
                        : `${n.Locations.length ? `Opens ${placesOf(n.Locations)} today. ` : ''}If it is someone you know, let them in from People and access afterwards.`]
                }))
            },
            { key: 'shares', title: own.shares, rows: shares.map((s) => ({ key: `share ${s.Id}`, name: placeName(s.Location), lines: [own.share(s.To)], tag: '', isProblem: false, isNew: Boolean(was) && !was?.shares?.some((x) => x.Id === s.Id) })) },
            { key: 'files', title: "Can't be removed whole after the move", rows: (page.salesforce?.fromFile ?? []).map((id) => ({ key: `file ${id}`, name: placeName(id), lines: [own.files], tag: '', isProblem: false, isNew: false })) }
        ].filter((g) => g.rows.length > 0);
        /** Someone of the page held before, told apart as nameOf does from anyone there then or now. */
        const wasNamed = (id: Id): string => {
            const p = was?.people?.find((x) => x.Id === id);
            if (!p?.Name) return NAMELESS;
            return p.Email && [...(was?.people ?? []), ...people.values()].some((x) => x.Id !== id && plain(x.Name) === plain(p.Name)) ? `${p.Name} (${p.Email})` : p.Name;
        };
        /** What was so on the page held before and isn't now, which no row can mark. */
        const gone = [...new Set([
            ...(was?.locations ?? []).filter((l) => l.Id && !places.has(l.Id)).map((l) => `${l.Name ?? 'A location'} is gone.`),
            ...(was?.opens ?? []).filter((o) => o.Today.length > 0 && places.has(o.Location) && !opens.some((x) => x.User === o.User && x.Location === o.Location && x.Today.length > 0))
                .map((o) => `${wasNamed(o.User)} no longer opens ${placeName(o.Location)} today.`)
        ])];

        // ---------- how many ----------

        const persons = (ids: Id[]): number => new Set(ids.map(oneOf)).size;
        const nowIds = [...new Set(opens.filter((o) => o.Today.length > 0).map((o) => o.User))];
        const stillAsked = asks.filter((a) => a.What === 'same' && (a.Users ?? []).every((id) => nowIds.includes(id)));
        const [firstPair] = stillAsked;
        const orFewer = (() => {
            if (!firstPair?.Users) return '';
            if (stillAsked.length > 1) return ', or fewer if some of them are one person';
            const [a, b] = firstPair.Users as [Id, Id];
            const isOneName = plain(people.get(a)?.Name ?? '') === plain(people.get(b)?.Name ?? '');
            return `, or ${persons(nowIds) - 1} if ${isOneName ? `the two ${people.get(a)?.Name}s` : `${nameOf(a)} and ${nameOf(b)}`} are one person`;
        })();
        const twice = [...new Set((answers.Same ?? []).filter((s) => s.Yes && s.Users.every((id) => nowIds.includes(id))).map((s) => oneOf(s.Users[0]!)))]
            .map((one) => nowIds.filter((id) => oneOf(id) === one))
            .map((theirs) => `${people.get(theirs.find(isKept) ?? theirs[0]!)?.Name ?? NAMELESS} has ${count(theirs.length, 'sign-in', 'sign-ins')} and is counted once.`);
        const names = placesOf(locations.map((l) => l.Id as Id));
        const lines = [
            locations.length ? `${count(locations.length, 'location', 'locations')}: ${names}.` : 'No location yet.',
            `People who can open Kvell today: ${persons(nowIds)}${orFewer}.`,
            `People who will after: ${asks.length ? 'not known until you have answered everything.' : `${persons(users.map((u) => u.Id))}.`}`,
            ['These count people, not sign-ins.', ...twice].join(' ')
        ];

        // ---------- each location ----------

        const TODAY: Record<Reason, string> = { old: 'holds the old permission', owns: 'owns it', everyone: 'it is open to every admin', chosen: 'chosen for it', salesforce: own.only.charAt(0).toLowerCase() + own.only.slice(1), look: 'can look, but not save' };
        const AFTER: Record<After, string> = { inCharge: 'in charge', above: 'in charge of the whole center', letIn: 'let in' };
        function personAt(o: MoveOpen): PlacePerson {
            const name = withYou(o.User);
            const after = o.After ? AFTER[o.After] : isWaitingFor(o.User) ? 'waiting for your answer' : "won't open it";
            const canChange = isUsual(o.Today) && (o.After === 'inCharge' || o.After === 'letIn');
            const label = o.After === 'inCharge' ? 'Change to let in' : 'Put in charge';
            return {
                key: `${o.User} ${o.Location}`, name, text: `Today: ${o.Today.length ? listed(o.Today.map((r) => TODAY[r])) : "doesn't open it"}. After: ${after}.`, isNew: isNewPair(o.User, o.Location),
                change: canChange ? { label, says: `${label}: ${name}, ${placeName(o.Location)}`, edit: { q: 'place', user: o.User, location: o.Location, as: o.After === 'inCharge' ? 'letIn' : 'inCharge' } } : null
            };
        }
        const placeRows = locations.filter((l) => l.Id).map((l): PlaceRow => {
            const id = l.Id as Id;
            const here = opens.filter((o) => o.Location === id);
            const before = here.filter((o) => o.Today.length > 0);
            const after = here.filter((o) => o.After !== null);
            const isWaitingHere = here.some((o) => isWaitingFor(o.User) || isAsked('same', (a) => (a.Users ?? []).includes(o.User)));
            const loses = before.filter((o) => o.After === null && !isWaitingFor(o.User)).length;
            const saves = after.filter((o) => o.Today[0] === 'look').length;
            const gains = after.filter((o) => o.Today.length === 0).length;
            const more = [
                saves ? `${count(saves, 'person', 'people')} will now be able to save.` : '',
                gains ? `${count(gains, 'person', 'people')} will open it who ${gains === 1 ? "doesn't" : "don't"} today.` : ''
            ].filter(Boolean).join(' ');
            const everyone = after.filter((o) => o.Today.includes('everyone') && o.After === 'inCharge').length;
            const isNobodys = nobody.includes(id);
            const isNewPlace = Boolean(was) && !was?.locations?.some((x) => x.Id === id && x.Name === l.Name);
            const isThere = Boolean(was?.locations?.some((x) => x.Id === id));
            const changed = isThere ? before.filter((o) => isNewPair(o.User, id)) : [];
            const isBefore = (o: MoveOpen): boolean => Boolean(was?.opens?.some((x) => x.User === o.User && x.Location === id && x.Today.length > 0));
            const [another, first] = [changed.filter(isBefore), changed.filter((o) => !isBefore(o))].map((list) => listed(list.map((o) => nameOf(o.User))));
            // Left out while only the part's own settings opened it to them, which isn't so any more.
            const undone = before.filter((o) => isUsual(o.Today) && o.After !== null && answers.Places?.some((p) => p.User === o.User && p.Location === id && p.As === 'leaveOut'));
            return {
                id, name: placeName(id), people: here.map(personAt), loses: loses ? `${loses === 1 ? '1 person loses' : `${loses} people lose`} access.` : '', more, isNew: isNewPlace || changed.length > 0,
                counts: `Open today: ${persons(before.map((o) => o.User))}. After: ${isWaitingHere ? 'waiting for your answers.' : `${persons(after.map((o) => o.User))}.${!loses && !more && before.length ? ' The same people.' : ''}`}`,
                lines: [
                    first ? `New here since you last looked: ${first}.` : '', another ? `Opens it another way than when you last looked: ${another}.` : '',
                    ...undone.map((o) => `You answered "Leave out" for ${nameOf(o.User)}. That no longer holds: they open it another way now, so they will go on opening it.`),
                    everyone ? `${placeName(id)} is open to every admin today, so ${everyone === 1 ? 'the one person this is about becomes' : `all ${everyone} become`} in charge of it. You can change ${everyone === 1 ? 'that' : 'any of them'} to "let in".` : '',
                    isNobodys ? (after.length ? 'Nobody opens it today. After the move only whoever is in charge of the whole center does.' : 'Nobody opens it today, and nobody will after the move until a super admin lets someone in.') : ''
                ].filter(Boolean)
            };
        });

        // ---------- the super admins, and the yes ----------

        const superRows: Row[] = [
            ...supers.map((u) => ({ key: u.Id, name: nameOf(u.Id), lines: [u.Id === page.me ? 'You' : '', supers.some((x) => x.Id !== u.Id && x.Person === u.Person) ? 'One person with two sign-ins, counted once.' : ''].filter(Boolean), tag: '', isProblem: false, isNew: false })),
            ...holders.filter((p) => isWaitingFor(p.Id) && !supers.some((u) => u.Id === p.Id)).map((p) => ({ key: p.Id, name: nameOf(p.Id), lines: ['Waiting for your answer above.'], tag: '', isProblem: false, isNew: false }))
        ];
        /** Who has opened Kvell since, where the part can't tell who can still sign in. */
        const cameIn = supers.filter((u) => people.get(u.Id)?.Uses === 'unknown' && people.get(u.Id)?.CameIn).map((u) => nameOf(u.Id));

        const stopped = move.now?.stopped;
        const waitsFor = own.waitsFor(move.now?.queue ?? '');
        const hasLooked = Boolean(page.lookedAt);
        const isTooLarge = stopped?.why === 'tooLarge';
        const held = (() => {
            if (move.unkept || move.isKeeping) return move.isKeeping ? 'Keeping your answer…' : "Your last answer isn't kept yet.";
            if (isTooLarge) return stopped?.message ?? '';
            if (!hasLooked) return NOT_LOOKED;
            if (waitsFor) return waitsFor;
            return left ? `Something still needs your answer: ${count(left, 'question', 'questions')}, marked above.` : '';
        })();
        const isUnexplained = asks.length === 0 && opens.some((o) => o.Why === null);
        const notices = [
            stopped && !isTooLarge && !move.unheard ? `Your last yes moved nothing. ${stopped.message}` : '', isTooLarge ? stopped?.message ?? '' : '',
            move.ranOut ? 'Your last yes ran out of time, so nothing was moved. Please press yes again.' : '',
            page.cloudflare?.thrownAway ? 'This took the place of a move someone else had begun. Their answers are gone.' : '',
            page.cloudflare?.oldSetting === false ? own.settingUnread : '', waitsFor,
            !hasLooked && !isTooLarge && move.stage !== 'looking' ? NOT_LOOKED : ''
        ].filter(Boolean);
        const isMarked = [...rows, ...differences, ...groups.flatMap((g) => g.rows), ...placeRows].some((r) => r.isNew);
        const changed = was ? `${move.unheard ? 'The' : 'This move has changed nothing. But the'} center itself changed since you last looked.${isMarked ? ' What is new is marked.' : gone.length ? '' : ' Who opens what is still the same.'}` : '';

        return {
            hasLooked, notices, changed, gone, lines, looked: page.lookedAt ? `Kvell last looked ${at(page.lookedAt)}.` : '', canTryQueue: move.now?.queue === 'failed',
            rows, left, total: sets.length, titles, typedGone, topNote, differences, isSame: !differences.length && !asks.length, canGrow: asks.length > 0, groups,
            everyone: [
                hasOld ? 'The old permission stops working. Super admins run access in its place.' : 'Super admins decide who has access.',
                'Letting someone in takes two people, unless there is only one super admin.', "Someone in charge of a location can ask for others to get in. Someone let in can't.",
                `A location added later opens to whoever adds it, and to nobody else until it is given a place.${hasOld ? ' Today those with the old permission open it at once.' : ''}`,
                "Only a super admin can erase a person's details.", ...own.everyone
            ],
            places: placeRows, supers: superRows, cameIn: cameIn.length ? `Opened Kvell since this move was opened: ${listed(cameIn)}.` : '',
            canAdd: Boolean(page.cloudflare) && own.add,
            /** Everyone who can be said to be one person with someone else. */
            twins: named.filter((p) => keepOf(p.Id) !== false).map((p) => ({ id: p.Id, name: withYou(p.Id) })),
            canSayYes: held === '' && Boolean(page.mark), held,
            yesNote: isUnexplained ? "Kvell can't explain a difference above. You can press yes, but nothing will be moved: you get a code to send for support." : 'Kvell looks once more first. If anything has changed since you read this, nothing is moved.'
        };
    }

    // ---------- after it ----------

    function afterTheYes() {
        const check = page.check!;
        const here = page.salesforce;
        const steps = moveSteps(here?.left ?? [], nameOf, placeName, page);
        const settings = own.settings(page.cloudflare?.settings ?? []);
        const isByHand = steps.length > 0 && steps.every((s) => s.byHand);
        const things = steps.length + (settings.length ? 1 : 0);

        function changedBy(entry: { At: string, By?: Id } | null | undefined): string {
            if (!entry) return 'Changed outside People and access.';
            return `Changed in People and access ${at(entry.At)}${entry.By ? `, by ${nameOf(entry.By)}` : ''}.`;
        }
        const ids = [...new Set([...(page.locations ?? []).map((l) => l.Id as Id), ...check.opens.map((o) => o.Location)])];
        const locations = ids.map((id): Row => {
            const theirs = check.opens.filter((o) => o.Location === id);
            const [then, since] = [theirs.filter((o) => o.After).length, theirs.filter((o) => o.Now).length];
            const changed = theirs.filter((o) => !o.After !== !o.Now);
            return {
                key: id, name: places.get(id)?.Name ?? 'A location that is gone', tag: changed.length ? 'Changed since' : '', isProblem: false, isNew: false,
                lines: [`${then} ${then === 1 ? 'was' : 'were'} to open it. ${since} ${since === 1 ? 'does' : 'do'}.`, ...changed.map((o) => `${nameOf(o.User)} ${o.Now ? "opens it, and wasn't to" : "was to open it, and doesn't"}. ${changedBy(o.Entry)}`)]
            };
        });
        const superIds = [...new Set([...check.supers.said, ...check.supers.now])];
        const supers = superIds.map((id): Row => {
            const [then, since] = [check.supers.said.includes(id), check.supers.now.includes(id)];
            return { key: id, name: nameOf(id), lines: [[id === page.me ? 'You.' : '', then ? `Named in your yes${since ? '.' : ", and isn't one now."}` : 'Became one since.'].filter(Boolean).join(' ')], tag: '', isProblem: false, isNew: false };
        });
        const looked = here?.looked;
        const seen = here?.seesAll || here?.seenPast ? PART.people.outside({ seesAll: here.seesAll, seenPast: here.seenPast }) : [];
        const what = (() => {
            if (here?.running) return 'Kvell is putting the rest right now. This page looks again by itself.';
            if (!things) {
                const theirs = own.byHand.filter((s) => !(s.tick && looked));
                if (!theirs.length) return 'Nothing is left to do.';
                return `Kvell has nothing left to put right. ${theirs.length === 1 ? 'One thing below is' : `${theirs.length} things below are`} only for you to do${theirs.some((s) => s.tick) ? ' or check' : ''}.`;
            }
            return `${things === 1 ? 'One thing is' : `${things} things are`} ${own.notDone}.`;
        })();
        return {
            what, line: `${what} Kvell already opens each location only to the right people.`, steps, isByHand, isRunning: here?.running === true, settings, locations, supers,
            leftOut: check.leftOut.map((id): Row => ({ key: id, name: nameOf(id), lines: [], tag: '', isProblem: false, isNew: false })), leftOutNote: own.outOf, seen,
            byHand: own.byHand.map((s): Step => ({ key: s.key, title: s.title, lines: [...s.lines], canTick: s.tick && !looked, ticked: s.tick && looked ? `${nameOf(looked.by)} looked ${at(looked.at)}.` : '' }))
        };
    }
}
export type MoveView = ReturnType<typeof moveView>;
