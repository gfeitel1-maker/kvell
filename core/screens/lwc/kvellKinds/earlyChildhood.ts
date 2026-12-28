import type { Sheet } from './kvellKinds';

/** Early childhood's sheet, the first. Kvell's own words are read from it (kvellWords). */
export const earlyChildhood: Sheet = {
    words: {
        // D265: what Kvell calls the whole place itself (a co-op, a collaborative), never its name.
        center: 'center',
        centers: 'centers',
        room: 'room',
        rooms: 'rooms',
        teacher: 'teacher',
        teachers: 'teachers',
        ageGroup: 'age group',
        ageGroups: 'age groups',
        ratio: 'ratio',
        nap: 'nap',
        usualSchedule: 'usual schedule',
        planning: 'planning time',
        // D106: a program the center staffs now and then, placed on days (a weekend family gym).
        program: 'special program',
        programs: 'special programs',
        child: 'child',
        children: 'children',
        schoolYear: 'school year',
        school: 'school'
    },
    roles: [
        { value: 'lead', word: 'lead', names: ['lead', 'lead teacher', 'head teacher', 'teacher'], calledIn: false, counts: true },
        { value: 'assistant', word: 'assistant', names: ['assistant', 'assistant teacher', 'aide'], calledIn: false, counts: true },
        { value: 'float', word: 'float', names: ['float', 'floater', 'floating'], calledIn: false, counts: true },
        { value: 'substitute', word: 'substitute', plural: 'substitutes', names: ['substitute', 'substitute teacher', 'sub', 'supply', 'supply teacher', 'on call'], calledIn: true, counts: true },
        // D163: a fifth role, an admin put in a room when needed (TEACH-61).
        { value: 'admin', word: 'admin', plural: 'admins', names: ['admin', 'administrator', 'director', 'office'], calledIn: true, counts: true }
    ],
    needs: ['ratio'],
    pieces: ['nap', 'lead', 'schoolYear'],
    steps: ['center', 'rooms', 'teachers', 'schedules'],
    examples: { ageGroups: ['Toddlers', 'Pre-K'], rooms: ['Toddlers 1', 'Pre-K 2'] }
};
