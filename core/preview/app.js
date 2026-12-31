// Local preview: Kvell's screens with an example center (core/preview/centers, D95), no Salesforce.
// ?center=split (or large, messy, cycle, empty, or locations: three in one, D119) picks one; the demo center (the 10-room school, D274) is the
// default, and ?center=small, its old key, opens it too; empty
// opens on the first setup's box (SETUP-170), and the example files in core/preview/examples load it. It plays
// the part kvellSalesforceApp plays there: holds the records and answers kvellApp's events. The
// records sit in the in-memory door (memoryDoor.js) as Salesforce would hold them, and every change
// goes through Kvell's own save sequence (kvellSave), so the preview saves, refuses, drafts messages,
// keeps the history (R16) and takes changes back with Undo (R15) as Salesforce does. Changes live only
// until the page is reloaded unless an independent installation supplies a store.
//
// ?screen=year shows the Calendar's school year (kvellSchoolYear) on its own.
// Outside the trial, ?center=access opens a center whose access Kvell keeps itself, for People and access (centers/access.js):
// as a super admin, or as someone else there (access-casey, in charge of one department). ?center=joined opens one where three people
// have a second job in another department (centers/joined.js). ?center=move and the others of centers/move.js
// open a center part way through its move to that.
// ?today=2026-12-07 opens on that day instead of the computer's own date (D255), as the tests and the screen check do.
// Outside the trial, the 30-room test fixture (syntheticCenter.js, its key below) opens too, never offered in the picker
// (D274), so the screen check can print the Daily summary of a center of about 30 rooms on one page (PRINT-6).
//
// Setup's teacher form link (D269, FORM-30) works here and in the trial: the link is this page with #form=<key>,
// which shows only the form while the key is one this page made; a request sent lands in Time off (previewForm.js).
//
// Built as the public trial site (D202, cloudflare/trial), TRIAL is true: the picker stays, and every
// tool for builders (?screen=, ?form=, ?other=, the 30-room fixture, the load time) is left out. Both say only that they are
// a preview, in the page's title, with no line describing the center or what the preview is (D228).
import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import KvellPeople from 'c/kvellPeople';
import KvellSchoolYear from 'c/kvellSchoolYear';
import KvellTimeOffForm from 'c/kvellTimeOffForm';
import { describeChange, noticeOf } from 'c/kvellChangeWords';
import { shownDay, thirtyRoomFixture } from './syntheticCenter';
import { showLocation as keepDraftsApart } from 'c/kvellAutosave';
import { EXAMPLE_CENTERS, centerKey, exampleCenter } from './centers/index';
import { LOCATIONS_KEY, exampleLocations } from './centers/locations';
import { accessCenter, accessPerson } from './centers/access';
import { joinedCenter, joinedPerson } from './centers/joined';
import { moveCenter, moveKey } from './centers/move';
import { previewCenter } from './previewCenter';
import { peopleDesk } from 'c/kvellPeopleDesk';
import { personDesk, NOBODY_YET } from 'c/kvellPersonDesk';
import { moveDesk } from 'c/kvellMoveDesk';
import { fileWork } from 'c/kvellFile';
import { newLocationChange, removeLocationChange } from 'c/kvellLocations';
import { toCenterData, toDoorSteps } from 'c/kvellRecords';
import { clockIn } from 'c/kvellGrid';
import { atAGlance, weekPlace } from 'c/kvellRoundUp';
import { rulesReady } from 'c/kvellRules';
import { TRIAL, COMBINED } from './trial';
import { previewForm, keyIn, FORM_BY, FORM_NAME } from './previewForm';

