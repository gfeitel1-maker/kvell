import { LightningElement, api } from 'lwc';
import { word, Word, aWord } from 'c/kvellWords';
import { spoken, NO_NAME } from 'c/kvellGrid';

const focused = new WeakSet(); // panels that have taken focus once (not a field, so no re-render)

/**
 * Assign cover (R14): every active teacher, alphabetically, with plain facts about where they are
 * for the chosen time and what choosing them would do to other rooms (D36). Kvell never ranks,
 * recommends or pre-selects anyone (D23), and never shows an absence reason (D25).
 *
 * Above them, who is already covering the room in that stretch, each with Remove, which asks first
 * in its row ("Remove this cover?" Remove / Keep); Keep sends nothing (ACT-18). A stretch chosen
 * only for its covers (request.assign false) shows just who is covering, with no teachers to choose.
 *
 * Inputs: `request` { roomId, start, end, assign? }, `options` from coverageRules.coverOptions,
 * `covers` [{ id, name, start, end }] (the room's covers in the stretch), `rooms`, `words`.
 * Events: `choose` { teacherId }, `remove` { coverId } and `close`.
 */
export default class KvellCoverPanel extends LightningElement {
    @api request;
    @api options = [];
    @api covers = [];
    @api rooms = [];
    @api words;
    confirming = null; // the cover whose Remove is being asked about
    focusNext = null; // where focus goes after the next render

    get isAssign() {
        return this.request?.assign !== false;
    }

    get heading() {
        const { roomId, start, end } = this.request ?? {};
        const when = start && end ? spoken(start, end) : '';
        return this.isAssign
            ? `Assign ${word('cover', this.words)}: ${this.roomName(roomId)}, ${when}`
            : `Who is ${word('covering', this.words)} ${this.roomName(roomId)}, ${when}`;
    }

    get hasCovers() {
        return (this.covers ?? []).length > 0;
    }

    get coversHeading() {
        return `Already ${word('covering', this.words)} here`;
    }

    get chooseHeading() {
        return `Assign ${aWord('teacher', this.words)}`;
    }

    get removeQuestion() {
        return `Remove this ${word('cover', this.words)}?`;
    }

    get coverRows() {
        return (this.covers ?? []).map((c) => {
            const name = c.name?.trim() || NO_NAME;
            const times = spoken(c.start, c.end);
            return { id: c.id, name, times, confirming: this.confirming === c.id, removeLabel: `Remove ${name}'s ${word('cover', this.words)}, ${times}` };
        });
    }

    /** It opened in place, widening the room's column, so closing it collapses the column. */
    get closeLabel() {
        return 'Collapse';
    }

    get rows() {
        return (this.options ?? []).map((o) => {
            const name = o.name?.trim() || NO_NAME;
            const effects = o.effects.map((e, i) => ({ key: `e${i}`, text: this.effectText(e) }));
            // A cover during the teacher's absence fills nothing (R3), so choosing them is flagged.
            if (o.facts.some((f) => f.status === 'absent')) effects.push({ key: 'absent', text: `Choosing them fills nothing while they are ${word('absent', this.words)}` });
            // The Assign button is described by the teacher's facts and effects, so a screen reader
            // hears where they are and what choosing them would do with the button (ACT-19).
            const factsId = `facts-${o.teacherId}`;
            const effectsId = `effects-${o.teacherId}`;
            return {
                teacherId: o.teacherId,
                factsId,
                effectsId,
                describedBy: effects.length > 0 ? `${factsId} ${effectsId}` : factsId,
                name,
                // "Assign", as the panel is named: one word for the action on every screen (U15).
                chooseLabel: `Assign ${name}`,
                facts: o.facts.map((f, i) => ({ key: `f${i}`, text: `${this.factText(f)}, ${spoken(f.start, f.end)}` })),
                effects,
                hasEffects: effects.length > 0
            };
        });
    }

    get isEmpty() {
        return this.isAssign ? (this.options ?? []).length === 0 : !this.hasCovers;
    }

    get emptyText() {
        return this.isAssign ? `No active ${word('teachers', this.words)}.` : `Nobody is ${word('covering', this.words)} here now.`;
    }

    factText(fact) {
        const w = (k) => word(k, this.words);
        switch (fact.status) {
            case 'onShift':
                return `On shift, not in ${aWord('room', this.words)}`;
            case 'notScheduled':
                return 'Not scheduled';
            case 'inThisRoom':
                return `Already in this ${w('room')}`;
            case 'inRoom':
                return `In ${this.roomName(fact.roomId)}`;
            case 'covering':
                return `${Word('covering', this.words)} ${this.roomName(fact.roomId)}`;
            case 'break':
                return `On ${w('break')}`;
            case 'planning':
                return Word('planning', this.words);
            case 'absent':
                return Word('absent', this.words);
            default:
                return 'Double-booked';
        }
    }

    effectText(effect) {
        const room = this.roomName(effect.roomId);
        const when = spoken(effect.start, effect.end);
        return effect.kind === 'under'
            ? `${room} would be ${effect.short} ${word('under', this.words)}, ${when}`
            : `${room} would have no ${word('lead', this.words)}, ${when}`;
    }

    roomName(roomId) {
        return (this.rooms ?? []).find((r) => r.id === roomId)?.name?.trim() || NO_NAME;
    }

    // The panel opens with focus on it, so Escape and the keyboard work straight away.
    renderedCallback() {
        if (this.focusNext) {
            const target = this.template.querySelector(this.focusNext);
            this.focusNext = null;
            target?.focus();
        }
        if (focused.has(this)) return;
        focused.add(this);
        this.template.querySelector('[data-close]')?.focus();
    }

    /** Remove asks first, in the cover's row. */
    handleAskRemove(event) {
        const id = event.currentTarget.dataset.coverId;
        this.confirming = id;
        this.focusNext = `[data-action="remove"][data-cover-id="${id}"]`;
    }

    /** Keep sends nothing and puts focus back on that cover's Remove. */
    handleKeep() {
        const id = this.confirming;
        this.confirming = null;
        this.focusNext = `[data-action="ask-remove"][data-cover-id="${id}"]`;
    }

    handleRemove(event) {
        this.confirming = null;
        this.dispatchEvent(new CustomEvent('remove', { detail: { coverId: event.currentTarget.dataset.coverId } }));
    }

    handleChoose(event) {
        this.dispatchEvent(new CustomEvent('choose', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }

    handleClose() {
        this.dispatchEvent(new CustomEvent('close'));
    }

    /** Escape answers Keep while Remove is being asked about, and closes the panel otherwise. */
    handleKeydown(event) {
        if (event.key !== 'Escape') return;
        if (this.confirming) this.handleKeep();
        else this.handleClose();
    }
}
