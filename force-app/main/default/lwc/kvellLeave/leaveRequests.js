import { openWeekdays } from 'c/coverageRules';
import { word, Word, aWord } from 'c/kvellWords';
import { readRequest, requestReason } from 'c/kvellDates';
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
 */

export const MAX_TEXT = 32000;
export const MAX_FILE_BYTES = 1024 * 1024;
export const UNCHECKED = 'Read from the message, not checked yet';
export const SCATTERED = 'More than one day is mentioned, not all in a row. Only the first is filled in; check the days.';

/** How a filter's status reads in the count line above the list ("2 new requests", "1 request set aside"; All: "5 requests"). */
const STATUS_COUNT = { all: ['', ''], new: ['new ', ''], setAside: ['', ' set aside'], accepted: ['accepted ', ''], replaced: ['replaced ', ''] };

export function requestKey(id) {
    return `leave:request:${id}`;
}

/** The center's absence reasons once each, trimmed, in its order: what a request's reason is chosen from (D99). */
export function reasonNamesOf(reasons) {
    return [...new Set(reasons.map((r) => r.trim()))];
}

/** A request's reason in a row's tag or a panel's kind line: "No reason yet" when there is none. */
export function reasonTag(request, reasonNames, words) {
    return requestReason(request, reasonNames).reason || `No ${word('reason', words)} yet`;
}

/**
 * What is read from a request's text, as pasted text is when added (its sender, teacher, days, times
 * and reason): only an active teacher is matched (LEAVE-1); "to close" ends at the center's closing
 * time (LEAVE-3); the reason is the closest of the center's own (LEAVE-70). Whether the text lists
 * separate days is shown from the text, never saved.
 */
export function readFrom(text, day, data, reasonNames) {
    const guess = readRequest(text, day, (data?.teachers ?? []).filter((t) => t.active !== false), data?.center?.closeTime, openWeekdays(data?.center), reasonNames);
    delete guess.scattered;
    return guess;
}

/** A forwarded email not yet read here: one that arrived with only its text and is still to process (LEAVE-52). */
export function isUnread(r) {
    const unread = r.source === 'email' && r.checked !== true && (r.status === 'new' || r.status === 'setAside');
    return unread && !(r.teacherId || r.startDate || r.endDate || r.start || r.end || r.reason || r.kind);
}

/**
 * The day a request's words ("tomorrow") count from when its email gives no date: for a forwarded
 * email the day it arrived, in the center's time zone, so its reading never moves from day to day;
 * otherwise today.
 */
