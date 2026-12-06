import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import {
    plural, ageGroupsWord, AgeGroupsWord, nameOf, sortRooms, sortAgeGroups, ratioOf, ageGroupsOf, childText, napText,
    checkRoom, checkAgeGroup
} from 'c/kvellRoomFacts';

/**
 * Rooms and age groups (D22, D28, D33, D40, D60, D76). On the left, every room (active and
 * inactive, in display order then name) with its age groups and ratios, child count, nap window
 * and whether it is active, then the age groups; the chosen one is shaded with a full outline
 * (D73) and its editor sits on the right, like the home (D72). Rooms and age groups are never
 * deleted: a room is made inactive (ACCESS-3). Everything is checked in words before it is saved.
 *
 * Focus follows the editor: opening it moves focus to its heading (which also brings it into view
 * when the editor sits below the lists on a narrow screen); closing it returns focus to the button
 * that opened it; a failed check moves focus to the first field in error, in the form's order.
 *
 * A new room or age group stays in its editor after Save until Salesforce has it: Save waits
 * (aria-disabled, so focus stays put) and the status line says so. When the records come back
 * holding it, the editor becomes its "Change" editor. If they come back without it, or the admin
 * edits the form (after a refusal, shown at the top of the page), Save works again and nothing
 * typed is lost.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`.
 * Events: `save` { change: { type: 'saveRecord', kind: 'room' | 'ageGroup', record } } (a room's
 * ageGroupIds set its links; no id creates it); `navigate` { screen: 'room', roomId } to open a
 * room's week.
 */
export default class KvellRooms extends LightningElement {
    @api today;

    records;
    chosen = null; // { kind: 'room' | 'ageGroup', id } (id null = new)
    draft = null;
    errors = {};
    status = '';
    opener = null; // the selector of the button that opened the editor
    focusNext = null; // what to focus once the screen has drawn
    pending = null; // a new record sent to be saved: { kind, name, known: ids of that kind before }
    waiting = false; // Save waits for the records to come back

