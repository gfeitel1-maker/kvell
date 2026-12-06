import { LightningElement, api } from 'lwc';
import { addDays, checkTimes } from 'c/coverageRules';
import { spoken, NO_NAME } from 'c/kvellGrid';
import { word, Word } from 'c/kvellWords';

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ROLES = ['lead', 'assistant', 'float'];
const KINDS = ['room', 'break', 'planning', 'onShift'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The Teachers screen (D76): every teacher in a list on the left, with their role, whether they are
 * qualified as lead (a separate thing, D74), their usual rooms and contact details; those with no
 * room on their usual schedule gathered as "Not placed in a room", like the tray of the unplaced on
 * Melding's staff board. Choosing one shows them beside the list to change (the house pattern, D72),
 * with their usual schedule below: blocks by weekday, added, changed and removed.
 *
 * A usual schedule that already applied before today is never edited: the old block ends the day
 * before today and the change starts today as a new block (spec, "Usual block"), so past days keep
 * what they were. Teachers are never deleted, only made inactive (ACCESS-3). Nothing is suggested
 * (D23): the list is in name order.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`.
 * Events: `save` { change } with { type: 'saveRecord', kind: 'teacher' | 'usualBlock', record } or
 * { type: 'removeRecord', kind: 'usualBlock', id }; `navigate` { screen: 'teacher', teacherId }.
 */
export default class KvellTeachers extends LightningElement {
    state = { data: undefined, today: undefined, query: '', chosenId: null, draft: null, errors: {}, block: null, blockErrors: {}, copying: false, status: '' };
    view = buildView(this.state);
    pendingNew = null; // the ids known when a new teacher was sent, so the new one is chosen when it arrives
    focusNext = null; // where focus goes after the next render

    @api
    get data() {
        return this.state.data;
    }
    set data(value) {
        const changes = { data: value };
        const teachers = value?.teachers ?? [];
        const arrived = this.pendingNew && teachers.find((t) => !this.pendingNew.has(t.id));
        if (arrived) {
            this.pendingNew = null;
            Object.assign(changes, { chosenId: arrived.id, draft: draftOf(arrived), errors: {}, block: null, blockErrors: {} });
        }
        // A teacher or block that is no longer in the records can't be edited any more; say so rather than keep a stale form.
        const chosen = this.state.chosenId;
        if (!arrived && chosen && !teachers.some((t) => t.id === chosen)) {
            Object.assign(changes, { chosenId: null, draft: null, block: null, blockErrors: {}, copying: false, status: `That ${word('teacher', value?.words)} is no longer on the list.` });
        } else if (this.state.block?.id && !(value?.usualBlocks ?? []).some((x) => x.id === this.state.block.id)) {
            Object.assign(changes, { block: null, blockErrors: {}, status: 'That block was changed elsewhere, so nothing was saved. Look again and change it if needed.' });
        }
        this.update(changes);
    }

    @api
    get today() {
        return this.state.today;
    }
    set today(value) {
        this.update({ today: value });
    }

    update(changes) {
        this.state = { ...this.state, ...changes };
        this.view = buildView(this.state);
    }

    /**
     * Each list shows the value being edited. Marking options "selected" isn't enough once the
     * options change or the admin has picked one before, so the value is set after every render.
     */
    renderedCallback() {
        for (const select of this.template.querySelectorAll('select[data-field]')) {
            if (select.value !== select.dataset.value) select.value = select.dataset.value;
        }
        // Keyboard and screen reader users land where the work moved to: a form that opened, the
        // first field refused, or back on the button that opened a form that closed.
        if (this.focusNext) {
            const target = this.template.querySelector(this.focusNext);
            this.focusNext = null;
            if (target) target.focus();
        }
    }

    get words() {
        return this.state.data?.words;
    }

    // ---------- the list ----------

    search(event) {
        this.update({ query: event.target.value });
    }

    choose(event) {
        const teacher = this.teachers().find((t) => t.id === event.currentTarget.dataset.id);
        this.update({ chosenId: teacher.id, draft: draftOf(teacher), errors: {}, block: null, blockErrors: {}, copying: false, status: '' });
    }

    addTeacher() {
        this.update({
            chosenId: null,
            draft: { id: null, name: '', role: 'assistant', qualifiedLead: false, email: '', mobile: '', active: true },
            errors: {},
            block: null,
            blockErrors: {},
            copying: false,
            status: ''
        });
        this.focusNext = '[data-field="name"]';
    }

    teachers() {
        return this.state.data?.teachers ?? [];
    }

    // ---------- the teacher's details ----------

    editField(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.update({ draft: { ...this.state.draft, [field]: value } });
    }

    saveTeacher() {
        const draft = this.state.draft;
        const name = draft.name.trim();
        const email = draft.email.trim();
        const mobile = draft.mobile.trim();
        const errors = {};
        if (!name) errors.name = `Give the ${word('teacher', this.words)} a name.`;
        if (email && !EMAIL.test(email)) errors.email = "That email address doesn't look right: it needs an @ and a domain, like name@example.org.";
        if (errors.name || errors.email) {
            this.focusNext = '[data-panel="details"] [aria-invalid="true"]';
            this.update({ errors, status: '' });
            return;
        }
        const record = { name, role: draft.role, qualifiedLead: Boolean(draft.qualifiedLead), email: email || null, mobile: mobile || null, active: Boolean(draft.active) };
        if (draft.id) record.id = draft.id;
        else this.pendingNew = new Set(this.teachers().map((t) => t.id));
        this.send({ type: 'saveRecord', kind: 'teacher', record });
        this.update({ errors: {}, draft: { ...draft, name, email, mobile }, status: draft.id ? `Saving ${name}.` : `Adding ${name}.` });
    }

    openWeek() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teacher', teacherId: this.state.chosenId } }));
    }

    // ---------- the usual schedule ----------

    startBlock(event) {
        const day = Number(event.currentTarget.dataset.day);
        this.focusNext = '[data-form] [data-field="kind"]';
        this.update({ block: { id: null, day, weekday: String(day), kind: 'room', roomId: '', start: '', end: '' }, blockErrors: {}, copying: false, status: '' });
    }

    changeBlock(event) {
        const b = this.blockById(event.currentTarget.dataset.id);
        this.focusNext = '[data-form] [data-field="kind"]';
        this.update({
            block: { id: b.id, day: weekdayNumber(b.weekday), weekday: String(b.weekday), kind: b.kind ?? '', roomId: b.roomId ?? '', start: b.start ?? '', end: b.end ?? '' },
            blockErrors: {},
            copying: false,
            status: ''
        });
    }

    editBlock(event) {
        const { field } = event.target.dataset;
        this.update({ block: { ...this.state.block, [field]: event.target.value } });
    }

    cancelBlock() {
        this.closeBlock('');
    }

    /** Close the block form, back on its day's add button (a block on no real day has none). */
    closeBlock(status) {
        this.focusNext = `.day[data-day="${this.state.block.day}"] [data-action="add-block"]`;
        this.update({ block: null, blockErrors: {}, status });
    }

    saveBlock() {
        const b = this.state.block;
        const errors = blockErrors(b, this.words);
        if (Object.keys(errors).length) {
            this.focusNext = '[data-form] [aria-invalid="true"]';
            this.update({ blockErrors: errors });
            return;
        }
        const fields = { kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, weekday: Number(b.weekday), start: b.start, end: b.end };
        const original = b.id ? this.blockById(b.id) : null;
        const teacherId = this.state.chosenId;
        const today = this.state.today;
        if (!original) {
            this.send({ type: 'saveRecord', kind: 'usualBlock', record: { teacherId, ...fields, effectiveFrom: today } });
        } else if (sameBlock(original, fields)) {
            this.closeBlock('Nothing changed.');
            return;
        } else if (!startedBefore(original, today)) {
            this.send({ type: 'saveRecord', kind: 'usualBlock', record: { id: original.id, ...fields } });
        } else {
            this.send({ type: 'saveRecord', kind: 'usualBlock', record: { id: original.id, effectiveUntil: addDays(today, -1) } });
            this.send({ type: 'saveRecord', kind: 'usualBlock', record: withUntil({ teacherId, ...fields, effectiveFrom: today }, original.effectiveUntil) });
        }
        this.closeBlock(original ? 'Changing it from today on.' : `Adding to ${DAY_NAMES[fields.weekday]}.`);
    }

    removeBlock(event) {
        const b = this.blockById(event.currentTarget.dataset.id);
        this.retire(b);
        this.update({ block: null, blockErrors: {}, status: 'Removing it from today on.' });
    }

    /** Take a block off the schedule from today on: removed if it never applied yet, otherwise ended yesterday. */
    retire(b) {
        if (startedBefore(b, this.state.today)) {
            this.send({ type: 'saveRecord', kind: 'usualBlock', record: { id: b.id, effectiveUntil: addDays(this.state.today, -1) } });
        } else {
            this.send({ type: 'removeRecord', kind: 'usualBlock', id: b.id });
        }
    }

    askCopy() {
        this.focusNext = '[data-action="copy-yes"]';
        this.update({ copying: true, block: null, blockErrors: {}, status: '' });
    }

    cancelCopy() {
        this.focusNext = '[data-action="copy"]';
        this.update({ copying: false });
    }

    /** The first open weekday's blocks replace every other open weekday's, from today on. */
    copyFirstDay() {
        const { source, targets } = this.view.schedule.copy;
        const today = this.state.today;
        const mine = currentBlocks(this.state.data, this.state.chosenId, today);
        const from = mine.filter((b) => weekdayNumber(b.weekday) === source);
        for (const target of targets) {
            for (const b of mine.filter((x) => weekdayNumber(x.weekday) === target)) this.retire(b);
            for (const b of from) {
                const record = { teacherId: this.state.chosenId, kind: b.kind, roomId: b.kind === 'room' ? b.roomId : null, weekday: target, start: b.start, end: b.end };
                record.effectiveFrom = b.effectiveFrom && b.effectiveFrom > today ? b.effectiveFrom : today;
                this.send({ type: 'saveRecord', kind: 'usualBlock', record: withUntil(record, b.effectiveUntil) });
            }
        }
        this.focusNext = '[data-action="copy"]';
        this.update({ copying: false, status: `Copying ${DAY_NAMES[source]} to the other weekdays from today on.` });
    }

    blockById(id) {
        return this.state.data.usualBlocks.find((b) => b.id === id);
    }

    send(change) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }
}

// ---------- what the template shows ----------

function draftOf(t) {
    return { id: t.id, name: t.name ?? '', role: t.role ?? '', qualifiedLead: Boolean(t.qualifiedLead), email: t.email ?? '', mobile: t.mobile ?? '', active: t.active !== false };
}

function weekdayNumber(value) {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function isWeekday(n) {
    return Number.isInteger(n) && n >= 1 && n <= 7;
}

/** Blocks still on the schedule today or later (the rest are history and stay as they were). */
function currentBlocks(data, teacherId, today) {
    return (data?.usualBlocks ?? []).filter((b) => b.teacherId === teacherId && (!b.effectiveUntil || b.effectiveUntil >= today));
}

/** True when a block already applied before today, so changing it must not rewrite those days. */
function startedBefore(block, today) {
    return !block.effectiveFrom || block.effectiveFrom < today;
}

function sameBlock(original, fields) {
    return original.kind === fields.kind && (original.roomId ?? null) === fields.roomId && weekdayNumber(original.weekday) === fields.weekday
        && original.start === fields.start && original.end === fields.end;
}

function withUntil(record, until) {
    return until ? { ...record, effectiveUntil: until } : record;
}

export function roleLabel(role, words) {
    if (ROLES.includes(role)) return Word(role, words);
    return role ? String(role) : 'No role';
}

export function kindLabel(kind, words) {
    if (kind === 'onShift') return 'On shift';
    if (KINDS.includes(kind)) return Word(kind, words);
    return kind ? String(kind) : 'No kind';
}

/** The center's word with "a" or "an" before it, so a renamed term still reads ("an educator"). */
function aWord(key, words) {
    const w = word(key, words);
    return `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
}