// Only the two reviewed synthetic identities can be selected in a combined public build.
// Only an explicit installation supplies this adapter. A URL can never select another saved center.
const installed = import.meta.kvellInstalled === true;
const storage = installed ? await globalThis.kvellOpenStorage('eclc') : null;
const example = installed ? null : new URLSearchParams(window.location.search).get('center');
const accessAs = !TRIAL || (COMBINED && example === 'access') ? accessPerson(example) : null;
const moving = TRIAL ? null : moveKey(new URLSearchParams(window.location.search).get('center'));
const joinedAs = !TRIAL || (COMBINED && example === 'joined-both') ? joinedPerson(example) : null;
const ME = accessAs ?? joinedAs ?? (moving ? 'dana' : 'preview-you');
const JORDAN = 'preview-jordan';
const PEOPLE = installed ? { [ME]: 'You' } : { [ME]: 'You', [JORDAN]: 'Jordan', 'preview-casey': 'Casey Example' };
const several = example === LOCATIONS_KEY;
const key = installed ? null : centerKey(example);
// D255: today is the computer's own date, as a center's Kvell takes its own. Outside the trial, ?today=2026-12-07 fixes
// it instead, so the tests and the screen check see the same day on every run. The example centers' made-up records are
// placed from the day shown: today, or on a closed day the next open one, where the frame goes ("Not open today").
const TODAY = todayAsked() ?? localToday();
const SHOWN = shownDay(TODAY);
if (!installed) showPicker(key);
const started = performance.now();
// The rules are made ready before anything is built or shown, as the frame in Salesforce waits for them
// with its first read of the records (kvellRules): the preview's center asks them as it is set up.
try {
    await rulesReady();
} catch (e) {
    // Nothing can be shown without the rules: say so rather than leave the page blank.
    // Said under the bar, as the page's own note (D254), not cut short in the bar's one line.
    const note = document.createElement('p');
    note.className = 'page-note';
    note.setAttribute('role', 'alert');
    note.textContent = `Kvell's rules could not be loaded, so nothing can be shown. Reload the page to try again. (${e.message})`;
    document.getElementById('app').appendChild(note);
    throw e;
}
// The moment its access records are placed from: now, or the middle of the day asked for.
const NOW = TODAY === localToday() ? Date.now() : Date.parse(`${TODAY}T17:00:00Z`);
const kept = accessAs ? accessCenter(SHOWN, NOW, new URLSearchParams(window.location.search).get('center')) : joinedAs ? joinedCenter(SHOWN, NOW, new URLSearchParams(window.location.search).get('center')) : !TRIAL && moving ? moveCenter(moving, SHOWN, NOW) : null;
const places = kept ? kept.data : several ? exampleLocations(SHOWN) : null;
const data = installed ? toCenterData({}) : places ? places[0].data : !TRIAL && new URLSearchParams(window.location.search).get('center') === 'thirty-rooms' ? thirtyRoomFixture(SHOWN) : exampleCenter(key, SHOWN);
const alone = !TRIAL && new URLSearchParams(location.search).get('screen') === 'year';
const earlier = installed ? [] : earlierToday(data); // newest first: made before the page opened
let app = alone ? createElement('c-kvell-school-year', { is: KvellSchoolYear }) : createElement('c-kvell-app', { is: KvellApp });
if (alone) {
    // A few special days already on the calendar, so the year shows its marks (invented).
    data.center.specialDays = [
        ...data.center.specialDays,
        { id: 'sd-ex-1', date: '2026-09-07', label: 'Labor Day', closed: true, roomIds: [] },
        { id: 'sd-ex-2', date: '2026-11-26', label: 'Thanksgiving', closed: true, roomIds: [] },
        { id: 'sd-ex-3', date: '2026-12-24', label: 'Early close', closed: false, closeTime: '13:00', roomIds: [] },
        { id: 'sd-ex-4', date: '2027-01-11', label: 'Late start', closed: false, openTime: '09:30', roomIds: [] }
    ];
    app.addEventListener('navigate', (e) => {
        document.getElementById('status').textContent = `Would open ${e.detail.screen} (the Calendar is shown on its own here).`;
    });
}
// The teacher form saves as itself, never as an admin (FORM-3): it may save at any location, named in no list of admins. A center in its
// move, which has no such form here, would list it among who opens it.
function openCenter() {
    try {
        return previewCenter(places ?? data, { storage, me: ME, users: kept?.users ?? PEOPLE, overseers: moving ? [ME] : [ME, FORM_BY], today: TODAY, ...(kept ? { at: NOW, access: kept.access, joined: kept.joined, emails: kept.emails, move: kept.move } : {}) });
    } catch (error) {
        if (storage) {
            const note = document.createElement('p');
            note.className = 'page-note';
            note.setAttribute('role', 'alert');
            note.textContent = 'Kvell could not open this school. Check the saved copy before trying again. Nothing was overwritten.';
            document.getElementById('app').replaceChildren(note);
        }
        throw error;
    }
}
const center = openCenter();
const { door, saver } = center;
if (center.move) {
    await center.move.arrive(ME); // they opened Kvell, and the move is worked out before the records are read, as Cloudflare does for every call
    center.read();
}
const status = document.getElementById('status');
let sharedBoard;
const projected = records => sharedBoard ? sharedBoard.projectSchool(records) : records;
export function refreshSchool(adapter) {
    if (!COMBINED || key !== 'demo' || !canCompare()) return;
    sharedBoard = adapter;
    app.data = projected(center.data());
}
const firstLocation = center.location();
const named = (h) => ({
    ...h,
    ...(storage ? { day: localToday(new Date(h.at)) } : {}),
    ...(h.byId === FORM_BY ? { by: FORM_NAME } : {})
});
const history = () => [...center.history().map(named), ...(center.location() === firstLocation ? earlier : [])];
const form = previewForm(door, { today: TODAY, base: () => `${window.location.origin}${window.location.pathname}${window.location.search}` });
if (center.peopleAlone()) showPeopleAlone();
else listen();

