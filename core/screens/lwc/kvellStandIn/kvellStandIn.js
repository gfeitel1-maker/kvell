import { LightningElement, api } from 'lwc';
import { standInOptions, standInCovers, groupCoverOptions } from 'c/coverageRules';
import { word, Word, count } from 'c/kvellWords';
import { factLines, groupHeading, effectText, lostTimes, availableText } from 'c/kvellWhere';
import { spoken, NO_NAME } from 'c/kvellGrid';
import { shortDate } from 'c/kvellDateTime';
import { NO_SAVES, send as track, settle, waiting, failedWords } from 'c/kvellSaveTracker';
import { ask, isAsked, escapeKeeps, NOT_ASKING } from 'c/kvellAskFirst';

/**
 * R38, ACT-76, ACT-77, SHOW-161 (D163): a whole-day stand-in. When a teacher is absent the whole day,
 * the admin can put one person in their place: that person takes the absent teacher's day as Kvell
 * shows it, the same rooms and times; the absent teacher's break and planning stay gaps, so the break
 * cover around them is unchanged.
 *
 * Shown on Today for someone absent the whole day. With nobody in their place yet: the day the stand-in
 * would take ("They'd take Ana Example's day: Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM"),
 * then everyone active and not absent that day, any role, grouped by the facts for those times as
 * Assign cover groups them (SHOW-100) and alphabetical within each group, with Find. Each row says
 * their role, where they would be taken from, what choosing them would do to other rooms (R4) and
 * when they are available (R37): plain facts, never ranked, starred or suggested (D23). "Put in"
 * sends one change (`standIn`), saved and undone as one step.
 *
 * With someone in their place: who, and the times; "Take out" asks first (D108) and removes the
 * stand-in's covers as one change.
 *
 * Inputs: `data` (the rules input), `date`, `teacherId` (the absent teacher), `saved` (the frame's
 * answer to a change sent with a token). Events: `save` { change } with its token.
 */
export default class KvellStandIn extends LightningElement {
    @api data;
    @api date;
    @api teacherId;
    search = '';
    saves = NO_SAVES;
    status = '';
    asking = NOT_ASKING;
    focusNext = null;
    answered = null;

    @api
    get saved() {
        return this.answered;
    }
    set saved(value) {
        this.answered = value;
        const { saves, settled } = settle(this.saves, value);
        if (!settled) return;
        this.saves = saves;
        const what = settled.removing ? `${settled.name} wasn't taken out` : `${settled.name} wasn't put in`;
        this.status = settled.ok ? (settled.removing ? `Took ${settled.name} out of ${this.absentName}'s place.` : `Put ${settled.name} in for ${this.absentName}.`) : failedWords(what, settled.why);
    }

    get words() {
        return this.data?.words;
    }