    /**
     * New records mean a save went through (or other news): the "Sent" line has done its job. A new
     * record that has arrived turns its editor into the "Change" editor for it.
     */
    @api
    get data() {
        return this.records;
    }
    set data(value) {
        this.records = value;
        this.status = '';
        this.waiting = false;
        const made = this.pending && this.arrived(this.pending);
        if (!made) return;
        const room = this.pending.kind === 'room';
        this.pending = null;
        this.chosen = { kind: room ? 'room' : 'ageGroup', id: made.id };
        this.draft = room ? roomDraft(made) : ageGroupDraft(made);
        this.opener = `[data-list="${room ? 'rooms' : 'ageGroups'}"] button.name[data-id="${made.id}"]`;
        this.focusNext = '[data-editor-title]';
        this.status = `Saved ${nameOf(made)}.`;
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

    get roomsTitle() {
        return Word('rooms', this.words);
    }

    get ageGroupsTitle() {
        return AgeGroupsWord(this.words);
    }

    // No "a" or "an": the right one can't be told from the spelling ("a unit", "an hour room").
    get addRoomLabel() {
        return `Add ${word('room', this.words)}`;
    }

    get addAgeGroupLabel() {
        return `Add ${word('ageGroup', this.words)}`;
    }

    get head() {
        const w = this.words;
        return {
            room: Word('room', w),
            ageGroups: `${AgeGroupsWord(w)} and ${plural(word('ratio', w))}`,
            nap: Word('nap', w),
            ageGroup: Word('ageGroup', w),
            perTeacher: `Children per ${word('teacher', w)}`,
            napPerTeacher: `${Word('nap', w)} children per ${word('teacher', w)}`,
            rooms: Word('rooms', w)
        };
    }

    get rooms() {
        const w = this.words;
        const groups = this.groupList;
        return sortRooms(this.roomList).map((room) => {
            const name = nameOf(room);
            const chosen = this.isChosen('room', room.id);
            return {
                id: room.id,
                name,
                rowClass: chosen ? 'kv-selected' : '',
                pressed: String(chosen),
                ageGroups: ageGroupsOf(room, groups, w).map((text, i) => ({ key: `${room.id}-${i}`, text })),
                children: childText(room.childCount),
                nap: napText(room, w),
                active: room.active === false ? 'Inactive' : 'Active',
                inactive: room.active === false,
                openLabel: `Open its week: ${name}`
            };
        });
    }

    get hasRooms() {
        return this.roomList.length > 0;
    }

    get noRoomsText() {
        return `No ${word('rooms', this.words)} set up yet. Add one to start.`;
    }

    get ageGroups() {
        const rooms = this.roomList;
        return sortAgeGroups(this.groupList).map((group) => {
            const chosen = this.isChosen('ageGroup', group.id);
            const using = rooms.filter((r) => (r.ageGroupIds ?? []).includes(group.id)).length;
            const nap = group.napChildrenPerTeacher;
            return {
                id: group.id,
                name: nameOf(group),
                rowClass: chosen ? 'kv-selected' : '',
                pressed: String(chosen),
                ratio: ratioOf(group.childrenPerTeacher),
                napRatio: nap === null || nap === undefined || nap === '' ? 'Same' : ratioOf(nap),
                using: String(using)
            };
        });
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

    get editorTitle() {
        const w = this.words;
        const term = this.isRoomEditor ? word('room', w) : word('ageGroup', w);
        if (!this.chosen.id) return this.isRoomEditor ? this.addRoomLabel : this.addAgeGroupLabel;
        return `Change ${term}: ${nameOf(this.isRoomEditor ? this.findRoom(this.chosen.id) : this.findAgeGroup(this.chosen.id))}`;
    }

    get emptyEditorText() {
        const w = this.words;
        return `Choose one of the ${word('rooms', w)} or ${ageGroupsWord(w)} to change it, or add one.`;
    }

    /** Each field's label, value, error and the ids that tie them together for screen readers. */
    get fields() {
        const w = this.words;
        const d = this.draft;
        const field = (key, label, hint = '') => ({
            key,
            label,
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
                name: field('name', 'Name'),
                displayOrder: field('displayOrder', 'Display order', `Lower numbers come first on the grid. Blank counts as 0.`),
                childCount: field('childCount', 'Child count', `The most children the ${word('room', w)} holds: its upper limit.`),
                napStart: field('napStart', `${Word('nap', w)} start`, `Leave both blank if the ${word('room', w)} doesn't ${word('nap', w)}.`),
                napEnd: field('napEnd', `${Word('nap', w)} end`)
            };
        }
        return {
            name: field('name', 'Name'),
            childrenPerTeacher: field('childrenPerTeacher', `Children per ${word('teacher', w)}`, `For 1 to 4, enter 4.`),
            napChildrenPerTeacher: field('napChildrenPerTeacher', `${Word('nap', w)} children per ${word('teacher', w)}`,
                `Blank means the same as normal.`)
        };
    }

    get activeHint() {
        const w = this.words;
        return `${Word('rooms', w)} are never deleted. An inactive ${word('room', w)} leaves the grid; its past records stay.`;
    }

    get draftActive() {
        return this.draft.active;
    }

    get ageGroupChoices() {
        return sortAgeGroups(this.groupList).map((g) => ({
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
        if (!this.hasAgeGroups) return `Add your first ${word('ageGroup', w)} below, then choose it here.`;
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

    get saveWaiting() {
        return this.waiting ? 'true' : null;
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
        this.open({ kind: 'room', id: room.id }, roomDraft(room), `[data-list="rooms"] button.name[data-id="${room.id}"]`);
    }

    chooseAgeGroup(event) {
        const group = this.findAgeGroup(event.currentTarget.dataset.id);
        this.open({ kind: 'ageGroup', id: group.id }, ageGroupDraft(group), `[data-list="ageGroups"] button.name[data-id="${group.id}"]`);
    }

    addRoom() {
        const orders = this.roomList.map((r) => r.displayOrder).filter(Number.isInteger);
        const next = orders.length ? Math.max(...orders) + 1 : 1;
        this.open({ kind: 'room', id: null }, roomDraft({ displayOrder: next, active: true }), '[data-action="add-room"]');
    }

    addAgeGroup() {
        this.open({ kind: 'ageGroup', id: null }, ageGroupDraft({}), '[data-action="add-age-group"]');
    }

    open(chosen, draft, opener) {
        this.chosen = chosen;
        this.draft = draft;
        this.errors = {};
        this.status = '';
        this.opener = opener;
        this.focusNext = '[data-editor-title]';
        this.pending = null;
        this.waiting = false;
    }

    /** The editor closes; focus goes back to the button that opened it, so nobody loses their place. */
    close() {
        this.chosen = null;
        this.draft = null;
        this.errors = {};
        this.focusNext = this.opener;
        this.pending = null;
        this.waiting = false;
    }

    edit(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.draft = { ...this.draft, [field]: value };
        this.waiting = false;
    }

    toggleAgeGroup(event) {
        const { id } = event.target.dataset;
        const ids = this.draft.ageGroupIds.filter((x) => x !== id);
        this.draft = { ...this.draft, ageGroupIds: event.target.checked ? [...ids, id] : ids };
        this.waiting = false;
    }

    cancel() {
        this.close();
    }

    handleKey(event) {
        if (event.key === 'Escape') this.cancel();
    }

    save(event) {
        event.preventDefault();
        if (this.waiting) return;
        const kind = this.chosen.kind;
        const { errors, record } = kind === 'room' ? checkRoom(this.draft, this.words) : checkAgeGroup(this.draft, this.words);
        this.errors = errors;
        if (!record) {
            this.status = '';
            // The first field in error in the form's own order, so focus never skips one.
            [...this.template.querySelectorAll('[data-field]')].find((input) => errors[input.dataset.field]).focus();
            return;
        }
        // A new record has no id until it is saved: its editor stays open with what was typed, and
        // Save waits, until the records come back holding it (see the data setter).
        if (!record.id) {
            const list = kind === 'room' ? this.roomList : this.groupList;
            this.pending = { kind, name: record.name, known: new Set(list.map((r) => r.id)) };
            this.waiting = true;
        }
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind, record } } }));
        // Whatever holds the records saves it and sends them again, which clears this line; a refusal
        // shows at the top of the page instead (kvellSalesforceApp).
        this.status = record.id
            ? `Sent ${record.name} to be saved. If Salesforce refuses it, the reason shows at the top of the page.`
            : `Sending ${record.name} to be saved. If Salesforce refuses it, the reason shows at the top of the page and what you typed stays here to correct.`;
    }

    openWeek(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'room', roomId: event.currentTarget.dataset.id } }));
    }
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
