import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, withCard } from 'kvell-test/testSupport';
import { testHost } from 'kvell-test/testHost';

// Greg, in the preview: unticking a teacher's Active and ticking it again refused the second, "You changed
// … since you opened it", and said it twice. Each save goes through the in-memory door, its clock started
// part way through a second as the preview's is. Every name is invented.
const PART_WAY = Date.UTC(2026, 11, 7, 14, 0, 0, 456);

function render() {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = smallCenter();
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => withCard(el).$(selector);

/** A host whose door's every answer is noted, so a refusal can't go unseen. */
function host(el, options = {}) {
    const h = testHost(el, smallCenter(), { at: PART_WAY, users: { u1: 'Dana', u2: 'Jordan' }, ...options });
    const answers = [];
    const apply = h.door.apply;
    h.door.apply = (change, by) => {
        const answer = apply(change, by);
        answers.push(answer);
        return answer;
    };
    return { ...h, answers };
}

async function tick(el, on) {
    const box = $(el, '[data-field="active"]');
    box.checked = on;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
}

const ben = (h) => h.data().teachers.find((t) => t.id === 't-ben');
const panelStatus = (el) => el.shadowRoot.querySelector('.kv-side .status, p.status').textContent;

afterEach(() => {
    resetPage();
});

describe('TEACH-4 TEACH-59 SHOW-134 D93 Active changed again and again saves each time', () => {
    test.each([
        [2, 'slowly'],
        [3, 'slowly'],
        [4, 'slowly'],
        [2, 'quickly'],
        [3, 'quickly'],
        [4, 'quickly']
    ])('TEACH-4 TEACH-59 SHOW-134 D93 Active clicked %i times %s ends with the last click saved and nothing refused', async (clicks, pace) => {
        const el = render();
        const h = host(el, { late: pace === 'quickly' });
        el.shadowRoot.querySelector('.kv-row[data-id="t-ben"]').click();
        await flush();
        el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
        await flush();
        let on = true;
        for (let i = 0; i < clicks; i++) {
            on = !on;
            await tick(el, on);
            // Slowly: each click's save is answered before the next. Quickly: every click while the first waits.
            if (pace === 'slowly') await h.settle();
        }
        // Answered one at a time, as the frame answers them, each answer perhaps sending the next.
        for (let i = 0; i < clicks; i++) await h.answer();
        await h.settle();
        expect(h.answers.length).toBe(h.sent.length);
        expect(h.answers.filter((a) => !a.ok)).toEqual([]);
        expect(ben(h).active).toBe(on);
        expect($(el, '[data-field="active"]').checked).toBe(on);
        expect($(el, '[data-action="retry"]')).toBeNull();
        // SHOW-134 D200: "Saved." is the frame's to say, with Undo; the panel says nothing more.
        expect(panelStatus(el)).toBe('');
    });

    test('TEACH-4 TEACH-59 SHOW-134 D93 another admin\'s change between the two is still refused, and the panel doesn\'t say it again', async () => {
        const el = render();
        const h = host(el);
        el.shadowRoot.querySelector('.kv-row[data-id="t-ben"]').click();
        await flush();
        el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
        await flush();
        await tick(el, false);
        await h.settle();
        expect(ben(h).active).toBe(false);
        // Jordan changes Ben's mobile; this screen hasn't read it yet.
        const theirs = h.door.apply({ seen: h.door.now(), label: 'Changed Ben Sample', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't-ben', name: 'Ben Sample', fields: { Mobile__c: '555-0100' } }] }, { by: 'u2' });
        expect(theirs).toMatchObject({ ok: true });
        await tick(el, true);
        await h.settle();
        expect(h.answers.at(-1)).toEqual({ ok: false, kind: 'changed', message: expect.stringMatching(/^Jordan changed Ben Sample at .* since you opened it\. Nothing was saved\.$/) });
        expect(ben(h).active).toBe(false);
        // Held, with Try again, as typed; the refusal's words are the frame's alone (SHOW-134).
        expect($(el, '[data-field="active"]').checked).toBe(true);
        expect($(el, '[data-action="retry"]')).not.toBeNull();
        expect(panelStatus(el)).toBe('');
    });
});