/** Hands the frame its records, and answers its events. */
function listen() {
    keepDraftsApart(center.location()); // before any screen can show another's
    if (TRIAL) app.rosterCoverage = true;
    app.location = center.location();
    app.locations = center.locations();
    app.data = projected(center.data());
    app.today = TODAY;
    app.addEventListener('switchlocation', (e) => showLocation(e.detail.id));
    app.addEventListener('addlocation', async (e) => {
        const { name, token } = e.detail;
        const answer = door.apply({ ...newLocationChange(name, center.data(), door.now()), location: center.location() });
        if (storage && !(await storage.confirmed())) return;
        if (answer.ok) showLocation(Object.values(answer.ids)[0]);
        else app.saved = { token, ok: false, error: answer.message, said: null };
    });
    app.addEventListener('removelocation', async (e) => {
        const here = center.location();
        const answer = door.apply({ ...removeLocationChange(center.data(), door.now()), location: here });
        if (storage && !(await storage.confirmed())) return;
        if (answer.ok) showLocation(center.locations().find((l) => l.id !== here).id);
        else app.saved = { token: e.detail.token, ok: false, error: answer.message, said: null };
    });
    app.addEventListener('kvellfile', async ({ detail }) => {
        if (detail.do === 'go') {
            app.fileWork = null;
            if (detail.location !== center.location()) showLocation(detail.location);
            return;
        }
        const apply = async (change) => {
            const answer = door.apply(change);
            if (storage) await storage.flush();
            return answer;
        };
        const here = { location: center.location(), words: center.data().words, savedAt: new Date().toISOString(), others: center.locations().map((l) => l.name) };
        await fileWork({ ...door.file, apply }, detail, here, (work) => (app.fileWork = work), (e) => e.message);
        app.data = projected(center.read());
        app.locations = center.locations();
    });
    app.addEventListener('needdata', (e) => {
        // The synthetic center's usual weeks cover every date already.
        if (!TRIAL) status.textContent = `Showing ${e.detail.date}.`;
    });
    listenForPeople();
    listenForPerson();
    if (center.move) listenForMove();
    app.addEventListener('needaccess', () => {
        app.access = door.whoCanOpen(center.location());
    });
    // FORM-29, FORM-30: the location's form link, read or made new, as Salesforce's KvellFormLink answers.
    app.addEventListener('needformlink', (e) => {
        const here = center.location();
        const link = form.link(here, e.detail?.make ?? null);
        queueMicrotask(() => {
            if (center.location() === here) app.formLink = link;
        });
    });
    app.addEventListener('shown', (e) => {
        if (e.detail.screen !== 'locations') return;
        app.overview = center.locations().map(({ id, name }) => {
            const answer = center.load(id);
            return { id, name, counts: atAGlance({ data: { ...toCenterData(answer.records), ...(answer.notHere ? { notHere: answer.notHere } : {}) }, today: TODAY }) };
        });
    });
    app.addEventListener('needhistory', (e) => {
        const { day, area } = e.detail;
        const entries = history().filter((h) => h.day === day && (!area || h.area === area));
        app.history = { day, area, entries: entries.slice(0, 200), more: entries.length > 200, me: ME, loading: false };
    });
    app.addEventListener('save', async (e) => {
        const { change } = e.detail;
        const result = await (sharedBoard?.saveSchool(change) ?? saver.save(change));
        if (storage && !(await storage.confirmed())) return;
        // Every change sent with a token is answered, so no screen waits for ever (SHOW-134).
        if (!result || result.asked) {
            if (change.token) app.saved = { token: change.token, ok: false, error: result?.asked?.message || "That change wasn't saved.", said: null };
            return;
        }
        app.data = projected(center.data());
        if (change.type === 'whoOpens') app.access = door.whoCanOpen(center.location());
        app.undoable = saver.undoable();
        // A refusal with no words says what the Salesforce frame says of one (kvellSalesforceApp's messageOf).
        // Saved, refused or undone, it is said once, in the frame's saved line (SHOW-134, SHOW-790), never
        // again in the strip above it, as Salesforce has no strip.
        const refusal = result.message || 'Something went wrong. Please try again.';
        // A refusal's own words are said in the frame too, where the Salesforce frame's alert says
        // them, since the screens only say that it wasn't saved (SHOW-134). An Undo says its own.
        if (change.type !== 'undo' && (!result.ok || result.draftProblem)) app.notice = { text: [result.ok ? '' : `Not saved: ${refusal}`, result.draftProblem].filter(Boolean).join(' '), refused: !result.ok };
        if (change.token) app.saved = { token: change.token, ok: result.ok, error: result.ok ? null : refusal, said: result.said ?? null };
    });
}

