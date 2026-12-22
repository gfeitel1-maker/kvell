// @ts-check
/** @import { Records, Teacher, LeaveRequest, Id, DateText } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { RequestDraft } from 'c/kvellAcceptPlan' */
/** @import { Editor } from 'c/kvellAutosave' */
import { openWeekdays, choosable, requestChecks } from 'c/kvellRules';
import { word, Word, aWord } from 'c/kvellWords';
import { plain } from 'c/kvellSearch';
import { readRequest, requestReason, isSickReason } from 'c/kvellDates';
import { relatedRequest } from 'c/kvellRelated';
import { isDate } from 'c/kvellDateTime';
import { checkDraft, draftRecord, isNew, shortDate, timesText, timesPhrase, datesText } from 'c/kvellAcceptPlan';
import { hasChanges } from 'c/kvellDraft';
import { isWaiting } from 'c/kvellAutosave';
import { summaryWords } from 'c/kvellFieldErrors';
import { STATUSES, sourceLabel, statusLabel, errorsOf, teacherName, errorView, heldView } from './leaveShared';

/**
 * Time off's requests part (D65, D66, LEAVE-25 to LEAVE-28, LEAVE-52, LEAVE-71): its list, the chosen
 * request's panel, the note on one that repeats or changes an earlier one, and Add request. Plain
 * functions of what they are given; the screen (kvellLeave) holds the state, sends and says.
 *
 * `ctx` is what most of them read: { teachers, words, reasonNames, requests, timeZone }.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ teachers: readonly Teacher[], words: CenterWords, reasonNames: readonly string[], requests: LeaveRequest[], timeZone?: string, data?: Records | null }} Ctx
 * @typedef {'new' | 'setAside' | 'done'} Tab a tab of the list
 * @typedef {{ record: { id: Id, [field: string]: unknown }, about: { refusal: string } }} Decision
 *   a change the admin's choice sends, with what is said once it is answered (or refused)
 * @typedef {{ key: string, label: string, className: string }} NoteAction
 * @typedef {{ text: string, source: string, fileName: string, error: string, errorField: string }} AddBox Add request's box
 */

export const MAX_TEXT = 32000;
export const MAX_FILE_BYTES = 1024 * 1024;
export const UNCHECKED = 'From the message. Please check.';
export const SCATTERED = 'The message mentions other days too. Only the first is filled in.';

/**
 * How a tab's requests read in the count line above the list ("2 new requests", "1 request set aside", "3 requests done").
 * @type {Record<Tab, [string, string]>}
 */
const STATUS_COUNT = { new: ['new ', ''], setAside: ['', ' set aside'], done: ['', ' done'] };

/**
 * What a tab with no requests says (D155).
 * @type {Record<Tab, string>}
 */
const STATUS_EMPTY = { new: 'No new requests.', setAside: 'No requests set aside.', done: 'No requests done yet.' };

/**
 * The tab a request is listed under (LEAVE-77, D155): New for a new one or one with a status Kvell
 * doesn't know (as Today counts them, D65), Set aside, or Done for one accepted, replaced or not approved.
 * @param {LeaveRequest} request
 * @returns {Tab}
 */
export function tabOf(request) {
    if (isNew(request)) return 'new';
    return request.status === 'setAside' ? 'setAside' : 'done';
}

/**
 * @param {Id} id
 * @returns {string}
 */
export function requestKey(id) {
    return `leave:request:${id}`;
}

/**
 * The center's absence reasons once each, trimmed, in its order: what a request's reason is chosen from (D99).
 * @param {readonly string[]} reasons
 * @returns {string[]}
 */
export function reasonNamesOf(reasons) {
    return [...new Set(reasons.map((r) => r.trim()))];
}

/**
 * A request's reason in a row's tag or a panel's kind line: "No reason yet" when there is none.
 * @param {LeaveRequest} request
 * @param {readonly string[]} reasonNames
 * @param {CenterWords} words
 * @returns {string}
 */
export function reasonTag(request, reasonNames, words) {
    return requestReason(request, reasonNames).reason || `No ${word('reason', words)} yet`;
}

/**
 * What is read from a request's text, as pasted text is when added (its sender, teacher, days, times
 * and reason): only a teacher active on its first day is matched (LEAVE-1, R5); "to close" ends at the center's closing
 * time (LEAVE-3); the reason is the closest of the center's own (LEAVE-70). Whether the text lists
 * separate days is shown from the text, never saved.
 * @param {string | null | undefined} text
 * @param {DateText} day
 * @param {Records | null | undefined} data
 * @param {readonly string[]} reasonNames
 * @returns {Omit<ReturnType<typeof readRequest>, 'scattered'>}
 */
