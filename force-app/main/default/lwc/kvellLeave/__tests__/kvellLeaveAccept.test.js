import { flush, saves, resetPage } from 'kvell-test/testSupport';
import { render, $, text, panel, rows, click, choose, setField, answer, problems, pickTeacher, accepts, center } from './leaveKit';

// Accepting a request: one absence per open day, once, and a request that repeats or changes an earlier one (LEAVE-5, 11, 25 to 28).
// Every name, address and message here is invented. MONDAY is 2026-12-07.

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
    jest.restoreAllMocks();
});

describe('LEAVE-11 Accept records one absence per open day, then marks the request accepted', () => {
    test('LEAVE-73 one day with its times, the request\'s reason as the reason, then the request with what was checked', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        // One change: the absences, then the request, so the request is saved only after them.
        expect(sent()).toEqual([{ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: '2026-12-09', start: '13:00', end: '17:00', reason: 'Sick', requestId: 'rq-1' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-1', teacherId: 't-ana', reason: 'Sick', startDate: '2026-12-09', endDate: null, start: '13:00', end: '17:00', status: 'accepted', checked: true } }
        ], token: expect.stringMatching(/^accept-\d+$/) }]);
        // Nothing is claimed until whatever holds the records answers this Accept's own token.
        expect(text($(el, '.note span'))).toBe('Saving 1 day for Ana Example…');
        expect($(el, '[data-action="accept"]').disabled).toBe(true);
        await click(el, '[data-action="accept"]');
        expect(sent()).toHaveLength(1);
        // An answer to some other change settles nothing.
        await answer(el, { token: 'other' });
        expect(el.saved).toEqual({ token: 'other', ok: true, error: null });
        expect(text($(el, '.note span'))).toBe('Saving 1 day for Ana Example…');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Accepted. Recorded for Ana Example on 1 day (Wed, Dec 9).');
        // Accepted: shown so at once, so Accept isn't offered again even before the records reload.
        expect($(el, '[data-action="accept"]')).toBeNull();
        const opened = jest.fn();
        el.addEventListener('openday', opened);
        await click(el, '[data-action="openday"]');
        expect(opened.mock.calls[0][0].detail).toEqual({ date: '2026-12-09' });
    });

    test('LEAVE-73 the absences get exactly the reason chosen, with no mapping, or none given; the hint about mapping is gone', async () => {
        const data = center();
        data.center.absenceReasons = ['Illness', ' vacation ', 'Other leave'];
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-10' };
        const el = render(data);
        const sent = saves(el);
        const reasonFor = async (reason) => {
            await choose(el, 'rq-1');
            await setField(panel(el, 'request'), 'select[data-field="reason"]', reason);
            await click(el, '[data-action="accept"]');
            const change = accepts(sent).at(-1).changes;
            await answer(el, accepts(sent).at(-1), false); // answered, so another Accept can go
            return [change[0].record.reason, change.at(-1).record.reason];
        };
        expect(await reasonFor('vacation')).toEqual(['vacation', 'vacation']);
        expect(await reasonFor('Other leave')).toEqual(['Other leave', 'Other leave']);
        expect(await reasonFor('')).toEqual([null, null]);
        expect(text(panel(el, 'request'))).not.toContain('when one matches');
        expect(text(panel(el, 'request'))).toContain('Accept records the absence for each open day.');
    });

    test('while one Accept is saving, no other Accept is sent', async () => {
        const data = center();
        data.requests[1] = { ...data.requests[1], teacherId: 't-cara' };
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await choose(el, 'rq-2');
        expect($(el, '[data-action="accept"]').disabled).toBe(false);
        await click(el, '[data-action="accept"]');
        expect(sent()).toHaveLength(1);
    });

    test('if a save fails, the screen says it was not accepted and what went wrong, in words', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[0], false, 'Insufficient access to create absences.');
        expect(text($(el, '.note span'))).toBe(
            'Not accepted: Insufficient access to create absences. Any days that did save are in the absence records; Accept again records the rest.'
        );
        expect($(el, '[data-action="openday"]')).toBeNull();
        expect($(el, '[data-action="accept"]').disabled).toBe(false);
        // With no words for what went wrong, it still says so plainly.
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[1], false, '  ');
        expect(text($(el, '.note span'))).toBe('Not accepted: not everything could be saved. Any days that did save are in the absence records; Accept again records the rest.');
    });

    test('records reloaded for another change in the middle of an Accept settle nothing', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        // Records reloaded for someone else's change land while the Accept is still saving.
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-2' ? { ...r, checked: true } : r)) };
        await flush();
        expect(text($(el, '.note span'))).toBe('Saving 1 day for Ana Example…');
        expect($(el, '[data-action="accept"]').disabled).toBe(true);
        await click(el, '[data-action="accept"]');
        expect(sent().filter((c) => c.type === 'saveRecords')).toHaveLength(1);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Accepted. Recorded for Ana Example on 1 day (Wed, Dec 9).');
    });

    test('a refused Accept keeps the admin\'s corrections, even after its reload; a yes shows the request as accepted', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="end"]', '16:00');
        await click(el, '[data-action="accept"]');
        el.data = { ...data };
        await flush();
        await answer(el, accepts(sent)[0], false, 'Record locked');
        expect(text($(el, '.note span'))).toMatch(/^Not accepted: Record locked\./);
        expect($(el, '[data-field="end"]').value).toBe('16:00');
        expect($(el, '[data-note="unchecked"]')).toBeNull();
        await click(el, '[data-action="accept"]');
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, end: '16:00', status: 'accepted', checked: true } : r)) };
        await flush();
        await answer(el, accepts(sent)[1]);
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: Wed, Dec 9, 1:00 PM to 4:00 PM. Its days are in the absence records.');
    });

    test('changed dates, times and kind are what is recorded; a whole day has no times', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        await setField(p, 'select[data-field="reason"]', 'Planned leave');
        await setField(p, '[data-field="endDate"]', '2026-12-10');
        await setField(p, 'input[data-field="wholeDay"]', true);
        expect(p.querySelector('[data-field="start"]')).toBeNull();
        await click(el, '[data-action="accept"]');
        expect(accepts(sent)[0].changes.slice(0, 2).map((c) => c.record)).toEqual([
            { teacherId: 't-ana', date: '2026-12-09', start: null, end: null, reason: 'Planned leave', requestId: 'rq-1' },
            { teacherId: 't-ana', date: '2026-12-10', start: null, end: null, reason: 'Planned leave', requestId: 'rq-1' }
        ]);
        expect(accepts(sent)[0].changes[2].record).toMatchObject({ reason: 'Planned leave', endDate: '2026-12-10', start: null, end: null, status: 'accepted' });
    });

    test('nothing is recorded when the dates or times are wrong, and each problem is said in words', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        const p = panel(el, 'request');
        const errorsAfter = async (sel, value) => {
            await setField(p, sel, value);
            await click(el, '[data-action="accept"]');
            return problems(el);
        };
        expect(await errorsAfter('[data-field="start"]', '13:02')).toEqual(['Use times on 5-minute marks, such as 7:30 or 7:35.']);
        expect(await errorsAfter('[data-field="start"]', '18:00')).toEqual(['The end time must be after the start time.']);
        expect(await errorsAfter('[data-field="start"]', '')).toEqual(['Enter a start and an end time, or choose whole day.']);
        await setField(p, 'input[data-field="wholeDay"]', true);
        expect(await errorsAfter('[data-field="endDate"]', '2026-12-01')).toEqual(['The last day is before the first day.']);
        expect(await errorsAfter('[data-field="endDate"]', '2027-03-01')).toEqual(['That is more than 60 days. Check the dates.']);
        await setField(p, '[data-field="endDate"]', '');
        expect(await errorsAfter('[data-field="startDate"]', '2026-12-12')).toEqual(['The center is closed on every one of these days.']);
        expect(accepts(sent)).toEqual([]);
    });

});

