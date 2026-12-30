import { createElement } from 'lwc';
import App from 'c/kvellApp';
import Setup, { assignmentSetup } from 'c/kvellSetup';
import Calendar from 'c/kvellCalendar';
import Year from 'c/kvellSchoolYear';
import { MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';
import { clearPage, flushTask as flush } from 'kvell-test/testSupport';

const data = {
    center: { name: 'Day Camp', openTime: '08:30', closeTime: '16:30', openWeekdays: [1, 2, 3, 4, 5] },
    words: { center: 'Camp', room: 'group', rooms: 'groups' }, teachers: [], rooms: []
};
const tuesday = '2026-12-08';
const department = { records: data, key: 'day', name: 'Camp', title: 'Coverage', badges: { day: 2 } };
const coverage = { date: NEXT_MONDAY, start: MONDAY, today: MONDAY, view: 'rooms', summary: 'Next Monday\nMaples: Alex' };
const q = (el, selector) => el.shadowRoot.querySelector(selector);
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const fire = (el, name, detail) => el.dispatchEvent(new CustomEvent(name, { detail }));
const key = (el, value) => el.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true }));
function listen(el, name) {
    const calls = [];
    el.addEventListener(name, event => calls.push(event.detail));
    return calls;
}
async function mount(el) {
    document.body.appendChild(el);
    await flush();
}
beforeEach(() => {
    window.matchMedia = jest.fn(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }));
});
afterEach(() => {
    clearPage();
    delete window.matchMedia;
    jest.restoreAllMocks();
});

test('Assignment coverage uses the frame tabs, date navigation, picker and selected roster for print', async () => {
    const el = createElement('c-kvell-app', { is: App });
    el.department = { ...department, coverage };
    const actions = listen(el, 'departmentaction');
    const print = jest.spyOn(window, 'print').mockImplementation(() => {});
    await mount(el);
    expect(q(el, '[data-view="rooms"]').getAttribute('aria-selected')).toBe('true');
    q(el, '[data-view="week"]').click();
    key(q(el, '[data-view="rooms"]'), 'End');
    el.department = { ...department, coverage: { ...coverage, view:'month' } };
    await flush();
    el.department = { ...department, coverage };
    await flush();
    for (const nav of ['previous', 'next', 'today']) q(el, '[data-nav="' + nav + '"]').click();
    q(el, '[data-action="choose-date"]').click();
    await flush();
    fire(q(el, 'c-kvell-month'), 'pick', { value: tuesday });
    expect(actions.map(a => [a.key, a.id])).toEqual([
        ['view','week'], ['view','month'], ['previous',undefined], ['next',undefined], ['today',undefined], ['pick',tuesday]
    ]);
    const nav = q(el, 'c-kvell-nav');
    fire(nav, 'navigate', { screen: 'setup' });
    fire(nav, 'tool', { key: 'history' });
    expect(actions.slice(-2).map(a => a.key)).toEqual(['setup', 'history']);
    fire(nav, 'tool', { key: 'print' });
    await flush();
    expect(print).toHaveBeenCalledTimes(1);
    expect(q(el, '.print-plan').textContent).toContain('Maples: Alex');
    window.dispatchEvent(new Event('afterprint'));
    el.department = { ...department, coverage: { ...coverage, summary: undefined } };
    await flush();
    expect(q(nav, '[data-tool="print"]').getAttribute('aria-disabled')).toBe('true');
    fire(nav,'tool',{ key:'print' });
    expect(print).toHaveBeenCalledTimes(1);
    el.department = { ...department, coverage: { ...coverage, view:'week' } };
    await flush();
    expect(q(nav,'[data-tool="print"]')).toBeNull();
    expect(q(el,'[data-view="week"]').getAttribute('aria-selected')).toBe('true');
});

