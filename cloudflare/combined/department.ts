import type { Staff } from './staffingState.ts';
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


function groupsFor(areas: string[][]) {
    return areas.flatMap((names, unit) => names.map(name => ({ name, unit })));
}

function example(posts?:typeof deskExample) {
    const jobs: { person: Staff; home: number; weeks: number }[] = [];
    function add(person: Staff, home = 0, weeks = 255) {
        jobs.push({ person, home, weeks });
    }
    if (posts) {
        posts.teams.forEach((team,k)=>team.forEach(name=>add({name,role:posts.roles[0]},k+1)));
        posts.relief.forEach(name=>add({name,role:'On call'}));
        return { jobs, roles: posts.roles, units: [...posts.units],
            groups: groupsFor(posts.posts) };
    }
    const units = ['Sprouts', 'Trailblazers', 'Explorers', 'Pathfinders', 'Voyagers'];
    const groups = groupsFor([
        ['Acorns', 'Maples', 'Willows'],
        ['Oaks', 'Cedars', 'Pines'],
        ['Otters', 'Herons', 'Foxes'],
        ['Hawks', 'Falcons', 'Eagles'],
        ['Orion', 'Polaris'],
    ]);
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
    // A repeating four-week cycle. Each rotating counselor works six of eight weeks.
    function rotation(skip: number) {
        return 255 ^ (1 << skip) ^ (1 << (skip + 4));
    }
    teams.forEach(([lead, second, third], k) => {
        add({ name: lead, rotation: 2, role: 'Counselor' }, k + 1);
        add({ name: second, rotation: 1, role: 'Counselor' }, k + 1, rotation(3 - (k % 4)));
        add({ name: third, role: 'Counselor' }, k + 1, rotation(3 - ((k + 2) % 4)));
    });
    const activities = ['Archery', 'Arts and crafts', 'Swimming', 'Music', 'Drama', 'Dance', 'Nature',
        'Soccer', 'Basketball', 'Pottery', 'Photography', 'Cooking', 'Woodworking', 'Outdoor skills'];
    ['Jo Park', 'Pia Knox', 'Max Bloom', 'Sage Tan', 'Lee Stone', 'Iris West', 'Cam Ellis',
        'Eden Frost', 'Ty Hill', 'Jin Moon', 'Tara Dean', 'Finn Noble', 'Omar Reed', 'Liv Moss']
        .forEach((name, i) => add({ name, role: 'Specialist', activity: activities[i] }));
    ['Ari Lane', 'Bea May', 'Reese Chen', 'Ana Brooks', 'Sid Rivers']
        .forEach((name, headOf) => add({ name, role: 'Unit head', headOf }));
    return { jobs, units, groups, roles: ['Counselor', 'Unit head', 'Director', 'Specialist', 'Counselor in training'] };
}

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
    const posts = profile===deskProfile ? deskExample : profile===securityProfile ? securityExample : undefined;
    return {
        example: example(posts),
        overnight: profile===securityProfile,
        // Only these seeded jobs hold the visitor gate clearance in the example.
        restrictions: profile===securityProfile ? [{post:2, jobs:[4,5,6,7]}] : [],
        posts: posts && { peak: posts.peak, away: posts.away },
        minimum, ideal, words, name, weekdays: openWeekdays(profile.weekdays),
        canImport: imports === 'allowed', room, shared: room!==undefined,
    };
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
