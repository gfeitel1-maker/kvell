/**
 * The way back in on Cloudflare (docs/engineering/access-move.md, "The way back in"), for when no super admin can sign in:
 * whoever runs the account sets KVELL_NEW_SUPER_ADMIN to the day, the new one's email, the word `lost` and the email of every
 * super admin there is, and that one person is a super admin when they next sign in, 14 days after Kvell first saw it.
 *
 * It waits because Kvell can't see who can still sign in. Any super admin who opens Kvell meanwhile ends it for good, whether or
 * not the setting is still there. However it ends but by being used, the access record says so, for every super admin to see.
 * Nothing answers it to anyone, and no call reaches it: it is told of everyone who opens Kvell (`arrive`), and that is all.
 *
 * What is kept, under the place's one key for it: a digest of the setting that waits and when Kvell first saw it, and the digests
 * of those used, ended or run out, which never do anything again. A center where none was ever seen keeps nothing.
 */
import type { Door, Known } from 'kvell/door';
import { daysAfter, digestOf, earliestDay, latestDay, NAMED_EMAIL, plain } from '../core/door/moveDesk.ts';
import { isDate, isRecord, isSuper, records, userWhoCounts } from '../core/door/mayAccess.ts';

const DAY = 86400000;
/** How long after its day Kvell must first see a setting, how long it then waits, and until when it can be used. */
const DAYS_TO_BE_SEEN = 7;
const WAITS = 14 * DAY;
const RUNS_OUT = 30 * DAY;

/** Said in the place's log, holding nothing of the setting and naming nobody. */
export const SAYS = {
    notOne: 'Kvell: KVELL_NEW_SUPER_ADMIN must hold a day, the email of the new super admin, the word "lost", and the email of every super admin there is, like "2027-03-02 riley@example.com lost dana@example.com morgan@example.com". It holds something else, so it does nothing.',
    notMoved: "Kvell: this center isn't moved over to People and access, so KVELL_NEW_SUPER_ADMIN does nothing.",
    notYet: "Kvell: the day in KVELL_NEW_SUPER_ADMIN hasn't come yet, so it does nothing.",
    tooLate: 'Kvell: the day in KVELL_NEW_SUPER_ADMIN is more than 7 days ago, so it does nothing. Set it again with today\'s day.',
    over: 'Kvell: KVELL_NEW_SUPER_ADMIN was used or ended before, so it does nothing. It can be deleted.',
    waits: 'Kvell: KVELL_NEW_SUPER_ADMIN was seen. Whoever it names is a super admin when they sign in 14 days from now or later, and before 30 days are over, if no super admin opens Kvell before then.',
    opened: 'Kvell: a super admin opened Kvell, so KVELL_NEW_SUPER_ADMIN names nobody and never will.',
    replaced: 'Kvell: KVELL_NEW_SUPER_ADMIN was changed, so what it held before names nobody and never will.',
    ranOut: "Kvell: whoever KVELL_NEW_SUPER_ADMIN named didn't sign in within 30 days, so it names nobody and never will.",
    notNamed: "Kvell: who has access couldn't be read, or whoever KVELL_NEW_SUPER_ADMIN names isn't clear in it, so it names nobody and never will.",
    used: 'Kvell: whoever KVELL_NEW_SUPER_ADMIN named is a super admin now. It can be deleted.'
};
export const notAll = (supers: number): string =>
    `Kvell: KVELL_NEW_SUPER_ADMIN must list as lost every super admin there is, by each email they sign in with: ${supers} in all. It doesn't, so it names nobody and never will.`;
/** Said to a super admin whose opening Kvell couldn't be kept: they are never let past as if they hadn't. */
export const NOT_KEPT = "Kvell couldn't write something down that it has to keep. Please try again in a minute.";

interface Kept {
    waiting: { setting: string; at: number } | null;
    /** Digests of the settings that do nothing any more. */
    spent: string[];
}

export interface WayBackPlace {
    /** KVELL_NEW_SUPER_ADMIN, as it is set. */
    setting: unknown;
    clock(): number;
    door(): Door;
    personOf(email: string): Promise<Known>;
    recall(): unknown;
    remember(kept: unknown): void;
    /** What the door holds now and `kept`, in one save, or none of it: throws then, the door back as it was. */
    save(kept: unknown): void;
    log(words: string): void;
}

export interface WayBack {
    /** Waited for before anything else of a call: works out once what takes waiting. */
    ready(): Promise<void>;
    /** Told of everyone who opens Kvell, at each call, before it is answered. Throws only to a super admin whom it can't keep. */
    arrive(person: Known): void;
}

