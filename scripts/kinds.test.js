/**
 * The department sheets (docs/protocol/kinds.md): what a sheet may hold, how a word is found, and that no
 * shared code knows a department itself. Saving is proved beside what saves: kvellSetup's and kvellFile's sheet tests.
 */
const fs = require('fs');
const path = require('path');
const { KINDS, LAST_RESORT, ROLES, NEEDS, PIECES, STEPS, sheetOf, sheetWords } = require('c/kvellKinds');
const { DEFAULT_WORDS, word, plural, wordsFor } = require('c/kvellWords');
const { toCenterData } = require('c/kvellRecords');
const { SAID_BEFORE, wordBefore, pluralBefore } = require('./lib/wordsBefore');
const { STRANGE } = require('./lib/strangeSheet');
const { sourcesUnder, walk } = require('./lib/sourceFiles');
const { fixedWords, scriptTexts, shownTexts, templateTexts, writesSheetWord } = require('./lib/shownText');

const root = path.join(__dirname, '..');
const rel = (file) => path.relative(root, file).split(path.sep).join('/');

// ---------- the contract ----------

const WORDS = ['center', 'centers', 'room', 'rooms', 'teacher', 'teachers', 'ageGroup', 'ageGroups', 'ratio', 'usualSchedule', 'planning', 'program', 'programs', 'child', 'children', 'schoolYear', 'school'];
const isText = (v) => typeof v === 'string' && v.trim() === v && v !== '';
const isTexts = (v) => Array.isArray(v) && v.length > 0 && v.every(isText);
/** The keys of `held` that aren't among `may`, and those of `must` it lacks. */
const keysWrong = (where, held, must, may = must) => [
    ...Object.keys(held).filter((k) => !may.includes(k)).map((k) => `${where}: no place for ${k}`),
    ...must.filter((k) => !(k in held)).map((k) => `${where}: no ${k}`)
];

/** What is wrong with a sheet: anything the contract has no place for, or that Kvell doesn't do yet. */
function problemsOf(sheet) {
    const out = keysWrong('sheet', sheet, ['words', 'roles', 'needs', 'pieces', 'steps', 'examples']);
    if (out.length) return out;
    out.push(...keysWrong('words', sheet.words, WORDS, [...WORDS, 'nap']));
    for (const [key, said] of Object.entries(sheet.words)) if (!isText(said)) out.push(`words: ${key} isn't a word`);
    if (sheet.pieces.includes('nap') !== 'nap' in sheet.words) out.push('words: nap goes with the nap piece');
    for (const role of sheet.roles) {
        out.push(...keysWrong(`role ${role.value}`, role, ['value', 'word', 'names', 'calledIn', 'counts'], ['value', 'word', 'plural', 'names', 'calledIn', 'counts']));
        if (!isText(role.word) || !isTexts(role.names) || ('plural' in role && !isText(role.plural))) out.push(`role ${role.value}: a word isn't one`);
        if (typeof role.calledIn !== 'boolean') out.push(`role ${role.value}: called in is yes or no`);
        if (role.counts !== true) out.push(`role ${role.value}: Kvell counts every role`);
    }
    if (!sheet.roles.length) out.push('sheet: no roles');
    if (sheet.pieces.includes('lead') && !sheet.roles.some((r) => r.value === 'lead')) out.push('pieces: lead needs the lead role');
    for (const [list, built] of [[sheet.roles.map((r) => r.value), ROLES], [sheet.needs, NEEDS], [sheet.pieces, PIECES], [sheet.steps, STEPS]]) {
        for (const x of list) if (!built.includes(x)) out.push(`${x}: Kvell doesn't do this`);
        if (new Set(list).size !== list.length) out.push(`${list}: one twice`);
    }
    if (!sheet.needs.length || !sheet.steps.length) out.push('sheet: no way to say a need, or no first step');
    out.push(...keysWrong('examples', sheet.examples, ['ageGroups', 'rooms']));
    for (const list of Object.values(sheet.examples)) if (!isTexts(list) || list.length !== 2) out.push('examples: two names each');
    return out;
}

const changed = (sheet, change) => {
    const copy = JSON.parse(JSON.stringify(sheet));
    change(copy);
    return problemsOf(copy);
};

