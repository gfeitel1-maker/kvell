import { createElement } from 'lwc';
import { frameHeard } from 'c/kvellAutosave';
import KvellSchoolYear, { programFacts } from 'c/kvellSchoolYear';
import { programRecord } from 'c/kvellCalendarRules';
import KvellApp from 'c/kvellApp';
import { programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';
import { flushTask as flush, tokenedSaves, resetPage } from 'kvell-test/testSupport';
import { typeInto, errorsOf } from 'kvell-test/fieldDriver';
import { testHost } from 'kvell-test/testHost';

// Special programs on the Calendar (D106): set up once, placed on days, repeating weekly if wanted.
// Every name is invented.

const GYM = { id: 'p-gym', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 };
const CLUB = { id: 'p-club', name: 'After-School Club', active: true, roomId: 'r-pre', place: '', start: '15:30', end: '18:00', ageGroupId: 'pre', childCount: 12, staffNeeded: null };
const GYM_DAYS = { id: 'pd-gym', programId: 'p-gym', date: SATURDAY, repeatUntil: '2026-12-19', skippedDates: [], start: null, end: null };
const CLUB_DAY = { id: 'pd-club', programId: 'p-club', date: MONDAY, repeatUntil: null, skippedDates: [], start: null, end: null };

function center(overrides = {}) {
    const data = programCenter(overrides);
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: data.center.specialDays ?? [] };
    return data;
}

const tokensOf = new WeakMap();
function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-school-year', { is: KvellSchoolYear });
    el.data = data;
    el.today = today;
    tokensOf.set(el, []);
    el.addEventListener('save', (e) => tokensOf.get(el).push(e.detail.change.token));
    document.body.appendChild(el);
    return el;
}

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const day = (el, date) => $(el, `.day[data-date="${date}"]`);
const text = (el, s) => $(el, s)?.textContent;
/**
 * SHOW-134: no Save to press. Asked for by hand (Enter in a box, or the special-day editor's own
 * finish), the change is sent now, as a Save press did.
 */
async function click(el, s) {
    const save = /^\[data-save="(\w+)"\]$/.exec(s);
    // A press: a new one's own button (Add special day, Add special program, Place it), else Enter.
    const press = save && el.shadowRoot.querySelector(save[1] === 'program' ? '[data-action="add-program-now"]' : '[data-action="place-it"]');
    if (save?.[1] === 'special') el.shadowRoot.querySelector('c-kvell-special-day-editor').dispatchEvent(new CustomEvent('finish', { detail: { focus: true, byHand: true } }));
    else if (press) press.click();
    else if (save) el.shadowRoot.querySelector(save[1] === 'program' ? '.program-form' : '.placing').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    else $(el, s).click();
    await flush();
}
// Kvell's time and date fields (U5) are typed into as a person does, then left; a plain control gets `kind` only.
const type = (input, value, kind = 'input') => typeInto(input, value, { native: [kind], settle: flush }); // a timer turn after, as this screen re-renders
/** One step through a list: kept, not finished (SHOW-134). */
const step = (input, value) => type(input, value, 'change');
/** A choice picked in a list and the list left: finished. */
async function choose(input, value) {
    await step(input, value);
    input.dispatchEvent(new CustomEvent('blur'));
    await flush();
}
async function tick(input, checked = true) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    // A choice among radios is finished once focus leaves the group (SHOW-134): picked, then left.
    if (input.type === 'radio') input.closest('fieldset').dispatchEvent(new CustomEvent('focusout'));
    await flush();
}
/** The Calendar with the in-memory door behind it (testHost), each save answered when the test says. */
function hosted(data = center()) {
    const el = render(data);
    return { el, host: testHost(el, data, { late: true }) };
}
/** An answer made by hand, for the odd ones: the records given, then the last save's token. */
async function answer(el, data, ok = true) {
    el.data = data;
    el.saved = { token: tokensOf.get(el).at(-1), ok, error: null };
    await flush();
}
/** Every error shown, those inside Kvell's own time and date fields included. */
const errorsIn = (el, s) => errorsOf($$(el, `${s} .kv-error, ${s} c-kvell-time-field, ${s} c-kvell-date-field`)).filter(Boolean);

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
});

describe('SETUP-82 the Calendar lists the center\'s special programs', () => {
    test('SETUP-82 each row says where, the usual hours, who it is for and its days this school year; an inactive one says so', async () => {
        const el = render(center({ programs: [GYM, CLUB, { ...GYM, id: 'p-old', name: 'Old Camp', active: false }] }));
        await flush();
        expect(text(el, '.programs .kv-title')).toBe('Special programs');
        expect(text(el, '[data-action="add-program"]')).toBe('Add special program');
        const rows = $$(el, '.programs .kv-row').map((r) => [r.dataset.program, r.querySelector('b').textContent, ...[...r.querySelectorAll('.kv-row-what span')].map((s) => s.textContent), r.querySelector('.kv-tag')?.textContent ?? null]);
        expect(rows).toEqual([
            ['p-club', 'After-School Club', 'Pre-K · 3:30 PM to 6:00 PM · Pre-K, 12 children', '1 day this school year, the next is today', null],
            ['p-gym', 'Saturday Family Gym', 'Gym · 9:00 AM to 12:00 PM · needs 2', '2 days this school year, next Sat, Dec 12', null],
            ['p-old', 'Old Camp', 'Gym · 9:00 AM to 12:00 PM · needs 2', 'No days this school year', 'Inactive']
        ]);
        // Nothing is chosen until the admin chooses one (D102).
        expect($$(el, '.programs .kv-selected')).toEqual([]);
        expect($(el, 'aside .program-form')).toBeNull();
    });

    test('SETUP-82 with none, it says so and how to start, in the center\'s words', async () => {
        const data = center({ programs: [], programDays: [] });
        data.words = { program: 'event', programs: 'events' };
        const el = render(data);
        await flush();
        expect([text(el, '.programs .kv-title'), text(el, '.programs .kv-empty'), text(el, '[data-action="add-program"]')]).toEqual([
            'Events',
            'No events yet.',
            'Add event'
        ]);
    });

    test('SETUP-82 SHOW-743 Add special program is the Calendar\'s own tool, first in its side panel, solid whatever the list holds', async () => {
        for (const programs of [[], [GYM, CLUB]]) {
            const el = render(center({ programs, programDays: [] }));
            await flush();
            const card = $(el, '.kv-side > [data-panel="actions"]');
            expect([card === $(el, '.kv-side').firstElementChild, [...card.querySelectorAll('button')].map((b) => [b.dataset.action, b.className])]).toEqual([
                true,
                [['add-program', 'kv-button kv-focus']]
            ]);
            expect($(el, '.programs .kv-list-head button')).toBeNull();
        }
    });
});

