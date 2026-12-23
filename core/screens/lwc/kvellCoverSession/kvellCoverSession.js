// @ts-check
/** @import { Records, Cover, DayPlan, Frozen, Id, DateText, TimeText, Stretch, Override } from 'kvell/types' */
import { coverFor } from 'c/kvellRules';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, spoken, coverRemovedText, takenOutText, alsoCoverTimes } from 'c/kvellGrid';
import { placesById, placeName, nextPlaceUnder, coverPlaceFields, compareNames } from 'c/coveragePlaces';
import { longDate } from 'c/kvellDateTime';
import { notSavedWords } from 'c/kvellSaveTracker';

/**
 * Assign cover's conversation, without any screen: what Assign cover is given for a stretch, the
 * change sent when a teacher is chosen or a cover removed, and, once each answer comes back, what
 * is said and what is offered next (the message waiting, the next room under, "Also cover").
 * Both Coverage's grid and the room's pop-up over This week use it (SHOW-70); the frame holds the session,
 * decides where an answer is said, and moves focus.
 *
 * A session is { pending, status, board, next, also }, never changed in place:
 * - pending: the covers sent and not yet answered, by token: { home, removing?, teacher, teacherId?,
 *   room, roomId?, date, start, end }, or for a stand-in taken out (ACT-77) { home, removing, takeOut,
 *   teacher, absent, date } (home: sent from the room's pop-up over This week, answered there);
 * - status: what has been said about the covers chosen, sentence after sentence;
 * - board: what the grid, or This week under its room's pop-up, shows of it (D200): a change saved is
 *   said in the frame's saved line (SHOW-291), so only what that line doesn't say: a refusal, a message waiting;
 * - next: after a cover saved, { roomId, message } (the room covered; whether a message to its
 *   teacher waits in To send), for the ways on (U12);
 * - also: after a cover saved on the grid, { teacherId, teacher, roomId, date, sent }, to offer the
 *   same teacher for the room's other times under (ACT-65).
 *
 * `data` is the records held (docs/data.md), `date` the day shown, `plan` that day planned.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ home: boolean, removing?: undefined, takeOut?: undefined, teacher: string, teacherId: Id, roomId: Id, room: string, date: DateText, start: TimeText, end: TimeText }} Adding
 *   a cover sent
 * @typedef {{ home: boolean, removing: true, takeOut?: undefined, teacher: string, room: string, date: DateText, start: TimeText, end: TimeText }} Removing
 *   a cover's removal sent
 * @typedef {{ home: boolean, removing: true, takeOut: true, teacher: string, absent: string, date: DateText }} TakingOut
 *   a stand-in taken out (ACT-77)
 * @typedef {Adding | Removing | TakingOut} Pending
 * @typedef {{ roomId: Id, message: boolean }} Next
 * @typedef {{ teacherId: Id, teacher: string, roomId: Id, date: DateText, sent: Stretch[] }} Also
 * @typedef {{ pending: Readonly<Record<string, Pending>>, status: string, board: string, next: Next | null, also: Also | null }} Session
 * @typedef {{ roomId: Id, start: TimeText, end: TimeText, assign?: boolean }} CoverRequest
 * @typedef {{ token: string, ok?: boolean, error?: unknown }} Saved an answer to a change
 */
/**
 * TEACH-670: whether `id` is a person whose details were erased.
 * @param {Records | null | undefined} data
 * @param {Id | null | undefined} id
 * @returns {boolean}
 */
const erasedIn = (data, id) => Boolean(id) && (data?.teachers ?? []).some((t) => t.id === id && t.erased);

/** @type {Readonly<Session>} */
export const NEW_SESSION = Object.freeze({ pending: Object.freeze({}), status: '', board: '', next: null, also: null });

