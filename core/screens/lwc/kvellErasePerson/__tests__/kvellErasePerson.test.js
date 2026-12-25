// "Erase this person" (D282, D291). Every name here is invented.
import KvellErasePerson, { inTheWay, nameLeft, sameName, namesEqual, placesLine, placesHolding, MAY_REMAIN, isInactive, erasedLine } from 'c/kvellErasePerson';
import { NOBODY_YET } from 'c/kvellPersonDesk';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
// Erin Leftwood left: inactive, nothing planned from today on.
const ERIN = { id: 't-erin', name: 'Erin Leftwood', role: 'assistant', active: false };
const center = (more = {}) => {
    const data = smallCenter();
    return { ...data, teachers: [...data.teachers, ERIN], requests: [], meetings: [], dayChanges: [], canErase: true, ...more };
};
let sent;
const render = (props = {}) => {
    const el = mount('c-kvell-erase-person', KvellErasePerson, { data: center(), teacherId: 't-erin', today: MONDAY, ...props });
    sent = [];
    el.addEventListener('erase', (e) => sent.push(e.detail.change));
    return el;
};
const type = async (el, text) => {
    const field = $(el, '[data-field="erase-name"]');
    field.value = text;
    field.dispatchEvent(new CustomEvent('input'));
    await flush();
};
const open = async (el) => {
    $(el, '[data-action="erase"]').click();
    await flush();
};

afterEach(() => {
    clearPage();
});