describe('SETUP-83 a special program\'s editor', () => {
    test('SETUP-83 a new one has nothing chosen and refuses, in words, what is missing', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-action="add-program"]');
        expect([text(el, '.kv-panel-title'), text(el, '.kv-panel-kind')]).toEqual(['Add special program', 'Not saved yet']);
        expect($$(el, '.program-form input[type="radio"]').filter((r) => r.checked)).toEqual([]);
        expect($(el, '[data-program="active"]')).toBeNull();
        await click(el, '[data-save="program"]');
        expect(sent()).toEqual([]);
        expect(text(el, '.program-form > .kv-error')).toBe('5 things to fix before saving.');
        expect(errorsIn(el, '.program-form').slice(1)).toEqual([
            'Give it a name, such as Saturday Family Gym.',
            'Choose a room or another place.',
            'Enter when it usually starts.',
            'Enter when it usually ends.',
            'Choose an age group or a number of staff.'
        ]);
        // Choosing a room shows the room list, nothing chosen in it; another place shows a box to type in.
        await choose($(el, 'input[name="program-where"][value="room"]'), 'room');
        expect([...$(el, '[data-program="roomId"]').options].map((o) => o.textContent)).toEqual(['Choose a room', 'Toddlers', 'Pre-K']);
        expect($(el, '[data-program="roomId"] option').selected).toBe(true);
        await choose($(el, 'input[name="program-where"][value="place"]'), 'place');
        expect($(el, '[data-program="roomId"]')).toBeNull();
        expect($(el, '[data-program="place"]')).not.toBeNull();
        await choose($(el, 'input[name="program-who"][value="group"]'), 'group');
        expect([$(el, '[data-program="ageGroupId"] option').textContent, $(el, '[data-program="ageGroupId"] option').selected]).toEqual(['Choose an age group', true]);
        expect($(el, '[data-program="childCount"]')).not.toBeNull();
    });
});

describe('SETUP-84 saving a special program', () => {
    test('SETUP-84 it is sent with one way for where and one for who, and counts as saved only when the answer and the records say so', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-action="add-program"]');
        await type($(el, '[data-program="name"]'), ' Story Hour ');
        await choose($(el, 'input[name="program-where"][value="place"]'), 'place');
        await type($(el, '[data-program="place"]'), 'Library');
        await type($(el, 'c-kvell-time-field[data-program="start"]'), '10');
        await type($(el, 'c-kvell-time-field[data-program="end"]'), '11');
        await choose($(el, 'input[name="program-who"][value="staff"]'), 'staff');
        // SHOW-134: nothing could be saved until the last box; finished (Enter), it is made.
        expect(sent()).toEqual([]);
        await type($(el, '[data-program="staffNeeded"]'), '1');
        await click(el, '[data-save="program"]');
        const record = { name: 'Story Hour', active: true, roomId: null, place: 'Library', start: '10:00', end: '11:00', ageGroupId: null, childCount: null, staffNeeded: 1 };
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'program', record }]);
        expect(text(el, '.kv-status')).toBe('Saving…');
        // A refusal keeps everything, Not saved yet, with Try again.
        await answer(el, center(), false);
        expect(text(el, '.kv-status')).toBe('');
        expect($(el, '[data-program="name"]').value).toBe(' Story Hour ');
        // Still not made: its own press, Add special program, tries again.
        expect(text(el, '.program-form .kv-actions')).toBe('Add special programCancelNot saved yet');
        await click(el, '[data-action="add-program-now"]');
        const held = center({ programs: [GYM, CLUB, { id: 'p-new', ...record }] });
        await answer(el, held);
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        // It stays open as itself, ready to be placed on days.
        expect([text(el, '.kv-panel-title'), text(el, '.kv-panel-kind'), text(el, '[data-action="place-day"]')]).toEqual(['Story Hour', 'Special program', 'Place it on a day']);
        expect($(el, '.program-form .kv-actions')).toBeNull();
    });

    test('SETUP-84 a program in a room for an age group; changing one sends its id, Active included', async () => {
        expect(programRecord({ id: 'p-club', name: 'Club', where: 'room', roomId: 'r-pre', place: 'Gym', start: '15:30', end: '18:00', who: 'group', ageGroupId: 'pre', childCount: '12', staffNeeded: '3', active: false })).toEqual({
            id: 'p-club', name: 'Club', active: false, roomId: 'r-pre', place: null, start: '15:30', end: '18:00', ageGroupId: 'pre', childCount: 12, staffNeeded: null
        });
        const { el, host } = hosted();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-club"]');
        expect($(el, 'input[name="program-where"][value="room"]').checked).toBe(true);
        expect($(el, '[data-program="roomId"]').value).toBe('r-pre');
        expect($(el, 'input[name="program-who"][value="group"]').checked).toBe(true);
        // Unticked, it is sent at once (SHOW-134).
        await tick($(el, '[data-program="active"]'), false);
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'program', record: { ...programRecord({ ...CLUB, where: 'room', who: 'group' }), active: false } }]);
        await host.answer();
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        expect(text(el, '.kv-panel-kind')).toBe('Special program, inactive');
    });
});

describe('SHOW-134 a program saves as the admin works', () => {
    test('SHOW-134 a draft that can\'t be saved shows its error tied to its box, sends nothing, and is kept while another program is open', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="name"]'), '');
        await type($(el, '[data-program="name"]'), '', 'change');
        const name = $(el, '[data-program="name"]');
        expect([name.getAttribute('aria-invalid'), $(el, `[id="${name.getAttribute('aria-describedby')}"]`).textContent]).toEqual(['true', 'Give it a name, such as Saturday Family Gym.']);
        expect(text(el, '.program-form .kv-actions')).toBe('CancelNot saved yet');
        await click(el, '[data-program="p-club"]');
        expect(text(el, '.kv-panel-title')).toBe('After-School Club');
        await click(el, '[data-program="p-gym"]');
        expect([$(el, '[data-program="name"]').value, text(el, '.program-form .kv-actions')]).toEqual(['', 'CancelNot saved yet']);
        expect(sent()).toEqual([]);
        // Leaving the Calendar and coming back: still there, nothing sent.
        document.body.removeChild(el);
        const back = render();
        const sentBack = tokenedSaves(back);
        await click(back, '[data-program="p-gym"]');
        expect([$(back, '[data-program="name"]').value, text(back, '.program-form .kv-actions'), sentBack()]).toEqual(['', 'CancelNot saved yet', []]);
        await click(back, '[data-action="cancel-program"]');
        expect($(back, '[data-program="name"]').value).toBe('Saturday Family Gym');
    });

    test('SHOW-134 a placing that can\'t be saved is kept when it is closed, and comes back when the same day places again', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-19"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        expect(errorsIn(el, '.placing')).toEqual(['One thing to fix before saving.', 'Saturday Family Gym is already on Sat, Dec 19, 2026.']);
        expect(text(el, '.placing .kv-actions')).toBe('Place itCancelNot saved yet');
        await click(el, '[data-action="close-placing"]');
        expect($(el, '.placing')).toBeNull();
        await click(el, '[data-action="place-program"]');
        expect([$(el, '[data-place="programId"]').value, errorsIn(el, '.placing').length]).toEqual(['p-gym', 2]);
        await click(el, '[data-action="cancel-placing"]');
        expect($(el, '.placing')).toBeNull();
        await click(el, '[data-action="place-program"]');
        expect($(el, '[data-place="programId"]').value).toBe('');
        expect(sent()).toEqual([]);
    });

    test('SHOW-134 a change is sent once finished, and Undo (the records arriving as they were) puts the form back', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym');
        expect(sent()).toEqual([]);
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        expect(sent()[0].record).toMatchObject({ id: 'p-gym', place: 'Big gym' });
        await answer(el, center({ programs: [{ ...GYM, place: 'Big gym' }, CLUB] }));
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        // Undo in the frame: the records come back as they were, and the box follows them.
        el.data = center();
        await flush();
        expect($(el, '[data-program="place"]').value).toBe('Gym');
        expect(sent()).toHaveLength(1);
    });
});

