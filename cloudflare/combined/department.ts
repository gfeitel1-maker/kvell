import type { Staff } from './staffingState.ts';
import { localExamples, type Destination, type LocalDepartment } from './editions.ts';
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
    posts?: string[][];
    overnight?: boolean;
    restrictions?: {post:number; jobs:number[]}[];
}>;

export function campPlacement(role: string | undefined) {
    const relief = role === 'Counselor';
    return { relief, otherRole: !relief && role !== 'Counselor in training' };
}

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

type PostExample = typeof deskExample & {
    jobRoles?:string[];
    session?:{post:number;start:string;end:string;need:number;label:string};
};
function example(posts?:PostExample) {
    const jobs: { person: Staff; home: number; weeks: number }[] = [];
    function add(person: Staff, home = 0, weeks = 255) {
        jobs.push({ person, home, weeks });
    }
    if (posts) {
        posts.teams.forEach((team,k)=>team.forEach(name=>add({name,role:posts.jobRoles?.[jobs.length] ?? posts.roles[0]},k+1)));
        posts.relief.forEach(name=>add({name,role:posts.jobRoles?.[jobs.length] ?? 'On call'}));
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
    ...deskProfile, name:'Campus Security', overnight:true, restrictions:[{post:2,jobs:[4,5,6,7]}], weekdays:[1,2,3,4,5],
    words:{...deskProfile.words,center:'Security',teacher:'officer',teachers:'officers'},
};
const securityExample = {
    ...deskExample, roles:['Officer','Supervisor','On call'], units:['Campus'],
    posts:[['Main entrance','Visitor gate']], away:{...deskExample.away,label:'Patrol'},
};
const fitnessProfile: AssignmentProfile = {
    ...deskProfile, name:'Community Fitness', restrictions:[{post:3,jobs:[4,6]}], weekdays:[1,2,3,4,5], minimum:1, ideal:2,
    words:{...deskProfile.words,center:'Fitness',teacher:'team member'},
};
const fitnessExample: PostExample = {
    roles:['Attendant','Trainer','Instructor','On call'], units:['Fitness center','Group exercise'],
    posts:[['Fitness desk','Gym floor'],['Studio A']],
    teams:[['Maya Lake'],['Sam Reed','Jules Park'],['Tess Gray']], relief:['Ivy Hart','Kai Bell'],
    jobRoles:['Attendant','Trainer','Attendant','Instructor','On call','Instructor'],
    away:{person:1,start:'09:00',end:'10:00',label:'Training'},
    peak:{start:'16:00',need:2},
    session:{post:3,start:'10:00',end:'11:00',need:1,label:'Strength class'},
};
const facilitiesProfile: AssignmentProfile = {
    ...deskProfile, name:'Willow Facilities', minimum:1, ideal:2, weekdays:[1,2,3,4,5],
    overnight:true, restrictions:[{post:2,jobs:[2,6]}],
    words:{...deskProfile.words,center:'Facilities',teacher:'technician',teachers:'technicians'},
};
const facilitiesExample: PostExample = {
    roles:['Technician','Plant operator','Groundskeeper','On call'], units:['Building services','Outdoor services'],
    posts:[['Workshop','Plant room'],['Grounds']],
    teams:[['Morgan Vale'],['Rae Stone'],['Ash Park','Cory Moss']], relief:['Sam Reed','Lee Brook'],
    jobRoles:['Technician','Plant operator','Groundskeeper','Groundskeeper','On call','Plant operator'],
    peak:{start:'16:00',need:2}, away:{person:0,start:'15:45',end:'16:15',label:'Inspection'},
};
const catalog = {
    camp: {profile:campProfile},
    'front-desk': {profile:deskProfile, example:deskExample},
    security: {profile:securityProfile, example:securityExample},
    fitness: {profile:fitnessProfile, example:fitnessExample},
    facilities: {profile:facilitiesProfile, example:facilitiesExample},
} satisfies Record<Destination,{profile:AssignmentProfile; example?:PostExample}>;

export function localProfile(id:string) {
    if (Object.hasOwn(catalog,id)) {
        const selected = catalog[id as Destination].profile;
        return {...assignmentProfile(selected), room:undefined, shared:false};
    }
    const local = localExamples.find(p=>p.id===id);
    if (!local) throw new Error('Unknown department');
    return localAssignment(local);
}

function reliefCount(count:number) { return Math.max(1,4-count); }

export function localAssignment(source:LocalDepartment) {
    if ('restrictions' in source) throw new Error('Use job IDs on each restricted post');
    const posts = source.posts.flat();
    const ids = new Map<string,number>();
    for (const {id} of posts) {
        if (typeof id!=='string' || !/^[a-z][a-z0-9-]{0,60}$/.test(id) || id.startsWith('relief-') || ids.has(id))
            throw new Error('Invalid or duplicate post ID');
        ids.set(id,ids.size+1);
    }
    for(let i=1;i<=reliefCount(posts.length);i++) ids.set('relief-'+i,ids.size+1);
    const restrictions = posts.flatMap(({jobs},index)=>{
        if (jobs===undefined) return [];
        return [{post:index+1,jobs:jobs.map(id=>{
            const job=ids.get(id);
            if (!job) throw new Error('Unknown job ID');
            return job;
        })}];
    });
    return assignmentProfile({...source,posts:source.posts.map(area=>area.map(p=>p.name)),restrictions});
}

// One fictional job per post in area order. Keep enough relief for the sample leave request.
function localPosts({posts,words,ideal,imports}:AssignmentProfile):PostExample | undefined {
    if (posts === undefined) return;
    if (imports !== 'disabled' || ideal > 99 || !Array.isArray(posts) || !posts.length ||
        posts.some(area => !Array.isArray(area) || !area.length ||
            area.some(name => typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9 -]{0,60}$/.test(name))))
        throw new Error('Invalid example posts');
    const names = posts.flat();
    if (new Set(names).size !== names.length) throw new Error('Duplicate example post');
    const role = words.teacher[0].toUpperCase()+words.teacher.slice(1);
    return {
        roles:[role,'On call'], units:posts.map((_,i)=>words.ageGroup+' '+(i+1)), posts,
        teams:names.map((_,i)=>[role+' '+(i+1)]),
        relief:Array.from({length:reliefCount(names.length)},(_,i)=>'Relief '+(i+1)),
        peak:{start:'16:00',need:ideal},
        away:{person:0,start:'15:45',end:'16:15',label:'Break'},
    };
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
    const entry = Object.values(catalog).find(item=>item.profile===profile);
    const posts: PostExample | undefined = entry && 'example' in entry ? entry.example : localPosts(profile);
    const seed = example(posts);
    const { overnight = false, restrictions = [] } = profile;
    if (typeof overnight !== 'boolean' || !Array.isArray(restrictions) || (!posts && (overnight || restrictions.length)))
        throw new Error('Invalid post policy');
    const seen = new Set<number>();
    for (const {post,jobs} of restrictions) {
        if (!Number.isInteger(post) || post < 1 || post > seed.groups.length || seen.has(post) ||
            !Array.isArray(jobs) || new Set(jobs).size !== jobs.length ||
            jobs.some(id=>!Number.isInteger(id) || id < 1 || id > seed.jobs.length) ||
            seed.jobs.some(({home},i)=>home === post && !jobs.includes(i+1)))
            throw new Error('Invalid example clearance list');
        seen.add(post);
    }
    return {
        example: seed, overnight, restrictions: restrictions.map(({post,jobs})=>({post,jobs:[...jobs]})),
        posts: posts && { peak: posts.peak, away: posts.away, session: posts.session },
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
