import { LightningElement, api } from 'lwc';
import { tellBar } from 'c/kvellBar';
import { escapeKeeps } from 'c/kvellAskFirst';
import { PART } from 'c/kvellPart';
import { peopleView } from 'c/kvellPeopleWords';
import type { DateText, Id } from 'kvell/types';
import type { People, PeopleAnswer, PeopleWork } from 'c/kvellPeopleDesk';
import type { PeoplePage, PeopleView, Taking } from 'c/kvellPeopleWords';
import type { Answers } from 'c/kvellPeopleAsk';
import type { Saved } from 'c/kvellErasePerson';

let tokens = 0; // each change's own token, so only the answer to it settles it
const ENTRIES = 25; // of the access record at a time
const WHAT_IS_SAID = 'what is said'; // focused: what was just said, or where nothing was, the first card's title

/** How many more there are than the entries held show. */
const inOlder = (count: number): string => (count ? `${count} more ${count === 1 ? 'is' : 'are'} in the older entries of the access record below.` : '');

/** What is waiting for the door's answer: what kind of change it was, whom it is about, the request it is about by its title, what is said once the door says it is done, the parts it closes to oneself where it is one's own access, whether this page goes with it, what is said where it isn't there to be done any more, and an erasure's own token (c/kvellErasePerson's). */
type Sent = { token: number, about: 'place' | 'super' | 'decide' | 'remove' | 'erase' | 'seen' | 'other', user?: Id, request?: string, done: string, own?: Id[], isLast?: boolean, gone?: string, erasure?: unknown };