describe('SHOW-134 a refused program or placing, opened again, waits for the admin', () => {
    test('SHOW-134 a program refused and left comes back refused: nothing sent until Try again', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        expect(sent()).toHaveLength(1);
        await answer(el, center(), false);
        await click(el, '[data-program="p-club"]');
        await click(el, '[data-program="p-gym"]');
        expect([$(el, '[data-program="place"]').value, sent().length]).toEqual(['Big gym', 1]);
        await click(el, '[data-action="try-program"]');
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 'p-gym', place: 'Big gym' });
    });

    test('SHOW-134 a placing refused and closed comes back refused when the same day places again: nothing sent until Try again', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        expect(sent()).toHaveLength(1);
        await answer(el, center(), false);
        await click(el, '[data-action="close-placing"]');
        await click(el, '[data-action="place-program"]');
        expect([$(el, '[data-place="programId"]').value, sent().length]).toEqual(['p-gym', 1]);
        // Not placed yet: its own press, Place it, tries again.
        await click(el, '[data-action="place-it"]');
        expect(sent()).toHaveLength(2);
    });
});

describe('SETUP-93 a new program or placing still saving is not a special day', () => {
    /** The special-day editor's own box, inside it (D109). */
    const special = (el, s) => el.shadowRoot.querySelector('c-kvell-special-day-editor').shadowRoot.querySelector(s);
    /**
     * A special day added on a day while the earlier save still waits: sent. The frame answers in
     * order, so the earlier save is answered first (made: `made` is the records holding it), then the day.
     */
    async function addSnow(el, sent, before, made) {
        await click(el, '.day[data-date="2026-12-08"]');
        await click(el, '[data-action="add-special"]');
        await type(special(el, '[data-special="label"]'), 'Snow');
        await click(el, '[data-save="special"]');
        expect(sent()).toHaveLength(before + 1);
        expect(sent().at(-1)).toMatchObject({ type: 'saveRecord', kind: 'specialDay', record: { date: '2026-12-08', label: 'Snow' } });
        el.data = made;
        el.saved = { token: tokensOf.get(el)[before - 1], ok: true, error: null };
        await flush();
        const snow = { id: 's-snow', date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [], repeatUntil: null, skippedDates: [] };
        await answer(el, { ...made, center: { ...made.center, specialDays: [...made.center.specialDays, snow] } });
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
    }

    test('SETUP-93 a new program\'s editor closed while its save waits: Add special day on a day still checks and saves the day', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-action="add-program"]');
        await type($(el, '[data-program="name"]'), 'Story Hour');
        await choose($(el, 'input[name="program-where"][value="place"]'), 'place');
        await type($(el, '[data-program="place"]'), 'Library');
        await type($(el, 'c-kvell-time-field[data-program="start"]'), '10');
        await type($(el, 'c-kvell-time-field[data-program="end"]'), '11');
        await choose($(el, 'input[name="program-who"][value="staff"]'), 'staff');
        await type($(el, '[data-program="staffNeeded"]'), '1');
        await click(el, '[data-save="program"]');
        expect(sent()).toEqual([expect.objectContaining({ kind: 'program' })]);
        await click(el, '[data-action="close"]');
        expect($(el, '.program-form')).toBeNull();
        const made = center({ programs: [GYM, CLUB, { id: 'p-new', name: 'Story Hour', active: true, roomId: null, place: 'Library', start: '10:00', end: '11:00', ageGroupId: null, childCount: null, staffNeeded: 1 }] });
        await addSnow(el, sent, 1, made);
    });

    test('SETUP-93 a new placing closed while its save waits: Add special day on a day still checks and saves the day', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        expect(sent()).toEqual([expect.objectContaining({ kind: 'programDay' })]);
        await click(el, '[data-action="close-placing"]');
        const made = center({ programDays: [GYM_DAYS, CLUB_DAY, { id: 'pd-new', programId: 'p-gym', date: '2026-12-16', repeatUntil: null, skippedDates: [], start: null, end: null }] });
        await addSnow(el, sent, 1, made);
    });
});

