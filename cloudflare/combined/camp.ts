import { openStorage } from './storage.ts';
import { readState, restoreThreads, trackEngine, type Command, type StaffingState } from './staffingState.ts';
import { departmentCalendar } from './calendar.ts';
import { futureWork } from './futureWork.ts';
import { deskEditor } from './deskEditor.ts';
import { clockSpan, gridSpans, gridWindows, wallTime, postPresence, coverageIntervals, staffPlan, breakPolicy } from './staffPlan.ts';
import { placementHistory, requestHistory } from './staffHistory.ts';
import { staffRows } from './staffRows.ts';
import { FIELDS, standardValues, wordingFor, fillLine, fill, oneLine } from 'c/kvellMessages';
import { addDays, clock, toMinutes, toTime } from 'c/kvellDateTime';
import { nextNotice, type Assignment } from './assignmentMessages.ts';
import { assignmentProfile, campProfile, deskProfile, serviceMinute, reliefDecision } from './department.ts';
import { absenceDetail, approvedDays, decisionRanges, planLeave, staffRequest, type StaffRequest, type LeaveEdit } from './seasonalLeave.ts';
import type { Absence, DayPlan, Records, Message, LeaveRequest } from 'kvell/types';
import { poolWeek, bookings as poolBookings, checkCampPlan, poolDay, floatIndex, placeFloat } from './shared.ts';
// Only reserved fixture IDs can enter a shared room.
type Engine = {
    desk_read(id:number,day:number,index:number,key:number):number;
    desk_leg(id:number,day:number,index:number,post:number,start:number,end:number,open:number,close:number):number;
    desk_split(id:number,day:number,index:number,post:number,at:number,open:number,close:number):number;
    desk_shift(id:number,day:number,post:number,start:number,end:number,open:number,close:number):number;
    desk_need(post:number,base:number,at:number,peak:number):number;
    desk_hours(open:number,close:number):number;
    change(op: number, id: number, v: number, d: number): number;
    camp_read(key: number, id: number, d: number): number;
};
const integrity = document.querySelector<HTMLScriptElement>('script[data-engine]')?.dataset['engine'];
if (!integrity) throw new Error('Reload Kvell to update its startup files.');
const { instance } = await WebAssembly.instantiateStreaming(fetch(new URL('camp.wasm', import.meta.url), { integrity }));
let engine = instance.exports as unknown as Engine;
declare global {
    interface ImportMeta { readonly kvellEdition: boolean; readonly kvellProfile: ReturnType<typeof assignmentProfile> }
}
function combinedProfile(){
    const configured = document.querySelector<HTMLMetaElement>('meta[name="assignment-profile"]');
    const installation = ['/front-desk','/front-desk.html'].includes(location.pathname) ? deskProfile : campProfile;
    return assignmentProfile(configured ? JSON.parse(configured.content) : installation);
}
export const edition = import.meta.kvellEdition;
export const profile = edition ? import.meta.kvellProfile : combinedProfile();
const department = document.documentElement.dataset['edition']!;
const storage = import.meta.kvellInstalled ? await openStorage(department) : null;
const saved = storage && storage.value!==null ? readState(storage.value,department) : null;
const commands:Command[] = saved?.commands ?? [];
const {posts}=profile;
const { minimum, ideal, canImport } = profile;
if (engine.change(20, minimum, ideal, 0)) throw new Error('Invalid staffing policy');
const get = (key: number, i = 0, d = 0) => engine.camp_read(key, i, d) >>> 0;
const el = (id: string) => document.getElementById(id)!;
// Command and field IDs follow the tiny Camp ABI in door/examples/camp.rs.
const err = [
    '',
    'Check this selection.',
    profile.words.center+' is closed.',
    'Refresh availability before assigning this person.',
    'Unavailable on Wednesday.',
    'Only the owner can do this.',
    'Complete the review first.',
    'Cancel time off before assigning this person.',
    'Confirm this link first.',
    'Not working this week.',
    'Check duty coverage. Release the substitute before changing their placement, duty or working week.',
    'This post requires clearance. Choose a cleared officer or another post.',
];
function act(op: number, i = 0, v = 0, d = 0) {
    const code = engine.change(op, i, v, d);
    if (code) throw new Error(err[code]);
}
const off = 4294967295;
const { seasonWeeks, offsets, slot, weekOf, dayOf, firstDay, seasonDates, weekDates,
    labelDay, weekDays, lastSlot, weekRange, weekdayName } = departmentCalendar(profile.weekdays,saved ? new Date(saved.first+'T12:00:00') : undefined);
// Stored assignments use fixed slots. Never move them onto another week on reload.
const initial = saved ? currentOpenDay() : firstDay;
let week = weekOf(initial<0 ? seasonDates.length-1 : initial);
let days = weekDays(week);
const roles = posts?.roles ?? ['Counselor', 'Unit head', 'Director', 'Specialist', 'Counselor in training'];
let camp = profile.name,
    start = '08:30',
    end = '16:30',
    breaks = 0;
export const campWords = profile.words;
const units = posts?.units ?? ['Sprouts', 'Trailblazers', 'Explorers', 'Pathfinders', 'Voyagers'];
const groups = (posts?.posts ?? [
    ['Acorns', 'Maples', 'Willows'],
    ['Oaks', 'Cedars', 'Pines'],
    ['Otters', 'Herons', 'Foxes'],
    ['Hawks', 'Falcons', 'Eagles'],
    ['Orion', 'Polaris'],
]).flatMap((names, unit) => names.map(name => ({ name, unit })));
type Staff = { name: string; role: string; activity?: string; rotation?: number; headOf?: number };
const staff: Staff[] = [];
type Entry={day:string;id:string;area:string;label:string;at:number;by:string};
const log:Entry[]=[];
function record(area:string,label:string,by=get(3)?'Owner':'Director'){
    log.unshift({day:localToday(),id:'event-'+log.length,area,label,at:Date.now(),by});
}
const absenceDetails=new Map<string,Pick<Absence,'id'|'reason'|'requestId'>>();
const requests: LeaveRequest[] = [{ id: 'request1', teacherId: '4', startDate: seasonDates[3], endDate: seasonDates[3], status: 'new', checked: true, source: 'manual', text: 'Please may I take '+weekdayName(3)+' off?' }];
const messages: Message[] = posts ? [] : [{ id: 'message1', teacherId: '2', status: 'draft', kind: 'new', channel: 'email',
    subject: profile.words.center+' check-in', body: 'Please check in with your unit head.', kvellText: 'Please check in with your unit head.', before: '[]', edited: false, changedSinceEdit: false }];
let recorded=0;
let paint:{pool:typeof readPool;coverage:typeof calculateCoverage;segments:typeof readSegments}|undefined;
const describePlacement=placementHistory();
function remember(seed=false) {
    while (recorded < get(10)) {
        const i=recorded++;
        const dest=get(11,i,2),person=get(11,i),d=get(11,i,1);
        const entry=describePlacement(person,d,staff[person].name,labelDay(d),
            dest===off?null:dest&&!seed?itinerary(person,d):'Unassigned');
        if(!seed)record(entry.area,entry.label);
    }
}
let day = initial<0 ? offsets.length-1 : dayOf(initial),
    page = 'home',
    message = '',
    draft = '',
    pasted = '',
    pending = -1;
