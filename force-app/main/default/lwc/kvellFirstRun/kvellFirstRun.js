import { LightningElement, api } from 'lwc';
import { word, Word, count } from 'c/kvellWords';
import { clock } from 'c/kvellDateTime';

const LISTED = 6; // names listed before "and n more"
const STEPS = ['center', 'ageGroups', 'rooms', 'teachers', 'done'];

/**
 * The first setup (D94: loading a real center; SETUP-60 to SETUP-64). Shown on Today while the center
 * has no rooms or no teachers, instead of an empty day: five steps (the center; age groups and
 * ratios; rooms; teachers and their usual week; done), each filled by hand on the screen where it
 * is kept, or from the spreadsheet (kvellImport). Every step reads what the records hold, so it can
 * be left at any time and picks up where it was; each says plainly what is still missing.
 *
 * Inputs: `data`, `today`, `saved` (passed to the import), `locations`. Events: `save` (the import's changes),
 * `navigate` { screen } (to fill a step by hand), `finish` (Open Today, once there are rooms and
 * teachers).
 */
export default class KvellFirstRun extends LightningElement {
    @api data;
    @api today;
    @api saved;
    @api locations = []; // every location the admin can open; with several, this one is named
    chosen = null; // the step chosen; until then the first one not done
    importing = false; // the spreadsheet import shown in place of the step
    focusAfter = null;

    get words() {
        return this.data?.words;
    }

    w(key) {
        return word(key, this.words);
    }

    get roomsWord() {
        return this.w('rooms');
    }

    get teachersWord() {
        return this.w('teachers');
    }

    get ageGroupsWord() {
        return this.w('ageGroups');
    }

    /** What Today waits for: "rooms or teachers", or just the one missing. */
    get lacking() {
        const d = this.data ?? {};
        const rooms = !(d.rooms ?? []).length;
        const teachers = !(d.teachers ?? []).length;
        if (rooms && teachers) return `${this.w('rooms')} or ${this.w('teachers')}`;
        return rooms ? this.w('rooms') : this.w('teachers');
    }

    /** No import open: one may still be saving into this location. */
    get idle() {
        return !this.importing;
    }

    /** Who lacks or holds them: Kvell, or, with several locations, the one shown by name (SETUP-60). */
    get holder() {
        return ((this.locations ?? []).length > 1 && this.data?.center?.name?.trim()) || 'Kvell';
    }

    get leadIn() {
        const leave = 'Leave whenever you like: each step shows what Kvell already holds when you come back.';
        return this.ready
            ? `${this.holder} now has ${this.w('rooms')} and ${this.w('teachers')}. Check what each step still lacks, then open Today. ${leave}`
            : `${this.holder} has no ${this.lacking} yet, so ${this.holder === 'Kvell' ? 'it' : 'Kvell'} can't plan a day${this.holder === 'Kvell' ? '' : ' there'}. These steps load ${this.holder === 'Kvell' ? 'your center' : 'it'}, by hand or from a spreadsheet. ${leave}`;
    }

    // ---------- what each step holds and lacks ----------

