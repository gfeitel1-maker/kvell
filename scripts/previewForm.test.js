/**
 * The teacher form in the preview and the trial site (core/preview/previewForm.js, FORM-30): Setup's link
 * and Make a new link work with nothing leaving the page, and a request sent from the link lands in Time
 * off's New list through the door, as the teacher form's, matched by the teacher's email. Every name is invented.
 */
import { rulesReady } from 'c/kvellRules';
import { previewCenter } from '../core/preview/previewCenter';
import { previewForm, keyIn, newKey, FORM_BY } from '../core/preview/previewForm';
import { smallCenter, MONDAY } from '../core/preview/testCenters';

const AT = Date.UTC(2026, 11, 7, 14, 0);
const ME = 'preview-you';
const BASE = 'https://kvell-try.example.workers.dev/';
const asked = (over = {}) => ({ email: 'cara@example.invalid', kind: 'vacation', firstDay: '2026-12-15', lastDay: '', wholeDay: true, startTime: null, endTime: null, note: 'Family visit', extra: '', elapsedMs: 5000, ...over });

function open(over = {}, cara = {}) {
    const data = smallCenter({ teachers: smallCenter().teachers.map((t) => (t.id === 't-cara' ? { ...t, email: 'Cara@example.invalid', ...cara } : t)) });
    data.center = { ...data.center, name: 'Birch Example', formOff: false, ...over };
    const center = previewCenter(data, { me: ME, users: { [ME]: 'You' }, overseers: [ME, FORM_BY], today: MONDAY, at: AT });
    const form = previewForm(center.door, { today: MONDAY, base: () => BASE, now: () => new Date(2026, 11, 7, 10, 0) });
    return { center, form, here: center.location() };
}
const requests = (center) => center.door.records.requests ?? [];

beforeAll(() => rulesReady());

describe('the teacher form in the preview', () => {
    test('FORM-30 FORM-26 FORM-27 a location\'s link is made with the browser\'s crypto, kept in the page only, and made new on asking', () => {
        const { form, here } = open();
        expect(form.link(here)).toEqual({ location: here, state: 'none', link: null, message: null });
        const made = form.link(here, 'ifNone');
        expect(made.state).toBe('set');
        expect(made.link.startsWith(`${BASE}#form=`)).toBe(true);
        const key = keyIn(new URL(made.link).hash);
        expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(form.link(here, 'ifNone').link).toBe(made.link); // there is one: none made
        expect(form.opens(key)).toBe(here);
        const next = form.link(here, 'new');
        expect(next.link).not.toBe(made.link);
        expect(form.opens(key)).toBe(null); // the old link stops at once
        expect(newKey()).not.toBe(newKey());
        for (const hash of ['', '#form=', '#form=short', '#other=x', `#form=${key}&x=1`]) expect(keyIn(hash)).toBe(null);
    });

    test('FORM-30 FORM-6 DATA-68 someone who hasn\'t started yet is matched, as one who hasn\'t left; someone gone is not', () => {
        for (const [cara, matched] of [[{ firstDay: '2027-01-04' }, 't-cara'], [{ inactiveFrom: MONDAY }, undefined]]) {
            const { center, form, here } = open({}, cara);
            const key = keyIn(new URL(form.link(here, 'new').link).hash);
            expect(form.send(key, asked()).outcome).toBe('sent');
            expect(requests(center)[0].Teacher__c).toBe(matched);
        }
    });

    test('FORM-30 FORM-3 FORM-6 a request sent from the link lands in Time off as New, from the teacher form, matched by email', async () => {
        const { center, form, here } = open();
        const key = keyIn(new URL(form.link(here, 'new').link).hash);
        expect(form.send(key, asked({ email: ' CARA@example.invalid ' }))).toEqual({ outcome: 'sent', errors: {}, message: null });
        expect(form.send(key, asked({ email: 'nobody@example.invalid' }))).toEqual({ outcome: 'sent', errors: {}, message: null });
        const [a, b] = requests(center);
        expect([a.Source__c, a.Status__c, a.From__c, a.Kind__c, a.Start_Date__c, a.Text__c, a.Teacher__c]).toEqual(['Form', 'New', 'cara@example.invalid', 'Vacation', '2026-12-15', 'Family visit', 't-cara']);
        expect([b.From__c, b.Teacher__c]).toEqual(['nobody@example.invalid', undefined]);
        const shown = center.read().requests.filter((r) => r.status === 'new' && r.source === 'form');
        expect(shown.map((r) => r.teacherId ?? null)).toEqual(['t-cara', null]);
        // As the teacher form's, never an admin's: the admin can't undo it.
        const entry = center.door.history.at(-1);
        expect([entry.byId, entry.label, entry.area]).toEqual([FORM_BY, 'Added a request from the teacher form', 'Requests']);
        expect(center.door.apply({ undo: entry.id })).toMatchObject({ ok: false, message: 'Only the admin who made a change can undo it.' });
    });

    test('FORM-30 FORM-24 FORM-25 a key no location has, or a location whose form is off, answers as not taking requests; turned on again, the same link works', () => {
        const { center, form, here } = open({ formOff: true });
        const key = keyIn(new URL(form.link(here, 'new').link).hash);
        expect(form.send(key, asked()).outcome).toBe('closed');
        expect(form.send('aKeyNoLocationHasMadeUpForTheseTests_0123456', asked()).outcome).toBe('closed');
        center.door.records.centers[0].Form_Off__c = false;
        expect(form.send(key, asked()).outcome).toBe('sent');
        expect(requests(center)).toHaveLength(1);
    });

    test('FORM-30 FORM-4 FORM-7 FORM-8 FORM-9 FORM-23 checked as everywhere: the fields, a bot, the dates, and the limits', () => {
        const { center, form, here } = open();
        const key = keyIn(new URL(form.link(here, 'new').link).hash);
        expect(form.send(key, asked({ email: 'not an address', kind: 'holiday' }))).toEqual({ outcome: 'check', errors: { email: 'Enter an email address like name@example.org.', kind: 'Choose sick, vacation or other.' }, message: null });
        for (const bot of [asked({ extra: 'x' }), asked({ elapsedMs: 2999 }), asked({ elapsedMs: null })]) expect(form.send(key, bot).outcome).toBe('sent');
        expect(requests(center)).toHaveLength(0);
        expect(form.send(key, asked({ firstDay: '2026-12-12', lastDay: '2026-12-13' }))).toEqual({ outcome: 'refused', errors: {}, message: "We're closed that day." });
        for (let i = 0; i < 3; i++) expect(form.send(key, asked()).outcome).toBe('sent');
        expect(form.send(key, asked({ email: 'CARA@example.invalid' }))).toEqual({ outcome: 'tooMany', errors: {}, message: null });
        for (let i = 0; i < 47; i++) expect(form.send(key, asked({ email: `someone.${i}@example.invalid` })).outcome).toBe('sent');
        expect(form.send(key, asked({ email: 'one.more@example.invalid' })).outcome).toBe('full');
        expect(requests(center)).toHaveLength(50);
    });

    test('FORM-30 CLOUD-581 the keys are kept nowhere but the page: not in the records, the history or the browser\'s storage', () => {
        const { center, form, here } = open();
        const key = keyIn(new URL(form.link(here, 'new').link).hash);
        form.send(key, asked());
        expect(JSON.stringify(center.door.records)).not.toContain(key);
        expect(JSON.stringify(center.door.history)).not.toContain(key);
        expect(JSON.stringify({ ...window.localStorage, ...window.sessionStorage })).not.toContain(key);
    });
});