/**
 * What Assign cover is given for `request` ({ roomId, start, end, assign? }): the teachers to choose
 * from (`options`; none when the stretch was opened only for its covers, assign false), who is
 * covering the room that day (`covers`: [{ id, name, start, end, standIn?, locked? }], ACT-18; `locked`: an erased
 * person's cover, or one in their place, shown with nothing to remove, TEACH-670: the room's pop-up shows its
 * whole day and moves on from one short time to the next, D191) and where the stretch
 * stands (`staffing`: { have, need }, SHOW-32), and the mark that makes it fine as the plan has it
 * now (`fine`: the override, or null; ACT-60, ACT-61), so a reload or an arrival from another screen
 * shows the mark the records hold. A stretch now split between marked and unmarked times (a mark
 * or a cover made elsewhere, then a reload) is no longer one stretch on the grid, so it is refused
 * like a room gone (SHOW-26).
 * `refused` when the rules refuse the request (its
 * room made inactive or gone by new records): Assign cover closes (SHOW-26). `dayCovers`: the day's
 * cover records, each with roomId its place's id.
 * @param {{ data: Records, date: DateText, plan: Frozen<DayPlan> | null | undefined, dayCovers?: readonly Cover[], request: CoverRequest | null | undefined }} asked
 */
export function assignCover({ data, date, plan, dayCovers = [], request }) {
    if (!request || !plan) return { options: [], covers: [], staffing: null, fine: null, refused: false };
    const room = plan.rooms.find((r) => r.roomId === request.roomId);
    const at = room?.staffing?.find((s) => s.start <= request.start && s.end > request.start);
    const staffing = at && Number.isInteger(at.need) ? { have: at.have, need: at.need } : null;
    // The marks over the stretch: one (or none) for all of it, or the stretch is split.
    const marks = new Set((room?.staffing ?? []).filter((s) => s.start < request.end && s.end > request.start).map((s) => s.overrideId ?? ''));
    if (marks.size > 1) return { options: [], covers: [], staffing, fine: null, refused: true };
    /** @type {Override | null} */
    const fine = (at?.overrideId && room?.overrides?.find((o) => o.overrideId === at.overrideId)) || null;
    const covers = dayCovers
        .filter((c) => c.roomId === request.roomId && typeof c.start === 'string' && typeof c.end === 'string')
        .map((c) => ({
            id: c.id,
            name: teacherName(data, c.teacherId),
            start: c.start,
            end: c.end,
            ...(c.standsInFor ? { standIn: teacherName(data, c.standsInFor) } : {}),
            // TEACH-670 (HIST-29): a cover of an erased person's, or in their place, is shown, never removed.
            ...(erasedIn(data, c.teacherId) || erasedIn(data, c.standsInFor) ? { locked: true } : {})
        }))
        .sort((a, b) => a.start.localeCompare(b.start) || compareNames(a.name, b.name));
    if (request.assign === false) return { options: [], covers, staffing, fine, refused: false };
    const { refused, options } = coverFor(data, date, request.roomId, request.start, request.end);
    return { options, covers, staffing, fine, refused: Boolean(refused) };
}

/**
 * A teacher chosen in Assign cover for `request` on `date`: what was said before is no longer said,
 * and the cover goes with its own token, so only the answer to it says whether it saved (S1).
 * Returns { session, change }.
 * @param {Session} session
 * @param {{ data: Records, date: DateText, request: CoverRequest, teacherId: Id, token: string, home?: boolean }} chosen
 */
export function chooseTeacher(session, { data, date, request, teacherId, token, home = false }) {
    const { roomId, start, end } = request;
    return send(quiet(session), data, { teacherId, roomId, date, start, end }, token, home);
}

/**
 * "Also cover" pressed for `times` ([{ start, end }]): each saved as its own cover, one after
 * another, each with its own token from `newToken()`; what was said stays, and these times are no
 * longer offered (ACT-65). Returns { session, changes }.
 * @param {Session & { also: Also }} session one with "Also cover" offered (waysOn)
 * @param {{ data: Records, times: readonly Stretch[], newToken: () => string }} chosen
 */