    get facts() {
        const d = this.data ?? {};
        const c = d.center ?? {};
        const missing = {};
        const held = {};
        // 1. The center (SETUP-2's fields).
        const lacking = [
            !c.name?.trim() && "the center's name",
            !(c.openTime && c.closeTime) && 'opening and closing times',
            !c.openWeekdays?.length && 'the days it opens',
            !c.timeZone && 'its time zone'
        ].filter(Boolean);
        missing.center = lacking.length ? [`Still missing: ${and(lacking)}.`] : [];
        held.center = c.name?.trim() ? [c.name.trim(), c.openTime && c.closeTime ? `Open ${clock(c.openTime)} to ${clock(c.closeTime)}` : '', c.timeZone ?? ''].filter(Boolean) : [];
        // 2. Age groups and their ratios.
        const groups = d.ageGroups ?? [];
        held.ageGroups = groups.map((g) => `${g.name?.trim() || '(no name)'}, 1 to ${g.childrenPerTeacher ?? '?'}`);
        missing.ageGroups = groups.length ? [] : [`No ${this.w('ageGroups')} yet.`];
        const badRatio = groups.filter((g) => !(Number.isInteger(g.childrenPerTeacher) && g.childrenPerTeacher >= 1));
        if (badRatio.length) missing.ageGroups.push(`${names(badRatio)} ${badRatio.length === 1 ? 'has' : 'have'} no ${this.w('ratio')}.`);
        // 3. Rooms, each with an age group.
        const rooms = (d.rooms ?? []).filter((r) => r.active !== false);
        held.rooms = rooms.map((r) => `${r.name?.trim() || '(no name)'}, ${r.childCount ?? '?'} children`);
        missing.rooms = rooms.length ? [] : [`No ${this.w('rooms')} yet.`];
        const noGroup = rooms.filter((r) => !(r.ageGroupIds ?? []).length);
        if (noGroup.length) missing.rooms.push(`${names(noGroup)} ${noGroup.length === 1 ? 'has' : 'have'} no ${this.w('ageGroup')}.`);
        // 4. Teachers, each with a usual week from today on; a substitute is called in to cover and needs none (TEACH-52).
        const teachers = (d.teachers ?? []).filter((t) => t.active !== false);
        held.teachers = teachers.map((t) => `${t.name?.trim() || '(no name)'}, ${this.w(t.role ?? 'teacher')}`);
        missing.teachers = teachers.length ? [] : [`No ${this.w('teachers')} yet.`];
        const blocks = d.usualBlocks ?? [];
        const noWeek = teachers.filter((t) => t.role !== 'substitute' && !blocks.some((b) => b.teacherId === t.id && (!b.effectiveUntil || !this.today || b.effectiveUntil >= this.today)));
        if (noWeek.length) missing.teachers.push(`${names(noWeek)} ${noWeek.length === 1 ? 'has' : 'have'} no ${this.w('usualSchedule')}.`);
        const summary = {
            center: c.name?.trim() ?? '',
            ageGroups: count(groups.length, 'ageGroup', this.words),
            rooms: count(rooms.length, 'room', this.words),
            teachers: count(teachers.length, 'teacher', this.words)
        };
        return { missing, held, summary };
    }

    /** Ready for Today: rooms and teachers exist (what the frame waits for); the rest is said, not required. */
    get ready() {
        const d = this.data ?? {};
        return (d.rooms ?? []).length > 0 && (d.teachers ?? []).length > 0;
    }

    get current() {
        if (this.chosen) return this.chosen;
        const { missing } = this.facts;
        return STEPS.find((s) => s !== 'done' && missing[s].length) ?? 'done';
    }