describe('what a sheet holds', () => {
    test('KIND-1 every sheet is words, roles, needs, pieces, first steps and examples; a rule, a number, a color or who may open what is refused', () => {
        for (const [name, sheet] of [...Object.entries(KINDS), ['strange', STRANGE]]) expect([name, problemsOf(sheet)]).toEqual([name, []]);
        expect(Object.keys(KINDS)).toEqual(['earlyChildhood']);
        for (const extra of ['rules', 'ratio', 'color', 'access', 'admins', 'name']) expect(changed(LAST_RESORT, (s) => (s[extra] = 4))).toEqual([`sheet: no place for ${extra}`]);
        expect(changed(LAST_RESORT, (s) => (s.words.color = 'blue'))).toEqual(['words: no place for color']);
        expect(changed(LAST_RESORT, (s) => (s.words.room = 4))).toEqual(["words: room isn't a word"]);
        expect(changed(LAST_RESORT, (s) => delete s.words.children)).toEqual(['words: no children']);
        expect(changed(LAST_RESORT, (s) => (s.roles[0].ratio = 4))).toEqual(['role lead: no place for ratio']);
        expect(changed(LAST_RESORT, (s) => (s.examples.childrenPerTeacher = ['4', '8']))).toEqual(['examples: no place for childrenPerTeacher']);
    });

    test('KIND-2 a sheet asks only for what Kvell does: its stored roles, all counted, a ratio, and the pieces and steps there are', () => {
        expect([ROLES, NEEDS, PIECES, STEPS]).toEqual([['lead', 'assistant', 'float', 'substitute', 'admin'], ['ratio'], ['nap', 'lead', 'schoolYear'], ['center', 'rooms', 'teachers', 'schedules']]);
        expect(changed(LAST_RESORT, (s) => (s.roles[1].value = 'unitHead'))).toEqual(["unitHead: Kvell doesn't do this"]);
        expect(changed(LAST_RESORT, (s) => (s.roles[1].counts = false))).toEqual(['role assistant: Kvell counts every role']);
        expect(changed(LAST_RESORT, (s) => s.needs.push('number'))).toEqual(["number: Kvell doesn't do this"]);
        expect(changed(LAST_RESORT, (s) => s.pieces.push('season'))).toEqual(["season: Kvell doesn't do this"]);
        expect(changed(LAST_RESORT, (s) => s.steps.unshift('season'))).toEqual(["season: Kvell doesn't do this"]);
        expect(changed(LAST_RESORT, (s) => s.pieces.shift())).toEqual(['words: nap goes with the nap piece']);
        // The roles are those stored in the records, each as the first sheet has it.
        const stored = { Lead: 'lead', Assistant: 'assistant', Float: 'float', Substitute: 'substitute', Admin: 'admin' };
        expect(toCenterData({ teachers: Object.keys(stored).map((r) => ({ Id: r, Role__c: r })) }).teachers.map((t) => t.role)).toEqual(LAST_RESORT.roles.map((r) => r.value));
    });

    test('KIND-2 the first sheet has every name a spreadsheet could use for a role before there were sheets', () => {
        expect(Object.fromEntries(LAST_RESORT.roles.map((r) => [r.value, [...r.names]]))).toEqual({
            lead: ['lead', 'lead teacher', 'head teacher', 'teacher'],
            assistant: ['assistant', 'assistant teacher', 'aide'],
            float: ['float', 'floater', 'floating'],
            substitute: ['substitute', 'substitute teacher', 'sub', 'supply', 'supply teacher', 'on call'],
            admin: ['admin', 'administrator', 'director', 'office']
        });
    });
});

// ---------- how a word is found ----------

/** Numbers that look random and are the same every run. */
function dice(seed) {
    let x = seed;
    return (n) => {
        x = (x * 1103515245 + 12345) % 2147483648;
        return Math.floor((x / 2147483648) * n);
    };
}
const TYPED = ['class', 'studio', ' Educator ', 'family', 'box', 'bunk', 'child', 'co-op', 'room', 'rooms', 'teacher', 'counselor', '', '   ', 7, null];
/** Some of a center's own words, any of Kvell's keys with any of what may be stored under it. */
function renames(roll) {
    return Object.fromEntries(Object.keys(SAID_BEFORE).filter(() => roll(4) === 0).map((k) => [k, TYPED[roll(TYPED.length)]]));
}
const own = (words, key) => (typeof words[key] === 'string' && words[key].trim() ? words[key].trim() : null);
const PAIRS = { centers: 'center', rooms: 'room', ageGroups: 'ageGroup', teachers: 'teacher', substitutes: 'substitute', admins: 'admin', reasons: 'reason', requests: 'request', programs: 'program', messages: 'message', locations: 'location', children: 'child' };