/** People and access, answered as Kvell in Salesforce answers it: through c/kvellPeopleDesk, the records read again after a change. */
function listenForPeople() {
    const shown = app;
    const desk = peopleDesk(center.people, (people) => (shown.people = people), { of: (e) => e.message, isUnknown: () => false, unknown: '' });
    app.addEventListener('peoplework', async ({ detail }) => {
        const answer = await desk(detail);
        if (!answer?.ok || !['change', 'erase'].includes(detail.do) || shown !== app || center.peopleAlone()) return;
        app.data = projected(center.read());
        app.locations = center.locations();
    });
}

/** The open teacher's jobs in other departments, through c/kvellPersonDesk, the records read again after a change. */
function listenForPerson() {
    const shown = app;
    shown.person = NOBODY_YET;
    const again = async () => {
        await center.person.again();
        if (shown === app) app.data = projected(center.data());
    };
    const desk = personDesk({ ...center.person, again }, (person) => (shown.person = person), { of: (e) => e.message, isUnknown: () => false, unknown: '' });
    app.addEventListener('personwork', ({ detail }) => void desk(detail));
}

/** The page of the move to People and access, through c/kvellMoveDesk, the records read again once the center is moved over. */
function listenForMove() {
    const shown = app;
    const isMoved = (move) => move?.stage === 'moved' || move?.stage === 'done';
    const desk = moveDesk(center.move, (move) => {
        const was = shown.move;
        shown.move = move;
        if (!was?.stage || isMoved(was) || !isMoved(move) || shown !== app) return;
        app.data = projected(center.read());
        app.locations = center.locations();
    }, { of: (e) => e.message, isUnknown: () => false, unknown: '' });
    app.addEventListener('movework', ({ detail }) => void desk(detail));
}

