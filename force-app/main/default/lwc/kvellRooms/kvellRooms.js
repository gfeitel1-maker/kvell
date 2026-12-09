import { LightningElement, api } from 'lwc';
import { word, Word, count } from 'c/kvellWords';
import {
    nameOf, youngestFirst, ratioOf, childText, checkRoom, checkAgeGroup
} from 'c/kvellRoomFacts';
import { clock } from 'c/kvellDateTime';
import { sortPlaces } from 'c/coveragePlaces';
import { checkTimes } from 'c/coverageRules';
import { SAVING, SAVED, start, resume, keptOf, madeFrom, typed, finish, answer, answerAway, merge, follow, cancel as cancelEditing, isWaiting, notSaved, heldReason, handOff, takeOrphans, undid } from 'c/kvellAutosave';
import { edited, keep, kept, letGo, keptKeys, sameValues } from 'c/kvellDraft';
import { NO_SAVES, idsOf, madeBy, forget, waiting, waitingFor, send, settle } from 'c/kvellSaveTracker';
import { firstInError, summaryWords, hasErrors } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked, questionFor, escapeKeeps } from 'c/kvellAskFirst';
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
 * "Fix it in Rooms" sends the one to fix). Focus stays where the frame puts it (the page's title).
 * Events: `save` { change: { type: 'saveRecord', kind: 'room' | 'ageGroup', record, token } } (a room's
 * ageGroupIds set its links; no id creates it), or { type: 'removeRecord', kind: 'ageGroup', id, token };
 * `navigate` { screen: 'room', roomId } to open a
 * room's week.
 */
export default class KvellRooms extends LightningElement {
    @api today;
    _saved;

    records;
    chosen = null; // { kind: 'room' | 'ageGroup', id } (id null = new)
    editing = null; // the open editor's autosave (kvellAutosave): its draft, errors and the save waiting
    away = NO_SAVES; // saves of editors closed while they waited: still answered in the status line
    status = '';
    opener = null; // the selector of the button that opened the editor
    focusNext = null; // what to focus once the screen has drawn
    wanted = null; // { kind, id }: a room or age group asked for by roomId or ageGroupId, chosen once it is in the records
    query = ''; // "Find by name" on the rooms list (ROOMS-15)
    asking = NOT_ASKING; // the age group asking "Remove it?" (kvellAskFirst, ROOMS-46)
    removals = NO_SAVES; // age group removals sent and not yet answered (ROOMS-46)
    removedNames = {}; // id -> name of the age groups removed here, to name them once they are gone (ROOMS-48)

    /** New records never settle a save: only the answer to its token does (see `saved`). */
    @api
    get data() {
        return this.records;
    }
    set data(value) {
        this.records = value;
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
        const before = this.editing;
        this.editing = follow(before, room ? roomDraft(record) : ageGroupDraft(record), record.name?.trim() || `This ${word(room ? 'room' : 'ageGroup', this.words)}`);
        if (this.editing !== before) this.status = this.editing.status;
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
    set saved(value) {
        this._saved = value;
        if (undid(value) && this.status === SAVED) this.status = ''; // SHOW-134: an Undo makes "Saved." stale
        if (this.answerRemoval(value)) return;
        // A save of an editor closed while it waited: "Saved.", or the refusal, with what was typed
        // kept so opening it again brings it back (SHOW-134).
        const gone = answerAway(this.away, value);
        if (gone.settled) {
            this.away = gone.saves;
            this.status = gone.status;
            if (gone.kept) keep(gone.settled.key, gone.kept);
            // A change finished after it, kept when its editor went, goes now (SHOW-134).
            if (gone.change) this.dispatchEvent(new CustomEvent('save', { detail: { change: gone.change } }));
            if (gone.settled.isNew && gone.settled.ok) this.rekeyMade(gone.settled);
            return;
        }
        if (!this.editing) return;
        const { st, settled } = answer(this.editing, value, this.storedDraft());
        if (!settled) return;
        this.editing = st;
        this.status = st.status;
        if (settled.isNew) {
            // A new room can be made and then have its age-group links refused: it is in the
            // records either way, so the editor changes it rather than add it twice.
            const list = settled.kind === 'room' ? this.roomList : this.groupList;
            const made = madeBy(list, settled.known, (r) => nameOf(r) === settled.name);
            if (!made && settled.ok) {
                // Saved, but not found by the name sent: the editor closes rather than invite a second add.
                const note = sameValues(st.ed.draft, settled.draft) ? '' : ' Changes typed since then weren\'t saved.';
                letGo(keyOf(this.chosen));
                this.close();
                this.status = `Saved ${settled.name}: choose it from the list.${note}`;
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
    answerRemoval(value) {
        const { saves, settled } = settle(this.removals, value);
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
            this.editing = null;
            this.focusNext = '[data-action="add-age-group"]';
        }
        this.status = `Removed ${settled.name}.`;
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
        const kind = this.chosen.kind;
        const made = madeFrom(st, kind === 'room' ? this.roomList : this.groupList, (r) => nameOf(r) === st.making.name);
        if (!made) return;
        letGo(keyOf(this.chosen));
        this.chosen = { kind, id: made.id };
        const stored = kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        this.editing = { ...resume({ draft: { ...st.ed.draft, id: made.id }, baseline: stored }), status: SAVED };
        this.status = SAVED;
        this.opener = rowOf(this.chosen);
        this.autosave();
    }

    /** The open room or age group as the records hold it now, in the editor's shape (null for a new one). */
    storedDraft() {
        if (!this.chosen?.id) return undefined;
        const room = this.chosen.kind === 'room';
        const record = room ? this.findRoom(this.chosen.id) : this.findAgeGroup(this.chosen.id);
        if (!record) return undefined;
        return room ? roomDraft(record) : ageGroupDraft(record);
    }

    /** A new one made after its editor went: a change kept after it moves to the one made, to send from there. */
    rekeyMade(settled) {
        const from = keyOf({ kind: settled.kind, id: null });
        const later = kept(from);
        const list = settled.kind === 'room' ? this.roomList : this.groupList;
        const made = madeBy(list, settled.known, (r) => nameOf(r) === settled.name);
        if (!later || !made) return;
        letGo(from);
        const stored = settled.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        keep(keyOf({ kind: settled.kind, id: made.id }), { draft: { ...later.draft, id: made.id }, baseline: stored });
    }

    /** The new one that arrived: its editor now changes it, keeping what was typed since. */
    becomeMade(settled, made) {
        letGo(keyOf(this.chosen));
        const stored = settled.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        const typedSince = !sameValues(this.draft, settled.draft);
        const draft = settled.ok && !typedSince ? stored : { ...this.draft, id: made.id };
        this.chosen = { kind: settled.kind, id: made.id };
        this.editing = { ...this.editing, ed: { ...edited(stored), draft } };
        // Focus stays where the admin is working (SHOW-134); Close then returns it to the new row.
        this.opener = rowOf(this.chosen);
    }

    /** The room asked for (until it is chosen), or the room being changed. */
    @api
    get roomId() {
        return this.idOf('room');
    }
    set roomId(value) {
        this.want('room', value);
    }

    /** The age group asked for (until it is chosen), or the age group being changed. */
    @api
    get ageGroupId() {
        return this.idOf('ageGroup');
    }
    set ageGroupId(value) {
        this.want('ageGroup', value);
    }

    idOf(kind) {
        const at = this.wanted ?? this.chosen;
        return at?.kind === kind ? at.id : null;
    }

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
        this.open(wanted, room ? roomDraft(record) : ageGroupDraft(record), rowOf(wanted));
        this.focusNext = null;
    }

    connectedCallback() {
        // Saves handed to the frame when this screen last went, still waiting: back here, so a
        // room opened again takes its save back rather than send it twice (SHOW-134).
        this.away = merge(this.away, takeOrphans((key) => key.startsWith('rooms:')));
    }

    disconnectedCallback() {
        // Leaving the screen never loses what was typed: a draft not saved is kept for when the
        // admin comes back to it, and the saves still waiting go to the frame, which answers them
        // (SHOW-134).
        if (notSaved(this.editing)) keep(keyOf(this.chosen), keptOf(this.editing));
        handOff(merge(this.away, this.editing?.saves));
        this.away = NO_SAVES;
    }

    renderedCallback() {
        if (!this.focusNext) return;
        const target = this.template.querySelector(this.focusNext);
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

    // No "a" or "an": the right one can't be told from the spelling ("a unit", "an hour room").
    get addRoomLabel() {
        return `Add ${word('room', this.words)}`;
    }

    get addAgeGroupLabel() {
        return `Add ${word('ageGroup', this.words)}`;
    }

    get rooms() {
        const w = this.words;
        const groups = this.youngestFirst;
        const wanted = this.query.trim().toLowerCase();
        return sortPlaces(this.roomList).filter((room) => !wanted || nameOf(room).toLowerCase().includes(wanted)).map((room) => {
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

    /** A room's own hours, said only when it has them: "6:30 AM to 6:00 PM" (ROOMS-41). */
    ownHoursText(room) {
        if (!TIME.test(room.openTime ?? '') && !TIME.test(room.closeTime ?? '')) return '';
        const center = this.data?.center ?? {};
        const open = room.openTime || center.openTime;
        const close = room.closeTime || center.closeTime;
        if (checkTimes(open, close)) return 'hours not usable';
        return `open ${clock(open)} to ${clock(close)}`;
    }

    /**
     * The rooms gathered under their age groups (U12), each group headed with its name and count
     * ("Infants · 4"): the groups in the order their first room comes, the rooms in display order
     * inside them. A room with several age groups is under all of them together ("Toddlers, Twos").
     */
    get roomGroups() {
        const groups = new Map();
        for (const room of this.rooms) {
            if (!groups.has(room.group)) groups.set(room.group, []);
            groups.get(room.group).push(room);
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
        if (this.roomList.length) return `No ${word('room', this.words)} has a name with "${this.query.trim()}".`;
        return `No ${word('rooms', this.words)} set up yet. Add one to start.`;
    }

    /** Find by name: the rooms list keeps only the rooms whose name holds what is typed (ROOMS-15). */
    search(event) {
        this.query = event.target.value;
    }

    get ageGroups() {
        const rooms = this.roomList;
        const w = this.words;
        return this.youngestFirst.map((group) => {
            const chosen = this.isChosen('ageGroup', group.id);
            const using = rooms.filter((r) => (r.ageGroupIds ?? []).includes(group.id)).length;
            const nap = group.napChildrenPerTeacher;
            const napRatio = nap === null || nap === undefined || nap === '' ? 'same' : ratioOf(nap);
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

    get hasAgeGroups() {
        return this.groupList.length > 0;
    }

    get noAgeGroupsText() {
        const w = this.words;
        return `No ${word('ageGroups', w)} yet. Add one, then give each ${word('room', w)} its ${word('ageGroups', w)}.`;
    }

    /** The rooms and age groups with a draft kept that isn't saved yet: their rows say so (SHOW-134). */
    get keptHere() {
        return new Set(keptKeys('rooms:'));
    }

    isChosen(kind, id) {
        return Boolean(this.chosen && this.chosen.kind === kind && this.chosen.id === id);
    }

    // ---------- the editor ----------

    get hasEditor() {
        return Boolean(this.editing);
    }

    get draft() {
        return this.editing?.ed.draft ?? null;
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
        if (!this.chosen.id) return `New ${word(this.isRoomEditor ? 'room' : 'ageGroup', w)}`;
        return nameOf(this.isRoomEditor ? this.findRoom(this.chosen.id) : this.findAgeGroup(this.chosen.id));
    }

    /** The muted kind line under a saved one's name ("Room", "Age group"); a new one's title says it. */
    get editorKind() {
        if (!this.chosen.id) return '';
        return Word(this.isRoomEditor ? 'room' : 'ageGroup', this.words);
    }

    get closeLabel() {
        return `Close ${this.editorTitle}`;
    }

    /** The panel: beside the lists when wide, a drawer over them below 1180px while one is chosen. */
    get panelClass() {
        return `side kv-panel${this.hasEditor ? ' kv-panel-open' : ''}`;
    }

    get panelLabel() {
        return this.hasEditor ? this.editorTitle : 'Editor';
    }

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
        return this.isRoomEditor ? this.chosen.id : null;
    }

    get openWeekLabel() {
        return `Open its week: ${nameOf(this.findRoom(this.chosen.id))}`;
    }

    get emptyEditorText() {
        const w = this.words;
        return `Choose one of the ${word('rooms', w)} or ${word('ageGroups', w)} to change it, or add one.`;
    }

    /** Each field's label, value, error and the ids that tie them together for screen readers. */
    get fields() {
        const w = this.words;
        const d = this.draft;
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
        if (this.isRoomEditor) {
            return {
                name: field('name', 'Name', '', true),
                displayOrder: field('displayOrder', 'Display order', `Lower numbers come first in Coverage. Blank counts as 0.`),
                childCount: field('childCount', 'Child count', `The most children the ${word('room', w)} holds: its upper limit.`, true),
                napStart: field('napStart', `${Word('nap', w)} start`, `Leave both blank if the ${word('room', w)} doesn't ${word('nap', w)}.`),
                napEnd: field('napEnd', `${Word('nap', w)} end`),
                // ROOMS-40: blank is the center's, said with the center's own time.
                openTime: field('openTime', 'Opens', this.centerTimeHint('openTime')),
                closeTime: field('closeTime', 'Closes', this.centerTimeHint('closeTime'))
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

    /** "Blank: the center's 7:00 AM" (ROOMS-40). */
    centerTimeHint(key) {
        const time = this.data?.center?.[key];
        return TIME.test(time ?? '') ? `Blank: the center's ${clock(time)}` : "Blank: the center's time";
    }

    get hoursNote() {
        return `Kvell judges this ${word('room', this.words)}'s ${word('ratio', this.words)} only while it is open.`;
    }

    get activeHint() {
        const w = this.words;
        return `${Word('rooms', w)} are never deleted. An inactive ${word('room', w)} leaves Coverage; its past records stay.`;
    }

    get draftActive() {
        return this.draft.active;
    }

    get ageGroupChoices() {
        return this.youngestFirst.map((g) => ({
            id: g.id,
            label: `${nameOf(g)} (${ratioOf(g.childrenPerTeacher)})`,
            checked: this.draft.ageGroupIds.includes(g.id)
        }));
    }

    get ageGroupLegend() {
        return Word('ageGroups', this.words);
    }

    get noAgeGroupNote() {
        const w = this.words;
        if (!this.hasAgeGroups) {
            return `No ${word('ageGroups', w)} yet. Save this ${word('room', w)} first, then add the first ${word('ageGroup', w)} in the list of ${word('ageGroups', w)} and choose it here.`;
        }
        if (this.draft.ageGroupIds.length === 0) return `With no ${word('ageGroup', w)}, Kvell can't work out what this ${word('room', w)} needs.`;
        return '';
    }

    get mixedNote() {
        return this.draft.ageGroupIds.length > 1 ? `With more than one, the strictest ${word('ratio', this.words)} wins.` : '';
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
        this.editing = typed(this.editing, 'ageGroupIds', ids.filter((id) => !gone.includes(id)));
        const w = this.words;
        const room = String(this.draft.name ?? '').trim() || this.editorTitle;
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
        return isAsked(this.asking, this.chosen?.id);
    }

    get removeAsk() {
        return questionFor(this.asking, this.chosen?.id);
    }

    get removeAgeGroupLabel() {
        return `Remove ${word('ageGroup', this.words)}`;
    }

    /**
     * "Pre-K is used by 7 rooms and 1 special program. Remove it? They will have no age group until
     * you choose one."; "Remove Pre-K?" when nothing uses it.
     */
    removeQuestion(id) {
        const w = this.words;
        const name = nameOf(this.findAgeGroup(id));
        const rooms = this.roomList.filter((r) => (r.ageGroupIds ?? []).includes(id)).length;
        const programs = (this.data?.programs ?? []).filter((p) => p.ageGroupId === id).length;
        const uses = [rooms ? count(rooms, 'room', w) : '', programs ? count(programs, 'program', w) : ''].filter(Boolean);
        if (!uses.length) return `Remove ${name}?`;
        return `${name} is used by ${uses.join(' and ')}. Remove it? They will have no ${word('ageGroup', w)} until you choose one.`;
    }

    askRemove() {
        // What can be saved goes first, as on leaving; the removal then takes the age group as saved.
        this.autosave({ leaving: true });
        this.asking = ask(this.chosen.id, this.removeQuestion(this.chosen.id));
        this.focusNext = '[data-confirm-remove]';
    }

    keepAgeGroup() {
        this.asking = NOT_ASKING;
        this.focusNext = '[data-action="remove-age-group"]';
    }

    removeKey(event) {
        if (escapeKeeps(event)) this.keepAgeGroup();
    }

    /** Remove: the one removal, with its own token; the door takes the links and clears programs (ROOMS-47). */
    removeAgeGroup() {
        const id = this.chosen.id;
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

    findRoom(id) {
        return this.roomList.find((r) => r.id === id);
    }

    findAgeGroup(id) {
        return this.groupList.find((g) => g.id === id);
    }

    chooseRoom(event) {
        const room = this.findRoom(event.currentTarget.dataset.id);
        this.open({ kind: 'room', id: room.id }, roomDraft(room), rowOf({ kind: 'room', id: room.id }));
    }

    chooseAgeGroup(event) {
        const group = this.findAgeGroup(event.currentTarget.dataset.id);
        this.open({ kind: 'ageGroup', id: group.id }, ageGroupDraft(group), rowOf({ kind: 'ageGroup', id: group.id }));
    }

    addRoom() {
        const orders = this.roomList.map((r) => r.displayOrder).filter(Number.isInteger);
        // One after the last, but never past the highest display order Salesforce takes (ROOMS-5).
        const next = orders.length ? Math.min(Math.max(...orders) + 1, 9999) : 1;
        this.open({ kind: 'room', id: null }, roomDraft({ displayOrder: next, active: true }), '[data-action="add-room"]');
    }

    addAgeGroup() {
        this.open({ kind: 'ageGroup', id: null }, ageGroupDraft({}), '[data-action="add-age-group"]');
    }

    /**
     * Open an editor. The one open before is finished first (what can be saved is sent) and its
     * draft kept if it isn't saved; a draft kept for this one comes back, checked again at once:
     * its errors show, or it is sent now (SHOW-134).
     */
    open(chosen, draft, opener) {
        this.putAway();
        this.asking = NOT_ASKING;
        this.chosen = chosen;
        const key = keyOf(chosen);
        const keptEd = kept(key);
        this.status = '';
        this.opener = opener;
        this.focusNext = '[data-editor-title]';
        // Its save still waiting (from before it was closed): the editor takes it back, so it is
        // answered here and nothing is sent twice; a change kept after it goes once it is answered.
        const mine = forget(this.away, (about) => about.key !== key);
        if (waiting(mine)) {
            this.away = forget(this.away, { key });
            letGo(key);
            const last = waitingFor(mine).at(-1);
            const ed = { draft: keptEd?.draft ?? last.draft, baseline: last.draft };
            this.editing = { ...start(draft), ed, saves: mine, again: true, status: SAVING };
            this.status = SAVING;
            return;
        }
        // A new one being made when the admin left, made since: it comes back as that room (or age
        // group), never as a second Add, and what was typed after the press goes to it.
        const made = !chosen.id && madeFrom(keptEd, chosen.kind === 'room' ? this.roomList : this.groupList, (r) => nameOf(r) === keptEd.making.name);
        if (made) {
            letGo(key);
            this.chosen = { kind: chosen.kind, id: made.id };
            const stored = chosen.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
            this.editing = resume({ draft: { ...keptEd.draft, id: made.id }, baseline: stored });
            this.opener = rowOf(this.chosen);
            this.autosave({ leaving: true });
            return;
        }
        this.editing = keptEd ? resume(keptEd) : start(draft);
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
            this.status = `The new ${what} isn't in the list. Check the list before you press Add ${what} again.`;
        } else if (heldReason(this.editing) === 'refused') {
            // Refused before: nothing is sent again until the admin edits it or presses Try again.
            this.status = `${String(this.draft.name ?? '').trim() || this.editorTitle} wasn't saved. What you typed is still here.`;
        } else if (notSaved(this.editing) && hasErrors(this.errors) && !this.status) {
            this.status = 'Not saved yet: fix the fields marked, and it saves.';
        }
    }

    /**
     * The open editor goes: what can be saved is sent first, and a draft that can't be is kept for
     * when the same one is opened again. Returns the words said when one is kept.
     */
    putAway() {
        if (!this.editing) return '';
        this.autosave({ leaving: true });
        const key = keyOf(this.chosen);
        const sending = isWaiting(this.editing);
        if (notSaved(this.editing)) keep(key, keptOf(this.editing));
        else letGo(key);
        // A save still waiting is handed to the screen, which says its answer and sends a change
        // kept after it (SHOW-134), whether the editor closed or another one was chosen.
        if (sending) {
            this.away = merge(this.away, this.editing.saves);
            this.editing = { ...this.editing, saves: NO_SAVES };
            return '';
        }
        return notSaved(this.editing) ? this.keptNote : '';
    }

    get keptNote() {
        const what = word(this.isRoomEditor ? 'room' : 'ageGroup', this.words);
        if (!this.chosen.id) return `The new ${what} isn't added yet; choose Add ${what} to finish it.`;
        return `Your changes to ${this.editorTitle} aren't saved yet; choose it again to finish.`;
    }

    /** The editor closes; focus goes back to the button that opened it, so nobody loses their place. */
    close() {
        // A room still in the records whose row a search now hides gives its focus to the search (ROOMS-15).
        const id = this.chosen?.kind === 'room' ? this.chosen.id : null;
        const hidden = Boolean(id && this.findRoom(id) && !this.rooms.some((r) => r.id === id));
        // A save still waiting is handed to the screen, which says its answer once it comes.
        if (isWaiting(this.editing)) this.away = merge(this.away, this.editing.saves);
        this.asking = NOT_ASKING;
        this.chosen = null;
        this.editing = null;
        this.focusNext = hidden ? '[data-search]' : this.opener;
    }

    /** A key typed: kept in the draft, and that field's error goes (both nap times', or both hours', together). Nothing is sent yet. */
    edit(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.editing = typed(this.editing, field, value, [NAP_TIMES, HOURS]);
    }

    /** A field finished (left, ticked, or a time chosen): kept, and the change saves if it can (SHOW-134). */
    finishField(event) {
        this.edit(event);
        this.autosave();
    }

    toggleAgeGroup(event) {
        const { id } = event.target.dataset;
        const ids = this.draft.ageGroupIds.filter((x) => x !== id);
        this.editing = typed(this.editing, 'ageGroupIds', event.target.checked ? [...ids, id] : ids);
        this.autosave();
    }

    /**
     * Send the draft if it has changes and can be saved, as the one change Save used to send
     * (kvellAutosave). `byHand` (Enter, Try again) moves focus to the first field in error;
     * `leaving` never sends again a draft just refused and unchanged since.
     */
    autosave({ byHand = false, leaving = false } = {}) {
        if (!this.editing) return;
        const kind = this.chosen.kind;
        const list = kind === 'room' ? this.roomList : this.groupList;
        // ROOMS-48: a room's save never names an age group that is gone.
        const dropped = this.dropGone();
        const { st, change } = finish(this.editing, {
            check: (d) => (kind === 'room' ? checkRoom(d, this.words, this.data?.center ?? {}) : checkAgeGroup(d, this.words)),
            change: (record) => ({ type: 'saveRecord', kind, record }),
            about: { kind, isNew: !this.chosen.id, known: idsOf(list), key: keyOf(this.chosen) },
            name: String(this.draft.name ?? '').trim(),
            prefix: 'rooms',
            leaving,
            byHand,
            // A new one is made only by its press (Add room, Add age group); its edits after that save themselves.
            explicit: !this.chosen.id,
            // As the admin works, only the fields they changed show errors; Enter, Try again and
            // a kept draft coming back show every one.
            touchedOnly: !byHand && !leaving
        });
        this.editing = st;
        // "Saving…", or nothing once an edit can't be saved (a "Saved." from before no longer holds).
        if (change || st.held === 'invalid') this.status = st.status;
        if (dropped) this.status = `${dropped}${change ? ` ${st.status}` : ''}`;
        if (change) {
            this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
            return;
        }
        if (byHand) this.focusFirstError();
    }

    /** The first field in error in the form's own order, so focus never skips one. */
    focusFirstError() {
        const inputs = [...this.template.querySelectorAll('form [data-field]')];
        const first = firstInError(inputs.map((input) => input.dataset.field), this.errors);
        inputs.find((input) => input.dataset.field === first)?.focus();
    }

    /** Enter in a field: the change saves now, or focus goes to what needs fixing; a new one is made only by its own press. */
    save(event) {
        event.preventDefault();
        if (!this.chosen.id) {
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
        return Boolean(this.chosen) && !this.chosen.id;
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
        letGo(keyOf(this.chosen));
        if (!this.chosen.id) {
            this.close();
            return;
        }
        this.editing = cancelEditing(this.editing);
        this.status = '';
        this.focusNext = '[data-editor-title]';
    }

    /** Close (or Escape) puts the panel away, saying when a draft is kept unsaved, and returns focus to the row. */
    closePanel() {
        const note = this.putAway();
        this.close();
        if (note) this.status = note;
    }

    handleKey(event) {
        if (event.key === 'Escape') this.closePanel();
    }

    /** Its week, at once (SHOW-35): what can be saved is sent first, and a draft that can't be is kept. */
    openWeek(event) {
        event.preventDefault(); // a link to another screen, never to a page address
        const roomId = event.currentTarget.dataset.id;
        this.putAway();
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'room', roomId } }));
    }
}

/** Where a room's or age group's draft is kept while the admin is away: "rooms:room:r1", "rooms:ageGroup:new". */
const keyOf = ({ kind, id }) => `rooms:${kind}:${id ?? 'new'}`;

/** A list row: a button like the Teachers and Leave rows (D68), shaded with a full outline when chosen (D73). */
/** The selector of a room's or age group's row button. */
const rowOf = ({ kind, id }) => `[data-list="${kind === 'room' ? 'rooms' : 'ageGroups'}"] button.kv-row[data-id="${id}"]`;

const rowClass = (chosen) => `kv-row kv-focus${chosen ? ' kv-selected' : ''}`;

/** A room's age group names, youngest first: "Infants", "Toddlers, Twos"; none says so. */
function groupNames(room, groups, words) {
    const ids = room.ageGroupIds ?? [];
    if (ids.length === 0) return `No ${word('ageGroup', words)}`;
    const known = groups.filter((g) => ids.includes(g.id)).map(nameOf);
    const missing = ids.filter((id) => !groups.some((g) => g.id === id)).map(() => `(missing ${word('ageGroup', words)})`);
    return [...known, ...missing].join(', ');
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "nap 12:00 to 2:00 PM" (AM or PM said once when both share it), "no nap", or that the times aren't usable. */
function napShort(room, words) {
    const { napStart, napEnd } = room;
    const nap = word('nap', words);
    if (!napStart && !napEnd) return `no ${nap}`;
    if (!TIME.test(napStart ?? '') || !TIME.test(napEnd ?? '') || napEnd <= napStart) return `${nap} times not usable`;
    const [start, end] = [clock(napStart), clock(napEnd)];
    const same = start.slice(-2) === end.slice(-2);
    return `${nap} ${same ? start.slice(0, -3) : start} to ${end}`;
}

const text = (v) => (v === null || v === undefined ? '' : String(v));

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

function ageGroupDraft(group) {
    return {
        id: group.id ?? null,
        name: group.name ?? '',
        childrenPerTeacher: text(group.childrenPerTeacher),
        napChildrenPerTeacher: text(group.napChildrenPerTeacher)
    };
}
