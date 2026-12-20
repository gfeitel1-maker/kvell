import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { smallCenter, programCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, listen, clearPage, mount, settle, barButton } from 'kvell-test/testSupport';
import { testHost } from 'kvell-test/testHost';

// Assign as cover (TEACH-21) and their messages (TEACH-22) on one teacher's week.

const render = (data, teacherId, today = MONDAY) => mount('c-kvell-teacher-week', KvellTeacherWeek, { data, today, teacherId });
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const field = (el, name) => $(el, `[data-assign-field="${name}"]`);
// Assign cover is in the frame's top bar (D218): its stand-in there; the form's own buttons are the week's.
const action = (el, name) => (name === 'assign' ? barButton(el, 'assign') : $(el, `[data-action="${name}"]`));
const texts = (el, selector) => $$(el, selector).map((n) => n.textContent);

async function open(el) {
    action(el, 'assign').click();
    await flush();
}

async function fill(el, values) {
    for (const [name, value] of Object.entries(values)) {
        field(el, name).value = value;
        field(el, name).dispatchEvent(new CustomEvent('change'));
        await flush();  
    }
}

afterEach(() => {
    clearPage();
});

describe('TEACH-21 Assign as cover from a teacher\'s week', () => {
    test('TEACH-21 opens on today with no room or time chosen, focus on the day; Cancel and Escape send nothing and give focus back', async () => {
        const el = render(smallCenter(), 't-cara', TUESDAY);
        const saved = listen(el, 'save');
        expect(action(el, 'assign').textContent).toBe('Assign cover');
        await open(el);
        expect($(el, '.kv-ask').getAttribute('aria-label')).toBe('Assign cover');
        expect(el.shadowRoot.activeElement).toBe(field(el, 'date'));
        expect(['date', 'placeId', 'start', 'end'].map((f) => field(el, f).value)).toEqual([TUESDAY, '', '', '']);
        expect([...field(el, 'date').options].map((o) => o.textContent)[0]).toBe('Mon, Dec 7');
        expect([...field(el, 'placeId').options].map((o) => o.textContent)).toEqual(['Choose a room', 'Toddlers', 'Pre-K']);
        action(el, 'assign-cancel').click();
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        expect(el.barFocused).toBe('assign');
        await open(el);
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        // Another week puts it away, and another question closes it.
        await open(el);
        el.barAction('next');
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        el.barAction('today');
        await flush();
        await open(el);
        $(el, 'button[data-block-id]').click();
        await flush();
        expect(field(el, 'date')).toBeNull();
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-21 a missing room or a time that can\'t be used is said by its field, and nothing is sent', async () => {
        const el = render(smallCenter(), 't-cara');
        const saved = listen(el, 'save');
        await open(el);
        action(el, 'assign-save').click();
        await flush();
        expect(texts(el, '.kv-error')).toEqual(['Choose a room.', 'Write the times such as 7:30 AM or 2:15 PM.']);
        expect(el.shadowRoot.activeElement).toBe(field(el, 'placeId'));
        await fill(el, { placeId: 'r-pre', start: '11:00', end: '10:00' });
        expect(texts(el, '.kv-error')).toEqual([]);
        action(el, 'assign-save').click();
        await flush();
        expect(texts(el, '.kv-error')).toEqual(['The end time must be after the start time.']);
        expect(saved).not.toHaveBeenCalled();
    });

    test('TEACH-21 D23 D25 the facts for what is chosen: where they are then and what it would do, no one else named and no reason given', async () => {
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ana', date: TUESDAY, reason: 'Sick' }] });
        const el = render(data, 't-ana');
        await open(el);
        expect(texts(el, '[data-fact], [data-warning]')).toEqual([]);
        await fill(el, { placeId: 'r-pre', start: '10:00', end: '11:00' });
        expect(texts(el, '[data-fact]')).toEqual(['In Toddlers, 10:00 AM to 11:00 AM']);
        expect(texts(el, '[data-warning]')).toEqual(['Toddlers would be 1 under, 10:00 AM to 11:00 AM']);
        await fill(el, { date: TUESDAY });
        expect(texts(el, '[data-warning]')).toEqual(['Absent then, so this won\'t count']);
        expect($(el, '.kv-ask').textContent).not.toMatch(/Sick|Ben|Cara|Dov/);
    });

    test('TEACH-21 ACT-8 Assign sends one cover, waits, closes when it has saved and says so; a message then waits under the week', async () => {
        const el = render(smallCenter(), 't-cara');
        const host = testHost(el, smallCenter(), { late: true });
        await open(el);
        await fill(el, { date: TUESDAY, placeId: 'r-pre', start: '10:00', end: '11:00' });
        action(el, 'assign-save').click();
        await settle();
        expect(host.sent).toEqual([{ type: 'addCover', cover: { teacherId: 't-cara', date: TUESDAY, start: '10:00', end: '11:00', roomId: 'r-pre' }, token: expect.stringMatching(/^teacher-week-/) }]);
        expect(action(el, 'assign-save').getAttribute('aria-disabled')).toBe('true');
        action(el, 'assign-save').click();
        expect(host.sent).toHaveLength(1);
        expect($(el, '.status').textContent).toBe('Saving…');
        await host.answer();
        expect($(el, '.status').textContent).toBe('Cara Float is now covering Pre-K on Tue, Dec 8, 10:00 AM to 11:00 AM.');
        expect($(el, '.kv-ask')).toBeNull();
        expect($(el, 'button.seg_cover')).not.toBeNull();
        expect(texts(el, '[data-message-id] .kv-tag')).toEqual(['Waiting']);
    });

    test('TEACH-21 a refusal is said in Salesforce\'s words and the form stays as it was filled', async () => {
        const el = render(smallCenter(), 't-cara');
        const host = testHost(el, smallCenter());
        await open(el);
        await fill(el, { placeId: 'r-pre', start: '10:00', end: '11:00' });
        host.refuseNext('Someone changed this.');
        action(el, 'assign-save').click();
        await settle();
        await host.settle();
        await flush();
        expect($(el, '.status').textContent).toBe('Cover for Cara Float in Pre-K on Mon, Dec 7 wasn\'t saved: Someone changed this.');
        expect(field(el, 'placeId').value).toBe('r-pre');
        expect(action(el, 'assign-save').getAttribute('aria-disabled')).toBe('false');
        // Pressed again with the form open, the button only goes to it.
        action(el, 'assign').click();
        await flush();
        expect(field(el, 'start').value).toBe('10:00');
    });

    test('TEACH-21 a day that closes while the form is open is said by the Day', async () => {
        const el = render(smallCenter(), 't-cara');
        await open(el);
        await fill(el, { placeId: 'r-pre', start: '10:00', end: '11:00' });
        const data = smallCenter();
        data.center.specialDays = [{ id: 's1', date: MONDAY, label: 'Snow day', closed: true, roomIds: [] }];
        el.data = data;
        await flush();
        action(el, 'assign-save').click();
        await flush();
        expect(texts(el, '.kv-error')).toEqual(['Choose a day.']);
        expect(el.shadowRoot.activeElement).toBe(field(el, 'date'));
    });

    test('TEACH-21 a special program running that day can be covered too, as one', async () => {
        const el = render(programCenter(), 't-cara');
        const saved = listen(el, 'save');
        await open(el);
        expect([...field(el, 'placeId').options].map((o) => o.value)).toContain('p-club');
        await fill(el, { placeId: 'p-club', start: '15:30', end: '18:00' });
        action(el, 'assign-save').click();
        expect(saved.mock.calls[0][0].detail.change.cover).toEqual({ teacherId: 't-cara', date: MONDAY, start: '15:30', end: '18:00', programId: 'p-club' });
    });

    test('TEACH-21 an inactive teacher isn\'t offered it, and the center\'s word is used', () => {
        const data = smallCenter({ words: { cover: 'fill-in' } });
        data.teachers[3].active = false;
        expect(action(render(data, 't-dov'), 'assign')).toBeNull();
        expect(action(render(data, 't-ana'), 'assign').textContent).toBe('Assign fill-in');
    });
});

describe('TEACH-22 a teacher\'s messages on their week', () => {
    const message = (id, extra) => ({ id, teacherId: 't-ana', date: MONDAY, subject: `About ${id}`, body: 'Text', status: 'draft', ...extra });
    const messages = [
        message('m-tue', { date: TUESDAY, status: 'sent', sentAt: '2026-12-07T15:00:00.000Z' }),
        message('m-mon', { status: 'failed' }),
        message('m-none', { date: null }),
        message('m-sent', { date: null, status: 'sent', sentAt: '2026-11-25T15:00:00.000Z' }),
        message('m-next', { date: '2026-12-15' }),
        message('m-ben', { teacherId: 't-ben' })
    ];

    test('TEACH-22 lists theirs about the days of the week shown, and each opens in To send', async () => {
        const el = render(smallCenter({ messages }), 't-ana');
        const went = listen(el, 'navigate');
        const rows = () => $$(el, '[data-message-id]').map((r) => [r.dataset.messageId, r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent, r.querySelector('.kv-tag').textContent]);
        expect($(el, '#week-messages, [id^="week-messages"]').textContent).toBe('Messages');
        expect(rows()).toEqual([
            ['m-mon', 'About m-mon', 'Mon, Dec 7', 'Failed'],
            ['m-none', 'About m-none', 'No date', 'Waiting'],
            ['m-tue', 'About m-tue', 'Tue, Dec 8', 'Sent']
        ]);
        $(el, '[data-message-id="m-tue"]').click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'tosend', messageId: 'm-tue' });
        el.barAction('next');
        await flush();
        expect(rows().map((r) => r[0])).toEqual(['m-next']);
    });

    test('TEACH-22 nothing is shown when there are none', () => {
        expect($(render(smallCenter(), 't-ana'), '[data-message-id]')).toBeNull();
        expect($(render(smallCenter(), 't-ana'), '.messages')).toBeNull();
    });
});
