// The move's page as whoever runs it uses it: over c/kvellMoveDesk and calls played by the move's own rules (centers/move.js), with each
// stage, stop and refusal put in by the test. Every name is invented.
import KvellMove from 'c/kvellMove';
import { moveDesk } from 'c/kvellMoveDesk';
import { moveCenter, playMove } from 'kvell-test/centers/move';
import { flushTask, mount, resetPage, watchBar } from 'kvell-test/testSupport';

const NOW = Date.parse('2026-12-07T13:00:00Z');
const settle = async (turns = 12) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
const q = (el, selector) => el.shadowRoot.querySelector(selector);
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const button = (el, key) => q(el, `[data-action="${key}"]`);
const words = (el) => el.shadowRoot.textContent;
const title = (el) => q(el, '[data-title]')?.textContent;
const focused = (el) => el.shadowRoot.activeElement;
const answers = (el, set) => all(el, `input[data-set="${set}"]`);
async function press(el, key) {
    button(el, key).click();
    await settle();
}
async function tick(el, set, option) {
    const input = answers(el, set).find((i) => i.dataset.option === option);
    input.checked = !input.checked || input.type === 'radio';
    input.dispatchEvent(new CustomEvent('change'));
    await settle();
}
async function type(el, input, value) {
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
    input.dispatchEvent(new CustomEvent('change'));
    await settle();
}

/** The page over these calls; `more` changes what the page's call answers, `change` what a change is answered with (nothing: as played). */
async function open(center = 'move', { more = () => ({}), change = () => null, alone = false, played, own = () => {} } = {}) {
    const calls = played ? playMove(played, NOW) : moveCenter(center, '2026-12-07', NOW).move.calls;
    own(calls);
    const sent = [];
    const over = {
        page: jest.fn(async () => {
            const page = await calls.page();
            return { ...page, ...more(page) };
        }),
        change: jest.fn(async (asked) => {
            sent.push(asked);
            return (await change(asked)) ?? calls.change(asked);
        })
    };
    const shown = {};
    const desk = moveDesk(over, (move) => {
        shown.move = move;
        if (shown.el) shown.el.move = move;
    }, { of: (e) => e.message, isUnknown: (e) => e.lost === true, unknown: "Kvell can't tell whether that was saved." });
    const show = async () => {
        const el = document.createElement('div');
        document.body.appendChild(el);
        shown.el = mount('c-kvell-move', KvellMove, { alone, move: shown.move });
        return shown.el;
    };
    const listen = (e) => void desk(e.detail);
    document.addEventListener('movework', listen, true);
    const el = await show();
    await settle();
    return { el, sent, calls: over, shown, show, stop: () => document.removeEventListener('movework', listen, true) };
}

let page;
beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => {
    page?.stop();
    page = undefined;
    resetPage();
    jest.restoreAllMocks();
});

