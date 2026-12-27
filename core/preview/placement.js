// Only the preview host creates custom elements. Both departments mount the same screens.
import { createElement } from 'lwc';
import App from 'c/kvellApp';
import Home from 'c/kvellHome';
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
frame.addEventListener('departmentaction', ({ detail: { key, id } }) => navigate(pages[key] ?? key, id));
startWorkspace(
    ({ target, screen, data, today, days, onSelect, onMove, onDay, onGroups, week, weekIndex, name, onNavigate }) => {
        navigate = onNavigate;
        const key = Object.keys(pages).find((k) => pages[k] === screen) ?? 'setup';
        frame.department = {
            name,
            title: screen,
            key,
            records: data,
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
        if (screen === 'This week') {
            const home = createElement('c-kvell-home', { is: Home });
            home.assignmentDays = days;
            home.addEventListener('daychange', (e) => onDay(e.detail.date));
            target.append(home);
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
            view.addEventListener('openroom', onGroups);
        }
        view.today = today;
        view.data = data;
        view.addEventListener('openteacher', (e) => onSelect(e.detail.teacherId));
        target.append(view);
    },
);