export function chooseAlso(session, { data, times, newToken }) {
    const { teacherId, roomId, date } = session.also;
    /** @type {Session} */
    let next = { ...session, also: { ...session.also, sent: [...session.also.sent, ...times] } };
    /** @type {ReturnType<typeof send>['change'][]} */
    const changes = [];
    for (const { start, end } of times) {
        const sent = send(next, data, { teacherId, roomId, date, start, end }, newToken(), false);
        next = sent.session;
        changes.push(sent.change);
    }
    return { session: next, changes };
}

/**
 * A cover removed (after Remove was asked and answered): `record` is the cover record, its roomId
 * its place's id. It goes with a token, so it is said removed only once its answer comes back
 * (ACT-18). Returns { session, change }.
 * @param {Session} session
 * @param {{ data: Records, record: Cover & { roomId: Id }, token: string, home?: boolean }} chosen
 */
export function chooseRemove(session, { data, record, token, home = false }) {
    /** @type {Removing} */
    const pending = { removing: true, home, teacher: teacherName(data, record.teacherId), room: roomName(data, record.roomId), date: record.date, start: record.start, end: record.end };
    const next = quiet(session);
    return {
        session: { ...next, pending: { ...next.pending, [token]: pending } },
        change: { type: 'removeRecord', kind: 'cover', id: record.id, token }
    };
}

/**
 * ACT-77 (D163): taking someone out of an absent teacher's place, from any of their covers there: all of
 * that person's covers in that teacher's place that day, and no one else's, in one change, the same
 * change Today's Take out sends, on any date.
 * @param {Records | null | undefined} data
 * @param {Cover} cover
 */
export function takeOutChange(data, cover) {
    const { teacherId, standsInFor, date } = cover;
    const ids = (data?.covers ?? []).filter((c) => c.teacherId === teacherId && c.standsInFor === standsInFor && c.date === date).map((c) => c.id);
    return { type: 'saveRecords', how: 'standInRemoved', teacherId, standsInFor, date, changes: ids.map((id) => ({ type: 'removeRecord', kind: 'cover', id })) };
}

/**
 * ACT-77: how Take out is named and asked: "Take Sam Example out of Ana Example's place" (label) and the question.
 * @param {Records | null | undefined} data
 * @param {Cover} cover
 * @returns {{ label: string, question: string }}
 */
export function takeOutWords(data, cover) {
    const label = `Take ${teacherName(data, cover.teacherId)} out of ${teacherName(data, cover.standsInFor)}'s place`;
    return { label, question: `${label}?` };
}

/**
 * ACT-77 on the grid (D163): a cover that is part of a stand-in, its Take out asked and answered: that
 * person taken out of the teacher's place that day, with a token, said once its answer comes back.
 * Returns { session, change }.
 * @param {Session} session
 * @param {{ data: Records, record: Cover, token: string, home?: boolean }} chosen
 */
export function chooseTakeOut(session, { data, record, token, home = false }) {
    /** @type {TakingOut} */
    const pending = { removing: true, home, takeOut: true, teacher: teacherName(data, record.teacherId), absent: teacherName(data, record.standsInFor), date: record.date };
    const next = quiet(session);
    return {
        session: { ...next, pending: { ...next.pending, [token]: pending } },
        change: { ...takeOutChange(data, record), token }
    };
}

/**
 * The answer `saved` ({ token, ok, error }) to a change: when it answers a cover of this session,
 * the cover is no longer waited for and, where it is said (`where`: 'home' for Today, 'grid' for
 * Coverage's Day view, else null), its sentence is added to what was said, in the center's
 * words: that it saved, that a message to its teacher waits in To send, or why it didn't (ACT-16,
 * SHOW-70). A cover for a day other than `date` names its day. Any other answer leaves the session
 * as it is (the same object).
 * @param {Session} session
 * @param {Saved | null | undefined} saved
 * @param {{ data: Records | null | undefined, date: DateText, where: 'home' | 'grid' | null }} at
 * @returns {Session}
 */
