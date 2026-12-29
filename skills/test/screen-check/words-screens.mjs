// What the words check (words.mjs) opens beside the screen check's own screens (screens.mjs), what shows that each
// opened, and what of those lists it leaves out, each with why.

/** Openings of its own: pop-ups and forms no picture is taken of. Same fields as a screen's in screens.mjs, `query` more of the address. */
export const MORE = [];
// A button in a component found by what it is, never by words that a sheet may change.
const press = (host, selector) => `{ const found = sr('${host}').querySelector('${selector}'); if (!found) throw new Error('no ${selector.replaceAll("'", '"')} in ${host}'); found.click(); await settle(); }`;
const go = (name) => `nav('${name}'); await settle();`;
// Typed into the search box.
const typed = (text) => `const box = sr('c-kvell-search').querySelector('input'); box.focus(); box.value = '${text}'; box.dispatchEvent(new Event('input', { bubbles: true })); await settle();`;
// Below 900px the app's own title row holds the way to another location; wider, the top bar.
const pickLocation = press('c-kvell-heading', '[data-action=location]');
const pickLocationNarrow = press('c-kvell-app', '[data-action=location]');
const coverage = `${go('Coverage')} view('rooms'); await settle();`;
const setupTab = (section) => `${go('Setup')} ${press('c-kvell-app', `[data-section=${section}]`)}`;
const bar = (re) => `clickText('c-kvell-app', ${re}); await settle();`;
const addRoom = `{ const b = [...sr('c-kvell-app').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Add ' + sheetSaid('room', 'room')); if (!b) throw new Error('no add'); b.click(); await settle(); }`;
const addAgeGroup = `{ const b = [...sr('c-kvell-app').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Add ' + sheetSaid('ageGroup', 'age group')); if (!b) throw new Error('no add'); b.click(); await settle(); }`;
const addTeacher = `{ const b = [...sr('c-kvell-app').querySelectorAll('button')].find((x) => x.textContent.trim() === 'Add ' + sheetSaid('teacher', 'teacher')); if (!b) throw new Error('no add'); b.click(); await settle(); }`;
// A made-up file chosen, as a person chooses one: what the screen then says of it is read.
const choose = (host, name, text) => `{ const inputs = deep(sr('${host}'), 'input[type=file]'); if (!inputs.length) throw new Error('no file input in ${host}'); const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(text)}], '${name}')); inputs[0].files = data.files; inputs[0].dispatchEvent(new Event('change', { bubbles: true })); await settle(); await settle(); }`;
const TEACHERS_FILE = 'Name,Role,Email\nWren Plumtree,under-zorp,wren@example.invalid\nOak Plumtree,mystery,oak@example.invalid\nWren Plumtree,drifter,\n,spare zorp,none\n';
const DATES_FILE = 'Date,Title\n2026-12-24,Early closing\n2027-01-01,Closed\nsomeday,Picnic\n';