export function readFrom(text, day, data, reasonNames) {
    const teachers = data?.teachers ?? [];
    /** @type {(pool: Teacher[]) => ReturnType<typeof readRequest>} */
    const read = (pool) => readRequest(text, day, pool, data?.center?.closeTime, openWeekdays(data?.center), reasonNames);
    const guess = read(teachers.filter((t) => t.active !== false && !t.erased));
    // Whether the text lists separate days is shown from it, never saved, so it goes (the cast: what
    // readRequest gives always has it).
    delete /** @type {{ scattered?: boolean }} */ (guess).scattered;
    // R5 (D153): matched only when active on the request's own first day (else the day it counts from).
    // With no such single match (an address a former teacher shared, say), matched again over only
    // those active that day.
    const when = guess.startDate || guess.endDate || day;
    const who = teachers.find((t) => t.id === guess.teacherId);
    if (!who || !choosable(who, when)) guess.teacherId = read(teachers.filter((t) => choosable(t, when))).teacherId ?? null;
    return guess;
}

/**
 * An email not yet read here: one that arrived with only its text and is still to process (LEAVE-52); a
 * teacher's own (LEAVE-82) arrives with its teacher too, kept as it came.
 * @param {LeaveRequest} r
 * @returns {boolean}
 */
export function isUnread(r) {
    const mailed = r.source === 'email' || r.source === 'teacherEmail';
    const unread = mailed && r.checked !== true && (r.status === 'new' || r.status === 'setAside');
    return unread && !((r.source === 'email' && r.teacherId) || r.startDate || r.endDate || r.start || r.end || r.reason || r.kind);
}

/**
 * R47: when a request came, on the center's clock ({ date, time }), or null when it isn't known.
 * @param {LeaveRequest} r
 * @param {string | null | undefined} timeZone
 * @returns {{ date: DateText, time: string } | null}
 */
export function sentClock(r, timeZone) {
    if (typeof r.added !== 'string' || isDate(r.added)) return null;
    const at = new Date(r.added);
    if (Number.isNaN(at.getTime())) return null;
    /** @type {(zone: string) => { date: DateText, time: string }} */
    const clock = (zone) => {
        const parts = /** @type {Record<string, string>} */ (Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((p) => [p.type, p.value])));
        return { date: `${parts['year']}-${parts['month']}-${parts['day']}`, time: `${parts['hour']}:${parts['minute']}` };
    };
    try {
        return clock(timeZone || 'UTC');
    } catch {
        return clock('UTC'); // a time zone Kvell can't read
    }
}

/**
 * R47 (D197, D204): what the admin is told about a request still to decide, as Kvell has it now (its form as the
 * admin has it): every day closed, its no-new-time-off days, too little notice, another teacher in its room out
 * then. Notes only: the admin decides.
 * @param {LeaveRequest} r
 * @param {RequestDraft} d
 * @param {Ctx} ctx
 * @returns {{ key: string, text: string }[]}
 */
export function requestNotes(r, d, ctx) {
    if (!ctx.data || !d.startDate) return [];
    // The reason as the admin has it; the request's own only while none is chosen.
    const sick = isSickReason(d.reason || (r.reason ?? r.kind));
    const asked = { teacherId: d.teacherId || null, startDate: d.startDate, endDate: d.endDate || null, start: d.start || null, end: d.end || null, sick };
    const rooms = ctx.data.rooms ?? [];
    const words = ctx.words;
    return requestChecks(ctx.data, asked, sentClock(r, ctx.timeZone)).map((c) => {
        if (c.check === 'closed') return { key: c.check, text: `Every day it asks for is ${aWord('closedDay', words)}.` };
        if (c.check === 'noNewTimeOff') return { key: c.check, text: `No new ${word('timeOff', words)} on ${listed((c.dates ?? []).map((/** @type {DateText} */ x) => shortDate(x)))}.` };
        if (c.check === 'notice') {
            const needs = Number(ctx.data?.center?.noticeHours);
            return { key: c.check, text: `Sent with ${hours(c.hours ?? 0)}' notice; the ${word('center', words)} asks for ${hours(needs)}.` };
        }
        const names = (c.roomIds ?? []).map((/** @type {Id} */ id) => rooms.find((x) => x.id === id)?.name?.trim() || `a ${word('room', words)}`);
        return { key: c.check, text: `Another ${word('teacher', words)} in ${listed(names)} is out then.` };
    });
}