describe('SETUP-85 a program\'s days and removing it', () => {
    test('SETUP-85 its panel lists the days it is placed on; Remove asks first, saying how many days go with it', async () => {
        const { el, host } = hosted();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        expect($$(el, '.placed-list li').map((li) => li.textContent)).toEqual(['Sat, Dec 12, every Saturday until Sat, Dec 19, 2026']);
        await click(el, '[data-action="remove-program"]');
        expect(text(el, '.confirm-program p')).toBe('Remove Saturday Family Gym and its 2 days?');
        await click(el, '[data-action="keep-program"]');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="remove-program"]');
        await click(el, '[data-confirm-program]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'program', id: 'p-gym' }]);
        await host.answer();
        // The door takes its placed days with it.
        expect([host.data().programs.map((p) => p.id), host.data().programDays.map((d) => d.id)]).toEqual([['p-club'], ['pd-club']]);
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        expect($(el, 'aside .program-form')).toBeNull();
    });

    test('SETUP-85 one with covers is not offered for removal: it says to untick Active instead', async () => {
        const el = render(center({ covers: [{ id: 'c1', teacherId: 't-cara', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }] }));
        await click(el, '[data-program="p-gym"]');
        expect($(el, '[data-action="remove-program"]')).toBeNull();
        expect(text(el, '.covers-held')).toBe("It can't be removed while it has 1 cover.");
    });

    test('SETUP-85 SHOW-2 its covers are counted in the center\'s word, with the center\'s plural', async () => {
        const cover = (id) => ({ id, teacherId: 't-cara', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' });
        const data = center({ covers: [cover('c1'), cover('c2')] });
        data.words = { cover: 'switch' };
        const el = render(data);
        await click(el, '[data-program="p-gym"]');
        expect(text(el, '.covers-held')).toBe("It can't be removed while it has 2 switches.");
    });
});

describe('SETUP-86 placing a special program on days', () => {
    test('SETUP-86 from a chosen day: no program chosen at first; sent as a day it is placed on, with its own hours and a weekly repeat', async () => {
        const { el, host } = hosted();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-10"]');
        await click(el, '[data-action="place-program"]');
        expect(text(el, '.placing-title')).toBe('Place a special program');
        expect([...$(el, '[data-place="programId"]').options].map((o) => o.textContent)).toEqual(['Choose a special program', 'After-School Club', 'Saturday Family Gym']);
        expect($(el, '[data-place="programId"] option').selected).toBe(true);
        expect($(el, 'c-kvell-date-field[data-place="date"]')).toBeNull();
        // SHOW-134: placed by its press, Place it, then changed as that placed day.
        await choose($(el, '[data-place="programId"]'), 'p-club');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="place-it"]');
        const first = { programId: 'p-club', date: '2026-12-10', start: null, end: null };
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'programDay', record: first }]);
        expect($(el, 'c-kvell-time-field[data-place="start"]').placeholder).toBe('3:30 PM');
        await type($(el, 'c-kvell-time-field[data-place="end"]'), '17:00');
        expect(text(el, '.placing .repeat .kv-check')).toBe('Repeats every Thursday');
        await tick($(el, '[data-place="repeats"]'));
        await type($(el, 'c-kvell-date-field[data-place="repeatUntil"]'), '2027-01-28');
        await click(el, '[data-save="placing"]');
        expect(sent()).toHaveLength(1);
        await host.answer();
        const placed = host.data().programDays.find((d) => d.date === '2026-12-10').id;
        expect(sent()[1]).toEqual({ type: 'saveRecord', kind: 'programDay', record: { id: placed, start: null, end: '17:00', repeatUntil: '2027-01-28' } });
        await host.answer();
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        expect(day(el, '2027-01-21').className).toContain('day_program');
        // Close puts it away, focus back on Place.
        await click(el, '[data-action="close-placing"]');
        expect([$(el, '.placing'), el.shadowRoot.activeElement]).toEqual([null, $(el, '[data-action="place-program"]')]);
    });

    test('SETUP-86 from a program\'s panel: the date is the admin\'s to choose, a weekend included', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await click(el, '[data-action="place-day"]');
        expect(text(el, '.placing-title')).toBe('Place Saturday Family Gym on a day');
        expect($(el, '[data-place="programId"]')).toBeNull();
        // Its editor steps aside for one line of what it is, so the panel has one main button.
        expect($(el, '.program-form')).toBeNull();
        expect(text(el, '.program-summary')).toBe('Gym · 9:00 AM to 12:00 PM · needs 2');
        const date = $(el, 'c-kvell-date-field[data-place="date"]');
        expect(date.value).toBe('');
        await type(date, '2027-01-09');
        await click(el, '[data-save="placing"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'programDay', record: { programId: 'p-gym', date: '2027-01-09', start: null, end: null } }]);
    });
});

describe('SETUP-87 the checks on placing a program', () => {
    test('SETUP-87 a refused placing says what to fix and sends nothing', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-19"]');
        await click(el, '[data-action="place-program"]');
        await click(el, '[data-save="placing"]');
        expect(errorsIn(el, '.placing')).toEqual(['One thing to fix before saving.', 'Choose a special program.']);
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-save="placing"]');
        expect(errorsIn(el, '.placing')).toEqual(['One thing to fix before saving.', 'Saturday Family Gym is already on Sat, Dec 19, 2026.']);
        expect(sent()).toEqual([]);
    });
});

describe('SETUP-88 the year marks the days a special program runs', () => {
    test('SETUP-88 each day placed is marked and said, repeats included; a weekend with one can be chosen; one without can\'t', async () => {
        const el = render(center({ programDays: [{ ...GYM_DAYS, repeatUntil: '2027-01-02', skippedDates: ['2026-12-26'] }, CLUB_DAY] }));
        await flush();
        expect(day(el, SATURDAY).tagName).toBe('BUTTON');
        expect(day(el, SATURDAY).className).toContain('day_program');
        expect(day(el, SATURDAY).className).toContain('day_off');
        expect(day(el, SATURDAY).getAttribute('aria-label')).toBe('Sat, Dec 12, 2026: the center is closed on these days; special program: Saturday Family Gym, 9:00 AM to 12:00 PM');
        expect(day(el, '2027-01-02').className).toContain('day_program');
        // A day taken off, and a Saturday with no program, stay quiet numbers.
        expect(day(el, '2026-12-26').tagName).toBe('SPAN');
        expect(day(el, '2026-12-05').tagName).toBe('SPAN');
        expect(day(el, MONDAY).getAttribute('aria-label')).toBe('Mon, Dec 7, 2026, today: open as usual; special program: After-School Club, 3:30 PM to 6:00 PM');
        // The arrow keys reach it: Friday to Saturday.
        const friday = day(el, '2026-12-11');
        friday.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        expect(el.shadowRoot.activeElement).toBe(day(el, SATURDAY));
        // Choosing it opens its day; nothing looks chosen before (D102).
        expect($$(el, '.day.kv-selected')).toEqual([]);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        expect(text(el, '.kv-panel-title')).toBe('Sat, Dec 12, 2026');
    });

    test('SETUP-88 an inactive program marks no day', async () => {
        const el = render(center({ programs: [{ ...GYM, active: false }, CLUB] }));
        await flush();
        expect(day(el, SATURDAY).tagName).toBe('SPAN');
        expect(day(el, MONDAY).className).toContain('day_program');
    });
});

describe('SETUP-89 the year\'s list says the special programs placed', () => {
    test('SETUP-89 under the special days, one line for each day placed and one for a repeat\'s days in the month', async () => {
        const el = render(center({ programDays: [{ ...GYM_DAYS, repeatUntil: '2027-01-09' }, CLUB_DAY] }));
        await flush();
        expect(text(el, '.kv-side .year-programs-title')).toBe('Special programs, 2026 to 2027');
        expect($$(el, '.kv-side .program-notes .note').map((n) => n.textContent)).toEqual([
            'Mon, Dec 7 After-School Club, 3:30 PM to 6:00 PM',
            'Saturdays, Dec 12 to 26 Saturday Family Gym, 9:00 AM to 12:00 PM',
            'Saturdays, Jan 2 to 9 Saturday Family Gym, 9:00 AM to 12:00 PM'
        ]);
        expect($$(el, '.year-notes-narrow .program-notes .note')).toHaveLength(3);
        expect(text(el, '.year-notes-hint')).toBe('Choose a day to see or change it.');
        // None placed: no list.
        const none = render(center({ programDays: [] }));
        await flush();
        expect($(none, '.year-programs-title')).toBeNull();
    });
});

