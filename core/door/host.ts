/**
 * Kvell's server side without Salesforce (D141): every call Kvell's screens make to Salesforce's Apex
 * (kvellSalesforceApp's imports), answered by the one door in memory (core/door/memoryDoor.js) as
 * KvellController, KvellAccess and KvellFile answer it. It knows nothing of where the records are
 * kept: windows/server.ts keeps them in SQLite after every change. Plain TypeScript with only type imports (erased), so
 * another backend can use it as it is.
 *
 * kvellHost(door, { me, deliver, formLink, formLinks, move, keep }) -> { call(name, params), changes(name) }: every call is answered as `me`,
 * the admin it is from, and tells the door so. `call` answers one Apex method by its name
 * ("KvellController.loadCenter") with its parameters, or throws as Apex throws a refusal
 * ({ body: { message } }); `changes` says whether a method can change what is kept.
 *
 * A problem Kvell can't explain (anything thrown that isn't a refusal) is answered as Salesforce's door
 * answers one (HIST-10, D233): what didn't happen, ending with a support code ("For support: K7Q-4MX."), the
 * change taken back whole by the door (a send is not: what was sent stays sent, so its words, as Salesforce's
 * KvellApi says them for a send, are the same fixed ones); applyChange (and KvellPeople.change, KvellOnePerson.save and KvellMove.change) answers it as
 * { ok: false, kind: 'problem', message }, any other call throws it as a refusal. `keep({ code, at, by, doing, detail })` keeps it for support where
 * this part keeps such things (one computer: its file; Cloudflare: the Worker's log), fixed words only: the
 * call, the kind of problem and where in Kvell's code. The code is said even when it couldn't be kept.
 *
 * The teacher form's link (FORM-26 to FORM-28): where Kvell keeps each location's key itself (on Cloudflare,
 * D269), `formLinks` is { read(locationId) -> link or null, replace(locationId) -> link, note? }, called only
 * for a location this admin can open, its `note` (what only the one running Kvell can do) answered with the
 * link; where there is no form (one computer), `formLink` is the words said instead.
 *
 * A center's move to People and access (docs/engineering/access-move.md): `move` is its page for this admin
 * (core/door/moveDesk.ts), which keeps what it changes itself. Where there is none (one computer), nobody has a move to look at.
 */

import type { As, Deliver, Delivery, Door, FormLinks, HistoryEntry, HistoryFound, HistoryQuery, MessageRow, MoveAnswer, MoveCalls, Problem, Refusal, Row } from 'kvell/door';

/** Anything can be thrown: the fields of it read below, each checked where it is read. */
type Thrown = { name?: unknown; message?: unknown; stack?: unknown } | null | undefined;

/** DESK-5: no email from here. An email is marked failed, saying how to send it; one copied is sent. */
export const NO_EMAIL = "Kvell on this computer can't send email. Open the message, choose Copy, send it your own way, then mark it as sent.";

export function deliverHere(message: MessageRow): Delivery {
    if (message.Channel__c === 'Copy') return { status: 'Sent', result: 'Copied and sent by the admin.' };
    return { status: 'Failed', result: NO_EMAIL };
}

/** HIST-10, as KvellAnswers.CODE_CHARACTERS: a code's characters, none mistaken for another (no 0/O, 1/I/L, 2/Z, 5/S, 8/B). */
export const CODE_CHARACTERS = '34679ACDEFGHJKMNPQRTUVWXY';

/** HIST-10: a six-character code, "K7Q-4MX", from the platform's cryptographic random. */
export function newCode(random: (n: number) => ArrayLike<number> = (n) => globalThis.crypto.getRandomValues(new Uint32Array(n))): string {
    const r = random(6);
    let code = '';
    for (let i = 0; i < 6; i++) code += CODE_CHARACTERS[r[i] % CODE_CHARACTERS.length] + (i === 2 ? '-' : '');
    return code;
}

/**
 * The lines of `error.stack` after its message, so a message holding "\n    at x.js:1:1" never passes for a frame
 * (HIST-10). A message that isn't found in the stack, but has a line break, gives none.
 */
function framesOf(error: unknown): string[] {
    if (typeof (error as Thrown)?.stack !== 'string') return [];
    const message = typeof (error as NonNullable<Thrown>).message === 'string' ? (error as { message: string }).message : '';
    let rest = (error as { stack: string }).stack;
    if (message) {
        const at = rest.indexOf(message);
        if (at < 0 && message.includes('\n')) return [];
        if (at >= 0) rest = rest.slice(at + message.length);
    }
    return rest.split('\n');
}

