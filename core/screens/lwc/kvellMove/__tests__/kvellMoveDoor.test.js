// The move's page over the preview's own door, answered as Cloudflare answers it and in Cloudflare's words: adding someone who has never
// signed in, and a yes that really moves the center over. Every name is invented.
import { webcrypto } from 'node:crypto';
import { TextEncoder } from 'node:util';
import KvellMove from 'c/kvellMove';
import { moveDesk } from 'c/kvellMoveDesk';
import { moveCenter } from 'kvell-test/centers/move';
import { previewCenter } from 'kvell-test/previewCenter';
import { flushTask, mount, resetPage } from 'kvell-test/testSupport';

jest.mock('c/kvellPart', () => jest.requireActual('../../../../../cloudflare/part.ts'));

const DAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T17:00:00Z');
const settle = async (turns = 30) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
const q = (el, selector) => el.shadowRoot.querySelector(selector);

// jsdom has neither, and a browser on a secure page has both.
Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
Object.assign(globalThis, { TextEncoder });

afterEach(() => resetPage());

async function open() {
    const made = moveCenter('move-door', DAY, NOW);
    made.data[0].data.teachers.push({ id: 't-ana', name: 'Ana Example', role: 'lead', active: false });
    const center = previewCenter(made.data, { me: made.me, users: made.users, emails: made.emails, overseers: [made.me], today: DAY, at: NOW, move: made.move });
    await center.move.arrive('dana'); // she has opened Kvell
    let el;
    let held;
    const desk = moveDesk(center.move, (move) => {
        held = move;
        if (el) el.move = move;
    }, { of: (e) => e.message, isUnknown: () => false, unknown: '' });
    el = mount('c-kvell-move', KvellMove, { move: held });
    el.addEventListener('movework', (e) => void desk(e.detail));
    await desk({ do: 'open' });
    await settle();
    return { el, center };
}
async function tick(el, set, option) {
    const input = q(el, `input[data-set="${set}"][data-option="${option}"]`);
    input.checked = true;
    input.dispatchEvent(new CustomEvent('change'));
    await settle();
}

test('answered on the page and moved over by the door: People and access is there after, and the page says what was moved', async () => {
    const { el, center } = await open();
    expect(center.read()).toMatchObject({ move: true });
    expect(center.data()).not.toHaveProperty('peopleAndAccess');
    expect(el.shadowRoot.textContent).toContain('the old permission');
    for (let i = 0; i < 12 && q(el, '[data-action=yes]').getAttribute('aria-disabled'); i++) {
        const row = [...el.shadowRoot.querySelectorAll('[data-question]')].find((r) => r.querySelector('.kv-tag_problem'));
        const set = [...row.querySelectorAll('[data-set]')].map((s) => s.dataset.set).find((key) => ![...row.querySelectorAll(`input[data-set="${key}"]`)].some((x) => x.checked));
        await tick(el, set, row.querySelector(`input[data-set="${set}"]`).dataset.option);
    }
    q(el, '[data-action=yes]').click();
    await settle();
    expect(q(el, '[data-title]').textContent).toBe('This center is moved over.');
    expect(q(el, '[data-line]').textContent).toMatch(/Kvell already opens each location only to the right people\.$/);
    expect(center.read()).toMatchObject({ peopleAndAccess: expect.stringMatching(/^(all|ask|one)$/), move: true });
});

test('someone who has never signed in is added by the email they will use; one that is wrong or there already says so by the box', async () => {
    const { el } = await open();
    const add = async (email) => {
        const box = q(el, '[data-email]');
        box.value = email;
        box.dispatchEvent(new CustomEvent('input'));
        await settle();
        q(el, '[data-add]').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
        await settle();
    };
    await add('kim');
    expect(q(el, '[data-add] .kv-error').textContent).toBe("That isn't a full email address. Nothing was saved.");
    expect(el.shadowRoot.activeElement).toBe(q(el, '[data-email]'));
    expect(q(el, '[data-email]').value).toBe('kim');
    await add('dana@example.com');
    expect(q(el, '[data-add] .kv-error').textContent).toBe('They are in the list already. Nothing was saved.');
    await add('kim@example.com');
    expect(q(el, '[data-said]').textContent).toBe('Added. Say whether to keep them, below.');
    expect(q(el, '[data-email]').value).toBe('');
    expect(q(el, '[data-questions]').parentElement.parentElement.textContent).toMatch(/Keep kim/);
});

test("once an erasure cleared what was typed the page says so where it is typed, until one is typed again", async () => {
    const { el, center } = await open();
    const typed = async (title) => {
        const box = q(el, 'input[data-text=title]');
        box.value = title;
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
        await settle();
    };
    await typed('Lead of all');
    expect(q(el, '[data-typed-gone]')).toBeNull();
    expect(await center.people.erase({ erase: 't-ana', name: 'Ana Example', seen: center.door.now(), location: center.location() })).toMatchObject({ ok: true });
    q(el, '[data-action=look]').click();
    await settle();
    expect(q(el, '[data-typed-gone]').textContent).toMatch(/^Someone's details were erased, so the names typed on this page were cleared\. Please type them again\.$/);
    expect(q(el, 'input[data-text=title]').value).toBe('Whole center');
    await tick(el, q(el, 'fieldset input[data-set]').dataset.set, q(el, 'fieldset input[data-set]').dataset.option);
    expect(q(el, '[data-typed-gone]')).not.toBeNull(); // another answer isn't a name typed
    await typed('Lead of all');
    expect(q(el, '[data-typed-gone]')).toBeNull();
    expect(q(el, 'input[data-text=title]').value).toBe('Lead of all');
});

test('letters typed before the page knew that names were cleared, and handed over after, leave the line there until something is typed since', async () => {
    const { el, center } = await open();
    const [first, second] = [...el.shadowRoot.querySelectorAll('input[data-text=title]')];
    const letters = (box, value) => {
        box.value = value;
        box.dispatchEvent(new CustomEvent('input'));
    };
    letters(first, 'Lead');
    first.dispatchEvent(new CustomEvent('change'));
    await settle();
    expect(await center.people.erase({ erase: 't-ana', name: 'Ana Example', seen: center.door.now(), location: center.location() })).toMatchObject({ ok: true });
    letters(first, 'Lead of all');
    letters(second, 'Room le'); // going on to the second gives the first, which is refused, read again and kept
    await settle();
    expect(q(el, '[data-typed-gone]')).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 1300)); // the typing stopped, so it is handed over
    await settle();
    expect(second.value).toBe('Room le');
    expect(q(el, '[data-typed-gone]')).not.toBeNull();
    second.dispatchEvent(new CustomEvent('change')); // the box is left, with nothing typed since
    await settle();
    expect(q(el, '[data-typed-gone]')).not.toBeNull();
    letters(second, 'Room lead');
    second.dispatchEvent(new CustomEvent('change'));
    await settle();
    expect(q(el, '[data-typed-gone]')).toBeNull();
});
