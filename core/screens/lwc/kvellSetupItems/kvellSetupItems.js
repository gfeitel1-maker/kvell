// @ts-check
/** @import { Records, Center, Id, DateText } from 'kvell/types' */
/** @import { Answer } from 'c/kvellSaveTracker' */
/**
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {'center' | 'ageGroups' | 'rooms' | 'teachers'} SetupKey an item of setting up (SETUP-105)
 * @typedef {{ missing: Record<SetupKey, string[]>, summary: Record<SetupKey, string> }} SetupFacts
 * @typedef {{ screen: string, startSection?: string, label: string }} Go where an item is filled in
 * @typedef {{ key: SetupKey, label: string, complete: boolean, done: boolean, line: string, go: Go }} SetupItem
 * @typedef {{ token: string, key: SetupKey, setupDone: SetupKey[] }} Marking a Mark done sent and not answered yet
 */
import { LightningElement, api } from 'lwc';
import { word, Word, count } from 'c/kvellWords';
import { activeOn } from 'c/kvellRules';

let sentCount = 0; // Mark done's tokens, unique in the tab

/**
 * The items of setting up a center, in order (SETUP-105); their keys are what the center keeps once marked done.
 * @type {SetupKey[]}
 */
export const SETUP_ITEMS = ['center', 'ageGroups', 'rooms', 'teachers'];

/**
 * The items the center has marked done (SETUP-106), in order; a key Kvell doesn't know is left out.
 * @param {Records | null | undefined} data
 * @returns {SetupKey[]}
 */
export function setupDoneOf(data) {
    const marked = new Set(data?.center?.setupDone ?? []);
    return SETUP_ITEMS.filter((key) => marked.has(key));
}

/**
 * SETUP-108: whether setting up isn't finished, so Today shows "Set up Kvell": never once all four
 * items are marked done; otherwise while there are no rooms or no teachers, or once some (not all)
 * are marked. A center with rooms and teachers that never marked anything works as before.
 * @param {Records | null | undefined} data
 * @returns {boolean}
 */
export function setupUnfinished(data) {
    if (!data) return false;
    const marked = setupDoneOf(data).length;
    if (marked === SETUP_ITEMS.length) return false;
    return !(data.rooms ?? []).length || !(data.teachers ?? []).length || marked > 0;
}

/**
 * What each item holds and the first thing it lacks, worked out from the records alone (SETUP-105),
 * so it can be left and picked up at any time: { missing: { key: [text] }, summary: { key: text } }.
 * An item is complete when nothing is missing.
 * @param {Records | null | undefined} data
 * @param {DateText | undefined} today
 * @returns {SetupFacts}
 */
export function setupFacts(data, today) {
    /** @type {Records} */
    const d = data ?? {};
    const words = d.words;
    const w = (/** @type {string} */ k) => word(k, words);
    /** @type {Center} */
    const c = d.center ?? {};
    // Filled in below, one key for each item.
    const missing = /** @type {SetupFacts['missing']} */ ({});
    // 1. The center (SETUP-2's fields).
    const lacking = /** @type {string[]} */ ([
        !c.name?.trim() && "the center's name",
        !(c.openTime && c.closeTime) && 'opening and closing times',
        !c.openWeekdays?.length && 'the days it opens',
        !c.timeZone && 'its time zone'
    ].filter(Boolean)); // filter(Boolean) leaves only the strings
    missing.center = lacking.length ? [`Still missing: ${and(lacking)}.`] : [];
    // 2. Age groups and their ratios.
    const groups = d.ageGroups ?? [];
    missing.ageGroups = groups.length ? [] : [`No ${w('ageGroups')} yet.`];
    // Number.isInteger checked it is a number (it doesn't narrow).
    const badRatio = groups.filter((g) => !(Number.isInteger(g.childrenPerTeacher) && /** @type {number} */ (g.childrenPerTeacher) >= 1));
    if (badRatio.length) missing.ageGroups.push(`${names(badRatio)} ${badRatio.length === 1 ? 'has' : 'have'} no ${w('ratio')}.`);
    // 3. Rooms, each with an age group.
    const rooms = (d.rooms ?? []).filter((r) => r.active !== false);
    missing.rooms = rooms.length ? [] : [`No ${w('rooms')} yet.`];
    const noGroup = rooms.filter((r) => !(r.ageGroupIds ?? []).length);
    if (noGroup.length) missing.rooms.push(`${names(noGroup)} ${noGroup.length === 1 ? 'has' : 'have'} no ${w('ageGroup')}.`);
    // 4. Teachers, each with a usual week from today on; a substitute or an admin is called in to cover and needs none (TEACH-52, TEACH-61).
    const teachers = (d.teachers ?? []).filter((t) => activeOn(t, today)); // R5: as of today (D153)
    missing.teachers = teachers.length ? [] : [`No ${w('teachers')} yet.`];
    const blocks = d.usualBlocks ?? [];
    // A teacher with no role is none of these.
    const noWeek = teachers.filter((t) => !['substitute', 'admin'].includes(/** @type {string} */ (t.role)) && !blocks.some((b) => b.teacherId === t.id && (!b.effectiveUntil || !today || b.effectiveUntil >= today)));
    if (noWeek.length) missing.teachers.push(`${names(noWeek)} ${noWeek.length === 1 ? 'has' : 'have'} no ${w('usualSchedule')}.`);
    const summary = {
        center: c.name?.trim() ?? '',
        ageGroups: count(groups.length, 'ageGroup', words),
        rooms: count(rooms.length, 'room', words),
        teachers: count(teachers.length, 'teacher', words)
    };
    return { missing, summary };
}

