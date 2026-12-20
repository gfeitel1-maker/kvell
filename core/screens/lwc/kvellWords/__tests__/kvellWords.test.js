import { word, Word, aWord, parseWords, DEFAULT_WORDS } from 'c/kvellWords';

describe('SHOW-2 words (D3, D48)', () => {
    test('defaults are the agreed words', () => {
        expect(word('room')).toBe('room');
        expect(word('under')).toBe('under');
        expect(Object.isFrozen(DEFAULT_WORDS)).toBe(true);
    });

    test('the Time off screen\'s words and the plural of reason are Kvell\'s words too, for a center to rename (U15)', () => {
        expect(['reasons', 'timeOff', 'request', 'requests'].map((k) => word(k))).toEqual(['reasons', 'time off', 'request', 'requests']);
        expect(Word('timeOff', { timeOff: 'leave' })).toBe('Leave');
    });

    test('a center\'s own word wins; blank or missing falls back to the default', () => {
        expect(word('room', { room: 'classroom' })).toBe('classroom');
        expect(word('room', { room: '   ' })).toBe('room');
        expect(word('room', { room: 7 })).toBe('room');
        expect(word('unknownTerm')).toBe('unknownTerm');
        expect(Word('room', { room: 'classroom' })).toBe('Classroom');
    });

    test('a term with "a" or "an" before it reads right after the center renames it', () => {
        expect(aWord('room')).toBe('a room');
        expect(aWord('room', { room: 'area' })).toBe('an area');
        expect(aWord('teacher', { teacher: 'Educator' })).toBe('an Educator');
        expect(aWord('usualSchedule')).toBe('a usual schedule');
        expect(['unit', 'Usual week', 'user', 'eurythmy room', 'one-room class', 'umbrella', 'under-two room', 'usher', 'ending'].map((w) => aWord('room', { room: w }))).toEqual([
            'a unit', 'a Usual week', 'a user', 'a eurythmy room', 'a one-room class', 'an umbrella', 'an under-two room', 'an usher', 'an ending'
        ]);
    });

    test('an "un-" word takes "an"; only starts said like "you" or "won" take "a"', () => {
        expect(['unassigned room', 'unequal split', 'Unused room', 'unstaffed room', 'untimed block', 'only room', 'oak room'].map((w) => aWord('room', { room: w }))).toEqual([
            'an unassigned room', 'an unequal split', 'an Unused room', 'an unstaffed room', 'an untimed block', 'an only room', 'an oak room'
        ]);
        expect(['unanimous pick', 'uniform day', 'usage note', 'utensil room', 'utility room', 'Uranus room', 'urethane mat', 'euro room', 'ewe pen', 'UK room', 'once-a-week room', 'universal pre-K room'].map((w) => aWord('room', { room: w }))).toEqual([
            'a unanimous pick', 'a uniform day', 'a usage note', 'a utensil room', 'a utility room', 'a Uranus room', 'a urethane mat', 'a euro room', 'a ewe pen', 'a UK room', 'a once-a-week room', 'a universal pre-K room'
        ]);
    });

    test('the center\'s saved words are read safely', () => {
        expect(parseWords('{"room":"classroom"}')).toEqual({ room: 'classroom' });
        expect(parseWords('')).toEqual({});
        expect(parseWords('not json')).toEqual({});
        expect(parseWords('["a"]')).toEqual({});
        expect(parseWords('null')).toEqual({});
    });
});

