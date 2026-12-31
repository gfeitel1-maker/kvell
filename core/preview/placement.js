import { previewSchedule } from '../../cloudflare/combined/previewSchedule.ts';
import { editOrganization } from '../../cloudflare/combined/organizationEditor.ts';
import { previewDirectory } from '../../cloudflare/combined/previewDirectory.ts';
// Only the preview host creates custom elements. Both departments mount the same screens.
import { createElement } from 'lwc';
import DailyView from 'c/kvellDailyView';
import Calendar from 'c/kvellCalendar';
import SchoolYear from 'c/kvellSchoolYear';
import { historyDates } from 'c/kvellHistory';
import Setup, { assignmentSetup } from 'c/kvellSetup';
import DayLine from 'c/kvellDayLine';
import ShiftSwitch from 'c/kvellShiftSwitch';
import TimeOffForm from 'c/kvellTimeOffForm';
import Leave from 'c/kvellLeave';
import ToSend from 'c/kvellToSend';
import App from 'c/kvellApp';
import Home from 'c/kvellHome';
import Rooms from 'c/kvellRooms';
import Teachers from 'c/kvellTeachers';
import Placements from 'c/kvellUsualRooms';
import { wallTime } from '../../cloudflare/combined/staffPlan.ts';
import { clock, shortDate, toMinutes, toTime } from 'c/kvellDateTime';
import { rulesReady } from 'c/kvellRules';
import { refreshSchool, canCompare, schoolWeek } from './app';
import { needsCampCheck, projectSchool, saveSchool, sharedStaffing } from '../../cloudflare/combined/shared.ts';
import { SCREENS, PEOPLE, labelOf } from '../screens/lwc/kvellApp/screens.ts';
import { edition, withVerifiedPlan, outputPlan, startWorkspace, refreshCamp, directorWeek, profile, campWords, roomMonday } from '../../cloudflare/combined/staffing.ts';

await rulesReady();
const frame = createElement('c-kvell-app', { is: App });
// Labels and route order belong to the same registry that drives the application rail.
const pages = Object.fromEntries(SCREENS.filter(route => route.group).map(route => [
    route.key, route.key === PEOPLE ? 'Owner review' : labelOf(route, campWords)
]));
const setup = assignmentSetup(campWords.center, profile.canImport);
let navigate;
let rooms;
frame.addEventListener('departmentquery', ({ detail }) => {
    const view = frame.querySelector('c-kvell-teachers, c-kvell-rooms');
    if (view) view.query = detail.text;
});
const filters = new Map();
frame.addEventListener('boardresize', () => {
    const actions = frame.querySelector('[data-open-places]');
    if (actions) actions.slot = frame.dayActionSlot;
});
frame.addEventListener('departmentaction', ({ detail: { key, id } }) => navigate(key, id));
// Use the existing relief editor so time checks, eligibility and save handling remain identical.
function openInterval(daily, { roomId, start, end }, offset) {
    const room = daily.plan.rooms.find(r => r.roomId === roomId);
    if (!room || !start || !end) return false;
    // Weekly gaps already use opening-day hours. Only the second daily grid resets at midnight.
    const from = offset ? toTime(toMinutes(start) + offset) : start;
    const until = offset ? toTime(toMinutes(end) + offset) : end;
    const editor = [...document.querySelectorAll('[data-post-relief]')].find(({ dataset: d }) =>
        d.postRelief === roomId && d.from <= from && d.until >= until);
    const group = [...document.querySelectorAll('[data-group-relief]')].find(n => n.dataset.groupRelief === roomId);
    const item = editor || group;
    if (!item) return false;
    const displayStart = wallTime(start);
    const displayEnd = wallTime(end);
    const form = item.querySelector('form');
    const body = form || item;
    const marker = document.createComment('relief');
    const dialog = document.createElement('dialog');
    dialog.className = 'kv-card kv-dialog';
    dialog.dataset.start = displayStart;
    dialog.dataset.end = displayEnd;
    dialog.dataset.roomId = roomId;
    const header = document.createElement('div');
    header.className = 'kv-dialog-head';
    const heading = document.createElement('h2');
    heading.className = 'kv-panel-title';
    heading.textContent = room.name;
    const title = document.createElement('div');
    const time = document.createElement('p');
    time.className = 'kv-dialog-sub';
    time.textContent = clock(displayStart) + '–' + clock(displayEnd);
    title.append(heading, time);
    dialog.setAttribute('aria-label', room.name + ' ' + time.textContent);
    const close = document.createElement('button');
    close.className = 'kv-button kv-button_secondary';
    close.textContent = 'Close';
    close.onclick = () => dialog.close();
    header.append(title, close);
    const content = document.createElement('div');
    content.className = 'kv-dialog-body';
    if (group) {
        const note = document.createElement('p');
        note.className = 'kv-small-muted';
        note.textContent = 'Counselor moves apply to the whole day.';
        content.append(note);
    }
    body.before(marker);
    const previousLabel = form?.querySelector('button').textContent;
    const prior = form && [...form.elements].map(control => control.value);
    const fields = document.createElement('div');
    if (form) {
        form.reset();
        form.querySelector('button').textContent = 'Assign staff';
        fields.className = 'kv-actions';
        form.className = 'kv-form';
        form.lastElementChild.before(fields);
        fields.append(form.elements.namedItem('start').closest('label'), form.elements.namedItem('end').closest('label'));
        form.elements.namedItem('start').value = displayStart;
        form.elements.namedItem('end').value = displayEnd;
    }
    const error = document.createElement('span');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    content.append(body, error);
    dialog.append(header, content);
    document.getElementById('content').append(dialog);
    dialog.onclose = () => {
        if (form) {
            fields.replaceWith(...fields.children);
            form.querySelector('button').textContent = previousLabel;
            form.className = 'kv-actions';
            [...form.elements].forEach((control, i) => { control.value = prior[i]; });
        }
        marker.replaceWith(body);
        dialog.remove();
        if (daily.isConnected) daily.focusStretch(offset === undefined ? { roomId } : { roomId, start, end });
    };
    dialog.showModal();
    form?.querySelector('select')?.focus();
    return true;
}