describe('before the yes', () => {
    test('nothing has changed yet, four things need an answer, and yes waits for them', async () => {
        page = await open();
        const { el, sent } = page;
        expect(title(el)).toBe('Nothing has changed yet.');
        expect(all(el, '[data-question] .kv-tag_problem')).toHaveLength(4);
        expect(words(el)).toContain('4 left');
        expect(button(el, 'yes').getAttribute('aria-disabled')).toBe('true');
        expect(q(el, '[data-yes-note]').textContent).toBe('Something still needs your answer: 4 questions, marked above.');
        await press(el, 'yes');
        expect(sent).toEqual([]);
    });

    test('answering one keeps it and takes it off the count, with focus still on it; the rest stay as they were', async () => {
        page = await open();
        const { el, sent } = page;
        answers(el, 'super morgan')[0].focus();
        await tick(el, 'super morgan', 'yes');
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ do: 'answer', draft: 1, answers: { Supers: [{ User: 'dana', Yes: true }, { User: 'morgan', Yes: true }], Keep: expect.any(Array), Places: expect.any(Array) } });
        expect(words(el)).toContain('3 left');
        expect(answers(el, 'super morgan')[0].checked).toBe(true);
        expect(focused(el)).toBe(answers(el, 'super morgan')[0]);
    });

    test('a name being typed is kept once the box is left, and a title can be typed over', async () => {
        page = await open();
        const { el, sent } = page;
        const name = q(el, '[data-text=name]');
        name.value = 'Maple';
        name.dispatchEvent(new CustomEvent('input'));
        await settle();
        expect(sent).toEqual([]);
        name.dispatchEvent(new CustomEvent('change'));
        await settle();
        expect(sent.at(-1).answers.Name).toBe('Maple');
        await type(el, q(el, '[data-text=title][data-location=oak]'), 'Director');
        expect(sent.at(-1).answers.Titles).toEqual([{ Location: 'oak', Title: 'Director' }]);
        expect(q(el, '[data-text=title][data-location=oak]').value).toBe('Director');
    });

    test('what is typed and not yet kept goes with the page as it is left', async () => {
        page = await open();
        const { el, sent } = page;
        const name = q(el, '[data-text=name]');
        name.value = 'Maple';
        name.dispatchEvent(new CustomEvent('input'));
        // The page is gone, so what it gives on the way out is heard on itself.
        const given = [];
        el.addEventListener('movework', (e) => given.push(e.detail));
        el.remove();
        expect(given.map((w) => w.do)).toEqual(['answer', 'close']);
        expect(given[0].edit).toEqual({ q: 'name', name: 'Maple' });
        expect(sent).toEqual([]);
    });

    test("a refused answer stays chosen, says what was wrong, and can be kept again", async () => {
        let isDown = true;
        page = await open('move', { change: (c) => (isDown && c.do === 'answer' ? { ok: false, kind: 'problem', message: "That didn't work. For support: K7Q-4MX." } : null) });
        const { el } = page;
        await tick(el, 'super morgan', 'yes');
        expect(answers(el, 'super morgan')[0].checked).toBe(true);
        expect(q(el, '[data-answer-problem]').textContent).toBe("That didn't work. For support: K7Q-4MX. What you answered is still here.");
        expect(button(el, 'yes').getAttribute('aria-disabled')).toBe('true');
        isDown = false;
        await press(el, 'keep-answers');
        expect(q(el, '[data-answer-problem]')).toBeNull();
        expect(focused(el)).toBe(q(el, '[data-questions]'));
    });

    test('a page opened again shows every answer given', async () => {
        page = await open();
        await tick(page.el, 'super morgan', 'no');
        page.el.remove();
        const again = await page.show();
        await settle();
        expect(answers(again, 'super morgan').map((i) => i.checked)).toEqual([false, true]);
    });

    test('the names of a location show when asked for, and someone in charge can be let in instead', async () => {
        page = await open('move-ordinary');
        const { el, sent } = page;
        const names = button(el, 'names');
        expect([names.textContent, names.getAttribute('aria-expanded'), names.getAttribute('aria-label')]).toEqual(['Show the names', 'false', 'Show the names: Maple']);
        names.focus();
        await press(el, 'names');
        expect(all(el, '.name')).toHaveLength(4);
        expect(focused(el)).toBe(button(el, 'names'));
        const change = q(el, '[data-change="ana maple"]');
        expect(change.getAttribute('aria-label')).toBe('Change to let in: Ana Example, Maple');
        change.click();
        await settle();
        expect(sent.at(-1).answers.Places).toEqual([{ User: 'ana', Location: 'maple', As: 'letIn' }]);
        expect(q(el, '[data-change="ana maple"]').textContent).toBe('Put in charge');
    });

    test('two sign-ins Kvell does not ask about can be said to be one person', async () => {
        page = await open('move-ordinary');
        const { el, sent } = page;
        await press(el, 'pair');
        expect(focused(el)).toBe(q(el, '[data-twin="0"]'));
        const [first, second] = all(el, '[data-twin]');
        const chosen = (box) => [...box.options].find((o) => o.selected).textContent;
        expect([chosen(first), chosen(second)]).toEqual(['Choose a sign-in', 'Choose a sign-in']);
        await press(el, 'pair-yes');
        expect([sent, q(el, '[data-pair]').textContent]).toEqual([[], expect.stringContaining('Choose both sign-ins.')]);
        first.value = 'dana';
        first.dispatchEvent(new CustomEvent('change'));
        second.value = 'dana';
        second.dispatchEvent(new CustomEvent('change'));
        await settle();
        await press(el, 'pair-yes');
        expect(q(el, '[data-pair]').textContent).toContain('Choose two different sign-ins.');
        second.value = 'riley';
        second.dispatchEvent(new CustomEvent('change'));
        await settle();
        await press(el, 'pair-yes');
        expect(sent.at(-1).answers.Same).toEqual([{ Users: ['dana', 'riley'], Yes: true }]);
        expect(focused(el)).toBe(button(el, 'pair'));
        expect(q(el, '[data-said]').textContent).toBe('You said that Dana Example (you) and Riley Example are one person. You can change it above.');
    });

    test('one of the two who drops out of the list is no longer chosen, and nobody else is in their place', async () => {
        page = await open('move-ready');
        const { el, sent } = page;
        await press(el, 'pair');
        for (const [box, id] of [[0, 'morgan'], [1, 'dana']]) {
            q(el, `[data-twin="${box}"]`).value = id;
            q(el, `[data-twin="${box}"]`).dispatchEvent(new CustomEvent('change'));
        }
        await settle();
        await tick(el, 'keep dana', 'no');
        expect([...q(el, '[data-twin="1"]').options].find((o) => o.selected).textContent).toBe('Choose a sign-in');
        const before = sent.length;
        await press(el, 'pair-yes');
        expect(sent).toHaveLength(before);
        expect(q(el, '[data-pair]').textContent).toContain('Choose both sign-ins.');
    });

    test('answering "Leave out" to both questions about oneself keeps the focus where it was', async () => {
        page = await open('move-ready');
        const { el } = page;
        const out = () => answers(el, 'keep dana').find((i) => i.dataset.option === 'no');
        out().focus();
        await tick(el, 'keep dana', 'no');
        expect(answers(el, 'super dana')).toHaveLength(0);
        expect(focused(el) === out()).toBe(true);
    });

    test('unticking the last super admin keeps the focus on the tick', async () => {
        page = await open('move-ordinary');
        const { el } = page;
        await tick(el, 'nameSuper', 'casey');
        const mine = () => answers(el, 'nameSuper').find((i) => i.dataset.option === 'dana');
        mine().focus();
        await tick(el, 'nameSuper', 'dana');
        expect(mine().checked).toBe(false);
        expect(focused(el) === mine()).toBe(true);
    });

    test('looking again says so, and what changed since is marked', async () => {
        const extra = { Id: 'kim', Name: 'Kim Example', Email: 'kim@example.com', Uses: 'yes', Through: [], Old: false };
        let isNew = false;
        page = await open('move-ordinary', { more: (p) => (isNew && p.people ? { people: [...p.people, extra], opens: [...p.opens, { User: 'kim', Location: 'maple', Today: ['look'], After: null, Why: null }], ask: [{ What: 'place', User: 'kim', Location: 'maple' }] } : {}) });
        const { el } = page;
        await press(el, 'look');
        expect(q(el, '[data-said]').textContent).toBe('Kvell looked again.');
        expect(q(el, '[data-changed]')).toBeNull();
        isNew = true;
        await tick(el, 'nameSuper', 'ana');
        expect(q(el, '[data-changed]').textContent).toBe('This move has changed nothing. But the center itself changed since you last looked. What is new is marked.');
        expect(q(el, '[data-question="place kim maple"] [data-new]').textContent).toBe('New');
        expect(all(el, '[data-question] [data-new]')).toHaveLength(1);
        await press(el, 'names');
        expect(all(el, '.name').filter((n) => n.querySelector('[data-new]')).map((n) => n.textContent)).toEqual([expect.stringMatching(/^Kim Example\./)]);
    });
});