describe('LEAVE-5 days listed that are not in a row are left for the admin to check', () => {
    test('only the first day is filled in, and the screen says so until the days are checked: a change to them saved (D85)', async () => {
        const data = center();
        data.requests[0] = { ...data.requests[0], text: 'Out Dec 9 and 11', startDate: '2026-12-09', start: null, end: null };
        const el = render(data);
        await choose(el, 'rq-1');
        expect(text($(el, '[data-note="scattered"]'))).toBe('More than one day is mentioned, not all in a row. Only the first is filled in; check the days.');
        expect($(el, '[data-field="endDate"]').value).toBe('');
        await choose(el, 'rq-2');
        expect($(el, '[data-note="scattered"]')).toBeNull();
        await choose(el, 'rq-1');
        const sent = saves(el);
        await setField(panel(el, 'request'), '[data-field="endDate"]', '2026-12-09');
        await answer(el, sent()[0]);
        expect($(el, '[data-note="scattered"]')).toBeNull();
    });
});

describe('LEAVE-11 an Accept is finished once, and only one saves at a time', () => {
    const note = (el) => text($(el, '.note span'));

    test('LEAVE-11 every open day already recorded marks the request accepted with nothing more recorded', async () => {
        const data = center();
        // Dec 8 holds 9:00 to 11:00 for Ana, which takes in 9:30 to 11:00.
        data.requests[0] = { ...data.requests[0], startDate: '2026-12-08', start: '09:30', end: '11:00' };
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual([]);
        expect(sent()[0].changes).toEqual([{ type: 'saveRecord', kind: 'request', record: expect.objectContaining({ id: 'rq-1', status: 'accepted' }) }]);
        expect(note(el)).toBe('Saving…');
        await answer(el, sent()[0]);
        expect(note(el)).toBe('Accepted. Nothing new to record for Ana Example; 1 day already recorded.');
        expect($(el, '[data-action="openday"]')).toBeNull();
    });

    test('LEAVE-11 when the absences saved but the request did not, Accept again sends only the request', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        el.data = { ...data, absences: [...data.absences, { id: 'a-new', teacherId: 't-ana', date: '2026-12-09', start: '13:00', end: '17:00', reason: 'Sick' }] };
        await answer(el, sent()[0], false, 'Request save failed.');
        expect(note(el)).toMatch(/Accept again records the rest/);
        await click(el, '[data-action="accept"]');
        expect(problems(el)).toEqual([]);
        expect(sent()).toHaveLength(2);
        expect(sent()[1].changes).toEqual([{ type: 'saveRecord', kind: 'request', record: expect.objectContaining({ id: 'rq-1', status: 'accepted' }) }]);
    });

    test('LEAVE-11 after an Accepted answer whose reload failed, the request shows accepted and Accept is not offered again', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[0]); // the records held are not reloaded
        expect($(el, '[data-action="accept"]')).toBeNull();
        expect($(el, '[data-action="set-aside"]')).toBeNull();
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: Wed, Dec 9, 1:00 PM to 5:00 PM. Its days are in the absence records.');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-5', 'rq-2']);
        expect(sent()).toHaveLength(1);
        // Once the records show it accepted, they speak for it again.
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, status: 'accepted' } : r)) };
        await flush();
        expect($(el, '[data-action="accept"]')).toBeNull();
        await click(el, '[data-filter="status"][data-key="accepted"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-1', 'rq-4']);
    });

    test('LEAVE-11 the first records after an Accepted answer speak for the request, even when they show another status', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await answer(el, sent()[0]);
        expect($(el, '[data-action="accept"]')).toBeNull();
        // Someone moved it back to new meanwhile: the records say new, so it is new here too.
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, status: 'new' } : r)) };
        await flush();
        expect(rows(el).map((r) => r.dataset.id)).toContain('rq-1');
        await choose(el, 'rq-1');
        expect($(el, '[data-action="accept"]')).not.toBeNull();
    });

    test('LEAVE-11 LEAVE-20 Accept on another request while one is still saving says so and sends nothing', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await choose(el, 'rq-2');
        await pickTeacher(panel(el, 'request'), 't-cara');
        await click(el, '[data-action="accept"]');
        expect(accepts(sent)).toHaveLength(1);
        expect(note(el)).toBe('Still saving the last Accept. Press Accept again once it says it is done.');
    });
});

