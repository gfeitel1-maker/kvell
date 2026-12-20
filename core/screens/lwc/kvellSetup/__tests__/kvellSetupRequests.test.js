import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, saves, resetPage } from 'kvell-test/testSupport';

// D197, R47: the teacher form's rules and Time off's room note, set in Setup, The center (SETUP-185). Every name is invented.
function center(extra = {}) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', name: 'Maple Street', timeZone: 'America/New_York', absenceReasons: [], specialDays: [], ...extra };
    return data;
}

function render(data = center()) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
async function type(el, field, value) {
    const box = $(el, `input[data-field="${field}"]`);
    box.value = value;
    box.dispatchEvent(new CustomEvent('input'));
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
}

afterEach(() => {
    resetPage();
});

describe('SETUP-185 R47 the teacher form\'s rules, set in The center', () => {
    test('SETUP-185 none by default; notice, the form\'s words and the room note each save with the center when changed', async () => {
        const el = render();
        const saved = saves(el);
        expect([$(el, 'input[data-field="noticeHours"]').value, $(el, 'input[data-field="formWords"]').value, $(el, 'input[data-field="noteRoomOut"]').checked]).toEqual(['', '', false]);
        expect($(el, 'input[data-field="formWords"]').placeholder).toBe('Please contact the office.');
        expect($(el, 'input[data-field="noticeHours"]').getAttribute('aria-describedby')).toMatch(/^noticeHours-hint/);
        await type(el, 'noticeHours', ' 48 ');
        expect(saved()[0].record).toMatchObject({ id: 'ctr', noticeHours: 48 });
        expect(['formWords', 'noteRoomOut', 'cycleWeeks'].filter((k) => k in saved()[0].record)).toEqual([]);
        el.saved = { token: saved()[0].token, ok: true };
        await flush();
        await type(el, 'formWords', '  Please call Robin at the front office.  ');
        expect(saved()[1].record).toMatchObject({ formWords: 'Please call Robin at the front office.' });
        el.saved = { token: saved()[1].token, ok: true };
        await flush();
        const tick = $(el, 'input[data-field="noteRoomOut"]');
        tick.checked = true;
        tick.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved()[2].record).toMatchObject({ noteRoomOut: true });
    });

    test('SETUP-185 a center\'s settings show; clearing them sends none, and the name alone sends nothing of them', async () => {
        const el = render(center({ noticeHours: 30, formWords: 'Call us.', noteRoomOut: true }));
        const saved = saves(el);
        expect([$(el, 'input[data-field="noticeHours"]').value, $(el, 'input[data-field="formWords"]').value, $(el, 'input[data-field="noteRoomOut"]').checked]).toEqual(['30', 'Call us.', true]);
        await type(el, 'name', 'Maple Street East');
        expect(['noticeHours', 'formWords', 'noteRoomOut'].filter((k) => k in saved()[0].record)).toEqual([]);
        el.saved = { token: saved()[0].token, ok: true };
        await flush();
        await type(el, 'noticeHours', '');
        expect(saved()[1].record).toMatchObject({ noticeHours: null });
        el.saved = { token: saved()[1].token, ok: true };
        await flush();
        await type(el, 'formWords', '');
        expect(saved()[2].record).toMatchObject({ formWords: null });
    });

    test('SETUP-185 notice that isn\'t whole hours from 1 to 9999, or words too long, are refused and nothing is saved', async () => {
        const el = render();
        const saved = saves(el);
        for (const bad of ['0', '2.5', 'two', '10000', '-3']) {
            await type(el, 'noticeHours', bad);
            expect($(el, '#noticeHours-error, [id^="noticeHours-error"]').textContent).toBe('Enter whole hours from 1 to 9999, or leave it empty for none.');
            expect($(el, 'input[data-field="noticeHours"]').getAttribute('aria-invalid')).toBe('true');
        }
        await type(el, 'noticeHours', '');
        await type(el, 'formWords', 'x'.repeat(256));
        expect($(el, '[id^="formWords-error"]').textContent).toBe('Use 255 characters or fewer.');
        expect(saved()).toEqual([]);
    });
});