describe('SETUP-90 a chosen day lists its special programs', () => {
    test('SETUP-90 a closed day with a program says it is closed (D104) and that the program still runs; a special day can\'t be added there', async () => {
        const el = render();
        await click(el, `.day[data-date="${SATURDAY}"]`);
        expect(text(el, '.kv-panel-kind')).toBe('Closed day · 1 special program');
        expect(text(el, '.closed-note')).toBe("Not open on Sat, Dec 12. The special program still runs.");
        expect($(el, '[data-action="add-special"]')).toBeNull();
        expect(text(el, '[data-action="place-program"]')).toBe('Place a special program');
        expect(text(el, '.day-programs-title')).toBe('Special programs');
        expect($$(el, '.program-day-list .kv-row-what').map((r) => r.textContent)).toEqual(['Saturday Family GymGym · 9:00 AM to 12:00 PM · needs 2 · every Saturday until Sat, Dec 19, 2026']);
    });

    test('SETUP-90 an open day says its program beside its usual hours, and its special days get their own heading', async () => {
        const el = render();
        await click(el, `.day[data-date="${MONDAY}"]`);
        expect(text(el, '.kv-panel-kind')).toBe('Open as usual, 7:00 AM to 6:00 PM · 1 special program');
        expect($(el, '.closed-note')).toBeNull();
        expect($(el, '[data-action="add-special"]')).not.toBeNull();
        expect($(el, '.special-days-title')).toBeNull();
        const both = render(center({ center: { ...center().center, specialDays: [{ id: 's1', date: MONDAY, label: 'Trip', closed: false, closeTime: '13:00', roomIds: ['r-tod'] }] } }));
        await click(both, `.day[data-date="${MONDAY}"]`);
        expect([text(both, '.kv-panel-kind'), text(both, '.special-days-title')]).toEqual(['1 special day · 1 special program', 'Special days']);
        expect(programFacts(center(), 'p-club', { start: '16:00', end: '17:00' })).toBe('Pre-K · 4:00 PM to 5:00 PM · Pre-K, 12 children');
    });
});

describe('SETUP-91 changing and removing a day a program is placed on', () => {
    test('SETUP-91 a repeat asks: that day only (taken off) or every day', async () => {
        const { el, host } = hosted();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-19"]');
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.program-day-list .row-actions .kv-label')).toBe('Remove it?');
        expect($(el, '.covers-note')).toBeNull();
        expect([text(el, '[data-confirm-placed="pd-gym"]'), text(el, '[data-confirm-placed-all="pd-gym"]')]).toEqual(['Only Sat, Dec 19', 'Every Saturday']);
        await click(el, '[data-keep-placed="pd-gym"]');
        expect(sent()).toEqual([]);
        await click(el, '[data-remove-placed="pd-gym"]');
        await click(el, '[data-confirm-placed="pd-gym"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', skippedDates: ['2026-12-19'] } }]);
        await host.answer();
        expect(text(el, '.kv-status')).toBe(''); // said by the frame's saved line (SHOW-134)
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-remove-placed="pd-gym"]');
        await click(el, '[data-confirm-placed-all="pd-gym"]');
        expect(sent().at(-1)).toEqual({ type: 'removeRecord', kind: 'programDay', id: 'pd-gym' });
    });

    test('SETUP-91 a single day asks only "Remove it from this day?"; Change sends its hours and repeat, saying it changes every day', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, `.day[data-date="${MONDAY}"]`);
        await click(el, '[data-remove-placed="pd-club"]');
        expect(text(el, '.program-day-list .row-actions .kv-label')).toBe('Remove it from this day?');
        await click(el, '[data-confirm-placed="pd-club"]');
        expect(sent()).toEqual([{ type: 'removeRecord', kind: 'programDay', id: 'pd-club' }]);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-change-placed="pd-gym"]');
        expect([text(el, '.placing-title'), text(el, '.placing .repeat-note'), $(el, '[data-place="repeats"]').checked]).toEqual([
            'Change Saturday Family Gym on Sat, Dec 12', 'Changes every repeat from Sat, Dec 12.', true
        ]);
        await type($(el, 'c-kvell-time-field[data-place="start"]'), '10');
        expect(sent().at(-1)).toEqual({ type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', start: '10:00', end: null, repeatUntil: GYM_DAYS.repeatUntil } });
        await tick($(el, '[data-place="repeats"]'), false);
        await answer(el, center({ programDays: [{ ...GYM_DAYS, start: '10:00' }, CLUB_DAY] }));
        expect(sent().at(-1)).toEqual({ type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', start: '10:00', end: null, repeatUntil: null, skippedDates: [] } });
    });
});

