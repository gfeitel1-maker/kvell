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

/** What a screen says on a page: its text and what it has read out or shown faintly, through every shadow root. */
function saidOn(node, out = []) {
    if (!node || node.nodeName === 'STYLE') return out;
    if (node.nodeType === 3) {
        if (node.textContent.trim()) out.push(node.textContent.trim());
        return out;
    }
    for (const name of ['aria-label', 'placeholder', 'title']) {
        const said = node.getAttribute?.(name);
        if (said) out.push(said);
    }
    if (node.shadowRoot) saidOn(node.shadowRoot, out);
    for (const child of node.childNodes) saidOn(child, out);
    return out;
}

/**
 * Early childhood's words among some texts: none, on a screen that asks the strange sheet for every one. A hyphen
 * ends a word ("room-by-room"), and a plural counts. Not "admin", which is also whoever uses Kvell (KIND-6).
 */
const EARLY = /(?<![A-Za-z0-9_])(teachers?|(class)?rooms?|class(es)?|age[ -]groups?|child(ren)?|kids?|schools?( years?)?|nap(time)?s?|leads?|assistants?|floats?|substitutes?|ratios?|toddlers?|infants?|preschool(er)?s?|childcare|daycares?|nurser(y|ies)|kindergart(e)?n(er)?s?|teaching|pre-k|special programs?|programs?|centers?|usual schedules?|planning|qualified)(?![A-Za-z0-9_])/i;
const leftOn = (texts) => texts.filter((t) => EARLY.test(t));

module.exports = { STRANGE, saidOn, leftOn, EARLY };