export function answer(session, saved, { data, date, where }) {
    const pending = saved && session.pending[saved.token];
    if (!pending) return session;
    const left = { ...session.pending };
    delete left[saved.token];
    const result = { ...session, pending: left };
    if (where !== (pending.home ? 'home' : 'grid')) return result;
    const words = data?.words;
    const on = pending.date === date ? '' : ` on ${longDate(pending.date)}`;
    let said;
    let waits = ''; // a message waiting for the teacher covering, which the saved line doesn't say
    /** @type {Next | null} */
    let next = null; // the ways on only after a cover saved
    let also = result.also;
    if (pending.takeOut) {
        said = takenOutText({ ...pending, on }, saved);
        also = null;
    } else if (pending.removing) {
        said = coverRemovedText({ ...pending, on }, saved, words);
        also = null;
    } else if (saved.ok) {
        said = `${pending.teacher} is now ${word('covering', words)} ${pending.room}${on}, ${spoken(pending.start, pending.end)}.`;
        // The records held now are those after the save: a draft to that teacher for that day waits in To send.
        // MSG-501: a message about who is in their room is not the one about their own day, nor one about time off (MSG-66).
        const theirs = (data?.messages ?? []).filter((m) => m.teacherId === pending.teacherId && m.date === pending.date && m.kind !== 'room' && m.kind !== 'timeOff' && (m.status === 'draft' || m.status === 'failed'));
        const waiting = theirs.length > 0;
        const failed = waiting && theirs.every((m) => m.status === 'failed');
        if (waiting) waits = `A ${word('message', words)} to ${pending.teacher} ${failed ? "didn't send" : 'is ready to send'}.`;
        if (waits) said += ` ${waits}`;
        next = { roomId: pending.roomId, message: waiting };
        if (!pending.home) {
            const same = also?.teacherId === pending.teacherId && also?.roomId === pending.roomId && also?.date === pending.date;
            // same is true only with an also.
            also = { teacherId: pending.teacherId, teacher: pending.teacher, roomId: pending.roomId, date: pending.date, sent: same ? /** @type {Also} */ (also).sent : [] };
        }
    } else {
        said = notSavedWords(`${Word('cover', words)} for ${pending.teacher} in ${pending.room}${on}`, saved.error);
        // An "Also cover" that didn't save is offered again.
        if (also) also = { ...also, sent: also.sent.filter((t) => t.start !== pending.start || t.end !== pending.end) };
    }
    // A change saved is said in the frame's saved line, so neither the grid nor This week says it again
    // (D200); the pop-up, open over the line, still does (status).
    const board = saved.ok ? waits : said;
    const join = (/** @type {string} */ before, /** @type {string} */ more) => [before, more].filter(Boolean).join(' ');
    return { ...result, status: join(result.status, said), board: join(result.board, board), next, also };
}

/**
 * What was said is no longer said (another day, view or screen, or a new Assign cover). With
 * `ways`, the ways on go too (Undo: the cover they follow may be what is undone).
 * @param {Session} session
 * @param {{ ways?: boolean }} [options]
 * @returns {Session}
 */
export function quiet(session, { ways = false } = {}) {
    if (!session.status && !(ways && session.next)) return session;
    return { ...session, status: '', board: '', ...(ways ? { next: null } : {}) };
}

/**
 * The ways on after a cover saved, while what was said shows (U12, ACT-65):
 * - toSend: a message to its teacher waits in To send;
 * - nextUnder: { roomId, label } while any place is under: "Next room under" or "Next special
 *   program under" in the center's words, naming the first place under after the one covered, in
 *   the order every screen shows places, else the first (R35, SHOW-132); roomId is the room covered,
 *   from which the grid opens the same one (nextPlaceUnder);
 * - also: { label, rows, allLabel } when the facts show the same teacher free for the room's other
 *   times under on `date` (alsoCoverTimes), leaving out those already sent: each row
 *   { key, start, end, label } "Also cover Toddlers 1:00 PM to 1:30 PM with Cara Float", and
 *   allLabel "Cover all 3 with Cara Float" when there is more than one (else null).
 * @param {Session} session
 * @param {{ data: Records, plan: Frozen<DayPlan> | null | undefined, date: DateText }} shown
 */