describe('SETUP-187 D199 telling the teacher, and who they talk to, set in The center', () => {
    test('SETUP-187 off and blank by default; each saves with the center only when changed, and clears to none', async () => {
        const el = render();
        const saved = saves(el);
        expect([$(el, 'input[data-field="tellTeacher"]').checked, $(el, 'input[data-field="centerContact"]').value, $(el, 'input[data-field="centerContact"]').placeholder]).toEqual([false, '', 'the office']);
        expect($(el, 'input[data-field="centerContact"]').getAttribute('aria-describedby')).toMatch(/^centerContact-hint/);
        const tick = $(el, 'input[data-field="tellTeacher"]');
        tick.checked = true;
        tick.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved()[0].record).toMatchObject({ id: 'ctr', tellTeacher: true });
        expect('centerContact' in saved()[0].record).toBe(false);
        el.saved = { token: saved()[0].token, ok: true };
        await flush();
        await type(el, 'centerContact', '  Robin in the front office ');
        expect(saved()[1].record).toMatchObject({ centerContact: 'Robin in the front office' });
    });

    test('SETUP-187 a center\'s settings show; a contact too long is refused; emptied, it clears', async () => {
        const el = render(center({ tellTeacher: true, centerContact: 'Robin' }));
        const saved = saves(el);
        expect([$(el, 'input[data-field="tellTeacher"]').checked, $(el, 'input[data-field="centerContact"]').value]).toEqual([true, 'Robin']);
        await type(el, 'centerContact', 'x'.repeat(256));
        expect($(el, '[id^="centerContact-error"]').textContent).toBe('Use 255 characters or fewer.');
        expect(saved()).toEqual([]);
        await type(el, 'centerContact', '');
        expect(saved()[0].record).toMatchObject({ centerContact: null });
    });
});

describe('SETUP-188 D199 teachers emailing requests, set under Kvell\'s email address', () => {
    test('SETUP-188 offered only once Kvell has its own address; off by default; saved with the center when changed', async () => {
        expect($(render(), 'input[data-field="teachersEmail"]')).toBeNull();
        resetPage();
        const el = render(center({ kvellEmail: 'kvell@center.example.invalid' }));
        const saved = saves(el);
        const tick = $(el, 'input[data-field="teachersEmail"]');
        expect(tick.checked).toBe(false);
        tick.checked = true;
        tick.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved()[0].record).toMatchObject({ id: 'ctr', teachersEmail: true });
        expect(['tellTeacher', 'centerContact'].filter((k) => k in saved()[0].record)).toEqual([]);
        resetPage();
        // Ticked with no address left: still shown, so it can be unticked.
        expect($(render(center({ teachersEmail: true })), 'input[data-field="teachersEmail"]').checked).toBe(true);
    });
});

describe('SETUP-189 D199 the form page switched on and off', () => {
    test('SETUP-189 ticked unless turned off; unticking saves formOff with the center, and only it', async () => {
        const el = render();
        const saved = saves(el);
        const tick = $(el, 'input[data-field="formOn"]');
        expect(tick.checked).toBe(true);
        tick.checked = false;
        tick.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(saved()[0].record).toMatchObject({ id: 'ctr', formOff: true });
        expect(['tellTeacher', 'teachersEmail', 'formOn'].filter((k) => k in saved()[0].record)).toEqual([]);
        resetPage();
        expect($(render(center({ formOff: true })), 'input[data-field="formOn"]').checked).toBe(false);
    });
});

describe('FORM-29 D269 the form\'s link under the switch', () => {
    test('FORM-29 SETUP-189 shown while ticked, its asking passed on; just ticked after being off, it asks for one made if there is none', async () => {
        const el = render();
        const asked = jest.fn();
        el.addEventListener('needformlink', asked);
        expect($(el, 'c-kvell-form-link')).not.toBe(null);
        el.formLink = { location: 'ctr', state: 'set', link: 'https://example.invalid/timeoff?key=aMadeUpKeyForTheseTests_0123456789abc', message: null };
        await flush();
        expect($(el, 'c-kvell-form-link').link.state).toBe('set');
        $(el, 'c-kvell-form-link').dispatchEvent(new CustomEvent('needformlink', { detail: { make: 'new' } }));
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ make: 'new' }]);
        const tick = $(el, 'input[data-field="formOn"]');
        tick.checked = false;
        tick.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($(el, 'c-kvell-form-link')).toBe(null);
        resetPage();
        // Saved off, then ticked: the link is made at once where there is none (D269).
        const off = render(center({ formOff: true }));
        expect($(off, 'c-kvell-form-link')).toBe(null);
        const box = $(off, 'input[data-field="formOn"]');
        box.checked = true;
        box.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($(off, 'c-kvell-form-link').justOn).toBe(true);
    });
});