export function readingDay(r, today, timeZone) {
    if (r?.source !== 'email' || typeof r.added !== 'string') return today;
    if (isDate(r.added)) return r.added;
    const at = new Date(r.added);
    if (Number.isNaN(at.getTime())) return today;
    const day = (zone) => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map((p) => [p.type, p.value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
    };
    try {
        return day(timeZone || 'UTC');
    } catch {
        return day('UTC'); // a time zone Kvell can't read
    }
}

export function whoOf(request, teachers, words) {
    if (request.teacherId) return teacherName(teachers, request.teacherId);
    return request.from?.trim() ? `${request.from.trim()} (no ${word('teacher', words)} matched)` : `No ${word('teacher', words)} matched`;
}

/** "Ana Example's request" (or "The request" with no teacher matched), for the status line. */
export function requestName(r, teachers) {
    return r?.teacherId ? `${teacherName(teachers, r.teacherId)}'s request` : 'The request';
}

/** The requests shown: undated first (they need reading), then by first day. */
export function requestRows(ctx, { statusFilter, reasonFilter, chosenId, adding }) {
    return ctx.requests
        .filter((r) => statusFilter === 'all' || (statusFilter === 'new' ? isNew(r) : r.status === statusFilter))
        .filter((r) => reasonFilter === 'all' || requestReason(r, ctx.reasonNames).reason === reasonFilter)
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

/** " with the reason Sick" while a reason filters the list (the center's names as they are, never lowercased). */
export function withReason(shown, words) {
    return shown === 'all' ? '' : ` with the ${word('reason', words)} ${shown}`;
}

/** What the list is showing, above it: "2 new requests", "1 request set aside with the reason Sick". */
export function requestsCount(n, statusFilter, reasonWords) {
    const [before, after] = STATUS_COUNT[statusFilter];
    return `${n} ${before}${n === 1 ? 'request' : 'requests'}${after}${reasonWords}`;
}

export function requestsEmpty(statusFilter, reasonWords) {
    const status = statusFilter === 'all' ? '' : statusLabel(statusFilter).toLowerCase();
    return `No ${[status, 'requests'].filter(Boolean).join(' ')}${reasonWords}.`;
}

/**
 * What is true about the other ways in (LEAVE-53): forwarding emails to Kvell isn't set up yet (D101)
 * and the teacher form isn't turned on yet (D100), so for now a message is pasted or its file added.
 * Once Setup holds Kvell's address it is shown under this note with a Copy button (LEAVE-61).
 */
export function notBuilt(kvellEmail, words) {
    const form = `The ${word('teacher', words)} form isn't turned on yet.`;
    if (kvellEmail) return `Forward ${aWord('teacher', words)}'s email to Kvell's own address, below, and it arrives here as a new request. ${form}`;
    return `Forwarding emails to Kvell isn't set up yet, and the ${word('teacher', words)} form isn't turned on yet. For now, paste a message or add its file in Add request.`;
}

/** The request as its form has it, or the problems; its status is left as it is (only Accept and Set aside change it). */
export function requestCheck(draft, id, words, draftSearch) {
    const list = checkDraft(draft, { forAccept: false, words });
    // A name typed that matches no one isn't taken as clearing the teacher.
    if (!draft.teacherId && draftSearch?.trim()) list.unshift({ field: 'teacherId', text: `Choose the ${word('teacher', words)} it is from.` });
    if (list.length) return { errors: errorsOf(list), record: null };
    const record = draftRecord(id, draft, null);
    delete record.status;
    return { errors: {}, record };
}

// ---------- duplicates, redos and updates (LEAVE-25 to LEAVE-28) ----------

/** The day a request was added ("Fri, Dec 4"), in the center's time zone; null when not known. */
export function addedDay(added, timeZone) {
    if (typeof added !== 'string' || !added) return null;
    if (isDate(added)) return shortDate(added);
    const at = new Date(added);
    if (Number.isNaN(at.getTime())) return null;
    const format = (zone) => new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric' }).format(at);
    try {
        return format(timeZone || 'UTC');
    } catch {
        return format('UTC'); // a time zone Kvell can't read
    }
}

/** "request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted)", or "earlier request (…)" with no day added. */
function earlierText(earlier, timeZone) {
    const day = addedDay(earlier.added, timeZone);
    const status = statusLabel(STATUSES.some((s) => s.key === earlier.status) ? earlier.status : 'new').toLowerCase();
    return `${day ? `request from ${day}` : 'earlier request'} (${datesText(earlier.startDate, earlier.endDate)}, ${status})`;
}

/**
 * The note on a request that may repeat or change an earlier one, with the admin's choices;
 * Kvell never decides alone. A request linked as a change says what it changes. Compared with
 * the teacher chosen here, so an unmatched request is compared once the admin chooses one.
 */
export function relatedView(r, d, ctx) {
    const button = (key, label, primary) => ({ key, label, className: `kv-button${primary ? '' : ' kv-button_secondary'} kv-focus kv-button_small` });
    if (r.replacesId) {
        const earlier = ctx.requests.find((x) => x.id === r.replacesId);
        const what = earlier ? `${teacherName(ctx.teachers, earlier.teacherId)}'s ${earlierText(earlier, ctx.timeZone)}` : 'an earlier request that is not in the records held';
        return { text: `This changes ${what}. Accept shows what will change before anything is saved.`, actions: [button('unlink', "It's a separate request")] };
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

/** A replaced request says so, and which later one replaced it when that is held. */
function replacedText(r, requests) {
    const by = requests.find((x) => x.replacesId === r.id && x.status === 'accepted');
    const later = by ? ` (${by.startDate || by.endDate ? datesText(by.startDate, by.endDate) : 'a cancellation'})` : '';
    return `Replaced by a later request${later}. Nothing more to do here.`;
}

/** The admin's answer to the note, as the change it sends and what is said once it is answered (or refused). */
export function relatedAnswer(action, id, earlierId) {
    if (action === 'link') {
        return {
            record: { id, replacesId: earlierId },
            about: { saying: 'Linked as a change to the earlier request. Accept shows what will change before anything is saved.', refusal: 'Not linked' }
        };
    }
    const record = action === 'unlink' ? { id, replacesId: null, separate: true } : { id, separate: true };
    return {
        record,
        about: { saying: action === 'unlink' ? "Kept as a separate request. Accept records only this request's days." : 'Kept as a request of its own.', refusal: 'Not saved' }
    };
}

/**
 * The request's reason field (LEAVE-71): the center's reasons, labelled in its word for reason, with
 * a hint while it shows the closest to what the request came as, and where the list is kept when
 * there is none.
 */
function reasonView(r, d, reasonNames, words) {
    const reason = word('reason', words);
    const shown = requestReason(r, reasonNames);
    let reasonWas = '';
    if (shown.was && d.reason === shown.reason) {
        reasonWas = shown.reason
            ? `It came as "${shown.was}". Kvell chose the closest ${reason} on the center's list; check it.`
            : `It came as "${shown.was}", which isn't on the center's ${reason} list. Choose one.`;
    }
    return {
        reasonLabel: Word('reason', words),
        reasonOptions: reasonNames.map((name) => ({ key: name, label: name, selected: name === d.reason })),
        noReasonSelected: !d.reason,
        reasonWas,
        noReasons: reasonNames.length === 0,
        noReasonsText: `No ${reason} list is set up yet; it is kept in Setup.`
    };
}

/**
 * The chosen request's panel: `r` the request, `d` its form as the admin has it, `req` its editor.
 * `teacher` is its teacher field (comboSource), `saving` whether its Accept is still saving, and
 * `separateDays()` whether its text lists days not in a row (asked only when what was read shows).
 */
export function requestDetail(r, d, ctx, { req, plan, checked, teacher, saving, separateDays }) {
    const status = STATUSES.some((s) => s.key === r.status) ? r.status : 'new';
    // The admin's check is saved on the request (Checked__c), so the mark doesn't come back after a reload.
    // While the admin is changing it (or it saves) the mark is hidden; it goes for good once a change saves.
    const changing = hasChanges(req.ed) || isWaiting(req);
    const guessed = !changing && r.source !== 'form' && status !== 'accepted' && r.checked !== true && !checked.includes(r.id);
    const words = ctx.words;
    const editable = status === 'new' || status === 'setAside';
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
                ? 'Accepted: it cancelled the earlier request.'
                : `Accepted: ${datesText(r.startDate, r.endDate)}, ${timesPhrase(r.start, r.end)}. Its days are in the ${word('absence', words)} records.`,
        replaced: status === 'replaced',
        replacedText: replacedText(r, ctx.requests),
        related: editable && !plan ? relatedView(r, d, ctx) : null,
        plan: plan?.id === r.id ? plan : null,
        showActions: editable && plan?.id !== r.id,
        cancelsEarlier,
        offersAccept: !cancelsEarlier,
        guessed,
        unmatched: !d.teacherId && Boolean(r.from?.trim()),
        unmatchedText: `No active ${word('teacher', words)} has the address ${r.from?.trim()}. Choose who it is from.`,
        teacherLabel: `${Word('teacher', words)} it is from (required)`,
        teacher,
        ...reasonView(r, d, ctx.reasonNames, words),
        fieldsClass: `kv-fieldset kv-box fields${guessed ? ' fields_guessed' : ''}`,
        setAsideLabel: status === 'setAside' ? 'Move back to new' : 'Set aside',
        ...errorView(req.errors, ['teacherId', 'startDate', 'endDate', 'times']),
        timesWrong: Boolean(req.errors?.times),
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
 */
export function setAsideChange(id, current, duplicate) {
    const status = current === 'setAside' ? 'new' : 'setAside';
    return {
        record: { id, status },
        about: {
            saying: status === 'new' ? 'Moved back to new.' : `Set aside${duplicate ? ' as a duplicate' : ''}. Find it under Set aside.`,
            refusal: status === 'new' ? 'Not moved back to new' : 'Not set aside'
        }
    };
}

// ---------- adding a request ----------

export const EMPTY_ADD = Object.freeze({ text: '', source: 'paste', fileName: '', error: '', errorField: 'text' });

/** The add box's and file chooser's error, each tied to its control. */
export function addView(add) {
    const { error, errorField } = add;
    const text = error && errorField === 'text' ? error : '';
    const file = error && errorField === 'file' ? error : '';
    // Summed up as every editor's errors are (kvellFieldErrors): "One thing to fix before saving."
    return { hasError: Boolean(error), summary: summaryWords(error ? { [add.errorField]: error } : {}), textError: text, textInvalid: String(Boolean(text)), fileError: file, fileInvalid: String(Boolean(file)) };
}

/** Why a file can't be read here (only a .txt or .eml file up to 1 MB can), or null. */
export function fileProblem(file) {
    if (!/\.(txt|eml)$/i.test(file.name)) return 'Choose a .txt or .eml file.';
    if (file.size > MAX_FILE_BYTES) return 'That file is larger than 1 MB. Paste the message instead.';
    return null;
}

/** Why the message (already trimmed) can't be added, or null. */
export function textProblem(text) {
    if (!text) return 'Paste the message, or choose its file.';
    if (text.length > MAX_TEXT) return `The message is longer than ${MAX_TEXT.toLocaleString('en-US')} characters. Paste only the part about the time off.`;
    return null;
}

export function fileNote(add) {
    return add.fileName ? `Read from ${add.fileName}. You can change the text before adding it.` : '';
}