describe('ACT-75 removing a placed day takes its covers on the dates taken off with it', () => {
    const gymCover = (id, teacherId, date) => ({ id, teacherId, programId: 'p-gym', date, start: '09:00', end: '12:00' });
    const covers = [gymCover('c1', 't-ana', SATURDAY), gymCover('c2', 't-cara', '2026-12-19')];

    test('ACT-75 a repeat names the covers each way takes, and sends them in the same save as the day', async () => {
        const { el, host } = hosted(center({ covers }));
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-19"]');
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.covers-note')).toBe('Only Sat, Dec 19 removes 1 cover: Cara Float, Sat, Dec 19. Every Saturday removes 2 covers: Ana Example, Sat, Dec 12; Cara Float, Sat, Dec 19.');
        await click(el, '[data-confirm-placed="pd-gym"]');
        expect(sent()).toEqual([{ type: 'saveRecords', changes: [
            { type: 'saveRecord', kind: 'programDay', record: { id: 'pd-gym', skippedDates: ['2026-12-19'] } },
            { type: 'removeRecord', kind: 'cover', id: 'c2' }
        ] }]);
        await host.answer();
        expect(text(el, '.kv-status')).toBe('Removed Saturday Family Gym from Sat, Dec 19 with its 1 cover.');
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.covers-note')).toBe('Only Sat, Dec 12 removes 1 cover: Ana Example, Sat, Dec 12. Every Saturday removes 1 cover: Ana Example, Sat, Dec 12.');
        await click(el, '[data-confirm-placed-all="pd-gym"]');
        expect(sent().at(-1)).toEqual({ type: 'saveRecords', changes: [{ type: 'removeRecord', kind: 'programDay', id: 'pd-gym' }, { type: 'removeRecord', kind: 'cover', id: 'c1' }] });
        await host.answer();
        expect(text(el, '.kv-status')).toBe('Removed Saturday Family Gym on every Saturday, with its 1 cover.');
        expect([host.data().covers, host.data().programDays.map((d) => d.id)]).toEqual([[], ['pd-club']]);
    });

    test('ACT-75 ACT-79 a stand-in\'s piece in the program takes the rest of that stand-in\'s day with it, named in the question, in the same save', async () => {
        const standIn = [
            { id: 's1', teacherId: 't-cara', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00', standsInFor: 't-ana' },
            { id: 's2', teacherId: 't-cara', roomId: 'r-pre', date: SATURDAY, start: '13:00', end: '15:00', standsInFor: 't-ana' }
        ];
        const el = render(center({ covers: standIn }));
        const sent = tokenedSaves(el);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.covers-note')).toBe('Only Sat, Dec 12 removes 2 covers: Cara Float in Ana Example\'s place, Sat, Dec 12; Cara Float in Ana Example\'s place, Sat, Dec 12. Every Saturday removes 2 covers: Cara Float in Ana Example\'s place, Sat, Dec 12; Cara Float in Ana Example\'s place, Sat, Dec 12.');
        await click(el, '[data-confirm-placed-all="pd-gym"]');
        expect(sent().at(-1)).toEqual({ type: 'saveRecords', changes: [
            { type: 'removeRecord', kind: 'programDay', id: 'pd-gym' }, { type: 'removeRecord', kind: 'cover', id: 's1' }, { type: 'removeRecord', kind: 'cover', id: 's2' }
        ] });
    });

    test('ACT-75 a single day says "Its 1 cover goes with it", lists the first three and how many more, in the center\'s words', async () => {
        const club = (id, teacherId, start) => ({ id, teacherId, programId: 'p-club', date: MONDAY, start, end: '18:00' });
        const one = render(center({ covers: [club('k1', 't-cara', '15:30')] }));
        const sent = tokenedSaves(one);
        await click(one, `.day[data-date="${MONDAY}"]`);
        await click(one, '[data-remove-placed="pd-club"]');
        expect(text(one, '.covers-note')).toBe('1 cover will be removed too: Cara Float, Mon, Dec 7.');
        await click(one, '[data-confirm-placed="pd-club"]');
        expect(sent()).toEqual([{ type: 'saveRecords', changes: [{ type: 'removeRecord', kind: 'programDay', id: 'pd-club' }, { type: 'removeRecord', kind: 'cover', id: 'k1' }] }]);
        const many = render(center({ words: { cover: 'shift' }, covers: [club('k1', 't-cara', '15:30'), club('k2', 't-ana', '16:00'), club('k3', 't-ben', '16:30'), club('k4', 't-dov', '17:00')] }));
        await click(many, `.day[data-date="${MONDAY}"]`);
        await click(many, '[data-remove-placed="pd-club"]');
        expect(text(many, '.covers-note')).toBe('4 shifts will be removed too: Ana Example, Mon, Dec 7; Ben Sample, Mon, Dec 7; Cara Float, Mon, Dec 7; and 1 more.');
    });

    test('ACT-75 a repeat shortened in Change takes the covers on the dates dropped, which the answer names', async () => {
        const { el, host } = hosted(center({ covers }));
        const sent = tokenedSaves(el);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-change-placed="pd-gym"]');
        await tick($(el, '[data-place="repeats"]'), false);
        await click(el, '[data-save="placing"]');
        expect(sent().at(-1)).toEqual({ type: 'saveRecord', kind: 'programDay', record: expect.objectContaining({ id: 'pd-gym', repeatUntil: null }) });
        await host.answer();
        expect(text(el, '.kv-status')).toBe('Saved Saturday Family Gym on Sat, Dec 12, and removed 1 cover on dates it no longer runs.');
        expect(host.data().covers.map((c) => c.id)).toEqual(['c1']);
    });

    test('ACT-75 a cover on a date another placed day of the program still runs stays, and with none the day is removed alone', async () => {
        const again = { id: 'pd-gym-2', programId: 'p-gym', date: '2026-12-19', repeatUntil: null, skippedDates: [], start: '10:00', end: '11:00' };
        const el = render(center({ covers, programDays: [GYM_DAYS, again, CLUB_DAY] }));
        const sent = tokenedSaves(el);
        await click(el, `.day[data-date="${SATURDAY}"]`);
        await click(el, '[data-remove-placed="pd-gym"]');
        expect(text(el, '.covers-note')).toBe('Only Sat, Dec 12 removes 1 cover: Ana Example, Sat, Dec 12. Every Saturday removes 1 cover: Ana Example, Sat, Dec 12.');
        await click(el, '[data-keep-placed="pd-gym"]');
        const plain = render();
        const alone = tokenedSaves(plain);
        await click(plain, `.day[data-date="${MONDAY}"]`);
        await click(plain, '[data-remove-placed="pd-club"]');
        await click(plain, '[data-confirm-placed="pd-club"]');
        expect(alone()).toEqual([{ type: 'removeRecord', kind: 'programDay', id: 'pd-club' }]);
        expect(sent()).toEqual([]);
    });
});

describe('SETUP-92 the frame answers the Calendar\'s saves', () => {
    test('SETUP-92 the answer to a save reaches the Calendar, so it settles', async () => {
        const app = createElement('c-kvell-app', { is: KvellApp });
        app.data = center();
        app.today = MONDAY;
        document.body.appendChild(app);
        await flush();
        app.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'calendar' } }));
        await flush();
        const year = app.shadowRoot.querySelector('c-kvell-school-year');
        const answer = { token: 'year-1', ok: true, error: null };
        app.saved = answer;
        await flush();
        expect(year.saved).toEqual(answer);
    });
});

describe('SHOW-134 review: programs and placings', () => {
    test('SETUP-84 SHOW-134 a change finished while a program\'s save waits is not lost by choosing another: it is sent once that save is answered', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        expect(sent()).toHaveLength(1);
        await type($(el, '[data-program="place"]'), 'Bigger gym', 'input');
        await type($(el, '[data-program="place"]'), 'Bigger gym', 'change');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-program="p-club"]');
        await answer(el, center({ programs: [{ ...GYM, place: 'Big gym' }, CLUB] }));
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 'p-gym', place: 'Bigger gym' });
    });

    test('SETUP-84 SHOW-134 refused: a blur sends nothing again; Try again does', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        await answer(el, center(), false);
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="try-program"]');
        expect(sent()).toHaveLength(2);
    });

    test('SETUP-84 SHOW-134 another admin changes a field typed here: said, and not sent until edited again or Try again', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Mine', 'input');
        el.data = center({ programs: [{ ...GYM, place: 'Theirs' }, CLUB] });
        await flush();
        expect(text(el, '.kv-status')).toBe('Saturday Family Gym was changed elsewhere. Please check it before saving.');
        await type($(el, '[data-program="place"]'), 'Mine', 'change');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="try-program"]');
        expect(sent()[0].record).toMatchObject({ id: 'p-gym', place: 'Mine' });
    });

    test('SETUP-84 a new program is made only by its press, Add special program; its errors show as the admin works', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-action="add-program"]');
        await type($(el, '[data-program="name"]'), 'Art Club', 'change');
        await tick($$(el, '.program-form input[name="program-where"]')[1]);
        await type($(el, '[data-program="place"]'), 'Studio', 'change');
        await type($(el, '[data-program="start"]'), '15:00');
        await type($(el, '[data-program="end"]'), '16:00');
        await tick($$(el, '.program-form input[name="program-who"]')[1]);
        await type($(el, '[data-program="staffNeeded"]'), '2', 'change');
        $(el, '.program-form fieldset').dispatchEvent(new CustomEvent('focusout'));
        await flush();
        expect(sent()).toEqual([]);
        expect(text(el, '[data-action="add-program-now"]')).toBe('Add special program');
        await click(el, '[data-action="add-program-now"]');
        expect(sent()[0]).toMatchObject({ type: 'saveRecord', kind: 'program', record: { name: 'Art Club', place: 'Studio', staffNeeded: 2 } });
    });

    test('SETUP-86 a new placing is made only by its press, Place it', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        $(el, '[data-place="programId"]').dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(sent()).toEqual([]);
        await click(el, '[data-action="place-it"]');
        expect(sent()[0]).toMatchObject({ type: 'saveRecord', kind: 'programDay', record: { programId: 'p-gym', date: '2026-12-16' } });
    });

    test('SETUP-84 SHOW-134 a program\'s room list saves when it is left, not on each step through it', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-club"]');
        const room = $(el, '[data-program="roomId"]');
        await step(room, '');
        await step(room, 'r-tod');
        expect(sent()).toEqual([]);
        room.dispatchEvent(new CustomEvent('blur'));
        await flush();
        expect(sent().map((c) => c.record.roomId)).toEqual(['r-tod']);
    });
});

