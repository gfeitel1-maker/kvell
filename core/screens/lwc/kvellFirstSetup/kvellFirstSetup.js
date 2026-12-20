// @ts-check
import { LightningElement, api } from 'lwc';
import { word, Word, aWord } from 'c/kvellWords';
import { clock, readTime, checkTimes, checkKeptTimes, timeWords, oneTimeWords } from 'c/kvellDateTime';
import { failedWords } from 'c/kvellSaveTracker';
import { activeOn } from 'c/kvellRules';
import { downloadTemplate } from 'c/kvellImport';
import { PLAIN_TIME_ZONES, canonicalTimeZone } from 'c/kvellSetup';
import { SETUP_ITEMS, STARTED, setupDoneOf, cardsOf, groupOf, needsWeek, weekOf, atCenterHours, roomsPreview, firstOpenDay } from './setupCards';
/** @import { Records, Center, Id, DateText } from 'kvell/types' */

export { setupUnfinished, allMarked, STARTED } from './setupCards';
/** @import { Answer } from 'c/kvellSaveTracker' */
/** @import { CardKey } from './setupCards' */

/**
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 * @typedef {{ name: string, openTime: string, closeTime: string, openWeekdays: number[], timeZone: string }} CenterDraft
 * @typedef {{ name: string, children: string, group: string, newName: string, newRatio: string }} RoomDraft
 * @typedef {{ group: string, newName: string, newRatio: string }} GroupDraft a room's age group being chosen
 * @typedef {{ roomId: string, days: number[], start: string, end: string }} PlaceDraft
 * @typedef {{ what: string, label: string, then?: () => void }} Sent a change sent and not answered yet
 * @typedef {{ name: string, childCount: number, displayOrder: number, active: boolean, ageGroupIds?: Id[] }} NewRoom a room to add
 * @typedef {{ name?: string, openTime?: string, closeTime?: string, openWeekdays?: string, timeZone?: string }} CenterErrors
 * @typedef {{ name?: string, children?: string, group?: string }} RoomErrors
 * @typedef {{ name: string, ratio: number, roomId?: Id, room?: NewRoom }} GroupWait an age group saved, for a room to take once the records hold it
 * @typedef {HTMLElement & { read(files: File[]): void }} ImportElement kvellImport, by its @api
 */

const NEW_GROUP = '__new';
const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ROLES = ['lead', 'assistant', 'float', 'substitute', 'admin'];
let tokens = 0;

/** The time zone this computer is in, when Kvell knows it by its full name (SETUP-174); else ''. */
function guessedZone() {
    try {
        const zone = canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
        return zone && zone.includes('/') && !zone.startsWith('Etc/') ? zone : '';
    } catch {
        return '';
    }
}

/**
 * A time typed into a time field ("HH:MM"), or '' when it isn't one.
 * @param {string} v
 * @returns {string}
 */
function timeOf(v) {
    const t = readTime(v);
    return typeof t === 'string' ? t : '';
}

/**
 * Kvell's first setup (D190; SETUP-170 to SETUP-180), in place of every screen until the center is set
 * up. A fresh Kvell opens on the box: a see-through box over a faint empty Coverage board asking for
 * the spreadsheet, with "Choose a file" (or one dropped on it), "Get the template", "Start by hand"
 * and "Open a Kvell file". Choosing fades the box away to setup: one page of four picture cards (the
 * center, rooms, teachers, usual schedules), each with a tick or how many things it misses; opening one
 * shows its list under the cards, filled in any order once the center is in. A file chosen in the box
 * is reviewed under them (the import itself), its save waiting for the center. When all four are done
 * a fifth card, Coverage, opens: it shows who is in each room first, then pressing it marks setting up
 * finished and Kvell opens on Coverage. Nothing here drafts a message (D185): the frame marks every
 * change made while setting up so (MSG-60).
 *
 * Inputs: `data`, `today`, `saved` (the answer to a change sent with a token), `locations`, `location`.
 * Events: `save` { change } (with its token); `openfile` (Setup's History, holding Back up or move, FILE-9, D262);
 * `location` { id } (another location, with several); `finished` once setting up is saved as finished.
 */
export default class KvellFirstSetup extends LightningElement {
    /** @type {DateText | undefined} */
    @api today;
    /** @type {{ id: Id, name: string }[]} */
    @api locations = [];
    /** @type {Id | undefined} */
    @api location;