/** Someone who opens no department and still runs access, or is in charge of a part of the center: that screen, by itself. */
function showPeopleAlone() {
    app = createElement('c-kvell-people', { is: KvellPeople });
    app.alone = true;
    listenForPeople();
    app.addEventListener('lookagain', () => {
        center.read();
        if (center.peopleAlone()) return;
        const next = createElement('c-kvell-app', { is: KvellApp });
        app.replaceWith(next);
        app = next;
        listen();
        if (COMBINED) app.dispatchEvent(new CustomEvent('schoolframe', {bubbles:true}));
    });
}

/** Another location (SHOW-137): its screens go first, sending what they hold, then a frame of its own stands in. */
function showLocation(id) {
    if (app.leaving) return;
    app.leaving = true;
    setTimeout(() => {
        center.open(id);
        const next = createElement('c-kvell-app', { is: KvellApp });
        next.arrived = true;
        app.replaceWith(next);
        app = next;
        listen();
        if (COMBINED) app.dispatchEvent(new CustomEvent('schoolframe', {bubbles:true}));
        const { name } = center.locations().find((l) => l.id === id);
        setTimeout(() => (next.announced = `Now showing ${name}.`)); // SHOW-139
    });
}
// ?form=1 shows the teacher's time-off form as a teacher sees it from the link (FORM-1). Nothing is
// sent; busy@example.invalid plays an address that has reached today's limit (FORM-9).
if (!TRIAL && new URLSearchParams(location.search).has('form')) {
    const form = createElement('c-kvell-time-off-form', { is: KvellTimeOffForm });
    form.today = TODAY;
    form.sendRequest = (request) =>
        new Promise((resolve) => setTimeout(() => resolve({ outcome: request.email === 'busy@example.invalid' ? 'tooMany' : 'sent', errors: {} }), 300));
    document.getElementById('app').appendChild(form);
} else {
    document.getElementById('app').appendChild(app);
    // How long the chosen center took to build and show, for checking the large one (D95).
    if (!TRIAL) {
        requestAnimationFrame(() => {
            window.kvellPreviewLoadMs = Math.round(performance.now() - started);
        });
    }
}

/**
 * FORM-30: #form=<key>, a key this page made, shows only the teacher's form in Kvell's place, as a teacher sees it
 * from the link; going back shows Kvell again, its records read again so Time off holds what was sent. Any other
 * address shows Kvell, as a form's address with no key shows nothing of the form elsewhere (FORM-25).
 */
let formShown = null;
function showForm() {
    const key = keyIn(window.location.hash);
    const holder = document.getElementById('app');
    const wanted = key && form.opens(key) ? key : null;
    if (formShown && formShown.dataset.key === wanted) return;
    if (formShown) {
        formShown.remove();
        formShown = null;
        for (const child of holder.children) child.hidden = false;
        app.data = projected(center.read());
    }
    if (!wanted) return;
    formShown = document.createElement('div');
    formShown.id = 'form';
    formShown.dataset.key = wanted;
    const page = createElement('c-kvell-time-off-form', { is: KvellTimeOffForm });
    page.today = TODAY;
    page.sendRequest = async (request) => {
        const answer = await form.send(wanted, request);
        if (storage) await storage.flush();
        return answer;
    };
    formShown.append(page);
    for (const child of holder.children) child.hidden = true;
    holder.append(formShown);
    window.scrollTo(0, 0);
}
if (!alone) window.addEventListener('hashchange', showForm);