    nameOf(id) {
        return (this.data?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || NO_NAME;
    }

    get absentName() {
        return this.nameOf(this.teacherId);
    }

    placeName(id) {
        const place = (this.data?.rooms ?? []).find((r) => r.id === id) ?? (this.data?.programs ?? []).find((p) => p.id === id);
        return place?.name?.trim() || NO_NAME;
    }

    get busy() {
        return waiting(this.saves);
    }

    /** The covers putting someone in their place that day, as the records hold them. */
    get current() {
        return this.data && this.date && this.teacherId ? standInCovers(this.data, this.date, this.teacherId) : [];
    }

    get hasStandIn() {
        return this.current.length > 0;
    }

    /** "Sam Example is in for Ana Example: Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM." */
    get standInText() {
        const c = this.current;
        if (!c.length) return '';
        return `${this.nameOf(c[0].teacherId)} is in for ${this.absentName}: ${this.placesSaid(c.map((x) => ({ placeId: x.programId || x.roomId, start: x.start, end: x.end })))}.`;
    }

    get heading() {
        return `In ${this.absentName}'s place`;
    }

    get worked() {
        if (!this.data || !this.date || !this.teacherId || this.hasStandIn) return { pieces: [], options: [] };
        if (this.cache?.data === this.data && this.cache.date === this.date && this.cache.teacherId === this.teacherId) return this.cache.worked;
        const worked = standInOptions(this.data, this.date, this.teacherId);
        this.cache = { data: this.data, date: this.date, teacherId: this.teacherId, worked };
        return worked;
    }

    get hasPieces() {
        return this.worked.pieces.length > 0;
    }

    /** "They'd take Ana Example's day on Mon, Dec 7: Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM." */
    get dayText() {
        const pieces = this.worked.pieces.map((p) => ({ placeId: p.programId || p.roomId, start: p.start, end: p.end }));
        if (!pieces.length) return `${this.absentName} is in no ${word('room', this.words)} on ${shortDate(this.date)}, so there is no day to take.`;
        return `They'd take ${this.absentName}'s day on ${shortDate(this.date)}: ${this.placesSaid(pieces)}. Their ${word('break', this.words)} and ${word('planning', this.words)} stay as they are.`;
    }

    /** Places in order, each with its times: "Pre-K 1, 7:30 AM to 12:00 PM and 12:30 PM to 5:30 PM; Threes 2, …". */
    placesSaid(pieces) {
        const order = [];
        const times = new Map();
        for (const p of pieces) {
            if (!times.has(p.placeId)) {
                order.push(p.placeId);
                times.set(p.placeId, []);
            }
            times.get(p.placeId).push(spoken(p.start, p.end));
        }
        const and = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]);
        return order.map((id) => `${this.placeName(id)}, ${and(times.get(id))}`).join('; ');
    }

    handleFind(event) {
        this.search = event.target.value;
    }

    get findLabel() {
        return `Find ${word('teacher', this.words)}`;
    }

    get groups() {
        const typed = this.search.trim().toLowerCase();
        const shown = this.worked.options.filter((o) => !typed || (o.name?.trim() || NO_NAME).toLowerCase().includes(typed));
        return groupCoverOptions(shown).map((g) => {
            const heading = groupHeading(g.key, this.words, word('room', this.words));
            return { key: g.key, headingId: `stand-in-${g.key}`, title: `${heading} · ${g.options.length}`, spoken: `${heading}, ${count(g.options.length, 'teacher', this.words)}`, rows: g.options.map((o) => this.rowOf(o)) };
        });
    }

    get noMatches() {
        return this.hasPieces && this.worked.options.length > 0 && this.groups.length === 0;
    }

    get noMatchText() {
        return `No ${word('teachers', this.words)} match.`;
    }

    get nobody() {
        return this.hasPieces && this.worked.options.length === 0;
    }

    get nobodyText() {
        return `No other active ${word('teachers', this.words)} that day.`;
    }

    /** One person's row: their role, where they'd be taken from, what it would do, when they're available. */
    rowOf(o) {
        const name = o.name?.trim() || NO_NAME;
        const places = { name: (id) => this.placeName(id), here: word('room', this.words) };
        const available = availableText(o.available);
        // SHOW-160: someone with no place on the plan then who said when they are available reads just that.
        const offOnly = o.facts.length > 0 && o.facts.every((f) => f.status === 'notScheduled');
        const facts = [{ key: 'role', text: o.role ? Word(o.role, this.words) : 'No role' }];
        if (!(available && offOnly)) factLines(o.facts, o.partial, this.words, places).forEach((text, i) => facts.push({ key: `f${i}`, text }));
        if (available) facts.push({ key: 'available', text: available });
        const effects = o.effects.map((e, i) => ({ key: `e${i}`, ...effectText(e, this.words, (id) => this.placeName(id)) }));
        const lost = lostTimes(o.facts, this.words).map((l, i) => ({ key: `l${i}`, ...l }));
        return {
            teacherId: o.teacherId,
            name,
            facts,
            factsId: `stand-in-facts-${o.teacherId}`,
            effects,
            hasEffects: effects.length > 0,
            lost,
            hasLost: lost.length > 0,
            label: `Put ${name} in for ${this.absentName}`
        };
    }

    handlePut(event) {
        if (this.busy) return;
        const teacherId = event.currentTarget.dataset.teacherId;
        const name = this.nameOf(teacherId);
        const standIn = { teacherId, standsInFor: this.teacherId, date: this.date, pieces: this.worked.pieces };
        const sent = track(this.saves, { type: 'standIn', standIn }, { name, removing: false }, 'stand-in');
        this.saves = sent.saves;
        this.status = 'Saving…';
        // SHOW-161: the button pressed goes away with the change, so focus moves to the heading, the status beneath it.
        this.focusNext = '[data-focus="heading"]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: sent.change } }));
    }

    get takeOutLabel() {
        return this.hasStandIn ? `Take ${this.nameOf(this.current[0].teacherId)} out of ${this.absentName}'s place` : '';
    }

    get confirming() {
        return isAsked(this.asking, 'take-out');
    }

    get question() {
        return this.hasStandIn ? `Take ${this.nameOf(this.current[0].teacherId)} out of ${this.absentName}'s place?` : '';
    }

    handleAskTakeOut() {
        this.asking = ask('take-out', this.question);
        this.focusNext = '[data-action="take-out"]';
    }

    handleKeep() {
        this.asking = NOT_ASKING;
        this.focusNext = '[data-action="ask-take-out"]';
    }

    handleKey(event) {
        if (this.asking && escapeKeeps(event)) this.handleKeep();
    }

    handleTakeOut() {
        if (this.busy) return;
        this.asking = NOT_ASKING;
        // ACT-77: only the named person's covers in this teacher's place that day, never anyone else's.
        const standInId = this.current[0].teacherId;
        const covers = this.current.filter((c) => c.teacherId === standInId);
        const change = {
            type: 'saveRecords',
            how: 'standInRemoved',
            teacherId: standInId,
            standsInFor: this.teacherId,
            date: this.date,
            changes: covers.map((c) => ({ type: 'removeRecord', kind: 'cover', id: c.id }))
        };
        const sent = track(this.saves, change, { name: this.nameOf(standInId), removing: true }, 'stand-in');
        this.saves = sent.saves;
        this.status = 'Saving…';
        // SHOW-161: the button pressed goes away with the change, so focus moves to the heading, the status beneath it.
        this.focusNext = '[data-focus="heading"]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: sent.change } }));
    }

    renderedCallback() {
        if (!this.focusNext) return;
        const target = this.template.querySelector(this.focusNext);
        this.focusNext = null;
        target?.focus();
    }
}