    get steps() {
        const { missing, summary } = this.facts;
        const labels = {
            center: 'The center',
            ageGroups: Word('ageGroups', this.words),
            rooms: Word('rooms', this.words),
            teachers: `${Word('teachers', this.words)} and their week`,
            done: 'Done'
        };
        const left = STEPS.filter((s) => s !== 'done' && missing[s].length).length;
        return STEPS.map((key) => {
            const chosen = key === this.current;
            const done = key === 'done' ? !left : !missing[key].length;
            return {
                key,
                label: labels[key],
                line: key === 'done' ? (left ? `${left} ${left === 1 ? 'step' : 'steps'} still to do` : 'Ready') : done ? summary[key] : missing[key][0],
                tag: done ? 'Done' : '',
                className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`,
                current: chosen ? 'step' : null
            };
        });
    }

    chooseStep(event) {
        this.chosen = event.currentTarget.dataset.step;
        this.importing = false;
        this.focusAfter = '.step-title';
    }

    // ---------- the step shown ----------

    get step() {
        const key = this.current;
        const { missing, held } = this.facts;
        const index = STEPS.indexOf(key);
        const next = STEPS[index + 1];
        const label = this.steps[index].label;
        const base = {
            key,
            title: label,
            number: `Step ${index + 1} of ${STEPS.length}`,
            missing: (missing[key] ?? []).map((text, i) => ({ key: `${key}-${i}`, text })),
            held: listed(held[key] ?? []),
            next: next ? `Next: ${this.steps[index + 1].label}` : '',
            nextStep: next ?? ''
        };
        const w = (k) => this.w(k);
        const about = {
            center: `The center's name, its usual hours, the days it opens and its time zone, so Kvell knows when a room needs ${w('teachers')} and what "today" is. These are filled in on Setup.`,
            ageGroups: `Each ${w('ageGroup')} and how many children one ${w('teacher')} may have (its ${w('ratio')}), with a second figure for ${w('nap')} if it differs. Kvell judges every ${w('room')} by these.`,
            rooms: `Each ${w('room')}, how many children it holds, its ${w('nap')} time and its ${w('ageGroups')}.`,
            teachers: `Each ${w('teacher')}, their role, and their ${w('usualSchedule')}: which ${w('room')} they are in, when they take a ${w('break')} and when they have ${w('planning')}, day by day.`,
            done: this.ready ? `Kvell has ${w('rooms')} and ${w('teachers')}, so it can plan a day.` : `Kvell can open Today once it has at least one ${w('room')} and one ${w('teacher')}.`
        };
        const byHand = {
            center: { screen: 'setup', label: 'Fill it in on Setup' },
            ageGroups: { screen: 'rooms', label: `Add them by hand in ${Word('rooms', this.words)}` },
            rooms: { screen: 'rooms', label: `Add them by hand in ${Word('rooms', this.words)}` },
            teachers: { screen: 'teachers', label: `Add them by hand in ${Word('teachers', this.words)}` }
        };
        return {
            ...base,
            about: about[key],
            byHand: byHand[key] ?? null,
            fromSheet: ['ageGroups', 'rooms', 'teachers'].includes(key),
            isDone: key === 'done',
            heldTitle: { center: 'Kvell has', ageGroups: `${Word('ageGroups', this.words)} in Kvell`, rooms: `${Word('rooms', this.words)} in Kvell`, teachers: `${Word('teachers', this.words)} in Kvell` }[key] ?? '',
            remaining: key === 'done' ? STEPS.filter((s) => s !== 'done' && missing[s].length).map((s) => ({ key: s, label: this.steps[STEPS.indexOf(s)].label, text: missing[s].join(' ') })) : []
        };
    }

    goNext(event) {
        this.chosen = event.currentTarget.dataset.step;
        this.focusAfter = '.step-title';
    }

    byHand(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.screen } }));
    }

    startImport() {
        this.importing = true;
        this.focusAfter = '.step-title';
    }

    stopImport() {
        this.importing = false;
        this.focusAfter = '.step-title';
    }

    get paneLabel() {
        return this.importing ? 'Import from a spreadsheet' : this.step.title;
    }

    get backLabel() {
        return `Back to ${this.steps[STEPS.indexOf(this.current)].label}`;
    }

    /** An import made from here is the center being set up: it drafts no messages to teachers (IMPORT-32). */
    get settingUp() {
        return true;
    }

    passSave(event) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change: event.detail.change } }));
    }

    finish() {
        this.dispatchEvent(new CustomEvent('finish'));
    }

    /** Leaving while a spreadsheet is still saving would stop it part way: the frame asks first (SHOW-35). */
    @api
    isStillSaving() {
        return Boolean(this.importing && this.template.querySelector('c-kvell-import')?.isStillSaving());
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        if (target) target.focus();
    }
}

/** "Infants 1, Infants 2 and 3 more". */
function names(list) {
    const shown = list.slice(0, 3).map((x) => x.name?.trim() || '(no name)');
    return list.length > 3 ? `${shown.join(', ')} and ${list.length - 3} more` : and(shown);
}

/** ["a", "b", "c"] as "a, b and c". */
function and(list) {
    return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0];
}

function listed(items) {
    const shown = items.slice(0, LISTED).map((text, i) => ({ key: `h-${i}`, text }));
    if (items.length > LISTED) shown.push({ key: 'h-more', text: `and ${items.length - LISTED} more` });
    return shown;
}
