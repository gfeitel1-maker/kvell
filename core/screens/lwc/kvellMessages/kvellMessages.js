// @ts-check
import { planDay, specialDayDates, programDayDates, dayStatus, usualRoomBlocks, blockAppliesOn, isAvailability, choosable, weekOfCycle, cycleWeeks } from 'c/kvellRules';
import { word, aWord } from 'c/kvellWords';
import { toTeacher } from 'c/kvellWhere';
import { isHeld } from 'c/coverageHeld';
import { programPlaceText } from 'c/kvellGrid';
import { placesById, isProgram } from 'c/coveragePlaces';
import { clock, longDate, addDays, toMinutes, toTime } from 'c/kvellDateTime';
import { lengthOf, clip } from 'c/kvellFieldErrors';
import { datesText, timesText } from 'c/kvellAcceptPlan';
import { PART } from 'c/kvellPart';
/** @import { Records, Id, DateText, TimeText, Teacher, Center, UsualBlock, MessageTemplate, Meeting } from 'kvell/types' */
/** @import { Change, Fields } from 'c/kvellChangeWords' */
/** @import { CenterWords } from 'c/kvellWords' */

/**
 * @typedef {{ place: string, start: TimeText, end: TimeText, roomId?: Id, roomIds?: Id[], covering?: boolean, at?: string }} DayStretch at: where a program is, or a meeting's name (R44)
 *   a stretch of one teacher's day, as a message compares it (dayOf)
 * @typedef {{ teacherId: Id | null, date: DateText }} Touched a teacher (null: everyone) and date a change may move
 * @typedef {{ kind: 'message', record: Record<string, unknown> }} MessageSave a message to save: a new draft, new text, or one discarded
 * @typedef {{ data: Records, teacher: Teacher, date: DateText }} About whom and which day a message is about
 * @typedef {{ id?: Id, subject: string, body: string, own: boolean }} Wording a kind's wording, the center's or Kvell's
 * @typedef {{ start: TimeText, end: TimeText, now: DayStretch | null, was: (DayStretch | null)[] }} Changed where the day changed
 * @typedef {{ name?: string, subject?: string, body?: string, fields?: string | string[] }} WordingDraft a wording being written
 * @typedef {{ teachers?: string, day?: string, subject?: string, body?: string, [field: string]: string | undefined }} WritingErrors
 *   what stops messages being written, by field ('field:<label>' for a fill-in box)
 * @typedef {{ teacherId: Id, date: DateText | null, status: string, kind: string, channel: string, subject: string, body: string,
 *   kvellText: string, edited: boolean, changedSinceEdit: boolean }} WrittenDraft a draft Write a message makes
 * @typedef {{ subject?: string, body?: string, teacherIds?: Id[], date?: DateText | null, values?: Record<string, unknown> }} Writing
 *   what Write a message's form holds
 */

/**
 * Messages to teachers (R18, R19, D27, D29, D30; docs/protocol/messages.md): who a saved change
 * moves, and what to tell them. Plain JavaScript on top of the coverage rules, with no Salesforce
 * code, so the Windows version can use it too. It never sends anything: it says which drafts to
 * make or change, and the admin reviews and sends them (D30).
 *
 * A message is about one teacher and one date. Its text compares the teacher's day as it was
 * before the first change (`before`, kept on the message) with their day now, so a change undone
 * before sending leaves nothing to say. An absence reason is never read (D25): a teacher's day
 * comes from the plan, which holds none.
 */

/** Every channel a center may have, in the order Setup lists them (wiki/technical/integrations.md). */
export const ALL_CHANNELS = Object.freeze(['email', 'copy', 'outlook', 'vonage', 'teams']);
export const CHANNEL_NAMES = Object.freeze({ email: 'Email', copy: 'Copy', outlook: 'Outlook', vonage: 'Vonage', teams: 'Microsoft Teams' });

// ---------- the ways to send available here (D276, D277; MSG-800 to MSG-802) ----------
// One shared piece: which ways Kvell can send by is the part's own fact (c/kvellPart, SHOW-800), and every
// screen that offers or names a way to send takes it, its name and the words for one not available, from here.

/** The channels Kvell can send by here, in Setup's order: the part's own (D276); every other is not available now. */
export const BUILT_CHANNELS = Object.freeze(ALL_CHANNELS.filter((c) => PART.channels.includes(c)));
/** How a way not available here is said, everywhere (D276). */
export const NOT_AVAILABLE = 'not available now';
/** Whether Kvell takes email in here: forwarded and emailed time-off requests, at its own address (D276, MSG-803). */
export const EMAIL_IN = PART.emailIn === true;

/**
 * MSG-800, MSG-803: a thing Kvell can't do here, said in one sentence: "Forwarding time-off emails to Kvell isn't available now."
 * @param {string} what
 * @param {boolean} [many] said of several
 * @returns {string}
 */
export function notAvailableNow(what, many = false) {
    return `${what} ${many ? "aren't" : "isn't"} available now.`;
}

/**
 * MSG-800, MSG-803: a thing's name, marked when Kvell can't do it here: "Kvell's email address (not available now)".
 * @param {string} name
 * @returns {string}
 */
export function markedNotAvailable(name) {
    return `${name} (${NOT_AVAILABLE})`;
}

/**
 * Whether Kvell can send by this channel here (D276).
 * @param {string | null | undefined} channel
 * @returns {boolean}
 */
export function canSendBy(channel) {
    return BUILT_CHANNELS.includes(/** @type {string} */ (channel));
}

/**
 * A channel's name; one not in the list (the memory door keeps any value) as it is (TEACH-25).
 * @param {string} channel
 * @returns {string}
 */
export function channelName(channel) {
    return Object.hasOwn(CHANNEL_NAMES, channel) ? /** @type {Readonly<Record<string, string>>} */ (CHANNEL_NAMES)[channel] : channel;
}

/**
 * MSG-800: a channel's name where it is offered, marked when Kvell can't send by it here: "Email (not available now)".
 * @param {string} channel
 * @returns {string}
 */
export function wayLabel(channel) {
    return canSendBy(channel) || !Object.hasOwn(CHANNEL_NAMES, channel) ? channelName(channel) : markedNotAvailable(channelName(channel));
}

/**
 * MSG-800: one line naming the ways Kvell can't send by here: "Outlook, Vonage and Microsoft Teams aren't available now."
 * @param {readonly string[]} [channels] those to say (all not available here, by default)
 * @returns {string}
 */
export function notAvailableLine(channels = ALL_CHANNELS.filter((c) => !canSendBy(c))) {
    const names = channels.map(channelName);
    if (!names.length) return '';
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    return notAvailableNow(list, names.length > 1);
}

/**
 * MSG-801: the channel a message is shown and sent by here: its own when Kvell can send by it, otherwise
 * Copy. A message kept by a way not available here (made before, or on another part) is shown as Copy and
 * said so (wayNote); its record keeps its channel until the admin sends it as Copy.
 * @param {{ channel?: string | null }} msg
 * @returns {string}
 */
export function shownChannel(msg) {
    return canSendBy(msg.channel) ? /** @type {string} */ (msg.channel) : 'copy';
}

/**
 * MSG-801: what says a message is shown as Copy because its own way isn't available here, or it has none; '' otherwise.
 * @param {{ channel?: string | null }} msg
 * @returns {string}
 */
export function wayNote(msg) {
    if (!msg.channel) return 'It had no way to send set, so it goes by Copy.';
    return shownChannel(msg) !== msg.channel ? `It was set to go by ${channelName(msg.channel)}, which isn't available now, so it goes by Copy.` : '';
}

/** How many days ahead a usual-schedule change is told, from today (MSG-3). */
export const USUAL_DAYS = 7;

/**
 * One teacher's day on a date: each stretch of where they are, merged when a cover and their usual
 * place are the same room. [{ place, roomId?, roomIds?, covering?, start, end }]. A closed day is [].
 * @param {Records} data
 * @param {Id} teacherId
 * @param {DateText} date
 * @returns {DayStretch[]}
 */