describe('SHOW-134 a program or placing opened again while its save still waits', () => {
    test('SETUP-84 SHOW-134 a program opened again takes its waiting save back: answered there, never sent twice; a change after it goes once it is answered', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-program="p-club"]');
        await click(el, '[data-program="p-gym"]');
        expect([$(el, '[data-program="place"]').value, sent().length]).toEqual(['Big gym', 1]);
        await type($(el, '[data-program="place"]'), 'Bigger gym', 'change');
        expect(sent()).toHaveLength(1);
        await answer(el, center({ programs: [{ ...GYM, place: 'Big gym' }, CLUB] }));
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 'p-gym', place: 'Bigger gym' });
    });

    test('SETUP-86 SHOW-134 a placing opened again while it is being placed comes back as sent: never placed twice', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-placing"]');
        await click(el, '[data-action="place-program"]');
        expect([$(el, '[data-place="programId"]').value, sent().length]).toEqual(['p-gym', 1]);
        await click(el, '[data-action="place-it"]');
        expect(sent()).toHaveLength(1);
    });
});

describe('SHOW-134 re-review: the Calendar\'s saves outlive the screen', () => {
    const STORY = { name: 'Story Hour', active: true, roomId: null, place: 'Library', start: '10:00', end: '11:00', ageGroupId: null, childCount: null, staffNeeded: 1 };
    const pressStory = async (el) => {
        await click(el, '[data-action="add-program"]');
        await type($(el, '[data-program="name"]'), 'Story Hour');
        await choose($(el, 'input[name="program-where"][value="place"]'), 'place');
        await type($(el, '[data-program="place"]'), 'Library');
        await type($(el, 'c-kvell-time-field[data-program="start"]'), '10');
        await type($(el, 'c-kvell-time-field[data-program="end"]'), '11');
        await choose($(el, 'input[name="program-who"][value="staff"]'), 'staff');
        await type($(el, '[data-program="staffNeeded"]'), '1');
        await click(el, '[data-action="add-program-now"]');
    };

    test('SETUP-84 SHOW-134 a new program being made when the Calendar goes, back before its answer: Add takes that save back, never a second add', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await pressStory(el);
        expect(sent()).toHaveLength(1);
        const token = tokensOf.get(el)[0];
        document.body.removeChild(el);
        const back = render();
        const again = tokenedSaves(back);
        await click(back, '[data-action="add-program"]');
        expect([$(back, '[data-program="name"]').value, text(back, '.kv-status')]).toEqual(['Story Hour', 'Saving…']);
        await click(back, '[data-action="add-program-now"]');
        expect(again()).toEqual([]);
        back.data = center({ programs: [GYM, CLUB, { id: 'p-new', ...STORY }] });
        back.saved = { token, ok: true };
        await flush();
        expect(again()).toEqual([]);
    });

    test('SETUP-84 SHOW-134 its answer heard by the frame while the Calendar is gone: back, Add opens the program made with the change typed after the press', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await pressStory(el);
        await type($(el, '[data-program="place"]'), 'Big library', 'change');
        expect(sent()).toHaveLength(1);
        const token = tokensOf.get(el)[0];
        document.body.removeChild(el);
        frameHeard({ token, ok: true });
        const back = render(center({ programs: [GYM, CLUB, { id: 'p-new', ...STORY }] }));
        const again = tokenedSaves(back);
        await click(back, '[data-action="add-program"]');
        expect(text(back, '.kv-panel-title')).toBe('Story Hour');
        expect($(back, '[data-action="add-program-now"]')).toBeNull();
        expect(again()).toEqual([expect.objectContaining({ kind: 'program', record: expect.objectContaining({ id: 'p-new', place: 'Big library' }) })]);
        expect(text(back, '.kv-status')).not.toMatch(/press Add/);
    });

    test('SETUP-86 SHOW-134 a placing being made when the Calendar goes, answered meanwhile: back, the same day places as the placing made, never placed twice', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        // A change finished while it is being placed waits for it.
        await type($(el, 'c-kvell-time-field[data-place="start"]'), '9:30');
        await type($(el, 'c-kvell-time-field[data-place="end"]'), '11');
        expect(sent()).toHaveLength(1);
        const token = tokensOf.get(el)[0];
        document.body.removeChild(el);
        frameHeard({ token, ok: true });
        const placed = { id: 'pd-new', programId: 'p-gym', date: '2026-12-16', repeatUntil: null, skippedDates: [], start: null, end: null };
        const back = render(center({ programDays: [GYM_DAYS, CLUB_DAY, placed] }));
        const again = tokenedSaves(back);
        await click(back, '.day[data-date="2026-12-16"]');
        await click(back, '[data-action="place-program"]');
        // The placing made, changed: never a second Place it.
        expect($(back, '[data-action="place-it"]')).toBeNull();
        expect(again()).toEqual([expect.objectContaining({ kind: 'programDay', record: expect.objectContaining({ id: 'pd-new', start: '09:30', end: '11:00' }) })]);
    });

    test('SETUP-84 SHOW-134 a change to a program refused while the Calendar is gone comes back refused: nothing sent on opening', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        expect(sent()).toHaveLength(1);
        const token = tokensOf.get(el)[0];
        document.body.removeChild(el);
        frameHeard({ token, ok: false, error: 'No.' });
        const back = render();
        const again = tokenedSaves(back);
        await click(back, '[data-program="p-gym"]');
        expect([$(back, '[data-program="place"]').value, again()]).toEqual(['Big gym', []]);
        expect($(back, '[data-action="try-program"]')).not.toBeNull();
    });
});

