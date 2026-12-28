import { LightningElement, api } from 'lwc';
import { roomsSummary } from 'c/kvellSummary';
import { plain } from 'c/kvellSearch';
import { word, Word, count } from 'c/kvellWords';
import { sheetOf, hasPiece } from 'c/kvellKinds';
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
import type { Records, Id, DateText, Room, AgeGroup } from 'kvell/types';
import type { Saves, Answer, Settled } from 'c/kvellSaveTracker';
import type { Session, Adopted } from 'c/kvellEditorSession';
import type { Editor, Answered, Kept, Making, Checked, FinishOptions } from 'c/kvellAutosave';
import type { Asking } from 'c/kvellAskFirst';
import type { Values } from 'c/kvellDraft';
import type { CenterWords } from 'c/kvellWords';
import type { RoomDraft, AgeGroupDraft } from 'c/kvellRoomFacts';
import type { Person } from 'c/kvellPersonDesk';

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const NAP_TIMES = ['napStart', 'napEnd']; // judged together, so changing one clears both their errors
const HOURS = ['openTime', 'closeTime']; // a room's own hours, judged together too (ROOMS-40)

export type Kind = 'room' | 'ageGroup';

/** the room or age group open: id null for a new one */
export type Chosen = { kind: Kind, id: Id | null };

/** a room or age group asked for by roomId or ageGroupId */
export type Wanted = { kind: Kind, id: Id };

/** a room in the editor's shape (roomDraft) */
export type RoomValues = { id: Id | null, name: string, displayOrder: string, childCount: string, napStart: string, napEnd: string,
  openTime: string, closeTime: string, active: boolean, ageGroupIds: Id[] };

/** an age group in the editor's shape (ageGroupDraft) */
export type AgeGroupValues = { id: Id | null, name: string, childrenPerTeacher: string, napChildrenPerTeacher: string };

/** the open editor's draft: a room's or an age group's */
export type Draft = Partial<RoomValues & AgeGroupValues>;

/** a room in the list */
export type RoomRow = { id: Id, name: string, className: string, pressed: string, group: string, facts: string, inactive: boolean,
  notSaved: boolean };

/** a field of the editor, tied to its hint and error */
export type Field = { key: string, label: string, value: unknown, hint: string, hintId: string | null, error: string, errorId: string,
  invalid: string, describedBy: string | null, placeholder?: string };