function add(name: string, role: string, g: number) {
    act(2, 0, g);
    staff.push({ name, role });
}
const validClock=(value:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const serviceTime=(time:string)=>end>='24:00' ? toTime(serviceMinute(toMinutes(time),toMinutes(start))) : time;
const minutes=(time:string)=>serviceMinute(toMinutes(wallTime(time)),toMinutes(start));
if(profile.overnight)act(28,toMinutes(start),toMinutes(end));
groups.forEach(() => act(1));
for (const {post,jobs} of profile.restrictions) {
    const total = posts ? posts.teams.flat().length + posts.relief.length : 0;
    if (jobs.some(id=>!Number.isInteger(id)||id<1||id>total)) throw new Error('Check the example clearance list.');
    act(27,post,0);
    for (const id of jobs) act(27,post,id);
}
const eligible = (id:number, post:number) => !post || Boolean(get(35,id,post));
// Each group has a consistent lead and two rotating counselors. Complementary
// weeks overlap for a third person in half the groups.
const teams = [
    ['Robin West', 'Drew Fox', 'Mika Green'],
    ['Kai Bell', 'Zoe Cole', 'Leo Price'],
    ['Ivy Hart', 'Jules Park', 'Devin King'],
    ['Nia Hall', 'Theo Lake', 'Mira Young'],
    ['Avery Moss', 'Eli Lowe', 'Tess Gray'],
    ['Noah Hill', 'Remy Shaw', 'Lila Dean'],
    ['Eden Stone', 'Mae Cruz', 'Jesse Roy'],
    ['Bo Lane', 'June Lin', 'Luca Day'],
    ['Isa Wood', 'Sam Park', 'Alex Moon'],
    ['Maya Wells', 'Ezra Fox', 'Kit Boyd'],
    ['Rory Finch', 'Ella Rice', 'Owen Ray'],
    ['Toby Hunt', 'Nora Page', 'Quinn Hart'],
    ['Evan Reed', 'Jade Grant', 'Rosa Dale'],
    ['Ben Ross', 'Skye Diaz', 'Nico Kim'],
];
function seasonal(person: Staff, home = 0, weeks = 255) {
    const index = staff.length;
    act(2, 0, home);
    staff.push(person);
    act(17, index, weeks);
    if(person.activity || person.headOf!==undefined)act(23,index,1);
}
// A repeating four-week cycle. Each rotating counselor works six of eight weeks.
function rotation(skip: number) {
    return 255 ^ (1 << skip) ^ (1 << (skip + 4));
}
if(posts){
    posts.teams.forEach((team,k)=>team.forEach(name=>seasonal({name,role:roles[0]},k+1)));
    posts.relief.forEach(name=>seasonal({name,role:'On call'}));
} else {
teams.forEach(([lead, second, third], k) => {
    seasonal({ name: lead, rotation: 2, role: 'Counselor' }, k + 1);
    seasonal({ name: second, rotation: 1, role: 'Counselor' }, k + 1, rotation(3 - (k % 4)));
    seasonal({ name: third, role: 'Counselor' }, k + 1, rotation(3 - ((k + 2) % 4)));
});
const activities = ['Archery', 'Arts and crafts', 'Swimming', 'Music', 'Drama', 'Dance', 'Nature',
    'Soccer', 'Basketball', 'Pottery', 'Photography', 'Cooking', 'Woodworking', 'Outdoor skills'];
['Jo Park', 'Pia Knox', 'Max Bloom', 'Sage Tan', 'Lee Stone', 'Iris West', 'Cam Ellis',
    'Eden Frost', 'Ty Hill', 'Jin Moon', 'Tara Dean', 'Finn Noble', 'Omar Reed', 'Liv Moss']
    .forEach((name, i) => seasonal({ name, role: 'Specialist', activity: activities[i] }));
['Ari Lane', 'Bea May', 'Reese Chen', 'Ana Brooks', 'Sid Rivers']
    .forEach((name, headOf) => seasonal({ name, role: 'Unit head', headOf }));
act(3, 1, off, 1);
}
remember(true); // Seed absence, not a director action.
// These are the local rehearsal's original counterparts. The WASM job
// indexes are append-only. Later jobs never acquire a counterpart by name.
const exampleJobs=profile.room===0 ? staff.map(({name},id)=>({id,name})) : [];
if(exampleJobs.length){
    // An already reconciled example for the Wednesday conflict scenario.
    act(13, 0, 1);
    const head=staff.findIndex(p=>p.headOf===0);
    act(4, head, 1);
    act(6, head);
    act(13);
}
const esc = (v: string) =>
    v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const person = (i: number) => esc(staff[i].name);
const group = (g: number) => (g === off ? 'Time off' : g ? esc(groups[g - 1].name) : 'Unassigned');
function placed(i:number,d:number){return get(9,i,d);}
const job = (i: number, d = day) => placed(i,slot(week,d));
const availableOn=(i:number,d:number)=>Boolean(get(12,i,d));
const working = (i: number, d = day) => availableOn(i,slot(week,d));
const duty = (p: Staff) => p.activity ?? (p.headOf === undefined ? '' : units[p.headOf]);
const roleName = (p: Staff) => [p.role, duty(p)].filter(Boolean).join(' · ');
const coveredBy=(holder:number,d:number)=>get(17,holder,d)-1;
const covering=(i:number,d:number)=>get(18,i,d)-1;
function dutyLabel(i:number,d:number){
    const holder=covering(i,d);
    return holder<0 ? duty(staff[i]) : duty(staff[holder])+' (cover)';
}
const assignment = (i: number, d = day) => !working(i,d) ? 'Not working this week' :
    job(i,d) === off ? 'Time off' : busy(i,slot(week, d)) ? 'Check availability' : job(i,d) ? itinerary(i,slot(week,d)) : (dutyLabel(i,slot(week, d)) || 'Unassigned');
const card = (title: string, body: string) =>
    `<article class="kv-card kv-panel-card"><h2 class="kv-title">${title}</h2>${body}</article>`;
const row = (a: string, b = '') => `<div class="kv-row row kv-small-muted"><strong>${a}</strong>${b}</div>`;
const btn = (label: string, action: string, cls = 'kv-button kv-button_secondary') =>
    `<button class="${cls}" data-action="${action}">${label}</button>`;
const minimumLabel = posts ? 'target' : minimum === 2 ? 'two' : String(minimum);
const cap = (word: string) => word.charAt(0).toUpperCase()+word.slice(1);
const tab = (s: string, a: string, current: boolean) =>
    `<button class="kv-button kv-button_text kv-focus ${current ? 'kv-selected' : ''}" aria-current="${current}" data-action="${a}">${s}</button>`;

const select = (label: string, key: string, opts: string[], value: number, allowed?: (option:number)=>boolean) =>
    `<label class="kv-field">${label}<select class="kv-select" name="${key}">${opts.map((s, i) => `<option value="${i}" ${allowed && !allowed(i) ? 'disabled' : ''} ${i === value ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>`;
const field = (label: string, key: string, value = '', type = 'text', required = true) =>
    `<label class="kv-field">${label}<input class="kv-input" ${required ? 'required' : ''} maxlength="75" type="${type}" name="${key}" value="${esc(value)}"></label>`;
const form = (a: string, body: string, label = 'Save') =>
    `<form class="kv-actions" data-action="${a}">${body}<button class="kv-button">${label}</button></form>`;
const expand = (title: string, detail: string, body: string) =>
    `<details class="kv-fold"><summary class="kv-fold-head"><b>${title}</b><span>${detail}</span></summary>${body}</details>`;
const picks = () => ['Unassigned', ...groups.map((g) => g.name)];
const dates = () => '<div class="kv-actions tabs">' + days.map((d, i) => tab(d, 'day:' + i, day === i)).join('') + '</div>';
function uncovered(k:number) {
    return staff.flatMap((p,i)=>duty(p) && coveredBy(i,slot(week, k))<0 && working(i,k) && (job(i,k) || busy(i,slot(week, k))) ? [roleName(p)+' · Needs review'] : []);
}
function onDuty(d: number) {
    return staff.flatMap((p,i)=>{
        const label=dutyLabel(i,slot(week, d));
        return label && working(i,d) && !job(i,d) && !busy(i,slot(week, d)) ? [{label,name:p.name}] : [];
    });
}
function planBlocked(){
    return staff.some((_,i)=>job(i)>0 && job(i)!==off && busy(i,slot(week, day)));
}
function currentBreak(){
    return breakPolicy(breaks,start,end) ?? 'Check break length';
}
function plans(){
    const d=slot(week, day);
    return staffPlan({
        center:camp,date:labelDay(d),hours:clockSpan(start,end),breakLabel:currentBreak(),minimum,rooms:campWords.rooms,variable:Boolean(posts),
        groups:groups.map((g,k)=>{
            const {lowest,under,relief}=intervals(k+1,d);
            const people=namesAt(k+1,d);
            return {name:g.name,count:lowest,gaps:under,people:people.concat(relief)};
        }),
        duties:onDuty(day),uncovered:uncovered(day),
        absent:staff.filter((_,i)=>job(i)===off).map(p=>p.name),
        unassigned:staff.filter((_,i)=>working(i)&&!job(i)&&!dutyLabel(i,d)&&!busy(i,d)).map(p=>p.name),
    });
}
function roster(d: number) {
    const away = staff.map((_, i) => (job(i, d) === off ? person(i) : '')).filter(Boolean);
    return (
        groups
            .map((g, k) =>
                row(
                    esc(g.name),
                    rosterLine(k+1,slot(week,d)) || '<small>No assignment</small>',
                ),
            )
            .join('') + onDuty(d).map(p => row(esc(p.label), esc(p.name))).join('') +
            uncovered(d).map(label=>row(esc(label))).join('') +
            (away.length ? row('Time off', away.join(', ')) : '')
    );
}
function matrix() {
    return card(
        'Who is where this week',
        units
            .map(
                (u, k) =>
                    '<h3 class="kv-title">' +
                    esc(u) +
                    '</h3>' +
                    groups
                        .map((g, n) =>
                            g.unit === k
                                ? expand(
                                      esc(g.name),
                                      weeklyCount(n+1)+' staff',
                                      days.map((label,j)=>row(label,rosterLine(n+1,slot(week,j))||'No assignment')).join(''),
                                  )
                                : '',
                        )
                        .join(''),
            )
            .join(''),
    );
}
let wholeWeek = false;
function missingGroups(d: number) {
    return groups.flatMap((_, k) => intervals(k+1,slot(week, d)).under.length ? [String(k + 1)] : []);
}
function atGoal(d: number) {
    return groups.filter((_, k) => count(k+1,slot(week, d))>=ideal).length;
}
const busy = (i:number,d:number) => get(7,i) || (get(6,i) && dayOf(d)===2);
function readPool(d:number){return poolDay(profile.room,seasonDates[d],start,end);}
function pool(d:number){return (paint?.pool??readPool)(d);}
const reliefNames=(g:number,d:number)=>pool(d).staff.filter(t=>t.group===g).map(t=>t.name);
const partialFor=(g:number,d:number)=>pool(d).partial.filter(s=>s.group===g-1);
const rosterRelief=(g:number,d:number)=>intervals(g,d).relief;
function readSegments(id:number,d:number){
    const primary=placed(id,d);
    if(primary===off)return [];
    const result=[];
    for(let index=0;;index++){
        const read=(key:number)=>engine.desk_read(id,d,index,key);
        const group=index ? read(0) : primary;
        if(index && !group)break;
        const hours=posts && group && read(2) ? {start:toTime(read(1)),end:toTime(read(2))} : {start,end};
        const presence=posts && group ? postPresence(id,hours,posts.away) : undefined;
        const note=presence?.note ?? '';
        const label=posts ? ' · '+clockSpan(hours.start,hours.end)+(note?' · '+note:'') : '';
        result.push({id,index,group,...hours,note,label,spans:presence?.spans ?? []});
        if(!posts || !group)break;
    }
    return result.sort((a,b)=>a.start.localeCompare(b.start));
}
function itinerary(i:number,d:number){
    return segments(i,d).map(s=>groups[s.group-1].name+s.label).join(', ');
}
function namesAt(g:number,d:number){
    return staff.flatMap((p,i)=>segments(i,d).filter(s=>s.group===g).map(s=>p.name+s.label));
}
function rosterLine(g:number,d:number){
    return namesAt(g,d).map(esc).concat(rosterRelief(g,d)).join(', ');
}
function weeklyCount(g:number){
    const local=staff.filter((_,i)=>offsets.some(j=>segments(i,slot(week,j)).some(s=>s.group===g)));
    const shared=offsets.flatMap(j=>{
        const d=slot(week,j);
        return reliefNames(g,d).concat(partialFor(g,d).map(s=>s.name+' (shared)'));
    });
    return local.length+new Set(shared).size;
}
function requirement(g:number){
    return get(32,g) ? {base:get(32,g),at:serviceTime(toTime(get(33,g))),peak:get(34,g)} :
        {base:minimum,at:serviceTime(posts!.peak.start),peak:posts!.peak.need};
}
function postStaff(g:number,d:number){
    return staff.flatMap((p,i)=>availableOn(i,d) && !busy(i,d) ?
        segments(i,d).filter(s=>s.group===g).map(s=>({...s,name:p.name})):[]);
}
function calculateCoverage(g:number,d:number){
    const full=reliefNames(g,d),partial=partialFor(g,d);
    const relief=full.concat(partial.map(s=>s.name+' (shared) '+s.window));
    const need=posts ? requirement(g) : undefined;
    const fixed=posts ? 0 : get(13,g,d);
    const local=posts ? postStaff(g,d).flatMap(p=>p.spans) : [];
    // Local and pool IDs both start at zero. Never deduplicate one against the other.
    const shifts=[...local,...partial.map(s=>({...s,person:-1-s.person}))];
    const peak=need && {start:need.at,need:need.peak};
    return {...coverageIntervals(start,end,fixed+full.length,need?.base??minimum,shifts,peak),relief};
}
// Share results only during a synchronous paint. Actions and outbound plans always read current data.
function snapshot<T>(read:(id:number,d:number)=>T){
    const values=new Map<string,T>();
    return (id:number,d=0)=>{
        const key=id+':'+d;
        if(!values.has(key))values.set(key,read(id,d));
        return values.get(key)!;
    };
}
function segments(id:number,d:number){return (paint?.segments ?? readSegments)(id,d);}
function intervals(g:number,d:number){return (paint?.coverage ?? calculateCoverage)(g,d);}
const count = (g:number,d:number) => intervals(g,d).lowest;
function dutyChoices(d:number){
    return staff.flatMap((p,i)=>{
        const g=placed(i,d);
        if(!get(19,i,d) || p.role==='Counselor in training')return [];
        return [{i,label:p.name+' · '+p.role+' · '+(g ? groups[g-1].name+' ('+(get(13,g,d)-1)+' left)' : 'Unassigned')}];
    });
}
function dutyRow(i:number,d:number){
    const cover=coveredBy(i,d);
    const title=esc(roleName(staff[i]));
    if(cover>=0)return row(title,person(cover)+' covering for '+person(i)+btn('Release cover','release-duty:'+i));
    const status=row(title,person(i)+' · '+(busy(i,d)?'Check availability':group(job(i)))+' · Needs review');
    if(get(7,i))return status;
    const options=dutyChoices(d);
    return status+expand('Choose cover',labelDay(d),
        options.length ? form('duty:'+i,
            '<label class="kv-field">Confirm suitability for '+esc(duty(staff[i]))+'<select class="kv-select" name="sub" required>'+
            '<option value="">Choose a person</option>'+options.map(o=>'<option value="'+o.i+'">'+esc(o.label)+'</option>').join('')+
            '</select></label>', 'Assign for this day') : '<p>No spare staff. Review Coverage before moving anyone.</p>');
}
function deskSpares(d:number){
    return postStaff(0,d).filter(p=>covering(p.id,d)<0);
}
function relief() {
    const d=slot(week,day);
    if(posts){
        const i=posts.away.person;
        const note=segments(i,d).map(s=>s.note).filter(Boolean).join(', ');
        const model=groups.map(({name},k)=>({id:k+1,name,...requirement(k+1),people:postStaff(k+1,d),gaps:intervals(k+1,d).under}));
        const clearances=profile.restrictions.map(({post})=>row(esc(groups[post-1].name)+' · Clearance required',
            staff.flatMap((_,id)=>eligible(id,post)?[person(id)]:[]).join(', ') || 'No cleared officers')).join('');
        return card('Post coverage',clearances+(note?row(person(i),note):'')+
            deskEditor({day:d,open:start,close:end,posts:model,spares:deskSpares(d),eligible},{expand,row,field,form,select,esc}));
    }
    const duties=staff.flatMap((p,i)=>working(i) && duty(p) && (job(i) || busy(i,d)) ? [dutyRow(i,d)] : []);
    const shortages=missingGroups(day).map(Number).map(g=>{
        const candidates=staff.flatMap((p,i)=>{
            const source=job(i);
            if(p.role!=='Counselor'||covering(i,d)>=0||!working(i)||busy(i,d)||source===off||source===g)return [];
            const decision=source ? reliefDecision(minimum,get(13,source,d),reliefNames(source,d).length) : 'assign';
            if(decision==='blocked')return [];
            const rank=!source?0:groups[source-1].unit===groups[g-1].unit?1:2;
            return [{i,rank,source,decision}];
        }).sort((a,b)=>Number(a.decision==='review')-Number(b.decision==='review') || a.rank-b.rank || (staff[a.i].rotation??0)-(staff[b.i].rotation??0));
        const options=candidates.map(({i,source,decision})=>row(person(i),group(source)+(source?' → '+(count(source,d)-1)+' left ('+
            staff.flatMap((_,n)=>n!==i&&job(n)===source&&!busy(n,d)?[person(n)]:[]).concat(rosterRelief(source,d)).join(', ')+')':'')+
            (decision==='review' ? 'Refresh shared staffing before moving. '+btn('Review in Coverage','edit:'+day) : btn('Assign '+person(i),'relief:'+i+':'+g))));
        return card(group(g)+' · '+count(g,d)+' of '+minimum+' · '+days[day],
            options.slice(0,2).join('')+(options.length>2?expand('More counselors',String(options.length-2),options.slice(2).join('')):'')+
            (!options.length?'<p>No free counselor or '+campWords.room+' with a spare. Review duties in Coverage.</p>':''));
    });
    return shortages.join('')+(duties.length?card('Duty coverage',duties.join('')):'');
}
// Only successful local coverage moves start a thread. One person, one calendar day.
type Conversation={i:number,d:number,last:Assignment,baseline:Assignment,notice?:Message};
const conversations=new Map<string,Conversation>();
function destination(i:number,d:number):Assignment {
    const g=placed(i,d);
    if(!availableOn(i,d) || g===off) return {place:g===off?'Time off':'Not working',hours:'',away:true};
    if(posts && g)return {place:itinerary(i,d),hours:''};
    return {place:groups[g-1]?.name ?? (dutyLabel(i,d)||'Unassigned'),hours:clock(start)+'–'+clock(wallTime(end))+(end>='24:00'?' next day':'')};
}
function trackDay(i:number,d:number,before:Assignment){
    if(seasonDates[d]<localToday())return;
    const key=i+':'+d;
    if(!conversations.has(key))conversations.set(key,{i,d,last:before,baseline:before});
}
function refreshNotice(thread:Conversation){
    const {i,d,last,notice}=thread;
    if(seasonDates[d]<localToday())return;
    const now=destination(i,d);
    const result=nextNotice(last,now,notice && {baseline:thread.baseline,status:notice.status,edited:notice.edited,kind:notice.kind});
    if(result.action==='same')return;
    thread.last=now;
    const open=notice?.status==='draft' ? notice : undefined;
    if(result.action==='discard'){
        if(open)open.status='discarded';
        return;
    }
    const date=seasonDates[d];
    const data:Records={center:{name:camp},words:campWords};
    const wording=wordingFor(data,result.back?'back':result.kind==='update'?'update':'change');
    const line=(a:Assignment)=>a.hours ? a.hours+' · '+a.place : a.place;
    const values={...standardValues(data,staff[i],date),
        [FIELDS.changes]:'Previous plan: '+line(result.baseline),
        [FIELDS.where]:'Current plan: '+line(now)};
    const text=fill(wording.body,values);
    const subject=oneLine(fillLine(wording.subject,values));
    if(open){
        open.kvellText=text;
        if(!result.back)open.subject=subject;
        if(result.action==='review')open.changedSinceEdit=true;
        else open.body=text;
        return;
    }
    thread.baseline=result.baseline;
    thread.notice={id:'cover-'+crypto.randomUUID(),teacherId:String(i+1),date,kind:result.kind,
        channel:'email',status:'draft',subject,body:text,kvellText:text,before:JSON.stringify(result.baseline),
        edited:false,changedSinceEdit:false};
    messages.push(thread.notice);
}
function canSimulate(m:Message){
    if(m.status!=='draft'||m.changedSinceEdit)return false;
    const thread=conversations.get((Number(m.teacherId)-1)+':'+seasonDates.indexOf(m.date??''));
    return thread?.notice!==m || !busy(thread.i,thread.d);
}
const dutyLog=new Map<string,{holder:number,sub:number,d:number,label:string}>();
function reconcile(){
    for(const [key,m] of dutyLog){
        if(coveredBy(m.holder,m.d)===m.sub)continue;
        record('Schedules','Released · '+m.label);
        dutyLog.delete(key);
    }
    conversations.forEach(refreshNotice);
}
function impact(i:number,target:number,span:boolean) {
    const warnings:string[]=[];
    for(const k of span?offsets:[day]){
        const source=job(i,k), d=slot(week, k);
        if(target && (busy(i,d)||source===off)) return ''; // engine refuses the entire move
        if(source===target || source===off)continue;
        if(source && !busy(i,d)) {
            const local=get(13,source,d);
            if(posts){
                const schedule=segments(i,d);
                if(schedule.length>1)throw new Error('Edit the separate shifts in Post coverage first.');
                const [presence]=schedule;
                if(intervals(source,d).staffing.some(s=>s.have<=s.need && presence.spans.some(t=>t.start<s.end&&t.end>s.start)))
                    warnings.push(days[k]+': '+group(source)+' may need relief.');
                continue;
            }
            const decision=reliefDecision(minimum,local,reliefNames(source,d).length);
            if(decision!=='assign') warnings.push(days[k]+': '+group(source)+' would have '+(local-1)+' left.'+
                (decision==='review'?' Shared bookings may change and are excluded.':''));
        }
        if(!source && target && duty(staff[i]))
            warnings.push(days[k]+': '+esc(roleName(staff[i]))+' would need cover.');
    }
    return warnings.join(' ');
}
// The common Coverage grid consumes the Camp engine's headcount, never a child ratio.
function coveragePlan(date:string,window:{start:string;end:string}): DayPlan {
    const hours={open:wallTime(window.start),close:window.end==='24:00'?window.end:wallTime(window.end)};
    return {date,hours,closed:false,teachers:[],problems:[],rooms:groups.map(({name},k)=>{
        const shifts=intervals(k+1,slot(week,day));
        const staffing=gridSpans(shifts.staffing,window),under=gridSpans(shifts.under,window);
        const required=staffing.map(({start,end,need})=>({start,end,need}));
        return {kind:'room',roomId:String(k+1),name,hours,needUnknown:null,required,
            staffing,under,
            overrides:[],noLead:[]};
    })};
}
let settingsEdit=0;
let coverageView='rooms';
let viewDay=true;
let review='';
function board() {
    if(coverageView!=='rooms')return '<div id="shared"></div>';
    const {partial}=pool(slot(week,day));
    const gaps = days.flatMap((label, d) => {
        const missing = missingGroups(d);
        return missing.length ? [row(missing.map(id => group(Number(id))).join(', '), btn('View ' + label, 'edit:' + d))] : [];
    });
    return (
        (viewDay ? '' : dates()) +
        '<div class="kv-actions"><span class="kv-small-strong" data-day-summary>'+ (groups.length-missingGroups(day).length) +
        ' of '+groups.length+' '+campWords.rooms+' covered'+(posts?'':' · '+atGoal(day)+' with '+ideal+'+')+'</span>'+(viewDay ? btn('Placements','layout:0') : btn('Back to day','layout:1'))+
        (profile.shared ? btn('Shared staffing','room') : '')+'</div>'+review+
        (viewDay ? '<div id="shared"></div>' : '')+
        (partial.length?card('Shared shifts by time',partial.map(t=>row(t.name,esc(groups[t.group].name)+' · '+t.window)).join('')):'') +
        (viewDay ? '' : '<div class="kv-actions">' +
        tab('This day', 'scope:0', !wholeWeek) +
        tab('Whole week', 'scope:1', wholeWeek) +
        '</div><div id="shared"></div>') +
        relief() +
        (gaps.length ? card('Below '+minimumLabel+' this week', gaps.join('')) : '') +
        card(
            'Time off',
            staff.map((_, i) => (job(i) === off ? row(person(i), btn('Cancel time off', 'clear:' + i)) : '')).join('') ||
                '<p>No one is off.</p>',
        )
    );
}
function placementDays(i:number,w:number){
    const today=localToday();
    const first=seasonDates.findIndex((date,d)=>weekOf(d)===w && date>=today);
    const mask=first<0?0:get(20,i,first);
    const dates=weekDates(w).flatMap((_,k)=>mask&(1<<k)?[slot(w, k)]:[]);
    return {first,mask,dates};
}
function placementChoices(i:number){
    const home=get(8,i);
    if(!home)return '';
    const options=seasonWeeks.map(w=>{
        const {first,mask,dates}=placementDays(i,w);
        if(!mask)return '';
        const range=dates.length===offsets.length ? labelDay(first)+' – '+labelDay(lastSlot(w)) : dates.map(labelDay).join(', ');
        return row('Week '+(w+1)+' · '+range,
            btn('Assign '+dates.length+(dates.length===1?' day':' days'),'placeOpen:'+i+':'+w+':'+home+':'+mask));
    }).join('');
    return options?'<div data-fill>'+expand('Assign open days',group(home),options)+'</div>':'';
}
function edit(i: number) {
    const p = staff[i];
    const weeks = seasonWeeks.map(w => {
        const current = !p || availableOn(i,slot(w));
        const date = labelDay(slot(w));
        return `<button class="kv-button kv-chip" type="button" data-week-index="${w}" aria-pressed="${current}" aria-label="Week ${w+1}, ${date}">${w+1} · ${date.slice(5)}</button>`;
    }).join('');
    return form(
        'staff:' + i,
        field('Name', 'name', p?.name) +
        select('Job / role', 'role', roles, p ? roles.indexOf(p.role) : 0) +
        '<div data-activity '+(p?.role==='Specialist'?'':'hidden')+'>'+field('Activity','activity',p?.activity,'text',false)+'</div>'+
        '<div data-head '+(p?.role==='Unit head'?'':'hidden')+'>'+select(cap(campWords.ageGroup)+' led','head',['Unassigned',...units],(p?.headOf??-1)+1)+'</div>'+
        select('Home '+campWords.room, 'group', picks(), p ? get(8, i) : 0, post=>eligible(i,post)) +
        '<fieldset class="kv-fieldset"><legend>Working weeks</legend><div class="kv-pair">'+weeks+'</div>'+
        '<span class="kv-small-muted">New weeks start without daily placements.</span></fieldset>'+
        '<div class="kv-small-strong" role="status" data-week-review hidden></div>',
        p ? 'Save' : 'Add '+campWords.teachers,
    )+(p?placementChoices(i):'');
}
function staffFields(editor: HTMLFormElement) {
    const preview=editor.parentElement?.querySelector<HTMLElement>('[data-personal]');
    if(preview)preview.hidden=true;
    const choices=editor.parentElement?.querySelector<HTMLElement>('[data-fill]');
    if(choices)choices.hidden=true;
    const role=roles[Number(editor.querySelector<HTMLSelectElement>('[name=role]')!.value)];
    editor.querySelector<HTMLElement>('[data-activity]')!.hidden=role!=='Specialist';
    editor.querySelector<HTMLElement>('[data-head]')!.hidden=role!=='Unit head';
    const note=editor.querySelector<HTMLElement>('[data-week-review]')!;
    if(!note.hidden){
        note.hidden=true;
        editor.querySelector('button:not([type])')!.textContent='Save';
    }
}
function submitStaff(editor: HTMLFormElement, data: FormData) {
    const i=Number(editor.dataset['action']!.split(':')[1]);
    const weeks=Array.from(editor.querySelectorAll<HTMLElement>('[data-week-index][aria-pressed=true]'),
        chip=>Number(chip.dataset['weekIndex']));
    const mask=weeks.reduce((m,w)=>m | (1<<w),0);
    const note=editor.querySelector<HTMLElement>('[data-week-review]')!;
    const removed=seasonWeeks.flatMap(w=>{
        if(mask&(1<<w))return [];
        const days=offsets.map(j=>placed(i,slot(w, j)));
        if(days[0] && days[0]!==off && days.every(g=>g===days[0]))
            return [groups[days[0]-1].name+' · '+labelDay(slot(w))+' – '+labelDay(lastSlot(w))];
        return days.flatMap((g,j)=>g?[labelDay(slot(w, j))+' · '+(g===off?'Time off':groups[g-1].name)]:[]);
    });
    if(staff[i] && requests.some(request=>{
        if(request.status!=='new' || request.teacherId!==String(i+1))return false;
        return seasonDates.some((date,d)=>date>=(request.startDate??'') && date<=(request.endDate??request.startDate??'9999-12-31') && availableOn(i,d) && !(mask & (1<<weekOf(d))));
    })){
        note.textContent='Review the pending time off request before removing its week.';
        note.hidden=false;
        note.scrollIntoView({block:'nearest'});
        return;
    }
    const summary='Remove these daily placements? '+removed.join(', ');
    if(mask && removed.length && (note.hidden || note.textContent!==summary)){
        if(seasonDates.some((_,d)=>!(mask & (1<<weekOf(d))) && placed(i,d)===off)){
            note.textContent='Keep weeks with approved time off selected. Review time off separately.';
        } else {
            note.textContent=summary;
            editor.querySelector('button:not([type])')!.textContent='Remove placements and save';
        }
        note.hidden=false;
        note.scrollIntoView({block:'nearest'});
        return;
    }
    data.set('mask',String(mask));
    data.set('confirmed',removed.length?'yes':'no');
    run(editor.dataset['action']!,data);
}
let selected = -1;
const approvals=new Map<string,Map<string,string>>();
const exampleEmail=(i:number)=>'staff'+i+'@example.invalid';
function personal(i:number){
    const shifts=seasonWeeks.map(w=>{
        const list=weekDates(w).map((_,k)=>{
            const d=slot(w, k),g=placed(i,d);
            const place=!availableOn(i,d)?'Not working':g===off?'Time off':busy(i,d)?'Check availability':destination(i,d).place;
            return row(labelDay(d),esc(place));
        }).join('');
        const title='Week '+(w+1),range=labelDay(slot(w))+' – '+labelDay(lastSlot(w));
        return w===week?list:expand(title,range,list);
    }).join('');
    const decisions=requests.filter(q=>q.teacherId===String(i+1)&&q.startDate).map(q=>{
        const approved=q.status==='accepted';
        const status=approved?'Approved':q.status==='notApproved'?'Declined':q.status==='replaced'?'Replaced':'Pending';
        const dates=seasonDates.filter(d=>d>=q.startDate! && d<=(q.endDate||q.startDate!));
        const snapshot=approvals.get(q.id);
        const period=esc([q.startDate,q.endDate!==q.startDate?q.endDate:null].filter(Boolean).join(' – '));
        if(!approved||!snapshot||!dates.length)return row(period,status);
        const ranges=decisionRanges(dates,snapshot,d=>{
            const index=seasonDates.indexOf(d);
            return placed(i,index)===off?absenceDetails.get(i+'-'+index)?.id:undefined;
        });
        if(ranges.length===1)return row(period,ranges[0].active?'Approved':'Canceled');
        const label=(d:string)=>labelDay(seasonDates.indexOf(d));
        return '<div data-decision>'+row(period,'Partly canceled')+ranges.map(r=>
            '<p class="kv-small-muted">'+(r.active?'Approved':'Canceled')+' · '+label(r.first)+
                (r.first===r.last?'':' – '+label(r.last))+'</p>').join('')+'</div>';
    }).join('');
    const notices=messages.filter(m=>m.teacherId===String(i+1)&&m.status==='sent'&&m.result==='Simulated')
        .reverse().map(m=>{
            const d=seasonDates.indexOf(m.date??'');
            const body=esc(m.body??'').split('\n').join('<br>');
            return '<div data-received>'+expand(esc(m.subject||'Message'),d<0?'Sent':labelDay(d),
                '<p>'+body+'</p>')+'</div>';
        }).join('');
    return '<div data-personal>'+expand('Staff preview','Week '+(week+1),
        '<p>'+esc(staff[i].name)+' · '+clockSpan(start,end)+' · '+currentBreak()+'</p>'+shifts+decisions+
        (notices?'<h3 class="kv-title">Messages</h3>'+notices:'')+
        '<p>Full days only · Use '+exampleEmail(i)+' · '+(storage?'Requests are saved in this installation.':'Fictional data stays in this tab.')+'</p><div data-request-form></div>')+'</div>';
}
function people() {
    const editing = selected >= 0 && selected < staff.length;
    return (
        '<div class="kv-actions">' +

        (canImport ? btn('Import '+campWords.teachers, 'go:import') : '') +
        '</div>' +
        '<div id="shared">' +
        card(
            editing ? person(selected) : selected === staff.length ? 'Add '+campWords.teachers : cap(campWords.teachers)+' details',
            selected < 0 ? '<p>Select a person to edit their job or home '+campWords.room+'.</p>' : edit(selected)+(editing?personal(selected):''),
        ) +
        '</div>'
    );
}
let editingGroup: { kind: 'group' | 'unit'; index: number; unit: number } | null = null;
function structure() {
    if (!editingGroup) return '<div id="shared"></div>';
    const { kind, index } = editingGroup;
    const unit = kind === 'unit';
    const name = unit ? units[index] : groups[index]?.name;
    const noun = unit ? campWords.ageGroup : campWords.room;
    const title = name ? esc(name) : 'New ' + noun;
    const fields = unit ? field(cap(campWords.ageGroup), 'name', name) :
        field(cap(campWords.room), 'name', name) + select(cap(campWords.ageGroup), 'unit', units, groups[index]?.unit ?? editingGroup.unit);
    return '<div id="shared">' + card(title, form(kind + ':' + index, fields, name ? 'Save' : 'Add ' + noun) +
        btn('Close', 'closegroup')) + '</div>';
}
function intake() {
    return card(
        'Import '+campWords.teachers,
        '<p>Paste fictional rows from Excel. Use Name, Job / role and optional '+cap(campWords.room)+', separated by tabs. Include headings to change the column order. Each row creates a separate job '+(storage?'in this installation.':'in this tab. Imported jobs stay out of Shared staffing.')+'</p>' +
            '<div class="kv-actions tabs">' +
            btn('Use example', 'example') +
            '<a download="camp-staff.tsv" href="data:text/tab-separated-values,Name%09Job%20%2F%20role%09'+encodeURIComponent(cap(campWords.room))+'%0A">Download template</a></div>' +
            form(
                'paste',
                '<label class="kv-field">'+cap(campWords.teachers)+' rows<textarea class="kv-textarea" name="rows" required>' +
                    esc(pasted) +
                    '</textarea></label>',
                'Check rows',
            ) +
            (draft ? form('commit', draft, 'Add to '+campWords.teachers) : ''),
    );
}
let reviewedWork='';
function localToday(){
    const now=new Date();
    return new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())).toISOString().slice(0,10);
}
function currentOpenDay(){
    const now=localToday();
    return seasonDates.findIndex(d=>d>=now);
}
function upcoming(){
    const today=localToday();
    const bookings=poolBookings(profile.room);
    return futureWork(seasonDates,today,d=>{
        const entries=staff.flatMap((p,i)=>{
            const g=placed(i,d);
            if(g===off || !availableOn(i,d))return [];
            const assignment=g?itinerary(i,d):dutyLabel(i,d);
            return assignment?[{name:p.name,assignment:assignment+(busy(i,d)?' · Check availability':'')}]:[];
        });
        for(const shift of bookings)if(shift.date===seasonDates[d]){
            entries.push({name:shift.name,assignment:groups[shift.group].name+' · '+shift.hours});
        }
        return entries;
    });
}
function workKey(weeks:ReturnType<typeof upcoming>){
    return JSON.stringify([camp,start,end,breaks,weeks]);
}
function future(){
    const weeks=upcoming();
    const ready=get(4) && reviewedWork===workKey(weeks);
    return card('Disable '+profile.words.center,
        '<p>Review today and the remaining season · '+clockSpan(start,end)+' · '+currentBreak()+'. '+(storage?'Disabling affects this installation.':'Disabling affects this tab only.')+' Assignments and history stay available when you reopen.</p>'+
        (profile.shared?'<p>Shared bookings are shown for reference. Manage them in Shared staffing.</p>':'')+
        (weeks.map(({week,days})=>expand('Week '+week,days.length+(days.length===1?' day':' days'),
            days.map(({day,entries})=>expand(labelDay(day),entries.length+' to review',
                entries.map(({assignment,name})=>row(esc(assignment),esc(name))).join(''))).join(''))).join('')||
            '<p>No future assignments.</p>')+
        btn('I reviewed future work','review')+(ready?btn('Disable '+profile.words.center,'disable'):''));
}
async function disableDepartment(button:HTMLButtonElement){
    if(button.disabled)return;
    button.disabled=true;
    const check=profile.shared && checkCampPlan();
    const current=!check || await check;
    if(!button.isConnected)return;
    if(!current || reviewedWork!==workKey(upcoming()) || !get(4)){
        reviewedWork='';
        message=current?'Assignments changed. Review future work again.':'Refresh Shared staffing and review future work again.';
    }else{
        act(11);
        pending=-1;
        reviewedWork='';
        record('Setup',profile.words.center+' disabled after review');
    }
    show();
    window.scrollTo(0,0);
}
function owner() {
    if (!get(3))
        return card(
            get(1) ? 'Scheduling closed for recovery' : get(2) ? profile.words.center+' disabled' : 'Owner review',
            '<p>Switch to the owner example to manage '+(exampleJobs.length?'links, recovery and departments':'this department')+'.</p>',
        );
    if (get(1))
        return card(
            'Reconcile before reopening',
            '<p>Scheduling is closed. Verify each restored link.</p>' +
                exampleJobs
                    .map(({id:i,name}) =>
                        get(5, i)
                            ? row(person(i) + ' ↔ ECLC example · ' + esc(name), btn('Confirm restored link', 'restore:' + i))
                            : '',
                    )
                    .join('') +
                btn('Reopen '+profile.words.center, 'reopen'),
        );
    if (get(2)) return card(profile.words.center+' is disabled', btn('Enable '+profile.words.center, 'enable'));
    return (
        (exampleJobs.length ? card(
            'Review job links',
            '<p>Practice confirming a second job in ECLC. These examples block Wednesdays in this tab only. Shared staffing uses separate sample jobs.</p>' +
                exampleJobs
                    .map(({id:i,name}) =>
                        row(
                            person(i) + ' · #' + (i + 1),
                            get(6, i)
                                ? get(7, i)
                                    ? btn('Refresh availability', 'refresh:' + i)
                                    : btn('Simulate stale availability', 'stale:' + i)
                                : pending === i
                                  ? 'ECLC example · '+esc(name)+' '+btn('Confirm link', 'link:' + i) + btn('Keep separate', 'decline')
                                  : btn('Review match', 'match:' + i),
                        ),
                    )
                    .join(''),
        ) : '') +
        (exampleJobs.length ? card(
            'Recovery rehearsal',
            '<p>Close scheduling and reconcile the current sample links. This exercise uses the active roster in this tab.</p>' +
                btn('Start reconciliation', 'recover'),
        ) : '') +
        profile.restrictions.map(({post})=>card(esc(groups[post-1].name)+' · Qualifications',
            '<p>Example clearances only. Remove assignments and the home post before revoking clearance.</p>'+
            staff.map((_,id)=>{
                const cleared=eligible(id,post);
                return row(person(id),btn(cleared?'Revoke clearance':'Grant clearance','clearance:'+id+':'+post+':'+Number(!cleared)));
            }).join(''))).join('')+
        future()
    );
}
function view() {
    if (page === 'history')
        return '<div id="shared"></div>';
    if(get(1)||get(2))return owner();
    if(page==='people')return owner();
    if (page === 'calendar')
        return '<div id="shared">'+matrix() + card(
            cap(campWords.teachers)+' by day',
            staff
                .map((p, i) =>
                    expand(
                        person(i),
                        esc(roleName(p)),
                        days.map((d, k) => row(d, esc(assignment(i, k)) + btn('Edit', 'edit:' + k))).join(''),
                    ),
                )
                .join(''),
        )+'</div>';
    if (page === 'day') return board();
    if (page === 'teachers') return people() + card('Without a home '+campWords.room,
        staff.map((p, i) => !get(8,i) && !duty(p) ? row(person(i), btn('Edit staff', 'editstaff:' + i)) : '').join('') ||
            '<p>All '+campWords.teachers+' have home '+campWords.rooms+'.</p>');
    if (page === 'rooms') return structure();
    if (page === 'import') return '<div id="shared">'+intake()+'</div>';
    if (page === 'setup')
        return '<div id="shared"><div slot="team" class="kv-actions">'+tab(cap(campWords.rooms),'go:rooms',false)+tab(cap(campWords.teachers),'go:teachers',false)+'</div></div>';
    if (page === 'leave')
        return (
            dates() + relief() + '<div id="shared"></div>' +
            card(
                'Full-day time off',
                '<label class="kv-label">Find staff <input type="search" class="kv-input" id="find-staff"></label>' +
                staff
                    .map((_, i) =>
                        row(
                            person(i)+' · '+esc(assignment(i)),
                            !working(i) ? '<span data-away>Not working this week</span>' : job(i) === off ? btn('Cancel time off', 'clear:' + i) : btn('Mark off', 'away:' + i),
                        ),
                    )
                    .join(''),
            )
        );
    if (page === 'tosend' && planBlocked())
        return (
            dates() +
            card(
                'Check availability',
                '<p>Refresh availability and resolve conflicts before sharing this day.</p>' +
                    btn('Check coverage', 'go:day'),
            )
        );
    if (page === 'tosend')
        return (
            '<div id="shared"></div>' + dates() +
            card(
                'Daily staffing summary',
                '<p>' +
                    esc(camp) +
                    ' · ' +
                    labelDay(slot(week, day)) +
                    ' · ' +
                    clockSpan(start,end) + ' · ' + currentBreak() +
                    '</p>' +
                    roster(day) +
                    btn('Print', 'print') +
                    btn('Copy summary', 'copy') +
                    '<p>Preview only. No messages are sent.</p>',
            )
        );
    return '<div id="shared"></div>';
}
type Edit = LeaveEdit | {type:'saveRecord';kind:'message';record:Message};
type QueueAction = Edit | {type:'saveRecords';changes:Edit[]} | {type:'sendMessages';ids:string[]};

function absences():Absence[]{
    return staff.flatMap((_,i)=>seasonDates.flatMap((date,d)=>{
        if(placed(i,d)!==off)return [];
        const key=i+'-'+d;
        return [{teacherId:String(i+1),date,...absenceDetail(absenceDetails,key)}];
    }));
}
function saveLeave(edits:LeaveEdit[],by?:string){
    const before=absences();
    const plan=planLeave(edits,{dates:seasonDates,requests,absences:before,
        available:(i,d)=>Boolean(staff[i] && availableOn(i,d))});
    const key=(a:Absence)=>(Number(a.teacherId)-1)+'-'+seasonDates.indexOf(a.date);
    const previous=new Map(before.map(a=>[key(a),a]));
    const next=new Set(plan.absences.map(key));
    let focus:number|undefined;
    for(const a of before){
        if(next.has(key(a)))continue;
        const i=Number(a.teacherId)-1,d=seasonDates.indexOf(a.date);
        act(busy(i,d)?16:18,i,0,d);
        absenceDetails.delete(key(a));
        focus??=d;
    }
    for(const a of plan.absences){
        const i=Number(a.teacherId)-1,d=seasonDates.indexOf(a.date);
        if(placed(i,d)!==off){
            act(3,i,off,d);
            focus??=d;
        }
        const old=previous.get(key(a));
        if(old && (old.reason??'')!==(a.reason??''))
            record('Absences','Edited time off, '+staff[i].name+' · '+labelDay(d));
        absenceDetails.set(key(a),{id:a.id,reason:a.reason,requestId:a.requestId});
    }
    for(const edit of edits){
        if(edit.kind!=='request')continue;
        const id=edit.record.id;
        const current=id?plan.requests.find(r=>r.id===id):plan.requests.at(-1);
        if(!current)continue;
        if(current.status==='accepted')approvals.set(current.id,approvedDays(current,plan.absences));
        const name=staff[Number(current.teacherId)-1]?.name??'Unmatched';
        record('Requests',requestHistory(requests.find(r=>r.id===id),current,name,value=>{
            const d=seasonDates.indexOf(value);
            return d<0?'Outside season':labelDay(d);
        }),by);
    }
    requests.splice(0,requests.length,...plan.requests);
    if(focus!==undefined){
        week=weekOf(focus);
        days=weekDays(week);
        day=dayOf(focus);
    }
    const answer=edits.find(e=>e.kind==='request' && e.record.status==='accepted');
    if(answer?.kind==='request')return answer.record.startDate?'Request accepted.':'Earlier request canceled.';
    if(edits[0].type==='removeRecord')return 'Time off canceled.';
    if(edits[0].kind==='absence')return 'Full-day time off saved.';
    return 'Request saved.';
}

// No transport. Validate a whole request before changing any assignment.
function queueAction(change: QueueAction) {
    const invalid = () => { throw new Error('Check this action. '+campWords.center+' supports full days in the current season.'); };
    if (get(1) || get(2)) return invalid();
    if (change.type === 'sendMessages') {
        const drafts = change.ids.map(id => messages.find(m => m.id === id && m.status === 'draft'));
        if (!drafts.length || drafts.some(m => !m)) return invalid();
        if(drafts.some(m=>m?.id?.startsWith('cover-') && m.date && m.date<localToday()))
            throw new Error('This assignment is in the past. Discard its draft before continuing.');
        if(new Set(change.ids).size!==change.ids.length || drafts.some(m=>!canSimulate(m!)))return invalid();
        drafts.forEach(m => Object.assign(m!, { status: 'sent', result: 'Simulated', sentAt: new Date().toISOString() }));
        return 'Preview only. No messages were sent.';
    }
    const edits = change.type === 'saveRecords' ? change.changes : [change];
    if(!edits.length)return invalid();
    const leave=edits.filter((edit):edit is LeaveEdit=>edit.kind!=='message');
    if(leave.length)return leave.length===edits.length?saveLeave(leave):invalid();
    const apply = edits.map(edit => {
        if (edit.kind === 'message') {
            if(!edit.record.id && edit.record.body?.trim() && staff[Number(edit.record.teacherId)-1])
                return ()=>messages.push({...edit.record,id:'written-'+crypto.randomUUID(),status:'draft'});
            const old = messages.find(m => m.id === edit.record.id && m.status === 'draft');
            if (!old) return invalid();
            return () => Object.assign(old, edit.record);
        }
        return invalid();
    });
    apply.forEach(save => save());
    return storage ? 'Message updated. Wait for Saved.' : 'Message saved in the preview.';
}

type SharedScreen = {
    target: HTMLElement | null;
    history: Entry[];
    submitRequest?:(request:StaffRequest)=>Promise<{outcome:string;message?:string}>;
    grid?:DayPlan[];
    coverageView:string;
    season:{dates:string[]; title:string};
    initialDay:string;
    currentDate:string;
    assignmentDays?:Record<string,{missing:string[];out:string[]}>;
    week: string;
    name: string;
    breaks:number;
    onSettings(values:{name:string;start:string;end:string;breaks:number}): Promise<void>;
    onQueue(change: QueueAction, settle:(ok:boolean,said:string)=>void): Promise<void>;
    onNavigate(key: string, id?: string): void;
    screen: string;
    data: Records;
    today: string;
    days: { date: string; name: string; line: string; chosen: boolean; missing: string[]; absent: string[] }[];
    blocked: boolean;
    plan: { all: string; summary: string };
    onDay(date: string): void;
    onSelect(id: string): void;
    onMove(id: string, room: string | null): void;
};
let mount: (screen: SharedScreen) => void;
function present(target: HTMLElement | null) {
    const date = (i: number) => seasonDates[slot(week, i)];
    const today = date(day);
    const words = campWords;
    const teachers = staff.flatMap((p, i) =>
        page === 'day' && (!working(i) || job(i) === off)
            ? []
            : [{ id: String(i + 1), name: p.name, role: page==='day' && covering(i,slot(week, day))>=0 ? dutyLabel(i,slot(week, day)) : roleName(p), active: true, email: exampleEmail(i) }],
    );
    const shared=page==='day'&&!wholeWeek?pool(slot(week,day)).staff:[];
    const data: Records = {
        words,
        center: { name:camp, channels: ['email', 'copy'], defaultChannel: 'email', openWeekdays: [...profile.weekdays], openTime: start, closeTime: wallTime(end) },
        messages, requests,
        teachers: [...teachers,...shared],
        ageGroups: units.map((name, i) => ({ id: String(i + 1), name })),
        rooms: groups.map((g, i) => ({
            id: String(i + 1),
            ageGroupIds: [String(g.unit + 1)],
            name: g.name,
            displayOrder: i,
            active: true,
        })),
        usualBlocks: [...teachers,...shared].flatMap((t) => {
            const i = Number(t.id) - 1,
                group = 'group' in t ? t.group : page === 'teachers' || page === 'rooms' ? get(8, i) : job(i);
            const shifts=page==='day' && posts && !('group' in t) ? segments(i,slot(week,day)) : [{group,start,end,index:0}];
            const weekdays=page==='rooms' ? profile.weekdays : [profile.weekdays[day]];
            return weekdays.flatMap(weekday=>shifts.map(s=>({
                id:'shift-'+t.id+'-'+weekday+(s.index?'-'+s.index:''),
                teacherId:t.id,weekday,start:wallTime(s.start),end:wallTime(s.end),
                roomId:s.group ? String(s.group) : null,
                kind:s.group ? 'room' as const : 'onShift' as const,
            })));
        }),
        absences:absences(),
        covers: [],
        dayChanges: [],
        meetings: [],
        programs: [],
    };
    const summaries = days.map((_, d) => {
        const missing = missingGroups(d);
        const absent = staff.flatMap((_, i) => job(i, d) === off ? [String(i + 1)] : []);
        const away = absent.length;
        return {
            date: date(d),
            name: labelDay(slot(week, d)),
            missing, absent,
            line: (missing.length ? missing.length + ' below '+(posts?'target':minimum) : posts?'All posts covered':minimum+'+ per '+campWords.room) + ' · ' + away + ' absent'+(uncovered(d).length?' · Review duties':''),
            chosen: d === day,
        };
    });
    const closed = Boolean(get(1) || get(2));
    const employee=selected;
    mount({
        submitRequest:page==='teachers'&&staff[employee]&&!closed ? async request=>{
            if(!target?.isConnected || page!=='teachers'||employee!==selected || get(1)||get(2))return {outcome:'closed'};
            try{
                const entry=staffRequest(request,employee,exampleEmail(employee),localToday(),{
                    dates:seasonDates,absences:absences(),requests,available:availableOn});
                saveLeave([{type:'saveRecord',kind:'request',record:entry}],'Staff form');
                checkpoint();
                if(storage)await storage.flush();
                return {outcome:'sent'};
            }catch(error){return {outcome:'refused',message:error instanceof Error?error.message:'Check the request.'};}
        }:undefined,
        target, breaks,
        async onSettings(values){
            if(get(1)||get(2)||page!=='setup')return;
            const edit=++settingsEdit;
            const name=values.name.trim();
            const notice=el('notice');
            if(!name||!validClock(values.start)||!validClock(values.end)||values.start===values.end||
                (!profile.overnight && values.start>values.end)){
                notice.textContent=profile.overnight?'Enter a name and different opening and closing times.':'Enter a name and valid hours with a later closing time. Changes were not saved.';
                return;
            }
            const open=toMinutes(values.start),close=serviceMinute(toMinutes(values.end),open);
            const closing=toTime(close);
            if(!breakPolicy(values.breaks,values.start,closing)){
                notice.textContent='Choose a break shorter than the working day. Changes were not saved.';
                return;
            }
            if(posts && engine.desk_hours(open,close)){
                notice.textContent='These hours would cut off a saved shift. Edit the shift first.';
                return;
            }
            if(name!==camp||start!==values.start||end!==closing||breaks!==values.breaks){
                camp=name;
                start=values.start;
                end=closing;
                breaks=values.breaks;
                record('Setup',profile.words.center+' settings saved · '+camp+' · '+clockSpan(start,end)+' · '+currentBreak());
                checkpoint();
            }
            if(storage){
                notice.textContent='Saving…';
                await storage.flush();
                if(edit!==settingsEdit || page!=='setup')return;
            }
            notice.textContent=profile.words.center+' settings saved.'+(profile.overnight?' '+clockSpan(start,end):'');
        },
        history:log, coverageView, initialDay:seasonDates[currentOpenDay()]??localToday(),currentDate:localToday(),
        season:{dates:seasonDates,title:labelDay(0)+' – '+labelDay(seasonDates.length-1)},
        assignmentDays:page==='day' && !closed && coverageView!=='rooms' ? Object.fromEntries(seasonDates.map((dt,d)=>[dt,{
            missing:groups.filter((_,k)=>intervals(k+1,d).under.length).map(g=>g.name),
            out:staff.filter((_,i)=>placed(i,d)===off).map(p=>p.name)
        }])):undefined,
        grid:!closed && page==='day' && coverageView==='rooms' && viewDay ? gridWindows(start,end).map((window,i)=>coveragePlan(addDays(today,i),window)):undefined,
        screen: page,
        data: closed ? { words, teachers: [], rooms: [] } : data,
        today,
        days: summaries,
        blocked: planBlocked(),
        plan: plans(),
        name: camp,
        week: 'Week ' + (week + 1) + ' · ' + weekRange(week),
        async onQueue(change,settle) {
            let ok=false;
            try {
                message = queueAction(change);
                data.absences=absences();
                if(change.type==='sendMessages'||(change.type==='saveRecords'?change.changes[0]:change).kind==='message')
                    record('Messages',message);
                reconcile();
                remember();
                checkpoint();
                if(storage)await storage.flush();
                ok=true;
            } catch (error) {
                message = error instanceof Error ? error.message : 'Check this action.';
            }
            if (!target?.isConnected) return;
            el('notice').textContent=message;
            settle(ok,message);
            const editing=change.type==='saveRecord' && change.record.id && (
                change.kind==='message' && !change.record.status ||
                change.kind==='request' && (!change.record.status || change.record.checked));
            if(!editing && ok)show();
        },
        onNavigate(key, id) {
            if(key==='view' && id && ['rooms','week','month'].includes(id)){
                coverageView=id;
                run('layout:1');
                return;
            }
            if(key==='pick' && id){
                const selected=seasonDates.indexOf(id);
                if(selected<0){el('notice').textContent='Choose an open day in this season.';return;}
                week=weekOf(selected);
                days=weekDays(week);
                run('day:'+dayOf(selected));
                return;
            }
            if(key==='placements' && id){
                run('layout:0');
                return;
            }
            if (key === 'add' && page==='teachers') return run('editstaff:'+staff.length);
            if (key === 'previous' || key === 'next' || key === 'today') {
                if(page==='day'){
                    const dir=key==='next'?1:-1;
                    let next=slot(week, day)+dir*(coverageView==='week'?offsets.length:1);
                    if(coverageView==='month'){
                        const month=today.slice(0,7);
                        const choices=seasonDates.filter(d=>dir>0?d.slice(0,7)>month:d.slice(0,7)<month);
                        next=seasonDates.indexOf(choices[dir>0?0:choices.length-1]);
                    }
                    if(key==='today')next=currentOpenDay();
                    if(!seasonDates[next]){el('notice').textContent='Outside the season.';return;}
                    week=weekOf(next);
                    days=weekDays(week);
                    run('day:'+dayOf(next));
                    return;
                }
                const n = key === 'today' ? weekOf(currentOpenDay()) : week + (key === 'next' ? 1 : -1);
                if (n < 0 || n >= seasonWeeks.length) {
                    el('notice').textContent = 'Outside the season.';
                    return;
                }
                run('week:' + n);
                return;
            }
            if (key === 'day' && id) {
                const selectedDay = seasonDates.indexOf(id);
                if (selectedDay < 0) {
                    el('notice').textContent='Choose an open day from '+labelDay(0)+' to '+labelDay(seasonDates.length-1)+'.';
                    return;
                }
                week=weekOf(selectedDay);
                days=weekDays(week);
                day=dayOf(selectedDay);
            }
            if (key === 'rooms' && id) return run('editgroup:' + (Number(id) - 1));
            if (key === 'add-room') return run('editgroup:' + groups.length + ':' + (id || '1'));
            if (key === 'add-age-group') return run('editunit:' + units.length);
            if (key === 'unit' && id) return run('editunit:' + (Number(id) - 1));
            if (key === 'teachers' && id) run('editstaff:' + (Number(id) - 1));
            else run('go:' + key);
        },
        onDay(value) {
            const d = summaries.findIndex((x) => x.date === value);
            if (d >= 0) {
                run('day:' + d);
            }
        },
        onSelect(id) {
            run('editstaff:' + (Number(id) - 1));
        },
        onMove(id, room) {
            const person= profile.shared ? floatIndex(id) : -1;
            if(person>=0){
                if(profile.room===undefined||page!=='day'||wholeWeek||get(1)||get(2))return;
                void placeFloat(profile.room,person,today,start,end,Number(room)).then(ok=>{
                    message=ok?(room?'Shared assignment saved.':'Shared assignment released.'):'Open Shared staffing to refresh or release the existing assignment.';
                    if(document.getElementById('content'))show();
                });
                return;
            }
            const form = new FormData();
            form.set('group', room ?? '0');
            form.set('span', wholeWeek ? '1' : '0');
            run((page === 'rooms' ? 'home:' : 'assign:') + (Number(id) - 1), form);
        },
    });
}
export function refreshCamp(){reviewedWork='';show();}
function show() {
    reconcile();
    remember();
    el('access').textContent = get(3) ? 'Owner · switch' : 'Director · switch';
    el('notice').textContent = message || (week===weekOf(currentOpenDay()) && seasonDates[currentOpenDay()]!==localToday() ? 'Not open today. Showing the next working week.' : '');
    paint={pool:snapshot(readPool),coverage:snapshot(calculateCoverage),segments:snapshot(readSegments)};
    try {
        el('content').innerHTML = view();
        present(document.getElementById('shared'));
        checkpoint();
    } finally { paint=undefined; }
}
let batch: { name: string; role: string; group: number }[] = [];
function checkRows() {
    draft = '';
    batch = [];
    batch = staffRows(pasted,{room:campWords.room,roles,groups:picks()});
    draft = batch
        .map(
            (b, i) =>
                '<div class="row intake"><strong>' +
                esc(b.name) +
                '</strong>' +
                select(
                    'Job / role',
                    'role' + i,
                    [...roles, 'Check ' + b.role],
                    roles.includes(b.role) ? roles.indexOf(b.role) : roles.length,
                ) +
                select(cap(campWords.room), 'group' + i, [...picks(), 'Check '+campWords.room], b.group < 0 ? picks().length : b.group) +
                '</div>',
        )
        .join('');
}
let checking:HTMLElement|undefined;
export async function withVerifiedPlan(proceed:()=>void){
    const source=el('shared');
    if(!source || checking===source || get(1) || get(2) || planBlocked())return;
    const check=profile.shared && checkCampPlan();
    if(check){
        checking=source;
        el('notice').textContent='Checking shared staffing…';
        const verified=await check;
        if(checking===source)checking=undefined;
        if(!source.isConnected)return;
        if(!verified){
            el('notice').textContent='Refresh Shared staffing in Both departments and review the plan before sharing.';
            el('notice').scrollIntoView({block:'nearest'});
            return;
        }
        el('notice').textContent='';
    }
    proceed();
}
export function outputPlan(text:string,mode:'print'|'copy'){
    return withVerifiedPlan(()=>mode==='print'?printPlan(text):void copySummary(text));
}
async function copySummary(summary:string){
    const button=el('content').querySelector('[data-action="copy"]');
    let notice='Summary copied.';
    try{
        await navigator.clipboard.writeText(summary);
    }catch{
        notice='Clipboard unavailable. Use Print.';
    }
    if(button?.isConnected)el('notice').textContent=notice;
}
function saveDesk(action:string,val:(key:string)=>string){
    const [op,x,y,z,key='0']=action.split(':');
    const g=Number(op==='need'||op==='relieve'?x:y),d=slot(week,day);
    const post=groups[g-1];
    if(!posts || !post || !['leave','day'].includes(page))throw new Error(err[1]);
    const time=(key:string)=>validClock(val(key))?serviceTime(val(key)):'';
    if(op==='need'){
        const base=Number(val('base')),peak=Number(val('peak')),at=time('at');
        if(![base,peak].every(n=>Number.isInteger(n)&&n>=1&&n<=99))
            throw new Error('Enter 1 to 99 staff for each part of the day.');
        if(!at||at<=start||at>=end)throw new Error('Choose a change time between opening and closing.');
        const prior=requirement(g);
        if(base===prior.base && at===prior.at && peak===prior.peak)return 'Staffing already matches.';
        const code=engine.desk_need(g,base,toMinutes(wallTime(at)),peak);
        if(code)throw new Error(err[code]);
        const text=post.name+' · '+base+' at opening · '+peak+' from '+wallTime(at)+' every open day.';
        record('Setup',text);
        return text;
    }
    const from=time('start'),until=time('end');
    const timed=op!=='remove' && op!=='split';
    if(timed && (!from||!until||from<start||until>end||from>=until))
        throw new Error('Choose a start before the end, within '+clockSpan(start,end)+'.');
    const relief=op==='relieve';
    let i=Number(x);
    if(relief){
        const spare=deskSpares(d)[Number(val('person'))-1];
        if(!spare)throw new Error('Choose available staff for relief.');
        i=spare.id;
        const gap=intervals(g,d).under[Number(z)];
        if(Number(y)!==d || !gap || from>=gap.end || until<=gap.start)
            throw new Error('Choose a shift that covers part or all of this gap.');
        if(postPresence(i,{start:from,end:until},posts.away).note)
            throw new Error('Relief overlaps a '+posts.away.label.toLowerCase()+'. Adjust the times or choose another person.');
    }
    if(!staff[i] || (!relief && Number(z)!==d))throw new Error(err[1]);
    const before=destination(i,d);
    const schedule=segments(i,d);
    const index=Number(key);
    const source=schedule.find(s=>s.index===index);
    if(!source || (!relief && source.group!==g))throw new Error('Check this assignment again.');
    const target=Number(val('post'));
    if((op==='leg'||op==='split') && (!groups[target-1] || (op==='split' && target===g)))
        throw new Error('Choose a destination post for this shift.');
    const open=minutes(start),close=minutes(end);
    let code:number;
    if(op==='split'){
        const at=time('at');
        if(!at||at<=source.start||at>=source.end)throw new Error('Choose a handoff inside this shift.');
        code=engine.desk_split(i,d,index,target,minutes(at),open,close);
    }else if(relief){
        code=engine.desk_shift(i,d,g,minutes(from),minutes(until),open,close);
    }else{
        code=engine.desk_leg(i,d,op==='leg'?schedule.length:index,op==='remove'?0:op==='leg'?target:g,
            timed?minutes(from):0,timed?minutes(until):0,open,close);
    }
    if(code)throw new Error(code===1?'Check the post and hours. Shifts cannot overlap.':err[code]);
    trackDay(i,d,before);
    const text=staff[i].name+' · '+labelDay(d)+' · '+itinerary(i,d);
    if(!relief && before.place!==destination(i,d).place)record('Schedules',text);
    return text+(seasonDates[d]>=localToday()?'. Check To send.':'.');
}
function action(a: string, f = new FormData()) {
    const [op, x] = a.split(':');
    if (!canImport && ['example','paste','commit'].includes(op)) return;
    const i = Number(x);
    const val = (k: string) => String(f.get(k) ?? '').trim();
    const name = val('name');
    message = '';
    review='';
    switch (op) {
        case 'editgroup':
        case 'editunit':
            editingGroup = { kind: op === 'editgroup' ? 'group' : 'unit', index: i, unit: Number(a.split(':')[2] ?? 1) - 1 };
            page = 'rooms';
            break;
        case 'closegroup':
            editingGroup = null;
            break;
        case 'go':
            if (!isRoute(x)) return;
            coverageView='rooms';
            viewDay=true;
            editingGroup = null;
            selected = -1;
            wholeWeek = false;
            page = x;
            pending = -1;
            draft = '';
            batch = [];
            break;
        case 'week':
            week = i;
            days = weekDays(i);
            day = i===weekOf(currentOpenDay()) ? dayOf(currentOpenDay()) : 0;
            break;
        case 'layout':
            viewDay=i===1;
            wholeWeek=false;
            break;
        case 'scope':
            wholeWeek = i === 1;
            break;
        case 'editstaff':
            selected = i;
            page = 'teachers';
            break;
        case 'day':
            day = i;
            break;
        case 'edit':
            coverageView='rooms';
            viewDay=true;
            day = i;
            page = 'day';
            break;
        case 'access':
            act(13, 0, 1 - get(3));
            pending = -1;
            break;
        case 'print':
        case 'copy': {
            if(page==='tosend')void outputPlan(plans().summary,op);
            return;
        }
        case 'match':
            if(page!=='people' || !get(3) || get(1) || get(2) || !exampleJobs[i] || get(6,i))throw new Error(err[8]);
            pending = i;
            break;
        case 'decline':
            pending = -1;
            break;
        case 'link':
            if (page!=='people' || !exampleJobs[i] || pending !== i) throw new Error(err[8]);
            act(4, i, 1);
            pending = -1;
            message = 'Linked. Refresh availability before assigning.';
            break;
        case 'refresh':
            act(6, i);
            message =
                'Availability refreshed. Wednesday is unavailable.' +
                (job(i, 2) > 0 && job(i, 2) !== off ? ' Reassign Wednesday coverage.' : '');
            break;
        case 'stale':
            act(5, i);
            message = 'Assignments blocked until refreshed.';
            break;
        case 'recover':
            act(7);
            pending = -1;
            break;
        case 'restore':
            act(8, i, 1);
            break;
        case 'reopen':
            act(9);
            message = 'Reopened. Refresh linked staff before assigning.';
            break;
        case 'review':
            act(10);
            reviewedWork=workKey(upcoming());
            message = 'Review complete. Disable below or continue scheduling.';
            break;
        case 'disable': {
            const button=el('content').querySelector<HTMLButtonElement>('[data-action="disable"]');
            if(button)void disableDepartment(button);
            return;
        }
        case 'enable':
            act(12);
            record('Setup',profile.words.center+' enabled');
            break;
        default:
            if (get(1) || get(2)) throw new Error(err[2]);
            if (['group', 'unit', 'staff'].includes(op) && !name) throw new Error('Enter a name.');
            switch (op) {
                case 'clearance': {
                    const [,,post,grant]=a.split(':').map(Number);
                    if(page!=='people'||!get(3)||!staff[i]||!profile.restrictions.some(r=>r.post===post))throw new Error(err[5]);
                    if(grant!==Number(!eligible(i,post)))throw new Error('Review the current clearance first.');
                    const code=engine.change(29,i,post,grant);
                    if(code)throw new Error(code===11?'Remove the home post and all shifts here, including those held during time off, before revoking clearance.':err[code]);
                    message=staff[i].name+' · '+groups[post-1].name+' clearance '+(grant?'granted.':'revoked.');
                    record('Setup',message);
                    break;
                }
                case 'remove':
                case 'split':
                case 'leg':
                case 'shift':
                case 'need':
                case 'relieve':
                    message=saveDesk(a,val);
                    break;
                case 'placeOpen': {
                    const [,,w,home,expected]=a.split(':').map(Number);
                    const {first,mask,dates}=placementDays(i,w);
                    if(page!=='teachers'||selected!==i||!seasonWeeks.includes(w)||!mask||mask!==expected||
                        home!==get(8,i)||!el('content').querySelector('[data-fill]:not([hidden])'))
                        throw new Error('Review the saved job and open days again.');
                    const before=dates.map(d=>destination(i,d));
                    act(26,i,mask,first);
                    dates.forEach((d,n)=>trackDay(i,d,before[n]));
                    message=staff[i].name+' · '+groups[home-1].name+' · Week '+(w+1)+' · '+dates.length+
                        (dates.length===1?' day':' days')+'. Check To send.';
                    break;
                }
                case 'home':
                    act(14, i, +val('group'));
                    message = 'Home '+campWords.room+' updated. Daily coverage is unchanged.';
                    break;
                case 'release-duty':
                    act(25,i,0,slot(week, day));
                    message='Cover released. Review this duty.';
                    break;
                case 'duty': {
                    const d=slot(week, day),sub=Number(val('sub'));
                    if(!val('sub') || !dutyChoices(d).some(o=>o.i===sub))throw new Error(err[10]);
                    const before=destination(sub,d);
                    act(24,i,sub,d);
                    const label=labelDay(d)+' · '+staff[sub].name+' covering '+duty(staff[i])+' for '+staff[i].name;
                    record('Schedules',label);
                    dutyLog.set(i+':'+d,{holder:i,sub,d,label});
                    trackDay(sub,d,before);
                    message=label+'.'+(seasonDates[d]>=localToday()?' Check To send.':'');
                    break;
                }
                case 'relief': {
                    const g=Number(a.split(':')[2]), d=slot(week, day);
                    if(staff[i].role!=='Counselor')throw new Error(err[1]);
                    const before=destination(i,d);
                    act(19,i,g,d);
                    trackDay(i,d,before);
                    message=staff[i].name+' assigned to '+groups[g-1].name+' · '+days[day]+'.'+(seasonDates[d]>=localToday()?' Check To send.':'');
                    break;
                }
                case 'proceed':
                case 'assign': {
                    const [, ,room,scope]=a.split(':');
                    const g=Number(room??val('group')), span=(scope??val('span'))==='1';
                    const warning=impact(i,g,span);
                    if(op==='assign' && warning){
                        review=card('Review '+person(i)+' → '+group(g),'<p>'+warning+'</p><div class="kv-actions">'+
                            btn('Move anyway','proceed:'+i+':'+g+':'+Number(span))+btn('Keep placement','day:'+day)+'</div>');
                        message='Review the effect on coverage before moving.';
                        break;
                    }
                    const moved=(span?offsets:[day]).filter(k=>job(i,k)!==g);
                    const prior=moved.map(k=>destination(i,slot(week, k)));
                    if(span)act(15,i,g,slot(week));
                    else act(3,i,g,slot(week, day));
                    moved.forEach((k,n)=>trackDay(i,slot(week, k),prior[n]));
                    message = 'Assignment updated.'+(moved.some(k=>seasonDates[slot(week, k)]>=localToday())?' Check To send.':'');
                    break;
                }
                case 'away':
                    act(3, i, off, slot(week, day));
                    message = staff[i].name+' off · '+days[day]+' · '+(groups[get(16,i,slot(week, day))-1]?.name ?? roleName(staff[i]));
                    break;
                case 'clear':
                    act(busy(i,slot(week, day)) ? 16 : 18, i, 0, slot(week, day));
                    absenceDetails.delete(i+'-'+(slot(week, day)));
                    message = 'Time off canceled. '+assignment(i)+'.';
                    break;
                case 'staff': {
                    const role=roles[Number(val('role'))], g=Number(val('group')), mask=Number(val('mask'));
                    if(!role || !Number.isInteger(g) || g<0 || g>groups.length) throw new Error(err[1]);
                    if(!mask)throw new Error('Choose at least one working week.');
                    const next:Staff={name,role};
                    if(role==='Specialist' && val('activity')) next.activity=val('activity');
                    if(role==='Unit head' && Number(val('head'))){
                        const index=Number(val('head'))-1;
                        if(!units[index]) throw new Error(err[1]);
                        next.headOf=index;
                    }
                    const prior=staff[i];
                    if(prior?.role===role && prior.rotation!==undefined)next.rotation=prior.rotation;
                    if(prior && prior.name===name && prior.role===role && next.activity===prior.activity &&
                        next.headOf===prior.headOf && g===get(8,i) &&
                        seasonWeeks.every(w=>availableOn(i,slot(w))===Boolean(mask&(1<<w)))){
                        const choices=el('content').querySelector<HTMLElement>('[data-fill]');
                        if(choices)choices.hidden=false;
                        const preview=el('content').querySelector<HTMLElement>('[data-personal]');
                        if(preview)preview.hidden=false;
                        el('notice').textContent='No changes to save.';
                        return;
                    }
                    const changedDuty=(prior?duty(prior):'')!==duty(next) || prior?.headOf!==next.headOf;
                    if(prior && (changedDuty || prior.role!==role) &&
                        seasonDates.some((_,d)=>coveredBy(i,d)>=0 || covering(i,d)>=0)) throw new Error(err[10]);
                    act(val('confirmed')==='yes'?22:21,i,g,mask);
                    if(changedDuty)act(23,i,Number(Boolean(duty(next))));
                    staff[i]=next;
                    message=cap(campWords.teachers)+' saved. '+roleName(next)+' · Weeks '+seasonWeeks.filter(w=>mask&(1<<w)).map(w=>w+1).join(', ');
                    break;
                }
                case 'unit':
                    if (units.some((u, k) => k !== i && u.toLowerCase() === name.toLowerCase()))
                        throw new Error('That '+campWords.ageGroup+' already exists.');
                    if(staff.some((p,n)=>p.headOf===i && seasonDates.some((_,d)=>coveredBy(n,d)>=0)))throw new Error(err[10]);
                    units[i] = name;
                    editingGroup = null;
                    message = cap(campWords.ageGroup)+' saved.';
                    break;
                case 'group':
                    if (
                        ['unassigned', 'time off'].includes(name.toLowerCase()) ||
                        groups.some((g, k) => k !== i && g.name.toLowerCase() === name.toLowerCase())
                    )
                        throw new Error('Choose a unique '+campWords.room+' name.');
                    if (!Number.isInteger(+val('unit')) || !units[+val('unit')]) throw new Error(err[1]);
                    if (i === groups.length) act(1);
                    groups[i] = { name, unit: +val('unit') };
                    editingGroup = null;
                    message = cap(campWords.room)+' saved.';
                    break;
                case 'example':
                    pasted = 'Alex Reed\tUnit head\t' + groups[0].name + '\nSam Lee\tCounselor';
                    checkRows();
                    break;
                case 'paste':
                    pasted = String(f.get('rows') ?? '');
                    checkRows();
                    break;
                case 'commit': {
                    if (!batch.length) throw new Error('Check the rows first.');
                    const accepted = batch.map((b, n) => {
                        const r = val('role' + n),
                            g = val('group' + n);
                        if (!r || !g || !roles[+r] || !picks()[+g])
                            throw new Error('Check the role and '+campWords.room+' on row ' + (n + 1) + '. Nothing added.');
                        return { name: b.name, role: roles[+r], group: +g };
                    });
                    accepted.forEach((b) => add(b.name, b.role, b.group));
                    message = batch.length + ' jobs added. No links created.';
                    draft = pasted = '';
                    batch = [];
                    page = 'teachers';
                    break;
                }
                default:
                    return;
            }
    }
    if(message && ['staff','home','group','unit','setup','commit'].includes(op))
        record(['group','unit'].includes(op)?'Rooms':'Teachers',message+(name?' · '+name:''));
    show();
    if(op==='review'){
        el('content').querySelector<HTMLButtonElement>('[data-action="disable"]')?.focus();
    }else if (message || op === 'go' || op === 'edit') window.scrollTo(0, 0);
}
function run(a: string, f?: FormData) {
    try {
        action(a, f);
    } catch (e) {
        if (/^(assign|proceed|home|relief|placeOpen):/.test(a)) show();
        el('notice').textContent = e instanceof Error ? e.message : 'Check this action.';
        el('notice').scrollIntoView({ block: 'nearest' });
    }
}
el('workspace').addEventListener('submit', (e) => {
    e.preventDefault();
    const target = e.target as HTMLFormElement;
    if(target.dataset['action']?.startsWith('staff:')) return submitStaff(target,new FormData(target));
    run(target.dataset['action']!, new FormData(target));
});
el('workspace').addEventListener('click', (e) => {
    const chip=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-week-index]');
    if(chip){
        chip.setAttribute('aria-pressed',String(chip.getAttribute('aria-pressed')!=='true'));
        staffFields(chip.form!);
        return;
    }
    const target = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (target) run(target.dataset['action']!);
});
el('workspace').addEventListener('input', (e) => {
    const editor=(e.target as HTMLElement).closest<HTMLFormElement>('form[data-action^="staff:"]');
    if(editor) staffFields(editor);
    if(e.target instanceof HTMLInputElement && e.target.id==='find-staff'){
        const term=e.target.value.toLowerCase();
        el('content').querySelectorAll<HTMLElement>('[data-away],[data-action^="away:"],[data-action^="clear:"]').forEach(button=>{
            const line=button.closest<HTMLElement>('.row')!;
            line.hidden=!line.textContent?.toLowerCase().includes(term);
        });
    }
    if (e.target instanceof HTMLTextAreaElement && e.target.name === 'rows') {
        pasted = e.target.value;
        draft = '';
        batch = [];
        document.querySelector('form[data-action="commit"]')?.remove();
    }
});
el('access').onclick = () => run('access');
let isRoute: (key: string) => boolean;
let printPlan:(text:string)=>void;
// The engine owns placements. The host owns the labels, queues and history.
// Save them together, excluding UI state, import drafts and access controls.
function staffingSnapshot():StaffingState {
    return {
        version:1, department, first:seasonDates[0], commands, camp, start, end, breaks,
        units, groups, staff, log, requests, messages, absenceDetails:[...absenceDetails], dutyLog:[...dutyLog],
        approvals:[...approvals].map(([id,days])=>[id,[...days]]),
        conversations:[...conversations.values()].map(({notice,...thread})=>({...thread,notice:notice?.id})),
    };
}
let baseline:string|undefined;
function checkpoint() {
    if(!storage)return;
    const state=staffingSnapshot();
    // A first visit must not compete with a director's actual first save.
    const next=JSON.stringify(state);
    if(baseline!==undefined && next!==baseline)storage.save(state);
    baseline=next;
}
if(storage){
    engine=trackEngine(engine,commands);
    if(saved){
        let jobs=staff.length,locations=groups.length;
        let open=toMinutes(start),close=toMinutes(end);
        for(const [key,op,i] of commands){
            if(key==='desk_hours'){open=op;close=i;}
            if(key!=='change')continue;
            if(op===1)locations++;
            if(op===2 || ((op===21||op===22)&&i===jobs))jobs++;
        }
        if(saved.first!==seasonDates[0] || jobs!==saved.staff.length || locations!==saved.groups.length ||
            saved.staff.some(p=>!roles.includes(p.role)) || (!profile.overnight && saved.end>='24:00') ||
            (posts && (toTime(open)!==saved.start || toTime(close)!==saved.end)))throw new Error('The saved staffing profile has changed.');
        ({camp,start,end,breaks}=saved);
        units.splice(0,units.length,...saved.units);
        groups.splice(0,groups.length,...saved.groups);
        staff.splice(0,staff.length,...saved.staff);
        log.push(...saved.log);
        requests.splice(0,requests.length,...saved.requests);
        messages.splice(0,messages.length,...saved.messages);
        for(const [key,m] of restoreThreads(saved))conversations.set(key,m);
        for(const [key,d] of saved.dutyLog)dutyLog.set(key,d);
        for(const [key,a] of saved.absenceDetails)absenceDetails.set(key,a);
        for(const [id,days] of saved.approvals)approvals.set(id,new Map(days));
        remember(true);
    }
}
export function startWorkspace(accept: typeof isRoute, render: typeof mount, print:typeof printPlan) {
    printPlan = print;
    isRoute = accept;
    mount = render;
    show();
}

// Room day IDs are anchored to Monday even for a Tuesday opening.
export function roomMonday(w:number){
    return new Date(Date.parse(seasonDates[slot(w)])-(profile.weekdays[0]-1)*86400000).toISOString().slice(0,10);
}
export function directorWeek(){
    const monday=roomMonday(week);
    const closed=get(1)||get(2);
    const summary=days.map((label,k)=>{
        const d=slot(week,k), date=seasonDates[d];
        if(closed)return {label,date,text:'Closed for review'};
        let out=0,conflicts=0;
        for(let i=0;i<staff.length;i++){
            if(job(i,k)===off)out++;
            else if(working(i,k)&&busy(i,d))conflicts++;
        }
        return {label,date,text:missingGroups(k).length+' below '+minimumLabel+' · '+out+' off · '+conflicts+' availability checks · '+uncovered(k).length+' duties to review'};
    });
    return {days:summary,monday,...(closed?{windows:[],shifts:[]}:poolWeek(profile.room,monday,weekDates(week),groups,start,end))};
}