describe('SHOW-134 round 4: a new program or placing made after all is adopted', () => {
    const STORY = { name: 'Story Hour', active: true, roomId: null, place: 'Library', start: '10:00', end: '11:00', ageGroupId: null, childCount: null, staffNeeded: 1 };
    const pressStory = async (el) => {
        await click(el, '[data-action="add-program"]');
        await type($(el, '[data-program="name"]'), 'Story Hour');
        await choose($(el, 'input[name="program-where"][value="place"]'), 'place');
        await type($(el, '[data-program="place"]'), 'Library');
        await type($(el, 'c-kvell-time-field[data-program="start"]'), '10');
        await type($(el, 'c-kvell-time-field[data-program="end"]'), '11');
        await choose($(el, 'input[name="program-who"][value="staff"]'), 'staff');
        await type($(el, '[data-program="staffNeeded"]'), '1');
        await click(el, '[data-action="add-program-now"]');
    };
    const unknown = (el) => {
        el.saved = { token: tokensOf.get(el).at(-1), ok: false, error: "That may not have saved. Please check before trying again." };
    };

    test('SETUP-84 SHOW-134 a slow program add answered late adopts the program made: no second add', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await pressStory(el);
        el.data = center();
        await flush();
        await click(el, '[data-action="add-program-now"]');
        expect(sent()).toHaveLength(1);
        await answer(el, center({ programs: [GYM, CLUB, { id: 'p-new', ...STORY }] }));
        expect(text(el, '.kv-panel-title')).toBe('Story Hour');
        expect($(el, '[data-action="add-program-now"]')).toBeNull();
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-84 SHOW-134 a program add whose outcome can\'t be told is adopted once it appears; a change typed since goes to it', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await pressStory(el);
        el.data = center();
        unknown(el);
        await flush();
        expect($(el, '[data-action="add-program-now"]')).not.toBeNull();
        await type($(el, '[data-program="place"]'), 'Big library', 'change');
        expect(sent()).toHaveLength(1);
        el.data = center({ programs: [GYM, CLUB, { id: 'p-new', ...STORY }] });
        await flush();
        expect($(el, '[data-action="add-program-now"]')).toBeNull();
        expect(sent()).toHaveLength(2);
        expect(sent()[1].record).toMatchObject({ id: 'p-new', place: 'Big library' });
    });

    test('SETUP-86 SHOW-134 a placing whose outcome can\'t be told is adopted once it appears: Place it gone, never placed twice', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        expect(sent()).toHaveLength(1);
        el.data = center();
        unknown(el);
        await flush();
        expect($(el, '[data-action="place-it"]')).not.toBeNull();
        el.data = center({ programDays: [GYM_DAYS, CLUB_DAY, { id: 'pd-new', programId: 'p-gym', date: '2026-12-16', repeatUntil: null, skippedDates: [], start: null, end: null }] });
        await flush();
        expect($(el, '[data-action="place-it"]')).toBeNull();
        expect(sent()).toHaveLength(1);
    });

    test('SETUP-86 SHOW-134 a slow placing answered late adopts the placing made: no second placing', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        el.data = center();
        await flush();
        await click(el, '[data-action="place-it"]');
        expect(sent()).toHaveLength(1);
        await answer(el, center({ programDays: [GYM_DAYS, CLUB_DAY, { id: 'pd-new', programId: 'p-gym', date: '2026-12-16', repeatUntil: null, skippedDates: [], start: null, end: null }] }));
        expect($(el, '[data-action="place-it"]')).toBeNull();
        expect(sent()).toHaveLength(1);
    });
});


describe('SHOW-156 SHOW-158 D155 the Calendar lists the special programs\' setup needs, once, only when there are any', () => {
    test('a program whose need can\'t be worked out: "Setup needs · 1" in the right column, at every width; none: no card; a day chosen: in its place', async () => {
        const data = center({ programs: programCenter().programs.map((p) => (p.id === 'p-gym' ? { ...p, ageGroupId: 'pre', childCount: 5 } : p)) });
        const el = render(data, SATURDAY);
        const needs = $(el, '[data-panel="needs"]');
        expect([needs.querySelector('h2').textContent, $$(el, '[data-summary="needs"] li').map((li) => li.firstElementChild.textContent), needs.className]).toEqual([
            'Setup needs · 1', ['Saturday Family Gym'], 'kv-card kv-surface kv-side-card kv-side-needs'
        ]);
        expect($(render(center(), SATURDAY), '[data-panel="needs"]')).toBeNull();
        day(el, SATURDAY).click();
        await flush();
        expect($(el, '[data-panel="needs"]')).toBeNull();
        // At 900px and narrower it comes first, never left out.
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(css).toMatch(/\.kv-side-needs \{\s*order: -1;/);
    });
});

describe('SETUP-42 SHOW-134 a program or placing refused and put away stays said until it is opened again', () => {
    test('SETUP-42 SHOW-134 a program refused and put away: said, a later save doesn\'t replace it, and opening it again ends it', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        await answer(el, center(), false);
        await click(el, '[data-program="p-club"]');
        expect(text(el, '.kv-status')).toBe("Saturday Family Gym wasn't saved. Open it again to finish.");
        await type($(el, '[data-program="name"]'), 'Club', 'change');
        expect(sent()).toHaveLength(2);
        await answer(el, center({ programs: [GYM, { ...CLUB, name: 'Club' }] }));
        expect(text(el, '.kv-status')).toBe("Saturday Family Gym wasn't saved. Open it again to finish.");
        await click(el, '[data-program="p-gym"]');
        expect(text(el, '.kv-status')).not.toBe("Saturday Family Gym wasn't saved. Open it again to finish.");
    });

    test('SETUP-42 SHOW-134 a placing refused and closed: said until the same day places again', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        await answer(el, center(), false);
        await click(el, '[data-action="close-placing"]');
        expect(text(el, '.kv-status')).toBe("Saturday Family Gym on Wed, Dec 16 wasn't saved. Open it again to finish.");
        await click(el, '[data-action="place-program"]');
        expect(text(el, '.kv-status')).not.toBe("Saturday Family Gym on Wed, Dec 16 wasn't saved. Open it again to finish.");
    });

    test('SETUP-42 SHOW-134 a program closed while its save waits: heard once answered yes (the frame saying it saved), or said not saved, kept to open again', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Big gym', 'change');
        await click(el, '[data-program="p-club"]');
        await answer(el, center({ programs: [{ ...GYM, place: 'Big gym' }, CLUB] }));
        expect(text(el, '.kv-status')).toBe('');
        await click(el, '[data-program="p-gym"]');
        await type($(el, '[data-program="place"]'), 'Hall', 'change');
        expect(sent()).toHaveLength(2);
        await click(el, '[data-program="p-club"]');
        await answer(el, center({ programs: [{ ...GYM, place: 'Big gym' }, CLUB] }), false);
        expect(text(el, '.kv-status')).toBe("Saturday Family Gym wasn't saved. Open it again to finish.");
        await click(el, '[data-program="p-gym"]');
        expect($(el, '[data-program="place"]').value).toBe('Hall');
        expect(text(el, '.kv-status')).not.toBe("Saturday Family Gym wasn't saved. Open it again to finish.");
    });

    test('SETUP-42 SHOW-134 a placing closed while its save waits: said not saved once refused, and kept for the same day', async () => {
        const el = render();
        const sent = tokenedSaves(el);
        await click(el, '.day[data-date="2026-12-16"]');
        await click(el, '[data-action="place-program"]');
        await choose($(el, '[data-place="programId"]'), 'p-gym');
        await click(el, '[data-action="place-it"]');
        expect(sent()).toHaveLength(1);
        await click(el, '[data-action="close-placing"]');
        expect(text(el, '.kv-status')).toBe('Saving…');
        await answer(el, center(), false);
        expect(text(el, '.kv-status')).toBe("Saturday Family Gym wasn't saved. Open it again to finish.");
        await click(el, '[data-action="place-program"]');
        expect($(el, '[data-place="programId"]').value).toBe('p-gym');
        expect(text(el, '.kv-status')).not.toBe("Saturday Family Gym wasn't saved. Open it again to finish.");
    });
});

