// The teacher form's link in Setup on its own (FORM-29): what it asks for, what each answer shows.
import KvellFormLink, { NEW_LINK_QUESTION } from 'c/kvellFormLink';
import { createElement } from 'lwc';
import { settle, resetPage } from 'kvell-test/testSupport';

const LINK = 'https://kvell.example.workers.dev/form/aMadeUpKeyForTheseTests_0123456789abcdefgh';

function made(props = {}) {
    const el = createElement('c-kvell-form-link', { is: KvellFormLink });
    const asked = jest.fn();
    el.addEventListener('needformlink', asked);
    Object.assign(el, props);
    document.body.appendChild(el);
    return { el, asked, root: el.shadowRoot };
}

afterEach(() => {
    resetPage();
});

describe('the teacher form link', () => {
    test('FORM-29 it asks for the link as it opens, made at once only when the switch was just ticked', () => {
        expect(made().asked.mock.calls[0][0].detail).toEqual({ make: null });
        expect(made({ justOn: true }).asked.mock.calls[0][0].detail).toEqual({ make: 'ifNone' });
    });

    test('FORM-29 CLOUD-552 the link to copy, with what only the one running Kvell can do said under it', async () => {
        const { el, root } = made();
        el.link = { location: 'c1', state: 'set', link: LINK, message: null, note: 'Let the form\'s address past Cloudflare Access.' };
        await settle(1);
        expect(root.querySelector('.kv-field > label').textContent).toBe("The form's link for teachers");
        expect(root.querySelector('[data-field="form-link"]').value).toBe(LINK);
        expect(root.querySelector('[data-note="access"]').textContent).toBe("Let the form's address past Cloudflare Access.");
        // Copy that can't reach the clipboard says how to copy instead.
        Object.assign(navigator, { clipboard: { writeText: jest.fn(async () => Promise.reject(new Error('denied'))) } });
        root.querySelector('[data-action="copy-link"]').click();
        await settle(2);
        expect(root.querySelector('.status').textContent).toBe("Couldn't copy here. Select the link and copy it.");
    });

    test('FORM-29 the box, the line under it and the question say the center\'s word for teachers', async () => {
        const { el, root } = made({ words: { teacher: 'educator' } });
        el.link = { location: 'c1', state: 'set', link: LINK, message: null };
        await settle(1);
        expect(root.querySelector('.kv-field > label').textContent).toBe("The form's link for educators");
        expect(root.querySelector('.kv-field > span').textContent).toBe('Educators open it to ask for time off, with no sign-in. Share it only with staff.');
        root.querySelector('[data-action="new-link"]').click();
        await settle(1);
        expect(root.querySelector('.kv-ask p').textContent).toBe('Make a new link? The old link stops working at once, and educators who have it will need the new one.');
    });

    test('FORM-29 Make a new link asks first; Escape keeps, and focus goes back to the button', async () => {
        const { el, asked, root } = made();
        el.link = { location: 'c1', state: 'set', link: LINK, message: null };
        await settle(1);
        const button = root.querySelector('[data-action="new-link"]');
        button.click();
        await settle(1);
        expect([button.getAttribute('aria-expanded'), root.querySelector('.kv-ask p').textContent]).toEqual(['true', NEW_LINK_QUESTION]);
        expect(NEW_LINK_QUESTION).toBe('Make a new link? The old link stops working at once, and teachers who have it will need the new one.');
        root.querySelector('.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle(1);
        expect(root.querySelector('.kv-ask')).toBe(null);
        expect(root.activeElement?.dataset.action).toBe('new-link');
        expect(asked).toHaveBeenCalledTimes(1); // only the read as it opened
    });

    test('FORM-28 FORM-29 where there is no form, its own words and no link; while it is read, said so', async () => {
        const { el, root } = made();
        expect(root.textContent).toContain("Getting the form's link…");
        el.link = { location: 'c1', state: 'elsewhere', link: null, message: 'There is no teacher form here.' };
        await settle(1);
        expect(root.querySelector('[data-note="elsewhere"]').textContent).toBe('There is no teacher form here.');
        expect(root.querySelector('[data-field="form-link"]')).toBe(null);
        expect(root.querySelector('[role="alert"]')).toBe(null);
    });

    test('FORM-29 Make a link where there is none sends one asking, and says when it is made', async () => {
        const { el, asked, root } = made();
        el.link = { location: 'c1', state: 'none', link: null, message: null };
        await settle(1);
        const make = root.querySelector('[data-action="make-link"]');
        make.click();
        make.click(); // a second press while it is made asks nothing more
        await settle(1);
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ make: null }, { make: 'new' }]);
        expect(root.querySelector('[data-action="make-link"]').textContent).toBe('Making a link…');
        el.link = { location: 'c1', state: 'set', link: LINK, message: null };
        await settle(1);
        expect(root.querySelector('.status').textContent).toBe('The link was made.');
        expect(root.activeElement?.dataset.field).toBe('form-link');
    });

    test('FORM-29 while a new link is made focus stays on a control that can take it, and goes to why when it isn\'t made', async () => {
        const { el, asked, root } = made();
        el.link = { location: 'c1', state: 'set', link: LINK, message: null };
        await settle(1);
        root.querySelector('[data-action="new-link"]').click();
        await settle(1);
        root.querySelector('[data-action="new-link-yes"]').click();
        await settle(1);
        const button = root.querySelector('[data-action="new-link"]');
        expect(root.activeElement).toBe(button);
        expect([button.disabled, button.getAttribute('aria-disabled')]).toEqual([false, 'true']);
        button.click(); // asks nothing more while it is made
        await settle(1);
        expect(root.querySelector('.kv-ask')).toBe(null);
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ make: null }, { make: 'new' }]);
        el.link = { location: 'c1', state: 'set', link: LINK, message: "The form link wasn't replaced. Please try again." };
        await settle(1);
        expect(root.activeElement?.getAttribute('role')).toBe('alert');
        expect(root.activeElement.textContent).toBe("The form link wasn't replaced. Please try again.");
        expect(root.querySelector('[data-action="new-link"]').getAttribute('aria-disabled')).toBe('false');
    });

    test('FORM-29 SETUP-191 it names the center and the location in the center\'s own words', async () => {
        const words = { center: 'co-op', location: 'site' };
        const { el, root } = made({ words });
        el.link = { location: 'c1', state: 'none', link: null, message: null };
        await settle(1);
        expect(root.textContent).toContain('This site has no form link yet.');
        el.link = { location: 'c1', state: 'noSite', link: null, message: null };
        await settle(1);
        expect(root.querySelector('[data-note="no-site"]').textContent).toMatch(/^The form's page isn't online yet.*your co-op's own step: a Salesforce Site, whose terms your co-op accepts\./);
        expect(root.querySelector('[data-action="make-link"]')).toBe(null);
    });
});
