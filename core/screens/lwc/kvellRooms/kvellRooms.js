// @ts-check
/** @import { Records, Id, DateText, Room, AgeGroup } from 'kvell/types' */
/** @import { Saves, Answer, Settled } from 'c/kvellSaveTracker' */
/** @import { Session } from 'c/kvellEditorSession' */
/** @import { Editor, Answered, Kept } from 'c/kvellAutosave' */
/** @import { Asking } from 'c/kvellAskFirst' */
/** @import { Values } from 'c/kvellDraft' */
/** @import { Adopted } from 'c/kvellEditorSession' */
/** @import { Making, Checked, FinishOptions } from 'c/kvellAutosave' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { RoomDraft, AgeGroupDraft } from 'c/kvellRoomFacts' */
import { LightningElement, api } from 'lwc';
import { roomsSummary } from 'c/kvellSummary';
import { plain } from 'c/kvellSearch';
import { word, Word, count } from 'c/kvellWords';
import {
    nameOf, youngestFirst, groupNames, ratioOf, childText, checkRoom, checkAgeGroup
} from 'c/kvellRoomFacts';
import { clock, checkTimes } from 'c/kvellDateTime';
import { sortPlaces } from 'c/coveragePlaces';
import { SAVING, SAVED, lineWords, resume, madeFrom, isWaiting, notSaved, heldReason } from 'c/kvellAutosave';
import { NO_SESSION, arrive, leave, open as openEditor, putAway, close as closeEditor, discard, rekey, type, save as saveEditor, hear, follow, cancel as cancelEditor, say } from 'c/kvellEditorSession';
import { edited, keep, kept, letGo, keptKeys, sameValues } from 'c/kvellDraft';
import { NO_SAVES, idsOf, madeBy, waiting, send, settle } from 'c/kvellSaveTracker';
import { firstInError, summaryWords, hasErrors } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, questionFor, escapeKeeps } from 'c/kvellAskFirst';
import { tellBar, focusBar } from 'c/kvellBar';
import { weekDays } from 'c/kvellGrid';

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const NAP_TIMES = ['napStart', 'napEnd']; // judged together, so changing one clears both their errors
const HOURS = ['openTime', 'closeTime']; // a room's own hours, judged together too (ROOMS-40)

/**
 * Rooms and age groups (D22, D28, D33, D40, D60, D76). On the left, every room (active and
 * inactive, in display order then name) with its age groups and ratios, child count, nap window
 * and an Inactive tag when it is, then the age groups, each a row button like the Teachers and
 * Leave lists (D68); the chosen one is shaded with a full outline (D73) and its editor sits on the
 * right, like the home (D72), with "Open its week" for a saved room. Rooms are never deleted: a room
 * is made inactive (ACCESS-3). An age group may be removed, asking first, naming the rooms and
 * special programs that use it (ROOMS-46, D114); the door takes its links with it (ROOMS-47).
 * Everything is checked in words before it is saved.
 *
 * Focus follows the editor: opening it moves focus to its heading (which also brings it into view
 * when the editor sits below the lists on a narrow screen); closing it returns focus to the button
 * that opened it; a failed check moves focus to the first field in error, in the form's order.
 *
 * Changes save as the admin works (D108, SHOW-134, kvellAutosave): a field left, a box ticked or a
 * time chosen sends the room or age group, the one change Save used to send, with a token of its
 * own; only the answer to that token settles it, however many records arrive meanwhile. One save
 * at a time: a change finished while one waits goes once it is answered, so a new room is made
 * once, the first time it can be saved, and its editor then changes the one that arrived. Nothing
 * is sent while the draft can't be saved: the errors show in place and the draft is kept, marked
 * "Not saved yet" with Cancel, also when the editor closes or the screen goes (kvellDraft's keep),
 * and it comes back when the same one (or Add, for a new one) is opened again. A refusal keeps
 * what was typed, with Try again; Salesforce's words are said once, by the frame.
 *
 * Nothing asks before leaving: "Open its week", Close and choosing another one go at once.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error } (the answer
 * to a save sent with a token, once it and its reload are done), and optionally `roomId` or `ageGroupId`:
 * that room or age group is chosen, its editor open, as soon as it is in the records (the home's
 * "Open in Rooms" sends the one to fix). Focus stays where the frame puts it (the page's title).
 * Events: `save` { change: { type: 'saveRecord', kind: 'room' | 'ageGroup', record, token } } (a room's
 * ageGroupIds set its links; no id creates it), or { type: 'removeRecord', kind: 'ageGroup', id, token },
 * or the usual-rooms board's move (ROOMS-705); `navigate` { screen: 'room', roomId } to open a
 * room's week, or { screen: 'teachers', teacherId } from a teacher's card on the board; `needdata` { date }
 * from the board (ROOMS-707).
 *
 * D210: the usual-rooms board (kvellUsualRooms) comes first, above the lists; a room's heading on it opens
 * that room's editor here.
 *
 * D219: the age groups and rooms lists below it each fold behind their heading (ROOMS-740), folded once they
 * hold entries; choosing one from elsewhere opens its editor without opening its list (ROOMS-741).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {'room' | 'ageGroup'} Kind
 * @typedef {{ kind: Kind, id: Id | null }} Chosen the room or age group open: id null for a new one
 * @typedef {{ kind: Kind, id: Id }} Wanted a room or age group asked for by roomId or ageGroupId
 * @typedef {{ id: Id | null, name: string, displayOrder: string, childCount: string, napStart: string, napEnd: string,
 *   openTime: string, closeTime: string, active: boolean, ageGroupIds: Id[] }} RoomValues a room in the editor's shape (roomDraft)
 * @typedef {{ id: Id | null, name: string, childrenPerTeacher: string, napChildrenPerTeacher: string }} AgeGroupValues
 *   an age group in the editor's shape (ageGroupDraft)
 * @typedef {Partial<RoomValues & AgeGroupValues>} Draft the open editor's draft: a room's or an age group's
 * @typedef {{ id: Id, name: string, className: string, pressed: string, group: string, facts: string, inactive: boolean,
 *   notSaved: boolean }} RoomRow a room in the list
 * @typedef {{ key: string, label: string, value: unknown, hint: string, hintId: string | null, error: string, errorId: string,
 *   invalid: string, describedBy: string | null, placeholder?: string }} Field a field of the editor, tied to its hint and error
 * @typedef {Answered & { kind: Kind, again?: boolean }} SavedRoom an editor's save answered, sent by autosave with its kind
 */
export default class KvellRooms extends LightningElement {
    /** @type {DateText | undefined} */
    @api today;
    /** TEACH-58, TEACH-662: a new school year's first day while one is prepared, for the teacher's card (D225). */
    /** @type {DateText | ''} */
    @api from = '';
    /** @type {Answer | undefined} */
    _saved;

    /** @type {Records | undefined} */
    records;
    /** @type {Chosen | null} */
    chosen = null; // { kind: 'room' | 'ageGroup', id } (id null = new)
    /** @type {Session} */
    session = NO_SESSION; // the open editor, saves of editors closed while they waited, and the status line (kvellEditorSession)
    /** @type {string | null} */
    opener = null; // the selector of the button that opened the editor
    /** @type {string | null} */
    focusNext = null; // what to focus once the screen has drawn
    /** @type {Wanted | null} */
    wanted = null; // { kind, id }: a room or age group asked for by roomId or ageGroupId, chosen once it is in the records
    @api query = ''; // what is typed in the screen's one search: the rooms list keeps the rooms it names (ROOMS-15, D155)
    /** @type {Asking | null} */
    asking = NOT_ASKING; // the age group asking "Remove it?" (kvellAskFirst, ROOMS-46)
    /** @type {Saves} */
    removals = NO_SAVES; // age group removals sent and not yet answered (ROOMS-46)
    /**
     * Looked up only by the id of an age group the open room's draft names, a record's id, never a name
     * every object has.
     * @type {Readonly<Record<Id, string>>}
     */
    removedNames = {}; // id -> name of the age groups removed here, to name them once they are gone (ROOMS-48)
    /** @type {{ ageGroups: boolean, rooms: boolean }} */
    folds = { ageGroups: false, rooms: false }; // which list the admin has open (ROOMS-740); an empty one is open