/**
 * Each item as it is named and where it is filled in (SETUP-105, SETUP-107): the center in Setup's
 * center section, age groups and rooms on Rooms, teachers on Teachers.
 * @param {Records | null | undefined} data
 * @param {DateText | undefined} today
 * @returns {SetupItem[]}
 */
export function setupItemsOf(data, today) {
    const words = data?.words;
    const { missing, summary } = setupFacts(data, today);
    const done = new Set(setupDoneOf(data));
    /** @type {Record<SetupKey, string>} */
    const labels = {
        center: 'The center',
        ageGroups: Word('ageGroups', words),
        rooms: Word('rooms', words),
        teachers: `${Word('teachers', words)} and their week`
    };
    /** @type {Record<SetupKey, Go>} */
    const goes = {
        center: { screen: 'setup', startSection: 'center', label: 'Open in Setup' },
        ageGroups: { screen: 'rooms', label: `Open in ${Word('rooms', words)}` },
        rooms: { screen: 'rooms', label: `Open in ${Word('rooms', words)}` },
        teachers: { screen: 'teachers', label: `Open in ${Word('teachers', words)}` }
    };
    return SETUP_ITEMS.map((key) => ({
        key,
        label: labels[key],
        complete: !missing[key].length,
        done: done.has(key),
        line: missing[key].length ? missing[key][0] : summary[key],
        go: goes[key]
    }));
}

/**
 * "Set up Kvell" (D147, D148; SETUP-104 to SETUP-108): while a center is being set up, Today's
 * "Needs attention" column begins with this card, one row for each item still on Today (the center;
 * age groups; rooms; teachers and their week), each saying in words what it holds or the first thing
 * it lacks, with a link to where it is filled in. A complete item can be marked done: that is saved
 * on the center, and the item leaves Today for Setup's "First setup" list, which is this same
 * component with `inSetup`. The card also leads to the spreadsheet import, and before there is a
 * center to opening a Kvell file (FILE-9), both in Setup. Built only from Kvell's shared pieces: the
 * card, its list head, list rows, tags, links and the small secondary button.
 *
 * Inputs: `data`, `today`, `saved` (the answer to a change sent with a token), `locations` (with
 * several, the one being set up is named), `inSetup` (Setup's list of all four instead of Today's card).
 * Events: `save` { change } (Mark done); `navigate` { screen, startSection? } (where an item is filled in);
 * `finished` { text } once the last item is marked done and the card goes (SETUP-106).
 */
export default class KvellSetupItems extends LightningElement {
    /** @type {DateText | undefined} */
    @api today;
    /** @type {unknown[]} */
    @api locations = [];
    @api inSetup = false;
    /** @type {Records | undefined} */
    source;
    /** @type {Marking | null} */
    marking = null; // { token, key, setupDone }: the Mark done sent and not answered yet; one at a time
    /** @type {SetupKey[]} */
    confirmed = []; // items this card saw saved, kept only until the next records come
    status = '';
    failed = false; // the status line says a failure (SHOW-190)
    focusHeading = false;
    /** @type {Answer | undefined} */
    _saved;

    /** The records: each time they come, the card follows them alone (an Undo brings a row back). */
    @api
    get data() {
        return this.source;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.source = value;
        this.confirmed = [];
    }

    /** The answer to a Mark done: refused, it is said and the row stays to try again (SETUP-106). */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value nothing until a save is answered */
    set saved(value) {
        this._saved = value;
        const sent = this.marking;
        if (!sent || sent.token !== value?.token) return;
        this.marking = null;
        // Every key sent is one of the items, which are always all there.
        const { label } = /** @type {SetupItem} */ (this.items.find((i) => i.key === sent.key));
        // Its token matched, so there is an answer.
        if (/** @type {Answer} */ (value).ok) {
            this.confirmed = [...this.confirmed, sent.key];
            if (SETUP_ITEMS.every((k) => sent.setupDone.includes(k))) {
                // The last one: the card goes, so Today says it and takes focus (SETUP-106).
                this.dispatchEvent(new CustomEvent('finished', { detail: { text: `${label} marked done. Kvell is set up; everything is in Setup now.` } }));
                return;
            }
            this.failed = false;
            this.status = `${label} marked done. It's in Setup now.`;
            this.focusHeading = true;
        } else {
            this.failed = true;
            this.status = `${label} wasn't marked done. Please try again.`;
        }
    }

    get words() {
        return this.source?.words;
    }

    /** The items, with any this card saw saved counted as done before the records come back. */
    get items() {
        return setupItemsOf(this.source, this.today).map((i) => (this.confirmed.includes(i.key) ? { ...i, done: true } : i));
    }