/**
 * HIST-10: what is kept of a problem: its kind and where in Kvell's code it happened (the first file and line
 * of its stack), in fixed words, never its message or the rest of its stack, which can hold what someone typed.
 */
export function problemDetail(error: unknown): string {
    const kind = typeof (error as Thrown)?.name === 'string' && /^[A-Za-z]{1,40}$/.test((error as { name: string }).name) ? (error as { name: string }).name : 'Error';
    const frames = framesOf(error).filter((line) => /^\s+at /.test(line));
    const place = frames.map((line) => /([A-Za-z0-9_.-]+\.m?[jt]s):(\d+):(\d+)\)?\s*$/.exec(line)).find(Boolean);
    return place ? `${kind} at ${place[1]}:${place[2]}:${place[3]}` : kind;
}

/** HIST-10, in Salesforce's words: what didn't happen, by the call (KvellDoor for a change, KvellApi otherwise). */
const NOT_DONE: Record<string, string> = { 'KvellController.applyChange': 'Something went wrong, and nothing was saved.', 'KvellPeople.change': 'Something went wrong, and nothing was saved.', 'KvellOnePerson.save': 'Something went wrong, and nothing was saved.', 'KvellMove.change': 'Something went wrong, and nothing was saved.', 'KvellController.sendMessages': 'Something went wrong, and nothing was done.' };

/**
 * HIST-10 (D233): a problem in answering `name` (kept only as Class.method, else "unknown"), kept for support by `keep` (as `by`) and said with its code:
 * { code, message }. Used by kvellHost, and by a part for a problem outside it (windows/server.ts,
 * cloudflare/place.ts), so every problem is said one way.
 */
export function problemIn(
    name: string,
    error: unknown,
    { keep = null, by = null, now = () => new Date().toISOString(), code = newCode() }: { keep?: ((problem: Problem) => void) | null; by?: string | null; now?: () => string; code?: string } = {}
): { code: string; message: string } {
    try {
        keep?.({ code, at: now(), by, doing: /^[A-Za-z]+\.[A-Za-z]+$/.test(name) && name.length <= 255 ? name : 'unknown', detail: problemDetail(error) });
    } catch {
        // The code is said all the same (HIST-10).
    }
    return { code, message: `${NOT_DONE[name] ?? 'Something went wrong, and nothing was changed.'} Please try again. For support: ${code}.` };
}

const NO_DAY = '0000-00-00'; // a day no record is on: no real date is before 0001-01-01
const AREAS = ['Covers', 'Absences', 'Schedules', 'Rooms', 'Teachers', 'Setup', 'Requests', 'Messages'];
const CHANGING = new Set(['KvellController.applyChange', 'KvellController.sendMessages', 'KvellPeople.change', 'KvellOnePerson.save']);
/** What the door says of who can open a location in a center moved over (docs/engineering/access-door.md), said as it is. */
const IN_PEOPLE = "That's in People and access now.";
/** As the door says it to anyone who may not see all of People and access. */
const NOT_IN_CHARGE = "You can't change who has access. Please ask whoever is in charge.";
const OLDER = 500; // the most entries of the access record at once, as KvellPeople.older gives

/** Said to anyone but whoever a center's move is open to, whether or not there is one. */
export const NO_MOVE = "There's no move here for you to look at.";
export function noMove(change: unknown): MoveAnswer {
    const isYes = (change as { do?: unknown } | null | undefined)?.do === 'yes';
    return { ok: false, kind: 'refused', why: 'notYours', message: `${NO_MOVE} ${isYes ? 'Nothing was moved.' : 'Nothing was saved.'}` };
}

/** Apex's AuraHandledException, as a screen receives it. */
export function refusal(message: string): Refusal {
    const e = new Error(message);
    // The refusal's own shape: the words a screen shows are in `body.message`, set on the next line.
    (e as Refusal).body = { message };
    return e as Refusal;
}

/** Minutes `zone` is ahead of UTC at `when` (ms). */
function offsetOf(zone: string, when: number): number {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
            .formatToParts(new Date(when))
            .map((p) => [p.type, p.value])
    ) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>; // the parts asked for above, each present
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    return Math.round((local - when) / 60000);
}