/** The day, the new one's email and the lost ones' a setting holds, or null when it is anything else. */
export function wayBackSetting(setting: unknown): { day: string; email: string; lost: string[] } | null {
    const [day, email, word, ...lost] = String(setting ?? '').trim().split(/\s+/);
    if (!isDate(day) || word !== 'lost' || ![email, ...lost].every((e) => NAMED_EMAIL.test(e))) return null;
    const [named, ...gone] = [email, ...lost].map(plain);
    return gone.includes(named) ? null : { day, email: named, lost: gone };
}

export function wayBack(place: WayBackPlace): WayBack {
    const setting = String(place.setting ?? '').trim();
    const asked = wayBackSetting(setting);
    let digest = '';
    let named = ''; // the id of whoever the setting names
    let lost = new Set<unknown>();
    let isReady: Promise<void> | null = null;
    let held: Kept | undefined; // as it is kept; undefined until it is read
    const said = new Set<string>();
    function logOnce(words: string): void {
        if (!said.has(words)) place.log(words);
        said.add(words);
    }

    /** What this call makes of it, `isSuperHere` when whoever is asking is a super admin: worked out first, and kept in one save. */
    function take(was: Kept, person: Known, supers: unknown[], isSuperHere: boolean): void {
        const now: Kept = { waiting: was.waiting, spent: [...was.spent] };
        const says: string[] = [];
        let tried = 0;
        const end = (digestEnded: string, words: string): void => {
            now.waiting = null;
            now.spent.push(digestEnded);
            says.push(words);
            tried += 1;
        };
        const isListed = supers.every((id) => lost.has(id));
        const waits = now.waiting;
        const age = waits ? place.clock() - waits.at : 0;
        let isNamed = false;
        if (waits && isSuperHere) end(waits.setting, SAYS.opened);
        else if (waits && age >= RUNS_OUT) end(waits.setting, SAYS.ranOut);
        else if (waits && setting && waits.setting !== digest) end(waits.setting, SAYS.replaced);
        else if (waits && setting && !isListed) end(waits.setting, notAll(supers.length));
        else if (waits && setting && person.id === named && age >= WAITS) {
            isNamed = place.door().nameSuperAdmin(named).ok;
            if (isNamed) {
                now.waiting = null;
                now.spent.push(digest);
                says.push(SAYS.used);
            } else end(digest, SAYS.notNamed);
        }

        if (setting && now.waiting === null && !isNamed) {
            if (!asked) logOnce(SAYS.notOne);
            else if (now.spent.includes(digest)) {
                if (!says.length) logOnce(SAYS.over);
            } else if (asked.day > latestDay(place.clock())) logOnce(SAYS.notYet);
            else if (daysAfter(asked.day, DAYS_TO_BE_SEEN) < earliestDay(place.clock())) logOnce(SAYS.tooLate);
            else if (isSuperHere) end(digest, SAYS.opened);
            else if (!isListed) end(digest, notAll(supers.length));
            else {
                now.waiting = { setting: digest, at: place.clock() };
                says.push(SAYS.waits);
            }
        }
        if (!says.length) return;
        for (let i = 0; i < tried; i++) place.door().triedToName();
        if (tried || isNamed) place.save(now);
        else place.remember(now);
        held = now;
        says.forEach((words) => place.log(words));
    }

    return {
        ready() {
            isReady ??= Promise.all([digestOf(setting), asked && place.personOf(asked.email), Promise.all((asked?.lost ?? []).map((email) => place.personOf(email)))]).then(([made, person, gone]) => {
                digest = made;
                named = person?.id ?? '';
                lost = new Set(gone.map((p) => p.id));
            });
            return isReady;
        },
        arrive(person) {
            held ??= (place.recall() as Kept | null) ?? { waiting: null, spent: [] }; // as `take` kept it
            if (!setting && !held.waiting) return;
            const { access } = place.door().state();
            if (access === undefined) {
                logOnce(SAYS.notMoved);
                return;
            }
            const users = records(isRecord(access) ? access.users : null);
            const supers = users.filter((u) => isSuper(userWhoCounts(users, u.Id)));
            const who = userWhoCounts(users, person.id);
            // By any sign-in of theirs; but the one the account names is there to be named, whoever they are.
            const isSuperHere = isSuper(who) || (person.id !== named && who !== undefined && supers.some((u) => u.Person === who.Person));
            try {
                take(held, person, supers.map((u) => u.Id), isSuperHere);
            } catch {
                // Tried again at the next call. Until then nobody is named, and no super admin gets by unseen.
                if (isSuperHere) throw Object.assign(new Error(NOT_KEPT), { body: { message: NOT_KEPT } });
            }
        }
    };
}