describe('how a word is found', () => {
    test('KIND-3 on the first sheet every word, singular and plural, is what it was before there were sheets, for no renames and for 500 made-up ones', () => {
        expect(Object.entries(DEFAULT_WORDS).filter(([k]) => k in SAID_BEFORE)).toEqual(Object.entries(SAID_BEFORE));
        expect(Object.keys(DEFAULT_WORDS).filter((k) => !(k in SAID_BEFORE))).toEqual(['child', 'children', 'schoolYear', 'school']);
        const roll = dice(41);
        for (const typed of [{}, ...Array.from({ length: 500 }, () => renames(roll))]) {
            const { words } = toCenterData({ centers: [{ Words__c: JSON.stringify(typed) }] });
            for (const key of Object.keys(SAID_BEFORE)) {
                expect([typed, key, word(key, words), plural(key, words)]).toEqual([typed, key, wordBefore(key, typed), pluralBefore(key, typed)]);
            }
        }
    });

    test('KIND-3 on the first sheet the words are what the center typed and no more, so what goes with each save is as it was', () => {
        const roll = dice(7);
        for (const typed of [{}, { room: 'class' }, { rooms: 'spaces', other: 'kept' }, ...Array.from({ length: 200 }, () => renames(roll))]) {
            const data = toCenterData({ centers: [{ Words__c: JSON.stringify(typed) }] });
            expect([JSON.stringify(data.words), JSON.stringify(data.ownWords)]).toEqual([JSON.stringify(typed), JSON.stringify(typed)]);
        }
        expect([toCenterData({}).words, toCenterData({}).ownWords]).toEqual([{}, {}]);
    });

    test('KIND-3 the center\'s own word, then a plural made from its own singular, then the sheet\'s word, then Kvell\'s', () => {
        const w = wordsFor({ room: 'bunk', teachers: 'folk' }, STRANGE);
        expect(['room', 'rooms', 'teacher', 'teachers', 'ageGroup', 'ageGroups', 'cover', 'nap'].map((k) => word(k, w))).toEqual(['bunk', 'bunks', 'zorp', 'folk', 'quib', 'quibs', 'cover', 'nap']);
        expect([plural('child', w), plural('schoolYear', w), word('substitutes', w), plural('float', w)]).toEqual(['moppiti', 'gloamings', 'spare zorps', 'drifters']);
        const said = sheetWords(STRANGE);
        const roll = dice(99);
        for (const typed of [{}, ...Array.from({ length: 500 }, () => renames(roll))]) {
            const words = wordsFor(typed, STRANGE);
            for (const key of Object.keys(DEFAULT_WORDS)) {
                const one = PAIRS[key];
                const wanted = own(typed, key) ?? (one && own(typed, one) ? pluralBefore('x', { x: own(typed, one) }) : said[key] ?? (key === 'substitutes' ? 'spare zorps' : DEFAULT_WORDS[key]));
                expect([typed, key, word(key, words)]).toEqual([typed, key, wanted]);
            }
        }
    });

    test('KIND-3 a sheet that says only a singular or a plural differently is said as it is', () => {
        const sheet = JSON.parse(JSON.stringify(LAST_RESORT));
        sheet.words.teacher = 'staff member';
        sheet.words.rooms = 'premises';
        const w = wordsFor({}, sheet);
        expect(['teacher', 'teachers', 'room', 'rooms'].map((k) => word(k, w))).toEqual(['staff member', 'teachers', 'room', 'premises']);
        expect(word('rooms', wordsFor({ room: 'class' }, sheet))).toBe('classes');
        // A word the center typed that is Kvell's, but not its sheet's, is its own.
        expect(word('room', wordsFor({ room: 'room' }, STRANGE))).toBe('room');
    });
});

// ---------- no shared code knows a department ----------