/** @type {(n: number) => string} */
const hours = (n) => `${n} hour${n === 1 ? '' : 's'}`;
/** @type {(items: string[]) => string} */
const listed = (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * The day a request's words ("tomorrow") count from when its email gives no date: for a forwarded
 * email, or a teacher's own (LEAVE-82), the day it arrived, in the center's time zone, so its reading
 * never moves from day to day; otherwise today.
 * @param {LeaveRequest | null | undefined} r
 * @param {DateText} today
 * @param {string | null | undefined} timeZone
 * @returns {DateText}
 */
export function readingDay(r, today, timeZone) {
    if ((r?.source !== 'email' && r?.source !== 'teacherEmail') || typeof r?.added !== 'string') return today;
    if (isDate(r.added)) return r.added;
    const at = new Date(r.added);
    if (Number.isNaN(at.getTime())) return today;
    /** @type {(zone: string) => DateText} */
    const day = (zone) => {
        // Asked for year, month and day, the parts have each (the cast).
        const parts = /** @type {{ year: string, month: string, day: string }} */ (Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map((p) => [p.type, p.value])));
        return `${parts.year}-${parts.month}-${parts.day}`;
    };
    try {
        return day(timeZone || 'UTC');
    } catch {
        return day('UTC'); // a time zone Kvell can't read
    }
}

/**
 * @param {LeaveRequest} request
 * @param {readonly Teacher[]} teachers
 * @param {CenterWords} words
 * @returns {string}
 */
export function whoOf(request, teachers, words) {
    if (request.teacherId) return teacherName(teachers, request.teacherId);
    return request.from?.trim() ? `${request.from.trim()} (no ${word('teacher', words)} matched)` : `No ${word('teacher', words)} matched`;
}

/**
 * "Ana Example's request" (or "The request" with no teacher matched), for the status line.
 * @param {LeaveRequest | null | undefined} r
 * @param {readonly Teacher[]} teachers
 * @returns {string}
 */
export function requestName(r, teachers) {
    return r?.teacherId ? `${teacherName(teachers, r.teacherId)}'s request` : 'The request';
}

/**
 * The requests shown: undated first (they need reading), then by first day.
 * @param {Ctx} ctx
 * @param {{ statusFilter: Tab, chosenId: Id | null | undefined, adding: boolean, query?: string, personId?: Id | null }} shown
 */
export function requestRows(ctx, { statusFilter, chosenId, adding, query = '', personId = null }) {
    const typed = plain(query.trim());
    // D221 (LEAVE-77): narrowed by the top bar's search as the absences are, by the teacher's name (or the
    // sender's, with no teacher matched), or to the one teacher chosen from its matches.
    const shown = (/** @type {LeaveRequest} */ r) => (personId ? r.teacherId === personId : !typed || plain(r.teacherId ? teacherName(ctx.teachers, r.teacherId) : (r.from ?? '')).includes(typed));
    return ctx.requests
        .filter((r) => tabOf(r) === statusFilter && shown(r))
        .sort((a, b) => (a.startDate ? 1 : 0) - (b.startDate ? 1 : 0) || String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) || String(a.id).localeCompare(String(b.id)))
        .map((r) => {
            // While Add request is open, no request shows as chosen, so the new one isn't read as added to it (U18).
            const chosen = r.id === chosenId && !adding;
            return {
                id: r.id,
                who: whoOf(r, ctx.teachers, ctx.words),
                when: `${datesText(r.startDate, r.endDate)}${r.start || r.end ? `, ${timesText(r.start, r.end)}` : ''}`,
                tag: reasonTag(r, ctx.reasonNames, ctx.words),
                source: sourceLabel(r.source, ctx.words),
                pressed: String(chosen),
                className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
            };
        });
}

/**
 * What the list is showing, above it: "2 new requests", "1 request set aside", "3 requests done".
 * @param {number} n
 * @param {Tab} statusFilter
 * @returns {string}
 */
export function requestsCount(n, statusFilter) {
    const [before, after] = STATUS_COUNT[statusFilter];
    return `${n} ${before}${n === 1 ? 'request' : 'requests'}${after}`;
}

/**
 * @param {Tab} statusFilter
 * @param {string} [query] D221: what is typed in the top bar's search
 * @param {string} [person] the one teacher chosen from its matches, by name
 * @returns {string}
 */