test('SHOW-760 assignment decks expose only enabled routes and keep the draft on its own tab', async () => {
    const posts = assignmentSetup('Workshop', false);
    expect(posts.sections('setup', false).map(s => s.key)).toEqual(['setup', 'history']);
    for (const route of ['import', 'center', 'constructor', 'missing']) {
        expect(() => posts.sections(route, false)).toThrow(RangeError);
    }
    const camp = assignmentSetup('Camp', true);
    const el = createElement('c-kvell-app', { is: App });
    el.department = { ...department, key: 'setup', sections: camp.sections('import', true) };
    await mount(el);
    const tabs = () => all(el, '[data-section]').map(tab => [
        tab.dataset.section, tab.getAttribute('aria-label'), tab.tabIndex
    ]);
    expect(tabs()).toEqual([
        ['setup', 'Your Camp, Not saved yet', -1], ['import', 'Import', 0], ['history', 'History', -1]
    ]);
    el.department = { ...department, key: 'setup', sections: camp.sections('import', false) };
    await flush();
    expect(tabs()).toEqual([
        ['setup', 'Your Camp', -1], ['import', 'Import', 0], ['history', 'History', -1]
    ]);
    el.department = { ...department, key: 'setup', sections: camp.sections('setup', false) };
    await flush();
    expect(tabs()).toEqual([
        ['setup', 'Your Camp', 0], ['import', 'Import', -1], ['history', 'History', -1]
    ]);
});

test('Assignment Setup tab clicks and arrow keys route through the frame', async () => {
    const el = createElement('c-kvell-app', { is: App });
    const sections = ['Setup','Import','History'].map((label,i)=>({key:label,label,current:i===0?'true':null,unsaved:''}));
    el.department = { ...department, key:'setup', title:'Setup', sections };
    const actions = listen(el,'departmentaction');
    await mount(el);
    key(q(el,'[data-section="Setup"]'),'ArrowRight');
    el.department = { ...el.department, sections:sections.map(s=>({...s,current:s.key==='Import'?'true':null})) };
    await flush();
    q(el,'[data-section="History"]').click();
    expect(actions.map(a=>a.key)).toEqual(['Import','History']);
    el.department = { ...department, key:'leave', title:'Time off', bar:{actions:[{key:'add',label:'Add'}]} };
    await flush();
    q(el,'[data-bar="add"]').click();
    expect(actions.at(-1).key).toBe('add');
});

test('The same Setup fields retain edits and breaks without writing early childhood settings', async () => {
    const el = createElement('c-kvell-setup', { is: Setup });
    el.assignmentSection = 'setup';
    el.assignmentPeriod = 'Eight weeks';
    el.today = MONDAY;
    el.data = data;
    const settings = listen(el,'assignmentsettings');
    const saves = listen(el,'save');
    await mount(el);
    const name = q(el,'[data-field="name"]');
    expect(name.value).toBe('Day Camp');
    name.value = 'Willow';
    fire(name,'input');
    fire(name,'change');
    expect(settings[0]).toEqual({name:'Willow',start:'08:30',end:'16:30',breaks:0});
    const breaks = q(el,'select');
    breaks.value = '2';
    fire(breaks,'change');
    await flush();
    expect(settings[1].breaks).toBe(2);
    expect(q(el,'[data-field="name"]').value).toBe('Willow');
    expect(saves).toEqual([]);
    el.assignmentSection = 'history';
    await flush();
    expect(q(el,'c-kvell-history')).not.toBeNull();
    expect(q(el,'c-kvell-file-panel')).toBeNull();
    el.assignmentSection = 'import';
    await flush();
    expect(q(el,'c-kvell-history')).toBeNull();
    expect(q(el,'c-kvell-import')).toBeNull();
});