function capital(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Rooms in the center's order, then by name; a room that isn't on the list sorts with no order. */
function byRoomOrder(a, b) {
    return (a?.displayOrder ?? 0) - (b?.displayOrder ?? 0) || byName(nameOf(a), nameOf(b));
}

function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}

function shortDate(date) {
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
    } catch {
        return String(date);
    }
}

function timesOf(start, end) {
    return checkTimes(start, end) === 'notATime' ? `${start || '?'} to ${end || '?'}` : spoken(start, end);
}

/** A block's form refused in words (R11, and a room only and always for kind "room"). */
export function blockErrors(b, words) {
    const errors = {};
    if (!isWeekday(weekdayNumber(b.weekday))) errors.weekday = 'Choose a day.';
    if (!KINDS.includes(b.kind)) errors.kind = 'Choose what this block is.';
    if (b.kind === 'room' && !b.roomId) errors.roomId = `Choose ${aWord('room', words)}.`;
    if (!b.start || !b.end) {
        errors.times = 'Give a start and an end time.';
    } else {
        const refused = checkTimes(b.start, b.end);
        if (refused === 'notATime') errors.times = 'Times must look like 9:00 AM.';
        else if (refused === 'notOnFiveMinutes') errors.times = 'Times must be on 5-minute marks, like 9:05.';
        else if (refused === 'endNotAfterStart') errors.times = 'The end must be after the start.';
    }
    return errors;
}