export function dayOf(data, teacherId, date) {
    const plan = planDay(data, date);
    const mine = plan.teachers.find((t) => t.teacherId === teacherId);
    /** @type {DayStretch[]} */
    const out = [];
    for (const s of mine?.segments ?? []) {
        /** @type {DayStretch} */
        const seg = { place: s.place, start: s.start, end: s.end };
        if (s.roomId) seg.roomId = s.roomId;
        if (s.roomIds) seg.roomIds = [...s.roomIds];
        if (s.coverId) seg.covering = true;
        // MSG-40: time in a special program keeps where the program is, so moving it is a change to tell.
        if (s.roomId && isProgram(data, s.roomId)) seg.at = programPlaceText(data, s.roomId);
        // R44: a meeting keeps its name, so the message says which meeting.
        if (s.place === 'meeting') seg.at = (data.meetings ?? []).find((m) => m.id === s.meetingId)?.name?.trim() ?? '';
        const last = out[out.length - 1];
        if (last && last.end === seg.start && sameKind(last, seg)) last.end = seg.end;
        else out.push(seg);
    }
    return out;
}

/**
 * @param {DayStretch} a
 * @param {DayStretch} b
 * @returns {boolean}
 */
function sameKind(a, b) {
    return a.place === b.place && a.roomId === b.roomId && Boolean(a.covering) === Boolean(b.covering) && (a.roomIds ?? []).join() === (b.roomIds ?? []).join()
        && (a.at ?? null) === (b.at ?? null);
}


/**
 * Two days are the same when every stretch is.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function sameDay(a, b) {
    return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

/**
 * MSG-2, MSG-3: the teachers and dates a change may move. A cover moves its teacher on its date
 * (before and after a change to it); a usual block moves its teacher on each date from today for
 * USUAL_DAYS days it repeats onto, before or after the change (R36; availability moves nobody,
 * R37); a special day may move anyone on its date; the center's cycle or a week numbered (R45) may
 * move anyone on a day whose week of the cycle it changes; a move on the usual-rooms board also moves its
 * teacher on the first day it applies (MSG-700). Every other change (child counts, absences,
 * requests, rooms, teachers' details, the rest of the center) moves nobody here.
 * Returns [{ teacherId (null: everyone), date }].
 * @param {Change | null | undefined} change
 * @param {Records | null | undefined} before
 * @param {DateText} today
 * @returns {Touched[]}
 */
export function touchedBy(change, before, today) {
    if (!change) return [];
    if (change.type === 'saveRecords') {
        const out = (change.changes ?? []).flatMap((c) => touchedBy(c, before, today));
        // MSG-700 (D212): a move on the usual-rooms board is told on its first day too, even past the coming week.
        const first = change.how === 'usualRoom' && typeof change.firstDay === 'string' ? change.firstDay : null;
        if (first && change.teacherId && first >= today) out.push({ teacherId: change.teacherId, date: first });
        return out;
    }
    // An addCover or standIn change always carries its cover or stand-in, with its teacher and date (kvellCoverSession, kvellStandIn).
    if (change.type === 'addCover') return [{ teacherId: /** @type {Touched} */ (change.cover).teacherId, date: /** @type {Touched} */ (change.cover).date }];
    // MSG-54 (D163): a stand-in moves the person put in, on that day.
    if (change.type === 'standIn') return [{ teacherId: /** @type {Touched} */ (change.standIn).teacherId, date: /** @type {Touched} */ (change.standIn).date }];
    if (change.type !== 'saveRecord' && change.type !== 'removeRecord') return [];
    const kind = change.kind;
    const id = change.type === 'removeRecord' ? change.id : change.record?.id;
    const now = change.type === 'saveRecord' ? change.record : null;
    // R44 (D195): a meeting on chosen dates moves each of its people on each of those days in the coming week.
    // A weekly meeting is part of the usual week and drafts nothing.
    if (kind === 'meeting') {
        const was = (before?.meetings ?? []).find((m) => m.id === id);
        const out = [];
        for (const m of /** @type {(Meeting | null | undefined)[]} */ ([was, now && { ...was, ...now }])) {
            if (!m?.teacherId || m.repeats !== 'dates') continue;
            for (let i = 0; i < USUAL_DAYS; i++) {
                const date = addDays(today, i);
                // A meeting repeats as a usual block does (R44, R36).
                if (blockAppliesOn(/** @type {UsualBlock} */ (/** @type {unknown} */ (m)), date)) out.push({ teacherId: m.teacherId, date });
            }
        }
        return out;
    }
    // R43: a day change, like a cover, moves its teacher on its date only.
    if (kind === 'cover' || kind === 'dayChange') {
        const was = /** @type {{ id?: Id, teacherId?: Id, date?: DateText }[]} */ ((kind === 'cover' ? before?.covers : before?.dayChanges) ?? []).find((c) => c.id === id);
        // Kept only those with a teacher and a date.
        return [was, now && { ...was, ...now }].filter((c) => c?.teacherId && c.date).map((c) => ({ teacherId: /** @type {Touched} */ (c).teacherId, date: /** @type {Touched} */ (c).date }));
    }
    if (kind === 'usualBlock') {
        const was = (before?.usualBlocks ?? []).find((b) => b.id === id);
        const out = [];
        // A block as held, with the change's fields over it.
        for (const block of /** @type {(UsualBlock | null | undefined)[]} */ ([was, now && { ...was, ...now }])) {
            if (!block?.teacherId || isAvailability(block)) continue;
            for (let i = 0; i < USUAL_DAYS; i++) {
                const date = addDays(today, i);
                if (blockAppliesOn(block, date, before?.center)) out.push({ teacherId: block.teacherId, date });
            }
        }
        return out;
    }
    if (kind === 'programDay' || kind === 'program') {
        // MSG-37: a special program's day placed, moved or taken off, or the program itself changed
        // (its hours, made inactive, removed), may move whoever covers it on each of its days in the coming week.
        /** @type {(list: readonly import('kvell/types').ProgramDay[] | undefined, x: Id | undefined) => import('kvell/types').ProgramDay | undefined} */
        const was = (list, x) => (list ?? []).find((d) => d.id === x);
        // A day as held, with the change's fields over it; read only once it has a date.
        /** @type {(d: { date?: DateText | null } | null | undefined) => DateText[]} */
        const days = (d) => (d?.date ? [d.date, ...programDayDates(/** @type {import('kvell/types').ProgramDay} */ (d), today, addDays(today, USUAL_DAYS - 1))] : []);
        const programDays = kind === 'programDay'
            ? [was(before?.programDays, id), now && { ...was(before?.programDays, id), ...now }]
            : (before?.programDays ?? []).filter((d) => d.programId === id);
        const dates = [...new Set(programDays.flatMap(days))].filter((date) => date >= today && date < addDays(today, USUAL_DAYS));
        return dates.map((date) => ({ teacherId: null, date }));
    }
    if (kind === 'specialDay') {
        const was = (before?.center?.specialDays ?? []).find((d) => d.id === id);
        // R23: a repeat touches each of its days in the coming week, as it was and as it is now.
        // A day as held, with the change's fields over it; read only once it has a date.
        /** @type {(d: { date?: DateText | null } | null | undefined) => DateText[]} */
        const days = (d) => (d?.date ? [d.date, ...specialDayDates(/** @type {import('kvell/types').SpecialDay} */ (d), today, addDays(today, USUAL_DAYS - 1))] : []);
        return [...new Set([...days(was), ...days(now && { ...was, ...now })])].map((date) => ({ teacherId: null, date }));
    }
    // MSG-64 (D197, R45): a week numbered on the calendar may move anyone on each day in the coming week whose
    // week of the cycle it changes; the cycle's length changed may move anyone on any day (a block in a week
    // the shorter cycle doesn't have stops counting even where the week's number stays).
    if (kind === 'center' && now && ('cycleWeeks' in now || 'weekMarks' in now)) {
        const was = before?.center ?? null;
        const after = /** @type {Center} */ ({ ...was, ...now });
        const resized = cycleWeeks(was) !== cycleWeeks(after);
        const out = [];
        for (let i = 0; i < USUAL_DAYS; i++) {
            const date = addDays(today, i);
            if (resized || weekOfCycle(was, date) !== weekOfCycle(after, date)) out.push({ teacherId: null, date });
        }
        return out;
    }
    return [];
}

