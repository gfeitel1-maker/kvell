import { LightningElement, api } from 'lwc';
import { tellBar } from 'c/kvellBar';
import { moveView } from 'c/kvellMoveWords';
import type { Id } from 'kvell/types';
import type { Edit, Move, MoveSaid, MoveWork } from 'c/kvellMoveDesk';
import type { MoveView } from 'c/kvellMoveWords';

/** How long after the last letter what is typed is kept, so a page closed in the middle of it loses little. */
const TYPED_AFTER = 1000;
const TITLE = '[data-title]';

/**
 * The move of a center to People and access (docs/engineering/access-move.md): for whoever runs the account Kvell is kept in, opened from there. Before the
 * yes: what would be different, everything that needs an answer, and the one button that moves it. After it: what is left, and who opens what
 * against what the yes said. The words are c/kvellMoveWords', the calls c/kvellMoveDesk's.
 *
 * Nothing is chosen before it is said. An answer shows at once and is kept as it is given; the yes waits until every one is. It is pressed
 * once, and nothing is said to be moved before the page itself says so. A button keeps focus while the door is asked; when what had it is gone, the
 * title of what came in its place has it.
 *
 * Inputs: `move` (c/kvellMoveDesk's), `alone` (no frame around it: it says its own name, for someone who opens no location).
 * Event: `movework`, with c/kvellMoveDesk's MoveWork; it says when it opens and when it goes.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellMove extends LightningElement {
    @api alone = false;
    _move: Move | null | undefined;
    view: MoveView | null = null;

    said = '';
    problem = '';
    typing: { key: string, value: string, edit: (value: string) => Edit, sawGone: boolean } | null = null; // being typed, and not given yet; `sawGone`, begun with the line that names were cleared on the page
    typingTimer: ReturnType<typeof setTimeout> | undefined;
    email = '';
    emailError = '';
    twinIds: [Id, Id] | null = null; // the two being said to be one person, '' for one not chosen; that part open
    pairError = '';
    openPlaces: Id[] = []; // whose names are shown
    isChecking = false; // "Check again" was pressed
    asking = ''; // the question last answered
    heldFocus: { set: string, option: string } | null = null; // the choice that had focus as the page was drawn again
    focusAfter = ''; // a selector, focused once it is drawn

    connectedCallback() {
        this.work({ do: 'open' });
    }

    disconnectedCallback() {
        this.giveTyped();
        this.work({ do: 'close' });
    }

    renderedCallback() {
        if (this.view && !this.alone) tellBar(this, { kind: this.view.kind });
        const root = this.template as ShadowRoot; // shadow DOM, so its template is there
        // A row drawn another way can lose the focus of a choice that is still in it.
        const was = this.heldFocus;
        this.heldFocus = null;
        if (was && !root.activeElement) ([...root.querySelectorAll('input[data-option]')] as HTMLInputElement[]).find((i) => i.dataset['set'] === was.set && i.dataset['option'] === was.option)?.focus(); // an input, by its selector
        // A question answered can take itself off the page: its list has the focus then.
        if (this.asking && this.view?.before && !this.view.before.rows.some((r) => r.sets.some((s) => s.key === this.asking))) {
            this.asking = '';
            if (!root.activeElement) this.focusAfter = '[data-questions]';
        }
        if (!this.focusAfter) return;
        const target = root.querySelector(this.focusAfter) as HTMLElement | null; // each selector names something with its own focus()
        if (!target) return;
        this.focusAfter = '';
        target.focus();
    }

    // ---------- what it is given ----------

    @api
    get move() {
        return this._move;
    }
    set move(value: Move | null | undefined) {
        const was = this._move;
        const { set, option } = (this.template?.activeElement as HTMLElement | null | undefined)?.dataset ?? {}; // whatever has focus is an element of this page
        if (set && option) this.heldFocus = { set, option };
        this._move = value;
        this.view = value?.page ? moveView(value, { now: Date.now() }) : null;
        const isHeardSince = this.problem !== '' && was?.unheard === true && !value?.unheard && value?.answer?.do === 'yes' && value.answer.unknown === true;
        if (isHeardSince) this.problem = '';
        if (value?.answer && (value.answer !== was?.answer || isHeardSince)) this.settle(value.answer);
        if (this.isChecking && was?.reading && !value?.reading) {
            this.isChecking = false;
            if (!value?.error) this.said = this.view?.after && !this.hasLeft ? this.view.after.what : 'Kvell looked again.';
            if (!this.hasLeft) this.focusAfter = TITLE;
        }
        // The page became another one: moved, being moved, or not any more.
        if (was?.stage && value?.stage && was.stage !== value.stage && !(was.stage === 'moved' && value.stage === 'done')) {
            if (value.stage !== 'looking') this.focusAfter = value.stage === 'draft' && this.problem ? '[data-problem]' : TITLE;
        }
    }

    /** What the door made of a change, the page read again since. */
    settle(answer: MoveSaid) {
        const isMoved = this._move?.stage === 'moved' || this._move?.stage === 'done' || this._move?.stage === 'holding';
        if (answer.do === 'add' && !answer.ok) {
            this.emailError = answer.message ?? '';
            this.focusAfter = '[data-email]';
            return;
        }
        if (answer.do === 'yes' && isMoved) return; // the page says it, and only the page
        if (!answer.ok) {
            // Read again since, the page knows better than a connection that was lost.
            const isUnheard = answer.do === 'yes' && answer.unknown;
            this.problem = !isUnheard ? answer.message ?? '' : this.isUnsure ? 'Kvell didn\'t hear back after your yes. Press "Try again" to see what became of it.' : "Kvell didn't hear back, and nothing is moved so far. Look again in a moment before you press yes again.";
            this.focusAfter = '[data-problem]';
            return;
        }
        if (answer.do === 'look' && this._move?.stage === 'draft') this.said = 'Kvell looked again.';
        if (answer.do === 'add') {
            this.said = 'Added. Say whether to keep them, below.';
            this.email = '';
            this.focusAfter = '[data-questions]';
        }
        if (answer.do === 'goOn' && !this.hasLeft) this.focusAfter = TITLE;
        if (answer.do === 'sayLooked') this.focusAfter = '[data-ticked]';
    }

    work(work: MoveWork) {
        this.dispatchEvent(new CustomEvent('movework', { detail: work }));
    }

    /** One change, with what was said before put away. Each button asks first whether one is being sent. */
    send(work: MoveWork) {
        this.said = '';
        this.problem = '';
        this.work(work);
    }

    // ---------- what is shown ----------

    get pageClass() {
        return `kv-form kv-enter${this.alone ? ' kv-panel-card' : ''}`;
    }

    get status() {
        const { sending } = this._move ?? {};
        if (sending === 'yes') return 'Kvell is looking once more…';
        if (sending === 'look') return 'Looking…';
        return sending ? 'Saving…' : this.said;
    }

    get error() {
        return this._move?.error ?? '';
    }

    get isLoading() {
        return !this.view;
    }

    get reading() {
        return this._move?.reading ? 'true' : null;
    }

    get kind() {
        return this.view?.kind ?? '';
    }

    get until() {
        return this.view?.until ?? '';
    }

    get oneWay() {
        return this.view?.oneWay ?? '';
    }

    get threeWords() {
        return this.view?.threeWords ?? [];
    }

    get waiting() {
        return this.view?.waiting ?? null;
    }

    /** A yes with no answer, and no page read since: it may have been taken. */
    get isUnsure() {
        return this._move?.unheard === true;
    }

    get openingTitle() {
        return this.isUnsure ? "Kvell can't tell yet whether this center is moved." : 'Nothing has changed yet.';
    }

    /** Not beside "It's being moved now.": nothing there can be answered, and it may not be so any more. */
    get before() {
        return this._move?.stage === 'holding' ? null : this.view?.before ?? null;
    }

    get after() {
        return this.view?.after ?? null;
    }

    /** Something is being sent, or looked at: a button waits. */
    get busy() {
        return this._move?.sending || this._move?.stage === 'looking' ? 'true' : null;
    }

    /** No answer can be given while a change is sent, or Kvell looks. */
    get locked() {
        return this.busy === 'true';
    }

    // ---------- the questions ----------

    get questionsTitle() {
        return this.before?.left ? 'What needs your answer' : 'Your answers';
    }

    get questionsCount() {
        const { left = 0, total = 0 } = this.before ?? {};
        return left ? `${left} left` : `${total} of ${total} answered`;
    }

    get rows() {
        const valueOf = (key: string, value: string): string => (this.typing?.key === key ? this.typing.value : value);
        return (this.before?.rows ?? []).map((r) => ({
            ...r, sets: r.sets.map((s) => ({ ...s, options: s.options.map((o) => ({ ...o, type: s.isTick ? 'checkbox' : 'radio' })), text: s.text && { ...s.text, value: valueOf('name', s.text.value), isWrong: String(Boolean(s.text.error)) } }))
        }));
    }

    choose(event: Event & { currentTarget: HTMLInputElement }) {
        const { set, option } = event.currentTarget.dataset;
        const chosen = this.before?.rows.flatMap((r) => r.sets).find((s) => s.key === set)?.options.find((o) => o.key === option);
        const edit = event.currentTarget.checked ? chosen?.on : chosen?.off;
        if (!edit) return;
        this.asking = set ?? '';
        this.answer(edit);
    }

    answer(edit: Edit) {
        if (this.locked) return;
        this.said = '';
        this.problem = '';
        this.work({ do: 'answer', edit });
    }

    get titles() {
        return (this.before?.titles ?? []).map((t) => {
            const isTyping = this.typing?.key === `title ${t.location ?? ''}`;
            return { ...t, at: t.location ?? '', value: isTyping ? this.typing?.value : t.value, error: isTyping ? '' : t.error, isWrong: String(!isTyping && Boolean(t.error)) };
        });
    }

    /** What is typed stays in its box whatever is read meanwhile, and is given once the box is left or the typing stops. */
    type(event: Event & { currentTarget: HTMLInputElement }) {
        const { text, location } = event.currentTarget.dataset;
        const key = text === 'title' ? `title ${location ?? ''}` : 'name';
        if (this.typing && this.typing.key !== key) this.giveTyped();
        // A box left with nothing typed in it since it was last given began nothing.
        const sawGone = this.typing ? this.typing.sawGone : event.type === 'input' && Boolean(this.before?.typedGone);
        this.typing = { key, value: event.currentTarget.value, sawGone, edit: (value) => (text === 'title' ? { q: 'title', location: location || null, title: value } : { q: 'name', name: value }) };
        clearTimeout(this.typingTimer);
        this.typingTimer = setTimeout(() => this.giveTyped(), TYPED_AFTER);
    }

    typed(event: Event & { currentTarget: HTMLInputElement }) {
        this.type(event);
        this.giveTyped();
    }

    giveTyped() {
        clearTimeout(this.typingTimer);
        const { typing } = this;
        if (!typing) return;
        this.typing = null;
        this.work({ do: 'answer', edit: typing.edit(typing.value), sawGone: typing.sawGone });
    }

    get answerProblem() {
        return this._move?.answerProblem ?? '';
    }

    get isKeeping() {
        return this._move?.isKeeping ? 'true' : null;
    }

    keepAnswers() {
        this.focusAfter = '[data-questions]';
        this.work({ do: 'keepAnswers' });
    }

    // ---------- someone who has never signed in, and two sign-ins of one person ----------

    get isEmailWrong() {
        return String(Boolean(this.emailError));
    }

    typeEmail(event: Event & { currentTarget: HTMLInputElement }) {
        this.email = event.currentTarget.value;
        this.emailError = '';
    }

    add(event: Event) {
        event.preventDefault();
        if (this.locked) return;
        this.emailError = '';
        this.send({ do: 'add', email: this.email });
    }

    get canPair() {
        return (this.before?.twins.length ?? 0) > 1;
    }

    get isPairClosed() {
        return this.twinIds === null;
    }

    get twins() {
        return (this.before?.twins ?? []).map((t) => ({ ...t, isFirst: t.id === this.chosenTwins[0]?.id, isSecond: t.id === this.chosenTwins[1]?.id }));
    }

    /** The two chosen, while they are still in the list: one who has left it is chosen no more. */
    get chosenTwins() {
        return (this.twinIds ?? []).map((id) => this.before?.twins.find((t) => t.id === id));
    }

    get noFirst() {
        return !this.chosenTwins[0];
    }

    get noSecond() {
        return !this.chosenTwins[1];
    }

    openPair() {
        this.twinIds = ['', ''];
        this.pairError = '';
        this.focusAfter = '[data-twin="0"]';
    }

    closePair() {
        this.twinIds = null;
        this.focusAfter = '[data-action="pair"]';
    }

    choosePair(event: Event & { currentTarget: HTMLSelectElement }) {
        const { currentTarget: box } = event;
        const [one, other] = this.twinIds ?? ['', ''];
        this.twinIds = box.dataset['twin'] === '0' ? [box.value, other] : [one, box.value];
        this.pairError = '';
    }

    sayPair() {
        const [one, other] = this.chosenTwins;
        if (!one || !other) {
            this.pairError = 'Choose both sign-ins.';
            return;
        }
        if (one.id === other.id) {
            this.pairError = 'Choose two different sign-ins.';
            return;
        }
        this.answer({ q: 'same', users: [one.id, other.id], yes: true });
        this.said = `You said that ${one.name} and ${other.name} are one person. You can change it above.`;
        this.closePair();
    }

    // ---------- what comes of it ----------

    get showDifferentNote() {
        return Boolean(this.before?.isSame || this.before?.canGrow);
    }

    get places() {
        return (this.before?.places ?? []).map((p) => {
            const isOpen = this.openPlaces.includes(p.id);
            const namesText = isOpen ? 'Hide the names' : 'Show the names';
            return { ...p, isOpen, isOpenText: String(isOpen), namesText, namesLabel: `${namesText}: ${p.name}`, showsHow: isOpen && p.people.some((x) => x.change) };
        });
    }

    toggleNames(event: Event & { currentTarget: HTMLElement }) {
        const id = event.currentTarget.dataset['id'] as Id; // on every such button
        this.openPlaces = this.openPlaces.includes(id) ? this.openPlaces.filter((x) => x !== id) : [...this.openPlaces, id];
    }

    changeHow(event: Event & { currentTarget: HTMLElement }) {
        const change = this.before?.places.flatMap((p) => p.people).find((x) => x.key === event.currentTarget.dataset['change'])?.change;
        if (change) this.answer(change.edit);
    }

    // ---------- the changes ----------

    get lookLabel() {
        return this.before?.canTryQueue ? 'Try again' : 'Look again';
    }

    look() {
        if (this.locked) return;
        this.giveTyped();
        this.send({ do: 'look' });
    }

    read() {
        if (this._move?.reading) return;
        this.focusAfter = this.view ? '' : TITLE;
        this.work({ do: 'read' });
    }

    get cantSayYes() {
        return this.before?.canSayYes && !this.typing && !this.locked && !this.isUnsure ? null : 'true';
    }

    get yesLabel() {
        return this._move?.sending === 'yes' ? 'Looking once more…' : 'Yes, move this center';
    }

    get yesNote() {
        return this.isUnsure ? 'Press "Try again" first, to see what became of your yes.' : this.before?.held || this.before?.yesNote || '';
    }

    sayYes() {
        if (this.cantSayYes) return;
        this.send({ do: 'yes' });
    }

    get hasLeft() {
        return Boolean(this.after?.steps.length || this.after?.settings.length);
    }

    /** Only while there is something Kvell itself can do. */
    get canGoOn() {
        return Boolean(this.after?.steps.length) && !this.after?.isByHand;
    }

    get busyGoing() {
        return this.busy || (this.after?.isRunning ? 'true' : null);
    }

    goOn() {
        if (this.busyGoing) return;
        this.send({ do: 'goOn' });
    }

    check() {
        if (this.busy || this._move?.reading) return;
        this.said = '';
        this.problem = '';
        this.isChecking = true;
        this.work({ do: 'read' });
    }

    sayLooked() {
        if (this.busy) return;
        this.send({ do: 'sayLooked' });
    }
}
