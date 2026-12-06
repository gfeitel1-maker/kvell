import { LightningElement, api } from 'lwc';
import { word, Word, aWord } from 'c/kvellWords';
import { spoken, NO_NAME } from 'c/kvellGrid';

const focused = new WeakSet(); // panels that have taken focus once (not a field, so no re-render)

/**
 * Assign cover (R14): every active teacher, alphabetically, with plain facts about where they are
 * for the chosen time and what choosing them would do to other rooms (D36). Kvell never ranks,
 * recommends or pre-selects anyone (D23), and never shows an absence reason (D25).
 *
 * Inputs: `request` { roomId, start, end }, `options` from coverageRules.coverOptions, `rooms`,
 * `words`. Events: `choose` { teacherId } and `close`.
 */
export default class KvellCoverPanel extends LightningElement {
    @api request;
    @api options = [];
    @api rooms = [];
    @api words;

    get heading() {
        const { roomId, start, end } = this.request ?? {};
        return `Assign ${word('cover', this.words)}: ${this.roomName(roomId)}, ${start && end ? spoken(start, end) : ''}`;
    }

    get closeLabel() {
        return 'Close';
    }

    get rows() {
        return (this.options ?? []).map((o) => {
            const name = o.name?.trim() || NO_NAME;
            const effects = o.effects.map((e, i) => ({ key: `e${i}`, text: this.effectText(e) }));
            // A cover during the teacher's absence fills nothing (R3), so choosing them is flagged.
            if (o.facts.some((f) => f.status === 'absent')) effects.push({ key: 'absent', text: `Choosing them fills nothing while they are ${word('absent', this.words)}` });
            return {
                teacherId: o.teacherId,
                name,
                chooseLabel: `Choose ${name}`,
                facts: o.facts.map((f, i) => ({ key: `f${i}`, text: `${this.factText(f)}, ${spoken(f.start, f.end)}` })),
                effects,
                hasEffects: effects.length > 0
            };
        });
    }

    get isEmpty() {
        return (this.options ?? []).length === 0;
    }

    get emptyText() {
        return `No active ${word('teachers', this.words)}.`;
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
        if (focused.has(this)) return;
        focused.add(this);
        this.template.querySelector('[data-close]')?.focus();
    }

    handleChoose(event) {
        this.dispatchEvent(new CustomEvent('choose', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }

    handleClose() {
        this.dispatchEvent(new CustomEvent('close'));
    }

    handleKeydown(event) {
        if (event.key === 'Escape') this.handleClose();
    }
}
