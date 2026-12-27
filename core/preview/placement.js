// Only the preview host creates custom elements. Both departments mount the same screens.
import { createElement } from 'lwc';
import Leave from 'c/kvellLeave';
import ToSend from 'c/kvellToSend';
import App from 'c/kvellApp';
import Home from 'c/kvellHome';
import Rooms from 'c/kvellRooms';
import Teachers from 'c/kvellTeachers';
import Placements from 'c/kvellUsualRooms';
import { rulesReady } from 'c/kvellRules';
import { startWorkspace } from '../../cloudflare/combined/camp.ts';

await rulesReady();
const frame = createElement('c-kvell-app', { is: App });
const pages = {
    home: 'This week',
    day: 'Coverage',
    calendar: 'Calendar',
    leave: 'Time off',
    tosend: 'To send',
    rooms: 'Groups',
    teachers: 'Staff',
    setup: 'Setup',
    people: 'Owner review',
    history: 'History',
};
let navigate;
let rooms;
const filters = new Map();
frame.addEventListener('departmentaction', ({ detail: { key, id } }) => navigate(id !== undefined && key === 'day' ? key : pages[key] ?? key, id));
startWorkspace(
    ({ target, screen, data, today, days, blocked, plan, onSelect, onMove, onDay, onQueue, week, weekIndex, name, onNavigate }) => {
        if (screen !== 'Groups' || !target) filters.clear();
        navigate = (key, id) => {
            if (rooms && (key === 'day' || key === 'ageGroup')) {
                rooms.barPick(key, id);
                filters.set(key, id);
            } else if (key === 'add-room') onNavigate(key, filters.get('ageGroup'));
            else onNavigate(key, id);
        };
        rooms = null;
        const key = Object.keys(pages).find((k) => pages[k] === screen) ?? 'setup';
        frame.department = {
            name,
            title: screen,
            key,
            records: data,
            badges: {
                day: days.find(d => d.chosen).missing.length,
                leave: data.requests?.filter(r => r.status === 'new').length,
                tosend: data.messages?.filter(m => m.status === 'draft').length,
            },
            dates: ['home', 'day', 'calendar', 'leave', 'tosend'].includes(key)
                ? {
                      label: week,
                      previous: 'Previous week',
                      next: 'Next week',
                      group: 'Choose a week',
                      today: 'Today',
                      away: weekIndex !== 0,
                  }
                : null,
        };
        if (!frame.isConnected) {
            frame.append(document.getElementById('workspace'));
            document.getElementById('app').append(frame);
        }
        if (!target) return;
        const connect = view => {
            view.addEventListener('save', e => onQueue(e.detail.change));
            view.addEventListener('openday', ({ detail }) => {
                const gap = detail.view === 'week' && days.find(d => d.missing.length);
                onNavigate('Coverage', gap ? gap.date : detail.date);
            });
            view.addEventListener('navigate', ({ detail }) => {
                if (detail.screen === 'teacher') onNavigate('Staff', detail.teacherId);
                else if (pages[detail.screen]) onNavigate(pages[detail.screen]);
            });
        };
        if (screen === 'Time off' || screen === 'To send') {
            const queue = screen === 'Time off' ? createElement('c-kvell-leave', { is: Leave })
                : createElement('c-kvell-to-send', { is: ToSend });
            connect(queue);
            queue.inPopup = true;
            queue.today = today;
            queue.data = data;
            target.append(queue);
            return;
        }
        if (screen === 'This week') {
            const home = createElement('c-kvell-home', { is: Home });
            home.assignmentWeek = { data, today, days, blocked, plan };
            connect(home);
            home.addEventListener('printassignment', ({ detail }) => {
                const print = document.createElement('iframe');
                print.title = 'Daily plan';
                document.body.append(print);
                const doc = print.contentDocument;
                const lines = doc.createElement('pre');
                lines.textContent = detail.text;
                doc.body.append(lines);
                try { print.contentWindow.print(); } finally { print.remove(); }
            });
            home.addEventListener('daychange', (e) => onDay(e.detail.date));
            target.append(home);
            return;
        }
        if (screen === 'Groups') {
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
            view.addEventListener('openteacher', e => onSelect(e.detail.teacherId));
            view.addEventListener('editassignment', ({ detail }) => onNavigate(detail.kind === 'room' ? 'Groups' : 'unit', detail.id));
            view.append(...target.childNodes);
            target.append(view);
            const input = target.querySelector('input[name="name"]');
            if (input) input.focus();
            return;
        }
        const list = screen === 'Staff';
        const view = list
            ? createElement('c-kvell-teachers', { is: Teachers })
            : createElement('c-kvell-usual-rooms', { is: Placements });
        if (list) {
            view.assignmentEditor = true;
            view.append(...target.childNodes);
        } else {
            view.assignmentOnly = true;
            view.addEventListener('placement', (e) => onMove(e.detail.teacherId, e.detail.roomId));
            view.addEventListener('openroom', event => onNavigate('Groups', event.detail.roomId));
        }
        view.today = today;
        view.data = data;
        view.addEventListener('openteacher', (e) => onSelect(e.detail.teacherId));
        target.append(view);
    },
);