function printPlan(planText) {
    const print = document.createElement('iframe');
    print.title = 'Daily plan';
    document.body.append(print);
    try {
        const doc = print.contentDocument;
        // Inherit the same page margins, tokens and type as Coverage.
        doc.head.append(document.head.querySelector('style').cloneNode(true));
        for (const text of planText.split('\n')) {
            const line = doc.createElement('div');
            line.className = 'kv-label';
            line.textContent = text;
            doc.body.append(line);
        }
        print.contentWindow.print();
    } finally { print.remove(); }
}
// Native print cannot wait for a room read. The explicit Print day action
// uses the same checked, isolated output as the weekly screen.
let daySummary;
let blockedCoverage = false;
const campApp = document.getElementById('camp-app');
const printWarning = document.createElement('p');
printWarning.className = 'kv-label';
printWarning.textContent = 'Refresh staff availability before printing.';
window.addEventListener('beforeprint', () => {
    if (!blockedCoverage || !campApp.isConnected) return;
    campApp.hidden = true;
    campApp.after(printWarning);
});
window.addEventListener('afterprint', () => {
    if (!printWarning.parentNode) return;
    printWarning.remove();
    campApp.hidden = false;
});
let approvedLink;
frame.addEventListener('click', event => {
    if (!profile.shared || !needsCampCheck()) return;
    const path = event.composedPath();
    const tool = path.find(node => node.dataset?.tool === 'print');
    if (tool && daySummary && tool.getAttribute('aria-disabled') !== 'true') {
        event.preventDefault();
        event.stopImmediatePropagation();
        frame.shadowRoot.querySelector('[data-action="close-menu"]')?.click();
        void outputPlan(daySummary, 'print');
        return;
    }
    if (!path.some(node => node.localName === 'c-kvell-home')) return;
    const link = path.find(node => node.localName === 'a' && ['email','text'].includes(node.dataset.action));
    if (!link || approvedLink === link) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const href = link.href;
    // Both long variants can have the same paste-instruction href.
    const choice = link.getRootNode().querySelector('[data-plan]:checked');
    void withVerifiedPlan(() => {
        if (!link.isConnected || link.href !== href || !choice?.checked) return;
        // Resume the shared screen's own link and long-message fallback once.
        approvedLink = link;
        try { link.click(); } finally { approvedLink = undefined; }
    });
}, true);