test('Season calendar exposes only scheduled dates, including the January boundary', async () => {
    const year = createElement('c-kvell-school-year', { is: Year });
    const dates = ['2026-12-31','2027-01-01'];
    year.season = { dates, title:'Winter session' };
    year.today = MONDAY;
    year.data = data;
    const opens = listen(year,'openday');
    await mount(year);
    expect(q(year,'.year-title').textContent).toBe('Winter session');
    const buttons=all(year,'button[data-date]');
    expect(buttons.map(b=>b.dataset.date)).toEqual(dates.slice(0,1));
    year.stepMonth('next');
    await flush();
    const january=all(year,'button[data-date]');
    expect(january.map(b=>b.dataset.date)).toEqual(dates.slice(1));
    january[0].click();
    expect(opens).toEqual([{date:dates[1]}]);
    expect(q(year,'[data-action="add-program"]')).toBeNull();
});

test('Week and month count assignment gaps, keep closed dates disabled and open the selected date', async () => {
    const el = createElement('c-kvell-calendar', { is: Calendar });
    el.assignmentDays = { [MONDAY]:{missing:['Maples'],out:['Drew']}, [tuesday]:{missing:[],out:[]} };
    el.data = data;
    el.today = MONDAY;
    el.date = MONDAY;
    el.kind = 'week';
    const opens=listen(el,'openday');
    await mount(el);
    expect(q(el,'[data-week-summary]').textContent).toBe('Short on 1 of 2 days');
    expect(q(el,'[data-date="'+MONDAY+'"]').textContent).toContain('Maples');
    expect(q(el,'[data-date="'+MONDAY+'"]').textContent).toContain('Drew');
    expect(all(el,'button:enabled')).toHaveLength(2);
    el.kind='month';
    await flush();
    expect(q(el,'[data-date="'+MONDAY+'"]').textContent).toContain('1 short');
    const second=q(el,'[data-date="'+tuesday+'"]');
    expect(second.textContent).toContain('Fully staffed');
    key(second,'Home');
    await flush();
    expect(el.shadowRoot.activeElement.dataset.date).toBe(MONDAY);
    key(el.shadowRoot.activeElement,'End');
    await flush();
    expect(el.shadowRoot.activeElement.dataset.date).toBe(tuesday);
    second.click();
    expect(opens).toEqual([{date:tuesday}]);
});

test('Department access limits the rail, stale clicks and administrative tools independently', async () => {
    const el = createElement('c-kvell-app', {is: App});
    const camp = {key:'camp',label:'Camp',places:'Groups',pages:['day','rooms','teachers']};
    const desk = {key:'desk',label:'Front Desk',places:'Posts',pages:['teachers']};
    const directory = {center:'Center',active:'camp',departments:[camp,desk],administration:['setup','people','history']};
    el.directory = directory;
    el.department = department;
    const visits = listen(el, 'visitdepartment');
    const actions = listen(el, 'departmentaction');
    await mount(el);
    const nav = q(el,'c-kvell-nav');
    expect(q(nav,'[data-screen="people"]')).toBeNull();
    expect(q(nav,'[data-screen="home"]')).toBeNull();
    expect(q(nav,'[data-tool="history"]')).toBeTruthy();
    expect(q(nav,'[data-department="camp"]').getAttribute('aria-expanded')).toBe('true');
    q(nav,'[data-department="desk"]').click();
    await flush();
    expect(all(nav,'[aria-expanded="true"][data-department]')).toHaveLength(2);
    expect(all(nav,'[data-destination]')).toHaveLength(1);
    q(nav,'[data-destination="desk"]').click();
    expect(visits).toEqual([{destination:'desk',page:'teachers',menu:{expanded:['camp','desk'],scroll:0}}]);
    el.department = {...department,owner:true};
    await flush();
    expect(q(nav,'[data-screen="people"]')).toBeTruthy();
    el.directory = {...directory,departments:[camp],administration:[]};
    await flush();
    expect(q(nav,'[data-department="desk"]')).toBeNull();
    expect(q(nav,'[data-screen="people"],[data-screen="setup"],[data-tool="history"]')).toBeNull();
    expect(nav.shadowRoot.textContent).not.toContain('Administration');
    fire(nav,'navigate',{screen:'people'});
    fire(nav,'navigate',{screen:'setup'});
    fire(nav,'tool',{key:'history'});
    expect(actions).toHaveLength(0);
    q(nav,'[data-department="camp"]').click();
    await flush();
    expect(q(nav,'[data-screen="rooms"]')).toBeNull();
    expect(q(nav,'[data-screen="day"]')).toBeTruthy();
});