MORE.push(
    { name: 'search', steps: typed('a'), phone: `${press('c-kvell-app', '[data-action=menu]')} ${typed('a')}` },
    { name: 'search-none', steps: typed('qqqq'), phone: `${press('c-kvell-app', '[data-action=menu]')} ${typed('qqqq')}` },
    { name: 'more-under', steps: `${coverage} ${press('c-kvell-daily-view', 'button.kv-mark-under')}` },
    { name: 'more-breaks', steps: `${coverage} ${press('c-kvell-early-breaks', '[data-action=early-breaks]')}` },
    { name: 'more-switch', steps: `${coverage} ${`const b = deep(document, '[data-action=switch-hours]')[0]; if (!b) throw new Error('no Switch hours'); b.click(); await settle();`}` },
    { name: 'more-choose-date', steps: `${coverage} ${press('c-kvell-app', '[data-action=choose-date]')}` },
    { name: 'more-block', steps: `${coverage} ${press('c-kvell-daily-view', 'button[aria-label*="7:30"]')}` },
    { name: 'more-add-room', steps: `${go('Rooms')} ${addRoom}` },
    { name: 'more-add-age-group', steps: `${go('Rooms')} ${addAgeGroup}` },
    { name: 'more-room', steps: `${go('Rooms')} ${press('c-kvell-rooms', 'button.kv-row[data-id=room-01]')}` },
    { name: 'more-add-teacher', steps: `${go('Teachers')} ${addTeacher}` },
    { name: 'more-meeting', steps: `${go('Calendar')} ${press('c-kvell-meetings', '[data-action=meeting-add]')} ${press('c-kvell-meetings', '[data-action=meeting-save]')}` },
    { name: 'more-program', steps: `${go('Calendar')} ${press('c-kvell-school-year', '[data-action=add-program]')} ${press('c-kvell-school-year', '[data-action=add-program-now]')}` },
    { name: 'more-program-open', steps: `${go('Calendar')} clickText('c-kvell-school-year', /^Saturday Family/); await settle();` },
    { name: 'more-date', steps: `${go('Calendar')} clickText('c-kvell-school-year', /^14$/); await settle();` },
    { name: 'more-special-day', steps: `${go('Calendar')} clickText('c-kvell-school-year', /^14$/); await settle(); ${press('c-kvell-school-year', '[data-action=add-special]')}` },
    { name: 'more-place-program', steps: `${go('Calendar')} clickText('c-kvell-school-year', /^14$/); await settle(); ${press('c-kvell-school-year', '[data-action=place-program]')}` },
    { name: 'more-dates-file', steps: `${go('Calendar')} ${choose('c-kvell-calendar-file-drop', 'dates.csv', DATES_FILE)}` },
    { name: 'more-add-request', steps: `${go('Time off')} ${bar('/^Add request/')} ${press('c-kvell-leave', '[data-action=save-request]')}` },
    { name: 'more-record-absence', steps: `${go('Time off')} ${bar('/^Record absence/')}` },
    { name: 'more-request', steps: `${go('Time off')} clickText('c-kvell-leave', /^Cody Bramblecot/); await settle();` },
    { name: 'more-request-done', steps: `${go('Time off')} clickText('c-kvell-leave', /^Done/); await settle();` },
    { name: 'more-absences', steps: `${go('Time off')} clickText('c-kvell-leave', /^Absences/); await settle();` },
    { name: 'more-write', steps: `${go('To send')} ${bar('/^Write a message/')} ${press('c-kvell-write-message', '[data-action=create]')}` },
    { name: 'more-write-ready', steps: `${go('To send')} ${bar('/^Write a message/')} const t = sr('c-kvell-write-message').querySelector('[data-field=templateId]'); t.selectedIndex = 1; t.dispatchEvent(new Event('change', { bubbles: true })); await settle();` },
    { name: 'more-message', steps: `${go('To send')} clickText('c-kvell-to-send', /^Ellis Inkwillow/); await settle();` },
    { name: 'more-sent', steps: `${go('To send')} clickText('c-kvell-to-send', /^Sent and failed/); await settle();` },
    { name: 'more-words', steps: setupTab('words') },
    { name: 'more-reasons', steps: setupTab('reasons') },
    { name: 'more-wording', steps: `${setupTab('channels')} clickText('c-kvell-message-wording', /^A change to a day/); await settle();` },
    { name: 'more-wording-cover', steps: `${setupTab('channels')} clickText('c-kvell-message-wording', /^A cover in their/); await settle();` },
    { name: 'more-wording-time-off', steps: `${setupTab('channels')} clickText('c-kvell-message-wording', /^Time off not approved/); await settle();` },
    { name: 'more-wording-own', steps: `${setupTab('channels')} ${press('c-kvell-message-wording', '[data-action=add-own]')}` },
    { name: 'more-import', steps: setupTab('import') },
    { name: 'more-import-file', steps: `${setupTab('import')} ${choose('c-kvell-import', 'people.csv', TEACHERS_FILE)}` },
    { name: 'more-history', steps: setupTab('history') },
    { name: 'more-form-link', steps: `${go('Setup')} ${press('c-kvell-form-link', '[data-action=make-link]')}` },
    { name: 'more-add-location', steps: `${go('Setup')} ${press('c-kvell-setup', '[data-action=open-location]')}` },
    { name: 'more-first-file', center: 'empty', steps: choose('c-kvell-first-setup', 'people.csv', TEACHERS_FILE) },
    { name: 'more-locations', center: 'locations', steps: pickLocation, phone: pickLocationNarrow },
    { name: 'more-overview', center: 'locations', steps: `${pickLocation} ${press('c-kvell-heading', '[data-action=all-locations]')}`, phone: `${pickLocationNarrow} ${press('c-kvell-app', '[data-action=all-locations]')}` },
    // A location added and left empty, which can then be removed.
    { name: 'more-remove-location', steps: `${go('Setup')} ${press('c-kvell-setup', '[data-action=open-location]')} const name = sr('c-kvell-setup').querySelector('[data-field=newLocation]') ?? [...sr('c-kvell-setup').querySelectorAll('input[type=text], input:not([type])')].at(-1); name.value = 'Fernhollow'; name.dispatchEvent(new Event('input', { bubbles: true })); name.dispatchEvent(new Event('change', { bubbles: true })); await settle(); ${press('c-kvell-setup', '[data-action=add-location]')} await settle(); ${press('c-kvell-remove-location', '[data-action=remove-location]')}` },
    { name: 'more-teacher-form', query: '&form=1', steps: '' },
    { name: 'more-teacher-form-empty', query: '&form=1', steps: `const b = [...sr('c-kvell-time-off-form').querySelectorAll('button')].at(-1); b.click(); await settle();` },
    { name: 'more-year-alone', query: '&screen=year', steps: '' },
    // A send that fails for want of an address, as the door says it when the address went after the draft was made:
    // the screens won't press Send then, so the change is given to the app as a screen gives one.
    { name: 'more-no-email', steps: `const host = deep(document, 'c-kvell-app')[0]; const save = async (change) => { host.dispatchEvent(new CustomEvent('save', { detail: { change } })); await settle(); await settle(); };
        await save({ type: 'saveRecord', kind: 'message', record: { id: 'ms-03', channel: 'email' } }); await save({ type: 'sendMessages', ids: ['ms-03'] });
        ${go('To send')} clickText('c-kvell-to-send', /^Sent and failed/); await settle(); ${press('c-kvell-to-send', 'button.kv-row[data-id=ms-03]')}` },
    // Someone who left, given a special program's name, so the erase warning says a program here has the same name.
    { name: 'more-same-program', center: 'messy', steps: `const host = deep(document, 'c-kvell-app')[0]; const gone = host.data.teachers.find((t) => t.active === false); 
        host.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'program', record: { name: gone.name, staffNeeded: 1, active: true } } } })); await settle(); await settle();
        ${go('Teachers')} await openStaffRecord([...sr('c-kvell-teachers').querySelectorAll('button.teacher')].find(row => row.dataset.id === gone.id)); ${press('c-kvell-teacher-card', '[data-fold=erase]')} ${press('c-kvell-erase-person', '[data-action=erase]')}` }
);
MORE.forEach((m) => {
    m.wide = m.steps;
    m.phone ??= m.steps;
});