// ---------- duplicates, redos and updates (LEAVE-25 to LEAVE-28) ----------

const ADDED_FRI = '2026-12-04T15:00:00.000Z'; // Fri, Dec 4
const ADDED_SUN = '2026-12-06T15:00:00.000Z';
const EARLIER_TEXT = 'Subject: Time off\nI need Dec 14 to 16 off.';

/**
 * Ana's request from Fri, Dec 4 for Mon Dec 14 to Wed Dec 16 was accepted: its three absences
 * name it. `later` is a newer request from her; `extra` adds fields to the center data.
 */
function changeCenter(later = {}, extra = {}) {
    const data = center();
    data.requests = [
        ...data.requests,
        { id: 'rq-e', teacherId: 't-ana', source: 'paste', reason: 'Planned leave', status: 'accepted', text: EARLIER_TEXT, from: 'ana@center.test',
            startDate: '2026-12-14', endDate: '2026-12-16', start: null, end: null, added: ADDED_FRI, checked: true },
        { id: 'rq-c', teacherId: 't-ana', source: 'paste', reason: 'Planned leave', status: 'new', text: 'Subject: Re: Time off\nCan I make it Dec 15 to 18 instead?',
            from: 'ana@center.test', startDate: '2026-12-15', endDate: '2026-12-18', start: null, end: null, added: ADDED_SUN, ...later }
    ];
    data.absences = [
        ...data.absences,
        { id: 'a-e1', teacherId: 't-ana', date: '2026-12-14', start: null, end: null, reason: 'Planned leave', requestId: 'rq-e' },
        { id: 'a-e2', teacherId: 't-ana', date: '2026-12-15', start: null, end: null, reason: 'Planned leave', requestId: 'rq-e' },
        { id: 'a-e3', teacherId: 't-ana', date: '2026-12-16', start: '09:00', end: '12:00', reason: 'Planned leave', requestId: 'rq-e' }
    ];
    return { ...data, ...extra };
}
const related = (el) => $(el, '[data-note="related"]');
const relatedText = (el) => text(related(el).querySelector('p'));
const relatedButtons = (el) => [...related(el).querySelectorAll('button')].map((b) => [b.dataset.action, text(b), b.className]);
const plan = (el) => $(el, '[data-plan]');
const planText = (el) => [text(plan(el).querySelector('p')), ...[...plan(el).querySelectorAll('li')].map(text)];
const SMALL = 'kv-focus kv-button_small';