describe('TEACH-668 what stands in the way of erasing, in the door\'s words', () => {
    test('TEACH-668 HIST-25 inactive as the door means it: Active off, or inactive from a day on or before today', () => {
        expect(isInactive({ id: 'x', active: false }, MONDAY)).toBe(true);
        expect(isInactive({ id: 'x', active: true, inactiveFrom: MONDAY }, MONDAY)).toBe(true);
        expect(isInactive({ id: 'x', active: true, inactiveFrom: '2026-12-01' }, MONDAY)).toBe(true);
        expect(isInactive({ id: 'x', active: true, inactiveFrom: '2026-12-08' }, MONDAY)).toBe(false);
        expect(isInactive({ id: 'x' }, MONDAY)).toBe(false);
    });

    test('TEACH-668 HIST-25 someone still active is told to be made inactive first, and nothing is offered', () => {
        const el = render({ teacherId: 't-dov', data: center({ usualBlocks: [] }) });
        expect($$(el, '[data-in-the-way]').map((p) => p.textContent)).toEqual(['Dov Test is still active. Make them inactive first.']);
        expect($(el, '[data-action="erase"]')).toBeNull();
    });

    test('TEACH-668 HIST-25 an "inactive from" day still to come counts as active; one passed does not', () => {
        const data = smallCenter();
        expect(inTheWay({ ...data, usualBlocks: [] }, { id: 'x', name: 'Fay Later', active: true, inactiveFrom: '2026-12-08' }, MONDAY)).toEqual(['Fay Later is still active. Make them inactive first.']);
        expect(inTheWay({ ...data, usualBlocks: [] }, { id: 'x', name: 'Fay Later', active: true, inactiveFrom: MONDAY }, MONDAY)).toEqual([]);
    });

    test('TEACH-668 HIST-25 what is planned from today on, each kind counted, in the door\'s order', () => {
        const data = center({
            covers: [
                { id: 'c1', teacherId: 't-erin', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-ana', roomId: 'r-tod', date: '2026-12-08', start: '09:00', end: '10:00', standsInFor: 't-erin' },
                { id: 'c-old', teacherId: 't-erin', roomId: 'r-tod', date: '2026-12-04', start: '09:00', end: '10:00' }
            ],
            usualBlocks: [
                { id: 'ub-ended', teacherId: 't-erin', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00', effectiveUntil: '2026-12-06' },
                { id: 'ub-on', teacherId: 't-erin', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '12:00', effectiveUntil: MONDAY }
            ],
            requests: [{ id: 'q1', teacherId: 't-erin', status: 'new' }, { id: 'q2', teacherId: 't-erin', status: 'accepted' }],
            meetings: [{ id: 'm1', teacherId: 't-erin', weekday: 3, start: '13:00', end: '14:00' }],
            dayChanges: [{ id: 'd1', teacherId: 't-erin', date: '2026-12-09' }, { id: 'd2', teacherId: 't-erin', date: '2026-12-10' }]
        });
        const el = render({ data });
        expect($$(el, '[data-in-the-way]').map((p) => p.textContent)).toEqual([
            'Erin Leftwood still has 2 covers from today on, a usual schedule block, an open time-off request, a meeting place and 2 one-day changes. Take those off first.'
        ]);
        expect($(el, '[data-action="erase"]')).toBeNull();
        expect(inTheWay(center({ usualBlocks: [{ id: 'u', teacherId: 't-erin', weekday: 1 }] }), ERIN, MONDAY)).toEqual(['Erin Leftwood still has a usual schedule block. Take those off first.']);
    });

    test('TEACH-668 TEACH-670 for someone erased it shows nothing at all (the card says it in its own line)', () => {
        const el = render({ data: center({ teachers: [...smallCenter().teachers, { id: 't-erin', name: 'Former teacher', active: false, erased: true }] }) });
        expect($(el, '[data-erased]')).toBeNull();
        expect($(el, '[data-action="erase"]')).toBeNull();
        expect($(el, '[data-in-the-way]')).toBeNull();
        expect($(el, '[data-erase-status]').textContent).toBe('');
    });
});

describe('TEACH-669 the warning, the name typed, and one erasure sent', () => {
    test('TEACH-669 the warning says what goes, what stays, what Kvell can\'t reach, that it can\'t be undone, and the hours first', async () => {
        const el = render();
        await open(el);
        const ask = $(el, '.kv-ask');
        expect(ask.getAttribute('aria-label')).toBe('Erase this person');
        expect($(el, '[data-part="goes"]').textContent).toBe("Erasing takes away Erin Leftwood's name, email, mobile and ID number, the reasons for their time out, what they wrote in requests and the messages to them, and their name in the history, messages and notes.");
        expect($(el, '[data-part="stays"]').textContent).toBe('Their schedule, covers and time out dates stay, so past weeks and ratios still add up, shown as "Former teacher".');
        expect($(el, '[data-part="unreached"]').textContent).toBe(
            "Kvell can't reach files and spreadsheets already downloaded, printed pages, or messages already sent. Opening an older Kvell file brings the person back. Kvell also can't reach Salesforce's own backups of your org, or anything Kvell deleted that is still in Salesforce's recycle bin, which keeps it for about 15 days."
        );
        expect($(el, '[data-part="may-remain"]').textContent).toBe(
            'Kvell removes the details it can find; names and numbers written another way, or shared with other people, may remain, and Kvell tells you what it knows it left.'
        );
        expect($(el, '[data-part="undone"]').textContent).toBe("This can't be undone.");
        expect($(el, '[data-part="hours"]').textContent).toBe('Keep whatever your center must keep for payroll first.');
        expect($(el, '[data-part="name-left"]')).toBeNull();
        expect($(el, '[data-part="places"]')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-field="erase-name"]'));
        expect($(el, '[data-action="erase"]')).toBeNull();
        const payroll = render({ data: center({ center: { ...smallCenter().center, payrollHours: true } }) });
        await open(payroll);
        expect($(payroll, '[data-part="hours"]').textContent).toBe('Download their hours for payroll first if your center must keep them.');
    });

    test('TEACH-669 HIST-30 another teacher here with the same full name is warned of before going on', async () => {
        const data = center({ teachers: [...smallCenter().teachers, ERIN, { id: 't-erin2', name: ' erin   LEFTWOOD', active: true }] });
        const el = render({ data });
        await open(el);
        expect($(el, '[data-part="name-left"]').textContent).toBe("Another teacher here has the same name, so it will be left in other people's messages and notes.");
        expect($(el, '[data-part="name-left"]').className).toBe('kv-warning');
    });

    test('TEACH-669 HIST-30 a room, program or age group here with the same name is warned of, in one sentence with another teacher', async () => {
        const base = smallCenter();
        const room = { ...base.rooms[0], name: 'erin  leftwood' };
        const el = render({ data: center({ rooms: [room, ...base.rooms.slice(1)] }) });
        await open(el);
        expect($(el, '[data-part="name-left"]').textContent).toBe("A room here has the same name, so it will be left in other people's messages and notes.");
        expect(nameLeft(center({ programs: [{ id: 'p', name: 'Erin Leftwood' }] }), ERIN)).toBe("A program here has the same name, so it will be left in other people's messages and notes.");
        expect(nameLeft(center({ ageGroups: [{ id: 'g', name: 'Erin Leftwood' }] }), ERIN)).toBe("An age group here has the same name, so it will be left in other people's messages and notes.");
        const all = center({
            teachers: [...base.teachers, ERIN, { id: 't-erin2', name: 'Erin Leftwood' }],
            rooms: [room],
            programs: [{ id: 'p', name: 'Erin Leftwood' }],
            ageGroups: [{ id: 'g', name: 'ERIN LEFTWOOD' }]
        });
        expect(nameLeft(all, ERIN)).toBe("Another teacher, a room, a program and an age group here have the same name, so it will be left in other people's messages and notes.");
        expect(nameLeft(center({ rooms: [{ id: 'r', name: 'Erin Leftwood Room' }] }), ERIN)).toBe('');
    });

    test('TEACH-669 HIST-30 "the same name" is the door\'s: whole name, letter case and spaces ignored, straight and curly apostrophes alike', () => {
        expect(namesEqual("Erin O'Leftwood", ' erin   o\u2019LEFTWOOD ')).toBe(true);
        expect(namesEqual("Erin O\u2018Leftwood", "Erin O'Leftwood")).toBe(true);
        expect(namesEqual('Erin Leftwood', 'Erin\nLeftwood')).toBe(true);
        for (const other of ['Erin Leftwoods', 'Merin Leftwood', 'Mary-Erin Leftwood', 'Erin Leftwood-Lee', "O'Erin Leftwood", 'Erin Leftwood Room', 'Erin', '']) {
            expect(namesEqual('Erin Leftwood', other)).toBe(false);
        }
        // The warning's own test: another teacher whose name differs only by the kind of apostrophe has the same name.
        const kim = { id: 't-kim', name: "Kim O'Day", active: false };
        const data = center({ teachers: [...smallCenter().teachers, kim, { id: 't-kim2', name: 'kim o\u2019day' }] });
        expect(nameLeft(data, kim)).toBe("Another teacher here has the same name, so it will be left in other people's messages and notes.");
        expect(nameLeft(center({ rooms: [{ id: 'r', name: 'Kim O\u2019Day' }] }), kim)).toBe("A room here has the same name, so it will be left in other people's messages and notes.");
    });

    test('TEACH-669 HIST-34 a room, program or age group whose name holds theirs is named before going on, as the answer names it', async () => {
        const base = smallCenter();
        const data = center({
            rooms: [...base.rooms, { id: 'r-erin', name: 'Erin Leftwood Room' }, { id: 'r-mary', name: 'Mary-Erin Leftwood Room' }],
            programs: [{ id: 'p-story', name: 'Story Hour with erin  leftwood' }]
        });
        const el = render({ data });
        await open(el);
        expect($(el, '[data-part="places"]').textContent).toBe(
            'Their name is in the room Erin Leftwood Room and the special program Story Hour with erin  leftwood, so it will stay there until you rename them in Rooms and Calendar. Messages and history that mention them keep the old names.'
        );
        expect($(el, '[data-part="places"]').className).toBe('kv-warning');
        expect($(el, '[data-part="name-left"]')).toBeNull();
        // One place: "it"; an age group is renamed in Rooms; the center's own words.
        expect(placesLine(center({ rooms: [{ id: 'r', name: "Erin Leftwood\u2019s Room" }] }), ERIN)).toBe(
            "Their name is in the room Erin Leftwood\u2019s Room, so it will stay there until you rename it in Rooms. Messages and history that mention it keep the old name."
        );
        const words = { room: 'class', rooms: 'classes', program: 'event', ageGroup: 'level' };
        expect(placesLine(center({ words, rooms: [], ageGroups: [{ id: 'g', name: 'Erin Leftwood Level' }], programs: [{ id: 'p', name: 'Erin Leftwood Gym' }] }), ERIN)).toBe(
            'Their name is in the event Erin Leftwood Gym and the level Erin Leftwood Level, so it will stay there until you rename them in Classes and Calendar. Messages and history that mention them keep the old names.'
        );
        // Three named, in order (rooms, programs, age groups), then how many more.
        const many = center({
            rooms: [{ id: 'a', name: 'Erin Leftwood A' }, { id: 'b', name: 'Erin Leftwood B' }],
            programs: [{ id: 'p', name: 'Erin Leftwood P' }],
            ageGroups: [{ id: 'g', name: 'Erin Leftwood G' }, { id: 'h', name: 'Erin Leftwood H' }]
        });
        expect(placesHolding(many, ERIN).map((p) => p.name)).toEqual(['Erin Leftwood A', 'Erin Leftwood B', 'Erin Leftwood P', 'Erin Leftwood G', 'Erin Leftwood H']);
        expect(placesLine(many, ERIN)).toBe(
            'Their name is in the room Erin Leftwood A, the room Erin Leftwood B, the special program Erin Leftwood P and 2 more, so it will stay there until you rename them in Rooms and Calendar. Messages and history that mention them keep the old names.'
        );
        // A name the door won't look for (one word, or the same as another's) is said apart, never as held.
        expect(placesLine(center({ rooms: [{ id: 'r', name: 'Erin Room' }] }), { ...ERIN, name: 'Erin' })).toBe('');
        expect(placesLine(center({ rooms: [{ id: 'r', name: 'Erin Leftwood' }, { id: 's', name: 'Erin Leftwood Room' }] }), ERIN)).toBe('');
        expect(placesLine(center(), ERIN)).toBe('');
        expect(MAY_REMAIN).toBe('Kvell removes the details it can find; names and numbers written another way, or shared with other people, may remain, and Kvell tells you what it knows it left.');
    });

    test('TEACH-669 HIST-30 a name of one word is warned of in its own sentence', async () => {
        const one = { id: 't-erin', name: 'Erin', active: false };
        const el = render({ data: center({ teachers: [...smallCenter().teachers, one] }) });
        await open(el);
        expect($(el, '[data-part="name-left"]').textContent).toBe("This name is one word, so it will be left in other people's messages and notes.");
        expect(nameLeft(center(), ERIN)).toBe('');
    });

    test('TEACH-669 the button stays unavailable until the name typed matches, ignoring letter case and extra spaces', async () => {
        const el = render();
        await open(el);
        const yes = $(el, '[data-action="erase-yes"]');
        expect(yes.textContent).toBe("Erase Erin Leftwood's details");
        expect(yes.disabled).toBe(true);
        await type(el, 'Erin Leftwoo');
        expect(yes.disabled).toBe(true);
        yes.click();
        expect(sent).toEqual([]);
        await type(el, '  erin   LEFTWOOD ');
        expect(yes.disabled).toBe(false);
        expect(sameName('Ana Examples', 'Ana Example')).toBe(false);
    });

    test('TEACH-669 HIST-25 pressed twice it is sent once, with a token, saying "Erasing…"; only its own answer settles it', async () => {
        const el = render();
        await open(el);
        await type(el, 'erin leftwood');
        const yes = $(el, '[data-action="erase-yes"]');
        yes.click();
        yes.click();
        $(el, '[data-field="erase-name"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await flush();
        expect(sent).toEqual([{ type: 'erase', teacherId: 't-erin', name: 'erin leftwood', token: expect.stringMatching(/^erase-\d+$/) }]);
        expect($(el, '[data-erase-status]').textContent).toBe('Erasing…');
        expect(yes.disabled).toBe(true);
        expect($(el, '[data-action="erase-keep"]').disabled).toBe(true);
        el.saved = { token: 'another', ok: true, said: 'Changed Ana Example.' };
        await flush();
        expect($(el, '[data-erase-status]').textContent).toBe('Erasing…');
        el.saved = { token: sent[0].token, ok: true, error: null, said: "Erased a person's details." };
        await flush();
        // TEACH-670: done, the card's own line says so; this says nothing more.
        expect($(el, '[data-erase-status]').textContent).toBe('');
        expect($(el, '.kv-ask')).toBeNull();
    });

    test('TEACH-669 a refusal is said in the door\'s words, and leaves the question as it was to try again', async () => {
        const el = render();
        await open(el);
        await type(el, 'Erin Leftwood');
        $(el, '[data-action="erase-yes"]').click();
        el.saved = { token: sent[0].token, ok: false, error: 'Erin Leftwood still has a cover from today on. Take those off first. Nothing was erased.', said: null };
        await flush();
        expect($(el, '[data-erase-status]').textContent).toBe('Erin Leftwood still has a cover from today on. Take those off first. Nothing was erased.');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-erase-status]'));
        expect($(el, '[data-erase-status]').getAttribute('tabindex')).toBe('-1');
        expect($(el, '.kv-ask')).not.toBeNull();
        expect($(el, '[data-action="erase-yes"]').disabled).toBe(false);
    });

    test('TEACH-669 Keep and Escape send nothing and bring "Erase this person" back, focused', async () => {
        const el = render();
        for (const keep of [() => $(el, '[data-action="erase-keep"]').click(), () => $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))]) {
            await open(el);
            expect($(el, '[data-action="erase"]')).toBeNull();
            await type(el, 'Erin Leftwood');
            keep();
            await flush();
            expect($(el, '.kv-ask')).toBeNull();
            expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="erase"]'));
        }
        expect(sent).toEqual([]);
    });
});