/** Midnight starting `day` (YYYY-MM-DD) in `zone`, as KvellController.midnightIn: the zone's offset at noon that day. */
export function midnightIn(zone: string, day: string): number {
    const midnight = Date.parse(`${day}T00:00:00Z`);
    return midnight - offsetOf(zone, midnight + 12 * 3600000) * 60000;
}

/** The center's time zone; with none set, this computer's own, as Salesforce falls back to the admin's. */
function zoneOf(center: { Time_Zone__c?: string | null } | null | undefined): string {
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    if (!center?.Time_Zone__c) return here;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: center.Time_Zone__c });
        return center.Time_Zone__c;
    } catch {
        return here;
    }
}

/** FORM-28: where there is no teacher form at all (Kvell on one computer). */
export const NO_FORM_LINK = 'There is no teacher form here.';

/** FORM-27, as KvellFormLink says it: a replacing that failed changed nothing, and is answered, not thrown. */
export const NOT_REPLACED = "The form link wasn't replaced. Please try again.";

/** What a call's parameters are when they come in: whatever the screens sent, each method reading and checking its own. */
type Params = Record<string, unknown>;

/** What kvellHost answers with. */
export interface Host {
    names: string[];
    changes(name: string): boolean;
    call(name: string, params?: unknown): Promise<unknown>;
}