/**
 * MSG-4: the channel a new message goes by: the teacher's own when the center has it set up and
 * Kvell can send by it, otherwise the center's default, otherwise Copy. Email with no address on
 * the teacher is Copy, since it couldn't go (MSG-9).
 * @param {Teacher | null | undefined} teacher
 * @param {Center | null | undefined} center
 * @returns {string}
 */
export function channelFor(teacher, center) {
    const set = (center?.channels ?? []).filter((c) => BUILT_CHANNELS.includes(c));
    // A missing channel is never among those set up.
    /** @type {(c: string | null | undefined) => boolean} */
    const usable = (c) => set.includes(/** @type {string} */ (c)) && (c !== 'email' || Boolean(teacher?.email?.trim()));
    // Read once usable() has said that channel is set up, so the teacher or center and its channel are there.
    if (usable(teacher?.preferredChannel)) return /** @type {{ preferredChannel: string }} */ (teacher).preferredChannel;
    if (usable(center?.defaultChannel)) return /** @type {{ defaultChannel: string }} */ (center).defaultChannel;
    return 'copy';
}

/**
 * MSG-1 to MSG-7: what to save after a change has saved, comparing the records before it with the
 * records after it. Returns [{ kind: 'message', record }] in the rules' shape for the record
 * service: a new draft (no id), a draft's new text, or a draft discarded. Nothing is sent.
 *
 * before, after: the rules input around the change (each may carry `range`, the dates it holds).
 * today: the center's today; nothing before it is told.
 * A change made while the center is being set up (the first import, `change.firstSetup`) tells
 * nobody: teachers aren't told about a center being set up (IMPORT-32).
 * @param {{ before?: Records | null, after?: Records | null, change?: (Change & { firstSetup?: boolean }) | null, today?: DateText | null }} around
 * @returns {MessageSave[]}
 */
export function draftsFor({ before, after, change, today }) {
    // MSG-60: nothing while setting up.
    if (!before || !after || !today || change?.firstSetup) return [];
    /** @type {Map<string, { teacherId: Id, date: DateText }>} */
    const pairs = new Map();
    for (const t of touchedBy(change, before, today)) {
        if (t.date < today || !isHeld(before.range, t.date) || !isHeld(after.range, t.date)) continue;
        const ids = t.teacherId ? [t.teacherId] : (after.teachers ?? []).map((x) => x.id);
        for (const teacherId of ids) pairs.set(`${teacherId}|${t.date}`, { teacherId, date: t.date });
    }
    /** @type {MessageSave[]} */
    const out = timeOffDrafts(before, after, change);
    // MSG-49: a message the admin wrote is never Kvell's to change, nor counted as one sent about a change.
    // MSG-501: a note about who is in their room is its own message, apart from the one about their own day;
    // and one about time off (MSG-66) is about the request, not the day.
    const messages = (after.messages ?? []).filter((m) => m.kind !== 'written' && m.kind !== 'room' && m.kind !== 'timeOff');
    for (const { teacherId, date } of [...pairs.values()].sort((a, b) => (a.date + a.teacherId).localeCompare(b.date + b.teacherId))) {
        const teacher = (after.teachers ?? []).find((t) => t.id === teacherId);
        if (!teacher) continue;
        const was = dayOf(before, teacherId, date);
        const now = dayOf(after, teacherId, date);
        // An unsent message for the day (a draft, or one that failed): changed rather than added (MSG-5).
        const open = messages.find((m) => m.teacherId === teacherId && m.date === date && (m.status === 'draft' || m.status === 'failed'));
        if (sameDay(was, now)) continue;
        /** @type {About} */
        const ctx = { data: after, teacher, date };
        if (open) {
            const baseline = parseDay(open.before);
            if (sameDay(baseline, now)) {
                // Back to how it was when the message began: nothing to tell (MSG-6).
                if (open.edited) out.push(message({ id: open.id, kvellText: backText(ctx), changedSinceEdit: true }));
                else out.push(message({ id: open.id, status: 'discarded' }));
                continue;
            }
            const { subject, text } = compose(ctx, baseline, now, open.kind);
            /** @type {{ id: Id, kvellText: string, subject: string, status?: string, result?: null, changedSinceEdit?: boolean, body?: string }} */
            const record = { id: open.id, kvellText: text, subject };
            if (open.status === 'failed') Object.assign(record, { status: 'draft', result: null });
            if (open.edited) record.changedSinceEdit = true;
            else record.body = text;
            out.push(message(record));
            continue;
        }
        // MSG-61: drafting turned off starts no new message (one already waiting is still kept true, above).
        if (after.center?.draftsOff) continue;
        // After a message has gone, a further change is an update (MSG-7).
        const kind = messages.some((m) => m.teacherId === teacherId && m.date === date && m.status === 'sent') ? 'update' : 'new';
        const { subject, text } = compose(ctx, was, now, kind);
        out.push(message({
            teacherId, date, status: 'draft', kind, channel: channelFor(teacher, after.center), before: JSON.stringify(was),
            subject, body: text, kvellText: text, edited: false, changedSinceEdit: false
        }));
    }
    return [...out, ...roomDraftsFor({ before, after, change, today })];
}

// ---------- telling a room's other teachers about a cover (D198) ----------

/**
 * @typedef {{ teacherId: Id, name: string, roomId: Id, start: TimeText, end: TimeText }} Company
 *   someone else covering in one of a teacher's rooms that day, for one stretch (companyOf)
 */

/**
 * The rooms (never a special program) a teacher is placed in at any time on a day, as the plan has them.
 * @param {Records} data
 * @param {Id} teacherId
 * @param {ReturnType<typeof planDay>} plan
 * @returns {Set<Id | undefined>}
 */
function roomsOf(data, teacherId, plan) {
    const mine = plan.teachers.find((t) => t.teacherId === teacherId);
    return new Set((mine?.segments ?? []).filter((s) => s.place === 'room' && s.roomId && !isProgram(data, s.roomId)).map((s) => s.roomId));
}

/**
 * D198, MSG-501: who else is covering in the rooms a teacher is in on a date: each cover by someone
 * else in a room (never a special program) where the teacher is placed at any time that day, as the
 * plan has them, in order of time, then name. A teacher placed in no room that day (out all day, or
 * off) has none. Never why anyone is covering (D25).
 * @param {Records} data
 * @param {Id} teacherId
 * @param {DateText} date
 * @param {ReturnType<typeof planDay>} [plan] the day's plan, when already worked out
 * @param {Set<Id | undefined>} [rooms] the rooms to look in, when not the teacher's own on this plan
 * @returns {Company[]}
 */
export function companyOf(data, teacherId, date, plan = planDay(data, date), rooms = roomsOf(data, teacherId, plan)) {
    /** @type {Company[]} */
    const out = [];
    for (const other of plan.teachers) {
        if (other.teacherId === teacherId) continue;
        const name = String((data.teachers ?? []).find((t) => t.id === other.teacherId)?.name ?? '').trim();
        for (const s of other.segments) {
            if (!s.coverId || s.place !== 'room' || !s.roomId || !rooms.has(s.roomId)) continue;
            const last = out[out.length - 1];
            if (last && last.teacherId === other.teacherId && last.roomId === s.roomId && last.end === s.start) last.end = s.end;
            else out.push({ teacherId: other.teacherId, name, roomId: s.roomId, start: s.start, end: s.end });
        }
    }
    return out.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name) || a.end.localeCompare(b.end));
}

/**
 * Two lists of company are the same when each person is in the same room at the same times (a name changed is no news).
 * @type {(a: readonly Company[], b: readonly Company[]) => boolean}
 */
const sameCompany = (a, b) => JSON.stringify(a.map(({ teacherId, roomId, start, end }) => [teacherId, roomId, start, end]))
    === JSON.stringify(b.map(({ teacherId, roomId, start, end }) => [teacherId, roomId, start, end]));

/**
 * The dates a change places, moves or takes off a cover on (an Undo comes here as the covers it saved
 * or removed). Only covers tell a room (D198).
 * @param {Change | null | undefined} change
 * @param {Records} before
 * @returns {DateText[]}
 */
