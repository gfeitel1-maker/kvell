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

describe('D104 one way to say a closed day', () => {
    const { closedDaySentence, closedWeekdayReason } = require('c/kvellWords');
    test('a sentence with the center\'s word, then why when it is known', () => {
        expect(closedDaySentence('Today', {})).toBe('Today is a closed day.');
        expect(closedDaySentence('Sunday, December 6', {}, closedWeekdayReason('Sunday'))).toBe("Sunday, December 6 is a closed day. The center doesn't open on Sundays.");
        expect(closedDaySentence('Today', {}, 'Labor Day')).toBe('Today is a closed day. Labor Day.');
        expect(closedDaySentence('Today', { closedDay: 'no-school day' }, '  ')).toBe('Today is a no-school day.');
        expect(closedDaySentence('Today', { closedDay: 'inservice day' })).toBe('Today is an inservice day.');
    });
});
