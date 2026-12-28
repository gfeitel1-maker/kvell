import { locations } from './room.ts';
import { openWeekdays, type Weekdays } from './calendar.ts';

// Installation data only. The host owns navigation, authority and rendering.
export type AssignmentProfile = Readonly<{
    name: string;
    words: Readonly<Record<'center' | 'teacher' | 'teachers' | 'room' | 'rooms' | 'ageGroup' | 'ageGroups', string>>;
    weekdays?: Weekdays;
    minimum: number;
    ideal: number;
    imports: 'allowed' | 'disabled';
}>;

export const campProfile: AssignmentProfile = {
    name: 'Willow Day Camp',
    words: { center: 'Camp', teacher: 'staff member', teachers: 'staff', room: 'group', rooms: 'groups', ageGroup: 'unit', ageGroups: 'units' },
    minimum: 2,
    ideal: 3,
    imports: 'allowed',
};

export const deskProfile: AssignmentProfile = {
    name:'Welcome Center', weekdays:[2,3,4,5,6], minimum:2, ideal:3, imports:'disabled',
    words:{center:'Front Desk', teacher:'associate', teachers:'staff', room:'post', rooms:'posts', ageGroup:'area', ageGroups:'areas'},
};

// Fictional installation data. Job indices are stable even when a person is renamed.
const deskExample = {
    roles:['Associate','Supervisor','On call'],
    units:['Member services'],
    posts:[locations[2]],
    teams:[['Robin West','Drew Fox','Mika Green'],['Kai Bell','Zoe Cole','Leo Price']],
    relief:['Ivy Hart'],
    peak:{start:'16:00',need:3},
    away:{person:0,start:'15:45',end:'16:15',label:'Tour'},
};

const securityProfile: AssignmentProfile = {
    ...deskProfile, name:'Campus Security', weekdays:[1,2,3,4,5],
    words:{...deskProfile.words,center:'Security',teacher:'officer',teachers:'officers'},
};
const securityExample = {
    ...deskExample, roles:['Officer','Supervisor','On call'], units:['Campus'],
    posts:[['Main entrance','Visitor gate']], away:{...deskExample.away,label:'Patrol'},
};
export function localProfile(id:string) {
    const selected = id==='security' ? securityProfile : id==='camp' ? campProfile : id==='front-desk' ? deskProfile : undefined;
    if (!selected) throw new Error('Unknown department');
    return {...assignmentProfile(selected), room:undefined, shared:false};
}

export function assignmentProfile(profile: AssignmentProfile) {
    const { minimum, ideal, words, name, imports } = profile;
    if (![minimum, ideal].every(Number.isSafeInteger) || minimum < 1 || ideal < minimum || ideal > 0xffff ||
        !['allowed', 'disabled'].includes(imports) ||
        ![name, ...Object.keys(campProfile.words).map(key => words[key as keyof typeof words])].every(
            word => typeof word === 'string' && /^[A-Za-z][A-Za-z -]{0,60}$/.test(word)
        )) throw new Error('Invalid assignment profile');
    // Only explicit fixtures have a shared pool. Job links remain a separate capability.
    const room=profile===campProfile ? 0 : profile===deskProfile ? 2 : undefined;
    return {
        overnight: profile===securityProfile,
        // Only these seeded jobs hold the visitor gate clearance in the example.
        restrictions: profile===securityProfile ? [{post:2, jobs:[4,5,6,7]}] : [],
        posts: profile===deskProfile ? deskExample : profile===securityProfile ? securityExample : undefined, minimum, ideal, words, name, weekdays: openWeekdays(profile.weekdays), canImport: imports === 'allowed', room, shared: room!==undefined };
}

// A shared booking can be released by another director. The local engine
// only guarantees the minimum for a move using independently available staff.
export function reliefDecision(minimum: number, local: number, shared: number) {
    if (local > minimum) return 'assign';
    return local + shared > minimum ? 'review' : 'blocked';
}

// A service day belongs to the date it opens. After midnight the same
// operation continues on the next clock day, before the next opening.
export function serviceMinute(minute:number, open:number):number {
    return minute < open ? minute + 1440 : minute;
}