function coverDates(change, before) {
    if (!change) return [];
    if (change.type === 'saveRecords') return (change.changes ?? []).flatMap((c) => coverDates(c, before));
    const covers = change.type === 'addCover' || change.type === 'standIn'
        || ((change.type === 'saveRecord' || change.type === 'removeRecord') && change.kind === 'cover');
    // touchedBy reads a cover's teacher and date only; today is not used for them.
    return covers ? touchedBy(change, before, '').map((t) => t.date) : [];
}

/**
 * D198, MSG-501: with "Tell a room's other teachers about a cover" on, a cover placed, moved or taken
 * off drafts a message to each other teacher in that room that day, saying who will be there and when,
 * never why (D25). Who is covering is compared only in the rooms the teacher is in after the change, so
 * someone moved out of a room, or the one this cover places, is never told about the others there.
 * One unsent room message per teacher and date, kept true as the day changes, by any change (a special
 * day, a usual schedule), and discarded when there is nothing left to tell (as MSG-5, MSG-6); after one
 * has gone, a further change starts another. Only a cover starts one; turned off, or with drafting off
 * (MSG-61), none starts.
 * @param {{ before: Records, after: Records, change?: Change | null, today: DateText }} around
 * @returns {MessageSave[]}
 */
function roomDraftsFor({ before, after, change, today }) {
    /** @type {(d: DateText | null | undefined) => boolean} */
    const told = (d) => Boolean(d) && /** @type {DateText} */ (d) >= today && isHeld(before.range, /** @type {DateText} */ (d)) && isHeld(after.range, /** @type {DateText} */ (d));
    const notes = (after.messages ?? []).filter((m) => m.kind === 'room');
    /** @type {(m: { status?: string | null }) => boolean} */
    const unsent = (m) => m.status === 'draft' || m.status === 'failed';
    /** @type {Map<string, { teacherId: Id, date: DateText }>} */
    const pairs = new Map();
    const coverDays = new Set(coverDates(change, before).filter(told));
    for (const date of coverDays) for (const t of after.teachers ?? []) pairs.set(`${date}|${t.id}`, { teacherId: t.id, date });
    // A room message waiting is kept true whatever changed its day.
    for (const m of notes) if (unsent(m) && m.teacherId && told(m.date)) pairs.set(`${m.date}|${m.teacherId}`, { teacherId: m.teacherId, date: /** @type {DateText} */ (m.date) });
    /** @type {Map<DateText, [ReturnType<typeof planDay>, ReturnType<typeof planDay>]>} */
    const plans = new Map();
    /** @type {MessageSave[]} */
    const out = [];
    for (const [, { teacherId, date }] of [...pairs].sort(([a], [b]) => a.localeCompare(b))) {
        const teacher = (after.teachers ?? []).find((t) => t.id === teacherId);
        if (!teacher) continue;
        if (!plans.has(date)) plans.set(date, [planDay(before, date), planDay(after, date)]);
        const [planBefore, planAfter] = /** @type {[ReturnType<typeof planDay>, ReturnType<typeof planDay>]} */ (plans.get(date));
        // Nothing about who is around them changed: nothing to tell or keep true.
        if (sameCompany(companyOf(before, teacherId, date, planBefore), companyOf(after, teacherId, date, planAfter))) continue;
        const rooms = roomsOf(after, teacherId, planAfter);
        const now = companyOf(after, teacherId, date, planAfter, rooms);
        const was = companyOf(before, teacherId, date, planBefore, rooms);
        /** @type {About} */
        const ctx = { data: after, teacher, date };
        const open = notes.find((m) => m.teacherId === teacherId && m.date === date && unsent(m));
        if (open) {
            // As it began for rooms they were already in; as just before for a room they just entered, so
            // the one a cover places isn't told about those already there.
            const roomsBefore = roomsOf(before, teacherId, planBefore);
            const stored = /** @type {Company[]} */ (/** @type {unknown} */ (parseDay(open.before)));
            /** @type {(list: Company[]) => Company[]} */
            const sorted = (list) => list.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name) || a.end.localeCompare(b.end));
            const entered = was.filter((c) => !roomsBefore.has(c.roomId));
            const baseline = sorted([...stored.filter((c) => rooms.has(c.roomId) && roomsBefore.has(c.roomId)), ...entered]);
            // A room just entered is kept as it was then, so a later change doesn't tell them about those already there.
            const newRooms = [...rooms].some((r) => !roomsBefore.has(r));
            const keptBefore = newRooms ? JSON.stringify(sorted([...stored.filter((c) => roomsBefore.has(c.roomId) || !rooms.has(c.roomId)), ...entered])) : null;
            if (sameCompany(baseline, now)) {
                if (open.edited) out.push(message({ id: open.id, kvellText: roomBackText(ctx), changedSinceEdit: true }));
                else out.push(message({ id: open.id, status: 'discarded' }));
                continue;
            }
            const { subject, text } = composeRoom(ctx, baseline, now);
            /** @type {{ id: Id, kvellText: string, subject: string, status?: string, result?: null, changedSinceEdit?: boolean, body?: string, before?: string }} */
            const record = { id: open.id, kvellText: text, subject };
            if (keptBefore) record.before = keptBefore;
            if (open.status === 'failed') Object.assign(record, { status: 'draft', result: null });
            if (open.edited) record.changedSinceEdit = true;
            else record.body = text;
            out.push(message(record));
            continue;
        }
        // Only a cover starts one (D198).
        if (!coverDays.has(date) || !after.center?.tellRoom || after.center?.draftsOff || sameCompany(was, now)) continue;
        const { subject, text } = composeRoom(ctx, was, now);
        out.push(message({
            teacherId, date, status: 'draft', kind: 'room', channel: channelFor(teacher, after.center), before: JSON.stringify(was),
            subject, body: text, kvellText: text, edited: false, changedSinceEdit: false
        }));
    }
    return out;
}

/**
 * An edited room message whose room is back to how it was: what Kvell would now say (MSG-501, as MSG-6).
 * @param {About} about
 * @returns {string}
 */
function roomBackText({ data, teacher, date }) {
    return fill("Hi {First name},\n\nWho's in your room on {Day} is back to how it was. Nothing has changed after all.\n\nThank you,\n{Center}", standardValues(data, teacher, date));
}

/**
 * MSG-501: a room message's text: one line for each person whose time in one of the teacher's rooms
 * changed, "Sam Example will be in Room 3 from 9:00 to 11:00 AM." (their times now), or, when they are
 * no longer there, "Sam Example won't be in Room 3 from 9:00 to 11:00 AM.". Never why (D25).
 * @param {About} about
 * @param {readonly Company[]} was
 * @param {readonly Company[]} now
 * @returns {{ subject: string, text: string }}
 */
export function composeRoom({ data, teacher, date }, was, now) {
    /** @type {(list: readonly Company[]) => Map<string, Company[]>} */
    const byPerson = (list) => {
        const map = new Map();
        for (const c of list) map.set(`${c.teacherId}|${c.roomId}`, [...(map.get(`${c.teacherId}|${c.roomId}`) ?? []), c]);
        return map;
    };
    const before = byPerson(was);
    const after = byPerson(now);
    /** @type {{ start: string, line: string }[]} */
    const lines = [];
    for (const key of new Set([...after.keys(), ...before.keys()])) {
        const then = before.get(key) ?? [];
        const there = after.get(key) ?? [];
        if (sameCompany(then, there)) continue;
        const shown = there.length ? there : then;
        const first = shown[0];
        const name = String((data.teachers ?? []).find((t) => t.id === first.teacherId)?.name ?? '').trim() || first.name || aWord('teacher', data.words);
        const span = shown.map((c) => fromTo(c.start, c.end)).join(' and ');
        lines.push({ start: first.start, line: `${name} ${there.length ? 'will' : "won't"} be in ${roomName(data, first.roomId)} ${span}.` });
    }
    const values = {
        ...standardValues(data, teacher, date),
        [FIELDS.company]: lines.sort((a, b) => a.start.localeCompare(b.start)).map((l) => l.line).join('\n')
    };
    const wording = wordingFor(data, 'room');
    return { subject: oneLine(fillLine(wording.subject, values)), text: fill(wording.body, values) };
}