describe('LEAVE-25 LEAVE-26 a request that may repeat or change an earlier one says so, and the admin decides', () => {
    test('a likely change names the earlier request; Treat as a change links it, and the link can be undone', async () => {
        const el = render(changeCenter());
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe("This may change Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted).");
        expect(relatedButtons(el)).toEqual([
            ['link', 'Treat as a change', `kv-button ${SMALL}`],
            ['separate', "It's a separate request", `kv-button kv-button_secondary ${SMALL}`]
        ]);
        expect(related(el).getAttribute('role')).toBe('group');
        await click(el, '[data-action="link"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', replacesId: 'rq-e' }, token: expect.stringMatching(/^leave-\d+$/) }]);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Linked as a change to the earlier request. Accept shows what will change before anything is saved.');
        el.data = changeCenter({ replacesId: 'rq-e' });
        await flush();
        expect(relatedText(el)).toBe("This changes Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted). Accept shows what will change before anything is saved.");
        expect(relatedButtons(el).map((b) => b[1])).toEqual(["It's a separate request"]);
        await click(el, '[data-action="unlink"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', replacesId: null, separate: true }, token: expect.stringMatching(/^leave-\d+$/) });
        await answer(el, sent()[1], false, 'Record locked.');
        expect(text($(el, '.note span'))).toBe('Not saved: Record locked.');
        await click(el, '[data-action="unlink"]');
        await answer(el, sent()[2]);
        expect(text($(el, '.note span'))).toBe("Kept as a separate request. Accept records only this request's days.");
        el.data = changeCenter({ separate: true });
        await flush();
        expect(related(el)).toBeNull();
    });

    test('the same message again is a likely duplicate: set aside, never deleted, or kept as its own', async () => {
        const copy = { id: 'rq-c', text: `From: ana@center.test\n${EARLIER_TEXT}\n\n`, startDate: '2026-12-14', endDate: '2026-12-16' };
        const el = render(changeCenter(copy));
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe('This looks like the same message as the request added Fri, Dec 4.');
        expect(relatedButtons(el).map((b) => b[1])).toEqual(['Set aside as a duplicate', 'Keep both']);
        await click(el, '[data-action="separate"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', separate: true }, token: expect.stringMatching(/^leave-\d+$/) }]);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe('Kept as a request of its own.');
        await click(el, '[data-action="duplicate"]');
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'request', record: { id: 'rq-c', status: 'setAside' }, token: expect.stringMatching(/^leave-\d+$/) });
        expect(sent().some((c) => c.type === 'removeRecord')).toBe(false);
        await answer(el, sent()[1]);
        expect(text($(el, '.note span'))).toBe('Set aside as a duplicate. Find it under Set aside.');
    });

    test('SHOW-134 Set aside as a duplicate never asks: the reason changed has saved itself first', async () => {
        const el = render(changeCenter({ text: EARLIER_TEXT }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Sick');
        await click(el, '[data-action="duplicate"]');
        expect(sent().map((c) => c.record)).toEqual([expect.objectContaining({ id: 'rq-c', reason: 'Sick' }), { id: 'rq-c', status: 'setAside' }]);
        expect($(el, '.note')).toBeNull();
    });

    test('a request with no teacher matched is compared once the admin chooses the teacher', async () => {
        const el = render(changeCenter({ teacherId: null, from: 'someone@else.test' }));
        await choose(el, 'rq-c');
        expect(related(el)).toBeNull();
        await pickTeacher(panel(el, 'request'), 't-ana');
        expect(relatedText(el)).toBe("This may change Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted).");
    });

    test('no note on a set aside, accepted or replaced request, or one with nothing related', async () => {
        const el = render(changeCenter({ status: 'setAside' }));
        await click(el, '[data-filter="status"][data-key="setAside"]');
        await choose(el, 'rq-c');
        expect(related(el)).toBeNull();
        await click(el, '[data-filter="status"][data-key="accepted"]');
        await choose(el, 'rq-e');
        expect(related(el)).toBeNull();
        el.data = changeCenter({ startDate: '2027-01-20', endDate: null, text: 'Out Jan 20' });
        await click(el, '[data-filter="status"][data-key="new"]');
        await choose(el, 'rq-c');
        expect(related(el)).toBeNull();
    });

    test('the day added is in the center\'s time zone; without one, or a day Kvell can\'t read, it says "earlier request"', async () => {
        // 03:00 on Dec 5 by the clock is still Fri, Dec 4 in New York.
        const late = changeCenter();
        late.center = { ...late.center, timeZone: 'America/New_York' };
        late.requests = late.requests.map((r) => (r.id === 'rq-e' ? { ...r, added: '2026-12-05T03:00:00.000Z' } : r));
        const el = render(late);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toContain('request from Fri, Dec 4 (');
        const withEarlier = (fields, timeZone) => {
            const data = changeCenter();
            data.center = { ...data.center, timeZone };
            data.requests = data.requests.map((r) => (r.id === 'rq-e' ? { ...r, ...fields } : r));
            return data;
        };
        el.data = withEarlier({ added: '2026-12-04' }, 'Not/AZone');
        await flush();
        expect(relatedText(el)).toContain('request from Fri, Dec 4 (');
        el.data = withEarlier({ added: ADDED_FRI }, 'Not/AZone');
        await flush();
        expect(relatedText(el)).toContain('request from Fri, Dec 4 (');
        el.data = withEarlier({ added: '2026-00-00T00:00', status: 'Pending' });
        await flush();
        expect(relatedText(el)).toBe("This may change Ana Example's earlier request (Mon, Dec 14 to Wed, Dec 16, new).");
        el.data = withEarlier({ added: '' });
        await flush();
        expect(relatedText(el)).toBe("This may change Ana Example's earlier request (Mon, Dec 14 to Wed, Dec 16, accepted).");
        // A duplicate of a request with no day added (one made before Kvell kept it, say).
        const data = withEarlier({ added: undefined });
        data.requests = data.requests.map((r) => (r.id === 'rq-c' ? { ...r, text: EARLIER_TEXT } : r));
        el.data = data;
        await flush();
        expect(relatedText(el)).toBe('This looks like the same message as an earlier request.');
    });
});