/** A picker beside the title, in the page's bar (D254, its look in core/build/page.css), that reloads the preview with another example center. */
function showPicker(chosen) {
    const header = document.querySelector('[data-preview-tools]') ?? document.querySelector('header');
    const label = document.createElement('label');
    label.className = 'picker';
    const words = document.createElement('span');
    words.className = 'picker-words';
    words.textContent = 'Example center';
    label.append(words);
    const select = document.createElement('select');
    if (COMBINED) select.title = 'Changing example resets both departments';
    for (const [k, c] of Object.entries(EXAMPLE_CENTERS)) select.append(new Option(c.label, k, false, k === chosen && !several));
    select.append(new Option('Three locations', LOCATIONS_KEY, false, several));
    // The 30-room test fixture is never listed (D274); opened by its key outside the trial, the picker names it, chosen.
    if (!TRIAL && new URLSearchParams(window.location.search).get('center') === 'thirty-rooms') select.append(new Option('30-room test fixture', 'thirty-rooms', false, true));
    if (!TRIAL && accessAs) select.append(new Option('People and access', 'access', false, true));
    if (!TRIAL && joinedAs) select.append(new Option('One person, two departments', 'joined', false, true));
    if (COMBINED) {
        select.append(new Option('People and access', 'access', false, Boolean(accessAs)));
        select.append(new Option('Shared staff', 'joined-both', false, Boolean(joinedAs)));
    }
    if (!TRIAL && moving) select.append(new Option('The move to People and access', moving, false, true));
    select.addEventListener('change', () => {
        const url = new URL(window.location.href);
        url.searchParams.set('center', select.value);
        window.location.assign(url);
    });
    label.append(select);
    header.append(label);

}

// Preview only: ?other=1 plays a second admin, Jordan, adding two covers a few seconds after the
// page opens, through the same door, so the notice for changes made elsewhere (D93) can be seen.
if (!TRIAL && new URLSearchParams(window.location.search).get('other')) {
    setTimeout(() => {
        const held = center.data();
        const free = held.teachers.filter((t) => t.role === 'float').slice(0, 2);
        const room = held.rooms[3];
        const made = door.history.length;
        for (const [i, t] of free.entries()) {
            const change = { type: 'addCover', cover: { teacherId: t.id, roomId: room.id, date: SHOWN, start: i ? '13:00' : '09:00', end: i ? '14:00' : '10:00' } };
            door.apply({ ...describeChange(change, held), seen: door.now(), words: held.words ?? {}, steps: toDoorSteps(change, held) }, { by: JORDAN });
        }
        const arrived = center.history().slice(0, door.history.length - made);
        app.data = projected(center.read());
        app.notice = { text: noticeOf(arrived, ME, app.data.words) };
    }, 3000);
}

/** A few changes made earlier on the shown day by another admin, so History has something to show. */
function earlierToday(center) {
    const cover = center.covers.find((c) => c.date === SHOWN);
    const absence = center.absences.find((a) => a.date === SHOWN);
    const at = (clock) => new Date(`${SHOWN}T${clock}:00-05:00`).toISOString();
    const made = [
        absence && { change: { type: 'saveRecord', kind: 'absence', record: { ...absence, id: undefined } }, at: at('07:12') },
        cover && { change: { type: 'addCover', cover }, at: at('07:41') },
        center.rooms[0] && { change: { type: 'saveRecord', kind: 'room', record: { id: center.rooms[0].id, childCount: center.rooms[0].childCount } }, at: at('08:05') }
    ].filter(Boolean);
    return made.map((m, i) => ({ id: `h-early-${i}`, byId: 'preview-jordan', by: 'Jordan', day: SHOWN, at: m.at, undone: false, ...describeChange(m.change, center), records: [] })).reverse();
}

/** ?today=YYYY-MM-DD, a real date, outside the trial (D255); else null. */
function todayAsked() {
    const asked = TRIAL ? null : new URLSearchParams(window.location.search).get('today');
    if (!asked || !/^\d{4}-\d{2}-\d{2}$/.test(asked)) return null;
    const date = new Date(`${asked}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(asked) ? asked : null;
}

/** The computer's own date (D255). */
function localToday(now = new Date()) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// Combined preview only. Expose counts, never another department's records.
export function canCompare() {
    return !accessAs && !joinedAs && !several && !center.peopleAlone();
}
export function schoolWeek(week) {
    if (!canCompare()) return [];
    const data = projected(center.data());
    const now = clockIn(data.center?.timeZone, Date.now());
    return weekPlace({ data, today: TODAY, week, now }).days;
}

export { TODAY };