/**
 * "from 9:00 to 11:00 AM", or "from 11:00 AM to 1:00 PM" across noon.
 * @param {unknown} start
 * @param {unknown} end
 * @returns {string}
 */
function fromTo(start, end) {
    const a = clock(start);
    const b = clock(end);
    const same = a.slice(-2) === b.slice(-2);
    return `from ${same ? a.slice(0, -3) : a} to ${b}`;
}

/** A request's statuses that are a decision the teacher may be told of (MSG-66). */
const DECIDED = ['accepted', 'notApproved'];

/**
 * MSG-66 (D199): with the center's "Telling the teacher" on, a request this change accepted or marked not
 * approved, as the records after it say, drafts one message to its teacher, dated its first day: "Your time
 * off on Wed, Dec 9 is approved." Its dates, and its times for part of a day; not approved adds "Please talk
 * to {Center contact}." Only a request whose teacher is known, and only once: one already decided drafts
 * nothing, nor does a decision refused. A decision taken back (Undo) sets aside the unsent message it drafted.
 * It waits in To send (D30); later changes to the day never touch it, as with one the admin wrote.
 * @param {Records} before
 * @param {Records} after
 * @param {Change | null | undefined} change
 * @returns {MessageSave[]}
 */
export function timeOffDrafts(before, after, change) {
    if (!change) return [];
    const saves = change.type === 'saveRecords' ? change.changes ?? [] : [change];
    /** @type {MessageSave[]} */
    const out = [];
    for (const c of saves) {
        if (c.type !== 'saveRecord' || c.kind !== 'request') continue;
        const id = c.record?.id;
        const was = (before.requests ?? []).find((r) => r.id === id);
        const now = (after.requests ?? []).find((r) => r.id === id);
        if (!was || !now) continue;
        const decidedBefore = DECIDED.includes(/** @type {string} */ (was.status));
        const decidedNow = DECIDED.includes(/** @type {string} */ (now.status));
        if (decidedBefore && !decidedNow) {
            // Taken back: its unsent message goes (kept, as every message set aside is, MSG-6).
            for (const m of after.messages ?? []) {
                if (m.kind === 'timeOff' && m.teacherId === was.teacherId && m.date === was.startDate && (m.status === 'draft' || m.status === 'failed')) out.push(message({ id: m.id, status: 'discarded' }));
            }
            continue;
        }
        if (decidedBefore || !decidedNow || now.status !== c.record?.status || !after.center?.tellTeacher) continue;
        const teacher = (after.teachers ?? []).find((t) => t.id === now.teacherId);
        if (!teacher || !now.startDate) continue;
        const kind = now.status === 'accepted' ? 'approved' : 'notApproved';
        const values = {
            ...standardValues(after, teacher, now.startDate),
            [FIELDS.dates]: `${datesText(now.startDate, now.endDate)}${now.start || now.end ? `, ${timesText(now.start, now.end)}` : ''}`,
            [FIELDS.contact]: String(after.center?.centerContact ?? '').trim() || 'the office'
        };
        const wording = wordingFor(after, kind);
        const text = fill(wording.body, values);
        out.push(message({
            teacherId: teacher.id, date: now.startDate, status: 'draft', kind: 'timeOff', channel: channelFor(teacher, after.center), before: '[]',
            subject: oneLine(fillLine(wording.subject, values)), body: text, kvellText: text, edited: false, changedSinceEdit: false
        }));
    }
    return out;
}

/**
 * @param {Record<string, unknown>} record
 * @returns {MessageSave}
 */
function message(record) {
    return { kind: 'message', record };
}

/**
 * A message's kept "before" day, from its stored text; [] when missing or unreadable.
 * @param {unknown} value
 * @returns {DayStretch[]}
 */