// Capture the order once on entry. Rebuilding a day must not move the room just filled.
const dailyPriority = new Map();
// Department editors remount on each card. Keep refused settings in this deck only.
let setupDraft;
startWorkspace(
    key => Object.hasOwn(pages, key) || setup.label(key) !== undefined,
    ({ target, owner, submitRequest, grid, receipt, revert, breaks, onSettings, season, coverageView, assignmentDays, initialDay, currentDate, history: entries, screen, data, today, days, blocked, plan, onSelect, onMove, onDay, onQueue, week, name, onNavigate }) => {
        if (screen !== 'rooms' || !target) filters.clear();
        let historyView;
        let seasonView;
        let toolbar;
        const bind = view => {
            toolbar = view;
            view.addEventListener('bar', event => {
                if (view.isConnected) frame.department = { ...frame.department, bar: event.detail };
            });
        };
        navigate = (key, id) => {
            if (seasonView && ['previous', 'next'].includes(key)) return seasonView.stepMonth(key);
            if (key === 'queue-day') return onDay(id);
            if (historyView && ['previous', 'next', 'today'].includes(key)) {
                const dates = historyDates(historyView.historyDay, currentDate, key);
                historyView.historyDay = dates.day;
                frame.department = { ...frame.department, dates };
                return;
            }
            if (key === 'timeline') {
                for (const daily of frame.querySelectorAll('c-kvell-daily-view')) daily.timeline = id === 'on';
                return;
            }
            if (key === 'shared-staffing') return openRoom();
            if (toolbar && frame.department.bar?.actions?.some(action => action.key === key)) {
                toolbar.barAction(key);
                return;
            }
            if (rooms && id !== undefined && (key === 'day' || key === 'ageGroup')) {
                rooms.barPick(key, id);
                filters.set(key, id);
            } else if (key === 'add-room') onNavigate(key, filters.get('ageGroup'));
            else onNavigate(key, id);
        };
        rooms = null;
        const setupLabel = setup.label(screen);
        const key = setupLabel !== undefined ? 'setup' : screen;
        if (!Object.hasOwn(pages, key)) throw new Error('Unknown department screen');
        blockedCoverage = key === 'day' && blocked;
        daySummary = key === 'day' && target && !blocked ? plan.summary : undefined;
        const summary = daySummary && profile.shared && needsCampCheck()
            ? 'Use Print day to verify shared staffing before printing.' : daySummary;
        const coverage = key === 'day' && target ? { date: today, today: currentDate, start: initialDay, view: coverageView, timelineAvailable: Boolean(grid?.length), summary } : undefined;
        if (key !== 'setup' || !target) setupDraft = undefined;
        const sections = key === 'setup' && target ? setup.sections(screen, Boolean(setupDraft)) : undefined;
        const deck = screen === 'history' && !setupDraft ? undefined : sections;
        document.getElementById('workspace').slot = coverage ? 'coverage' : deck ? 'setup' : '';
        frame.querySelector(':scope > [data-open-places]')?.remove();
        const weekStrip = () => ({ today: currentDate, days: days.map(d => ({ ...d, name: shortDate(d.date, currentDate) })) });
        frame.department = {
            coverage, sections: deck, owner,
            queueWeek: data.center && (key === 'leave' || key === 'tosend') ? weekStrip() : undefined,
            name,
            title: setupLabel && screen !== key ? setupLabel : pages[key],
            key,
            records: data,
            bar: null,
            badges: {
                day: days.find(d => d.chosen).missing.length,
                leave: data.requests?.filter(r => r.status === 'new').length,
                tosend: data.messages?.filter(m => m.status === 'draft').length,
            },
            dates: screen === 'history' ? historyDates(currentDate, currentDate) : ['home', 'calendar', 'leave', 'tosend'].includes(key)
                ? {
                      label: week,
                      previous: 'Previous week',
                      next: 'Next week',
                      group: 'Choose a week',
                      today: 'Today',
                      away: !days.some(d => d.date === initialDay),
                  }
                : null,
        };
        if (!frame.isConnected) {
            frame.append(document.getElementById('workspace'));
            document.getElementById('camp-app').append(frame);
        }
        if (!target) return;
        const connect = view => {
            // Answer the same save token as the installed host. Text edits stay mounted
            // so the shared editor can finish saving before Send or a conflict choice.
            view.addEventListener('save', ({detail:{change}}) => {
                onQueue(change, (ok,said) => {
                    if (!change.token || !view.isConnected) return;
                    if (ok && (screen === 'tosend' || screen === 'leave')) {
                        view.data = {...data, messages:[...data.messages], requests:[...data.requests]};
                    }
                    view.saved = {token:change.token,ok,error:ok ? null : said,said:ok ? said : null};
                });
            });
            view.addEventListener('openday', ({ detail }) => {
                const gap = detail.view === 'week' && days.find(d => d.missing.length);
                onNavigate('day', gap ? gap.date : detail.date);
                if (!detail.roomId) return;
                const { roomId, start, end } = detail;
                const boards = document.querySelectorAll('c-kvell-daily-view');
                const daily = boards[start >= '24:00' ? 1 : 0];
                if (!daily || boards[0].plan.date !== detail.date) return;
                daily.focusRoom = roomId;
                // Give the frame its coverage slot before the modal takes keyboard focus.
                queueMicrotask(() => {
                    if (!daily.isConnected) return;
                    if (!start || !end || !openInterval(daily, detail)) daily.focusStretch({ roomId });
                });
            });
            view.addEventListener('navigate', ({ detail }) => {
                if (detail.screen === 'teacher') onNavigate('teachers', detail.teacherId);
                else if (Object.hasOwn(pages, detail.screen)) onNavigate(detail.screen);
            });
        };
        if (screen === 'calendar') {
            const year = createElement('c-kvell-school-year', { is: SchoolYear });
            year.season = season;
            year.today = currentDate;
            year.words = data.words;
            year.data = data;
            seasonView = year;
            year.addEventListener('monthchange', ({ detail }) => {
                if (year.isConnected) frame.department = { ...frame.department, dates: detail };
            });
            frame.department = { ...frame.department, dates: year.monthBar };
            connect(year);
            target.lastElementChild.slot = 'season';
            year.append(...target.childNodes);
            target.append(year);
            return;
        }
        if (sections) {
            const view = createElement('c-kvell-setup', { is: Setup });
            view.assignmentSection = screen;
            if (screen === 'history') {
                historyView = view;
                view.historyDay = currentDate;
            }
            view.assignmentPeriod = season.title + ' · ' + [0,4].map(i => new Date(Date.UTC(2024,0,profile.weekdays[i])).toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'})).join(' through ') +
                (profile.overnight ? ' · An earlier closing time ends the next day. Shifts and time off follow the opening date.' : '');
            view.breakIndex = breaks;
            view.addEventListener('assignmentsettings', async ({ detail }) => {
                setupDraft = detail;
                const accepted = await onSettings(detail);
                if (setupDraft !== detail) return;
                if (accepted) setupDraft = undefined;
                // The director may have changed tabs while the save was pending.
                const current = frame.department.sections?.find(section => section.current);
                if (current) frame.department = { ...frame.department, sections: setup.sections(current.key, !accepted) };
            });
            view.today = currentDate;
            view.data = data;
            if (screen === 'setup' && setupDraft) view.restoreSettings(setupDraft);
            view.addEventListener('needhistory', ({ detail: { day, area } }) => {
                view.history = { day, area, entries: entries.filter(e => e.day === day && (!area || e.area === area)) };
            });
            view.append(...target.childNodes);
            target.append(view);
            return;
        }
        if (assignmentDays) {
            const calendar = createElement('c-kvell-calendar', { is: Calendar });
            calendar.assignmentDays = assignmentDays;
            calendar.data = data;
            calendar.today = currentDate;
            calendar.date = today;
            calendar.kind = coverageView;
            connect(calendar);
            target.append(calendar);
            return;
        }
        if (coverage) {
            const shared = document.querySelector('[data-action="room"]');
            if (shared) {
                shared.hidden = !edition && !canCompare();
                shared.onclick = event => {
                    event.stopPropagation();
                    openRoom();
                };
            }
        }
        if (screen === 'leave' || screen === 'tosend') {
            const queue = screen === 'leave' ? createElement('c-kvell-leave', { is: Leave })
                : createElement('c-kvell-to-send', { is: ToSend });
            connect(queue);
            bind(queue);
            queue.today = today;
            queue.data = data;
            target.append(queue);
            return;
        }
        if (screen === 'home') {
            const home = createElement('c-kvell-home', { is: Home });
            home.assignmentWeek = { data, ...weekStrip(), blocked, plan };
            connect(home);
            home.addEventListener('printassignment', ({ detail }) => outputPlan(detail.text, 'print'));
            home.addEventListener('daychange', (e) => onDay(e.detail.date));
            target.append(home);
            return;
        }
        if (screen === 'rooms') {
            const view = createElement('c-kvell-rooms', { is: Rooms });
            rooms = view;
            view.assignmentEditor = true;
            view.today = today;
            view.data = data;
            for (const [pick, value] of filters) view.barPick(pick, value);
            view.addEventListener('bar', event => {
                if (view === rooms) frame.department = { ...frame.department, bar: event.detail };
            });
            view.addEventListener('placement', e => onMove(e.detail.teacherId, e.detail.roomId));
            view.addEventListener('openteacher', e => onSelect(e.detail.teacherId, e.detail.field));
            view.addEventListener('editassignment', ({ detail }) => onNavigate(detail.kind === 'room' ? 'rooms' : 'unit', detail.id));
            view.append(...target.childNodes);
            target.append(view);
            const input = target.querySelector('input[name="name"]');
            if (input) input.focus();
            return;
        }
        if (!grid || !dailyPriority.has(grid[0]?.date)) dailyPriority.clear();
        if (grid) {
            if (grid.length > 1) target.classList.add('kv-form');
            for (const plan of grid) {
                if (plan.date !== today) {
                    const date = document.createElement('h2');
                    date.className = 'kv-title';
                    date.textContent = 'After midnight · ' + shortDate(plan.date, today);
                    target.append(date);
                }
                const daily = createElement('c-kvell-daily-view', { is: DailyView });
                daily.managedView = true;
                daily.timeline = frame.timelineShown;
                daily.words = data.words;
                daily.roster = frame.coverageRoster;
                daily.addEventListener('navigate', ({ detail }) => {
                    if (daily.isConnected && detail.screen === 'teachers' && frame.coverageRoster?.some(p => p.id === detail.teacherId)) onSelect(detail.teacherId, detail.field);
                });
                daily.rooms = data.rooms;
                daily.ageGroups = data.ageGroups;
                if (!dailyPriority.has(plan.date)) dailyPriority.set(plan.date, plan.rooms.filter(room=>room.under.length).map(room=>room.roomId));
                daily.initialGaps = dailyPriority.get(plan.date);
                daily.plan = plan;
                if (receipt?.date === plan.date) {
                    daily.receipt = receipt;
                    daily.addEventListener('revertassignment', revert);
                    queueMicrotask(() => {
                        if (daily.isConnected) daily.focusStretch({roomId:receipt.roomId});
                    });
                }
                const tools = document.querySelector('[data-open-places]');
                if (tools && plan === grid[0]) {
                    tools.slot = frame.dayActionSlot;
                    tools.classList.add('kv-board-actions');
                    frame.append(tools);
                }
                const open = ({ detail }) => {
                    if (openInterval(daily, detail, plan.date === today ? 0 : 1440)) return;
                    const { roomId } = detail;
                    onNavigate('placements', roomId);
                    queueMicrotask(() => {
                        const board = document.querySelector('c-kvell-usual-rooms');
                        const column = board?.shadowRoot.querySelector('[data-column="' + roomId + '"]');
                        column?.scrollIntoView({ block: 'center', inline: 'center' });
                        column?.querySelector('button')?.focus();
                    });
                };
                for (const event of ['openroom', 'assigncover', 'showcovers']) daily.addEventListener(event, open);
                const line = createElement('c-kvell-day-line', { is: DayLine });
                const corner = createElement('c-kvell-shift-switch', { is: ShiftSwitch });
                corner.slot = 'corner';
                corner.corner = true;
                // Full-day assignment policy has no hourly switches or early break requests.
                for (const control of [line, corner]) {
                    control.date = plan.date;
                    control.today = currentDate;
                }
                daily.append(corner);
                target.append(line, daily);
            }
            return;
        }
        if (screen !== 'teachers' && screen !== 'day') throw new Error('Missing department view');
        const list = screen === 'teachers';
        const view = list
            ? createElement('c-kvell-teachers', { is: Teachers })
            : createElement('c-kvell-usual-rooms', { is: Placements });
        if (list) {
            view.assignmentEditor = true;
            const slot=target.querySelector('[data-request-form]');
            if(slot && submitRequest){
                const form=createElement('c-kvell-time-off-form',{is:TimeOffForm});
                form.today=currentDate;
                form.words=data.words;
                form.sendRequest=async request=>{
                    const answer=await submitRequest(request);
                    if(answer.outcome==='sent'){
                        const badges=frame.department.badges;
                        frame.department={...frame.department,badges:{...badges,leave:badges.leave+1}};
                    }
                    return answer;
                };
                slot.append(form);
            }
            view.addEventListener('bar', event => {
                if (view.isConnected) frame.department = { ...frame.department, bar: event.detail };
            });
            view.append(...target.childNodes);
        } else {
            view.assignmentOnly = true;
            view.addEventListener('placement', (e) => onMove(e.detail.teacherId, e.detail.roomId));
            view.addEventListener('openroom', event => onNavigate('rooms', event.detail.roomId));
        }
        view.today = today;
        view.data = data;
        view.addEventListener('openteacher', (e) => onSelect(e.detail.teacherId, e.detail.field));
        target.append(view);
        if (list) target.querySelector('input[name="name"]')?.focus();
    },
    printPlan,
);

// A fictional director can schedule the example departments. Installed hosts supply only their own scope.
const scheduling = ['home','day','calendar','leave','tosend','rooms','teachers'];
const catalog = JSON.parse(document.body.dataset.directory || '[]').map(d => ({...d, pages:scheduling}));
const activeKey = edition ? document.documentElement.dataset.edition : profile.posts ? 'front-desk' : 'camp';

function attachDirectory(app, active, localVisit) {
    if (!app) return;
    const accessible = () => catalog.length && (edition || (profile.shared && canCompare()))
        ? catalog : [catalog.find(d => d.key === active) || {key:active,label:campWords.center,places:campWords.rooms,pages:scheduling}];
    const departments = accessible();
    if (!departments.some(d => d.key === active)) return;
    app.directory = {center: departments.length > 1 ? 'Demo center' : 'Department', active, departments, administration:['setup','people','history']};
    app.addEventListener('visitdepartment', ({detail:{destination, page, menu:rail}}) => {
        const entry = accessible().find(d => d.key === destination);
        if (!entry?.pages.includes(page) || !['rooms','teachers'].includes(page) || !app.isConnected) return;
        const menu = {expanded:rail.expanded, scroll:app.departmentDrawerScroll ?? rail.scroll};
        if (localVisit && (destination === activeKey || destination === 'eclc')) {
            localVisit(destination, page, menu);
        } else if (entry.path) {
            // Only transient presentation state crosses into the separate preview tab.
            const fragment = '#department-' + page + ':' + menu.expanded.join(',') + ':' + Math.max(0, Math.round(menu.scroll));
            window.open(entry.path + fragment, '_blank', 'noopener');
        }
    });
    const visit = /^#department-(rooms|teachers)(?::([a-z0-9,-]+):([0-9]{1,6}))?$/.exec(location.hash);
    if (visit) {
        const [,page,keys,scroll] = visit;
        if (keys) {
            const opened = new Set(keys.split(','));
            const expanded = departments.map(d => d.key).filter(key => key === active || opened.has(key));
            app.directory = {...app.directory, menu:{expanded, scroll:Number(scroll)}};
        }
        history.replaceState(null,'',location.pathname + location.search);
        app.openDepartmentPage(page);
    }
}

let openRoom;
if (!edition && location.search === '?organization') {
    document.title = 'Organization and permissions · Kvell';
    void editOrganization(previewDirectory(),previewSchedule);
} else if (edition) {
    if (profile.shared) openRoom = sharedStaffing(() => roomMonday(0), () => profile.room, refreshCamp);
    document.title = campWords.center + ' · Kvell';
    document.getElementById('summer').hidden = false;
    attachDirectory(frame, activeKey);
    document.getElementById('loading').remove();
} else {
    mountCombined();
}

function mountCombined() {
// Keep both live roots in this document. A reload intentionally resets the preview.
const school = document.getElementById('school');
const summer = document.getElementById('summer');
const overview = document.getElementById('overview');
const summary = document.getElementById('summary');
const schoolUrl = '/' + location.search;
const assignmentPath = profile.posts ? '/front-desk' : '/camp';
function switchView() {
    overview.close();
    const camp = [assignmentPath, assignmentPath+'.html'].includes(location.pathname);
    (camp ? school : summer).remove();
    const active = camp ? summer : school;
    active.hidden = false;
    if (!active.isConnected) {
        document.body.prepend(active);
        if (camp) refreshCamp();
    }
    document.title = (camp ? campWords.center : 'ECLC') + ' · Kvell';
    window.scrollTo(0, 0);
}
function visit(url) {
    history.pushState(null, '', url);
    switchView();
}
function openSummary() {
    summary.replaceChildren();
    const { days, monday, shifts, windows } = directorWeek();
    const label = date => days.find(d => d.date === date)?.label ?? shortDate(date, monday);
    const element = (tag, style, text) => {
        const node = document.createElement(tag);
        node.className = style;
        node.textContent = text;
        return node;
    };
    const row = (...values) => element('div', 'kv-row kv-small-muted', values.join(' · '));
    const schoolDays = schoolWeek(monday).map(d => ({ label: label(d.date), text: d.line }));
    for (const [name,url,week] of [[campWords.center,assignmentPath + location.search,days],['ECLC',schoolUrl,schoolDays]]) {
        const open = element('button', 'kv-button kv-button_secondary', 'Open ' + name);
        open.onclick = () => visit(url);
        summary.append(open, ...week.map(day => row(day.label, day.text)));
    }
    if (shifts.length) {
        summary.append(element('h3', 'kv-title', 'Shared shifts · last refresh'));
        for (const s of shifts) summary.append(row(label(s.date), s.name, s.hours, s.department, s.place));
    }
    if (windows.length) {
        summary.append(element('h3', 'kv-title', 'Shared pool · unbooked during ' + campWords.center + ' hours'),
            element('p', 'kv-small-muted', 'Room bookings at last refresh. Check Shared staffing before assigning.'));
        for (const item of windows) {
            const fold = element('details', 'kv-fold', '');
            fold.append(element('summary', 'kv-fold-head', label(item.date)));
            for (const person of item.staff) fold.append(row(person.name, person.windows.join(', ') || 'Fully booked'));
            summary.append(fold);
        }
    }
    overview.showModal();
}
let schoolFrame = school.querySelector('c-kvell-app');
school.addEventListener('schoolframe', () => {
    schoolFrame = school.querySelector('c-kvell-app');
    attachDirectory(schoolFrame, 'eclc', changeDepartment);
});
function changeDepartment(destination, page, menu) {
    const schoolChosen = destination === 'eclc';
    if (!canCompare() || !profile.shared || !schoolFrame) return;
    visit(schoolChosen ? schoolUrl : assignmentPath + location.search);
    const app = schoolChosen ? schoolFrame : frame;
    app.directory = {...app.directory, menu};
    app.openDepartmentPage(page);
}
const schoolFirst = ![assignmentPath, assignmentPath+'.html'].includes(location.pathname);
const pair = [[schoolFrame, 'eclc'], [frame, activeKey]];
if (!schoolFirst) pair.reverse();
for (const [app, key] of pair) attachDirectory(app, key, changeDepartment);
for (const root of [school, summer]) {
    if (!profile.shared || !canCompare()) continue;
    const both = document.createElement('button');
    both.className = 'kv-button kv-button_text';
    both.textContent = 'Both departments';
    both.dataset.overview = '';
    both.onclick = openSummary;
    const organization = document.createElement('a');
    organization.href = '?organization';
    organization.className = 'kv-link';
    organization.textContent = 'Organization and permissions';
    root.querySelector('footer').append(both, organization);
}
document.getElementById('close').onclick = () => overview.close();
openRoom = !profile.shared ? () => {} : sharedStaffing(() => roomMonday(0), () => summer.isConnected ? profile.room : 1, () => {
    if(overview.open)overview.close();
    summary.replaceChildren();
    refreshSchool({ projectSchool, saveSchool });
    if (summer.isConnected) refreshCamp();
});
document.getElementById('open-room').onclick = () => {
    overview.close();
    openRoom();
};
document.getElementById('loading').remove();
window.addEventListener('popstate', switchView);
switchView();
}