    get editing() {
        return this.session.editing;
    }

    get status() {
        return this.session.status;
    }
    /** @param {string} value */
    set status(value) {
        this.session = say(this.session, value);
    }

    /** New records never settle a save: only the answer to its token does (see `saved`). */
    @api
    get data() {
        return this.records;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.records = value;
        // The teacher's card hears records and answers in the order they come (ROOMS-713).
        const card = this.card;
        if (card) card.data = value;
        // ROOMS-740 (D219): a list with nothing in it opens, and stays open once it fills, so first setup
        // shows where to start; one that already holds entries keeps what the admin chose (folded at first).
        if (value) this.folds = { ageGroups: this.folds.ageGroups || !value.ageGroups?.length, rooms: this.folds.rooms || !value.rooms?.length };
        this.adoptMade();
        this.refresh();
        const note = this.dropGone();
        if (note) this.status = note;
        this.chooseWanted();
    }

    /**
     * The open room or age group as the records now have it (as TEACH-4 does for teachers): fields
     * not typed in follow the records (an Undo too), so a save never quietly writes back old values;
     * fields typed in stay, and a change made elsewhere is said in words. While a save waits, its
     * answer settles it.
     */
    refresh() {
        if (!this.chosen?.id || !this.editing) return;
        const room = this.chosen.kind === 'room';
        const record = room ? this.findRoom(this.chosen.id) : this.findAgeGroup(this.chosen.id);
        if (!record) return;
        this.session = follow(this.session, room ? roomDraft(record) : ageGroupDraft(record), record.name?.trim() || `This ${word(room ? 'room' : 'ageGroup', this.words)}`);
    }

    /**
     * The answer to a save sent with a token: { token, ok, error }. Only the answer to the open
     * editor's save settles it; by then the records hold what was saved, so a new record that
     * arrived becomes its "Change" editor, keeping what was typed meanwhile. A change finished
     * while it waited is sent now.
     */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value nothing until a save is answered */
    set saved(value) {
        this.hearSaved(value);
        // What a refusal just put on the line, which the frame says too (kvellAutosave's lineWords).
        this.answerSaid = value?.ok === false ? this.status : null;
    }

    /** What a refusal just answered put on the status line (SHOW-134), or null. */
    answerSaid = /** @type {string | null} */ (null);