/** What ships: everything but tests, tools, documents and the made-up centers. */
const SHIPPED = ['core/screens', 'core/door', 'core/engine', 'salesforce', 'windows', 'cloudflare', 'core/build', 'core/preview'];
const NOT_SHIPPED = /(^|\/)(__tests__|tests|cases|compare|examples|skills)\/|\.test\.m?js$|Test\.cls$|^core\/preview\/centers\/|^core\/screens\/lwc\/kvellKinds\/|package-lock\.json$/;
const DEPARTMENTS = new RegExp(Object.keys(KINDS).map((k) => k.replace(/([A-Z])/g, '[\\s_-]?$1')).join('|'), 'i');
/**
 * Where a department is still named, each with why. It only gets shorter: one that is gone comes off, and MOST_NAMED
 * goes down with it. MOST_NAMED never goes up.
 */
const MOST_NAMED = 5;
const STILL_NAMED = {
    'core/engine/rules/src/early_childhood.rs': 'the file of the ratio\'s rules, which gets a name of its own',
    'core/engine/rules/src/lib.rs': 'that file, asked',
    'core/engine/rules/src/plan/mod.rs': 'that file, asked',
    'package.json': 'what Kvell is, for whoever finds the code',
    'salesforce/force-app/main/default/applications/Kvell.app-meta.xml': 'what the app is, in Salesforce\'s own list'
};
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, '');

test('KIND-5 no shipped code names a department outside its sheet, but where the list still says', () => {
    const files = ['package.json', ...SHIPPED.flatMap((dir) => walk(path.join(root, dir), { keep: (name) => /\.([cm]?js|ts|html|css|rs|cls|trigger|xml|json|toml)$/.test(name) })).map(rel)].filter((f) => !NOT_SHIPPED.test(f));
    expect(files.length).toBeGreaterThan(300);
    const named = files.filter((f) => DEPARTMENTS.test(f) || DEPARTMENTS.test(withoutComments(fs.readFileSync(path.join(root, f), 'utf8'))));
    expect(named.sort()).toEqual(Object.keys(STILL_NAMED).sort());
    expect(named).toHaveLength(MOST_NAMED);
    for (const said of ['Early childhood', 'early_childhood', 'earlyChildhood', 'an early-childhood center']) expect([said, DEPARTMENTS.test(said)]).toEqual([said, true]);
    expect(withoutComments('a(); // Early childhood\n/** Early childhood */ b(\'http://x\')')).not.toMatch(DEPARTMENTS);
    expect(withoutComments("say('Early childhood');")).toMatch(DEPARTMENTS);
});

const LISTS = path.join(__dirname, 'fixedWords');
const listed = Object.fromEntries(fs.readdirSync(LISTS).map((f) => [f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(LISTS, f), 'utf8'))]));
const now = fixedWords();
/**
 * How many texts the lists hold, all screens together. They only get shorter: when a text comes off, its number here
 * goes down with it. Neither ever goes up, so a new text is asked for (kvellWords), not listed, and one to move isn't
 * excused as one that stays.
 */
const MOST_LISTED = { toMove: 0, stays: 50 };
/** Every text a screen's list lets it write, each as often as it may: a text that stays is let once, or `times` where it says. */
const allowed = ({ toMove = [], stays = {} } = {}) => [...toMove, ...Object.entries(stays).flatMap(([text, { times = 1 }]) => Array(times).fill(text))].sort();