test('A restricted director cannot open staff through search or history through Setup tabs', async () => {
    const el = createElement('c-kvell-app', {is: App});
    const sections = ['setup','history','import'].map(key => ({key,label:key,current:key==='setup'?'true':null,unsaved:''}));
    el.department = {...department,key:'setup',sections,records:{...data,teachers:[{id:'1',name:'Demo'}]}};
    el.directory = {center:'Center',active:'camp',administration:['setup'],
        departments:[{key:'camp',label:'Camp',places:'Groups',pages:['rooms']}]};
    const actions = listen(el,'departmentaction');
    await mount(el);
    expect(q(el,'[data-section="history"]')).toBeNull();
    const heading = q(el,'c-kvell-heading') || q(el,'c-kvell-search');
    expect(heading.teachers).toEqual([]);
    fire(heading,'choose',{kind:'teacher',id:'1'});
    expect(actions).toEqual([]);
    key(q(el,'[data-section="setup"]'),'ArrowRight');
    expect(actions.map(a=>a.key)).toEqual(['import']);
    q(el,'[aria-label="Previous section"]').click();
    q(el,'[aria-label="Next section"]').click();
    q(el,'.kv-deck-footer button').click();
    expect(actions.map(a=>a.key)).toEqual(['import','import','import','import']);
});

test('D356 department Staff search and Coverage share the active department access boundary', async () => {
    const el = createElement('c-kvell-app', { is: App });
    const teachers = [{ id: '1', name: 'Demo' }];
    const camp = { key: 'camp', label: 'Camp', places: 'Groups', pages: ['day', 'teachers'] };
    el.department = { ...department, key: 'teachers', records: { ...data, teachers } };
    el.directory = { center: 'Center', active: 'camp', administration: [], departments: [camp] };
    await mount(el);
    const queries = listen(el, 'departmentquery');
    fire(q(el, 'c-kvell-heading') || q(el, 'c-kvell-search'), 'query', { text: 'Demo' });
    expect(queries).toEqual([{ text: 'Demo' }]);
    el.department = { ...department, coverage, records: { ...data, teachers } };
    await flush();
    expect(el.coverageRoster).toEqual(teachers);
    el.directory = { ...el.directory, departments: [{ ...camp, pages: ['day'] }] };
    await flush();
    expect(el.coverageRoster).toBeUndefined();
});

test.each(['leave', 'tosend'])('SHOW-641 %s chooses a department day from This week without opening the home panels', async screen => {
    const el = createElement('c-kvell-app', { is: App });
    const queueWeek = { today: MONDAY, days: [
        { date: MONDAY, name: 'Mon', line: 'All posts covered', missing: [], chosen: true },
        { date: tuesday, name: 'Tue', line: '1 below target', missing: ['1'], chosen: false }
    ] };
    el.department = { ...department, key: screen, queueWeek };
    const actions = listen(el, 'departmentaction');
    await mount(el);
    const strip = q(el, 'c-kvell-home');
    expect(strip).toBeTruthy();
    expect(q(strip, '[data-panel="rooms"], .week-actions')).toBeNull();
    const buttons = all(strip, '[aria-label="Days"] button');
    expect(buttons.map(b => [b.tabIndex, b.textContent.trim()])).toEqual([
        [0, 'Mon7CoveredAll posts covered'], [-1, 'Tue81 short1 below target']
    ]);
    key(buttons[0], 'ArrowRight');
    await flush();
    expect(buttons[1].tabIndex).toBe(0);
    expect(actions).toEqual([]);
    buttons[1].click();
    expect(actions).toEqual([{ key: 'queue-day', id: tuesday }]);
    el.department = { ...department, key: 'teachers' };
    await flush();
    expect(q(el, 'c-kvell-home')).toBeNull();
});