export function buildView(state) {
    const { data, today, query, chosenId, draft } = state;
    const words = data?.words;
    const teachers = data?.teachers ?? [];
    const rooms = data?.rooms ?? [];
    const roomsById = new Map(rooms.map((r) => [r.id, r]));
    const roomOrder = (a, b) => byRoomOrder(roomsById.get(a), roomsById.get(b));
    const roomsOf = (teacherId) => [...new Set(currentBlocks(data, teacherId, today).filter((b) => b.kind === 'room' && b.roomId).map((b) => b.roomId))].sort(roomOrder);

    const wanted = query.trim().toLowerCase();
    const rows = teachers
        .filter((t) => !wanted || nameOf(t).toLowerCase().includes(wanted))
        .sort((a, b) => byName(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1))
        .map((t) => {
            const roomIds = roomsOf(t.id);
            const facts = [roleLabel(t.role, words)];
            if (t.qualifiedLead) facts.push(`qualified as ${word('lead', words)}`);
            facts.push(roomIds.length ? roomIds.map((id) => nameOf(roomsById.get(id))).join(', ') : `no ${word('room', words)}`);
            const contact = [t.email, t.mobile].filter((x) => x && String(x).trim()).join(' · ') || 'No email or mobile';
            const chosen = t.id === chosenId;
            return {
                id: t.id,
                name: nameOf(t),
                facts: facts.join(' · '),
                contact,
                active: t.active !== false,
                placed: roomIds.length > 0,
                pressed: String(chosen),
                className: `row kv-focus${chosen ? ' kv-selected' : ''}`
            };
        });
    const group = (key, title, list, hint) => ({ key, title, hint, rows: list, count: String(list.length), countWords: `${list.length} ${word(list.length === 1 ? 'teacher' : 'teachers', words)}` });
    const groups = [
        group('placed', `In ${aWord('room', words)}`, rows.filter((r) => r.active && r.placed)),
        group('unplaced', `Not placed in ${aWord('room', words)}`, rows.filter((r) => r.active && !r.placed), `No ${word('room', words)} on their ${word('usualSchedule', words)}.`),
        group('inactive', 'Inactive', rows.filter((r) => !r.active), 'Kept with their past days; nobody is deleted.')
    ].filter((g) => g.rows.length);

    return {
        hasData: Boolean(data && today),
        query,
        oneTeacher: aWord('teacher', words),
        usualSchedule: word('usualSchedule', words),
        searchLabel: `Find ${aWord('teacher', words)} by name`,
        addLabel: `Add ${aWord('teacher', words)}`,
        listLabel: Word('teachers', words),
        groups,
        hasGroups: groups.length > 0,
        emptyText: teachers.length ? `No ${word('teacher', words)} has a name with "${query.trim()}".` : `No ${word('teachers', words)} yet. Add the first one.`,
        editor: editorView(state, words),
        schedule: draft?.id ? scheduleView(state, words, rooms, roomsById) : null,
        status: state.status
    };
}