/**
 * People and access (docs/engineering/access-door.md; the picture agreed is the wiki's people-and-access-picture.html). For a super
 * admin: what was done from the account until one of them has seen it, the requests waiting and what a yes to each would open and to whom, who is in charge, who is let in by hand, the super admins,
 * everyone who signs in and removing them, erasing the details of someone whose department they don't open, ending one position or let-in, stepping down, what is outside Kvell's walls, and the access record. For someone in charge of a department:
 * who can open it, asking for someone, and what they asked for; with several, who is in charge of each too. The door decides which of the two its page is, and everything here
 * is worded from that page alone (c/kvellPeopleWords).
 *
 * Deciding, and taking anything away, are each a card by itself, so what is about to happen is read alone. Nothing is said to be done before the door
 * says so; what it refuses, or warns of, is said in its own words, with what to do next beside it, but for its asking to have the page
 * reloaded, which has been done by then. Buttons keep focus while the door is asked, and it is never left on nothing after.
 *
 * Inputs: `people` (c/kvellPeopleDesk's), `told` (what was done, by a screen gone since), `alone` (no frame around it: it says its own name, for someone who opens
 * no department). Event: `peoplework`, with c/kvellPeopleDesk's PeopleWork; it asks for the page when it opens;
 * `lookagain`, with `alone`: whether anything opens to them now.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellPeople extends LightningElement {
    @api alone = false;
    /** What was done to one's own access by the screen this one stands in for: said here, and focused. */
    @api
    get told() {
        return this.said;
    }
    set told(words: string) {
        if (!words) return;
        this.said = words;
        this.focusAfter = WHAT_IS_SAID;
    }
    _people: People | null | undefined;
    view: PeopleView | null = null;

    deciding: Id | null = null; // the request whose card is open
    taking: Taking | null = null; // what is about to be taken away, its card open
    openedBy = ''; // the button a card was opened from, by its selector
    removedId: Id | null = null; // the person just removed
    removedName = '';
    askingSuper = false;
    entries = ENTRIES;
    said = ''; // what was done, once the door said so
    problem = ''; // what the door said instead, or what may not have saved
    placeProblem = '';
    superProblem = '';
    warned = ''; // the door's warning, waiting for "all the same"
    hasStepped = false; // stepped down, so the page refused next is as it should be
    asked = 0; // each ask that went through starts the form afresh
    sent: Sent | null = null;
    focusAfter: string | null = null; // a selector, or WHAT_IS_SAID, focused once it is drawn
    olderFrom: number | null = null; // how many entries were shown when older ones were asked for: the next is focused once it is there
    erased = 0; // each erasure done starts its form afresh
    eraseProblem = ''; // why the last erasure was refused, said beside whoever was found
    eraseSaved: Saved | undefined; // what became of the last erasure, for c/kvellErasePerson
    kept: { place?: Answers | null, super?: Answers | null } = {}; // what was filled in when a form went from the screen

    connectedCallback() {
        this.work({ do: 'read' });
    }

    renderedCallback() {
        if (this.view && !this.alone) tellBar(this, { kind: this.kind });
        this.focusOlder();
        if (!this.focusAfter || (this.focusAfter === WHAT_IS_SAID && this.reading)) return;
        // The screen uses shadow DOM, so its template is there; the selector names a title, a message, a button or a form with its own focus().
        const target = (this.template as ShadowRoot).querySelector(this.focusAfter === WHAT_IS_SAID ? this.whatIsSaid : this.focusAfter) as HTMLElement | null;
        if (!target) return;
        this.focusAfter = null;
        target.focus();
    }

    get whatIsSaid() {
        if (this.said) return '[data-said]';
        if (this.problem) return '[data-problem]';
        return this.error ? '[data-error]' : '[data-title]';
    }

    /** The first of the older entries just shown, since the button that brought the last ones is gone; still on the button when none came. */
    focusOlder() {
        const from = this.olderFrom;
        if (from === null) return;
        const root = this.template as ShadowRoot; // shadow DOM, as above
        const entry = root.querySelectorAll('[data-entry]')[from] as HTMLElement | undefined;
        if (!entry && this.readingOlder) return;
        this.olderFrom = null;
        const target = entry ?? (this.record.isMore ? null : root.querySelector('[data-record-title]') as HTMLElement | null);
        target?.focus();
    }

    // ---------- what it is given ----------

    @api
    get people() {
        return this._people;
    }
    set people(value: People | null | undefined) {
        const before = this._people?.answer;
        const held = this._people?.page;
        const isGone = this._people?.finding && this._people.found && !value?.found && !value?.finding;
        if (held && !value?.page) this.keepForms(); // they go with the page, and are back with it
        if (!held && value?.page) this.problem = ''; // said of a page that couldn't be read, and now is
        this._people = value;
        this.word();
        const answer = value?.answer;
        if (answer && answer !== before && this.sent && answer.token === this.sent.token) this.settle(answer, this.sent);
        // Looked for again after a refusal and not found: what was said beside them is said above, not lost.
        if (isGone && this.eraseProblem) {
            this.problem = this.eraseProblem;
            this.eraseProblem = '';
            // Still as drawn before: focus is lost only where it was in what goes, and is never taken from someone typing elsewhere.
            const form = (this.template as ShadowRoot | null)?.querySelector<HTMLElement & { isInWarning?: boolean }>('[data-erase]');
            if (form?.isInWarning) this.focusAfter = WHAT_IS_SAID;
        }
    }

    /** The page put in words, and a card whose request or person is gone put away. */
    word() {
        const page = this._people?.page;
        this.view = page ? peopleView(page, { now: Date.now() }) : null;
        if (!page) return;
        if (this.deciding && !page.requests.some((r) => r.Id === this.deciding)) this.deciding = null;
        if (this.taking && !this.take) this.taking = null;
    }

    // ---------- asking the door ----------

    work(work: PeopleWork) {
        this.dispatchEvent(new CustomEvent('peoplework', { detail: work }));
    }

    read() {
        if (this.reading) return;
        this.hasStepped = false;
        this.focusAfter = WHAT_IS_SAID; // the button pressed goes once it is read
        this.work({ do: 'read' });
    }

    /** `alone`: whether a department opens to them now. */
    lookAgain() {
        this.dispatchEvent(new CustomEvent('lookagain'));
    }

    /**
     * One change at a time: a second press does nothing until the door answers, and no card opens or is left, so the answer is said
     * beside what it answers. `stillSo`, as c/kvellPeopleDesk's.
     */
    send(change: Record<string, unknown>, sent: Omit<Sent, 'token'>, stillSo?: (page: PeoplePage) => boolean) {
        if (this.sent) return;
        this.quiet();
        this.sent = { ...sent, token: ++tokens };
        this.work({ do: 'change', token: this.sent.token, change, isThere: this.isThere, ...(sent.own ? { own: { said: sent.done, closed: sent.own } } : {}), ...(stillSo ? { stillSo } : {}) });
    }

    /** Whether this screen is still shown to say what became of a change. */
    isThere = () => this.isConnected;

    /** What the last answer said goes when something else begins. */
    quiet() {
        this.said = '';
        this.eraseProblem = '';
        this.problem = '';
        this.placeProblem = '';
        this.superProblem = '';
        this.warned = '';
        this.hasStepped = false;
    }

    settle(answer: PeopleAnswer, sent: Sent) {
        this.sent = null;
        if (answer.kind === 'warn') {
            this.warned = answer.message ?? '';
            this.focusAfter = '[data-action="take-yes"]';
            return;
        }
        if (!answer.ok) {
            const words = this.refusal(answer, sent);
            if (sent.about === 'erase' && this.isAll && this.found) {
                this.eraseSaved = { token: sent.erasure, ok: false, error: words };
                this.eraseProblem = words;
            }
            else if (sent.about === 'place' && this.canAsk) this.placeProblem = words;
            else if (sent.about === 'super' && this.askingSuper && this.view) this.superProblem = words;
            else {
                this.problem = words;
                this.focusAfter = this.decision || this.take ? '[data-title]' : WHAT_IS_SAID; // no card where the page couldn't be read again
            }
            return;
        }
        this.said = answer.said ?? (answer.alone ? `${sent.done} You decided it alone, and the access record says so.` : sent.done);
        this.deciding = null;
        this.taking = null;
        this.hasStepped = sent.isLast === true;
        this.focusAfter = WHAT_IS_SAID;
        if (sent.about === 'place' || sent.about === 'super') this.kept = { ...this.kept, [sent.about]: null };
        if (sent.about === 'place') this.asked += 1;
        if (sent.about === 'super') this.askingSuper = false;
        if (sent.about === 'erase') this.erased += 1;
        if (sent.about === 'remove' && sent.user && !answer.unread) {
            this.removedId = sent.user;
            this.said = '';
            this.focusAfter = '[data-title]';
        }
    }

    /** The door's words, but for its asking to reload the page: it has just been read again, so what is gone is said to be, by name. */
    refusal(answer: PeopleAnswer, sent: Sent): string {
        if (answer.kind === 'changed' && sent.gone && this.view && !this.take) return `${sent.gone} Nothing was saved.`;
        if (answer.why !== 'gone' || !this.view) return answer.message ?? '';
        if (sent.about === 'seen') return this.view.toSee() ? 'Something more was done from the account since you opened this. Please look at it again. Nothing was saved.' : 'Another super admin has seen it already. Nothing was saved.';
        return `${sent.request ? `${sent.request}. That request` : 'That'} isn't there any more. Nothing was saved.`;
    }

    get sending() {
        return this.sent !== null;
    }

    /** What the buttons are while the door is asked: said to be off, and still there to hold focus. */
    get busy() {
        return this.sending ? 'true' : null;
    }

    get status() {
        return this.sending ? 'Saving…' : this.said;
    }

    /** What is filled in, kept while its form isn't there. */
    keepForms() {
        for (const form of (this.template as ShadowRoot).querySelectorAll('[data-ask]')) this.kept = { ...this.kept, [(form as HTMLElement).dataset['ask'] as string]: (form as HTMLElement & { answers: Answers }).answers }; // each is a c-kvell-people-ask (the casts)
    }

    // ---------- the page ----------

    /** Its cards in one column; with no frame around it, set in from the window's edge as a card's own words are. */
    get pageClass() {
        return `kv-form kv-enter${this.alone ? ' kv-panel-card' : ''}`;
    }

    get isLoading() {
        return !this.view;
    }

    get reading() {
        return this._people?.reading === true;
    }

    get busyReading() {
        return this.reading ? 'true' : null;
    }

    /** Not beside what became of a change: that is said, with the same way to try again. */
    get showsError() {
        return !this.problem && !this.hasStepped && !this.sent?.isLast;
    }

    get error() {
        return this.reading ? '' : this._people?.error ?? '';
    }

    get kind() {
        return this.view?.kind ?? '';
    }

    get isAll() {
        return this.view?.isAll === true;
    }

    get today(): DateText | null {
        return this._people?.page?.day ?? null;
    }

    // ---------- waiting requests ----------

    get waiting() {
        return (this.view?.waiting() ?? []).map((r) => ({ ...r, canLook: this.isAll && !r.isMine, lookLabel: `Look at the request for ${r.title}`, withdrawLabel: `Withdraw the request for ${r.title}` }));
    }

    get waitingCount() {
        return `${this.waiting.length} waiting`;
    }

    get showWaiting() {
        return this.isAll || this.waiting.length > 0;
    }

    look(event: Event & { currentTarget: HTMLElement }) {
        if (this.sent) return;
        const { id } = event.currentTarget.dataset;
        this.openCard(`[data-action="look"][data-id="${id}"]`);
        this.deciding = id ?? null;
    }

    /** A card by itself in place of the lists, opened from the button `openedBy` names. */
    openCard(openedBy: string) {
        this.keepForms();
        this.quiet();
        this.removedId = null;
        this.openedBy = openedBy;
        this.focusAfter = '[data-title]';
    }

    /** The request's own row, by its id. */
    rowOf(id: Id | null | undefined) {
        return this.waiting.find((r) => r.id === id);
    }

    withdraw(event: Event & { currentTarget: HTMLElement }) {
        const row = this.rowOf(event.currentTarget.dataset['id']);
        if (row) this.send({ do: 'withdraw', request: row.id }, { about: 'other', request: row.title, done: `Withdrawn. ${row.title}.` });
    }

    get decision() {
        return this.deciding ? this.view?.decision(this.deciding) ?? null : null;
    }

    approve() {
        const { decision } = this;
        if (decision) this.send(decision.yes, { about: 'decide', request: decision.title, done: `Approved. ${decision.title}.` });
    }

    refuse() {
        const { decision } = this;
        if (decision) this.send({ do: 'decide', request: decision.id, yes: false }, { about: 'decide', request: decision.title, done: `Refused. ${decision.title}.` });
    }

    /** Back to the lists, onto the button it was opened from. */
    back() {
        if (this.sent) return;
        this.focusAfter = this.openedBy;
        this.quiet();
        this.deciding = null;
        this.taking = null;
    }

    // ---------- who is in charge, and who is let in ----------

    get treeTitle() {
        return this.isAll ? 'Who is in charge' : 'Who is in charge here';
    }

    get tree() {
        return (this.view?.tree() ?? []).map((p) => ({ ...p, positions: p.positions.map((x) => ({ ...x, canEnd: this.isAll && x.holders.length > 0, holders: x.holders.map((h) => ({ ...h, endLabel: `End ${h.name} being in charge of ${p.name}${p.positions.length > 1 ? `, as ${x.title}` : ''}` })) })), className: `under level-${Math.min(p.level, 3)}`, isEmpty: p.positions.length > 0 && p.positions.every((x) => x.isEmpty) }));
    }

    /** Someone with one department is told who is in charge of it by who can open it, below. */
    get showTree() {
        return this.isAll || this.tree.length > 1;
    }

    get openers() {
        return this.view?.openers() ?? [];
    }

    get letIns() {
        return (this.view?.letInRows() ?? []).map((l) => ({ ...l, endLabel: `End letting ${l.name} in to ${l.text}` }));
    }

    // ---------- asking ----------

    get places() {
        return this.view?.places() ?? [];
    }

    get canAsk() {
        return this.places.length > 0;
    }

    get choices() {
        return this.view?.choices() ?? [];
    }

    get already() {
        return this.view?.alreadyHere() ?? [];
    }

    get askLabel() {
        return this.isAll ? 'Ask' : 'Ask a super admin';
    }

    get askForms() {
        return [{ key: `ask-${this.asked}` }];
    }

    ask(event: CustomEvent<{ change: Record<string, unknown> }> & { currentTarget: HTMLElement }) {
        const about = event.currentTarget.dataset['ask'] === 'super' ? 'super' : 'place';
        this.send(event.detail.change, { about, done: 'Asked. It is under Waiting for a yes, and nothing opens until then.' });
    }

    get superAdmins() {
        return (this.view?.superAdmins() ?? []).map((s) => ({ ...s, canStepDown: this.view?.canStepDown === true && s.id === this._people?.page?.me }));
    }

    get superChoices() {
        const supers = new Set(this.superAdmins.map((s) => s.id));
        return this.choices.filter((c) => !supers.has(c.id));
    }

    /** Why there is no way to step down. */
    get isOnlySuper() {
        return this.isAll && !this.view?.canStepDown;
    }

    get showAddSuper() {
        return !this.askingSuper;
    }

    openSuper() {
        this.quiet();
        this.askingSuper = true;
        this.focusAfter = '[data-ask="super"]';
    }

    closeSuper() {
        this.kept = { ...this.kept, super: null };
        this.askingSuper = false;
        this.superProblem = '';
        this.focusAfter = '[data-action="add-super"]';
    }

    /** What was done from the account and nobody has seen yet; not over a card that has the page to itself. */
    get toSee() {
        const found = this.decision || this.taking ? null : this.view?.toSee() ?? null;
        return found && { ...found, olderLine: inOlder(found.older) };
    }

    get fromAccount() {
        return PART.people.fromAccount;
    }

    saySeen() {
        const { toSee } = this;
        if (toSee) this.send({ do: 'seen', to: toSee.to }, { about: 'seen', done: 'Seen. It stays in the access record.' });
    }

    get aloneMade() {
        return this.view?.madeAlone() ?? { rows: [], older: 0 };
    }

    get hasAlone() {
        return this.aloneMade.rows.length + this.aloneMade.older > 0;
    }

    get aloneOlder() {
        return inOlder(this.aloneMade.older);
    }

    // ---------- everyone, and taking access away ----------

    get everyone() {
        return (this.view?.everyone() ?? []).map((p) => ({ ...p, removeLabel: `Remove ${p.name}` }));
    }

    get leftBehind() {
        return (this.view?.leftBehind() ?? []).map((p) => ({ ...p, tryLabel: `Try again for ${p.name}` }));
    }

    /** Those removed whose name can be taken out. */
    get removedPeople() {
        return (this.view?.removedPeople() ?? []).map((p) => {
            const outText = p.isAgain ? 'Take it out again' : 'Take their name out';
            return { ...p, outText, outLabel: `${outText}: ${p.name}` };
        });
    }

    openNameOut(event: Event & { currentTarget: HTMLElement }) {
        const user = event.currentTarget.dataset['id'] as Id;
        this.openTaking({ do: 'eraseName', user }, `[data-action="erase-name"][data-id="${user}"]`);
    }

    openRemoval(event: Event & { currentTarget: HTMLElement }) {
        const user = event.currentTarget.dataset['id'] as Id; // each button carries it, as those below do (the casts)
        this.openTaking({ do: 'remove', user }, `[data-action="remove"][data-id="${user}"]`);
    }

    openEndHolder(event: Event & { currentTarget: HTMLElement }) {
        const { position, user } = event.currentTarget.dataset as { position: Id, user: Id };
        this.openTaking({ do: 'end', position, user }, `[data-action="end"][data-position="${position}"][data-user="${user}"]`);
    }

    openEndLetIn(event: Event & { currentTarget: HTMLElement }) {
        const letIn = event.currentTarget.dataset['id'] as Id;
        this.openTaking({ do: 'end', letIn }, `[data-action="end"][data-id="${letIn}"]`);
    }

    openStepDown() {
        this.openTaking({ do: 'stepDown' }, '[data-action="step-down"]');
    }

    openTaking(taking: Taking, openedBy: string) {
        if (this.sent) return;
        this.openCard(openedBy);
        this.taking = taking;
    }

    get take() {
        return this.taking ? this.view?.taking(this.taking) ?? null : null;
    }

    get takeLabel() {
        return `${this.take?.yes ?? ''}${this.warned ? ' all the same' : ''}`;
    }

    /**
     * `sure` only once the door has warned, and its warning is beside the button. The door can't tell what was listed here, so it is sent
     * only when it still does just that.
     */
    takeAway() {
        const { take, taking } = this;
        if (!take || !taking || this.sent) return;
        const isRemoval = taking.do === 'remove';
        if (isRemoval) this.removedName = this.view?.nameOf(taking.user) ?? '';
        const listed = (shown: typeof take | null) => JSON.stringify([shown?.now, shown?.stays].map((lines) => [...lines ?? []].sort()));
        this.send({ ...taking, ...(this.warned ? { sure: true } : {}) }, { about: isRemoval ? 'remove' : 'other', ...(isRemoval ? { user: taking.user } : {}), done: take.done, ...(take.own ? { own: take.own } : {}), isLast: taking.do === 'stepDown', gone: taking.do === 'stepDown' ? "You can't step down as things are now." : "That isn't there any more." },
            (page) => listed(peopleView(page).taking(taking)) === listed(take));
    }

    keep() {
        this.back();
    }

    /** Escape leaves things as they are, as Keep does; never while the door is being asked. */
    takeKey(event: KeyboardEvent) {
        if (escapeKeeps(event)) this.keep();
    }

    get removed() {
        if (!this.removedId || !this.view) return null;
        const row = this.view.leftBehind().find((p) => p.id === this.removedId);
        const left = row?.lines.length ? row.lines : this.view.staysOf(this.removedId);
        return { title: `${this.removedName} is removed`, left, hasLeft: left.length > 0, canTry: row?.canTry === true };
    }

    closeRemoved() {
        this.removedId = null;
        this.focusAfter = WHAT_IS_SAID;
    }

    /** What a removal left tried again for one person, or the check of everyone when none is named. */
    finish(event: Event & { currentTarget: HTMLElement }) {
        if (this.sent) return;
        this.quiet();
        this.sent = { token: ++tokens, about: 'other', done: 'Kvell has started. It can take a few minutes, so open this page again to see it done.' };
        this.work({ do: 'finish', token: this.sent.token, user: event.currentTarget.dataset['id'] ?? null, isThere: this.isThere });
    }

    // ---------- erasing someone's details ----------

    get found() {
        return this._people?.found ?? null;
    }

    get finding() {
        return this._people?.finding === true;
    }

    get eraseForms() {
        return [{ key: `erase-${this.erased}` }];
    }

    get departments() {
        return (this._people?.page?.parts ?? []).map(({ Id: id, Name }) => ({ id, name: Name ?? '' }));
    }

    get findProblem() {
        return this._people?.findError ?? '';
    }

    find(event: CustomEvent<{ name: string, number: string | null }>) {
        if (this.sent) return;
        this.quiet();
        this.work({ do: 'find', ...event.detail });
    }

    /** At the moment they were found, so a change since is refused; the door finds their department, and says nothing of it. */
    erase(event: CustomEvent<{ change: { name: string, token: string, jobs?: Id[] } }>) {
        const { found } = this;
        const { name, token, jobs } = event.detail.change;
        if (!found?.id) return;
        if (this.sent) {
            this.eraseSaved = { token, ok: false, error: 'Something else is still being saved. Please try again in a moment. Nothing was erased.' };
            return;
        }
        this.quiet();
        this.sent = { token: ++tokens, about: 'erase', done: "Erased a person's details.", erasure: token };
        this.work({ do: 'erase', token: this.sent.token, change: { erase: found.id, name, seen: found.now, elsewhere: true, ...(jobs ? { jobs } : {}) }, isThere: this.isThere });
    }

    get outside() {
        return this.view?.outside ?? [];
    }

    /** What the center's move left to do; not over a decision or a warning, which has the page to itself. */
    get unfinished() {
        return this.decision || this.taking ? null : this.view?.moveUnfinished() ?? null;
    }

    get late() {
        return this.view?.late ?? '';
    }

    // ---------- the access record ----------

    get record() {
        return this.view?.record(this.entries) ?? { rows: [], isMore: false, isAllHeld: true };
    }

    get readingOlder() {
        return this._people?.readingOlder === true;
    }

    get busyOlder() {
        return this.readingOlder ? 'true' : null;
    }

    get olderError() {
        return this._people?.olderError ?? '';
    }

    /** The next entries: those held first, and the door asked for older ones once these are all shown. */
    showOlder() {
        if (this.readingOlder) return;
        this.olderFrom = this.record.rows.length;
        if (this.entries + ENTRIES > (this._people?.page?.record?.length ?? 0)) this.work({ do: 'older' });
        this.entries += ENTRIES;
    }
}