describe('SHOW-2 TEACH-24 ROOMS-12 SETUP-8 one plural rule and counts in the center\'s words', () => {
    const { plural, Plural, pluralOf, count } = require('c/kvellWords');

    test.each([
        // [key, center's words, plural]
        ['room', {}, 'rooms'],
        ['room', { room: 'class' }, 'classes'],
        ['room', { room: 'family', rooms: ' families ' }, 'families'],
        ['room', { rooms: 'spaces' }, 'spaces'],
        ['ageGroup', { ageGroup: 'child', ageGroups: 'children' }, 'children'],
        ['ageGroup', { ageGroup: 'class' }, 'classes'],
        ['ageGroup', { ageGroup: 'class', ageGroups: '  ' }, 'classes'],
        ['teacher', { teacher: 'Educator' }, 'Educators'],
        ['program', { program: 'activity' }, 'activities'],
        ['message', { message: 'note', messages: 7 }, 'notes'],
        ['cover', {}, 'covers'],
        ['cover', { cover: 'stand-in' }, 'stand-ins'],
        ['absence', { absence: 'leave day' }, 'leave days'],
        ['usualSchedule', { usualSchedule: 'weekly rota' }, 'weekly rotas'],
        ['problem', { problem: 'worry' }, 'worries'],
        ['break', { break: 'pause' }, 'pauses']
    ])('plural(%s, %j) is %s: the center\'s own plural, else made from its singular, never an added "s"', (key, words, expected) => {
        expect(plural(key, words)).toBe(expected);
    });

    test('a plural word asked for by its own key follows the same rule, so every screen asking for "rooms" agrees', () => {
        expect(word('rooms', { room: 'class' })).toBe('classes');
        expect(word('ageGroups', { ageGroup: 'class' })).toBe('classes');
        expect(word('ageGroups', { ageGroup: 'child', ageGroups: 'children' })).toBe('children');
        expect(word('teachers', {})).toBe('teachers');
        expect(Word('rooms', { room: 'class' })).toBe('Classes');
        expect(Plural('cover', { cover: 'swap' })).toBe('Swaps');
    });

    test.each([
        [0, 'teacher', {}, '0 teachers'],
        [1, 'teacher', {}, '1 teacher'],
        [3, 'teacher', {}, '3 teachers'],
        [1, 'room', { room: 'class' }, '1 class'],
        [2, 'room', { room: 'class' }, '2 classes'],
        [2, 'ageGroup', { ageGroup: 'child', ageGroups: 'children' }, '2 children'],
        [2, 'cover', { cover: 'swap' }, '2 swaps'],
        [1, 'program', {}, '1 special program'],
        [4, 'message', { messages: 'notes' }, '4 notes']
    ])('count(%i, %s, %j) is "%s"', (n, key, words, expected) => {
        expect(count(n, key, words)).toBe(expected);
    });

    test('English spelling rules for a plural made from a word', () => {
        expect(['age group', 'class', 'box', 'family', 'day', 'bunch', 'dish'].map(pluralOf)).toEqual(['age groups', 'classes', 'boxes', 'families', 'days', 'bunches', 'dishes']);
    });
});

describe('D104 D152 one short way to say a closed day', () => {
    const { closedDaySentence } = require('c/kvellWords');
    test('"Not open today." or "Not open on" the date, then a special day\'s name when there is one', () => {
        expect(closedDaySentence('Today', {})).toBe('Not open today.');
        expect(closedDaySentence('Sun, Dec 6', {})).toBe('Not open on Sun, Dec 6.');
        expect(closedDaySentence('Today', {}, 'Labor Day')).toBe('Not open today. Labor Day.');
        expect(closedDaySentence('Today', { closedDay: 'no-school day' }, '  ')).toBe('Not open today.');
        expect(closedDaySentence('Today', { closedDay: 'inservice day' })).toBe('Not open today.');
    });
});

describe('SETUP-191 the center\'s own word for itself (D265)', () => {
    const { plural, count } = require('c/kvellWords');
    test('"center" by default, renamed like any other word, its plural made from the center\'s own', () => {
        expect([word('center'), Word('center'), plural('center'), DEFAULT_WORDS.centers]).toEqual(['center', 'Center', 'centers', 'centers']);
        const words = { center: ' co-op ' };
        expect([word('center', words), Word('center', words), plural('center', words), word('centers', words), count(2, 'center', words)]).toEqual(['co-op', 'Co-op', 'co-ops', 'co-ops', '2 co-ops']);
        expect(aWord('center', { center: 'early learning collaborative' })).toBe('an early learning collaborative');
    });
});
