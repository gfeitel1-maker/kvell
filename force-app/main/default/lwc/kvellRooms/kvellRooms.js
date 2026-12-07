import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import {
    ageGroupsWord, AgeGroupsWord, nameOf, sortAgeGroups, ratioOf, childText, checkRoom, checkAgeGroup
} from 'c/kvellRoomFacts';
import { clock } from 'c/kvellGrid';
import { sortPlaces } from 'c/coveragePlaces';
import { checkTimes } from 'c/coverageRules';

let tokens = 0; // each save's own token, so only the answer to it settles that save
const NAP_TIMES = ['napStart', 'napEnd']; // judged together, so changing one clears both their errors
const HOURS = ['openTime', 'closeTime']; // a room's own hours, judged together too (ROOMS-40)

/**
 * Rooms and age groups (D22, D28, D33, D40, D60, D76). On the left, every room (active and
 * inactive, in display order then name) with its age groups and ratios, child count, nap window
 * and an Inactive tag when it is, then the age groups, each a row button like the Teachers and
 * Leave lists (D68); the chosen one is shaded with a full outline (D73) and its editor sits on the
 * right, like the home (D72), with "Open its week" for a saved room. Rooms and age groups are never
 * deleted: a room is made inactive (ACCESS-3). Everything is checked in words before it is saved.
 *
 * Focus follows the editor: opening it moves focus to its heading (which also brings it into view
 * when the editor sits below the lists on a narrow screen); closing it returns focus to the button
 * that opened it; a failed check moves focus to the first field in error, in the form's order.
 *
 * Every save is sent with a token, and Save waits (aria-disabled, so focus stays put) until `saved`
 * answers that token, however many records arrive meanwhile, so a second press never adds a room
 * twice. A new room or age group stays in its editor until then; once saved, the one that arrived
 * becomes its "Change" editor. A refusal shows Salesforce's words in the status line and keeps
 * everything typed, and Save works again; a new room refused yet found in the records (made, its
 * age-group links refused) becomes its "Change" editor, so Save never adds it twice. Closing the
 * editor while a save waits forgets that save and clears its "Saving …" line.
 *
 * "Open its week" with changes not saved says so and stays; pressed again, it leaves without them.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error } (the answer
 * to a save sent with a token, once it and its reload are done), and optionally `roomId` or `ageGroupId`:
 * that room or age group is chosen, its editor open, as soon as it is in the records (the home's
 * "Fix it in Rooms" sends the one to fix). Focus stays where the frame puts it (the page's title).
 * Events: `save` { change: { type: 'saveRecord', kind: 'room' | 'ageGroup', record, token } } (a room's
 * ageGroupIds set its links; no id creates it); `navigate` { screen: 'room', roomId } to open a
 * room's week.
 */
export default class KvellRooms extends LightningElement {
    @api today;
    _saved;

    records;
    chosen = null; // { kind: 'room' | 'ageGroup', id } (id null = new)
    draft = null;
    baseline = null; // the draft as saved (or as sent to be saved): what "changes not saved" is measured from
    leaving = false; // "Open its week" was pressed with changes not saved; pressed again, it leaves
    errors = {};
    status = '';
    opener = null; // the selector of the button that opened the editor
    focusNext = null; // what to focus once the screen has drawn
    pending = null; // a save sent and not yet answered: { token, kind, name, known: ids of that kind before, sent: the draft sent, before: the baseline before it }
    wanted = null; // { kind, id }: a room or age group asked for by roomId or ageGroupId, chosen once it is in the records
    query = ''; // "Find by name" on the rooms list (ROOMS-15)

    /** New records never settle a save: only the answer to its token does (see `saved`). */
    @api
    get data() {
        return this.records;
    }
    set data(value) {
        this.records = value;
        this.refresh();
        this.chooseWanted();
    }

    /**
     * The open room or age group as the records now have it (as TEACH-4 does for teachers): fields
     * not typed in follow the records, so Save never quietly writes back old values; fields typed
     * in stay, and a change made elsewhere is said in words. While a save waits, its answer settles it.
     */
    refresh() {
        if (!this.chosen?.id || !this.draft || this.pending) return;
        const room = this.chosen.kind === 'room';
        const record = room ? this.findRoom(this.chosen.id) : this.findAgeGroup(this.chosen.id);
        if (!record) return;
        const stored = room ? roomDraft(record) : ageGroupDraft(record);
        if (sameDraft(stored, this.baseline)) return;
        const typed = !sameDraft(this.draft, this.baseline);
        this.draft = Object.fromEntries(Object.keys(stored).map((k) => [k, sameField(this.draft[k], this.baseline[k]) ? stored[k] : this.draft[k]]));
        this.baseline = stored;
        if (!typed) return;
        const who = record.name?.trim() || `This ${word(room ? 'room' : 'ageGroup', this.words)}`;
        this.status = `${who} was changed elsewhere; check before saving.`;
    }