export function waysOn(session, { data, plan, date }) {
    const shown = Boolean(session.status);
    const words = data?.words;
    const toSend = shown && Boolean(session.next?.message);
    let nextUnder = null;
    if (shown && session.next && plan?.rooms?.some((r) => r.under.length > 0)) {
        const place = nextPlaceUnder(plan.rooms, placesById(data), session.next.roomId);
        nextUnder = { roomId: session.next.roomId, label: `Next ${word(place?.kind === 'program' ? 'program' : 'room', words)} ${word('under', words)}` };
    }
    const rows = shown ? alsoRows(session.also, data, plan, date) : [];
    // Rows come only from an also (alsoRows).
    const also = rows.length
        ? { label: `Also cover ${roomName(data, /** @type {Also} */ (session.also).roomId)} with ${/** @type {Also} */ (session.also).teacher}`, rows, allLabel: rows.length > 1 ? `Cover all ${rows.length} with ${/** @type {Also} */ (session.also).teacher}` : null }
        : null;
    return { toSend, nextUnder, also };
}

// ---------- inside ----------

/** @type {WeakMap<Also, { plan: Frozen<DayPlan>, data: Records, rows: { key: string, start: TimeText, end: TimeText, label: string }[] }>} */
const alsoCache = new WeakMap(); // each offer's rows, worked out once per records and plan (cover for a stretch is not cheap)

/**
 * ACT-65: the "Also cover" rows, worked out again from the records held, so a time covered meanwhile drops out.
 * @param {Also | null} also
 * @param {Records} data
 * @param {Frozen<DayPlan> | null | undefined} plan
 * @param {DateText} date
 * @returns {{ key: string, start: TimeText, end: TimeText, label: string }[]}
 */
function alsoRows(also, data, plan, date) {
    if (!also || !plan || also.date !== date) return [];
    const cached = alsoCache.get(also);
    if (cached && cached.plan === plan && cached.data === data) return cached.rows;
    const room = roomName(data, also.roomId);
    const rows = alsoCoverTimes(data, plan, also.roomId, also.teacherId)
        .filter((/** @type {Stretch} */ t) => !also.sent.some((x) => x.start < t.end && x.end > t.start))
        .map((/** @type {Stretch} */ t) => ({ key: `${t.start}-${t.end}`, start: t.start, end: t.end, label: `Also cover ${room} ${spoken(t.start, t.end)} with ${also.teacher}` }));
    alsoCache.set(also, { plan, data, rows });
    return rows;
}

/**
 * One cover sent with its own token: { session, change }. ACT-67: a special program's cover names it (programId), never as a room (R29).
 * @param {Session} session
 * @param {Records} data
 * @param {{ teacherId: Id, roomId: Id, date: DateText, start: TimeText, end: TimeText }} cover
 * @param {string} token
 * @param {boolean} home
 */
function send(session, data, cover, token, home) {
    const { teacherId, roomId, date, start, end } = cover;
    /** @type {Adding} */
    const pending = { home, teacher: teacherName(data, teacherId), teacherId, roomId, room: roomName(data, roomId), date, start, end };
    return {
        session: { ...session, pending: { ...session.pending, [token]: pending } },
        change: { type: 'addCover', cover: { teacherId, date, start, end, ...coverPlaceFields(data, roomId) }, token }
    };
}

/**
 * @param {Records | null | undefined} data
 * @param {Id | null | undefined} teacherId
 * @returns {string}
 */
function teacherName(data, teacherId) {
    return data?.teachers?.find((t) => t.id === teacherId)?.name?.trim() || NO_NAME;
}

/**
 * @param {Records | null | undefined} data
 * @param {Id} roomId
 * @returns {string}
 */
function roomName(data, roomId) {
    return data ? placeName(data, roomId) : NO_NAME;
}