export function parseDay(value) {
    if (Array.isArray(value)) return value;
    try {
        // A day kept as anything but text fails to parse here, and reads as none.
        const parsed = JSON.parse(/** @type {string} */ (value ?? '[]'));
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/**
 * MSG-8: the message, plain and short, in the center's words: a greeting with the first name, the
 * date, what changed, where they are now with times, and the center's name. No absence reason
 * (D25); a teacher absent part of the day is told only that they are marked absent for those times.
 * @param {About} about
 * @param {DayStretch[]} was
 * @param {DayStretch[]} now
 * @param {string} [kind]
 * @returns {{ subject: string, text: string }}
 */
export function compose({ data, teacher, date }, was, now, kind = 'new') {
    const plan = planDay(data, date);
    // MSG-54: time in an absent teacher's place that was free before is said once, by whose place it is.
    const standIns = (data?.covers ?? []).filter((c) => c.teacherId === teacher.id && c.date === date && c.standsInFor);
    /** @type {(c: Changed) => boolean | undefined} */
    const saidByStandIn = (c) => c.now?.place === 'room' && c.now.covering && c.was.every((w) => !w || w.place === 'onShift')
        // Past c.now?.place === 'room' just before, so c.now is there.
        && standIns.some((s) => (s.programId ?? s.roomId) === /** @type {DayStretch} */ (c.now).roomId && toMinutes(s.start) <= toMinutes(c.start) && toMinutes(c.end) <= toMinutes(s.end));
    const changed = changes(was, now).filter((c) => !saidByStandIn(c)).map((c) => {
        // Never "instead of not on the plan": time newly on the plan says so after it.
        // A time that changed while off the plan before is on it now.
        if (c.was.every((w) => !w)) return `${times(c)}: now ${placeText(/** @type {DayStretch} */ (c.now), data, true)} (you weren't on the plan then)`;
        const after = c.now ? placeText(c.now, data, true) : 'off the plan';
        const before = [...new Set(c.was.map((w) => (w ? placeText(w, data, true) : 'off the plan')))];
        return `${times(c)}: now ${after}, instead of ${listed(before)}`;
    });
    // MSG-36: on a closed day with a special program running, where they are in it is still told.
    const status = dayStatus(plan);
    /** @type {string} */
    let where;
    if (status === 'closed' || (status === 'programsOnly' && !now.length)) where = `The ${word('center', data?.words)} is closed that day.`;
    else if (!now.length) where = `You aren't on the plan that day.`;
    else where = ['Where you are that day:', ...now.map((s) => `- ${times(s)}: ${placeText(s, data, false)}`)].join('\n');
    // MSG-44: the center's own wording for this kind, or Kvell's, with its fill-in fields filled.
    // MSG-54 (D163): a stand-in is told whose place they take, first: "You're in for Ana Example that day: Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM."
    const standing = standInWords(data, teacher.id, date);
    const changedText = changed.length ? ['What changed:', ...changed.map((l) => `- ${l}`)].join('\n') : '';
    const values = {
        ...standardValues(data, teacher, date),
        [FIELDS.changes]: [standing, changedText].filter(Boolean).join('\n\n'),
        [FIELDS.where]: where
    };
    const wording = wordingFor(data, kind === 'update' ? 'update' : 'change');
    return { subject: oneLine(fillLine(wording.subject, values)), text: fill(wording.body, values) };
}

/**
 * MSG-54 (D163): what a stand-in is told about the absent teacher whose place they take that day, one
 * sentence per teacher stood in for: "You're in for Ana Example that day: Pre-K 1, 7:30 AM to 12:00 PM
 * and 12:30 PM to 5:30 PM." Each place once, its times in order; the message says the date once, above
 * it. Never why the teacher is away (D25). '' when they stand in for nobody that day.
 * @param {Records | null | undefined} data
 * @param {Id} teacherId
 * @param {DateText} date
 * @returns {string}
 */
export function standInWords(data, teacherId, date) {
    const mine = (data?.covers ?? []).filter((c) => c.teacherId === teacherId && c.date === date && c.standsInFor);
    const forWhom = [...new Set(mine.map((c) => c.standsInFor))];
    return forWhom.map((absentId) => {
        const name = String((data?.teachers ?? []).find((t) => t.id === absentId)?.name ?? '').trim() || word('teacher', data?.words);
        /** @type {Map<Id | null | undefined, string[]>} */
        const places = new Map();
        for (const c of mine.filter((x) => x.standsInFor === absentId).sort((a, b) => String(a.start).localeCompare(String(b.start)))) {
            const placeId = c.programId ?? c.roomId;
            places.set(placeId, [...(places.get(placeId) ?? []), times(c)]);
        }
        // Reached only with covers from the records, so they are there.
        const where = [...places].map(([placeId, list]) => `${roomName(/** @type {Records} */ (data), placeId)}, ${listed(list)}`).join('; ');
        return `You're in for ${name} that day: ${where}.`;
    }).join('\n');
}

/**
 * An edited message whose day went back to how it was: what Kvell would now say (MSG-6), in the center's wording (MSG-44).
 * @param {About} about
 * @returns {string}
 */
function backText({ data, teacher, date }) {
    return fill(wordingFor(data, 'back').body, standardValues(data, teacher, date));
}

// ---------- wording with fill-in fields (D116) ----------

/** The fill-in fields Kvell knows, by the words shown on their chips and written in a text: "{First name}". */
export const FIELDS = Object.freeze({
    firstName: 'First name',
    day: 'Day',
    changes: 'What changed',
    where: 'Where they are',
    center: 'Center',
    company: 'Covers in their room',
    dates: 'Dates',
    contact: 'Center contact'
});

/**
 * Kvell's own drafts, each kind a wording a center can change (MSG-44): a change, a change after one was sent,
 * a day back to how it was, a cover in their room, and time off approved or not approved (MSG-66).
 */
export const WORDING_KINDS = Object.freeze(['change', 'update', 'back', 'room', 'approved', 'notApproved']);

/** The fill-in fields each kind of wording can use; a center's own message (`own`) adds the fields it defines (MSG-46). */
export const KIND_FIELDS = Object.freeze({
    change: [FIELDS.firstName, FIELDS.day, FIELDS.changes, FIELDS.where, FIELDS.center],
    update: [FIELDS.firstName, FIELDS.day, FIELDS.changes, FIELDS.where, FIELDS.center],
    back: [FIELDS.firstName, FIELDS.day, FIELDS.center],
    room: [FIELDS.firstName, FIELDS.day, FIELDS.company, FIELDS.center],
    approved: [FIELDS.firstName, FIELDS.dates, FIELDS.center],
    notApproved: [FIELDS.firstName, FIELDS.dates, FIELDS.contact, FIELDS.center],
    own: [FIELDS.firstName, FIELDS.day, FIELDS.center]
});

/** Kvell's own wording for each kind (MSG-8): what a draft starts from until the center changes it, and after "Use Kvell's wording". */
export const KVELL_WORDING = Object.freeze({
    change: Object.freeze({
        subject: 'A change to your day on {Day}',
        body: "Hi {First name},\n\nThere's a change to your day on {Day}.\n\n{What changed}\n\n{Where they are}\n\nThank you,\n{Center}"
    }),
    update: Object.freeze({
        subject: 'Update: your day on {Day}',
        body: 'Hi {First name},\n\nAnother change to your day on {Day}.\n\n{What changed}\n\n{Where they are}\n\nThank you,\n{Center}'
    }),
    // A day back to how it was changes only an edited message's "Kvell's text", never its subject (MSG-6).
    back: Object.freeze({
        subject: '',
        body: 'Hi {First name},\n\nYour day on {Day} is back to how it was. Nothing has changed after all.\n\nThank you,\n{Center}'
    }),
    // D198, MSG-501: who is coming into their room, never why (D25).
    room: Object.freeze({
        subject: "Who's in your room on {Day}",
        body: "Hi {First name},\n\nThere's a change to who's in your room on {Day}.\n\n{Covers in their room}\n\nThank you,\n{Center}"
    }),
    // MSG-66 (D199): told when the center turns on "Telling the teacher".
    approved: Object.freeze({
        subject: 'Your time off on {Dates}',
        body: 'Hi {First name},\n\nYour time off on {Dates} is approved.\n\nThank you,\n{Center}'
    }),
    notApproved: Object.freeze({
        subject: 'Your time off on {Dates}',
        body: "Hi {First name},\n\nYour time off on {Dates} can't be approved. Please talk to {Center contact}.\n\nThank you,\n{Center}"
    })
});

/** The most fill-in fields a center's own message may define, and the longest name of one. */
export const MAX_OWN_FIELDS = 10;
export const FIELD_MAX = 40;

const TOKEN = /\{([^{}\n]{1,60})\}/g;
/** @type {(label: unknown) => string} */
const keyOf = (label) => String(label ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The fill-in fields a text uses, as written and in order, each once: "Hi {First name}" gives ["First name"].
 * @param {unknown} text
 * @returns {string[]}
 */
export function fieldsIn(text) {
    /** @type {Map<string, string>} */
    const seen = new Map();
    for (const m of String(text ?? '').matchAll(TOKEN)) {
        const label = m[1].trim().replace(/\s+/g, ' ');
        if (label && !seen.has(keyOf(label))) seen.set(keyOf(label), label);
    }
    return [...seen.values()];
}

/**
 * Whether `label` is one of `fields` (case and spacing aside).
 * @param {unknown} label
 * @param {readonly string[] | null | undefined} fields
 * @returns {boolean}
 */
export function isField(label, fields) {
    return (fields ?? []).some((f) => keyOf(f) === keyOf(label));
}

/**
 * The center's wording for a kind of Kvell's draft, or Kvell's own (MSG-44, MSG-45): { id?, subject, body, own }. The first by id wins.
 * @param {Records | null | undefined} data
 * @param {string} kind
 * @returns {Wording}
 */
export function wordingFor(data, kind) {
    const mine = (data?.messageTemplates ?? [])
        .filter((t) => t.kind === kind && String(t.body ?? '').trim())
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
    // Asked only for a kind of Kvell's drafts: change, update, back, room, approved or notApproved.
    const kvell = /** @type {Record<string, { subject: string, body: string }>} */ (KVELL_WORDING)[kind];
    if (!mine) return { subject: kvell.subject, body: kvell.body, own: false };
    return { id: mine.id, subject: kind === 'back' ? '' : String(mine.subject ?? '').trim() || kvell.subject, body: /** @type {string} */ (mine.body), own: true }; // kept only with its text, above
}

/**
 * The center's own ready-made messages (MSG-46), by name.
 * @param {Records | null | undefined} data
 * @returns {MessageTemplate[]}
 */
export function ownMessages(data) {
    return (data?.messageTemplates ?? []).filter((t) => t.kind === 'own').sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')) || String(a.id).localeCompare(String(b.id)));
}

/**
 * First name, the day and the center: the fields every message knows (MSG-44, MSG-48). The day is blank without a date.
 * @param {Records | null | undefined} data
 * @param {{ name?: string } | null | undefined} teacher
 * @param {DateText | null | undefined} date
 * @returns {Record<string, string>}
 */
export function standardValues(data, teacher, date) {
    const first = String(teacher?.name ?? '').trim().split(/\s+/)[0] || word('teacher', data?.words);
    return {
        [FIELDS.firstName]: first,
        [FIELDS.day]: date ? longDate(date) : '',
        [FIELDS.center]: String(data?.center?.name ?? '').trim() || 'Kvell'
    };
}

/**
 * MSG-44: a text with its fill-in fields filled from `values` (by label, case and spacing aside). A
 * field with no value is left as written ("{Mood}"), so the admin sees it before sending (D30); a field
 * alone on its line whose value is blank takes its line out, with one blank line next to it, so an empty
 * "{What changed}" leaves no gap.
 * @param {unknown} text
 * @param {Record<string, unknown>} [values]
 * @returns {string}
 */
export function fill(text, values = {}) {
    const known = new Map(Object.entries(values).map(([k, v]) => [keyOf(k), v === null || v === undefined ? '' : String(v)]));
    const lines = String(text ?? '').split('\n');
    /** @type {string[]} */
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const only = /^\s*\{([^{}\n]{1,60})\}\s*$/.exec(lines[i]);
        if (only && known.has(keyOf(only[1])) && known.get(keyOf(only[1])) === '') {
            // Its line goes, and with it one of the blank lines around it.
            if (out.length && out[out.length - 1].trim() === '' && (lines[i + 1] ?? '').trim() === '') i++;
            continue;
        }
        out.push(fillLine(lines[i], values, known));
    }
    return out.join('\n');
}

/**
 * One line (a subject) filled; a field with no value is left as written.
 * @param {unknown} text
 * @param {Record<string, unknown>} [values]
 * @param {Map<string, string>} [known]
 * @returns {string}
 */
export function fillLine(text, values = {}, known) {
    const map = known ?? new Map(Object.entries(values).map(([k, v]) => [keyOf(k), v === null || v === undefined ? '' : String(v)]));
    // Read once has() has said it is there.
    return String(text ?? '').replace(TOKEN, (whole, label) => (map.has(keyOf(label)) ? /** @type {string} */ (map.get(keyOf(label))) : whole));
}

/**
 * MSG-44, MSG-46, MSG-47: what is wrong with a wording before it is saved, in words, by field:
 * { name?, subject?, body?, fields? }. `kind`: a kind of Kvell's draft, or 'own' for a center's
 * message, which needs a name not taken by another (`others`, the other messages' names) and may
 * define its own fill-in fields (`draft.fields`, one per line).
 * @param {WordingDraft} draft
 * @param {{ kind?: string, words?: CenterWords, others?: readonly string[] }} [about]
 * @returns {{ name?: string, subject?: string, body?: string, fields?: string }}
 */
export function checkWording(draft, { kind, words, others = [] } = {}) {
    /** @type {{ name?: string, subject?: string, body?: string, fields?: string }} */
    const errors = {};
    const own = kind === 'own';
    const defined = own ? ownFields(draft.fields) : [];
    // A kind Kvell doesn't know (or none) finds no fields, and takes a center's own message's.
    const allowed = [.../** @type {Record<string, readonly string[]>} */ (KIND_FIELDS)[/** @type {string} */ (kind)] ?? KIND_FIELDS.own, ...defined];
    const message = word('message', words);
    if (own) {
        const name = String(draft.name ?? '').trim();
        if (!name) errors.name = `Give the ${message} a name.`;
        else if (lengthOf(name) > 80) errors.name = 'Use 80 characters or fewer.';
        else if (others.some((o) => keyOf(o) === keyOf(name))) errors.name = `There's already a ${message} called ${name}.`;
        const problem = fieldsProblem(draft.fields);
        if (problem) errors.fields = problem;
    }
    const subject = String(draft.subject ?? '');
    if (lengthOf(subject) > 255) errors.subject = 'Use 255 characters or fewer.';
    /** @type {(text: string) => string[]} */
    const strange = (text) => fieldsIn(text).filter((f) => !isField(f, allowed));
    // MSG-44: a subject is one line: {What changed} and {Where they are} fill several, so they stay in the text.
    const long = fieldsIn(subject).filter((f) => isField(f, LONG_FIELDS));
    if (!errors.subject && kind !== 'back' && long.length) errors.subject = longWords(long);
    if (!errors.subject && kind !== 'back' && strange(subject).length) errors.subject = strangeWords(strange(subject), own);
    const body = String(draft.body ?? '');
    if (!body.trim()) errors.body = own ? `Write the ${message}.` : "The text can't be empty.";
    else if (body.length > 32000) errors.body = 'Keep the text shorter.';
    else if (strange(body).length) errors.body = strangeWords(strange(body), own);
    return errors;
}

/** The fields that fill several lines: Kvell's own, for its drafts about a change, never in a subject or a written message. */
const LONG_FIELDS = [FIELDS.changes, FIELDS.where, FIELDS.company];

/** The longest subject Salesforce keeps (Subject__c), and the longest text (Body__c). */
export const SUBJECT_MAX = 255;
const FILL_MAX = 200; // what one fill-in box takes in Write a message (SHOW-178)
export const TEXT_MAX = 32768;

/**
 * @param {string[]} list
 * @returns {string}
 */
function longWords(list) {
    const named = list.map((f) => `{${f}}`).join(' and ');
    return list.length === 1 ? `${named} is too long for a subject. Please use it in the text.` : `${named} are too long for a subject. Please use them in the text.`;
}

/**
 * MSG-44: a filled subject on one line, cut to what Salesforce keeps, so one long subject never stops a batch of drafts.
 * @param {unknown} text
 * @param {number} [max]
 * @returns {string}
 */
export function oneLine(text, max = SUBJECT_MAX) {
    const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
    return lengthOf(flat) > max ? `${clip(flat, max - 1).trimEnd()}…` : flat;
}

/**
 * @param {string[]} list
 * @param {boolean} own
 * @returns {string}
 */
function strangeWords(list, own) {
    const named = list.map((f) => `{${f}}`).join(' and ');
    const one = list.length === 1;
    const fix = own ? 'Add it to the fill-in fields below, or change it.' : 'Use the fill-in fields above the box.';
    return `${named} ${one ? "isn't a fill-in field" : "aren't fill-in fields"}. ${fix}`;
}

/**
 * A center's own fill-in fields, from their text (one per line), each once, blanks left out.
 * @param {unknown} text
 * @returns {string[]}
 */
export function ownFields(text) {
    /** @type {string[]} */
    const out = [];
    for (const raw of (Array.isArray(text) ? text : String(text ?? '').split('\n'))) {
        const label = String(raw).trim().replace(/\s+/g, ' ');
        if (label && !out.some((f) => keyOf(f) === keyOf(label))) out.push(label);
    }
    return out;
}

/**
 * What is wrong with a center's own fill-in fields (MSG-46), or ''.
 * @param {unknown} text
 * @returns {string}
 */
export function fieldsProblem(text) {
    const list = ownFields(text);
    if (list.length > MAX_OWN_FIELDS) return `Up to ${MAX_OWN_FIELDS} fill-in fields.`;
    const long = list.find((f) => lengthOf(f) > FIELD_MAX);
    if (long) return `Use ${FIELD_MAX} characters or fewer in each fill-in field.`;
    const braces = list.find((f) => /[{}]/.test(f));
    if (braces) return `Write a field's name without { and }: ${braces.replace(/[{}]/g, '')}.`;
    const taken = list.find((f) => isField(f, KIND_FIELDS.own));
    if (taken) return `${taken} is already a fill-in field.`;
    // MSG-46: Kvell's own fields for its drafts about a change are never a ready-made message's.
    const kvells = list.find((f) => isField(f, LONG_FIELDS));
    if (kvells) return `${kvells} is already in use. Choose another name.`;
    return '';
}

/**
 * MSG-48: the teachers working in a room, active ones only. With a day chosen, those whose usual
 * schedule places them there that day (R1: its weekday and effective dates, as the plan reads it);
 * with none, those with a block in that room in effect on `today`, any weekday.
 * @param {Records} data
 * @param {Id} roomId
 * @param {{ day?: DateText | null, today?: DateText | null }} [when]
 * @returns {Id[]}
 */
export function teachersInRoom(data, roomId, { day, today } = {}) {
    const ids = day
        ? new Set(usualRoomBlocks(data, day).filter((b) => b.roomId === roomId).map((b) => b.teacherId))
        : new Set((data?.usualBlocks ?? [])
            .filter((b) => b.kind === 'room' && b.roomId === roomId && (!today || ((!b.effectiveFrom || b.effectiveFrom <= today) && (!b.effectiveUntil || b.effectiveUntil >= today))))
            .map((b) => b.teacherId));
    // R5: active on the day chosen, else today (D153).
    return (data?.teachers ?? []).filter((t) => ids.has(t.id) && choosable(t, day || today)).map((t) => t.id);
}

/**
 * MSG-48, MSG-49: what stops messages being written, by field: { teachers?, day?, subject?, body?,
 * ['field:<label>']? }. Every fill-in field the text uses beyond first name, the day and the center
 * is a box in the form and must be filled; the day must be chosen when the text uses it.
 * @param {Writing} writing
 * @param {CenterWords} [words]
 * @returns {Record<string, string>}
 */
export function checkWriting({ subject, body, teacherIds, date, values = {} }, words) {
    /** @type {WritingErrors} */
    const errors = {};
    if (!(teacherIds ?? []).length) errors.teachers = `Choose at least one ${word('teacher', words)}.`;
    // MSG-49: an email needs a subject, and a written message's is never Kvell's "A change to your day".
    if (!String(subject ?? '').trim()) errors.subject = 'Write a subject.';
    else if (lengthOf(subject) > SUBJECT_MAX) errors.subject = 'Use 255 characters or fewer.';
    const used = fieldsIn(`${subject ?? ''}\n${body ?? ''}`);
    // MSG-49: Kvell's own fields for its drafts about a change have nothing to fill in a written message.
    const kvells = used.filter((f) => isField(f, LONG_FIELDS));
    if (!String(body ?? '').trim()) errors.body = `Write the ${word('message', words)}.`;
    else if (kvells.length) errors.body = `${kvells.map((f) => `{${f}}`).join(' and ')} can't be used here. Please remove ${kvells.length === 1 ? 'it' : 'them'}.`;
    if (isField(FIELDS.day, used) && !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) errors.day = 'Choose the day.';
    for (const f of formFields(subject, body)) {
        if (!String(values[f] ?? '').trim()) errors[`field:${f}`] = `Fill in ${f}.`;
        else if (lengthOf(values[f]) > FILL_MAX) errors[`field:${f}`] = `Use ${FILL_MAX} characters or fewer.`;
    }
    // Only the fields set are there, each with its words.
    return /** @type {Record<string, string>} */ (errors);
}

/**
 * The boxes Write a message's form shows: every fill-in field the text uses beyond first name, the day and the center (MSG-48).
 * @param {unknown} subject
 * @param {unknown} body
 * @returns {string[]}
 */
export function formFields(subject, body) {
    return fieldsIn(`${subject ?? ''}\n${body ?? ''}`).filter((f) => !isField(f, KIND_FIELDS.own) && !isField(f, LONG_FIELDS));
}

/**
 * MSG-49: one draft per teacher chosen, the text filled for each (their first name, the day, the
 * center and the form's values), by the teacher's channel (MSG-4); kind "written", about the day
 * chosen or none. Nothing is sent (D30): they wait in To send as Kvell's drafts do.
 * @param {Writing & { data: Records | null | undefined }} writing
 * @returns {WrittenDraft[]}
 */
export function writeMessages({ data, subject, body, teacherIds, date, values = {} }) {
    /** @type {WrittenDraft[]} */
    const out = [];
    for (const id of teacherIds ?? []) {
        const teacher = (data?.teachers ?? []).find((t) => t.id === id);
        if (!teacher) continue;
        const filled = { ...values, ...standardValues(data, teacher, date) };
        const text = fill(body, filled).trim();
        out.push({
            teacherId: id, date: date || null, status: 'draft', kind: 'written', channel: channelFor(teacher, data?.center),
            subject: fillLine(subject, filled).replace(/\s+/g, ' ').trim(), body: text, kvellText: text, edited: false, changedSinceEdit: false
        });
    }
    return out;
}

/**
 * MSG-49: what stops the drafts once filled for each teacher (a value can make one longer than
 * Salesforce keeps): { subject?, body? } in words naming the teacher, or {} when every one fits.
 * @param {readonly { teacherId?: unknown, subject?: unknown, body: string }[]} records
 * @param {Records | null | undefined} data
 * @param {CenterWords} [words]
 * @returns {{ subject?: string, body?: string }}
 */
export function checkWritten(records, data, words) {
    /** @type {{ subject?: string, body?: string }} */
    const errors = {};
    /** @type {(r: { teacherId?: unknown }) => string} */
    const name = (r) => String((data?.teachers ?? []).find((t) => t.id === r.teacherId)?.name ?? '').trim() || `one ${word('teacher', words)}`;
    const longSubject = records.find((r) => lengthOf(r.subject) > SUBJECT_MAX);
    if (longSubject) errors.subject = `The subject is too long for ${name(longSubject)}. Please shorten it.`;
    const longText = records.find((r) => r.body.length > TEXT_MAX);
    if (longText) errors.body = `The ${word('message', words)} is too long for ${name(longText)}. Please shorten it.`;
    return errors;
}

const STEP = 5;

/**
 * The times where the day changed, minute by minute (in 5-minute steps): each stretch where the
 * teacher is now somewhere else, grouped by where they are now, with where they were.
 * [{ start, end, now (a stretch or null: not on the plan), was: [stretch or null] }]
 * @param {DayStretch[]} was
 * @param {DayStretch[]} now
 * @returns {Changed[]}
 */
function changes(was, now) {
    const all = [...was, ...now];
    if (!all.length) return [];
    const from = Math.min(...all.map((s) => toMinutes(s.start)));
    const to = Math.max(...all.map((s) => toMinutes(s.end)));
    /** @type {(day: DayStretch[], m: number) => DayStretch | null} */
    const at = (day, m) => day.find((s) => toMinutes(s.start) <= m && m < toMinutes(s.end)) ?? null;
    /** @type {(a: DayStretch | null, b: DayStretch | null) => boolean} */
    const same = (a, b) => (a && b ? sameKind(a, b) : a === b);
    /** @type {{ startMinute: number, endMinute: number, now: DayStretch | null, was: (DayStretch | null)[] }[]} */
    const out = [];
    for (let m = from; m < to; m += STEP) {
        const before = at(was, m);
        const after = at(now, m);
        const last = out[out.length - 1];
        if (same(before, after)) continue;
        if (last && last.endMinute === m && same(last.now, after)) {
            last.endMinute = m + STEP;
            if (!last.was.some((w) => same(w, before))) last.was.push(before);
        } else out.push({ startMinute: m, endMinute: m + STEP, now: after, was: [before] });
    }
    return out.map((c) => ({ start: toTime(c.startMinute), end: toTime(c.endMinute), now: c.now, was: c.was }));
}

/**
 * "a", "a and b", "a, b and c".
 * @param {string[]} items
 * @returns {string}
 */
function listed(items) {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * @param {Records} data
 * @param {Id | null | undefined} roomId
 * @param {unknown} [at]
 * @returns {string}
 */
function roomName(data, roomId, at) {
    // A special program's id stands where a room's does (R27, R29): its name is said, then where it is
    // (MSG-36): "Saturday Family Gym in the Gym".
    // A missing id finds no place.
    const place = placesById(data).get(/** @type {Id} */ (roomId));
    if (place?.kind === 'room') return place.name?.trim() || `${aWord('room', data.words)} no longer listed`;
    const program = place?.kind === 'program' ? (data.programs ?? []).find((p) => p.id === roomId) : null;
    if (!program) return `${aWord('room', data.words)} no longer listed`;
    // MSG-40: where it was when the stretch was kept (`at`), so a program moved says both places.
    const where = typeof at === 'string' ? at : programPlaceText(data, program.id);
    return `${program.name?.trim() || `${aWord('program', data.words)} no longer listed`}${where ? ` ${where}` : ''}`;
}

/**
 * Where a stretch puts the teacher, in the center's words as said to a teacher (kvellWhere): "in Infants 1", "covering Twos 2", "on break".
 * @param {DayStretch} s
 * @param {Records} data
 * @param {boolean} sentence
 * @returns {string}
 */
function placeText(s, data, sentence) {
    return toTeacher(s, data.words, { name: (id) => roomName(data, id, id === s.roomId ? s.at : undefined), meeting: () => s.at ?? '' }, sentence);
}

/**
 * @param {{ start: unknown, end: unknown }} s
 * @returns {string}
 */
function times(s) {
    return `${clock(s.start)} to ${clock(s.end)}`;
}

/**
 * MSG-9: whether a message can go by email: its channel is Email, the center has Email set up and
 * the teacher has an address. Otherwise it says why, in words the admin can act on; the message
 * can still be copied.
 * @param {{ channel?: string | null }} msg
 * @param {Teacher | null | undefined} teacher
 * @param {Center | null | undefined} center
 * @param {CenterWords} [words]
 * @returns {string}
 */
export function emailProblem(msg, teacher, center, words) {
    if (msg.channel !== 'email') return '';
    const name = (teacher?.name ?? '').trim() || `This ${word('teacher', words)}`;
    if (!canSendBy('email')) return notAvailableLine(['email']);
    if (!(center?.channels ?? []).includes('email')) return "Email isn't set up yet. You can turn it on in Setup.";
    if (!teacher?.email?.trim()) return `${name} has no email address.`;
    return '';
}