/**
 * By an opening's name, what must be showing once its steps are done: something the opening itself brings, never the
 * screen that holds it. `component >> selector` is looked for in that component. words.mjs also checks that none of it
 * was showing before the last click.
 */
export const SHOWS = {
    'search': 'c-kvell-search >> [role=option]',
    'search-none': 'c-kvell-search >> p.none',
    'more-under': 'c-kvell-room-popup >> [data-action=mark-fine]',
    'more-breaks': 'c-kvell-early-breaks >> [data-action=early-save]',
    'more-switch': 'c-kvell-shift-switch >> [data-action=switch-save]',
    'more-choose-date': 'c-kvell-month-days >> [data-value="2026-12-07"]',
    'more-block': 'c-kvell-room-popup >> [data-action=ask-remove]',
    'more-add-room': 'c-kvell-rooms >> [data-note=no-age-group]',
    'more-add-age-group': 'c-kvell-rooms >> [data-action=add-new]',
    'more-room': 'c-kvell-rooms >> [data-action=open-week]',
    'more-add-teacher': 'c-kvell-teacher-card >> [data-fold=contact]',
    'more-meeting': 'c-kvell-meetings >> [role=alert]',
    'more-program': 'c-kvell-school-year >> [role=alert]',
    'more-program-open': 'c-kvell-school-year >> [data-action=place-day]',
    'more-date': 'c-kvell-school-year >> [data-action=add-special]',
    'more-special-day': 'c-kvell-special-day-editor >> [data-special=label]',
    'more-place-program': 'c-kvell-school-year >> [data-place=programId]',
    'more-dates-file': 'c-kvell-calendar-file-drop >> [data-action=add-days]',
    'more-add-request': 'c-kvell-leave >> [data-panel=add] [role=alert]',
    'more-record-absence': 'c-kvell-leave >> [data-panel=record]',
    'more-request': 'c-kvell-leave >> [data-panel=request]',
    'more-request-done': 'c-kvell-leave >> [data-id=rq-03]',
    'more-absences': 'c-kvell-leave >> [role=tabpanel][data-section=absences]',
    'more-write': 'c-kvell-write-message >> .who[data-invalid=true]',
    'more-write-ready': 'c-kvell-write-message >> [data-preview=body]',
    'more-message': 'c-kvell-to-send >> [data-panel=message]',
    'more-sent': 'c-kvell-to-send >> [data-list=history]',
    'more-words': 'c-kvell-setup >> input[data-key=room]',
    'more-reasons': 'c-kvell-setup >> [data-list=reasons]',
    'more-wording': 'c-kvell-message-wording >> [data-token="{What changed}"]',
    'more-wording-cover': 'c-kvell-message-wording >> [data-token="{Covers in their room}"]',
    'more-wording-time-off': 'c-kvell-message-wording >> [data-token="{Center contact}"]',
    'more-wording-own': 'c-kvell-message-wording >> [data-field=fields]',
    'more-import': 'c-kvell-import >> [data-action=choose]',
    'more-import-file': 'c-kvell-import >> [data-action=start-over]',
    'more-history': ['c-kvell-history >> [data-nav=previous]', 'c-kvell-file-panel >> [data-action=save-file]'],
    'more-form-link': 'c-kvell-form-link >> [data-action=copy-link]',
    'more-add-location': 'c-kvell-setup >> [data-action=add-location]',
    'more-first-file': 'c-kvell-first-setup >> [data-card=center]',
    'more-locations': '[data-action=all-locations]',
    'more-overview': 'c-kvell-overview >> [data-count=cover]',
    'more-remove-location': 'c-kvell-remove-location >> [data-action=remove-location-yes]',
    'more-teacher-form': 'c-kvell-time-off-form >> [data-error-for=email]',
    'more-teacher-form-empty': 'c-kvell-time-off-form >> [data-error=email]',
    'more-year-alone': 'c-kvell-school-year >> [data-month]',
    'more-no-email': 'c-kvell-to-send >> [data-panel=message]',
    'more-same-program': 'c-kvell-erase-person >> [data-part=name-left]',
    'page': 'c-kvell-nav',
    'today': 'c-kvell-home',
    'today-stand-in': 'c-kvell-stand-in >> [data-action=details]',
    'today-shifts': 'c-kvell-stand-in-day',
    'today-requests': 'c-kvell-leave >> [data-panel=request]',
    'today-out': 'c-kvell-home >> [data-panel=sheet][data-sheet=out]',
    'today-messages': 'c-kvell-to-send',
    'coverage-day': 'c-kvell-daily-view',
    'coverage-day-cycle': ['c-kvell-daily-view', 'c-kvell-cycle-week'],
    'teachers-cycle': 'c-kvell-teacher-card >> [data-action=close-block]',
    'calendar-cycle': 'c-kvell-meetings >> .meeting-form',
    'menu-folded': 'c-kvell-nav >> [data-action=fold][aria-expanded=false]',
    'coverage-week': 'c-kvell-calendar',
    'coverage-month': 'c-kvell-calendar',
    'calendar': 'c-kvell-school-year',
    'rooms': 'c-kvell-rooms',
    'teachers-person': 'c-kvell-teacher-card',
    'teachers-erase': 'c-kvell-erase-person >> [data-part=goes]',
    'teachers-erase-place': 'c-kvell-erase-person >> [data-part=places]',
    'teachers-erased': 'c-kvell-teacher-card >> [data-erased]',
    'teachers-erase-in-the-way': 'c-kvell-erase-person',
    'teacher-week': 'c-kvell-teacher-week',
    'today-week-moved': '[data-nav=today]',
    'teacher-week-moved': '[data-nav=today]',
    'room-week-moved': '[data-nav=today]',
    'time-off': 'c-kvell-leave',
    'time-off-absences': 'c-kvell-leave >> [role=tabpanel][data-section=absences]',
    'to-send': 'c-kvell-to-send',
    'first-setup': 'c-kvell-first-setup',
    'first-setup-cards': 'c-kvell-first-setup >> [data-form=center]',
    'people': 'c-kvell-people',
    'people-decide': 'c-kvell-people >> [data-action=approve]',
    'people-remove': 'c-kvell-people >> [data-action=take-yes]',
    'people-end': 'c-kvell-people >> [data-action=take-yes]',
    'people-step-down': 'c-kvell-people >> [data-action=take-yes]',
    'people-name-out': 'c-kvell-people >> [data-action=take-yes]',
    'people-to-see': 'c-kvell-people',
    'people-ask': 'c-kvell-people',
    'people-erase': 'c-kvell-erase-person >> [data-part=goes]',
    'away-day': '[data-nav=today]',
    'away-pop-up': 'c-kvell-room-popup >> [data-action=put-in]',
    'away-stand-in': 'c-kvell-stand-in',
    'away-out': 'c-kvell-home >> [data-list=away]',
    'away-teacher-week': 'c-kvell-teacher-week',
    'away-card': 'c-kvell-teacher-card >> [data-glance-day]',
    'away-coverage-week': 'c-kvell-calendar',
    'away-hours': 'c-kvell-payroll-hours >> [data-table=days]',
    'away-older': 'c-kvell-teacher-week',
    'away-older-pop-up': 'c-kvell-room-popup >> [data-action=put-in]',
    'person-two-cards': 'c-kvell-one-person',
    'person-joined': 'c-kvell-also-works',
    'person-apart': 'c-kvell-also-works >> [data-action=apart]',
    'person-days': 'c-kvell-teacher-card >> [data-field=firstDay]',
    'person-erase': 'c-kvell-erase-person >> [data-part=elsewhere]',
    'person-erase-people': 'c-kvell-erase-person >> [data-part=elsewhere]',
    'move-ordinary': 'c-kvell-move',
    'move': 'c-kvell-move',
    'move-ready': 'c-kvell-move',
    'move-done': 'c-kvell-move',
    'setup-move': 'c-kvell-setup',
    'setup-one-admin': 'c-kvell-setup',
    'setup': 'c-kvell-setup',
    'setup-history': 'c-kvell-history',
    'away-summary': 'c-kvell-daily-view',
    'history': 'c-kvell-history',
    'teachers': 'c-kvell-teachers',
    'plan-all-rooms': 'c-kvell-print-plan',
    'plan-summary': 'c-kvell-print-plan',
    'plan-summary-thirty-rooms': 'c-kvell-print-plan',
    // A printed page shows something else than its screen.
    'print coverage-day': 'c-kvell-print-plan',
    'print away-summary': 'c-kvell-print-plan',
    'print coverage-week': 'c-kvell-calendar',
    'print coverage-month': 'c-kvell-calendar'
};

/** Openings that are the screen Kvell is on already, so what they show is there before the last click. */
export const ALREADY_THERE = ['today', 'coverage-day', 'coverage-day-cycle'];

/** How much is opened in all, so an opening lost or skipped is seen; a new one is counted here. */
export const OPENED = { screens: 166, popups: 22, prints: 16 };

/** Screens of screens.mjs that a department with the strange sheet is not offered, each checked to be absent. */
export const NOT_OFFERED = { 'setup-new-year': 'no school year on its sheet (KIND-7)' };

/** Components with something to show that no opening reaches. */
export const NOT_OPENED = {
    'c-kvell-new-year': 'not offered without a school year (KIND-7)',
    'c-kvell-salesforce-app': "Salesforce's frame, which needs an org",
    'c-kvell-time-off-page': "the public form's page in Salesforce; the form itself is opened (more-teacher-form)",
    'c-kvell-who-opens': "Salesforce's Setup alone lists who opens a location"
};
