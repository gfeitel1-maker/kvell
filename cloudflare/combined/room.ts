// Only IDs from this closed synthetic fixture can enter the shared service.
export const departments = ['Camp', 'ECLC', 'Front Desk', 'Fitness', 'Facilities', 'Security'] as const;
export const locations = [
    ['Acorns','Maples','Willows','Oaks','Cedars','Pines','Otters','Herons','Foxes','Hawks','Falcons','Eagles','Orion','Polaris'],
    ['Ones 2','Twos 1','Threes 1','Infants 1','Infants 2','Infants 3','Ones 1','Twos 2','Threes 2','Pre-K'],
    ['Welcome desk','Check-in'],
    // Shared floats can support operations, never teach a Studio class.
    ['Fitness desk','Gym floor'],
    // Shared team members may support Workshop only. Plant access is job-specific.
    ['Workshop'],
    ['Main entrance','Visitor gate']
];
const staff:ReadonlyArray<{name:string;post?:number;overnight:boolean}>=[
    {name:'Alex River',overnight:false},
    {name:'Cam Harper',post:0,overnight:true},
    {name:'Jess Lake',post:1,overnight:true}
];
export const people=staff.map(person=>person.name);
export function qualified(department:number,person:number,place?:number){
    if(!index(person,people.length)||!index(department,departments.length))return false;
    if(place!==undefined&&!index(place,locations[department].length))return false;
    const post=staff[person].post;
    return departments[department]!=='Security'||(post!==undefined&&(place===undefined||place===post));
}
export function overnightQualified(person:number){
    return index(person,people.length)&&staff[person].overnight;
}
export const times = ['08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00'];
// Preserve existing room indices while allowing five-minute coverage boundaries.
for(const [first,last] of [[420,1080],[0,1435]])for(let minute=first;minute<=last;minute+=5){
    const time=new Date(minute*60000).toISOString().slice(11,16);
    if(!times.includes(time))times.push(time);
}
export const schoolRooms=[5,6,8,1,2,3,4,7,9,10].map(n=>'room-'+String(n).padStart(2,'0'));
export type Shift = { person:number; day:number; start:number; end:number; department:number; place:number };
export type Reservation = Shift & { id:number };
export type Schedule = { expires:number; monday:string; revision:number; rows:Reservation[] };
export type Command = { revision:number } & ({ book:Shift } | { release:number });
const index = (n:number,limit:number)=>Number.isInteger(n)&&n>=0&&n<limit;
// Room IDs 0–39 remain Monday through Friday. The eight Saturdays follow.
export function openDay(department:number,day:number){
    return index(day,48) && (department===2 ? day>=40 || day%5!==0 : day<40);
}
function daytime(time:string){
    return time>='07:00'&&time<='18:00';
}
export function timeIndices(department:number){
    return times.map((_,i)=>i).filter(i=>departments[department]==='Security'||daytime(times[i]))
        .sort((a,b)=>times[a].localeCompare(times[b]));
}
type Window = Pick<Shift,'day'|'start'|'end'>;
function calendarDay(day:number){
    return day<40?Math.floor(day/5)*7+day%5:(day-40)*7+5;
}
function offset(time:string,days:number){
    return String(Number(time.slice(0,2))+24*days).padStart(2,'0')+time.slice(2);
}
export function project(row:Window,day:number,overnight=false){
    if(!index(day,48)||!index(row.day,48))return;
    const delta=calendarDay(row.day)-calendarDay(day);
    const from=times[row.start],to=times[row.end];
    if(!from||!to)return;
    const last=delta+Number(to<from);
    if(last<0||delta>(overnight?1:0))return;
    const start=delta<0?'00:00':offset(from,delta);
    const end=last>(overnight?1:0)?(overnight?'48:00':'24:00'):offset(to,last);
    if(start<end)return {start,end};
}
export function overlaps(row:Window,day:number,start:string,end:string){
    const span=project(row,day,true);
    return !!span&&start!==end&&span.start<(end<start?offset(end,1):end)&&start<span.end;
}
function allowedHours(s:Shift){
    const start=times[s.start],end=times[s.end];
    if(start===end)return false;
    if(start<end&&daytime(start)&&daytime(end))return true;
    return departments[s.department]==='Security'&&overnightQualified(s.person);
}
export function valid(s:Shift) {
    return s && Object.keys(s).sort().join() === 'day,department,end,person,place,start' &&
        qualified(s.department,s.person,s.place)&&Number.isInteger(s.place)&&openDay(s.department,s.day)&&index(s.start,times.length)&&
        index(s.end,times.length)&&allowedHours(s);
}
// Compare and commit inside the room's storage transaction. A stale retry never mutates.
export function reserve(state:Schedule, command:Command, now:number): Schedule | number {
    if(now>=state.expires)return 410;
    if(command.revision!==state.revision)return 409;
    const revision=state.revision+1;
    if('release' in command){
        const rows=state.rows.filter(row=>row.id!==command.release);
        return rows.length===state.rows.length?400:{...state,revision,rows};
    }
    const s=command.book;
    if(!valid(s))return 400;
    if(state.rows.some(r=>r.person===s.person&&overlaps(r,s.day,times[s.start],times[s.end])))return 409;
    if(state.rows.length>=80)return 422;
    return {...state,revision,rows:[...state.rows,{...s,id:revision}]};
}

export type VisibleSchedule=Omit<Schedule,'rows'> & {department:number;codes?:string[];
    rows:(Reservation|Pick<Shift,'day'|'person'|'start'|'end'>)[]};