export function requestsEmpty(statusFilter, query = '', person = '') {
    const who = person || (query.trim() ? `"${query.trim()}"` : '');
    return who ? STATUS_EMPTY[statusFilter].replace(/( yet)?\.$/, ` for ${who}$1.`) : STATUS_EMPTY[statusFilter];
}

/**
 * The request as its form has it, or the problems; its status is left as it is (only Accept and Set aside change it).
 * @param {RequestDraft} draft
 * @param {Id | null} id
 * @param {CenterWords} words
 * @param {string | null | undefined} [draftSearch]
 * @returns {{ errors: Record<string, string>, record: Omit<ReturnType<typeof draftRecord>, 'status'> | null }}
 */
export function requestCheck(draft, id, words, draftSearch) {
    const list = checkDraft(draft, { forAccept: false, words });
    // A name typed that matches no one isn't taken as clearing the teacher.
    if (!draft.teacherId && draftSearch?.trim()) list.unshift({ field: 'teacherId', text: `Choose the ${word('teacher', words)} it is from.` });
    if (list.length) return { errors: errorsOf(list), record: null };
    const record = draftRecord(id, draft, null);
    // Its status is left as it is, so the record sent has none (the cast: draftRecord's always has one).
    delete /** @type {{ status?: string | null }} */ (record).status;
    return { errors: {}, record };
}

// ---------- duplicates, redos and updates (LEAVE-25 to LEAVE-28) ----------

/**
 * The day a request was added ("Fri, Dec 4"), in the center's time zone; null when not known.
 * @param {unknown} added
 * @param {string | null | undefined} timeZone
 * @returns {string | null}
 */
export function addedDay(added, timeZone) {
    if (typeof added !== 'string' || !added) return null;
    if (isDate(added)) return shortDate(added);
    const at = new Date(added);
    if (Number.isNaN(at.getTime())) return null;
    /** @type {(zone: string) => string} */
    const format = (zone) => new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric' }).format(at);
    try {
        return format(timeZone || 'UTC');
    } catch {
        return format('UTC'); // a time zone Kvell can't read
    }
}

/**
 * "request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted)", or "earlier request (…)" with no day added.
 * @param {LeaveRequest} earlier
 * @param {string | null | undefined} timeZone
 * @returns {string}
 */
function earlierText(earlier, timeZone) {
    const day = addedDay(earlier.added, timeZone);
    const status = statusLabel(STATUSES.some((s) => s.key === earlier.status) ? earlier.status : 'new').toLowerCase();
    return `${day ? `request from ${day}` : 'earlier request'} (${datesText(earlier.startDate, earlier.endDate)}, ${status})`;
}

/**
 * The note on a request that may repeat or change an earlier one, with the admin's choices;
 * Kvell never decides alone. A request linked as a change says what it changes. Compared with
 * the teacher chosen here, so an unmatched request is compared once the admin chooses one.
 * @param {LeaveRequest} r
 * @param {Pick<RequestDraft, 'teacherId'>} d
 * @param {Ctx} ctx
 * @returns {{ text: string, actions: NoteAction[] } | null}
 */
export function relatedView(r, d, ctx) {
    /** @type {(key: string, label: string, primary?: boolean) => NoteAction} */
    const button = (key, label, primary) => ({ key, label, className: `kv-button${primary ? '' : ' kv-button_secondary'} kv-focus kv-button_small` });
    if (r.replacesId) {
        const earlier = ctx.requests.find((x) => x.id === r.replacesId);
        const what = earlier ? `${teacherName(ctx.teachers, earlier.teacherId)}'s ${earlierText(earlier, ctx.timeZone)}` : 'an earlier request';
        return { text: `This changes ${what}.`, actions: [button('unlink', "It's a separate request")] };
    }
    if (r.separate || !isNew(r)) return null;
    const found = relatedRequest(r, ctx.requests, d.teacherId);
    if (!found) return null;
    if (found.kind === 'duplicate') {
        const day = addedDay(found.request.added, ctx.timeZone);
        return {
            text: `This looks like the same message as ${day ? `the request added ${day}` : 'an earlier request'}.`,
            actions: [button('duplicate', 'Set aside as a duplicate', true), button('separate', 'Keep both')]
        };
    }
    return {
        text: `This may change ${teacherName(ctx.teachers, found.request.teacherId)}'s ${earlierText(found.request, ctx.timeZone)}.`,
        actions: [button('link', 'Treat as a change', true), button('separate', "It's a separate request")]
    };
}