    /** SETUP-108: Today's card shows only while setting up isn't finished. */
    get shown() {
        // Gone too once every item is saved, before the records come back with them.
        return !this.inSetup && setupUnfinished(this.source) && this.rows.length > 0;
    }

    /** With several locations, the name of the one being set up (SETUP-104); else ''. */
    get locationName() {
        return ((this.locations ?? []).length > 1 && this.source?.center?.name?.trim()) || '';
    }

    /** What Today waits for: "rooms and teachers", or just the one missing; '' once there are both. */
    get lacking() {
        const d = this.source ?? {};
        const rooms = !(d.rooms ?? []).length;
        const teachers = !(d.teachers ?? []).length;
        if (rooms && teachers) return `${word('rooms', this.words)} and ${word('teachers', this.words)}`;
        if (rooms) return word('rooms', this.words);
        return teachers ? word('teachers', this.words) : '';
    }

    get leadIn() {
        const name = this.locationName;
        const lacking = this.lacking;
        if (lacking) return name ? `Add ${lacking} for ${name} to start planning.` : `Add your ${lacking} to start planning.`;
        return name ? `You can start planning for ${name}. Mark each item done once it's right.` : "You can start planning. Mark each item done once it's right.";
    }

    /** Today's rows: the items not marked done, a complete one ready to be marked (SETUP-105, SETUP-106). */
    get rows() {
        const saving = Boolean(this.marking);
        return this.items
            .filter((i) => !i.done)
            .map((i) => ({
                ...i,
                tag: i.complete ? 'Ready' : '',
                canMark: i.complete && this.canMark,
                // One Mark done at a time, so each press saves only what its answer then says (SETUP-106).
                markDisabled: saving,
                markLabel: `Mark ${i.label} done`
            }));
    }

    get leftCount() {
        return this.rows.length;
    }

    /** SHOW-190: a failure is said in the warning's look, never in the status line's small grey words. */
    get statusClassName() {
        return `${this.failed && this.status ? 'kv-status kv-warning' : 'kv-status kv-label'} status`;
    }

    /** "2 items", said in words in the heading's name as Today's other cards do. */
    get countText() {
        return `${this.leftCount} ${this.leftCount === 1 ? 'item' : 'items'}`;
    }

    get headingName() {
        return `Set up Kvell, ${this.countText} left`;
    }

    /** Setup's list (SETUP-107): every item, one marked done tagged so, the others still on Today. */
    get setupRows() {
        // The center is filled in right here, in Setup's own center section, so its row needs no link.
        return this.items.map((i) => ({ ...i, tag: i.done ? 'Done' : '', line: i.done ? i.line : 'Still on Today.', go: i.key === 'center' ? null : i.go }));
    }

    /** Marking is saved on the center, so there must be one. */
    get canMark() {
        return Boolean(this.source?.center?.id);
    }

    /** FILE-9: before there is a center, a Kvell file kept elsewhere can be opened instead. */
    get canOpenFile() {
        return !this.source?.center?.id;
    }

    /**
     * Mark done, shown only once there is a center to save on (canMark).
     * @param {{ currentTarget: { dataset: { key: SetupKey } } }} event an item's Mark done (data-key)
     */
    mark(event) {
        const key = event.currentTarget.dataset.key;
        // Mark done is shown only with a center (canMark).
        const center = /** @type {Center & { id: Id }} */ (/** @type {Records} */ (this.source).center);
        if (this.marking) {
            // Still marking (checked just above); its key is one of the items.
            const { label } = /** @type {SetupItem} */ (this.items.find((i) => i.key === /** @type {Marking} */ (this.marking).key));
            this.failed = false;
            this.status = `Still saving ${label}…`;
            return;
        }
        const done = this.items.filter((i) => i.done).map((i) => i.key);
        const setupDone = SETUP_ITEMS.filter((k) => k === key || done.includes(k));
        sentCount += 1;
        const token = `setupDone-${sentCount}`;
        this.marking = { token, key, setupDone };
        this.status = '';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'center', record: { id: center.id, setupDone }, token } } }));
    }

    /** @param {{ currentTarget: { dataset: { screen: string, section?: string } } }} event a link (data-screen, data-section) */
    go(event) {
        const { screen, section } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('navigate', { detail: section ? { screen, startSection: section } : { screen } }));
    }

    renderedCallback() {
        if (!this.focusHeading) return;
        this.focusHeading = false;
        // The template is this component's shadow root; its card heading is an element that takes focus, when shown.
        /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-heading]'))?.focus();
    }
}

/**
 * "Infants 1, Infants 2 and 3 more".
 * @param {readonly { name?: string | null }[]} list
 * @returns {string | undefined}
 */
function names(list) {
    const shown = list.slice(0, 3).map((x) => x.name?.trim() || '(no name)');
    return list.length > 3 ? `${shown.join(', ')} and ${list.length - 3} more` : and(shown);
}

/**
 * ["a", "b", "c"] as "a, b and c"; nothing for none.
 * @param {readonly string[]} list
 * @returns {string | undefined}
 */
function and(list) {
    return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0];
}
