/**
 * A made-up department's sheet in which every word is nonsense, for the tests alone and never offered to anyone:
 * whatever of early childhood is left on a screen shows at once. It has other roles, and no nap, lead or school year.
 */
const STRANGE = {
    words: {
        center: 'plimworks',
        centers: 'plimworkses',
        room: 'plim',
        rooms: 'plims',
        teacher: 'zorp',
        teachers: 'zorpim',
        ageGroup: 'quib',
        ageGroups: 'quibs',
        ratio: 'snark',
        usualSchedule: 'wonted twirl',
        planning: 'mulling',
        program: 'odd fandango',
        programs: 'odd fandangos',
        child: 'moppit',
        children: 'moppiti',
        schoolYear: 'gloaming',
        school: 'grangle'
    },
    roles: [
        { value: 'assistant', word: 'under-zorp', names: ['under-zorp'], calledIn: false, counts: true },
        { value: 'float', word: 'drifter', names: ['drifter'], calledIn: false, counts: true },
        // Its plural is left to spelling.
        { value: 'substitute', word: 'spare zorp', names: ['spare zorp', 'spare'], calledIn: true, counts: true }
    ],
    needs: ['ratio'],
    pieces: [],
    steps: ['center', 'rooms', 'teachers', 'schedules'],
    examples: { ageGroups: ['Glimmers', 'Glooms'], rooms: ['Glimmers 1', 'Glooms 2'] }
};

module.exports = { STRANGE };