    /** @param {Answer | undefined} value */
    hearSaved(value) {
        this._saved = value;
        // The teacher's card's own change, maybe: answered there (ROOMS-713).
        const card = this.card;
        if (card) card.saved = value;
        if (this.answerRemoval(value)) return;
        // An Undo makes "Saved." stale; a save of an editor closed while it waited says "Saved.", or
        // the refusal, with what was typed kept so opening it again brings it back (SHOW-134).
        const heard = hear(this.session, value, () => this.storedDraft());
        this.session = heard.session;
        // Every save in this session is an editor's, sent by autosave with its kind (the cast).
        const { settled } = /** @type {{ settled: SavedRoom | null }} */ (heard);
        if (!settled) return;
        if (heard.away) {
            // A change finished after it, kept when its editor went, goes now (SHOW-134).
            if (heard.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: heard.change } }));
            if (settled.isNew && settled.ok) this.rekeyMade(settled);
            return;
        }
        // Answered by the open editor (one away returned above), so it is open (the cast).
        const st = /** @type {Editor} */ (this.editing);
        if (settled.isNew) {
            // A new room can be made and then have its age-group links refused: it is in the
            // records either way, so the editor changes it rather than add it twice.
            const list = settled.kind === 'room' ? this.roomList : this.groupList;
            const made = madeBy(list, settled.known, (r) => nameOf(r) === settled.name);
            if (!made && settled.ok) {
                // Saved, but not found by the name sent: the editor closes rather than invite a second add.
                // That it saved is the frame's saved line's to say (SHOW-134); only later changes lost are said here.
                const note = sameValues(st.ed.draft, settled.draft) ? SAVED : 'Your later changes weren\'t saved.';
                // Asked only with the open editor's answer, so one is chosen (the cast).
                letGo(keyOf(/** @type {Chosen} */ (this.chosen)));
                this.close();
                this.status = note;
                return;
            }
            if (made) this.becomeMade(settled, made);
        }
        if (settled.again) this.autosave();
    }

    /**
     * ROOMS-46: the answer to an age group's removal. Removed once the answer says yes and the
     * records no longer hold it: its editor (if still open) closes and focus goes to Add age group;
     * otherwise it stays, and the status says why. Returns whether the answer was this one.
     * @param {Answer | undefined} value
     * @returns {boolean}
     */
    answerRemoval(value) {
        // Every removal is sent by removeAgeGroup with its id and name (the cast).
        const { saves, settled } = /** @type {{ saves: Saves, settled: (Settled & { id: Id, name: string }) | null }} */ (settle(this.removals, value));
        if (!settled) return false;
        this.removals = saves;
        // The answer decides, never the records: a removal that went, whose reload then failed, is
        // removed (the frame says so), and the records catch up on the next reload (SHOW-134).
        if (!settled.ok) {
            this.status = `${settled.name} wasn't removed: ${settled.why}.`;
            return true;
        }
        letGo(keyOf({ kind: 'ageGroup', id: settled.id }));
        if (this.isChosen('ageGroup', settled.id)) {
            this.chosen = null;
            this.session = discard(this.session);
            this.focusNext = 'bar:add-age-group';
        }
        this.status = SAVED; // removed: the frame's saved line says so (SHOW-134)
        return true;
    }

    /**
     * A new room or age group whose save was refused, or whose outcome can't be told, may have been
     * made after all: looked for on every reload and, once there, adopted, so Add is never offered
     * for one that exists; a change typed since goes to it (SHOW-134).
     */
    adoptMade() {
        const st = this.editing;
        if (!st?.making || this.chosen?.id || isWaiting(st)) return;
        // An editor is open only with one chosen (the cast).
        const kind = /** @type {Chosen} */ (this.chosen).kind;
        // making was checked at the top, which the checker doesn't carry into the function (the cast).
        const made = madeFrom(st, kind === 'room' ? this.roomList : this.groupList, (r) => nameOf(r) === /** @type {Making} */ (st.making).name);
        if (!made) return;
        this.chosen = { kind, id: made.id };
        const stored = kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        this.session = say(rekey(this.session, keyOf(this.chosen), { ...resume({ draft: { ...st.ed.draft, id: made.id }, baseline: stored }), status: SAVED }), SAVED);
        this.opener = rowOf(this.chosen);
        this.autosave();
    }

    /**
     * The open room or age group as the records hold it now, in the editor's shape (null for a new one).
     * @returns {RoomValues | AgeGroupValues | undefined}
     */
    storedDraft() {
        if (!this.chosen?.id) return undefined;
        const room = this.chosen.kind === 'room';
        const record = room ? this.findRoom(this.chosen.id) : this.findAgeGroup(this.chosen.id);
        if (!record) return undefined;
        return room ? roomDraft(record) : ageGroupDraft(record);
    }

    /**
     * A new one made after its editor went: a change kept after it moves to the one made, to send from there.
     * @param {SavedRoom} settled
     */
    rekeyMade(settled) {
        const from = keyOf({ kind: settled.kind, id: null });
        // Only this screen keeps drafts under its keys, each an edited draft (the cast).
        const later = /** @type {Kept | null | undefined} */ (kept(from));
        const list = settled.kind === 'room' ? this.roomList : this.groupList;
        const made = madeBy(list, settled.known, (r) => nameOf(r) === settled.name);
        if (!later || !made) return;
        letGo(from);
        const stored = settled.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        keep(keyOf({ kind: settled.kind, id: made.id }), { draft: { ...later.draft, id: made.id }, baseline: stored });
    }

    /**
     * The new one that arrived: its editor now changes it, keeping what was typed since.
     * @param {SavedRoom} settled
     * @param {Room | AgeGroup} made
     */
    becomeMade(settled, made) {
        const stored = settled.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        const typedSince = !sameValues(this.draft, settled.draft);
        const draft = settled.ok && !typedSince ? stored : { ...this.draft, id: made.id };
        this.chosen = { kind: settled.kind, id: made.id };
        // Asked only with the open editor's answer (the cast).
        this.session = rekey(this.session, keyOf(this.chosen), { .../** @type {Editor} */ (this.editing), ed: { ...edited(stored), draft } });
        // Focus stays where the admin is working (SHOW-134); Close then returns it to the new row.
        this.opener = rowOf(this.chosen);
    }

    /** The room asked for (until it is chosen), or the room being changed. */
    @api
    get roomId() {
        return this.idOf('room');
    }
    /** @param {Id | null | undefined} value */
    set roomId(value) {
        this.want('room', value);
    }

    /** The age group asked for (until it is chosen), or the age group being changed. */
    @api
    get ageGroupId() {
        return this.idOf('ageGroup');
    }
    /** @param {Id | null | undefined} value */
    set ageGroupId(value) {
        this.want('ageGroup', value);
    }

    /**
     * @param {Kind} kind
     * @returns {Id | null}
     */
    idOf(kind) {
        const at = this.wanted ?? this.chosen;
        return at?.kind === kind ? at.id : null;
    }

    /**
     * @param {Kind} kind
     * @param {Id | null | undefined} id
     */
    want(kind, id) {
        if (!id) {
            if (this.wanted?.kind === kind) this.wanted = null;
            return;
        }
        this.wanted = { kind, id };
        this.chooseWanted();
    }

    /** Choose the room or age group asked for as soon as it is in the records, its editor open. */
    chooseWanted() {
        const wanted = this.wanted;
        const room = wanted?.kind === 'room';
        const record = wanted && (room ? this.findRoom(wanted.id) : this.findAgeGroup(wanted.id));
        if (!record) return;
        this.wanted = null;
        // A record was found for it, so it was wanted (the casts).
        this.open(/** @type {Wanted} */ (wanted), room ? roomDraft(record) : ageGroupDraft(record), rowOf(/** @type {Wanted} */ (wanted)));
        this.focusNext = null;
    }

    connectedCallback() {
        // Saves handed to the frame when this screen last went, still waiting: back here, so a
        // room opened again takes its save back rather than send it twice (SHOW-134).
        this.session = arrive(this.session, 'rooms:');
        window.addEventListener('beforeprint', this.beforePrint);
        window.addEventListener('afterprint', this.afterPrint);
    }

    /** @type {{ ageGroups: boolean, rooms: boolean } | null} the lists open before the browser's Print opened both (PRINT-1) */
    foldsBeforePrint = null;

    /** PRINT-1 (D248): on paper both lists print whole, never a heading and a count over nothing; after, as they were. */
    beforePrint = () => {
        if (this.foldsBeforePrint) return;
        this.foldsBeforePrint = this.folds;
        this.folds = { ageGroups: true, rooms: true };
    };

    afterPrint = () => {
        if (!this.foldsBeforePrint) return;
        this.folds = this.foldsBeforePrint;
        this.foldsBeforePrint = null;
    };

    disconnectedCallback() {
        // Leaving the screen never loses what was typed: a draft not saved is kept for when the
        // admin comes back to it, and the saves still waiting go to the frame, which answers them
        // (SHOW-134).
        this.session = leave(this.session);
        window.removeEventListener('beforeprint', this.beforePrint);
        window.removeEventListener('afterprint', this.afterPrint);
    }

    renderedCallback() {
        if (this.hasData) tellBar(this, this.bar);
        if (!this.focusNext) return;
        // ROOMS-712: a room opened from its heading on the board gives focus back to that heading.
        if (this.focusNext.startsWith(BOARD_ROOM)) {
            const roomId = this.focusNext.slice(BOARD_ROOM.length);
            this.focusNext = null;
            // The template is this component's shadow root (the cast).
            const board = /** @type {(HTMLElement & { roomHead: (id: Id) => HTMLElement | null }) | null} */ (
                /** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-usual-rooms'));
            board?.roomHead(roomId)?.focus();
            return;
        }
        // D218: Add room and Add age group are the frame's, in the top bar.
        if (this.focusNext.startsWith('bar:')) {
            focusBar(this, this.focusNext.slice(4));
            this.focusNext = null;
            return;
        }
        // The template is this component's shadow root, and focusNext names a title, a field, a row or a
        // button, each focusable (the casts).
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(this.focusNext));
        this.focusNext = null;
        if (target) target.focus();
    }

    get words() {
        return this.data?.words;
    }

    get hasData() {
        return Boolean(this.data);
    }

    get roomList() {
        return this.data?.rooms ?? [];
    }

    get groupList() {
        return this.data?.ageGroups ?? [];
    }

    // The page's own title already names the screen; each list says what it holds and how many,
    // as every list card does: "Rooms · 30" (U21).
    get roomsTitle() {
        return Word('rooms', this.words);
    }

    get roomsCount() {
        return String(this.roomList.length);
    }

    // Read as "Rooms, 30", never "Rooms dot 30".
    get roomsName() {
        return `${this.roomsTitle}, ${this.roomsCount}`;
    }

    get ageGroupsName() {
        return `${this.ageGroupsTitle}, ${this.ageGroupsCount}`;
    }

    get ageGroupsTitle() {
        return Word('ageGroups', this.words);
    }

    get ageGroupsCount() {
        return String(this.groupList.length);
    }

    /**
     * ROOMS-740 (D219): whether a list is open. A list with nothing in it is always open (held), so its
     * "No … yet" shows; its heading is then the plain title, which carries the spoken name ("Rooms, 0")
     * that the fold's button carries otherwise (`titleLabel`, left off while the button names it).
     * @param {'ageGroups' | 'rooms'} list
     * @returns {{ open: boolean, held: boolean, hidden: boolean, expanded: string, titleLabel: string | undefined }}
     */
    foldOf(list) {
        const held = (list === 'rooms' ? this.roomList : this.groupList).length === 0;
        const open = held || this.folds[list];
        const name = list === 'rooms' ? this.roomsName : this.ageGroupsName;
        return { open, held, hidden: !open, expanded: String(open), titleLabel: held ? name : undefined };
    }

    get ageGroupsFold() {
        return this.foldOf('ageGroups');
    }

    get roomsFold() {
        return this.foldOf('rooms');
    }

    /**
     * ROOMS-740 (D219): a list's heading opens or folds it, as the teacher card's sections do (TEACH-660).
     * @param {{ currentTarget: { dataset: { fold: 'ageGroups' | 'rooms' } } }} event a list's heading (data-fold)
     */
    toggleFold(event) {
        const { fold } = event.currentTarget.dataset;
        const shown = this.foldOf(fold);
        if (shown.held) return;
        this.folds = { ...this.folds, [fold]: !shown.open };
    }

    // No "a" or "an": the right one can't be told from the spelling ("a unit", "an hour room").
    get addRoomLabel() {
        return `Add ${word('room', this.words)}`;
    }

    get addAgeGroupLabel() {
        return `Add ${word('ageGroup', this.words)}`;
    }

    /** @returns {RoomRow[]} */
    get rooms() {
        const w = this.words;
        const groups = this.youngestFirst;
        const wanted = plain(this.query);
        return sortPlaces(this.roomList).filter((room) => !wanted || plain(nameOf(room)).includes(wanted)).map((room) => {
            const name = nameOf(room);
            const chosen = this.isChosen('room', room.id);
            return {
                id: room.id,
                name,
                className: rowClass(chosen),
                pressed: String(chosen),
                // Its age groups head its group (U12), so the row says the child count and the nap, no
                // ratio: the ratio is on the age group's own row (ROOMS-1); its own hours only when it has them (ROOMS-41).
                group: groupNames(room, groups, w),
                facts: [childText(room.childCount), napShort(room, w), this.ownHoursText(room)].filter(Boolean).join(' · '),
                inactive: room.active === false,
                notSaved: this.keptHere.has(keyOf({ kind: 'room', id: room.id }))
            };
        });
    }

    /**
     * A room's own hours, said only when it has them: "6:30 AM to 6:00 PM" (ROOMS-41).
     * @param {Room} room
     * @returns {string}
     */
    ownHoursText(room) {
        if (!TIME.test(room.openTime ?? '') && !TIME.test(room.closeTime ?? '')) return '';
        const center = this.data?.center ?? {};
        const open = room.openTime || center.openTime;
        const close = room.closeTime || center.closeTime;
        if (checkTimes(open, close)) return 'check hours';
        return `open ${clock(open)} to ${clock(close)}`;
    }

    /**
     * The rooms gathered under their age groups (U12), each group headed with its name and count
     * ("Infants · 4"): the groups in the order their first room comes, the rooms in display order
     * inside them. A room with several age groups is under all of them together ("Toddlers, Twos").
     */
    get roomGroups() {
        /** @type {Map<string, RoomRow[]>} */
        const groups = new Map();
        for (const room of this.rooms) {
            if (!groups.has(room.group)) groups.set(room.group, []);
            // Set just above when it wasn't there (the cast).
            /** @type {RoomRow[]} */ (groups.get(room.group)).push(room);
        }
        return [...groups].map(([name, rooms], i) => ({
            key: name,
            name,
            count: rooms.length,
            spoken: `${name}, ${rooms.length}`,
            headingId: `room-group-${i}`,
            rooms
        }));
    }

    get hasRooms() {
        return this.rooms.length > 0;
    }

    get noRoomsText() {
        if (this.roomList.length) return `No ${word('rooms', this.words)} match "${String(this.query ?? '').trim()}".`;
        return `No ${word('rooms', this.words)} yet.`;
    }

    get ageGroups() {
        const rooms = this.roomList;
        const w = this.words;
        return this.youngestFirst.map((group) => {
            const chosen = this.isChosen('ageGroup', group.id);
            const using = rooms.filter((r) => (r.ageGroupIds ?? []).includes(group.id)).length;
            const nap = group.napChildrenPerTeacher;
            // The records give a number or none; a blank kept as text reads as none too (the cast).
            const napRatio = nap === null || nap === undefined || /** @type {unknown} */ (nap) === '' ? 'same' : ratioOf(nap);
            return {
                id: group.id,
                name: nameOf(group),
                className: rowClass(chosen),
                pressed: String(chosen),
                facts: `${ratioOf(group.childrenPerTeacher)}, ${word('nap', w)} ${napRatio} · used by ${count(using, 'room', w)}`,
                notSaved: this.keptHere.has(keyOf({ kind: 'ageGroup', id: group.id }))
            };
        });
    }

    /**
     * Age groups youngest first, as the rooms and the grid run (ROOMS-6): in the order of the first
     * room that uses each (the center's display order), then those no room uses, by name.
     */
    get youngestFirst() {
        return youngestFirst(this.groupList, this.roomList);
    }

    /**
     * D218: Rooms' main actions in the frame's top bar. The main one comes first and stays blue whatever
     * the lists hold: Add room, except before there is any age group, when a room can't be judged yet and
     * Add age group is the main one, first.
     * @returns {import('c/kvellBar').Bar}
     */
    get bar() {
        const room = { key: 'add-room', label: this.addRoomLabel };
        const group = { key: 'add-age-group', label: this.addAgeGroupLabel };
        return { actions: this.hasAgeGroups ? [{ ...room, main: true }, group] : [{ ...group, main: true }, room], picks: this.boardPicks };
    }

    // ---------- the board's two pick lists, in the top bar (D258, D260; ROOMS-717, ROOMS-718) ----------

    /** @type {number | null} the weekday the board's counts are on; null for every day (ROOMS-703). Not kept once Rooms is left. */
    boardDay = null;
    /** @type {Id | null} the age group whose rooms the board shows; null for all of them (ROOMS-718). Not kept once Rooms is left. */
    boardAgeGroup = null;

    /** The day shown: one the center opens, else every day. */
    get shownDay() {
        return this.boardDay && weekDays(this.data?.center).includes(this.boardDay) ? this.boardDay : null;
    }

    /** The age group shown, while the center still has it; else all of them (one removed while chosen puts it back on All). */
    get shownAgeGroup() {
        return this.boardAgeGroup && this.groupList.some((g) => g.id === this.boardAgeGroup) ? this.boardAgeGroup : null;
    }

    /**
     * D258, D260: Day ("Every day", then each day the center opens by its whole name) and, while the center has any,
     * Age group ("All", then each in the center's order, youngest first; one with no name "(no name)"), each showing
     * its choice, for the frame's top bar.
     * @returns {import('c/kvellBar').BarPick[]}
     */
    get boardPicks() {
        const day = {
            key: 'day', label: 'Day', value: this.shownDay === null ? '' : String(this.shownDay),
            choices: [{ value: '', label: 'Every day' }, ...weekDays(this.data?.center).map((d) => ({ value: String(d), label: DAY_NAMES[d] }))]
        };
        if (!this.hasAgeGroups) return [day];
        const w = word('ageGroup', this.words);
        const group = {
            key: 'ageGroup', label: w.charAt(0).toUpperCase() + w.slice(1), value: this.shownAgeGroup ?? '',
            choices: [{ value: '', label: 'All' }, ...this.youngestFirst.map((g) => ({ value: g.id, label: nameOf(g) }))]
        };
        return [day, group];
    }

    /**
     * A choice in one of the board's pick lists in the top bar (D260).
     * @param {string} key
     * @param {string} value
     */
    @api
    barPick(key, value) {
        if (key === 'day') this.boardDay = Number(value) || null;
        else if (key === 'ageGroup') this.boardAgeGroup = value || null;
    }

    /**
     * A press in the top bar (D218).
     * @param {string} key
     */
    @api
    barAction(key) {
        if (key === 'add-room') this.addRoom();
        else if (key === 'add-age-group') this.addAgeGroup();
    }

    get hasAgeGroups() {
        return this.groupList.length > 0;
    }

    get noAgeGroupsText() {
        return `No ${word('ageGroups', this.words)} yet.`;
    }

    /** The rooms and age groups with a draft kept that isn't saved yet: their rows say so (SHOW-134). */
    get keptHere() {
        return new Set(keptKeys('rooms:'));
    }

    /**
     * @param {Kind} kind
     * @param {Id | null | undefined} id
     * @returns {boolean}
     */
    isChosen(kind, id) {
        return Boolean(this.chosen && this.chosen.kind === kind && this.chosen.id === id);
    }

    // ---------- the editor ----------

    get hasEditor() {
        return Boolean(this.editing);
    }

    /** @returns {Draft | null} */
    get draft() {
        // Every draft opened here is a room's or an age group's in the editor's shape (roomDraft,
        // ageGroupDraft), and typing puts a box's text or a tick in its field (the cast).
        return /** @type {Draft | null} */ (this.editing?.ed.draft ?? null);
    }

    get errors() {
        return this.editing?.errors ?? {};
    }

    get isRoomEditor() {
        return this.chosen?.kind === 'room';
    }

    /** The panel's title names the chosen thing (D68: one panel header); a new one is "New room". */
    get editorTitle() {
        const w = this.words;
        // The editor (and its title) is shown only with one chosen (the cast).
        if (!/** @type {Chosen} */ (this.chosen).id) return `New ${word(this.isRoomEditor ? 'room' : 'ageGroup', w)}`;
        // A saved one, so it has its id (the casts).
        return nameOf(this.isRoomEditor ? this.findRoom(/** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id)) : this.findAgeGroup(/** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id)));
    }

    /** The muted kind line under a saved one's name ("Room", "Age group"); a new one's title says it. */
    get editorKind() {
        // Shown only in the editor, with one chosen (the cast).
        if (!/** @type {Chosen} */ (this.chosen).id) return '';
        return Word(this.isRoomEditor ? 'room' : 'ageGroup', this.words);
    }

    get closeLabel() {
        return `Close ${this.editorTitle}`;
    }

    /** The panel: beside the lists when wide, a drawer over them below 1180px while one is chosen. */
    get panelClass() {
        return `side kv-panel${this.hasEditor || this.cardTold.open ? ' kv-panel-open' : ''}`;
    }

    get panelLabel() {
        if (this.cardTold.open) return this.cardTold.title;
        return this.hasEditor ? this.editorTitle : 'Editor';
    }

    /**
     * The panel's one status line (SHOW-190): the teacher's card's while it is open, or, till it says something, what
     * the room or age group put away to open it left unsaved (ROOMS-712); else the screen's.
     */
    get panelStatus() {
        // The answer to a save is the frame's to say, once (SHOW-134, D200); the card's words come so already.
        const own = lineWords(this.status, this.answerSaid);
        return this.cardTold.open ? this.cardTold.status || own : own;
    }

    // ---------- a teacher chosen on the board (ROOMS-712, ROOMS-713, D225) ----------

    /**
     * What the teacher's card last told the screen (its `cardchange`).
     * @type {{ teacherId: Id | null, open: boolean, title: string, status: string, kept: string }}
     */
    cardTold = { teacherId: null, open: false, title: '', status: '', kept: '' };

    /** @returns {(HTMLElement & { data?: Records, saved?: unknown, open: (id: Id, how?: { folded?: boolean }) => void, close: () => void }) | null} the teacher's card */
    get card() {
        // The template is this component's shadow root (the cast).
        return /** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-teacher-card');
    }

    /**
     * A card's name on the board: the room or age group open goes (put away as choosing another does), and that
     * teacher's card opens in the panel.
     * @param {CustomEvent<{ teacherId: Id }>} event
     */
    openTeacher(event) {
        const kept = this.putAway();
        // A save still waiting is handed to the screen, which says its answer once it comes, as Close does.
        this.session = closeEditor(this.session);
        this.asking = NOT_ASKING;
        this.chosen = null;
        // What wasn't saved of the room is said in the panel, until the card has something of its own to say.
        this.status = kept;
        // ROOMS-712 (D238): from the board, every section of the card starts folded.
        this.card?.open(event.detail.teacherId, { folded: true });
    }

    /**
     * The card says what it shows: open or closed, its title (the panel's name) and its status line, said in the
     * panel while open and on the screen's own line once it closes (a save answered after it closed included).
     * @param {CustomEvent<{ teacherId: Id | null, open: boolean, title: string, status: string, kept: string }>} event
     */
    cardChange(event) {
        const was = this.cardTold.status;
        this.cardTold = event.detail;
        if (!event.detail.open && event.detail.status && event.detail.status !== was) this.status = event.detail.status;
    }

    /**
     * ROOMS-712: where focus goes back to when the card closes: the card's name on the board that opened it (or,
     * redrawn under another, that teacher's card there).
     * @param {Id | null} teacherId
     * @returns {Element | null}
     */
    teacherBack = (teacherId) => {
        // The template is this component's shadow root (the cast).
        const board = /** @type {(HTMLElement & { cardName: (id: Id) => HTMLElement | null }) | null} */ (
            /** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-usual-rooms'));
        return teacherId && board ? board.cardName(teacherId) : null;
    };

    /** Changes held unsent (they can't be saved yet, or were refused): "Not saved yet" and Cancel show only then. */
    get isHeld() {
        return Boolean(heldReason(this.editing));
    }

    /** Refused: Try again sends the same change once more. */
    get isRefused() {
        return heldReason(this.editing) === 'refused';
    }

    /** A saved room's editor offers its week; a new one has no week yet, and an age group none. */
    get weekRoomId() {
        // isRoomEditor is true only with one chosen (the cast).
        return this.isRoomEditor ? /** @type {Chosen} */ (this.chosen).id : null;
    }

    get openWeekLabel() {
        // Shown only for a saved room (weekRoomId), so one is chosen, with its id (the casts).
        return `Open its week: ${nameOf(this.findRoom(/** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id)))}`;
    }

    /** SHOW-150 (D155): what is fixed here, with nothing chosen, only when there is any. */
    get summaryShown() {
        return !this.hasEditor && !this.cardTold.open && this.summary.count > 0;
    }

    get summary() {
        // With no today it finds nothing (needsOn), so a missing one is safe (the cast).
        return roomsSummary(this.data, /** @type {DateText} */ (this.today));
    }

    /** Each field's label, value, error and the ids that tie them together for screen readers. */
    get fields() {
        const w = this.words;
        // Read only by the editor, shown only with a draft (the cast).
        const d = /** @type {Draft} */ (this.draft);
        /** @type {(key: keyof Draft, label: string, hint?: string, required?: boolean) => Field} */
        const field = (key, label, hint = '', required = false) => ({
            key,
            // A field that must be filled says so in its label, before a save is refused (U23).
            label: required ? `${label} (required)` : label,
            value: d[key],
            hint,
            hintId: hint ? `hint-${key}` : null,
            error: this.errors[key] ?? '',
            errorId: `error-${key}`,
            invalid: this.errors[key] ? 'true' : 'false',
            describedBy: [this.errors[key] ? `error-${key}` : '', hint ? `hint-${key}` : ''].filter(Boolean).join(' ') || null
        });
        const noNap = d.napStart || d.napEnd ? '' : `No ${word('nap', w)}`;
        /** @type {(f: Field, placeholder: string) => Field} */
        const blankAs = (f, placeholder) => ({ ...f, placeholder });
        if (this.isRoomEditor) {
            return {
                name: field('name', 'Name', '', true),
                displayOrder: field('displayOrder', 'Display order', 'Lower numbers come first.'),
                childCount: field('childCount', 'Child count', `The most children in the ${word('room', w)}.`, true),
                napStart: blankAs(field('napStart', `${Word('nap', w)} start`), noNap),
                napEnd: blankAs(field('napEnd', `${Word('nap', w)} end`), noNap),
                // ROOMS-40: blank is the center's, its time shown faintly in the box.
                openTime: blankAs(field('openTime', 'Opens'), this.centerTime('openTime')),
                closeTime: blankAs(field('closeTime', 'Closes'), this.centerTime('closeTime'))
            };
        }
        // ROOMS-45 (D114): "Room Ratio" and "Nap Ratio", each children per teacher, with no line on
        // what a blank one means or which rooms use it.
        return {
            name: field('name', 'Name', '', true),
            childrenPerTeacher: field('childrenPerTeacher', `${Word('room', w)} ${Word('ratio', w)}`, `For 1 to 4, enter 4.`, true),
            napChildrenPerTeacher: field('napChildrenPerTeacher', `${Word('nap', w)} ${Word('ratio', w)}`)
        };
    }

    /**
     * The center's time a blank one stands for (ROOMS-40).
     * @param {'openTime' | 'closeTime'} key
     * @returns {string}
     */
    centerTime(key) {
        const time = this.data?.center?.[key];
        return TIME.test(time ?? '') ? clock(time) : '';
    }

    get draftActive() {
        // Shown only in a room's editor, which holds a room's draft (the cast).
        return /** @type {RoomValues} */ (this.draft).active;
    }

    get ageGroupChoices() {
        return this.youngestFirst.map((g) => ({
            id: g.id,
            label: `${nameOf(g)} (${ratioOf(g.childrenPerTeacher)})`,
            // Shown only in a room's editor, which holds a room's draft (the cast).
            checked: /** @type {RoomValues} */ (this.draft).ageGroupIds.includes(g.id)
        }));
    }

    get ageGroupLegend() {
        return Word('ageGroups', this.words);
    }

    get noAgeGroupNote() {
        if (!this.hasAgeGroups) return this.noAgeGroupsText;
        // Shown only in a room's editor, which holds a room's draft (the cast).
        if (/** @type {RoomValues} */ (this.draft).ageGroupIds.length === 0) return `Needs its ${word('ageGroup', this.words)} before it can be planned.`;
        return '';
    }

    get mixedNote() {
        // Shown only in a room's editor, which holds a room's draft (the cast).
        return /** @type {RoomValues} */ (this.draft).ageGroupIds.length > 1 ? `The strictest ${word('ratio', this.words)} applies.` : '';
    }

    /**
     * ROOMS-48: the open room's draft drops any age group that no longer exists (removed here or
     * elsewhere) and that the records don't still link to it, so a kept draft never sends one
     * Salesforce can't link and the admin can't untick. Returns the words saying so, or ''.
     */
    dropGone() {
        if (this.chosen?.kind !== 'room' || !this.editing) return '';
        const ids = this.draft?.ageGroupIds ?? [];
        const stored = (this.chosen.id && this.findRoom(this.chosen.id)?.ageGroupIds) || [];
        const gone = ids.filter((id) => !this.findAgeGroup(id) && !stored.includes(id));
        if (!gone.length) return '';
        // A room's editor is open (checked at the top) (the cast).
        this.session = type(/** @type {Session & { editing: Editor }} */ (this.session), 'ageGroupIds', ids.filter((id) => !gone.includes(id)));
        const w = this.words;
        // A room's editor is open (checked at the top), so there is a draft (the cast).
        const room = String(/** @type {Draft} */ (this.draft).name ?? '').trim() || this.editorTitle;
        const names = gone.map((id) => this.removedNames[id]).filter(Boolean);
        const one = gone.length === 1;
        const what = names.length === gone.length ? names.join(' and ') : one ? `One ${word('ageGroup', w)}` : `${gone.length} ${word('ageGroups', w)}`;
        return `${what} ${one ? 'was' : 'were'} removed, so ${one ? 'it is' : 'they are'} no longer chosen for ${room}.`;
    }

    // ---------- removing an age group (ROOMS-46, D114) ----------

    /** A saved age group's editor offers Remove, except while its removal waits for its answer. */
    get canRemoveAgeGroup() {
        const id = this.chosen?.kind === 'ageGroup' ? this.chosen.id : null;
        return Boolean(id) && !waiting(this.removals, { id });
    }

    get isAskingRemove() {
        // With nothing chosen, or a new one, there is no id: no question is asked about one (each is asked
        // by an id), so isAsked says false (the cast).
        return isAsked(this.asking, /** @type {Id} */ (this.chosen?.id));
    }

    get removeAsk() {
        // As isAskingRemove: no id asks nothing, so it gives '' (the cast).
        return questionFor(this.asking, /** @type {Id} */ (this.chosen?.id));
    }

    get removeAgeGroupLabel() {
        return `Remove ${word('ageGroup', this.words)}`;
    }

    /**
     * "Remove Pre-K? 7 rooms and 1 special program will be left without it."; "Remove Pre-K?" when
     * nothing uses it.
     * @param {Id} id
     * @returns {string}
     */
    removeQuestion(id) {
        const w = this.words;
        const name = nameOf(this.findAgeGroup(id));
        const rooms = this.roomList.filter((r) => (r.ageGroupIds ?? []).includes(id)).length;
        const programs = (this.data?.programs ?? []).filter((p) => p.ageGroupId === id).length;
        const uses = [rooms ? count(rooms, 'room', w) : '', programs ? count(programs, 'program', w) : ''].filter(Boolean);
        if (!uses.length) return `Remove ${name}?`;
        return `Remove ${name}? ${uses.join(' and ')} will be left without it.`;
    }

    askRemove() {
        // What can be saved goes first, as on leaving; the removal then takes the age group as saved.
        this.autosave({ leaving: true });
        // Remove is offered only for a saved age group (canRemoveAgeGroup), with its id (the casts).
        this.asking = ask(/** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id), this.removeQuestion(/** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id)));
        this.focusNext = '[data-confirm-remove]';
    }

    keepAgeGroup() {
        this.asking = NOT_ASKING;
        this.focusNext = '[data-action="remove-age-group"]';
    }

    /** @param {KeyboardEvent} event */
    removeKey(event) {
        if (escapeKeeps(event)) this.keepAgeGroup();
    }

    /** Remove: the one removal, with its own token; the door takes the links and clears programs (ROOMS-47). */
    removeAgeGroup() {
        // Asked only about a saved age group (askRemove), with its id (the cast).
        const id = /** @type {Id} */ (/** @type {Chosen} */ (this.chosen).id);
        this.asking = NOT_ASKING;
        const name = nameOf(this.findAgeGroup(id));
        this.removedNames = { ...this.removedNames, [id]: name };
        const out = send(this.removals, { type: 'removeRecord', kind: 'ageGroup', id }, { id, name }, 'rooms');
        this.removals = out.saves;
        this.status = 'Removing…';
        this.focusNext = '[data-editor-title]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    get hasErrors() {
        return Object.keys(this.errors).length > 0;
    }

    /**
     * @param {Id | null | undefined} id
     * @returns {Room | undefined}
     */
    findRoom(id) {
        return this.roomList.find((r) => r.id === id);
    }

    /**
     * @param {Id | null | undefined} id
     * @returns {AgeGroup | undefined}
     */
    findAgeGroup(id) {
        return this.groupList.find((g) => g.id === id);
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event a room's row, or a setup-needs link (data-id) */
    chooseRoom(event) {
        // A row is drawn only for a room in the records, and a setup-needs link's id comes from a room in
        // the records too (kvellRoundUp) (the cast).
        const room = /** @type {Room} */ (this.findRoom(event.currentTarget.dataset.id));
        this.open({ kind: 'room', id: room.id }, roomDraft(room), rowOf({ kind: 'room', id: room.id }));
    }

    /**
     * ROOMS-712 (D210): a room's heading on the usual-rooms board opens its details, as its row does.
     * @param {CustomEvent<{ roomId: Id }>} event
     */
    openBoardRoom(event) {
        const room = this.findRoom(event.detail.roomId);
        // Closing it puts focus back on that heading (boardRoom), never on the board as a whole.
        if (room) this.open({ kind: 'room', id: room.id }, roomDraft(room), `${BOARD_ROOM}${room.id}`);
    }

    /**
     * ROOMS-705, ROOMS-713: a move on the board, or a change made in the teacher's card, sent as the screen's own
     * changes are.
     * @param {CustomEvent<{ change: unknown }>} event
     */
    passBoardSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /**
     * The other asks, passed on as they are: the teacher's card's "Open their week", and the records of a move's
     * first day (ROOMS-707).
     * @param {CustomEvent} event
     */
    passBoardEvent(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent(event.type, { detail: event.detail }));
    }

    /** @param {{ currentTarget: { dataset: { id: Id } } }} event an age group's row, or a setup-needs link (data-id) */
    chooseAgeGroup(event) {
        // A row is drawn only for an age group in the records, and a setup-needs link's id comes from an
        // age group in the records too (kvellRoundUp) (the cast).
        const group = /** @type {AgeGroup} */ (this.findAgeGroup(event.currentTarget.dataset.id));
        this.open({ kind: 'ageGroup', id: group.id }, ageGroupDraft(group), rowOf({ kind: 'ageGroup', id: group.id }));
    }

    addRoom() {
        // Number.isInteger keeps only whole numbers (the cast).
        const orders = /** @type {number[]} */ (this.roomList.map((r) => r.displayOrder).filter(Number.isInteger));
        // One after the last, but never past the highest display order Salesforce takes (ROOMS-5).
        const next = orders.length ? Math.min(Math.max(...orders) + 1, 9999) : 1;
        this.open({ kind: 'room', id: null }, roomDraft({ displayOrder: next, active: true }), 'bar:add-room');
    }

    addAgeGroup() {
        this.open({ kind: 'ageGroup', id: null }, ageGroupDraft({}), 'bar:add-age-group');
    }

    /**
     * Open an editor. The one open before is finished first (what can be saved is sent) and its
     * draft kept if it isn't saved; a draft kept for this one comes back, checked again at once:
     * its errors show, or it is sent now (SHOW-134).
     * @param {Chosen} chosen
     * @param {RoomValues | AgeGroupValues} draft
     * @param {string | null} opener
     */
    open(chosen, draft, opener) {
        // A teacher's card open goes as Close does, what it can't save kept and said, unless the room has more to say (D225).
        const card = this.card;
        const wasOpen = this.cardTold.open;
        card?.close();
        const cardSaid = wasOpen ? this.cardTold.status : '';
        this.openChosen(chosen, draft, opener);
        if (cardSaid && !this.status) this.status = cardSaid;
    }

    /**
     * @param {Chosen} chosen
     * @param {RoomValues | AgeGroupValues} draft
     * @param {string | null} opener
     */
    openChosen(chosen, draft, opener) {
        this.putAway();
        this.asking = NOT_ASKING;
        this.chosen = chosen;
        this.opener = opener;
        this.focusNext = '[data-editor-title]';
        // A new one being made when the admin left, made since: it comes back as that room (or age
        // group), never as a second Add, and what was typed after the press goes to it.
        const list = chosen.kind === 'room' ? this.roomList : this.groupList;
        /** @param {Kept} keptEd */
        const found = (keptEd) => {
            // madeFrom asks only of a draft being made, which has its making (the cast).
            const made = !chosen.id && madeFrom(keptEd, list, (r) => nameOf(r) === /** @type {Making} */ (keptEd.making).name);
            if (!made) return null;
            const stored = chosen.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
            return { key: keyOf({ kind: chosen.kind, id: made.id }), id: made.id, ed: { draft: { ...keptEd.draft, id: made.id }, baseline: stored } };
        };
        const opened = openEditor(this.session, keyOf(chosen), draft, found);
        this.session = opened.session;
        // Its save still waiting (from before it was closed): answered here, nothing sent twice.
        if (opened.waiting) return;
        if (opened.adopted) {
            // found gives the id of the one made with what it adopts (the cast).
            this.chosen = { kind: chosen.kind, id: /** @type {Adopted & { id: Id }} */ (opened.adopted).id };
            this.opener = rowOf(this.chosen);
            this.autosave({ leaving: true });
            return;
        }
        const keptEd = opened.kept;
        if (!keptEd) return;
        if (chosen.id) this.refresh();
        const dropped = this.dropGone();
        this.autosave({ leaving: true });
        if (dropped) {
            this.status = isWaiting(this.editing) ? `${dropped} ${SAVING}` : dropped;
            return;
        }
        const what = word(chosen.kind === 'room' ? 'room' : 'ageGroup', this.words);
        if (keptEd.making) {
            // Its press was made, and it isn't in the list: it may have been refused, or its answer missed.
            this.status = `The new ${what} may not have been added. Please check before adding it again.`;
        } else if (heldReason(this.editing) === 'refused') {
            // Refused before: nothing is sent again until the admin edits it or presses Try again.
            // The editor just opened, so there is a draft (the cast).
            this.status = `${String(/** @type {Draft} */ (this.draft).name ?? '').trim() || this.editorTitle} wasn't saved.`;
        } else if (notSaved(this.editing) && hasErrors(this.errors) && !this.status) {
            this.status = "Not saved yet. Please check what's marked.";
        }
    }

    /**
     * The open editor goes: what can be saved is sent first, and a draft that can't be is kept for
     * when the same one is opened again. Returns the words said when one is kept.
     */
    putAway() {
        if (!this.editing) return '';
        this.autosave({ leaving: true });
        const out = putAway(this.session);
        this.session = out.session;
        return out.kept ? this.keptNote : '';
    }

    get keptNote() {
        const what = word(this.isRoomEditor ? 'room' : 'ageGroup', this.words);
        // Said only as the open editor goes, so one is chosen (the cast).
        if (!/** @type {Chosen} */ (this.chosen).id) return `The new ${what} isn't added yet.`;
        return `Your changes to ${this.editorTitle} aren't saved yet.`;
    }

    /** The editor closes; focus goes back to the button that opened it, so nobody loses their place. */
    close() {
        // A room still in the records whose row the search now hides gives its focus to Add room (ROOMS-15).
        const id = this.chosen?.kind === 'room' ? this.chosen.id : null;
        const hidden = Boolean(id && this.findRoom(id) && !this.rooms.some((r) => r.id === id));
        // ROOMS-741: a row in a folded list gives its focus to that list's heading, which is in view.
        const list = this.chosen?.kind === 'room' ? 'rooms' : 'ageGroups';
        const folded = Boolean(this.chosen && this.opener === rowOf(this.chosen) && !this.foldOf(list).open);
        // A save still waiting is handed to the screen, which says its answer once it comes.
        this.session = closeEditor(this.session);
        this.asking = NOT_ASKING;
        this.chosen = null;
        // Opened from the board's heading, it goes back there, whatever the lists show (ROOMS-712, ROOMS-741).
        const fromBoard = Boolean(this.opener?.startsWith(BOARD_ROOM));
        this.focusNext = fromBoard ? this.opener : folded ? `[data-fold="${list}"]` : hidden ? 'bar:add-room' : this.opener;
    }

    /**
     * A key typed: kept in the draft, and that field's error goes (both nap times', or both hours', together). Nothing is sent yet.
     * @param {{ target: { dataset: { field: string }, type?: string, checked?: boolean, value: string } }} event a field of the editor (data-field), or a time field's `change`
     */
    edit(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        // The fields are shown only with an editor open (the cast).
        this.session = type(/** @type {Session & { editing: Editor }} */ (this.session), field, value, [NAP_TIMES, HOURS]);
    }

    /**
     * A field finished (left, ticked, or a time chosen): kept, and the change saves if it can (SHOW-134).
     * @param {{ target: { dataset: { field: string }, type?: string, checked?: boolean, value: string } }} event a field of the editor (data-field), or a time field's `change`
     */
    finishField(event) {
        this.edit(event);
        this.autosave();
    }

    /** @param {{ target: { dataset: { id: Id }, checked: boolean } }} event an age group's tick in a room's editor (data-id) */
    toggleAgeGroup(event) {
        const { id } = event.target.dataset;
        // The ticks are shown only in a room's editor, which holds a room's draft (the casts).
        const ids = /** @type {RoomValues} */ (this.draft).ageGroupIds.filter((x) => x !== id);
        this.session = type(/** @type {Session & { editing: Editor }} */ (this.session), 'ageGroupIds', event.target.checked ? [...ids, id] : ids);
        this.autosave();
    }

    /**
     * Send the draft if it has changes and can be saved, as the one change Save used to send
     * (kvellAutosave). `byHand` (Enter, Try again) moves focus to the first field in error;
     * `leaving` never sends again a draft just refused and unchanged since.
     */
    autosave({ byHand = false, leaving = false } = {}) {
        if (!this.editing) return;
        // An editor is open only with one chosen (the cast, here and below).
        const kind = /** @type {Chosen} */ (this.chosen).kind;
        const list = kind === 'room' ? this.roomList : this.groupList;
        // ROOMS-48: a room's save never names an age group that is gone.
        const dropped = this.dropGone();
        // `leaving` is not one of finish's options: it is read here, through touchedOnly; sent along, it
        // is ignored (the cast).
        const { session, change } = saveEditor(this.session, /** @type {FinishOptions} */ ({
            // A room's editor holds a room's draft and an age group's an age group's (roomDraft,
            // ageGroupDraft); a field's error is there only when it says something (the casts).
            check: (d) => /** @type {Checked} */ (kind === 'room' ? checkRoom(/** @type {RoomDraft} */ (d), this.words, this.data?.center ?? {}) : checkAgeGroup(/** @type {AgeGroupDraft} */ (d), this.words)),
            change: (record) => ({ type: 'saveRecord', kind, record }),
            about: { kind, isNew: !/** @type {Chosen} */ (this.chosen).id, known: idsOf(list), key: keyOf(/** @type {Chosen} */ (this.chosen)) },
            name: String(/** @type {Draft} */ (this.draft).name ?? '').trim(),
            prefix: 'rooms',
            leaving,
            byHand,
            // A new one is made only by its press (Add room, Add age group); its edits after that save themselves.
            explicit: !/** @type {Chosen} */ (this.chosen).id,
            // As the admin works, only the fields they changed show errors; Enter, Try again and
            // a kept draft coming back show every one.
            touchedOnly: !byHand && !leaving
        }));
        this.session = session;
        if (dropped) this.status = `${dropped}${change ? ` ${session.status}` : ''}`;
        if (change) {
            this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
            return;
        }
        if (byHand) this.focusFirstError();
    }

    /** The first field in error in the form's own order, so focus never skips one. */
    focusFirstError() {
        // The template is this component's shadow root, and the selector names the form's fields, each
        // with its data-field (the casts).
        const inputs = [.../** @type {NodeListOf<HTMLElement & { dataset: { field: string } }>} */ (/** @type {ShadowRoot} */ (this.template).querySelectorAll('form [data-field]'))];
        const first = firstInError(inputs.map((input) => input.dataset.field), this.errors);
        inputs.find((input) => input.dataset.field === first)?.focus();
    }

    /** Enter in a field: the change saves now, or focus goes to what needs fixing; a new one is made only by its own press. */
    /** @param {Event} event */
    save(event) {
        event.preventDefault();
        // Enter is in the editor's fields, shown only with one chosen (the cast).
        if (!/** @type {Chosen} */ (this.chosen).id) {
            this.autosave();
            this.focusFirstError();
            return;
        }
        this.autosave({ byHand: true });
    }

    /** Add room (or Add age group): the new one is made now, once, or focus goes to what needs fixing. */
    addNew() {
        this.autosave({ byHand: true });
    }

    /** The new one's press names what it makes: "Add room", "Add age group" (the center's words). */
    get addNewLabel() {
        return `Add ${word(this.isRoomEditor ? 'room' : 'ageGroup', this.words)}`;
    }

    get isNewRecord() {
        // Boolean(this.chosen) checked there is one (it doesn't narrow) (the cast).
        return Boolean(this.chosen) && !/** @type {Chosen} */ (this.chosen).id;
    }

    get showActions() {
        return this.isNewRecord || this.isHeld;
    }

    /** "One thing to fix before saving." (kvellFieldErrors), said politely, never as an alert. */
    get errorSummary() {
        return summaryWords(this.errors);
    }

    /** After a refusal: the same change sent once more. */
    tryAgain() {
        this.autosave({ byHand: true });
    }

    /**
     * Cancel puts back what is saved and keeps the panel open; a new one not saved yet has nothing
     * to go back to, so its panel closes. Focus stays in the form (or returns to Add).
     */
    cancel() {
        // Cancel is shown only in the editor, with one chosen (the casts).
        if (!/** @type {Chosen} */ (this.chosen).id) {
            letGo(keyOf(/** @type {Chosen} */ (this.chosen)));
            this.close();
            return;
        }
        // Cancel is shown only with an editor open (the cast).
        this.session = cancelEditor(/** @type {Session & { editing: Editor }} */ (this.session));
        this.focusNext = '[data-editor-title]';
    }

    /** Close (or Escape) puts the panel away, saying when a draft is kept unsaved, and returns focus to the row. */
    closePanel() {
        const note = this.putAway();
        this.close();
        if (note) this.status = note;
    }

    /** @param {KeyboardEvent} event */
    handleKey(event) {
        if (event.key === 'Escape') this.closePanel();
    }

    /** Its week, at once (SHOW-35): what can be saved is sent first, and a draft that can't be is kept. */
    /** @param {Event & { currentTarget: { dataset: { id: Id } } }} event the open room's "Open its week" (data-id) */
    openWeek(event) {
        const roomId = event.currentTarget.dataset.id;
        this.putAway();
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'room', roomId } }));
    }
}

/**
 * Where a room's or age group's draft is kept while the admin is away: "rooms:room:r1", "rooms:ageGroup:new".
 * @type {(chosen: { kind: Kind, id?: Id | null }) => string}
 */
const keyOf = ({ kind, id }) => `rooms:${kind}:${id ?? 'new'}`;

/** A list row: a button like the Teachers and Leave rows (D68), shaded with a full outline when chosen (D73). */
/**
 * The selector of a room's or age group's row button.
 * @type {(chosen: { kind: Kind, id?: Id | null }) => string}
 */
const rowOf = ({ kind, id }) => `[data-list="${kind === 'room' ? 'rooms' : 'ageGroups'}"] button.kv-row[data-id="${id}"]`;

/** The opener of a room opened from its heading on the usual-rooms board, before the room's id (ROOMS-712). */
const BOARD_ROOM = 'board-room:';

/** @type {(chosen: boolean) => string} */
const rowClass = (chosen) => `kv-row kv-focus${chosen ? ' kv-selected' : ''}`;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "nap 12:00 to 2:00 PM" (AM or PM said once when both share it), "no nap", or that the times aren't usable. */
/**
 * @param {Room} room
 * @param {CenterWords} words
 * @returns {string}
 */
function napShort(room, words) {
    const { napStart, napEnd } = room;
    const nap = word('nap', words);
    if (!napStart && !napEnd) return `no ${nap}`;
    // Both read as times just before, so both are there (the casts).
    if (!TIME.test(napStart ?? '') || !TIME.test(napEnd ?? '') || /** @type {string} */ (napEnd) <= /** @type {string} */ (napStart)) return `check ${nap} times`;
    const [start, end] = [clock(napStart), clock(napEnd)];
    const same = start.slice(-2) === end.slice(-2);
    return `${nap} ${same ? start.slice(0, -3) : start} to ${end}`;
}

/** @type {(v: unknown) => string} */
const text = (v) => (v === null || v === undefined ? '' : String(v));

/**
 * @param {Partial<Room>} room
 * @returns {RoomValues}
 */
function roomDraft(room) {
    return {
        id: room.id ?? null,
        name: room.name ?? '',
        displayOrder: text(room.displayOrder),
        childCount: text(room.childCount),
        napStart: room.napStart ?? '',
        napEnd: room.napEnd ?? '',
        openTime: room.openTime ?? '',
        closeTime: room.closeTime ?? '',
        active: room.active !== false,
        ageGroupIds: [...(room.ageGroupIds ?? [])]
    };
}

/**
 * @param {Partial<AgeGroup>} group
 * @returns {AgeGroupValues}
 */
function ageGroupDraft(group) {
    return {
        id: group.id ?? null,
        name: group.name ?? '',
        childrenPerTeacher: text(group.childrenPerTeacher),
        napChildrenPerTeacher: text(group.napChildrenPerTeacher)
    };
}