describe('LEAVE-27 accepting a change shows what will happen and waits for a yes', () => {
    test('days to record, the earlier absences no longer covered, and the earlier request marked replaced; nothing until the yes', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        expect(sent()).toEqual([]);
        expect(planText(el)).toEqual([
            "Accepting this changes Ana Example's earlier request. It will:",
            'Record 3 days: Wed, Dec 16 to Fri, Dec 18 (1 day already recorded).',
            'Remove the absence records from the earlier request that the new dates no longer cover: Mon, Dec 14; Wed, Dec 16 (9:00 AM to 12:00 PM).',
            'Mark the earlier request (Mon, Dec 14 to Wed, Dec 16) as replaced.'
        ]);
        expect([plan(el).getAttribute('role'), plan(el).getAttribute('aria-label')]).toEqual(['group', 'What will happen']);
        expect(el.shadowRoot.activeElement).toBe(plan(el));
        // While it asks, the usual buttons and the note about an earlier request make way for it.
        expect([$(el, '[data-action="accept"]'), related(el)]).toEqual([null, null]);
        await click(el, '[data-action="keep-plan"]');
        expect(sent()).toEqual([]);
        expect(plan(el)).toBeNull();
        expect(text($(el, '.note span'))).toBe('Nothing was changed.');
        await click(el, '[data-action="accept"]');
        expect(text($(el, '[data-action="confirm-plan"]'))).toBe('Accept and update');
        await click(el, '[data-action="confirm-plan"]');
        const absence = (date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date, start: null, end: null, reason: 'Planned leave', requestId: 'rq-c' } });
        expect(sent()).toEqual([{ type: 'saveRecords', token: expect.stringMatching(/^accept-\d+$/), changes: [
            { type: 'removeRecord', kind: 'absence', id: 'a-e1' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e3' },
            absence('2026-12-16'), absence('2026-12-17'), absence('2026-12-18'),
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-e', status: 'replaced' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-c', teacherId: 't-ana', reason: 'Planned leave', startDate: '2026-12-15', endDate: '2026-12-18', start: null, end: null, status: 'accepted', checked: true } }
        ] }]);
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe(
            'Accepted. Recorded for Ana Example on 3 days (Wed, Dec 16 to Fri, Dec 18); 1 day already recorded; removed 2 days from the earlier request. The earlier request is marked replaced.'
        );
    });

    test('if the records change before the yes, the new outcome is shown instead of saving; a change here closes it', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        const moved = changeCenter({ replacesId: 'rq-e' });
        moved.absences.push({ id: 'a-x', teacherId: 't-ana', date: '2026-12-17', start: null, end: null, reason: 'Sick' });
        el.data = moved;
        await flush();
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()).toEqual([]);
        expect(text($(el, '.note span'))).toBe('The records changed since this was shown. Check what will happen now.');
        expect(planText(el)[1]).toBe('Record 2 days: Wed, Dec 16 to Fri, Dec 18 (2 days already recorded).');
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()).toHaveLength(1);
        // A change to a field closes what was shown: it depended on the old dates.
        const el2 = render(changeCenter({ replacesId: 'rq-e' }));
        await choose(el2, 'rq-c');
        await click(el2, '[data-action="accept"]');
        await setField(panel(el2, 'request'), '[data-field="endDate"]', '2026-12-17');
        expect(plan(el2)).toBeNull();
        expect($(el2, '[data-action="accept"]')).not.toBeNull();
    });

    test('a refusal arriving with new records closes what was shown and says why', async () => {
        const el = render(changeCenter({ replacesId: 'rq-e' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        await click(el, '[data-action="accept"]');
        const clash = changeCenter({ replacesId: 'rq-e' });
        clash.absences.push({ id: 'a-y', teacherId: 't-ana', date: '2026-12-18', start: '09:00', end: '10:00', reason: 'Sick' });
        el.data = clash;
        await flush();
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()).toEqual([]);
        expect(plan(el)).toBeNull();
        expect(problems(el, '[data-panel="request"]')).toEqual([
            'Fri, Dec 18: part of this is already recorded (Ana Example, 9:00 AM to 10:00 AM). Change or remove that row in the absence records first, or change the times here.'
        ]);
    });

    test('an earlier request not in the records held is said so, and Accept is refused in words', async () => {
        const el = render(changeCenter({ replacesId: 'rq-gone' }));
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe('This changes an earlier request that is not in the records held. Accept shows what will change before anything is saved.');
        await click(el, '[data-action="accept"]');
        expect(sent()).toEqual([]);
        expect(problems(el, '[data-panel="request"]')).toEqual([
            "Kvell can't find the earlier request this changes in the records held. Choose It's a separate request to accept this one on its own."
        ]);
    });

});

