import type { AssignmentProfile } from './department.ts';

// Only these host-maintained destinations have installed storage and combined navigation.
const destinations = [['camp', 'Camp'], ['front-desk', 'Front Desk'], ['security', 'Security'], ['fitness', 'Fitness'], ['facilities', 'Facilities']] as const;
export type Destination = typeof destinations[number][0];
export const editions = new Map<string,string>(destinations);

type Post = Readonly<{id:string; name:string; jobs?:readonly string[]}>;
export type LocalDepartment = Omit<AssignmentProfile,'posts'|'restrictions'|'imports'> & {
    id:string;
    imports:'disabled';
    posts:readonly (readonly Post[])[];
};

// Owner-editable synthetic examples for --only. IDs are directory names.
export const localExamples: readonly LocalDepartment[] = [
    {
        id:'maintenance-lab', name:'Maintenance Lab', minimum:1, ideal:2, imports:'disabled',
        words:{center:'Maintenance', teacher:'technician', teachers:'technicians', room:'post', rooms:'posts', ageGroup:'area', ageGroups:'areas'},
        posts:[[{id:'workshop',name:'Workshop'},{id:'plant',name:'Plant room',jobs:['plant']}]], overnight:true,
    },
];

function choose(ids: readonly string[], available: Map<string,string>) {
    if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !available.has(id))) {
        throw new Error('Choose each department once from ' + [...available.keys()].join(', '));
    }
    return new Map(ids.map(id => [id, available.get(id)!]));
}

export function installedSelection(ids: readonly string[]) {
    return choose(ids, new Map([...editions, ['eclc', 'ECLC']]));
}

export function selection(ids: readonly string[]) {
    const available = new Map([...editions, ['eclc', 'ECLC']]);
    for (const {id,words} of localExamples) {
        if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,60}$/.test(id) || available.has(id))
            throw new Error('Invalid local department id');
        available.set(id, words.center);
    }
    return choose(ids, available);
}
