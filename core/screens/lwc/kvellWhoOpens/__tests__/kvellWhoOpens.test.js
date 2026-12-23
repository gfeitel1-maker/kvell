import { createElement } from 'lwc';
import KvellWhoOpens from 'c/kvellWhoOpens';
import { clearPage, flush } from 'kvell-test/testSupport';

// Every name here is invented. The screen's own answers are given as the frame gives them: `saved`
// { token, ok, error }, the token taken from the change it sent.
const ACCESS = {
    everyone: false,
    canChange: true,
    people: [
        { id: 'u1', name: 'Dana Example', how: 'accessManager' },
        { id: 'u2', name: 'Jordan Example', how: null },
        { id: 'u3', name: 'Casey Example', how: null }
    ]
};

function render() {
    const el = createElement('c-kvell-who-opens', { is: KvellWhoOpens });
    el.access = ACCESS;
    /** @type {{ token: string }[]} */
    const sent = [];
    el.addEventListener('save', (e) => sent.push(e.detail.change));
    document.body.appendChild(el);
    return { el, sent };
}
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
async function pick(el, id) {
    const box = $(el, `[data-id="${id}"]`);
    box.checked = true;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
}
const shown = (el) => ({ alert: $(el, '[role="alert"]')?.textContent ?? null, status: $(el, '.status').textContent, boxes: ['u2', 'u3'].map((id) => $(el, `[data-id="${id}"]`).checked) });

afterEach(() => {
    clearPage();
});

describe('SETUP-101 a refusal is said there in Kvell\'s words, the choice put back', () => {
    test('SETUP-101 a refusal with no words of its own still says the change wasn\'t saved, the choice put back', async () => {
        const { el, sent } = render();
        await flush();
        await pick(el, 'u2');
        el.saved = { token: sent[0].token, ok: false };
        await flush();
        expect(shown(el)).toEqual({ alert: "That change wasn't saved.", status: '', boxes: [false, false] });
    });

    test('SETUP-101 a refusal with no words never wipes out an earlier refusal\'s words: each is said as the change it was', async () => {
        const { el, sent } = render();
        await flush();
        await pick(el, 'u2');
        await pick(el, 'u3');
        el.saved = { token: sent[0].token, ok: false, error: 'Only a Kvell access manager can change who can open this location. Nothing was saved.' };
        await flush();
        el.saved = { token: sent[1].token, ok: false, error: '' };
        await flush();
        expect(shown(el)).toEqual({
            alert: "Letting Jordan Example open it: Only a Kvell access manager can change who can open this location. Nothing was saved. Letting Casey Example open it wasn't saved.",
            status: '',
            boxes: [false, false]
        });
    });

    test('SETUP-101 one change refused and a later one saved: the refusal names its change, and what saved is said', async () => {
        const { el, sent } = render();
        await flush();
        await pick(el, 'u2');
        await pick(el, 'u3');
        el.saved = { token: sent[0].token, ok: false, error: 'Only a Kvell access manager can change who can open this location. Nothing was saved.' };
        await flush();
        // Named already, while the other is still saving: "Nothing was saved" is never said of both.
        expect([shown(el).alert, shown(el).status]).toEqual(['Letting Jordan Example open it: Only a Kvell access manager can change who can open this location. Nothing was saved.', 'Saving…']);
        // As the frame does: the list is read again before the answer is handed over.
        el.access = { ...ACCESS, people: ACCESS.people.map((p) => (p.id === 'u3' ? { ...p, how: 'chosen' } : p)) };
        el.saved = { token: sent[1].token, ok: true };
        await flush();
        expect(shown(el)).toEqual({
            alert: 'Letting Jordan Example open it: Only a Kvell access manager can change who can open this location. Nothing was saved.',
            status: 'Letting Casey Example open it was saved.',
            boxes: [false, true]
        });
    });

    test('SETUP-101 one change refused, another saved whose list can\'t be read again: the refusal and "Open this section again" are both said', async () => {
        const { el, sent } = render();
        await flush();
        await pick(el, 'u2');
        await pick(el, 'u3');
        el.saved = { token: sent[0].token, ok: false, error: 'Only a Kvell access manager can change who can open this location. Nothing was saved.' };
        await flush();
        // As the frame does when the read after the saved one fails.
        el.access = { error: "Who can open it couldn't be read again. Open this section again to see it." };
        el.saved = { token: sent[1].token, ok: true };
        await flush();
        expect($(el, '[role="alert"]').textContent).toBe("Letting Jordan Example open it: Only a Kvell access manager can change who can open this location. Nothing was saved. Who can open it couldn't be read again. Open this section again to see it.");
    });

    test('SETUP-101 an unsure answer never stands for a definite refusal that follows: each is said as its own', async () => {
        const { el, sent } = render();
        await flush();
        await pick(el, 'u2');
        await pick(el, 'u3');
        el.saved = { token: sent[0].token, ok: false, error: 'That may not have saved. Please check before trying again.' };
        await flush();
        el.saved = { token: sent[1].token, ok: false };
        await flush();
        expect(shown(el).alert).toBe("Letting Jordan Example open it: That may not have saved. Please check before trying again. Letting Casey Example open it wasn't saved.");
    });

    test('SETUP-101 the next change made with nothing waiting starts afresh', async () => {
        const { el, sent } = render();
        await flush();
        await pick(el, 'u2');
        el.saved = { token: sent[0].token, ok: false };
        await flush();
        await pick(el, 'u3');
        el.saved = { token: sent[1].token, ok: true };
        await flush();
        expect([shown(el).alert, shown(el).status]).toEqual([null, 'Saved.']);
    });

    test('SETUP-101 a refusal with words says them; a new change clears them, and Saved once it is', async () => {
        const { el, sent } = render();
        await flush();
        await pick(el, 'u2');
        el.saved = { token: sent[0].token, ok: false, error: 'Salesforce refused it.' };
        await flush();
        expect(shown(el).alert).toBe('Salesforce refused it.');
        await pick(el, 'u3');
        expect(shown(el)).toEqual({ alert: null, status: 'Saving…', boxes: [false, true] });
        el.saved = { token: sent[1].token, ok: true };
        await flush();
        expect(shown(el).status).toBe('Saved.');
    });
});

describe('SHOW-181 SETUP-102 opening to every Kvell admin is asked in the shared question box', () => {
    const choose = async (el, value) => {
        const radio = $(el, `input[value="${value}"]`);
        radio.checked = true;
        radio.dispatchEvent(new CustomEvent('change'));
        await flush();
    };

    test('named by its question, outside the status line, its yes taking focus; Keep and Escape put focus back on the choice still made, sending nothing', async () => {
        const { el, sent } = render();
        await flush();
        for (const answer of ['keep', 'escape']) {
            await choose(el, 'everyone');
            const box = $(el, '.kv-ask');
            expect([box.getAttribute('aria-label'), box.closest('[role="status"]'), el.shadowRoot.activeElement]).toEqual(['Open to every Kvell admin?', null, $(el, '[data-action="open-to-everyone"]')]);
            if (answer === 'keep') $(el, '[data-action="keep-limited"]').click();
            else box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await flush();
            expect([$(el, '.kv-ask'), el.shadowRoot.activeElement, sent.length]).toEqual([null, $(el, 'input[value="chosen"]'), 0]);
        }
    });
});