function editorView(state, words) {
    const { draft, errors } = state;
    if (!draft) return null;
    const roles = ROLES.map((r) => ({ key: r, value: r, label: roleLabel(r, words), selected: draft.role === r }));
    // A role Kvell doesn't know (as it came from Salesforce) stays shown as it is, not swapped for another.
    if (!ROLES.includes(draft.role)) roles.unshift({ key: 'other', value: draft.role, label: roleLabel(draft.role, words), selected: true });
    return {
        title: draft.id ? draft.name.trim() || NO_NAME : `New ${word('teacher', words)}`,
        draft,
        roles,
        qualifiedLabel: `Qualified as ${word('lead', words)}`,
        qualifiedHint: `Separate from their role: ${aWord('assistant', words)} may be qualified as ${word('lead', words)}.`,
        activeHint: `An inactive ${word('teacher', words)} is kept with their past days; nobody is deleted.`,
        nameError: errors.name ?? '',
        emailError: errors.email ?? '',
        nameInvalid: errors.name ? 'true' : 'false',
        emailInvalid: errors.email ? 'true' : 'false',
        saveLabel: draft.id ? 'Save' : `Add ${word('teacher', words)}`,
        weekLabel: 'Open their week'
    };
}

function scheduleView(state, words, rooms, roomsById) {
    const { data, today, chosenId, block, blockErrors: errors, copying } = state;
    const listed = [...new Set((data.center?.openWeekdays ?? [1, 2, 3, 4, 5]).map(weekdayNumber).filter(isWeekday))].sort((a, b) => a - b);
    // No open day listed: every day, as on a teacher's week, so a schedule can still be entered.
    const open = listed.length ? listed : [1, 2, 3, 4, 5, 6, 7];
    const mine = currentBlocks(data, chosenId, today);
    const days = [...new Set([...open, ...mine.map((b) => weekdayNumber(b.weekday)).filter(isWeekday)])].sort((a, b) => a - b);
    const rowOf = (b) => {
        const what = b.kind === 'room' ? (b.roomId ? nameOf(roomsById.get(b.roomId)) : `No ${word('room', words)} chosen`) : kindLabel(b.kind, words);
        const notes = [];
        if (b.kind === 'room' && b.roomId && roomsById.get(b.roomId)?.active === false) notes.push(`${Word('room', words)} inactive`);
        if (b.effectiveFrom && b.effectiveFrom > today) notes.push(`From ${shortDate(b.effectiveFrom)}`);
        if (b.effectiveUntil) notes.push(`Until ${shortDate(b.effectiveUntil)}`);
        const when = timesOf(b.start, b.end);
        return {
            id: b.id,
            when,
            what,
            note: notes.join(' · '),
            editing: block?.id === b.id,
            className: `block${block?.id === b.id ? ' kv-selected' : ''}`,
            changeLabel: `Change ${what}, ${when}`,
            removeLabel: `Remove ${what}, ${when}, from today on`
        };
    };
    const order = (a, b) => String(a.start).localeCompare(String(b.start)) || String(a.end).localeCompare(String(b.end)) || String(a.id).localeCompare(String(b.id));
    const sections = days.map((day) => {
        const blocks = mine.filter((b) => weekdayNumber(b.weekday) === day).sort(order).map(rowOf);
        return {
            key: `day-${day}`,
            day: String(day),
            name: DAY_NAMES[day],
            note: open.includes(day) ? '' : 'The center is closed on this day.',
            blocks,
            hasBlocks: blocks.length > 0,
            empty: `Nothing on ${DAY_NAMES[day]}.`,
            addLabel: `Add to ${DAY_NAMES[day]}`,
            formHere: Boolean(block && (block.id ? blocks.some((r) => r.editing) : block.day === day)),
            canAdd: !(block && !block.id && block.day === day)
        };
    });
    const odd = mine.filter((b) => !isWeekday(weekdayNumber(b.weekday))).sort(order).map(rowOf);
    if (odd.length) {
        sections.push({ key: 'day-odd', day: '', name: 'Not on a weekday', note: 'These blocks name a day that isn\'t Monday to Sunday, so they never apply. Change or remove them.', blocks: odd, hasBlocks: true, empty: '', formHere: odd.some((r) => r.editing), canAdd: false });
    }
    const source = open[0];
    const targets = open.slice(1);
    const hasSource = mine.some((b) => weekdayNumber(b.weekday) === source);
    return {
        title: Word('usualSchedule', words),
        sections,
        form: block ? blockForm(block, errors, words, rooms, roomsById) : null,
        copy: {
            source,
            targets,
            shown: targets.length > 0,
            label: `Copy ${DAY_NAMES[source]} to the other weekdays`,
            disabled: !hasSource,
            asking: copying,
            question: `This replaces ${targets.map((d) => DAY_NAMES[d]).join(', ')} with ${DAY_NAMES[source]}'s blocks, from today on. Past days stay as they were.`
        }
    };
}