    /**
     * The answer to a save sent with a token: { token, ok, error }. Only the answer to the save
     * being waited for settles it; by then the records hold what was saved, so a new record that
     * arrived becomes its "Change" editor. Changes typed meanwhile stay.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        const pending = this.pending;
        if (!pending || !value || value.token !== pending.token) return;
        this.pending = null;
        if (!value.ok) {
            // Salesforce's own words, without their closing full stop; what was typed stays to save again.
            const why = (typeof value.error === 'string' ? value.error.trim().replace(/[.!]+$/, '') : '') || 'it could not be saved';
            this.status = `${pending.name} wasn't saved: ${why}.`;
            this.baseline = pending.before; // what was sent is not saved after all
            // A new room can be made and then have its age-group links refused: it is in the
            // records, so the editor changes it (keeping what was typed) rather than add it twice.
            const made = !pending.sent.id && this.arrived(pending);
            if (made) {
                this.chosen = { kind: pending.kind, id: made.id };
                this.draft = { ...this.draft, id: made.id };
                this.baseline = pending.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
                this.opener = rowOf(this.chosen);
            }
            return;
        }
        this.status = `Saved ${pending.name}.`;
        if (pending.sent.id) return;
        const typed = !sameDraft(this.draft, pending.sent);
        const made = this.arrived(pending);
        if (!made) {
            // Saved, but not found by the name sent: the editor closes rather than invite a second add.
            const note = typed ? ' Changes typed since then weren\'t saved.' : '';
            this.close();
            this.status = `Saved ${pending.name}: choose it from the list.${note}`;
            return;
        }
        const stored = pending.kind === 'room' ? roomDraft(made) : ageGroupDraft(made);
        this.chosen = { kind: pending.kind, id: made.id };
        this.draft = typed ? { ...this.draft, id: made.id } : stored;
        this.baseline = stored;
        this.opener = rowOf(this.chosen);
        this.focusNext = '[data-editor-title]';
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

    /** The record a pending save created: of its kind, not there before, with the name sent. */
    arrived({ kind, name, known }) {
        const list = kind === 'room' ? this.roomList : this.groupList;
        return list.find((r) => !known.has(r.id) && nameOf(r) === name);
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
        return AgeGroupsWord(this.words);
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
                inactive: room.active === false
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
                facts: `${ratioOf(group.childrenPerTeacher)}, ${word('nap', w)} ${napRatio} · used by ${using} ${word(using === 1 ? 'room' : 'rooms', w)}`
            };
        });
    }

    /**
     * Age groups youngest first, as the rooms and the grid run (ROOMS-6): in the order of the first
     * room that uses each (the center's display order), then those no room uses, by name.
     */
    get youngestFirst() {
        const first = new Map();
        sortPlaces(this.roomList).forEach((room, at) => {
            for (const id of room.ageGroupIds ?? []) if (!first.has(id)) first.set(id, at);
        });
        const rank = (g) => (first.has(g.id) ? first.get(g.id) : Infinity);
        return sortAgeGroups(this.groupList).sort((a, b) => rank(a) - rank(b));
    }

    get hasAgeGroups() {
        return this.groupList.length > 0;
    }

    get noAgeGroupsText() {
        const w = this.words;
        return `No ${ageGroupsWord(w)} yet. Add one, then give each ${word('room', w)} its ${ageGroupsWord(w)}.`;
    }

    isChosen(kind, id) {
        return Boolean(this.chosen && this.chosen.kind === kind && this.chosen.id === id);
    }

    // ---------- the editor ----------

    get hasEditor() {
        return Boolean(this.draft);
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

    /** Save names what it saves (U16): "Save the room", "Save the new age group". */
    get saveLabel() {
        const what = word(this.isRoomEditor ? 'room' : 'ageGroup', this.words);
        return this.chosen.id ? `Save the ${what}` : `Save the new ${what}`;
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

    /** Changes not saved in the open editor, as "Open its week" asks about them: the frame asks before leaving Rooms (SHOW-35). */
    @api
    hasUnsavedChanges() {
        return this.hasChanges;
    }

    /** Typed changes not saved yet: Cancel is offered only then (D68: one panel pattern). */
    get hasChanges() {
        return Boolean(this.draft) && !sameDraft(this.draft, this.baseline);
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
        return `Choose one of the ${word('rooms', w)} or ${ageGroupsWord(w)} to change it, or add one.`;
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
        return {
            name: field('name', 'Name', '', true),
            childrenPerTeacher: field('childrenPerTeacher', `Children per ${word('teacher', w)}`, `For 1 to 4, enter 4.`, true),
            napChildrenPerTeacher: field('napChildrenPerTeacher', `${Word('nap', w)} children per ${word('teacher', w)}`,
                `Blank means the same as normal.`)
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
        return AgeGroupsWord(this.words);
    }

    get noAgeGroupNote() {
        const w = this.words;
        if (!this.hasAgeGroups) {
            return `No ${ageGroupsWord(w)} yet. Save this ${word('room', w)} first, then add the first ${word('ageGroup', w)} in the list of ${ageGroupsWord(w)} and choose it here.`;
        }
        if (this.draft.ageGroupIds.length === 0) return `With no ${word('ageGroup', w)}, Kvell can't work out what this ${word('room', w)} needs.`;
        return '';
    }

    get mixedNote() {
        return this.draft.ageGroupIds.length > 1 ? `With more than one, the strictest ${word('ratio', this.words)} wins.` : '';
    }

    get ageGroupUse() {
        if (!this.chosen.id) return '';
        const using = this.roomList.filter((r) => (r.ageGroupIds ?? []).includes(this.chosen.id));
        const w = this.words;
        if (using.length === 0) return `No ${word('room', w)} uses it yet.`;
        return `Used by ${using.map(nameOf).join(', ')}.`;
    }

    get neverDeletedNote() {
        return `${AgeGroupsWord(this.words)} are never deleted.`;
    }

    /** Save waits for the answer to its token: it can't be used meanwhile, but keeps focus. */
    get saveWaiting() {
        return this.pending ? 'true' : null;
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

    open(chosen, draft, opener) {
        this.chosen = chosen;
        this.draft = draft;
        this.baseline = draft;
        this.errors = {};
        this.status = '';
        this.opener = opener;
        this.focusNext = '[data-editor-title]';
        this.pending = null;
        this.leaving = false;
    }

    /** The editor closes; focus goes back to the button that opened it, so nobody loses their place. */
    close() {
        // A room still in the records whose row a search now hides gives its focus to the search (ROOMS-15).
        const id = this.chosen?.kind === 'room' ? this.chosen.id : null;
        const hidden = Boolean(id && this.findRoom(id) && !this.rooms.some((r) => r.id === id));
        this.chosen = null;
        this.draft = null;
        this.baseline = null;
        this.errors = {};
        this.focusNext = hidden ? '[data-search]' : this.opener;
        if (this.pending) this.status = ''; // a save no longer waited for leaves no "Saving …" behind
        this.pending = null;
        this.leaving = false;
    }

    edit(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.draft = { ...this.draft, [field]: value };
        this.leaving = false;
        this.clearError(field);
    }

    /**
     * A field changed: its error goes, so a corrected field isn't still marked wrong (S5); Save
     * checks everything again. The two nap times share their errors, so changing one clears both.
     */
    clearError(field) {
        const gone = NAP_TIMES.includes(field) ? NAP_TIMES : HOURS.includes(field) ? HOURS : [field];
        if (gone.some((key) => key in this.errors)) this.errors = Object.fromEntries(Object.entries(this.errors).filter(([key]) => !gone.includes(key)));
    }

    toggleAgeGroup(event) {
        const { id } = event.target.dataset;
        const ids = this.draft.ageGroupIds.filter((x) => x !== id);
        this.draft = { ...this.draft, ageGroupIds: event.target.checked ? [...ids, id] : ids };
        this.leaving = false;
    }

    /**
     * Cancel puts back what is saved and keeps the panel open; a new one not saved yet has nothing
     * to go back to, so its panel closes. Focus stays in the form (or returns to Add).
     */
    cancel() {
        if (!this.chosen.id) {
            this.close();
            return;
        }
        this.draft = this.baseline;
        this.errors = {};
        this.leaving = false;
        this.status = '';
        this.focusNext = '[data-editor-title]';
    }

    /** Close (or Escape) puts the panel away, says when typed changes went with it, and returns focus to the row. */
    closePanel() {
        const note = this.hasChanges ? this.droppedNote : '';
        this.close();
        this.status = note;
    }

    get droppedNote() {
        if (!this.chosen.id) return `The new ${word(this.isRoomEditor ? 'room' : 'ageGroup', this.words)} wasn't added.`;
        return `Your changes to ${this.editorTitle} weren't saved.`;
    }

    handleKey(event) {
        if (event.key === 'Escape') this.closePanel();
    }

    save(event) {
        event.preventDefault();
        if (this.pending) return; // the last save hasn't been answered: a second press sends nothing
        this.leaving = false;
        const kind = this.chosen.kind;
        const checked = kind === 'room' ? checkRoom(this.draft, this.words) : checkAgeGroup(this.draft, this.words);
        const hours = kind === 'room' ? hoursErrors(this.draft, this.data?.center ?? {}) : {};
        const errors = { ...checked.errors, ...hours };
        // ROOMS-40: the room's own hours go with it; a blank one is saved blank (the center's).
        let record = Object.keys(hours).length ? null : checked.record;
        if (record && kind === 'room') record = { ...record, openTime: this.draft.openTime || null, closeTime: this.draft.closeTime || null };
        this.errors = errors;
        if (!record) {
            this.status = '';
            // The first field in error in the form's own order, so focus never skips one.
            [...this.template.querySelectorAll('form [data-field]')].find((input) => errors[input.dataset.field]).focus();
            return;
        }
        // The editor stays open with what was typed and Save waits until the answer to this token
        // comes back (see `saved`); a new record has no id until then.
        const token = `rooms-${++tokens}`;
        const list = kind === 'room' ? this.roomList : this.groupList;
        this.pending = { token, kind, name: record.name, known: new Set(list.map((r) => r.id)), sent: this.draft, before: this.baseline };
        // What was sent is what will be saved, unless refused (then the baseline goes back).
        this.baseline = this.draft;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind, record, token } } }));
        this.status = `Saving ${record.name}. If Salesforce refuses it, what you typed stays here to correct.`;
    }

    /** Leaving with changes not saved says so first and stays; pressed again, it leaves without them. */
    openWeek(event) {
        event.preventDefault(); // a link to another screen, never to a page address
        if (!this.leaving && !sameDraft(this.draft, this.baseline)) {
            this.leaving = true;
            this.status = "Some changes here aren't saved. Save them first, or choose Open its week again to leave without them.";
            return;
        }
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'room', roomId: event.currentTarget.dataset.id } }));
    }
}