describe('KIND-6 a sheet\'s word is asked for, never written on a screen', () => {
    test.each([...new Set([...Object.keys(now), ...Object.keys(listed)])].sort().map((screen) => [screen]))('KIND-6 %s writes only what scripts/fixedWords still lists for it', (screen) => {
        // A text here and not in the list: ask for the word (kvellWords). In the list and not here: it is gone, so take it off, and the file with its last one.
        expect(now[screen] ?? []).toEqual(allowed(listed[screen]));
        for (const why of Object.values(listed[screen].stays ?? {})) expect(why.why ?? why).toMatch(/\w+ \w+/);
    });

    test('KIND-6 the lists only get shorter', () => {
        const lists = Object.values(listed);
        const toMove = lists.flatMap((l) => l.toMove).length;
        expect({ toMove, stays: lists.flatMap(allowed).length - toMove }).toEqual(MOST_LISTED);
    });

    test('KIND-6 a text that stays is let as often as its list says, not wherever it is written', () => {
        expect(allowed({ toMove: ['Add a room'], stays: { Teachers: 'a stored name', Rooms: { times: 2, why: 'a stored name' } } })).toEqual(['Add a room', 'Rooms', 'Rooms', 'Teachers']);
        expect(allowed(listed.kvellHistory)).toEqual(['Rooms', 'Teachers']);
    });

    test('KIND-6 Setup and the Kvell file write none', () => {
        expect(['kvellSetup', 'kvellFile', 'kvellWords'].filter((s) => now[s] || listed[s])).toEqual([]);
    });

    test('KIND-6 the check reads what a screen shows, and not a name in code', () => {
        expect(templateTexts('<!-- a teacher --><p class="room" data-room="room">Add a\n  room</p><c-x label="The teacher" key="room">{room.name}</c-x>')).toEqual(['Add a room', 'The teacher']);
        const texts = sourcesUnder(path.join(root, 'core/screens/lwc/kvellGrid')).map(rel).filter((f) => !/__tests__/.test(f)).flatMap(shownTexts);
        expect(texts).toContain('closed today');
        expect(texts).not.toContain('room');
    });

    test('KIND-6 the check reads a word that stands alone between two values, after a line break, or chosen by a number', () => {
        expect(scriptTexts('say(`${n} children`, `Add ${x} teacher to ${y} children.`)')).toEqual(['children', 'Add', 'teacher to', 'children.']);
        expect(scriptTexts("say(`Add ${x} teacher`, n + ' rooms')")).toEqual(['Add', 'teacher', 'rooms']);
        expect(scriptTexts('say(`Hello\\nTeachers are out`, `a\\u00a0room`, "One\\tTeacher")')).toEqual(['Hello\nTeachers are out', 'a\u00a0room', 'One\tTeacher']);
        expect(scriptTexts("say(`${n} ${n === 1 ? 'child' : 'children'}`)")).toEqual(['child', 'children']);
        expect(scriptTexts("say(word(n === 1 ? 'room' : 'rooms', words), kind === 'room', `room${id}`)")).toEqual([]);
    });

    test('KIND-6 the check looks for every word of the first sheet but "admin", and for "center" everywhere but on People and access and the move to it', () => {
        const said = [...Object.values(LAST_RESORT.words), ...LAST_RESORT.roles.flatMap((r) => [r.word, r.plural ?? r.word])];
        expect(said.filter((w) => !writesSheetWord('kvellGrid', `Here is the ${w}.`)).sort()).toEqual(LAST_RESORT.roles.filter((r) => r.value === 'admin').flatMap((r) => [r.word, r.plural ?? r.word]).sort());
        for (const screen of ['kvellHome', 'kvellCalendar', 'kvellMonth', 'kvellMovement']) expect([screen, writesSheetWord(screen, 'The center is closed.')]).toEqual([screen, true]);
        for (const screen of ['kvellPeople', 'kvellPeopleWords', 'kvellMove', 'kvellMoveWords']) {
            expect([screen, writesSheetWord(screen, 'The center is closed.'), writesSheetWord(screen, 'The center has a room.')]).toEqual([screen, false, true]);
        }
    });
});

test('KIND-3 KIND-8 every location has the first sheet until its record names another', () => {
    expect([sheetOf(), sheetOf(null), sheetOf({ id: 'ctr' }), sheetOf({ sheet: '' }), sheetOf({ sheet: '  ' })]).toEqual(Array(5).fill(LAST_RESORT));
    expect(sheetOf({ sheet: 'zorps' }, { ...KINDS, zorps: STRANGE })).toBe(STRANGE);
});

test('KIND-9 a sheet Kvell doesn\'t know is refused in words, never taken for the first', () => {
    // The first is kept as blank alone, so its own name is refused too, as every keeper refuses it.
    for (const sheet of ['zorps', Object.keys(KINDS)[0], 'constructor']) expect(() => sheetOf({ sheet })).toThrow('Kvell doesn\'t know this department sheet, so it can\'t be shown. Please update Kvell.');
});

test('KIND-9 every keeper knows the sheets Kvell ships beside the first, and no other', () => {
    const shipped = Object.keys(KINDS).filter((k) => KINDS[k] !== LAST_RESORT);
    const held = (file, pattern) => [...fs.readFileSync(path.join(root, file), 'utf8').match(pattern)[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(held('core/door/memoryDoor.js', /export const SHEETS = new Set\(([^)]*)\)/)).toEqual(shipped);
    expect(held('core/engine/door/src/sheet.rs', /const SHEETS: \[&str; \d+\] = \[([^\]]*)\]/)).toEqual(shipped);
    expect(held('salesforce/force-app/main/default/classes/KvellSheets.cls', /shipped = new Set<String>\{([^}]*)\}/)).toEqual(shipped);
});