    /** @type {Records | undefined} */
    source;
    /** @type {'hand' | 'file' | null} */
    started = null; // how the admin left the box
    leavingBox = false; // the box fading away over setup
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    fading; // until the box has faded
    boxFocused = false; // focus went into the box as it opened (a dialog, SETUP-170)
    /** @type {File[] | null} */
    toRead = null; // files chosen in the box, read once the import shows
    fileName = '';
    /** @type {CardKey | null | undefined} */
    openCard; // undefined: not chosen yet, so the first card missing something opens
    /** @type {CenterDraft | null} */
    centerDraft = null;
    /** @type {CenterErrors} */
    centerErrors = {};
    /** @type {RoomDraft} */
    roomDraft = { name: '', children: '', group: '', newName: '', newRatio: '' };
    /** @type {RoomErrors} */
    roomErrors = {};
    /** @type {Record<Id, GroupDraft>} */
    groupDrafts = {};
    /** @type {{ name: string, role: string }} */
    teacherDraft = { name: '', role: 'assistant' };
    teacherError = '';
    /** @type {Record<Id, PlaceDraft>} */
    placeDrafts = {};
    /** @type {Record<Id, string>} */
    placeErrors = {};
    /** @type {Record<string, Sent>} */
    sent = {};
    /** @type {GroupWait | null} */
    groupWait = null;
    status = '';
    failed = false;
    dropping = false;
    /** @type {string | null} */
    focusAfter = null;
    /** @type {Answer | undefined} */
    _saved;

    @api
    get data() {
        return this.source;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.source = value;
        if (value?.center?.id && !this.started) this.started = 'hand';
        this.takeGroup();
    }

    /** The answer to a change sent here: said in the status line, refused in Kvell's words. */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value */
    set saved(value) {
        this._saved = value;
        const sent = value?.token ? this.sent[value.token] : undefined;
        if (!sent || !value) return;
        const rest = { ...this.sent };
        delete rest[/** @type {string} */ (value.token)];
        this.sent = rest;
        if (value.ok) {
            this.failed = false;
            this.status = sent.label;
            sent.then?.();
        } else {
            this.failed = true;
            this.status = failedWords(`${sent.what} wasn't saved`, value.error);
            if (sent.what === 'The age group') this.groupWait = null;
        }
    }

    get words() {
        return this.source?.words;
    }

    get center() {
        /** @type {Center} */
        const c = this.source?.center ?? {};
        return c;
    }

    // ---------- the box (SETUP-170, SETUP-171) ----------

    get boxShown() {
        return (!this.center.id && !this.started) || this.leavingBox;
    }

    get setupShown() {
        return Boolean(this.center.id || this.started);
    }

    get boxClass() {
        return `veil${this.leavingBox ? ' leaving' : ''}`;
    }

    get dropClass() {
        return `drop${this.dropping ? ' drop_over' : ''}`;
    }