/**
 * A replaced request says so, and which later one replaced it when that is held.
 * @param {LeaveRequest} r
 * @param {readonly LeaveRequest[]} requests
 * @returns {string}
 */
function replacedText(r, requests) {
    const by = requests.find((x) => x.replacesId === r.id && x.status === 'accepted');
    const later = by ? ` (${by.startDate || by.endDate ? datesText(by.startDate, by.endDate) : 'a cancellation'})` : '';
    return `Replaced by a later request${later}.`;
}

/**
 * The admin's answer to the note, as the change it sends and what is said if refused (the frame's saved line says it was done, SHOW-790).
 * @param {string} action
 * @param {Id} id
 * @param {Id | null | undefined} earlierId
 * @returns {Decision}
 */
export function relatedAnswer(action, id, earlierId) {
    if (action === 'link') {
        return {
            record: { id, replacesId: earlierId },
            about: { refusal: 'Not linked' }
        };
    }
    const record = action === 'unlink' ? { id, replacesId: null, separate: true } : { id, separate: true };
    return {
        record,
        about: { refusal: 'Not saved' }
    };
}

/**
 * The request's reason field (LEAVE-71): the center's reasons, labelled in its word for reason, with
 * a hint while it shows the closest to what the request came as, and where the list is kept when
 * there is none.
 * @param {LeaveRequest} r
 * @param {Pick<RequestDraft, 'reason'>} d
 * @param {readonly string[]} reasonNames
 * @param {CenterWords} words
 */
function reasonView(r, d, reasonNames, words) {
    const shown = requestReason(r, reasonNames);
    let reasonWas = '';
    if (shown.was && d.reason === shown.reason) {
        reasonWas = shown.reason
            ? `Requested as "${shown.was}". Please check.`
            : `Requested as "${shown.was}", which isn't on your list.`;
    }
    return {
        reasonLabel: Word('reason', words),
        reasonOptions: reasonNames.map((name) => ({ key: name, label: name, selected: name === d.reason })),
        noReasonSelected: !d.reason,
        reasonWas,
        noReasons: reasonNames.length === 0,
        noReasonsText: `You can add ${word('reasons', words)} in Setup.`
    };
}

/**
 * The chosen request's panel: `r` the request, `d` its form as the admin has it, `req` its editor.
 * `teacher` is its teacher field (comboSource), `saving` whether its Accept is still saving, and
 * `separateDays()` whether its text lists days not in a row (asked only when what was read shows).
 * @template {{ id: Id, lines: readonly unknown[] }} P
 * @param {LeaveRequest} r
 * @param {RequestDraft} d
 * @param {Ctx} ctx
 * @param {{ req: Editor, plan: P | null | undefined, checked: readonly Id[], teacher: unknown, saving: boolean, separateDays: () => boolean }} parts
 */
