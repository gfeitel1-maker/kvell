// Local preview: the daily view with the synthetic center (preview/syntheticCenter.js).
import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';
import { demoCenter, DEMO_DATE } from './syntheticCenter';

const data = demoCenter();
const view = createElement('c-kvell-daily-view', { is: KvellDailyView });
view.plan = planDay(data, DEMO_DATE);
view.rooms = data.rooms;
view.teachers = data.teachers;
const status = document.getElementById('status');
view.addEventListener('assigncover', (e) => {
    const room = data.rooms.find((r) => r.id === e.detail.roomId);
    status.textContent = `Assign cover: ${room.name}, ${e.detail.start} to ${e.detail.end} (the panel comes next).`;
});
view.addEventListener('openteacher', (e) => {
    status.textContent = `Open teacher: ${data.teachers.find((t) => t.id === e.detail.teacherId).name} (the teacher view comes later).`;
});
document.getElementById('app').appendChild(view);