/** A list row: a button like the Teachers and Leave rows (D68), shaded with a full outline when chosen (D73). */
/** The selector of a room's or age group's row button. */
const rowOf = ({ kind, id }) => `[data-list="${kind === 'room' ? 'rooms' : 'ageGroups'}"] button.kv-row[data-id="${id}"]`;

const rowClass = (chosen) => `kv-row kv-focus${chosen ? ' kv-selected' : ''}`;

/** Two drafts hold the same values (a room's age groups in any order). */
function sameDraft(a, b) {
    const norm = (d) => JSON.stringify({ ...d, ageGroupIds: d.ageGroupIds ? [...d.ageGroupIds].sort() : undefined });
    return norm(a) === norm(b);
}

/** One field holds the same value in two drafts (a room's age groups in any order). */
function sameField(a, b) {
    return Array.isArray(a) ? sameDraft({ ageGroupIds: a }, { ageGroupIds: b }) : a === b;
}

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

/**
 * ROOMS-40: a room's own hours, checked as Salesforce checks them (on 5-minute marks, closing after
 * opening), a blank one standing for the center's, so a room closing before the center opens is refused.
 */
function hoursErrors(draft, center) {
    const errors = {};
    for (const key of HOURS) {
        const refused = draft[key] ? checkTimes(draft[key], '24:00') : null;
        if (refused) errors[key] = refused === 'notOnFiveMinutes' ? 'Use a time on a 5-minute mark, such as 6:30 or 6:35.' : 'Enter a time, or leave it blank.';
    }
    if (Object.keys(errors).length || (!draft.openTime && !draft.closeTime)) return errors;
    const open = draft.openTime || center.openTime;
    const close = draft.closeTime || center.closeTime;
    if (open && close && checkTimes(open, close)) {
        errors.closeTime = draft.openTime && draft.closeTime
            ? 'Closing must be after opening.'
            : `Closing must be after opening: the center's ${draft.openTime ? 'closing' : 'opening'} time is ${clock(draft.openTime ? close : open)}.`;
    }
    return errors;
}

function ageGroupDraft(group) {
    return {
        id: group.id ?? null,
        name: group.name ?? '',
        childrenPerTeacher: text(group.childrenPerTeacher),
        napChildrenPerTeacher: text(group.napChildrenPerTeacher)
    };
}