export function kvellHost(
    door: Door,
    { me, deliver = deliverHere, formLink = NO_FORM_LINK, formLinks = null, move = null, keep = null }: { me: string; deliver?: Deliver; formLink?: string; formLinks?: FormLinks | null; move?: MoveCalls | null; keep?: ((problem: Problem) => void) | null }
): Host {
    const GONE = () => refusal("That location isn't available. Please reload the page.");
    const as: As = { by: me }; // who each call to the door is from (CLOUD-3)

    /**
     * The location asked for, when there is one by that id; else the first by name (DATA-39). Asked over
     * a day no record is on, so the answer carries none of the dated records (a center's absences over
     * years), which this never reads (CLOUD-7).
     */
    function locationOf(id: string | undefined) {
        const read = door.load(NO_DAY, NO_DAY, id || null, null, as);
        if (id && read.location !== id) throw GONE();
        return { id: read.location, center: read.records.centers.find((c) => c.Id === read.location) ?? null };
    }

    /** The location a form link is for: one this admin can open, never none (FORM-26, CLOUD-551). */
    function formLocation(id: string | undefined) {
        const here = locationOf(id).id;
        if (!here) throw GONE();
        return here;
    }

    /**
     * The history entries at `location` from `from` until `to` (ms; none: no end), newest first, of `areas`
     * (none: any), at most `most`: { entries, more, undone: the ids among them an entry undoes }. A door
     * that can find them itself (rustDoor's historyFind) is asked, so nothing reads its history whole
     * (CLOUD-7); otherwise they are found in `door.history`.
     */
    function findHistory(query: HistoryQuery): HistoryFound {
        // In a center moved over, someone who opens no location is given nothing, an entry with none included.
        if (query.location === null && door.state().access !== undefined) return { entries: [], more: false, undone: [] };
        if (door.historyFind) return door.historyFind(query);
        const { location, from, to, areas, most } = query;
        const all = door.history;
        const found = all.filter((e) => e.location === location && Date.parse(e.at) >= from && (to === null || Date.parse(e.at) < to) && (!areas || areas.includes(e.area as string))).reverse(); // an entry with no area is in none of them
        const undoes = new Set(all.map((e) => e.undoes).filter(Boolean) as string[]); // the ids an entry undoes, the empty ones left out
        const entries = found.slice(0, most);
        return { entries, more: found.length > most, undone: entries.map((e) => e.id).filter((id) => undoes.has(id)) };
    }

    /** As KvellController.historyEntry. */
    function entryOf(e: HistoryEntry, undone?: Set<string>) {
        const entry = { id: e.id, label: e.label, area: e.area, action: e.action, at: e.at, byId: e.byId, by: e.by, byName: e.by };
        if (undone) Object.assign(entry, { undone: undone.has(e.id), isUndo: Boolean(e.undoes), from: e.from ?? null });
        return entry;
    }

    /** The access page, or its refusal thrown; `whole`, refused to all but a super admin, who alone is given the access record. */
    function peoplePage(whole = false) {
        const page = door.accessPage(as);
        if (!page.ok) throw refusal(page.message as string); // a refusal always has its words
        if (whole && !Array.isArray(page['record'])) throw refusal(NOT_IN_CHARGE);
        return page as typeof page & { record: unknown[] }; // there, as just said, when `whole` was asked for
    }

    // Parameters come in as `unknown`. Where a method passes one on without checking it (as it always did), it is
    // cast to what kvellSalesforceApp sends for it: a date or id as text, a list of ids, or nothing.
    const methods: Record<string, (params: Params) => unknown> = {
        'KvellController.loadCenter': ({ fromDate, toDate, locationId, firstDay }) => {
            const real = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d); // never February 30
            const days = (Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86400000;
            if (!real(fromDate) || !real(toDate) || !(days >= 0 && days <= 62)) {
                throw refusal('Choose a date range of up to two months.');
            }
            // DATA-43: a new school year's first day, when one is held; anything else is none.
            // fromDate and toDate are dates, as real() has just said.
            const loaded = door.load(fromDate as string, toDate as string, (locationId as string | undefined) || null, real(firstDay) ? firstDay : null, as);
            return move?.shows() ? { ...loaded, move: true } : loaded;
        },
        'KvellController.applyChange': ({ change }) => door.apply(change, as),
        'KvellController.changesSince': async ({ since, locationId }) => {
            const { now } = await door.file.look(null, null); // the clock read now, as Salesforce's
            if (!since) return { now, me, entries: [] };
            const after = Date.parse(since as string); // text, as the screens send it
            if (Number.isNaN(after)) throw refusal("Kvell couldn't read that time.");
            const here = locationOf(locationId as string | undefined).id;
            const from = Math.floor(after / 1000) * 1000; // whole seconds, as Salesforce keeps them
            const entries = findHistory({ location: here, from, to: null, areas: null, most: 50 }).entries.map((e) => entryOf(e));
            // DATA-79: asked only where someone is joined.
            const told = door.state().joined === undefined ? undefined : (await door.file.look(here, new Date(after).toISOString(), as))['told'];
            return { now, me, entries, ...(told ? { told } : {}) };
        },
        'KvellController.loadHistory': ({ day, area, locationId }) => {
            if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw refusal('Choose a day.');
            if (area && !AREAS.includes(area as string)) throw refusal('Choose what to show.');
            const { id: here, center } = locationOf(locationId as string | undefined);
            const zone = zoneOf(center);
            const start = midnightIn(zone, day);
            const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
            const end = midnightIn(zone, next);
            const found = findHistory({ location: here, from: start, to: end, areas: area ? [area as string] : AREAS, most: 200 });
            const undone = new Set(found.undone);
            return { entries: found.entries.map((e) => entryOf(e, undone)), more: found.more, me };
        },
        'KvellController.sendMessages': ({ messageIds, label }) => {
            if (!Array.isArray(messageIds) || !messageIds.length) throw refusal('Choose a message to send.');
            const gone = (messageIds as string[]).some((id) => !door.records.messages.some((m) => m.Id === id)); // Array.isArray above: ids as text
            if (gone) throw refusal('Nothing was sent: some of those messages are no longer available. Please reload the page.');
            const sendable = new Set(door.records.messages.filter((m) => messageIds.includes(m.Id) && ['Draft', 'Failed'].includes(m.Status__c as string)).map((m) => m.Id));
            const answer = door.send(messageIds, label, { ...as, deliver });
            if (!answer.ok) throw refusal(answer.message as string); // a refusal always has its words
            return door.records.messages.filter((m) => sendable.has(m.Id)); // only those it tried, as Salesforce answers
        },
        'KvellAccess.whoCanOpen': ({ locationId }) => {
            try {
                return door.whoCanOpen(locationId, as);
            } catch (e) {
                throw (e as Thrown)?.message === IN_PEOPLE ? refusal(IN_PEOPLE) : GONE();
            }
        },
        // Who has access, and a change to it (docs/engineering/access-door.md).
        'KvellPeople.page': () => peoplePage(),
        // The page gives the whole access record here, so nothing is older than it: the entries before a place, asked for all the same.
        'KvellPeople.older': ({ before }) => {
            const { record } = peoplePage(true);
            const end = before === null || before === undefined ? record.length : Math.min(Number(before) || 0, record.length);
            const from = Math.max(0, end - OLDER);
            return { ok: true, from: end > 0 ? from : null, record: record.slice(from, Math.max(end, 0)) };
        },
        // Taking someone out is one save here, with nothing left to do after it: there is never anything to finish.
        'KvellPeople.finish': () => peoplePage(true) && { ok: true },
        // The screens send it as text, as KvellPeople's takes it in Salesforce.
        'KvellPeople.change': ({ change }) => door.changeAccess(typeof change === 'string' ? JSON.parse(change) : change, as),
        // Someone to erase in a department the super admin doesn't open; their ID number when two have that name.
        'KvellPeople.findToErase': ({ name, idNumber }) => {
            const found = door.findToErase(name, idNumber, as);
            if (!found.ok) throw refusal(found.message as string); // a refusal always has its words
            return found;
        },
        // One person with a job in several departments (docs/engineering/access-one-person.md): theirs, for someone who opens every one, and
        // two joined as one or one taken apart, as text as KvellPeople's is. Who may is the door's to say.
        'KvellOnePerson.jobsOf': ({ job }) => door.jobsOf(job, as),
        'KvellOnePerson.save': ({ change }) => {
            let asked = change;
            try {
                if (typeof change === 'string') asked = JSON.parse(change);
            } catch {
                asked = null; // refused as any change that can't be read
            }
            return door.changePerson(asked, as);
        },
        // A center's move (docs/engineering/access-move.md): read, and one change on it, as text as KvellPeople's is.
        'KvellMove.page': async () => {
            const page = await move?.page();
            if (!page?.ok) throw refusal(page?.message ?? NO_MOVE);
            return page;
        },
        'KvellMove.change': ({ change }) => {
            let asked = change;
            try {
                if (typeof change === 'string') asked = JSON.parse(change);
            } catch {
                asked = null; // refused as any change that can't be read
            }
            return move ? move.change(asked) : noMove(asked);
        },
        // FORM-26, FORM-27 (D269): where Kvell keeps the location's key, its link, read or made new, only for
        // a location this admin can open. FORM-28: where there is no form, said so, never pretended.
        'KvellFormLink.readLink': ({ locationId }) => {
            const here = formLocation(locationId as string | undefined);
            if (!formLinks) return { location: here, state: 'elsewhere', link: null, message: formLink };
            const link = formLinks.read(here);
            return { location: here, state: link ? 'set' : 'none', link: link ?? null, message: null, note: formLinks.note ?? null };
        },
        'KvellFormLink.replaceLink': ({ locationId }) => {
            const here = formLocation(locationId as string | undefined);
            if (!formLinks) throw refusal(formLink);
            try {
                return { location: here, state: 'set', link: formLinks.replace(here), message: null, note: formLinks.note ?? null };
            } catch {
                let link: string | null = null;
                try {
                    link = formLinks.read(here);
                } catch {
                    // Read back failing too: the message alone, still never thrown.
                }
                return { location: here, state: link ? 'set' : 'none', link: link ?? null, message: NOT_REPLACED, note: formLinks.note ?? null };
            }
        },
        'KvellFile.readPart': async ({ locationId, kind, afterId }) => {
            if (afterId) return { records: [], more: false }; // every part comes at once here
            try {
                return await door.file.part(locationId, kind, null, as);
            } catch {
                throw GONE();
            }
        },
        'KvellFile.soFar': async ({ fileGroup }) => {
            const found = await door.file.soFar(fileGroup, as);
            return found ? { ...(found as object), next: null } : null;
        }
    };

    return {
        names: Object.keys(methods), // what the screens call (DESK-6)
        changes: (name) => CHANGING.has(name),
        async call(name: string, params: unknown = {}) {
            const method = methods[name];
            if (!method) throw refusal("That isn't something Kvell does.");
            try {
                return await method((params ?? {}) as Params);
            } catch (e) {
                if ((e as Refusal | undefined)?.body) throw e; // a refusal, said as it is
                // HIST-10 (D233): a problem Kvell can't explain; the door has taken the change back whole.
                const { message } = problemIn(name, e, { keep, by: me });
                if (['KvellController.applyChange', 'KvellPeople.change', 'KvellOnePerson.save', 'KvellMove.change'].includes(name)) return { ok: false, kind: 'problem', message };
                throw refusal(message);
            }
        }
    };
}
