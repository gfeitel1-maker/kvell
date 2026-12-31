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
    ['Main entrance']
];
const staff:ReadonlyArray<{name:string;clearance?:'main-entrance'}>=[
    {name:'Alex River'},
    {name:'Cam Harper',clearance:'main-entrance'},
    {name:'Jess Lake'}
];
export const people=staff.map(person=>person.name);
export function qualified(department:number,person:number){
    return index(person,people.length)&&index(department,departments.length)&&
        (departments[department]!=='Security'||staff[person].clearance==='main-entrance');
}
export const times = ['08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00'];
// Preserve existing room indices while allowing five-minute coverage boundaries.
for(let minute=420;minute<=1080;minute+=5){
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
export function valid(s:Shift) {
    return s && Object.keys(s).sort().join() === 'day,department,end,person,place,start' &&
        index(s.department,departments.length)&&index(s.place,locations[s.department].length)&&
        qualified(s.department,s.person)&&openDay(s.department,s.day)&&index(s.start,times.length)&&
        index(s.end,times.length)&&times[s.start]<times[s.end];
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
    if(state.rows.some(r=>r.person===s.person&&r.day===s.day&&times[s.start]<times[r.end]&&times[r.start]<times[s.end]))return 409;
    if(state.rows.length>=80)return 422;
    return {...state,revision,rows:[...state.rows,{...s,id:revision}]};
}

export type VisibleSchedule=Omit<Schedule,'rows'> & {department:number;codes?:string[];
    rows:(Reservation|Pick<Shift,'day'|'person'|'start'|'end'>)[]};