function blockForm(block, errors, words, rooms, roomsById) {
    const choices = rooms
        .filter((r) => r.active !== false || r.id === block.roomId)
        .sort(byRoomOrder)
        .map((r) => ({ key: `room-${r.id}`, value: r.id, label: r.active === false ? `${nameOf(r)} (inactive)` : nameOf(r), selected: r.id === block.roomId }));
    if (block.roomId && !roomsById.has(block.roomId)) choices.unshift({ key: 'other', value: block.roomId, label: `${capital(aWord('room', words))} that isn't on the list`, selected: true });
    const knownDay = isWeekday(weekdayNumber(block.weekday));
    const weekdays = DAY_NAMES.slice(1).map((name, i) => ({ key: String(i + 1), value: String(i + 1), label: name, selected: String(i + 1) === String(block.weekday) }));
    if (!knownDay) weekdays.unshift({ key: 'other', value: String(block.weekday), label: 'Choose a day', selected: true });
    const kinds = KINDS.map((k) => ({ key: k, value: k, label: kindLabel(k, words), selected: block.kind === k }));
    // A kind Kvell doesn't know stays shown as it is until the admin chooses another.
    if (!KINDS.includes(block.kind)) kinds.unshift({ key: 'other', value: String(block.kind), label: kindLabel(block.kind, words), selected: true });
    return {
        title: block.id ? 'Change block' : `Add to ${DAY_NAMES[block.day]}`,
        block,
        kinds,
        isRoom: block.kind === 'room',
        roomLabel: Word('room', words),
        roomPrompt: `Choose ${aWord('room', words)}`,
        rooms: choices,
        weekdays,
        weekdayErrorId: 'block-weekday-error',
        weekdayError: errors.weekday ?? '',
        weekdayInvalid: errors.weekday ? 'true' : 'false',
        kindErrorId: 'block-kind-error',
        roomErrorId: 'block-room-error',
        timesErrorId: 'block-times-error',
        kindError: errors.kind ?? '',
        kindInvalid: errors.kind ? 'true' : 'false',
        roomError: errors.roomId ?? '',
        timesError: errors.times ?? '',
        roomInvalid: errors.roomId ? 'true' : 'false',
        timesInvalid: errors.times ? 'true' : 'false',
        saveLabel: block.id ? 'Save change' : 'Add block'
    };
}