    chooseFile() {
        /** @type {HTMLInputElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('input[type="file"]'))?.click();
    }

    /** @param {{ target: HTMLInputElement }} event */
    filesChosen(event) {
        const files = [...(event.target.files ?? [])];
        event.target.value = '';
        if (files.length) this.leaveBox('file', files);
    }

    /** @param {DragEvent} event */
    dragOver(event) {
        event.preventDefault();
        this.dropping = true;
    }

    dragLeave() {
        this.dropping = false;
    }

    /** @param {DragEvent} event */
    dropped(event) {
        event.preventDefault();
        this.dropping = false;
        const files = [...(event.dataTransfer?.files ?? [])];
        if (files.length) this.leaveBox('file', files);
    }

    getTemplate() {
        downloadTemplate(this.words);
        this.status = 'The template is downloading.';
    }

    startByHand() {
        this.leaveBox('hand', null);
    }

    openKvellFile() {
        this.dispatchEvent(new CustomEvent('openfile'));
    }

    /**
     * The box fades away with setup already under it (none under reduced motion).
     * @param {'hand' | 'file'} how
     * @param {File[] | null} files
     */
    leaveBox(how, files) {
        this.started = how;
        this.toRead = files;
        this.fileName = files ? files.map((f) => f.name).join(', ') : '';
        this.openCard = 'center';
        this.status = '';
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        this.focusAfter = '[data-panel-title]';
        if (still) return;
        this.leavingBox = true;
        // The box's own fade is the shared motion; it is gone when it ends.
        this.fading = setTimeout(() => {
            this.leavingBox = false;
        }, 600);
    }

    // ---------- the top line ----------

    get centerName() {
        return this.center.name?.trim() ?? '';
    }

    get quietNote() {
        return `${Word('teachers', this.words)} won't be messaged while you set up.`;
    }

    get severalLocations() {
        return (this.locations ?? []).length > 1;
    }

    get locationChoices() {
        return (this.locations ?? []).map((l) => ({ id: l.id, name: l.name, selected: l.id === this.location }));
    }

    /** @param {{ target: { value: string } }} event */
    chooseLocation(event) {
        this.dispatchEvent(new CustomEvent('location', { detail: { id: event.target.value } }));
    }

    // ---------- the four cards (SETUP-172, SETUP-173) ----------

    get cardsNow() {
        return cardsOf(this.source, this.today);
    }

    get allDone() {
        return this.cardsNow.every((c) => c.complete);
    }

    /** The card open: the one chosen, or at first the first missing something (none once all are done). */
    get shownCard() {
        if (this.openCard !== undefined) return this.openCard;
        return this.cardsNow.find((c) => !c.complete)?.key ?? null;
    }

    get cards() {
        const centerIn = Boolean(this.center.id);
        const open = this.shownCard;
        const c = this.center;
        const days = c.openWeekdays ?? [];
        const preview = this.cardsNow;
        return preview.map((card) => {
            const missing = card.missing > 0;
            const state = card.complete ? ', done' : missing ? `, ${card.missing} missing` : '';
            return {
                ...card,
                className: `kv-card setup-card kv-focus${missing ? ' setup-card_missing' : ''}${open === card.key ? ' kv-selected' : ''}`,
                disabled: card.key !== 'center' && !centerIn,
                current: open === card.key ? 'true' : null,
                name: `${card.label}${state}. ${card.line}`,
                showTick: card.complete,
                showMissing: missing,
                isCenter: card.key === 'center',
                isRooms: card.key === 'rooms',
                isTeachers: card.key === 'teachers',
                isSchedules: card.key === 'schedules',
                // The center's picture: its open days as seven boxes, Monday first.
                week: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ key: `d${d}`, className: `pic-day${days.includes(d) ? ' pic-day_on' : ''}` })),
                // The other pictures: one mark for each, a missing one dashed, at most 24.
                marks: this.marksOf(card.key)
            };
        });
    }

    /**
     * @param {CardKey} key
     * @returns {{ key: string, className: string }[]}
     */
    marksOf(key) {
        const d = this.source ?? {};
        if (key === 'rooms') return (d.rooms ?? []).filter((r) => r.active !== false).slice(0, 24).map((r) => ({ key: r.id, className: `pic-door${groupOf(d, r) ? '' : ' pic-missing'}` }));
        if (key === 'teachers') return this.activeTeachers.slice(0, 24).map((t) => ({ key: t.id, className: 'pic-head' }));
        if (key === 'schedules') {
            const ts = this.activeTeachers.filter(needsWeek);
            const missing = ts.filter((t) => !weekOf(d, t.id, this.today).length);
            return [...missing, ...ts.filter((t) => !missing.includes(t))].slice(0, 12).map((t) => ({ key: t.id, className: `pic-line${missing.includes(t) ? ' pic-missing' : ''}` }));
        }
        return [];
    }

    /** @param {{ currentTarget: { dataset: { card: CardKey } } }} event */
    openCardPressed(event) {
        const key = event.currentTarget.dataset.card;
        this.openCard = this.shownCard === key ? null : key;
        this.status = '';
        this.failed = false;
        this.focusAfter = this.openCard ? '[data-panel-title]' : null;
    }

    get closeName() {
        return `Close ${this.panelTitle}`;
    }

    /** SHOW-180: Escape closes the open card, as its Close does (once the center is in). @param {KeyboardEvent} event */
    panelKey(event) {
        if (event.key !== 'Escape' || !this.centerName) return;
        event.stopPropagation();
        this.closeCard();
    }

    closeCard() {
        const was = this.shownCard;
        this.openCard = null;
        this.focusAfter = `[data-card="${was}"]`;
    }

    get panelShown() {
        return Boolean(this.shownCard) && (this.shownCard === 'center' || Boolean(this.center.id));
    }

    get panelTitle() {
        const key = this.shownCard;
        if (key === 'center') return `Your ${word('center', this.words)}`;
        if (key === 'rooms') return Word('rooms', this.words);
        if (key === 'teachers') return Word('teachers', this.words);
        return `${Word('usualSchedule', this.words)}s`;
    }

    get isCenterPanel() {
        return this.shownCard === 'center';
    }
    get isRoomsPanel() {
        return this.shownCard === 'rooms';
    }
    get isTeachersPanel() {
        return this.shownCard === 'teachers';
    }
    get isSchedulesPanel() {
        return this.shownCard === 'schedules';
    }

    /** Once the open card is complete, the next one missing something is one press away (SETUP-173). */
    get nextCard() {
        const now = this.cardsNow.find((c) => c.key === this.shownCard);
        if (!now?.complete || this.isCenterPanel) return null;
        const next = this.cardsNow.find((c) => !c.complete);
        return next ? { key: next.key, label: `Next: ${next.label}` } : null;
    }

    // ---------- the center (SETUP-174) ----------

    get centerForm() {
        if (!this.centerDraft) {
            const c = this.center;
            this.centerDraft = {
                name: c.name ?? '',
                openTime: c.openTime ?? '',
                closeTime: c.closeTime ?? '',
                openWeekdays: c.openWeekdays?.length ? [...c.openWeekdays] : [1, 2, 3, 4, 5],
                timeZone: c.timeZone || guessedZone()
            };
        }
        return this.centerDraft;
    }

    get centerDays() {
        const days = this.centerForm.openWeekdays;
        return [1, 2, 3, 4, 5, 6, 7].map((d) => ({ key: `cd${d}`, day: d, short: DAY_SHORT[d], name: DAY_NAMES[d], pressed: days.includes(d) ? 'true' : 'false' }));
    }

    get zoneChoices() {
        const at = this.centerForm.timeZone;
        const list = PLAIN_TIME_ZONES.map(([value, label]) => ({ value, label, selected: value === at }));
        if (at && !list.some((z) => z.selected)) list.unshift({ value: at, label: at.replace(/_/g, ' '), selected: true });
        if (!at) list.unshift({ value: '', label: 'Choose a time zone', selected: true });
        return list;
    }

    /** @param {{ target: { dataset: { field: string }, value: string } }} event */
    editCenter(event) {
        const { field } = event.target.dataset;
        this.centerDraft = { ...this.centerForm, [field]: event.target.value };
        this.centerErrors = { ...this.centerErrors, [field]: '' };
    }

    /** @param {{ currentTarget: { dataset: { day: string } } }} event */
    toggleCenterDay(event) {
        const d = Number(event.currentTarget.dataset.day);
        const days = this.centerForm.openWeekdays;
        this.centerDraft = { ...this.centerForm, openWeekdays: days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b) };
        this.centerErrors = { ...this.centerErrors, openWeekdays: '' };
    }

    get centerErrorText() {
        const n = Object.values(this.centerErrors).filter(Boolean).length;
        return n ? (n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`) : '';
    }

    saveCenter() {
        const d = this.centerForm;
        /** @type {CenterErrors} */
        const errors = {};
        const name = d.name.trim();
        const openTime = timeOf(d.openTime);
        const closeTime = timeOf(d.closeTime);
        if (!name) errors.name = `Give the ${word('center', this.words)} a name.`;
        if (!openTime) errors.openTime = 'Write when it opens.';
        else if (oneTimeWords(openTime)) errors.openTime = /** @type {string} */ (oneTimeWords(openTime));
        if (!closeTime) errors.closeTime = 'Write when it closes.';
        else if (oneTimeWords(closeTime)) errors.closeTime = /** @type {string} */ (oneTimeWords(closeTime));
        else if (openTime && checkTimes(openTime, closeTime)) errors.closeTime = 'Closing must be after opening.';
        if (!d.openWeekdays.length) errors.openWeekdays = `Choose at least one day the ${word('center', this.words)} is open.`;
        if (!d.timeZone) errors.timeZone = `Choose the ${word('center', this.words)}'s time zone.`;
        this.centerErrors = errors;
        if (Object.values(errors).some(Boolean)) {
            this.focusAfter = '.kv-error-summary';
            return;
        }
        const marked = setupDoneOf(this.source);
        const record = { name, openTime, closeTime, openWeekdays: d.openWeekdays, timeZone: d.timeZone, setupDone: [...new Set([...marked, 'center', STARTED])] };
        this.send({ type: 'saveRecord', kind: 'center', record: this.center.id ? { id: this.center.id, ...record } : record }, {
            what: `The ${word('center', this.words)}`,
            label: `${name} saved.`,
            then: () => {
                this.centerDraft = null;
                this.openCard = this.toRead || this.fileName ? null : undefined;
                this.focusAfter = this.fileName ? '[data-import-title]' : '[data-panel-title]';
            }
        });
    }

    // ---------- rooms (SETUP-175) ----------

    get groups() {
        return this.source?.ageGroups ?? [];
    }

    /**
     * The age group choices, with "New age group…" last.
     * @param {string} chosen
     */
    groupChoices(chosen) {
        const ratio = word('ratio', this.words);
        return [
            { value: '', label: `Choose ${aWord('ageGroup', this.words)}`, selected: !chosen },
            ...this.groups.map((g) => ({ value: g.id, label: `${g.name ?? ''} · ${ratio} 1 to ${g.childrenPerTeacher ?? '?'}`, selected: chosen === g.id })),
            { value: NEW_GROUP, label: `New ${word('ageGroup', this.words)}…`, selected: chosen === NEW_GROUP }
        ];
    }

    get roomRows() {
        const d = this.source ?? {};
        const rooms = (d.rooms ?? []).filter((r) => r.active !== false);
        const missing = rooms.filter((r) => !groupOf(d, r));
        const ok = rooms.filter((r) => groupOf(d, r));
        return [...missing, ...ok].map((r) => {
            const g = groupOf(d, r);
            const draft = this.groupDrafts[r.id] ?? { group: '', newName: '', newRatio: '' };
            return {
                id: r.id,
                name: r.name ?? '',
                children: `${r.childCount ?? 0} children`,
                group: g ? `${g.name ?? ''} · 1 to ${g.childrenPerTeacher ?? '?'}` : '',
                missing: !g,
                className: `kv-row kv-row_still room-row${g ? '' : ' room-row_missing'}`,
                choices: this.groupChoices(draft.group),
                isNew: draft.group === NEW_GROUP,
                newName: draft.newName,
                newRatio: draft.newRatio,
                label: `${Word('ageGroup', this.words)} for ${r.name ?? ''}`
            };
        });
    }

    get hasRooms() {
        return this.roomRows.length > 0;
    }

    get roomForm() {
        const draft = this.roomDraft;
        // With only one age group, it is chosen already (the review's simpler room, D190).
        const group = draft.group || (this.groups.length === 1 ? this.groups[0].id : '');
        return { ...draft, group, choices: this.groupChoices(group), isNew: group === NEW_GROUP };
    }

    /** @param {{ target: { dataset: { field: string }, value: string } }} event */
    editRoom(event) {
        const { field } = event.target.dataset;
        this.roomDraft = { ...this.roomForm, [field]: event.target.value };
        this.roomErrors = { ...this.roomErrors, [field]: '' };
    }

    /** @param {{ target: { dataset: { id: Id, field: string }, value: string } }} event */
    editGroupOf(event) {
        const { id, field } = event.target.dataset;
        const draft = { ...{ group: '', newName: '', newRatio: '' }, ...this.groupDrafts[id], [field]: event.target.value };
        this.groupDrafts = { ...this.groupDrafts, [id]: draft };
        // An age group chosen from the list is saved at once.
        if (field === 'group' && draft.group && draft.group !== NEW_GROUP) this.linkGroup(id, draft.group);
    }

    /**
     * @param {Id} roomId
     * @param {Id} groupId
     */
    linkGroup(roomId, groupId) {
        const room = (this.source?.rooms ?? []).find((r) => r.id === roomId);
        this.send({ type: 'saveRecord', kind: 'room', record: { id: roomId, ageGroupIds: [groupId] } }, {
            what: room?.name ?? Word('room', this.words),
            label: `${room?.name ?? ''} saved.`,
            then: () => {
                const { [roomId]: _gone, ...rest } = this.groupDrafts; // eslint-disable-line no-unused-vars
                this.groupDrafts = rest;
            }
        });
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a room's new age group, Add */
    addGroupFor(event) {
        const id = event.currentTarget.dataset.id;
        const draft = this.groupDrafts[id] ?? { group: '', newName: '', newRatio: '' };
        const group = this.newGroupOf(draft.newName, draft.newRatio);
        if (!group) {
            this.failed = true;
            this.status = `Name the ${word('ageGroup', this.words)} and how many children each teacher can have.`;
            return;
        }
        this.saveGroup(group, { roomId: id });
    }

    /**
     * A new age group typed: its name and ratio, or null when either is missing or not a number.
     * @param {string} name
     * @param {string} ratio
     * @returns {{ name: string, ratio: number } | null}
     */
    newGroupOf(name, ratio) {
        const n = Number(String(ratio).trim());
        if (!name.trim() || !Number.isInteger(n) || n < 1 || n > 999) return null;
        return { name: name.trim(), ratio: n };
    }

    /**
     * Saves an age group, then the room waiting for it takes it once the records hold it.
     * @param {{ name: string, ratio: number }} group
     * @param {{ roomId?: Id, room?: NewRoom }} then
     */
    saveGroup(group, then) {
        const known = this.groups.find((g) => (g.name ?? '').trim().toLowerCase() === group.name.toLowerCase());
        if (known) {
            this.groupWait = { ...group, ...then };
            this.takeGroup();
            return;
        }
        this.send({ type: 'saveRecord', kind: 'ageGroup', record: { name: group.name, childrenPerTeacher: group.ratio } }, {
            what: 'The age group',
            label: `${group.name} saved.`,
            then: () => {
                this.groupWait = { ...group, ...then };
                this.takeGroup();
            }
        });
    }

    /** A room waiting for an age group just saved: sent once the records hold it. */
    takeGroup() {
        const wait = this.groupWait;
        if (!wait) return;
        const g = this.groups.find((x) => (x.name ?? '').trim().toLowerCase() === wait.name.toLowerCase());
        if (!g) return;
        this.groupWait = null;
        if (wait.roomId) this.linkGroup(wait.roomId, g.id);
        else if (wait.room) this.sendRoom({ ...wait.room, ageGroupIds: [g.id] });
    }

    addRoom() {
        const draft = this.roomForm;
        /** @type {RoomErrors} */
        const errors = {};
        const name = draft.name.trim();
        const children = Number(draft.children);
        if (!name) errors.name = `Name the ${word('room', this.words)}.`;
        else if ((this.source?.rooms ?? []).some((r) => (r.name ?? '').trim().toLowerCase() === name.toLowerCase())) errors.name = `There is already one called ${name}.`;
        if (!draft.children.trim() || !Number.isInteger(children) || children < 0 || children > 9999) errors.children = 'Write how many children, a whole number.';
        const group = draft.isNew ? this.newGroupOf(draft.newName, draft.newRatio) : null;
        if (!draft.group) errors.group = `Choose ${aWord('ageGroup', this.words)}.`;
        else if (draft.isNew && !group) errors.group = `Name the new ${word('ageGroup', this.words)} and how many children each teacher can have.`;
        this.roomErrors = errors;
        if (Object.values(errors).some(Boolean)) return;
        const order = Math.max(0, ...(this.source?.rooms ?? []).map((r) => r.displayOrder ?? 0)) + 1;
        const room = { name, childCount: children, displayOrder: order, active: true };
        if (group) this.saveGroup(group, { room });
        else this.sendRoom({ ...room, ageGroupIds: [draft.group] });
    }

    /** @param {NewRoom} room */
    sendRoom(room) {
        this.send({ type: 'saveRecord', kind: 'room', record: room }, {
            what: String(room.name),
            label: `${room.name} added.`,
            then: () => {
                this.roomDraft = { name: '', children: '', group: '', newName: '', newRatio: '' };
                this.focusAfter = '[data-field="name"][data-form="room"]';
            }
        });
    }

    get roomNameError() {
        return this.roomErrors.name ?? '';
    }
    get roomChildrenError() {
        return this.roomErrors.children ?? '';
    }
    get roomGroupError() {
        return this.roomErrors.group ?? '';
    }

    // ---------- teachers (SETUP-176) ----------

    get activeTeachers() {
        // Counted as the cards count them: active on the day setup looks at (cardsOf).
        return (this.source?.teachers ?? []).filter((t) => activeOn(t, this.today));
    }

    get teacherRows() {
        return this.activeTeachers.map((t) => ({ id: t.id, name: t.name ?? '', role: Word(String(t.role ?? 'assistant'), this.words) }));
    }

    get hasTeachers() {
        return this.teacherRows.length > 0;
    }

    get roleChoices() {
        return ROLES.map((r) => ({ value: r, label: Word(r, this.words), selected: this.teacherDraft.role === r }));
    }

    /** @param {{ target: { dataset: { field: string }, value: string } }} event */
    editTeacher(event) {
        this.teacherDraft = { ...this.teacherDraft, [event.target.dataset.field]: event.target.value };
        this.teacherError = '';
    }

    addTeacher() {
        const name = this.teacherDraft.name.trim();
        if (!name) {
            this.teacherError = `Write the ${word('teacher', this.words)}'s name.`;
            return;
        }
        const role = this.teacherDraft.role;
        this.send({ type: 'saveRecord', kind: 'teacher', record: { name, role, active: true } }, {
            what: name,
            label: `${name} added.`,
            then: () => {
                this.teacherDraft = { name: '', role };
                this.focusAfter = '[data-field="name"][data-form="teacher"]';
            }
        });
    }

    // ---------- usual schedules (SETUP-177) ----------

    get openDays() {
        const days = this.center.openWeekdays ?? [];
        return days.length ? [...days].sort((a, b) => a - b) : [1, 2, 3, 4, 5];
    }

    /**
     * A teacher's place form, filled in with what Kvell knows: their only room or the only one, the
     * center's open days and its hours.
     * @param {Id} teacherId
     * @returns {PlaceDraft}
     */
    placeOf(teacherId) {
        const rooms = (this.source?.rooms ?? []).filter((r) => r.active !== false);
        return this.placeDrafts[teacherId] ?? {
            roomId: rooms.length === 1 ? rooms[0].id : '',
            days: this.openDays,
            start: this.center.openTime ?? '',
            end: this.center.closeTime ?? ''
        };
    }

    get scheduleRows() {
        const d = this.source ?? {};
        const rooms = (d.rooms ?? []).filter((r) => r.active !== false);
        const names = new Map(rooms.map((r) => [r.id, r.name ?? '']));
        const ts = this.activeTeachers.filter(needsWeek);
        const missing = ts.filter((t) => !weekOf(d, t.id, this.today).length);
        const placed = ts.filter((t) => !missing.includes(t));
        return [...missing, ...placed].map((t) => {
            const week = weekOf(d, t.id, this.today).filter((b) => b.kind === 'room');
            const draft = this.placeOf(t.id);
            const roomIds = [...new Set(week.map((b) => b.roomId))];
            const days = [...new Set(week.map((b) => Number(b.weekday)))].sort((a, b) => a - b);
            const times = [...new Set(week.map((b) => `${clock(b.start)} to ${clock(b.end)}`))];
            return {
                id: t.id,
                name: t.name ?? '',
                needs: missing.includes(t),
                className: `kv-row kv-row_still place-row${missing.includes(t) ? ' place-row_missing' : ''}`,
                room: roomIds.map((id) => names.get(/** @type {Id} */ (id)) ?? '').join(', '),
                facts: [days.map((x) => DAY_NAMES[x]?.slice(0, 3)).join(', '), times.length === 1 ? times[0] : 'times vary'].filter(Boolean).join(' · '),
                roomChoices: [{ value: '', label: `Choose ${aWord('room', this.words)}`, selected: !draft.roomId }, ...rooms.map((r) => ({ value: r.id, label: r.name ?? '', selected: r.id === draft.roomId }))],
                days: [1, 2, 3, 4, 5, 6, 7]
                    .filter((x) => this.openDays.includes(x) || draft.days.includes(x))
                    .map((x) => ({ key: `${t.id}-${x}`, day: x, short: DAY_SHORT[x], name: DAY_NAMES[x], pressed: draft.days.includes(x) ? 'true' : 'false' })),
                start: draft.start,
                end: draft.end,
                error: this.placeErrors[t.id] ?? '',
                saveLabel: `Save ${t.name ?? ''}'s week`
            };
        });
    }

    get hasScheduleRows() {
        return this.scheduleRows.length > 0;
    }

    get noScheduleTeachers() {
        return !this.activeTeachers.length;
    }

    /** SETUP-177: those at the center's full hours, counted in one line. */
    get atHoursLine() {
        const n = atCenterHours(this.source ?? {}, this.today);
        const c = this.center;
        return n ? `${n} at the ${word('center', this.words)}'s hours, ${clock(c.openTime)} to ${clock(c.closeTime)}` : '';
    }

    /** Substitutes and admins need no usual week (TEACH-52, TEACH-61): said once. */
    get noWeekNeeded() {
        const others = this.activeTeachers.filter((t) => !needsWeek(t));
        return others.length ? `No ${word('usualSchedule', this.words)} needed: ${others.map((t) => `${t.name ?? ''} (${word(String(t.role), this.words)})`).join(', ')}.` : '';
    }

    /** @param {{ target: { dataset: { id: Id, field: string }, value: string } }} event */
    editPlace(event) {
        const { id, field } = event.target.dataset;
        this.placeDrafts = { ...this.placeDrafts, [id]: { ...this.placeOf(id), [field]: event.target.value } };
        this.placeErrors = { ...this.placeErrors, [id]: '' };
    }

    /** @param {{ currentTarget: { dataset: { id: Id, day: string } } }} event */
    togglePlaceDay(event) {
        const { id } = event.currentTarget.dataset;
        const day = Number(event.currentTarget.dataset.day);
        const draft = this.placeOf(id);
        const days = draft.days.includes(day) ? draft.days.filter((x) => x !== day) : [...draft.days, day].sort((a, b) => a - b);
        this.placeDrafts = { ...this.placeDrafts, [id]: { ...draft, days } };
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a teacher's Save: one block a day, every week, from today */
    place(event) {
        const { id } = event.currentTarget.dataset;
        const draft = this.placeOf(id);
        const start = timeOf(draft.start);
        const end = timeOf(draft.end);
        let error = '';
        if (!draft.roomId) error = `Choose ${aWord('room', this.words)}.`;
        else if (!draft.days.length) error = 'Choose at least one day.';
        else if (!start || !end) error = 'Write the start and end times.';
        else if (checkKeptTimes(start, end)) error = /** @type {string} */ (timeWords(checkKeptTimes(start, end)));
        this.placeErrors = { ...this.placeErrors, [id]: error };
        if (error) return;
        const name = this.activeTeachers.find((t) => t.id === id)?.name ?? '';
        const changes = draft.days.map((weekday) => ({
            type: 'saveRecord',
            kind: 'usualBlock',
            record: { teacherId: id, kind: 'room', roomId: draft.roomId, weekday, start, end, repeats: 'weekly', effectiveFrom: this.today }
        }));
        this.send({ type: 'saveRecords', changes }, {
            what: `${name}'s week`,
            label: `${name} placed.`,
            then: () => {
                const { [id]: _gone, ...rest } = this.placeDrafts; // eslint-disable-line no-unused-vars
                this.placeDrafts = rest;
            }
        });
    }

    // ---------- the file chosen in the box (SETUP-178) ----------

    get importShown() {
        return Boolean(this.fileName);
    }

    get importTitle() {
        return `From ${this.fileName}`;
    }

    get importWaits() {
        return !this.center.id ? `Add your ${word('center', this.words)} first; then the file can be saved.` : '';
    }

    /**
     * The import's own saves go on as they are (their tokens are its own).
     * @param {CustomEvent<{ change: unknown }>} event
     */
    passImportSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    get closeImportName() {
        return `Close ${this.fileName}`;
    }

    /** @param {KeyboardEvent} event */
    importKey(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.closeImport();
    }

    closeImport() {
        this.fileName = '';
        this.toRead = null;
    }

    /**
     * The file saved (SETUP-178): all of it, and the review closes, saying so, the next card missing
     * something opening; some not saved, and it stays, its report saying what.
     * @param {CustomEvent<{ saved?: boolean }>} event
     */
    importDone(event) {
        if (!event.detail?.saved) return;
        this.closeImport();
        this.openCard = undefined;
        this.status = 'The spreadsheet is saved.';
        // The next card's list, or with all four done (no list open), Open Coverage.
        this.focusAfter = '[data-panel-title], [data-action="open-coverage"]';
    }

    // ---------- Coverage (SETUP-179) ----------

    get coverageDisabled() {
        return !this.allDone || this.finishing;
    }

    get finishing() {
        return Object.values(this.sent).some((s) => s.what === 'Setting up');
    }

    get previewDay() {
        return this.today ? DAY_NAMES[new Date(`${firstOpenDay(this.center, this.today)}T00:00:00Z`).getUTCDay() || 7] : '';
    }

    get previewTitle() {
        return `Who is where on ${this.previewDay}`;
    }

    get previewRooms() {
        return roomsPreview(this.source, this.today).map((r) => {
            const first = r.gaps[0];
            const more = r.gaps.length - 1;
            // Short: how many of how many, and when (the first stretch, with how many more), so the count matches the names listed.
            const when = first ? `${clock(first.start)} to ${clock(first.end)}${more ? ` and ${more === 1 ? 'one other time' : `${more} other times`}` : ''}` : '';
            return {
                ...r,
                short: Boolean(first) || r.unknown,
                className: `kv-box preview-room${first || r.unknown ? ' preview-room_short' : ''}`,
                // What it needs can't be worked out (no ratio or no children): said so, never a count (R6).
                count: r.unknown ? `What it needs isn't known: check its ${word('ratio', this.words)} and children.` : first ? `${first.have} of ${first.need}, ${when}` : '',
                empty: !r.people.length
            };
        });
    }

    /** SETUP-179: a room with nobody, or fewer than its ratio needs, is named; it doesn't stop finishing. */
    get shortLine() {
        const short = this.previewRooms.filter((r) => r.short || r.empty);
        if (!short.length) return '';
        const names = short.map((r) => r.name);
        const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
        return `${list} ${names.length === 1 ? 'is' : 'are'} short. Coverage will show ${names.length === 1 ? 'it' : 'them'}.`;
    }

    get coverageName() {
        return this.allDone ? 'Open Coverage' : 'Coverage, opens once the four cards are done';
    }

    finish() {
        if (this.coverageDisabled) return;
        const id = /** @type {Id} */ (this.center.id);
        this.send({ type: 'saveRecord', kind: 'center', record: { id, setupDone: [...SETUP_ITEMS] } }, {
            what: 'Setting up',
            label: 'Kvell is set up.',
            then: () => this.dispatchEvent(new CustomEvent('finished'))
        });
    }

    // ---------- sending ----------

    /**
     * @param {Record<string, unknown>} change
     * @param {Sent} about
     */
    send(change, about) {
        const token = `firstSetup-${++tokens}`;
        this.sent = { ...this.sent, [token]: about };
        this.status = 'Saving…';
        this.failed = false;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { ...change, token } } }));
    }

    /** What the last change said; once all four are done, only a refusal stays (who is where says the rest). */
    get statusShown() {
        return this.failed || !this.allDone ? this.status : '';
    }

    get statusClass() {
        return this.failed ? 'kv-status kv-warning' : 'kv-status kv-label';
    }

    disconnectedCallback() {
        clearTimeout(this.fading);
    }

    renderedCallback() {
        const root = /** @type {ShadowRoot} */ (this.template);
        if (this.toRead) {
            const importer = /** @type {ImportElement | null} */ (root.querySelector('c-kvell-import'));
            if (importer) {
                const files = this.toRead;
                this.toRead = null;
                importer.read(files);
            }
        }
        // The box is a dialog: focus starts on its one button, once.
        if (this.boxShown && !this.leavingBox && !this.boxFocused) {
            this.boxFocused = true;
            /** @type {HTMLElement | null} */ (root.querySelector('[data-action="choose"]'))?.focus();
        }
        if (!this.focusAfter) return;
        const target = /** @type {HTMLElement | null} */ (root.querySelector(this.focusAfter));
        this.focusAfter = null;
        target?.focus();
    }
}