export function requestDetail(r, d, ctx, { req, plan, checked, teacher, saving, separateDays }) {
    const status = STATUSES.some((s) => s.key === r.status) ? r.status : 'new';
    // The admin's check is saved on the request (Checked__c), so the mark doesn't come back after a reload.
    // While the admin is changing it (or it saves) the mark is hidden; it goes for good once a change saves.
    const changing = hasChanges(req.ed) || isWaiting(req);
    const guessed = !changing && r.source !== 'form' && status !== 'accepted' && r.checked !== true && !checked.includes(r.id);
    const words = ctx.words;
    // TEACH-670 (HIST-29): a request of an erased person's is read, never changed, accepted or set aside.
    const erased = (ctx.teachers ?? []).some((t) => t.id === r.teacherId && t.erased);
    const editable = !erased && (status === 'new' || status === 'setAside');
    const cancelsEarlier = editable && Boolean(r.replacesId) && !d.startDate && !d.endDate;
    const who = whoOf(r, ctx.teachers, words);
    return {
        who,
        // The panel's kind line, under its title (U7): what it is, its reason and its status.
        kindLine: `Request · ${reasonTag(r, ctx.reasonNames, words)} · ${statusLabel(status)}`,
        closeLabel: `Close ${who}'s request`,
        source: sourceLabel(r.source, words),
        from: r.from?.trim() ? `From ${r.from.trim()}` : '',
        text: r.text?.trim() || 'There is no message text.',
        editable,
        accepted: status === 'accepted',
        acceptedText:
            r.replacesId && !r.startDate && !r.endDate
                ? 'Accepted: it canceled the earlier request.'
                : `Accepted: ${datesText(r.startDate, r.endDate)}, ${timesPhrase(r.start, r.end)}.`,
        replaced: status === 'replaced',
        notApproved: status === 'notApproved',
        replacedText: replacedText(r, ctx.requests),
        related: editable && !plan ? relatedView(r, d, ctx) : null,
        notes: editable ? requestNotes(r, d, ctx) : [],
        plan: plan?.id === r.id ? plan : null,
        planHasLines: plan?.id === r.id && plan.lines.length > 0,
        showActions: editable && plan?.id !== r.id,
        cancelsEarlier,
        offersAccept: !cancelsEarlier,
        guessed,
        unmatched: !d.teacherId && Boolean(r.from?.trim()),
        unmatchedText: `No active ${word('teacher', words)} has the address ${r.from?.trim()}.`,
        teacherLabel: `${Word('teacher', words)} it is from (required)`,
        teacher,
        ...reasonView(r, d, ctx.reasonNames, words),
        fieldsClass: `kv-fieldset kv-box fields${guessed ? ' fields_guessed' : ''}`,
        setAsideLabel: status === 'setAside' ? 'Move back to new' : 'Set aside',
        ...errorView(req.errors, ['teacherId', 'startDate', 'endDate', 'times']),
        // The times' error, when there is one (the cast: FieldErrors names no field).
        timesWrong: Boolean(/** @type {{ times?: string }} */ (req.errors)?.times),
        // Changes save themselves (SHOW-134): the status line says so; "Not saved yet" only for what is held.
        status: req.status,
        ...heldView(req),
        saving,
        scattered: guessed && separateDays()
    };
}

/**
 * Set aside (or Move back to new): the status it moves to and what is said once answered (or
 * refused). A duplicate is set aside the same way (Set aside as a duplicate): nothing is deleted (ACCESS-9).
 * @param {Id} id
 * @param {string | null | undefined} current
 * @returns {Decision}
 */
export function setAsideChange(id, current) {
    const status = current === 'setAside' ? 'new' : 'setAside';
    return {
        record: { id, status },
        about: {
            // Done, said by the frame's saved line ("Set aside Ana Example's request. Saved.", SHOW-790).
            refusal: status === 'new' ? 'Not moved back to new' : 'Not set aside'
        }
    };
}

/**
 * LEAVE-81 (D199): Not approved, apart from Set aside: the request is done, with no absence recorded and
 * nothing deleted. With the center telling the teacher, a message is drafted for To send (MSG-66).
 * @param {Id} id
 * @returns {Decision}
 */
export function notApprovedChange(id) {
    // Said by the frame's saved line ("Not approved: Ana Example's request. Saved.", SHOW-134).
    return { record: { id, status: 'notApproved' }, about: { refusal: 'Not marked not approved' } };
}

// ---------- adding a request ----------

/** @type {Readonly<AddBox>} */
export const EMPTY_ADD = Object.freeze({ text: '', source: 'paste', fileName: '', error: '', errorField: 'text' });

/**
 * The add box's and file chooser's error, each tied to its control.
 * @param {AddBox} add
 */
export function addView(add) {
    const { error, errorField } = add;
    const text = error && errorField === 'text' ? error : '';
    const file = error && errorField === 'file' ? error : '';
    // Summed up as every editor's errors are (kvellFieldErrors): "One thing to fix before saving."
    return { hasError: Boolean(error), summary: summaryWords(error ? { [add.errorField]: error } : {}), textError: text, textInvalid: String(Boolean(text)), fileError: file, fileInvalid: String(Boolean(file)) };
}

/**
 * Why a file can't be read here (only a .txt or .eml file up to 1 MB can), or null.
 * @param {{ name: string, size: number }} file the file chosen (a File, of which its name and size are read)
 * @returns {string | null}
 */
export function fileProblem(file) {
    if (!/\.(txt|eml)$/i.test(file.name)) return 'Choose a .txt or .eml file.';
    if (file.size > MAX_FILE_BYTES) return 'That file is larger than 1 MB. Paste the message instead.';
    return null;
}

/**
 * Why the message (already trimmed) can't be added, or null.
 * @param {string} text
 * @returns {string | null}
 */
export function textProblem(text) {
    if (!text) return 'Paste the message, or choose its file.';
    if (text.length > MAX_TEXT) return `The message is longer than ${MAX_TEXT.toLocaleString('en-US')} characters. Paste only the part about the time off.`;
    return null;
}