/** an editor's save answered, sent by autosave with its kind */
export type SavedRoom = Answered & { kind: Kind, again?: boolean };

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
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellRooms extends LightningElement {
    // The host owns a director-led group's details and home placements.
    @api assignmentEditor = false;
    openAssignment(kind: Kind, id: Id) {
        this.dispatchEvent(new CustomEvent('editassignment', { detail: { kind, id } }));
    }
    passPlacement(event: CustomEvent) {
        this.dispatchEvent(new CustomEvent('placement', { detail: event.detail }));
    }
    @api today: DateText | undefined;
    /** TEACH-58, TEACH-662: a new school year's first day while one is prepared, for the teacher's card (D225). */
    @api from: DateText | '' = '';
    @api person: Person | null | undefined; // DATA-82: the open teacher's jobs elsewhere (kvellPersonDesk), for their card
    _saved: Answer | undefined;

    records: Records | undefined;
    chosen: Chosen | null = null; // { kind: 'room' | 'ageGroup', id } (id null = new)
    session: Session = NO_SESSION; // the open editor, saves of editors closed while they waited, and the status line (kvellEditorSession)
    opener: string | null = null; // the selector of the button that opened the editor
    focusNext: string | null = null; // what to focus once the screen has drawn
    wanted: Wanted | null = null; // { kind, id }: a room or age group asked for by roomId or ageGroupId, chosen once it is in the records
    @api query = ''; // what is typed in the screen's one search: the rooms list keeps the rooms it names (ROOMS-15, D155)
    asking: Asking | null = NOT_ASKING; // the age group asking "Remove it?" (kvellAskFirst, ROOMS-46)
    removals: Saves = NO_SAVES; // age group removals sent and not yet answered (ROOMS-46)
    /**
     * Looked up only by the id of an age group the open room's draft names, a record's id, never a name
     * every object has.
     */
    removedNames: Readonly<Record<Id, string>> = {}; // id -> name of the age groups removed here, to name them once they are gone (ROOMS-48)
    folds: { ageGroups: boolean, rooms: boolean } = { ageGroups: false, rooms: false }; // which list the admin has open (ROOMS-740); an empty one is open

    get editing() {
        return this.session.editing;
    }

    get status() {
        return this.session.status;
    }
    set status(value: string) {
        this.session = say(this.session, value);
    }

    /** New records never settle a save: only the answer to its token does (see `saved`). */
    @api
    get data() {
        return this.records;
    }
    set data(value: Records | undefined) {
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
    /**
     * @param value nothing until a save is answered
     */
    set saved(value: Answer | undefined) {
        this.hearSaved(value);
        // What a refusal just put on the line, which the frame says too (kvellAutosave's lineWords).
        this.answerSaid = value?.ok === false ? this.status : null;
    }

    /** What a refusal just answered put on the status line (SHOW-134), or null. */
    answerSaid = (null as string | null);

    hearSaved(value: Answer | undefined) {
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
        const { settled } = heard as { settled: SavedRoom | null };
        if (!settled) return;
        if (heard.away) {
            // A change finished after it, kept when its editor went, goes now (SHOW-134).
            if (heard.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: heard.change } }));
            if (settled.isNew && settled.ok) this.rekeyMade(settled);
            return;
        }
        // Answered by the open editor (one away returned above), so it is open (the cast).
        const st = this.editing as Editor;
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
                letGo(keyOf(this.chosen as Chosen));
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
     */
    answerRemoval(value: Answer | undefined): boolean {
        // Every removal is sent by removeAgeGroup with its id and name (the cast).
        const { saves, settled } = settle(this.removals, value) as { saves: Saves, settled: (Settled & { id: Id, name: string }) | null };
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
        const kind = (this.chosen as Chosen).kind;
        // making was checked at the top, which the checker doesn't carry into the function (the cast).
        const made = madeFrom(st, kind === 'room' ? this.roomList : this.groupList, (r) => nameOf(r) === (st.making as Making).name);
        if (!made) return;
        this.chosen = { kind, id: made.id };
        const stored = kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        this.session = say(rekey(this.session, keyOf(this.chosen), { ...resume({ draft: { ...st.ed.draft, id: made.id }, baseline: stored }), status: SAVED }), SAVED);
        this.opener = rowOf(this.chosen);
        this.autosave();
    }

    /** The open room or age group as the records hold it now, in the editor's shape (null for a new one). */
    storedDraft(): RoomValues | AgeGroupValues | undefined {
        if (!this.chosen?.id) return undefined;
        const room = this.chosen.kind === 'room';
        const record = room ? this.findRoom(this.chosen.id) : this.findAgeGroup(this.chosen.id);
        if (!record) return undefined;
        return room ? roomDraft(record) : ageGroupDraft(record);
    }

    /** A new one made after its editor went: a change kept after it moves to the one made, to send from there. */
    rekeyMade(settled: SavedRoom) {
        const from = keyOf({ kind: settled.kind, id: null });
        // Only this screen keeps drafts under its keys, each an edited draft (the cast).
        const later = kept(from) as Kept | null | undefined;
        const list = settled.kind === 'room' ? this.roomList : this.groupList;
        const made = madeBy(list, settled.known, (r) => nameOf(r) === settled.name);
        if (!later || !made) return;
        letGo(from);
        const stored = settled.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        keep(keyOf({ kind: settled.kind, id: made.id }), { draft: { ...later.draft, id: made.id }, baseline: stored });
    }

    /** The new one that arrived: its editor now changes it, keeping what was typed since. */
    becomeMade(settled: SavedRoom, made: Room | AgeGroup) {
        const stored = settled.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        const typedSince = !sameValues(this.draft, settled.draft);
        const draft = settled.ok && !typedSince ? stored : { ...this.draft, id: made.id };
        this.chosen = { kind: settled.kind, id: made.id };
        // Asked only with the open editor's answer (the cast).
        this.session = rekey(this.session, keyOf(this.chosen), { ...(this.editing as Editor), ed: { ...edited(stored), draft } });
        // Focus stays where the admin is working (SHOW-134); Close then returns it to the new row.
        this.opener = rowOf(this.chosen);
    }

    /** The room asked for (until it is chosen), or the room being changed. */
    @api
    get roomId() {
        return this.idOf('room');
    }
    set roomId(value: Id | null | undefined) {
        this.want('room', value);
    }

    /** The age group asked for (until it is chosen), or the age group being changed. */
    @api
    get ageGroupId() {
        return this.idOf('ageGroup');
    }
    set ageGroupId(value: Id | null | undefined) {
        this.want('ageGroup', value);
    }

    idOf(kind: Kind): Id | null {
        const at = this.wanted ?? this.chosen;
        return at?.kind === kind ? at.id : null;
    }

    want(kind: Kind, id: Id | null | undefined) {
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
        this.open(wanted as Wanted, room ? roomDraft(record) : ageGroupDraft(record), rowOf(wanted as Wanted));
        this.focusNext = null;
    }

    connectedCallback() {
        // Saves handed to the frame when this screen last went, still waiting: back here, so a
        // room opened again takes its save back rather than send it twice (SHOW-134).
        this.session = arrive(this.session, 'rooms:');
        window.addEventListener('beforeprint', this.beforePrint);
        window.addEventListener('afterprint', this.afterPrint);
    }

    /**
     * the lists open before the browser's Print opened both (PRINT-1)
     */
    foldsBeforePrint: { ageGroups: boolean, rooms: boolean } | null = null;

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
            const board = (this.template as ShadowRoot).querySelector('c-kvell-usual-rooms') as (HTMLElement & { roomHead: (id: Id) => HTMLElement | null }) | null;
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
        const target = (this.template as ShadowRoot).querySelector(this.focusNext) as HTMLElement | null;
        this.focusNext = null;
        if (target) target.focus();
    }

    get words() {
        return this.data?.words;
    }

    /** KIND-10: the nap's boxes and words are there only where the sheet has a nap. */
    get hasNap() {
        return hasPiece(sheetOf(this.data?.center), 'nap');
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
     */
    foldOf(list: 'ageGroups' | 'rooms'): { open: boolean, held: boolean, hidden: boolean, expanded: string, titleLabel: string | undefined } {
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
     * @param event a list's heading (data-fold)
     */
    toggleFold(event: { currentTarget: { dataset: { fold: 'ageGroups' | 'rooms' } } }) {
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

    get rooms(): RoomRow[] {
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
                facts: this.assignmentEditor
                    ? String(new Set((this.data?.usualBlocks ?? []).filter(b => b.roomId === room.id).map(b => b.teacherId)).size) + ' staff'
                    : [childText(room.childCount, w), this.hasNap ? napShort(room, w) : '', this.ownHoursText(room)].filter(Boolean).join(' · '),
                inactive: room.active === false,
                notSaved: this.keptHere.has(keyOf({ kind: 'room', id: room.id }))
            };
        });
    }

    /** A room's own hours, said only when it has them: "6:30 AM to 6:00 PM" (ROOMS-41). */
    ownHoursText(room: Room): string {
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
        const groups: Map<string, RoomRow[]> = new Map();
        for (const room of this.rooms) {
            if (!groups.has(room.group)) groups.set(room.group, []);
            // Set just above when it wasn't there (the cast).
            (groups.get(room.group) as RoomRow[]).push(room);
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
            const napRatio = nap === null || nap === undefined || (nap as unknown) === '' ? 'same' : ratioOf(nap);
            return {
                id: group.id,
                name: nameOf(group),
                className: rowClass(chosen),
                pressed: String(chosen),
                facts: this.assignmentEditor ? count(using, 'room', w) : `${ratioOf(group.childrenPerTeacher)}${this.hasNap ? `, ${word('nap', w)} ${napRatio}` : ''} · used by ${count(using, 'room', w)}`,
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
     */
    get bar(): import('c/kvellBar').Bar {
        const room = { key: 'add-room', label: this.addRoomLabel };
        const group = { key: 'add-age-group', label: this.addAgeGroupLabel };
        return { actions: this.hasAgeGroups ? [{ ...room, main: true }, group] : [{ ...group, main: true }, room], picks: this.boardPicks };
    }

    // ---------- the board's two pick lists, in the top bar (D258, D260; ROOMS-717, ROOMS-718) ----------

    /**
     * the weekday the board's counts are on; null for every day (ROOMS-703). Not kept once Rooms is left.
     */
    boardDay: number | null = null;
    /**
     * the age group whose rooms the board shows; null for all of them (ROOMS-718). Not kept once Rooms is left.
     */
    boardAgeGroup: Id | null = null;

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
     */
    get boardPicks(): import('c/kvellBar').BarPick[] {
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

    /** A choice in one of the board's pick lists in the top bar (D260). */
    @api
    barPick(key: string, value: string) {
        if (key === 'day') this.boardDay = Number(value) || null;
        else if (key === 'ageGroup') this.boardAgeGroup = value || null;
    }

    /** A press in the top bar (D218). */
    @api
    barAction(key: string) {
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

    isChosen(kind: Kind, id: Id | null | undefined): boolean {
        return Boolean(this.chosen && this.chosen.kind === kind && this.chosen.id === id);
    }

    // ---------- the editor ----------

    get hasEditor() {
        return Boolean(this.editing);
    }

    get draft(): Draft | null {
        // Every draft opened here is a room's or an age group's in the editor's shape (roomDraft,
        // ageGroupDraft), and typing puts a box's text or a tick in its field (the cast).
        return (this.editing?.ed.draft ?? null) as Draft | null;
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
        if (!(this.chosen as Chosen).id) return `New ${word(this.isRoomEditor ? 'room' : 'ageGroup', w)}`;
        // A saved one, so it has its id (the casts).
        return nameOf(this.isRoomEditor ? this.findRoom((this.chosen as Chosen).id as Id) : this.findAgeGroup((this.chosen as Chosen).id as Id));
    }

    /** The muted kind line under a saved one's name ("Room", "Age group"); a new one's title says it. */
    get editorKind() {
        // Shown only in the editor, with one chosen (the cast).
        if (!(this.chosen as Chosen).id) return '';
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

    /** What the teacher's card last told the screen (its `cardchange`). */
    cardTold: { teacherId: Id | null, open: boolean, title: string, status: string, kept: string } = { teacherId: null, open: false, title: '', status: '', kept: '' };

    /**
     * @returns the teacher's card
     */
    get card(): (HTMLElement & { data?: Records, saved?: unknown, open: (id: Id, how?: { folded?: boolean }) => void, close: () => void }) | null {
        // The template is this component's shadow root (the cast).
        return (this.template as ShadowRoot).querySelector('c-kvell-teacher-card');
    }

    /**
     * A card's name on the board: the room or age group open goes (put away as choosing another does), and that
     * teacher's card opens in the panel.
     */
    openTeacher(event: CustomEvent<{ teacherId: Id }>) {
        if (this.assignmentEditor) return this.dispatchEvent(new CustomEvent('openteacher', { detail: event.detail }));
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
     */
    cardChange(event: CustomEvent<{ teacherId: Id | null, open: boolean, title: string, status: string, kept: string }>) {
        const was = this.cardTold.status;
        this.cardTold = event.detail;
        if (!event.detail.open && event.detail.status && event.detail.status !== was) this.status = event.detail.status;
    }

    /**
     * ROOMS-712: where focus goes back to when the card closes: the card's name on the board that opened it (or,
     * redrawn under another, that teacher's card there).
     */
    teacherBack = (teacherId: Id | null): Element | null => {
        // The template is this component's shadow root (the cast).
        const board = (this.template as ShadowRoot).querySelector('c-kvell-usual-rooms') as (HTMLElement & { cardName: (id: Id) => HTMLElement | null }) | null;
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
        return this.isRoomEditor ? (this.chosen as Chosen).id : null;
    }

    get openWeekLabel() {
        // Shown only for a saved room (weekRoomId), so one is chosen, with its id (the casts).
        return `Open its week: ${nameOf(this.findRoom((this.chosen as Chosen).id as Id))}`;
    }

    /** SHOW-150 (D155): what is fixed here, with nothing chosen, only when there is any. */
    get summaryShown() {
        return !this.assignmentEditor && !this.hasEditor && !this.cardTold.open && this.summary.count > 0;
    }

    get summary() {
        // With no today it finds nothing (needsOn), so a missing one is safe (the cast).
        return roomsSummary(this.data, this.today as DateText);
    }

    /** Each field's label, value, error and the ids that tie them together for screen readers. */
    get fields() {
        const w = this.words;
        // Read only by the editor, shown only with a draft (the cast).
        const d = this.draft as Draft;
        const field: (key: keyof Draft, label: string, hint?: string, required?: boolean) => Field = (key, label, hint = '', required = false) => ({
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
        const blankAs: (f: Field, placeholder: string) => Field = (f, placeholder) => ({ ...f, placeholder });
        if (this.isRoomEditor) {
            return {
                name: field('name', 'Name', '', true),
                displayOrder: field('displayOrder', 'Display order', 'Lower numbers come first.'),
                childCount: field('childCount', `${Word('child', w)} count`, `The most ${word('children', w)} in the ${word('room', w)}.`, true),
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

    /** The center's time a blank one stands for (ROOMS-40). */
    centerTime(key: 'openTime' | 'closeTime'): string {
        const time = this.data?.center?.[key];
        return TIME.test(time ?? '') ? clock(time) : '';
    }

    get draftActive() {
        // Shown only in a room's editor, which holds a room's draft (the cast).
        return (this.draft as RoomValues).active;
    }

    get ageGroupChoices() {
        return this.youngestFirst.map((g) => ({
            id: g.id,
            label: `${nameOf(g)} (${ratioOf(g.childrenPerTeacher)})`,
            // Shown only in a room's editor, which holds a room's draft (the cast).
            checked: (this.draft as RoomValues).ageGroupIds.includes(g.id)
        }));
    }

    get ageGroupLegend() {
        return Word('ageGroups', this.words);
    }

    get noAgeGroupNote() {
        if (!this.hasAgeGroups) return this.noAgeGroupsText;
        // Shown only in a room's editor, which holds a room's draft (the cast).
        if ((this.draft as RoomValues).ageGroupIds.length === 0) return `Needs its ${word('ageGroup', this.words)} before it can be planned.`;
        return '';
    }

    get mixedNote() {
        // Shown only in a room's editor, which holds a room's draft (the cast).
        return (this.draft as RoomValues).ageGroupIds.length > 1 ? `The strictest ${word('ratio', this.words)} applies.` : '';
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
        this.session = type(this.session as Session & { editing: Editor }, 'ageGroupIds', ids.filter((id) => !gone.includes(id)));
        const w = this.words;
        // A room's editor is open (checked at the top), so there is a draft (the cast).
        const room = String((this.draft as Draft).name ?? '').trim() || this.editorTitle;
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
        return isAsked(this.asking, this.chosen?.id as Id);
    }

    get removeAsk() {
        // As isAskingRemove: no id asks nothing, so it gives '' (the cast).
        return questionFor(this.asking, this.chosen?.id as Id);
    }

    get removeAgeGroupLabel() {
        return `Remove ${word('ageGroup', this.words)}`;
    }

    /**
     * "Remove Pre-K? 7 rooms and 1 special program will be left without it."; "Remove Pre-K?" when
     * nothing uses it.
     */
    removeQuestion(id: Id): string {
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
        this.asking = ask((this.chosen as Chosen).id as Id, this.removeQuestion((this.chosen as Chosen).id as Id));
        this.focusNext = '[data-confirm-remove]';
    }

    keepAgeGroup() {
        this.asking = NOT_ASKING;
        this.focusNext = '[data-action="remove-age-group"]';
    }

    removeKey(event: KeyboardEvent) {
        if (escapeKeeps(event)) this.keepAgeGroup();
    }

    /** Remove: the one removal, with its own token; the door takes the links and clears programs (ROOMS-47). */
    removeAgeGroup() {
        // Asked only about a saved age group (askRemove), with its id (the cast).
        const id = (this.chosen as Chosen).id as Id;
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

    findRoom(id: Id | null | undefined): Room | undefined {
        return this.roomList.find((r) => r.id === id);
    }

    findAgeGroup(id: Id | null | undefined): AgeGroup | undefined {
        return this.groupList.find((g) => g.id === id);
    }

    /**
     * @param event a room's row, or a setup-needs link (data-id)
     */
    chooseRoom(event: { currentTarget: { dataset: { id: Id } } }) {
        if (this.assignmentEditor) return this.openAssignment('room', event.currentTarget.dataset.id);
        // A row is drawn only for a room in the records, and a setup-needs link's id comes from a room in
        // the records too (kvellRoundUp) (the cast).
        const room = this.findRoom(event.currentTarget.dataset.id) as Room;
        this.open({ kind: 'room', id: room.id }, roomDraft(room), rowOf({ kind: 'room', id: room.id }));
    }

    /** ROOMS-712 (D210): a room's heading on the usual-rooms board opens its details, as its row does. */
    openBoardRoom(event: CustomEvent<{ roomId: Id }>) {
        if (this.assignmentEditor) return this.openAssignment('room', event.detail.roomId);
        const room = this.findRoom(event.detail.roomId);
        // Closing it puts focus back on that heading (boardRoom), never on the board as a whole.
        if (room) this.open({ kind: 'room', id: room.id }, roomDraft(room), `${BOARD_ROOM}${room.id}`);
    }

    /**
     * ROOMS-705, ROOMS-713: a move on the board, or a change made in the teacher's card, sent as the screen's own
     * changes are.
     */
    passBoardSave(event: CustomEvent<{ change: unknown }>) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /**
     * The other asks, passed on as they are: the teacher's card's "Open their week", and the records of a move's
     * first day (ROOMS-707).
     */
    passBoardEvent(event: CustomEvent) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent(event.type, { detail: event.detail }));
    }

    /**
     * @param event an age group's row, or a setup-needs link (data-id)
     */
    chooseAgeGroup(event: { currentTarget: { dataset: { id: Id } } }) {
        if (this.assignmentEditor) return this.openAssignment('ageGroup', event.currentTarget.dataset.id);
        // A row is drawn only for an age group in the records, and a setup-needs link's id comes from an
        // age group in the records too (kvellRoundUp) (the cast).
        const group = this.findAgeGroup(event.currentTarget.dataset.id) as AgeGroup;
        this.open({ kind: 'ageGroup', id: group.id }, ageGroupDraft(group), rowOf({ kind: 'ageGroup', id: group.id }));
    }

    addRoom() {
        // Number.isInteger keeps only whole numbers (the cast).
        const orders = this.roomList.map((r) => r.displayOrder).filter(Number.isInteger) as number[];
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
     */
    open(chosen: Chosen, draft: RoomValues | AgeGroupValues, opener: string | null) {
        // A teacher's card open goes as Close does, what it can't save kept and said, unless the room has more to say (D225).
        const card = this.card;
        const wasOpen = this.cardTold.open;
        card?.close();
        const cardSaid = wasOpen ? this.cardTold.status : '';
        this.openChosen(chosen, draft, opener);
        if (cardSaid && !this.status) this.status = cardSaid;
    }

    openChosen(chosen: Chosen, draft: RoomValues | AgeGroupValues, opener: string | null) {
        this.putAway();
        this.asking = NOT_ASKING;
        this.chosen = chosen;
        this.opener = opener;
        this.focusNext = '[data-editor-title]';
        // A new one being made when the admin left, made since: it comes back as that room (or age
        // group), never as a second Add, and what was typed after the press goes to it.
        const list = chosen.kind === 'room' ? this.roomList : this.groupList;
        const found = (keptEd: Kept) => {
            // madeFrom asks only of a draft being made, which has its making (the cast).
            const made = !chosen.id && madeFrom(keptEd, list, (r) => nameOf(r) === (keptEd.making as Making).name);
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
            this.chosen = { kind: chosen.kind, id: (opened.adopted as Adopted & { id: Id }).id };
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
            this.status = `${String((this.draft as Draft).name ?? '').trim() || this.editorTitle} wasn't saved.`;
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
        if (!(this.chosen as Chosen).id) return `The new ${what} isn't added yet.`;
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
     * @param event a field of the editor (data-field), or a time field's `change`
     */
    edit(event: { target: { dataset: { field: string }, type?: string, checked?: boolean, value: string } }) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        // The fields are shown only with an editor open (the cast).
        this.session = type(this.session as Session & { editing: Editor }, field, value, [NAP_TIMES, HOURS]);
    }

    /**
     * A field finished (left, ticked, or a time chosen): kept, and the change saves if it can (SHOW-134).
     * @param event a field of the editor (data-field), or a time field's `change`
     */
    finishField(event: { target: { dataset: { field: string }, type?: string, checked?: boolean, value: string } }) {
        this.edit(event);
        this.autosave();
    }

    /**
     * @param event an age group's tick in a room's editor (data-id)
     */
    toggleAgeGroup(event: { target: { dataset: { id: Id }, checked: boolean } }) {
        const { id } = event.target.dataset;
        // The ticks are shown only in a room's editor, which holds a room's draft (the casts).
        const ids = (this.draft as RoomValues).ageGroupIds.filter((x) => x !== id);
        this.session = type(this.session as Session & { editing: Editor }, 'ageGroupIds', event.target.checked ? [...ids, id] : ids);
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
        const kind = (this.chosen as Chosen).kind;
        const list = kind === 'room' ? this.roomList : this.groupList;
        // ROOMS-48: a room's save never names an age group that is gone.
        const dropped = this.dropGone();
        // `leaving` is not one of finish's options: it is read here, through touchedOnly; sent along, it
        // is ignored (the cast).
        const { session, change } = saveEditor(this.session, {
            // A room's editor holds a room's draft and an age group's an age group's (roomDraft,
            // ageGroupDraft); a field's error is there only when it says something (the casts).
            check: (d) => ((kind === 'room' ? checkRoom(d as RoomDraft, this.words, this.data?.center ?? {}) : checkAgeGroup(d as AgeGroupDraft, this.words)) as Checked),
            change: (record) => ({ type: 'saveRecord', kind, record }),
            about: { kind, isNew: !(this.chosen as Chosen).id, known: idsOf(list), key: keyOf(this.chosen as Chosen) },
            name: String((this.draft as Draft).name ?? '').trim(),
            prefix: 'rooms',
            leaving,
            byHand,
            // A new one is made only by its press (Add room, Add age group); its edits after that save themselves.
            explicit: !(this.chosen as Chosen).id,
            // As the admin works, only the fields they changed show errors; Enter, Try again and
            // a kept draft coming back show every one.
            touchedOnly: !byHand && !leaving
        } as FinishOptions);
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
        const inputs = [...((this.template as ShadowRoot).querySelectorAll('form [data-field]') as NodeListOf<HTMLElement & { dataset: { field: string } }>)];
        const first = firstInError(inputs.map((input) => input.dataset.field), this.errors);
        inputs.find((input) => input.dataset.field === first)?.focus();
    }

    /** Enter in a field: the change saves now, or focus goes to what needs fixing; a new one is made only by its own press. */
    save(event: Event) {
        event.preventDefault();
        // Enter is in the editor's fields, shown only with one chosen (the cast).
        if (!(this.chosen as Chosen).id) {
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
        return Boolean(this.chosen) && !(this.chosen as Chosen).id;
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
        if (!(this.chosen as Chosen).id) {
            letGo(keyOf(this.chosen as Chosen));
            this.close();
            return;
        }
        // Cancel is shown only with an editor open (the cast).
        this.session = cancelEditor(this.session as Session & { editing: Editor });
        this.focusNext = '[data-editor-title]';
    }

    /** Close (or Escape) puts the panel away, saying when a draft is kept unsaved, and returns focus to the row. */
    closePanel() {
        const note = this.putAway();
        this.close();
        if (note) this.status = note;
    }

    handleKey(event: KeyboardEvent) {
        if (event.key === 'Escape') this.closePanel();
    }

    /** Its week, at once (SHOW-35): what can be saved is sent first, and a draft that can't be is kept. */
    /**
     * @param event the open room's "Open its week" (data-id)
     */
    openWeek(event: Event & { currentTarget: { dataset: { id: Id } } }) {
        const roomId = event.currentTarget.dataset.id;
        this.putAway();
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'room', roomId } }));
    }
}

/** Where a room's or age group's draft is kept while the admin is away: "rooms:room:r1", "rooms:ageGroup:new". */
const keyOf: (chosen: { kind: Kind, id?: Id | null }) => string = ({ kind, id }) => `rooms:${kind}:${id ?? 'new'}`;

/** A list row: a button like the Teachers and Leave rows (D68), shaded with a full outline when chosen (D73). */
/** The selector of a room's or age group's row button. */
const rowOf: (chosen: { kind: Kind, id?: Id | null }) => string = ({ kind, id }) => `[data-list="${kind === 'room' ? 'rooms' : 'ageGroups'}"] button.kv-row[data-id="${id}"]`;

/** The opener of a room opened from its heading on the usual-rooms board, before the room's id (ROOMS-712). */
const BOARD_ROOM = 'board-room:';

const rowClass: (chosen: boolean) => string = (chosen) => `kv-row kv-focus${chosen ? ' kv-selected' : ''}`;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "nap 12:00 to 2:00 PM" (AM or PM said once when both share it), "no nap", or that the times aren't usable. */
function napShort(room: Room, words: CenterWords): string {
    const { napStart, napEnd } = room;
    const nap = word('nap', words);
    if (!napStart && !napEnd) return `no ${nap}`;
    // Both read as times just before, so both are there (the casts).
    if (!TIME.test(napStart ?? '') || !TIME.test(napEnd ?? '') || (napEnd as string) <= (napStart as string)) return `check ${nap} times`;
    const [start, end] = [clock(napStart), clock(napEnd)];
    const same = start.slice(-2) === end.slice(-2);
    return `${nap} ${same ? start.slice(0, -3) : start} to ${end}`;
}

const text: (v: unknown) => string = (v) => (v === null || v === undefined ? '' : String(v));

function roomDraft(room: Partial<Room>): RoomValues {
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

function ageGroupDraft(group: Partial<AgeGroup>): AgeGroupValues {
    return {
        id: group.id ?? null,
        name: group.name ?? '',
        childrenPerTeacher: text(group.childrenPerTeacher),
        napChildrenPerTeacher: text(group.napChildrenPerTeacher)
    };
}