describe('DATA-82 someone with a job in another department too', () => {
    const departments = { here: 'early', all: [{ id: 'early', name: 'Early childhood' }, { id: 'camp', name: 'Camp' }, { id: 'fit', name: 'Fitness' }] };
    const job = (id, location) => ({ id, location, by: 'Dana Example', at: '2026-12-01T15:00:00.000Z', number: '' });
    const TWO = [job('t-erin', 'early'), job('c-erin', 'camp')];
    const held = (more) => ({ ...NOBODY_YET, job: 't-erin', ...more });
    /** The question open for whoever opens several departments, and what it asked for. */
    async function asked(props = {}) {
        const el = render({ data: center({ departments }), person: NOBODY_YET, ...props });
        const work = [];
        el.addEventListener('personwork', (e) => work.push(e.detail));
        expect(work).toEqual([]);
        await open(el);
        return { el, work };
    }
    const yes = (el) => $(el, '[data-action="erase-yes"]');
    const elsewhere = (el) => $(el, '[data-part="elsewhere"]')?.textContent ?? null;
    const give = async (el, person) => {
        el.person = person;
        await flush();
    };

    test('TEACH-669 DATA-82 their jobs are asked for as the question opens, nothing can be erased until they are read, the warning names the others, and every job shown is sent', async () => {
        const { el, work } = await asked();
        expect(work).toEqual([{ do: 'jobs', job: 't-erin' }]);
        await type(el, 'Erin Leftwood');
        expect([yes(el).disabled, $(el, '[data-part="loading"]').textContent, elsewhere(el)]).toEqual([true, 'Loading…', null]);
        await give(el, held({ job: 't-ana', jobs: TWO })); // another card's
        expect([yes(el).disabled, elsewhere(el)]).toEqual([true, null]);
        await give(el, held({ jobs: TWO }));
        expect([yes(el).disabled, $(el, '[data-part="loading"]'), elsewhere(el)]).toEqual([false, null, 'They also work in Camp. Erasing takes their details away there too.']);
        yes(el).click();
        expect(sent).toEqual([{ type: 'erase', teacherId: 't-erin', name: 'Erin Leftwood', token: expect.any(String), jobs: ['t-erin', 'c-erin'] }]);
    });

    test('TEACH-669 DATA-82 with three, both others are named', async () => {
        const { el } = await asked({ person: held({ jobs: [...TWO, job('f-erin', 'fit')] }) });
        expect(elsewhere(el)).toBe('They also work in Camp and Fitness. Erasing takes their details away there too.');
        // On People and access nothing says which department they were found in, so every one is named.
        const nowhere = { data: center({ departments: { ...departments, here: '' } }) };
        const { el: found } = await asked({ ...nowhere, person: held({ jobs: TWO }) });
        expect(elsewhere(found)).toBe('They work in Early childhood and Camp. Erasing takes their details away in both.');
        await give(found, held({ jobs: [...TWO, job('f-erin', 'fit')] }));
        expect(elsewhere(found)).toBe('They work in Early childhood, Camp and Fitness. Erasing takes their details away in all of them.');
    });

    test('TEACH-669 DATA-82 where the door gives none, nothing is said and none are sent, whoever it is', async () => {
        const { el } = await asked({ person: held({ jobs: [] }) });
        await type(el, 'Erin Leftwood');
        expect([yes(el).disabled, elsewhere(el)]).toEqual([false, null]);
        yes(el).click();
        expect(sent[0]).not.toHaveProperty('jobs');
    });

    test('TEACH-669 whoever opens one department has nothing asked for, waited for or said', async () => {
        const { el, work } = await asked({ data: center() });
        await type(el, 'Erin Leftwood');
        expect([work, yes(el).disabled, $(el, '[data-part="loading"]'), elsewhere(el)]).toEqual([[], false, null, null]);
        expect($(el, '.kv-ask .kv-status').matches(':empty')).toBe(true); // so it takes no space, and the question looks as it did
    });

    test('TEACH-669 DATA-82 after any refusal, and with new records, they are asked for again, and nothing can be erased until they are read', async () => {
        const { el, work } = await asked({ person: held({ jobs: TWO }) });
        await type(el, 'Erin Leftwood');
        yes(el).click();
        el.data = center({ departments }); // read again before the answer is given
        expect(work).toHaveLength(1);
        el.saved = { token: sent[0].token, ok: false, error: "This person's details can't be erased yet. Nothing was erased." };
        expect(work).toHaveLength(2);
        await give(el, held({ jobs: TWO, reading: true }));
        expect([yes(el).disabled, elsewhere(el)]).toEqual([true, null]);
        await give(el, held({ jobs: [] }));
        expect([yes(el).disabled, elsewhere(el)]).toEqual([false, null]);
        el.data = center({ departments });
        expect(work).toHaveLength(3);
    });

    test('TEACH-669 when they can\'t be read it says why, erases nothing, and opening the question again asks again', async () => {
        const { el, work } = await asked();
        await give(el, held({ jobs: null, error: 'No answer.' }));
        await type(el, 'Erin Leftwood');
        expect([yes(el).disabled, $(el, '[data-part="unread"]').textContent, $(el, '[data-part="loading"]')]).toEqual([true, 'No answer.', null]);
        $(el, '[data-action="erase-keep"]').click();
        await flush();
        await open(el);
        expect(work).toHaveLength(2);
    });
});

describe('TEACH-670 the line once erased', () => {
    test('TEACH-670 HIST-30 "This person\'s details were erased.", with only what more the door\'s answer says', () => {
        expect(erasedLine("Erased a person's details.")).toBe("This person's details were erased.");
        expect(erasedLine(undefined)).toBe("This person's details were erased.");
        expect(erasedLine("Erased a person's details. Their name was left in messages, notes and history lines: another teacher here had the same name.")).toBe(
            "This person's details were erased. Their name was left in messages, notes and history lines: another teacher here had the same name."
        );
    });
});