describe('LEAVE-28 a change with no days cancels the earlier request, after asking', () => {
    const cancelling = (fields = {}) => changeCenter({ replacesId: 'rq-e', text: "Subject: Re: Time off\nNever mind, I won't need those days.", startDate: null, endDate: null, ...fields });

    test('Cancel the earlier request in place of Accept: it lists what will be removed and does it on the yes', async () => {
        const el = render(cancelling());
        const sent = saves(el);
        await choose(el, 'rq-c');
        expect($(el, '[data-action="accept"]')).toBeNull();
        await click(el, '[data-action="cancel-earlier"]');
        expect(sent()).toEqual([]);
        expect(planText(el)).toEqual([
            "Cancelling Ana Example's earlier request will:",
            'Remove the absence records from the earlier request that it no longer needs: Mon, Dec 14; Tue, Dec 15; Wed, Dec 16 (9:00 AM to 12:00 PM).',
            'Mark the earlier request (Mon, Dec 14 to Wed, Dec 16) as replaced.'
        ]);
        expect(text($(el, '[data-action="confirm-plan"]'))).toBe('Yes, cancel it');
        await click(el, '[data-action="confirm-plan"]');
        expect(sent()[0].changes).toEqual([
            { type: 'removeRecord', kind: 'absence', id: 'a-e1' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e2' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e3' },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-e', status: 'replaced' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-c', teacherId: 't-ana', reason: 'Planned leave', startDate: null, endDate: null, start: null, end: null, status: 'accepted', checked: true } }
        ]);
        expect(text($(el, '.note span'))).toBe('Saving…');
        await answer(el, sent()[0]);
        expect(text($(el, '.note span'))).toBe("Cancelled Ana Example's earlier request. Removed 3 days (Mon, Dec 14; Tue, Dec 15; Wed, Dec 16 (9:00 AM to 12:00 PM)).");
    });

    test('afterwards the cancellation says what it did, and the earlier request shows as replaced and is not new', async () => {
        const data = cancelling({ status: 'accepted' });
        data.requests = data.requests.map((r) => (r.id === 'rq-e' ? { ...r, status: 'replaced' } : r));
        const el = render(data);
        expect([text($(el, '[role="tab"][data-section="requests"]')), $(el, '[role="tab"][data-section="requests"]').getAttribute('aria-label')]).toEqual(['Requests3', 'Requests, 3 new']);
        await click(el, '[data-filter="status"][data-key="accepted"]');
        await choose(el, 'rq-c');
        expect(text($(el, '[data-note="accepted"]'))).toBe('Accepted: it cancelled the earlier request.');
        await click(el, '[data-filter="status"][data-key="replaced"]');
        expect(rows(el).map((r) => r.dataset.id)).toEqual(['rq-e']);
        await choose(el, 'rq-e');
        expect(text($(el, '.kv-panel-head'))).toContain('Replaced');
        expect(text($(el, '[data-note="replaced"]'))).toBe('Replaced by a later request (a cancellation). Nothing more to do here.');
        expect([$(el, '[data-action="accept"]'), $(el, 'fieldset'), related(el)]).toEqual([null, null, null]);
        // Replaced by a change with dates; or by one not held.
        el.data = changeCenter({ replacesId: 'rq-e', status: 'accepted' });
        el.data = { ...el.data, requests: el.data.requests.map((r) => (r.id === 'rq-e' ? { ...r, status: 'replaced' } : r)) };
        await flush();
        expect(text($(el, '[data-note="replaced"]'))).toBe('Replaced by a later request (Tue, Dec 15 to Fri, Dec 18). Nothing more to do here.');
        el.data = { ...el.data, requests: el.data.requests.filter((r) => r.id !== 'rq-c') };
        await flush();
        expect(text($(el, '[data-note="replaced"]'))).toBe('Replaced by a later request. Nothing more to do here.');
    });

    test('a cancellation not yet linked is suggested as a change to the earlier request', async () => {
        const el = render(cancelling({ replacesId: undefined }));
        await choose(el, 'rq-c');
        expect(relatedText(el)).toBe("This may change Ana Example's request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted).");
        expect($(el, '[data-action="cancel-earlier"]')).toBeNull();
    });

    test('LEAVE-11 while another Accept is saving, Cancel the earlier request says so and sends nothing', async () => {
        const el = render(cancelling());
        const sent = saves(el);
        await choose(el, 'rq-1');
        await click(el, '[data-action="accept"]');
        await choose(el, 'rq-c');
        await click(el, '[data-action="cancel-earlier"]');
        expect(sent()).toHaveLength(1);
        expect(text($(el, '.note span'))).toBe('Still saving the last Accept. Press Accept again once it says it is done.');
    });
});
