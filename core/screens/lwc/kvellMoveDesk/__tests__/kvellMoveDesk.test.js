// The calls of a center's move, over a door the test plays: what is held, sent, sent again and said.
import { moveDesk, answered } from 'c/kvellMoveDesk';

const WORDS = { of: (e) => e.message, isUnknown: (e) => e.lost === true, unknown: "Kvell can't tell whether that was saved." };
const lost = () => Object.assign(new Error("Kvell can't tell whether that was saved."), { lost: true });
const opens = (...ids) => ids.map((User) => ({ User, Location: 'oak', Today: ['chosen'], After: 'inCharge' }));
const DRAFT = { ok: true, me: 'dana', stage: 'draft', until: '2026-12-21', zone: null, locations: [{ Id: 'oak', Name: 'Oak' }], people: [{ Id: 'dana', Name: 'Dana Example' }], opens: opens('dana'), shares: [], notOver: [], answers: {}, draft: 0, ask: [], lookedAt: '2026-12-07T13:00:00Z', mark: 'm0' };
const keep = (user, yes = true) => ({ q: 'keep', users: [user], yes });

/** A door that keeps answers as Kvell's do, by their number; `more` over its page, `change` over its answer. */
function door({ page = {}, change } = {}) {
    const kept = { answers: {}, draft: 0, page };
    const calls = {
        page: jest.fn(async () => ({ ...DRAFT, answers: kept.answers, draft: kept.draft, ...kept.page })),
        change: jest.fn(async (asked) => {
            const said = await change?.(asked, kept);
            if (said) return said;
            if (asked.do === 'answer') {
                if (asked.draft !== kept.draft) return { ok: false, kind: 'changed', why: 'shown', message: 'Something changed since you read this. Please look at it again. Nothing was saved.' };
                Object.assign(kept, { answers: asked.answers, draft: kept.draft + 1 });
            }
            return { ok: true };
        })
    };
    const shown = [];
    const work = moveDesk(calls, (m) => shown.push(m), WORDS);
    return { kept, calls, shown, work, last: () => shown.at(-1), sent: () => calls.change.mock.calls.map(([c]) => c) };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('an answer takes the place of one about the same thing, and leaves the rest as it was', () => {
    let a = answered({ Zone: 'UTC' }, { q: 'keep', users: ['ana', 'lee'], yes: true });
    a = answered(a, { q: 'keep', users: ['lee'], yes: false });
    a = answered(a, { q: 'place', user: 'sam', location: 'oak', as: 'letIn' });
    a = answered(a, { q: 'place', user: 'sam', location: 'oak', as: 'leaveOut' });
    a = answered(a, { q: 'super', user: 'ana', yes: true });
    a = answered(a, { q: 'same', users: ['ana', 'lee'], yes: true });
    a = answered(a, { q: 'same', users: ['lee', 'ana'], yes: false });
    a = answered(a, { q: 'gain', user: 'ana', location: 'oak', yes: true });
    a = answered(a, { q: 'one', yes: true });
    expect(answered(a, { q: 'same', users: ['ana', 'lee'], yes: null }).Same).toEqual([]);
    expect(answered(a, { q: 'zone', zone: 'America/New_York' }).Zone).toBe('America/New_York');
    a = answered(a, { q: 'name', name: 'Maple' });
    a = answered(a, { q: 'title', location: null, title: 'Director' });
    expect(a).toEqual({
        Zone: 'UTC', Keep: [{ User: 'ana', Yes: true }, { User: 'lee', Yes: false }], Places: [{ User: 'sam', Location: 'oak', As: 'leaveOut' }], Supers: [{ User: 'ana', Yes: true }],
        Same: [{ Users: ['lee', 'ana'], Yes: false }], Gains: [{ User: 'ana', Location: 'oak' }], One: true, Name: 'Maple', Titles: [{ Location: null, Title: 'Director' }]
    });
    expect(answered(answered(a, { q: 'super', user: 'ana', yes: null }), { q: 'gain', user: 'ana', location: 'oak', yes: false })).toMatchObject({ Supers: [], Gains: [] });
});

test('an answer shows at once, is kept with all there are, and is known to be kept only once the door has it', async () => {
    const d = door();
    await d.work({ do: 'open' });
    const going = d.work({ do: 'answer', edit: keep('dana') });
    expect(d.last()).toMatchObject({ answers: { Keep: [{ User: 'dana', Yes: true }] }, unkept: 1 });
    await going;
    await d.work({ do: 'answer', edit: { q: 'name', name: 'Maple' } });
    expect(d.sent()).toEqual([{ do: 'answer', answers: { Keep: [{ User: 'dana', Yes: true }] }, draft: 0 }, { do: 'answer', answers: { Keep: [{ User: 'dana', Yes: true }], Name: 'Maple' }, draft: 1 }]);
    expect(d.last()).toMatchObject({ unkept: 0, isKeeping: false, answerProblem: '' });
});

test('answers given while one is being kept go with the next, none lost', async () => {
    const d = door();
    await d.work({ do: 'open' });
    await Promise.all(['ana', 'lee', 'sam'].map((id) => d.work({ do: 'answer', edit: keep(id) })));
    expect(d.kept.answers.Keep.map((k) => k.User)).toEqual(['ana', 'lee', 'sam']);
    expect(d.last().unkept).toBe(0);
});

test("another tab's answers are kept, with this one laid over them; one that keeps being refused stays on the page and can be kept again", async () => {
    const d = door();
    await d.work({ do: 'open' });
    Object.assign(d.kept, { answers: { Name: 'Theirs' }, draft: 5 });
    await d.work({ do: 'answer', edit: keep('dana') });
    expect(d.kept.answers).toEqual({ Name: 'Theirs', Keep: [{ User: 'dana', Yes: true }] });

    let isDown = true;
    const e = door({ change: async (c) => (isDown && c.do === 'answer' ? { ok: false, kind: 'refused', why: 'unreadable', message: "That didn't go through." } : null) });
    await e.work({ do: 'open' });
    await e.work({ do: 'answer', edit: keep('dana') });
    expect(e.last()).toMatchObject({ answers: { Keep: [{ User: 'dana', Yes: true }] }, unkept: 1, answerProblem: "That didn't go through." });
    isDown = false;
    await e.work({ do: 'keepAnswers' });
    expect(e.last()).toMatchObject({ unkept: 0, answerProblem: '' });
});

test('an answer the connection lost is still there after the page is left and opened again, and is kept then', async () => {
    let isDown = true;
    const d = door({ change: async () => {
        if (isDown) throw lost();
        return null;
    } });
    await d.work({ do: 'open' });
    await d.work({ do: 'answer', edit: keep('dana') });
    expect(d.last()).toMatchObject({ unkept: 1, answers: { Keep: [{ User: 'dana', Yes: true }] } });
    await d.work({ do: 'close' });
    isDown = false;
    await d.work({ do: 'open' });
    expect(d.kept.answers).toEqual({ Keep: [{ User: 'dana', Yes: true }] });
});

test('one yes is sent, with the mark of the page shown, however often it is pressed; what became of it is said only after the page is read again', async () => {
    let answer;
    const d = door({ change: () => new Promise((resolve) => (answer = resolve)) });
    await d.work({ do: 'open' });
    const first = d.work({ do: 'yes' });
    await d.work({ do: 'yes' });
    expect(d.sent()).toEqual([{ do: 'yes', mark: 'm0' }]);
    expect(d.last()).toMatchObject({ sending: 'yes', stage: 'draft', answer: null });
    d.kept.page = { stage: 'done', check: {} };
    answer({ ok: true });
    await first;
    const said = d.shown.findIndex((m) => m.answer?.do === 'yes');
    expect(d.shown.slice(0, said).some((m) => m.stage === 'done')).toBe(true);
    expect(d.last()).toMatchObject({ sending: '', stage: 'done', answer: { do: 'yes', ok: true } });
});

test("a yes isn't sent while an answer isn't kept", async () => {
    const d = door({ change: async (c) => (c.do === 'answer' ? { ok: false, message: 'No.' } : null) });
    await d.work({ do: 'open' });
    await d.work({ do: 'answer', edit: keep('dana') });
    await d.work({ do: 'yes' });
    expect(d.sent().map((c) => c.do)).toEqual(['answer']);
    expect(d.last().answer).toMatchObject({ do: 'yes', ok: false, why: 'unkept' });
});

test('looking, holding and tidying are asked about again every few seconds while the page is shown, what it last showed kept, and no longer once it is left', async () => {
    const d = door();
    await d.work({ do: 'open' });
    d.kept.page = { stage: 'holding', people: undefined };
    await d.work({ do: 'yes' });
    expect(d.last()).toMatchObject({ stage: 'holding', page: { stage: 'draft', people: DRAFT.people } });
    const reads = () => d.calls.page.mock.calls.length;
    const before = reads();
    await jest.advanceTimersByTimeAsync(5000);
    expect(reads()).toBe(before + 1);
    d.kept.page = { stage: 'moved', check: {}, salesforce: { running: true } };
    await jest.advanceTimersByTimeAsync(5000);
    expect(d.last()).toMatchObject({ stage: 'moved', now: { running: true } });
    await jest.advanceTimersByTimeAsync(5000);
    expect(reads()).toBe(before + 3);
    await d.work({ do: 'close' });
    await jest.advanceTimersByTimeAsync(20000);
    expect(reads()).toBe(before + 3);
});

test('a hold that ends with nothing moved says so, or why it stopped when that is known', async () => {
    for (const [salesforce, ranOut] of [[{ queue: 'ready', stopped: null }, true], [{ queue: 'ready', stopped: { at: '', why: 'shown', message: 'Something changed.' } }, false]]) {
        const d = door({ page: { stage: 'holding' } });
        await d.work({ do: 'open' });
        d.kept.page = { salesforce };
        await jest.advanceTimersByTimeAsync(5000);
        expect(d.last()).toMatchObject({ stage: 'draft', ranOut });
        await d.work({ do: 'close' });
    }
});

test('a lost connection leaves what is shown; a refusal takes it away', async () => {
    const d = door();
    await d.work({ do: 'open' });
    d.calls.page.mockRejectedValueOnce(lost());
    await d.work({ do: 'read' });
    expect(d.last()).toMatchObject({ page: { stage: 'draft' }, error: lost().message });
    d.calls.page.mockRejectedValueOnce(new Error("There's no move here for you to look at."));
    await d.work({ do: 'read' });
    expect(d.last()).toMatchObject({ page: null, stage: null, error: "There's no move here for you to look at." });
});

test("what is new is marked against the page before the center changed, not by one's own answers, until the next look", async () => {
    const d = door();
    await d.work({ do: 'open' });
    await d.work({ do: 'answer', edit: keep('dana') });
    expect(d.last().before).toBeNull();
    d.kept.page = { opens: opens('dana', 'lee') };
    await d.work({ do: 'answer', edit: keep('lee') });
    expect(d.last().before.opens).toEqual(DRAFT.opens);
    await d.work({ do: 'answer', edit: keep('dana', false) });
    expect(d.last().before.opens).toEqual(DRAFT.opens);
    await d.work({ do: 'look' });
    expect(d.last().before).toBeNull();
});

test('someone added here is nothing new, nor a change to the center; a real one at the same moment still is', async () => {
    const kim = { Id: 'kim', Name: 'kim', Email: 'kim@example.com' };
    for (const [more, isChanged] of [[[], false], [[{ Id: 'lee', Name: 'Lee Example', Email: 'lee@example.com' }], true]]) {
        const d = door();
        await d.work({ do: 'open' });
        d.kept.page = { people: [...DRAFT.people, kim, ...more], opens: opens('dana', 'kim') };
        await d.work({ do: 'add', email: ' Kim@example.com' });
        expect(Boolean(d.last().before)).toBe(isChanged);
        if (isChanged) expect(d.last().before.people.map((p) => p.Id)).toEqual(['dana', 'kim']);
    }
});

test('a yes that was taken, with the page unread since, is being moved: it is asked about again by itself', async () => {
    const d = door();
    await d.work({ do: 'open' });
    d.calls.page.mockRejectedValueOnce(lost());
    await d.work({ do: 'yes' });
    expect(d.last()).toMatchObject({ stage: 'holding', answer: { do: 'yes', ok: true }, error: lost().message });
    d.kept.page = { stage: 'done', check: {} };
    await jest.advanceTimersByTimeAsync(5000);
    expect(d.last()).toMatchObject({ stage: 'done', error: '' });
    await d.work({ do: 'close' });
});

test('an answer given while the page could not be read again is sent once it can', async () => {
    const d = door();
    await d.work({ do: 'open' });
    d.calls.page.mockRejectedValueOnce(lost());
    await Promise.all([d.work({ do: 'answer', edit: keep('ana') }), d.work({ do: 'answer', edit: keep('lee') })]);
    expect(d.last()).toMatchObject({ unkept: 1, error: lost().message });
    await d.work({ do: 'read' });
    expect(d.kept.answers.Keep.map((k) => k.User)).toEqual(['ana', 'lee']);
    expect(d.last().unkept).toBe(0);
});

test('the yes to one super admin is taken back when who it is may have changed, and by nothing else', () => {
    const held = { One: true, Keep: [{ User: 'dana', Yes: true }, { User: 'sam', Yes: true }], Supers: [{ User: 'dana', Yes: true }, { User: 'casey', Yes: false }] };
    const one = (edit) => answered(held, edit).One;
    expect([one({ q: 'super', user: 'dana', yes: false }), one({ q: 'super', user: 'casey', yes: true }), one({ q: 'super', user: 'dana', yes: null }), one(keep('dana', false))]).toEqual([false, false, false, false]);
    expect([one({ q: 'super', user: 'dana', yes: true }), one(keep('sam', false)), one(keep('dana')), one({ q: 'name', name: 'Maple' })]).toEqual([true, true, true, true]);
    expect(answered({}, { q: 'super', user: 'dana', yes: true })).not.toHaveProperty('One');
});

test('one super admin said yes to again, before the change is kept, stays said', async () => {
    let go;
    const d = door({ change: (c) => (c.answers.Name ? new Promise((resolve) => (go = () => resolve(null))) : null) });
    d.kept.answers = { One: false };
    await d.work({ do: 'open' });
    const all = [{ q: 'name', name: 'Maple' }, { q: 'one', yes: true }, { q: 'super', user: 'dana', yes: true }, { q: 'one', yes: true }].map((edit) => d.work({ do: 'answer', edit }));
    expect(d.last().answers.One).toBe(true);
    for (let i = 0; i < 4; i++) {
        go?.();
        await jest.advanceTimersByTimeAsync(0);
    }
    await Promise.all(all);
    expect(d.kept.answers).toMatchObject({ One: true, Supers: [{ User: 'dana', Yes: true }] });
});

test('an answer that lands after a newer reading began changes nothing', async () => {
    const d = door();
    await d.work({ do: 'open' });
    let late;
    d.calls.page.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    const first = d.work({ do: 'read' });
    await d.work({ do: 'read' });
    late({ ...DRAFT, mark: 'old' });
    await first;
    expect(d.last().page.mark).toBe('m0');
});

test('a yes nobody heard back about stays so while the page can\'t be read, looked at again or left and come back to, and only a page read clears it', async () => {
    let isDown = false;
    const d = door({ change: async () => {
        if (isDown) throw lost();
        return null;
    } });
    const page = d.calls.page.getMockImplementation();
    d.calls.page.mockImplementation(async () => {
        if (isDown) throw lost();
        return page();
    });
    await d.work({ do: 'open' });
    expect(d.last().unheard).toBe(false);
    isDown = true;
    await d.work({ do: 'yes' });
    expect(d.last()).toMatchObject({ unheard: true, answer: { do: 'yes', ok: false, unknown: true } });
    await d.work({ do: 'look' });
    expect(d.last()).toMatchObject({ unheard: true, answer: { do: 'look' } });
    await d.work({ do: 'close' });
    await d.work({ do: 'open' });
    expect(d.last()).toMatchObject({ unheard: true, answer: null });
    isDown = false;
    await d.work({ do: 'read' });
    expect(d.last()).toMatchObject({ unheard: false, error: '' });
});

test('answers given with no connection are held together, so one super admin swapped for another and said to be enough again stays said', async () => {
    let isDown = false;
    const d = door({ change: async () => {
        if (isDown) throw lost();
        return null;
    } });
    d.kept.answers = { Supers: [{ User: 'dana', Yes: true }, { User: 'casey', Yes: false }], One: true };
    await d.work({ do: 'open' });
    isDown = true;
    for (const edit of [{ q: 'super', user: 'dana', yes: false }, { q: 'super', user: 'casey', yes: true }, { q: 'one', yes: true }]) await d.work({ do: 'answer', edit });
    const swapped = { Supers: [{ User: 'dana', Yes: false }, { User: 'casey', Yes: true }], One: true };
    expect(d.last().answers).toEqual(swapped);
    isDown = false;
    await d.work({ do: 'read' });
    expect(d.kept.answers).toEqual(swapped);
    expect(d.last()).toMatchObject({ answers: swapped, unkept: 0 });
});

test('answers kept though the connection was lost are known to be, together, once the page is read', async () => {
    let isDown = true;
    const d = door({ change: async (c, kept) => {
        if (!isDown) return null;
        Object.assign(kept, { answers: c.answers, draft: kept.draft + 1 });
        throw lost();
    } });
    await d.work({ do: 'open' });
    await d.work({ do: 'answer', edit: keep('dana') });
    expect(d.last()).toMatchObject({ unkept: 0, answerProblem: '' });
    isDown = false;
    await d.work({ do: 'read' });
    expect(d.sent()).toHaveLength(1);
});

test('a yes to one super admin that another answer took back is not sent again with it', async () => {
    let isDown = true;
    const d = door({ change: async (c, kept) => {
        if (!isDown) return null;
        if (c.answers.Name) Object.assign(kept, { answers: c.answers, draft: kept.draft + 1 });
        throw lost();
    } });
    d.kept.answers = { Supers: [{ User: 'dana', Yes: true }], One: false };
    await d.work({ do: 'open' });
    for (const edit of [{ q: 'one', yes: true }, { q: 'super', user: 'dana', yes: false }]) await d.work({ do: 'answer', edit });
    expect(d.last().answers.One).toBe(false);
    d.kept.answers = { Supers: [{ User: 'dana', Yes: false }], One: false };
    isDown = false;
    await d.work({ do: 'read' });
    expect(d.kept.answers.One).toBe(false);
});

test('the yes to one super admin can be taken back by itself, and that is kept', async () => {
    const d = door();
    d.kept.answers = { One: true };
    await d.work({ do: 'open' });
    await d.work({ do: 'answer', edit: { q: 'one', yes: false } });
    expect(d.kept.answers).toEqual({ One: false });
});

describe('names an erasure cleared', () => {
    const name = (text) => ({ q: 'name', name: text });
    const gone = (d) => d.last().page.cloudflare.typedGone;
    const typedSince = (edit) => ({ do: 'answer', edit, sawGone: true }); // its first letter, with the line on the page
    /** The door, clearing what was typed as an erasure does, and saying so until a name is there again. */
    async function erased() {
        const d = door({ page: { cloudflare: { typedGone: false } } });
        const change = d.calls.change.getMockImplementation();
        d.calls.change.mockImplementation(async (c) => {
            const said = await change(c);
            if (said.ok && c.answers?.Name !== undefined) d.kept.page = { cloudflare: { typedGone: false } };
            return said;
        });
        await d.work({ do: 'open' });
        const erase = () => Object.assign(d.kept, { answers: {}, draft: d.kept.draft + 1, page: { cloudflare: { typedGone: true } } });
        return { d, erase };
    }

    test('are said to be after an answer typed before that was known is sent again by itself, until one is typed since', async () => {
        const { d, erase } = await erased();
        expect(gone(d)).toBe(false);
        erase();
        await d.work({ do: 'answer', edit: name('Maple') });
        expect(d.kept.answers).toEqual({ Name: 'Maple' });
        expect(gone(d)).toBe(true);
        await d.work({ do: 'answer', edit: keep('dana') });
        expect(gone(d)).toBe(true);
        await d.work(typedSince(name('Maple House')));
        expect(gone(d)).toBe(false);
    });

    test('are not said any more once one is typed after it was shown', async () => {
        const { d, erase } = await erased();
        erase();
        await d.work({ do: 'read' });
        expect(gone(d)).toBe(true);
        await d.work(typedSince({ q: 'title', location: null, title: 'Director' }));
        expect(gone(d)).toBe(true); // this door only hears of a name
        await d.work(typedSince(name('Maple')));
        expect(gone(d)).toBe(false);
    });

    test('are not said again when one typed since is refused for what another tab kept, and sent again', async () => {
        const { d, erase } = await erased();
        erase();
        await d.work({ do: 'read' });
        Object.assign(d.kept, { answers: { Zone: 'UTC' }, draft: d.kept.draft + 1 });
        await d.work(typedSince(name('Maple')));
        expect(d.kept.answers).toEqual({ Zone: 'UTC', Name: 'Maple' });
        expect(gone(d)).toBe(false);
    });
});

describe('asked about again by itself', () => {
    const HOLDING = { stage: 'holding' };
    const after = (ms = 5000) => jest.advanceTimersByTimeAsync(ms);

    test('not once the page was left while it was being read', async () => {
        const d = door({ page: HOLDING });
        let go;
        d.calls.page.mockReturnValueOnce(new Promise((resolve) => (go = resolve)));
        const opening = d.work({ do: 'open' });
        await d.work({ do: 'close' });
        go({ ...DRAFT, ...HOLDING });
        await opening;
        await after(20000);
        expect(d.calls.page).toHaveBeenCalledTimes(1);
    });

    test('still, when the connection is lost in the middle of a move; not when it is refused', async () => {
        const d = door({ page: HOLDING });
        await d.work({ do: 'open' });
        d.calls.page.mockRejectedValueOnce(lost());
        await after();
        expect(d.last()).toMatchObject({ stage: 'holding', error: lost().message });
        await after();
        expect(d.last()).toMatchObject({ stage: 'holding', error: '' });
        d.calls.page.mockRejectedValueOnce(new Error("There's no move here for you to look at."));
        await after();
        await after(20000);
        expect(d.calls.page).toHaveBeenCalledTimes(4);
    });

    test('but never in the middle of a change: it waits for that', async () => {
        let go;
        const d = door({ page: { stage: 'moved', check: {}, salesforce: { running: true } }, change: () => new Promise((resolve) => (go = () => resolve({ ok: true }))) });
        await d.work({ do: 'open' });
        const going = d.work({ do: 'goOn' });
        await after();
        expect(d.calls.page).toHaveBeenCalledTimes(1);
        go();
        await going;
        expect(d.calls.page).toHaveBeenCalledTimes(2);
        await d.work({ do: 'close' });
    });
});

test('a refusal of an older reading takes nothing away from a newer one', async () => {
    const d = door();
    await d.work({ do: 'open' });
    let fail;
    d.calls.page.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    const first = d.work({ do: 'read' });
    await d.work({ do: 'read' });
    fail(new Error("There's no move here for you to look at."));
    await first;
    expect(d.last()).toMatchObject({ page: { stage: 'draft' }, error: '' });
});

test('a change refused outright is said in its words, and is no unheard yes; an answer refused without any says that it may not be saved', async () => {
    const d = door({ change: async (c) => {
        if (c.do === 'yes') throw new Error('Please sign in again.');
        return c.do === 'answer' ? { ok: false } : null;
    } });
    await d.work({ do: 'open' });
    await d.work({ do: 'yes' });
    expect(d.last()).toMatchObject({ unheard: false, answer: { do: 'yes', ok: false, message: 'Please sign in again.' } });
    expect(d.last().answer).not.toHaveProperty('unknown');
    await d.work({ do: 'answer', edit: keep('dana') });
    expect(d.last()).toMatchObject({ unkept: 1, answerProblem: WORDS.unknown });
});

test('an answer given while Kvell is asked to look again is kept once it has', async () => {
    let go;
    const d = door({ change: (c) => (c.do === 'look' ? new Promise((resolve) => (go = () => resolve({ ok: true }))) : null) });
    await d.work({ do: 'open' });
    const looking = d.work({ do: 'look' });
    await d.work({ do: 'answer', edit: keep('dana') });
    expect(d.sent().map((c) => c.do)).toEqual(['look']);
    go();
    await looking;
    expect(d.sent().map((c) => c.do)).toEqual(['look', 'answer']);
    expect(d.last().unkept).toBe(0);
});

test('a look nobody heard back about is no unheard yes', async () => {
    const d = door({ change: async () => {
        throw lost();
    } });
    await d.work({ do: 'open' });
    d.calls.page.mockRejectedValueOnce(lost());
    await d.work({ do: 'look' });
    expect(d.last()).toMatchObject({ unheard: false, answer: { do: 'look', unknown: true }, error: lost().message });
});

describe('the yes to one super admin is to whoever it was given for', () => {
    const sup = (user, yes) => ({ q: 'super', user, yes });
    const supers = (...ids) => ids.map(([User, Yes]) => ({ User, Yes }));
    const one = { q: 'one', yes: true };

    test("another tab making someone else the only one takes it away, and leaves the rest of what was answered", async () => {
        const d = door();
        d.kept.answers = { Supers: supers(['ana', true]) };
        await d.work({ do: 'open' });
        Object.assign(d.kept, { answers: { Supers: supers(['ana', false], ['bea', true]) }, draft: 3 });
        await Promise.all([one, { q: 'name', name: 'Maple' }].map((edit) => d.work({ do: 'answer', edit })));
        expect(d.kept.answers).toEqual({ Supers: supers(['ana', false], ['bea', true]), Name: 'Maple' });
        expect(d.last()).toMatchObject({ answers: d.kept.answers, unkept: 0 });
    });

    test('it stays when an answer from before it is given once more after it, which changes nobody', async () => {
        let isDown = false;
        const d = door({ change: async () => {
            if (isDown) throw lost();
            return null;
        } });
        d.kept.answers = { Supers: supers(['ana', true], ['bea', false]) };
        await d.work({ do: 'open' });
        isDown = true;
        for (const edit of [sup('ana', false), sup('bea', true), one, sup('ana', false)]) await d.work({ do: 'answer', edit });
        expect(d.last().answers.One).toBe(true);
        isDown = false;
        await d.work({ do: 'read' });
        expect(d.kept.answers).toEqual({ Supers: supers(['ana', false], ['bea', true]), One: true });
    });

    test('another tab answering something else leaves it said', async () => {
        const d = door();
        d.kept.answers = { Supers: supers(['ana', true]) };
        await d.work({ do: 'open' });
        Object.assign(d.kept, { answers: { Supers: supers(['ana', true]), Keep: [{ User: 'lee', Yes: false }] }, draft: 3 });
        await d.work({ do: 'answer', edit: one });
        expect(d.kept.answers.One).toBe(true);
    });

    test.each([
        ['given in between', {}, [sup('ana', false), one, sup('ana', true)]],
        ['kept before', { Supers: supers(['ana', true], ['bea', false]), One: true }, [sup('ana', false), sup('ana', true)]]
    ])('one %s goes once the super admins change, with a connection or without', async (_, more, given) => {
        const kept = [];
        for (const isOffline of [false, true]) {
            let isDown = false;
            const d = door({ change: async () => {
                if (isDown) throw lost();
                return null;
            } });
            d.kept.answers = { Supers: supers(['ana', true], ['bea', true]), ...more };
            await d.work({ do: 'open' });
            isDown = isOffline;
            for (const edit of given) await d.work({ do: 'answer', edit });
            expect(d.last().answers.One).toBe(false);
            isDown = false;
            await d.work({ do: 'read' });
            kept.push(d.kept.answers);
        }
        expect(kept[0].One).toBe(false);
        expect(kept[1]).toEqual(kept[0]);
    });
});