describe('before the yes, in the middle of something', () => {
    /** A change the test answers when it likes. */
    const held = (what) => {
        const now = {};
        return { now, change: (c) => (c.do === what ? new Promise((resolve) => (now.go = () => resolve({ ok: true }))) : null) };
    };

    test('a question that its own answer takes off the page leaves the focus on the list, not on nothing', async () => {
        const person = (Id, Name, more) => ({ Id, Name, Email: `${Id}@example.com`, Uses: 'yes', Through: [], Old: false, Mail: false, Runner: false, CameIn: true, Changed: null, ...more });
        const all3 = [person('dana', 'Dana Example', { Old: true, Runner: true }), person('casey', 'Casey Example'), person('lee', 'Lee Example')];
        const both = (a, b) => ({ Users: [a, b], Yes: true });
        page = await open('', { played: {
            facts: { Locations: [{ Id: 'oak', Name: 'Oak', Zone: 'America/New_York' }], People: all3, Opens: [['dana', 'old'], ['casey', 'chosen'], ['lee', 'chosen']].map(([User, how]) => ({ User, Location: 'oak', How: [how] })), Unusable: [], Shares: [] },
            answers: { Keep: [{ User: 'dana', Yes: true }, { User: 'casey', Yes: false }], Supers: [{ User: 'dana', Yes: true }], One: true, Same: [both('dana', 'casey'), both('casey', 'lee')] }
        } });
        const { el } = page;
        const no = answers(el, 'same casey dana').find((i) => i.dataset.option === 'no');
        no.focus();
        await tick(el, 'same casey dana', 'no');
        expect(answers(el, 'same casey dana')).toHaveLength(0);
        expect(focused(el)).toBe(q(el, '[data-questions]'));
    });

    test('the yes to one super admin names whoever the answers now make the only one, though the page can\'t be read again; until that is one person, it waits', async () => {
        const holder = (Id, Name, more) => ({ Id, Name, Email: `${Id}@example.com`, Uses: 'yes', Through: [], Old: true, Mail: false, Runner: false, CameIn: true, Changed: null, ...more });
        let isDown = false;
        const ifUp = () => {
            if (isDown) throw Object.assign(new Error('No connection.'), { lost: true });
        };
        page = await open('', { played: {
            facts: { Locations: [{ Id: 'oak', Name: 'Oak', Zone: 'America/New_York' }], People: [holder('dana', 'Dana Example', { Runner: true }), holder('casey', 'Casey Example')], Opens: ['dana', 'casey'].map((User) => ({ User, Location: 'oak', How: ['old'] })), Unusable: [], Shares: [] },
            answers: { Keep: [{ User: 'dana', Yes: true }], Supers: [{ User: 'dana', Yes: true }, { User: 'casey', Yes: false }] }
        }, more: () => {
            ifUp();
            return {};
        }, change: () => {
            ifUp();
            return null;
        } });
        const { el, sent } = page;
        const box = () => q(el, '[data-set=one]').textContent;
        expect(box()).toContain('Dana Example will decide alone');
        isDown = true;
        await tick(el, 'super dana', 'no');
        expect(answers(el, 'one')).toHaveLength(0);
        expect(box()).toContain('Who will be a super admin has changed above. You can answer this once that is kept and Kvell has read the page again.');
        await tick(el, 'super casey', 'yes');
        expect(box()).toContain('Casey Example will decide alone');
        expect(box()).not.toContain('Dana Example');
        await tick(el, 'one', 'yes');
        expect(answers(el, 'one')[0].checked).toBe(true);
        isDown = false;
        await press(el, 'read');
        expect(sent.at(-1).answers).toMatchObject({ One: true, Supers: [{ User: 'dana', Yes: false }, { User: 'casey', Yes: true }] });
        expect(box()).toContain('Casey Example will decide alone');
        expect(answers(el, 'one')[0].checked).toBe(true);
    });

    test('while Kvell is asked to look, nothing else is sent: no answer, nobody added, no second look', async () => {
        const { now, change } = held('look');
        page = await open('move-ready', { change, more: () => ({ cloudflare: {} }) });
        const { el, sent } = page;
        await press(el, 'look');
        expect(q(el, '[data-said]').textContent).toBe('Looking…');
        await tick(el, 'super morgan', 'no');
        await press(el, 'look');
        await press(el, 'yes');
        expect(sent).toEqual([{ do: 'look' }]);
        now.go();
        await settle();
        expect(q(el, '[data-said]').textContent).toBe('Kvell looked again.');
    });

    test('a title being typed stays in its box whatever is read meanwhile, and going on to another keeps the first', async () => {
        page = await open('move-ready');
        const { el, sent } = page;
        const box = (at) => q(el, `[data-text=title][data-location=${at}]`);
        const letters = async (at, value) => {
            box(at).value = value;
            box(at).dispatchEvent(new CustomEvent('input'));
            await settle();
        };
        await letters('oak', 'Direc');
        el.dispatchEvent(new CustomEvent('movework', { detail: { do: 'read' } }));
        await settle();
        expect([box('oak').value, sent]).toEqual(['Direc', []]);
        expect(button(el, 'yes').getAttribute('aria-disabled')).toBe('true');
        await letters('maple', 'Lead');
        expect(sent.at(-1).answers.Titles).toEqual([{ Location: 'oak', Title: 'Direc' }]);
        expect(box('maple').value).toBe('Lead');
        await press(el, 'look'); // what is typed goes first
        expect(sent.map((c) => c.do)).toEqual(['answer', 'answer', 'look']);
        expect(sent[1].answers.Titles).toContainEqual({ Location: 'maple', Title: 'Lead' });
    });

    test('the names of a location can be hidden again, and saying that two are one person can be left', async () => {
        page = await open('move-ordinary');
        const { el, sent } = page;
        await press(el, 'names');
        await press(el, 'names');
        expect([all(el, '.name').length, button(el, 'names').textContent]).toEqual([0, 'Show the names']);
        await press(el, 'pair');
        await press(el, 'pair-no');
        expect([q(el, '[data-pair]'), focused(el), sent]).toEqual([null, button(el, 'pair'), []]);
    });

    test('while an answer is being kept the button that sends them again waits', async () => {
        let isRefused = true;
        const { now, change } = held('answer');
        page = await open('move', { change: (c) => (isRefused && c.do === 'answer' ? { ok: false, message: "That didn't go through." } : change(c)) });
        const { el } = page;
        await tick(el, 'super morgan', 'yes');
        isRefused = false;
        await press(el, 'keep-answers');
        expect(q(el, '[data-yes-note]').textContent).toBe('Keeping your answer…');
        now.go();
        await settle();
        expect(q(el, '[data-answer-problem]')).toBeNull();
    });
});

test('a page that could not be read at first is tried again, once at a time, and has the focus on its title then', async () => {
    let isDown = true;
    page = await open('move-ready', { more: () => {
        if (isDown) throw Object.assign(new Error('No connection.'), { lost: true });
        return {};
    } });
    const { el, calls } = page;
    expect([q(el, '[data-error]').textContent, title(el)]).toEqual(['No connection.', undefined]);
    isDown = false;
    const before = calls.page.mock.calls.length;
    button(el, 'read').click();
    button(el, 'read').click();
    await settle();
    expect(calls.page.mock.calls.length).toBe(before + 1);
    expect(focused(el)).toBe(q(el, '[data-title]'));
});

test('a move being made that ends with nothing moved has the focus on its title, and why', async () => {
    let more = { stage: 'holding' };
    page = await open('move-ready', { more: () => more });
    const { el } = page;
    more = {};
    el.dispatchEvent(new CustomEvent('movework', { detail: { do: 'read' } }));
    await settle();
    expect([title(el), q(el, '[data-notice]').textContent]).toEqual(['Nothing has changed yet.', 'Your last yes ran out of time, so nothing was moved. Please press yes again.']);
    expect(focused(el)).toBe(q(el, '[data-title]'));
});

describe('the yes', () => {
    test('is pressed once, says it is looking, and nothing says moved until the page does; focus goes to what it says then', async () => {
        let answer;
        page = await open('move-ready', { change: (c) => (c.do === 'yes' ? new Promise((resolve) => (answer = resolve)) : null) });
        const { el, sent, calls } = page;
        button(el, 'yes').click();
        button(el, 'yes').click();
        await settle();
        button(el, 'yes').click();
        await settle();
        expect(sent).toEqual([{ do: 'yes', mark: 'mark 1' }]);
        expect(button(el, 'yes').textContent).toBe('Looking once more…');
        expect(words(el)).not.toMatch(/is moved over/);
        expect(answers(el, 'super morgan')[0].closest('fieldset').disabled).toBe(true);
        answer(null);
        await settle();
        expect(calls.page.mock.calls.length).toBeGreaterThan(1);
        expect(title(el)).toBe('This center is moved over.');
        expect(focused(el)).toBe(q(el, '[data-title]'));
    });

    test('while it is being moved the page says so and offers nothing to press', async () => {
        let stage = {};
        page = await open('move-ready', { more: () => stage, change: (c) => {
            if (c.do !== 'yes') return null;
            stage = { stage: 'holding' };
            return { ok: true };
        } });
        const { el } = page;
        await press(el, 'yes');
        expect(title(el)).toBe("It's being moved now.");
        expect(words(el)).toContain('Nothing is moved until this page says so.');
        expect(button(el, 'yes')).toBeNull();
        expect(focused(el)).toBe(q(el, '[data-title]'));
    });

    // Every refusal the calls can give, in the words the design has for it: said whole, with focus on it, and every answer still there.
    test.each([
        ['notYours', "There's no move here for you to look at. Nothing was moved."], ['unreadable', "That didn't go through. Please reload the page and try again. Nothing was moved."],
        ['moved', 'This center is moved over already. Nothing was moved.'], ['holding', "It's being moved now. Nothing was moved."], ['notReady', 'Getting Salesforce ready. Please try again in a few minutes. Nothing was moved.'],
        ['tooLarge', 'This center has too many people and locations for Kvell to move, so nothing was moved.'], ['queueHasPeople', 'Someone is in the Kvell Departments queue in Salesforce. Take them out first. Nothing was moved.'],
        ['shown', 'Something changed since you read this. Please look at it again. Nothing was moved.'], ['unanswered', 'Something still needs your answer. Nothing was moved.'],
        ['unexplained', "Kvell can't explain a difference, so nothing was moved. For support: K7Q-4MX."], ['notKept', "Kvell couldn't keep who has access, so nothing was moved."], [undefined, "That didn't work. Nothing was moved. For support: K7Q-4MX."]
    ])('refused as %s, it says why and keeps every answer', async (why, message) => {
        page = await open('move-ready', { change: (c) => (c.do === 'yes' ? { ok: false, kind: 'refused', why, message } : null) });
        const { el } = page;
        await press(el, 'yes');
        expect(q(el, '[data-problem]').textContent).toBe(message);
        expect(focused(el)).toBe(q(el, '[data-problem]'));
        expect(title(el)).toBe('Nothing has changed yet.');
        expect(answers(el, 'super morgan')[0].checked).toBe(true);
    });

    test("a connection lost at the yes doesn't say it was moved, nor that it wasn't for good", async () => {
        page = await open('move-ready', { change: (c) => {
            if (c.do === 'yes') throw Object.assign(new Error('lost'), { lost: true });
            return null;
        } });
        await press(page.el, 'yes');
        expect(q(page.el, '[data-problem]').textContent).toBe("Kvell didn't hear back, and nothing is moved so far. Look again in a moment before you press yes again.");
    });

    test("a yes that was taken, or may have been, never leaves the page saying that nothing has changed while it can't be read", async () => {
        const down = () => Object.assign(new Error('No connection.'), { lost: true });
        for (const [isTaken, said] of [[true, "It's being moved now."], [false, "Kvell can't tell yet whether this center is moved."]]) {
            let isDown = false;
            page = await open('move-ready', { more: () => {
                if (isDown) throw down();
                return {};
            }, change: (c) => {
                if (c.do !== 'yes') return null;
                isDown = true;
                if (isTaken) return { ok: true };
                throw down();
            } });
            const { el } = page;
            await press(el, 'yes');
            expect(title(el)).toBe(said);
            if (!isTaken) {
                // Looked at again with the connection still gone, or left and come back to, it is no surer.
                await press(el, 'look');
                expect([title(el), button(el, 'yes').getAttribute('aria-disabled')]).toEqual([said, 'true']);
                el.remove();
                const back = await page.show();
                await settle();
                expect([title(back), button(back, 'yes').getAttribute('aria-disabled')]).toEqual([said, 'true']);
                expect(q(back, '[data-yes-note]').textContent).toMatch(/^Press "Try again" first/);
                isDown = false;
                await press(back, 'read');
                expect([title(back), button(back, 'yes').getAttribute('aria-disabled')]).toEqual(['Nothing has changed yet.', null]);
            }
            page.stop();
            resetPage();
        }
    });

    test('a yes nobody heard back about that did move the center says only that, once the page is read', async () => {
        let isDown = false;
        const down = () => Object.assign(new Error('No connection.'), { lost: true });
        let calls;
        page = await open('move-ready', { more: () => {
            if (isDown) throw down();
            return {};
        }, change: async (c) => {
            if (c.do !== 'yes') return null;
            isDown = true;
            await calls.change(c); // taken, and its answer lost
            throw down();
        }, own: (played) => (calls = played) });
        const { el } = page;
        await press(el, 'yes');
        expect(q(el, '[data-problem]').textContent).toMatch(/Press "Try again"/);
        isDown = false;
        await press(el, 'read');
        expect(title(el)).toBe('This center is moved over.');
        expect(q(el, '[data-problem]')).toBeNull();
    });

    test('once the page is read after a yes nobody heard back about, it says so, and yes can be pressed again', async () => {
        let isDown = false;
        const down = () => Object.assign(new Error('No connection.'), { lost: true });
        page = await open('move-ready', { more: () => {
            if (isDown) throw down();
            return {};
        }, change: (c) => {
            if (c.do !== 'yes') return null;
            isDown = true;
            throw down();
        } });
        const { el } = page;
        await press(el, 'yes');
        expect(q(el, '[data-problem]').textContent).toMatch(/^Kvell didn't hear back after your yes\. Press "Try again"/);
        isDown = false;
        await press(el, 'read');
        expect(title(el)).toBe('Nothing has changed yet.');
        expect(q(el, '[data-problem]').textContent).toMatch(/^Kvell didn't hear back, and nothing is moved so far\./);
        expect(button(el, 'yes').getAttribute('aria-disabled')).toBeNull();
    });

    test.each([
        ['stopped', { queue: 'ready', stopped: { at: '', why: 'shown', message: 'Something changed since you read this. Please look at it again. Nothing was moved.' } }, /^Your last yes moved nothing\./, null],
        ['someone in the queue', { queue: 'hasPeople' }, /^Someone is in the Kvell Departments queue/, 'true'], ['the queue not made', { queue: 'failed' }, /^Kvell couldn't make/, 'true']
    ])('%s: said at the top', async (_, salesforce, said, off) => {
        page = await open('move-ready', { more: () => ({ salesforce }) });
        expect(q(page.el, '[data-notice]').textContent).toMatch(said);
        expect(button(page.el, 'yes').getAttribute('aria-disabled')).toBe(off);
        expect(button(page.el, 'look').textContent).toBe(salesforce.queue === 'failed' ? 'Try again' : 'Look again');
    });

    test('a first look not finished shows only that it is getting ready', async () => {
        page = await open('move', { more: () => ({ stage: 'looking', salesforce: { queue: 'making' }, people: undefined, opens: undefined }) });
        expect(title(page.el)).toBe('Getting ready');
        expect(all(page.el, 'button')).toHaveLength(0);
    });
});

describe('after it', () => {
    test('what only a person can do is said step by step, with Check again, which reads the page', async () => {
        page = await open('move-done');
        const { el, calls, sent } = page;
        expect(all(el, '[data-step]')).toHaveLength(1);
        expect(q(el, '[data-step]').textContent).toContain('In that group, take out the Kvell permission set that isn\'t "Kvell Admin" or "Kvell Time Off Form".');
        expect(button(el, 'go-on')).toBeNull();
        const before = calls.page.mock.calls.length;
        button(el, 'check').focus();
        await press(el, 'check');
        expect(calls.page.mock.calls.length).toBe(before + 1);
        expect([sent, q(el, '[data-said]').textContent]).toEqual([[], 'Kvell looked again.']);
        expect(focused(el)).toBe(button(el, 'check'));
    });

    test('Check again that finds nothing left says so, focus on the title', async () => {
        let left;
        page = await open('move-done', { more: (p) => ({ salesforce: { ...p.salesforce, ...(left && { left }) } }) });
        left = [];
        await press(page.el, 'check');
        expect(q(page.el, '[data-said]').textContent).toBe('Kvell has nothing left to put right. 2 things below are only for you to do or check.');
        expect(all(page.el, '[data-step]')).toHaveLength(0);
        expect(focused(page.el)).toBe(q(page.el, '[data-title]'));
    });

    test('Go on is there while Kvell can do some of it, waits while it runs, and is sent once', async () => {
        let running = false;
        page = await open('move-done', { more: (p) => ({ salesforce: { ...p.salesforce, running, left: [{ What: 'job' }, ...p.salesforce.left] } }), change: () => {
            running = true;
            return { ok: true };
        } });
        const { el, sent } = page;
        await press(el, 'go-on');
        expect(sent).toEqual([{ do: 'goOn' }]);
        expect(button(el, 'go-on').getAttribute('aria-disabled')).toBe('true');
        await press(el, 'go-on');
        expect(sent).toHaveLength(1);
        expect(q(el, '[data-line]').textContent).toMatch(/^Kvell is putting the rest right now/);
    });

    test('Go on that leaves nothing has the focus on what is said then', async () => {
        let left = [{ What: 'job' }];
        page = await open('move-done', { more: (p) => ({ salesforce: { ...p.salesforce, left } }), change: (c) => {
            if (c.do !== 'goOn') return null;
            left = [];
            return { ok: true };
        } });
        await press(page.el, 'go-on');
        expect(button(page.el, 'go-on')).toBeNull();
        expect(focused(page.el)).toBe(q(page.el, '[data-title]'));
    });

    test('while that one looked is being saved, it is neither said twice nor looked at again', async () => {
        let go;
        page = await open('move-done', { change: () => new Promise((resolve) => (go = () => resolve(null))) });
        const { el, sent, calls } = page;
        const before = calls.page.mock.calls.length;
        await press(el, 'looked');
        await press(el, 'looked');
        await press(el, 'check');
        expect([sent.length, calls.page.mock.calls.length]).toEqual([1, before]);
        go();
        await settle();
        expect(q(el, '[data-ticked]')).not.toBeNull();
    });

    test('saying that one looked at the dashboards is kept, with who and when, and focus on it', async () => {
        page = await open('move-done');
        const { el, sent } = page;
        await press(el, 'looked');
        expect(sent).toEqual([{ do: 'sayLooked' }]);
        expect(q(el, '[data-ticked]').textContent).toBe('Dana Example looked today at 8:00 AM.');
        expect(focused(el)).toBe(q(el, '[data-ticked]'));
        expect(button(el, 'looked')).toBeNull();
    });
});

describe('the page itself', () => {
    test("tells the frame's bar who is signed in; by itself it says its own name", async () => {
        page = await open('move-ordinary');
        const bar = watchBar(page.el);
        expect(bar).toBeDefined();
        expect(q(page.el, 'h1')).toBeNull();
        page.stop();
        page = await open('move-ordinary', { alone: true });
        expect(q(page.el, 'h1').textContent).toBe('Move to People and access');
        expect(words(page.el)).toContain('Signed in: Dana Example, who runs the Salesforce account');
    });

    test("someone it isn't for is told so, and sees nothing of it", async () => {
        page = await open('move', { more: () => {
            throw new Error("There's no move here for you to look at.");
        } });
        expect(q(page.el, '[data-error]').textContent).toBe("There's no move here for you to look at.");
        expect(all(page.el, 'section')).toHaveLength(0);
    });

    test('every box, tick and choice has a name, and every card a heading', async () => {
        page = await open();
        for (const input of all(page.el, 'input, select')) expect(input.closest('label')?.textContent.trim()).toBeTruthy();
        for (const set of all(page.el, 'fieldset')) expect(set.querySelector('legend').textContent.trim()).toBeTruthy();
        for (const card of all(page.el, 'section')) expect(card.querySelector('h2').textContent.trim()).toBeTruthy();
    });
});

test('the played calls refuse what the real ones do: another tab\'s draft, an old mark, and a second yes', async () => {
    const { calls } = moveCenter('move-ready', '2026-12-07', NOW).move;
    expect(await calls.change({ do: 'answer', answers: {}, draft: 0 })).toMatchObject({ ok: false, why: 'shown' });
    expect(await calls.change({ do: 'yes', mark: 'old' })).toMatchObject({ ok: false, why: 'shown' });
    expect(await calls.change({ do: 'yes', mark: 'mark 1' })).toEqual({ ok: true });
    expect(await calls.change({ do: 'yes', mark: 'mark 1' })).toMatchObject({ ok: false, why: 'moved' });
    expect(await playMove({ facts: { Locations: [] } }, NOW).shows()).toBe(true);
});
