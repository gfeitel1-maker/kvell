import { word, Word, aWord, parseWords, DEFAULT_WORDS } from 'c/kvellWords';

describe('SHOW-2 words (D3, D48)', () => {
    test('defaults are the agreed words', () => {
        expect(word('room')).toBe('room');
        expect(word('under')).toBe('under');
        expect(Object.isFrozen(DEFAULT_WORDS)).toBe(true);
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
    });

    test('the center\'s saved words are read safely', () => {
        expect(parseWords('{"room":"classroom"}')).toEqual({ room: 'classroom' });
        expect(parseWords('')).toEqual({});
        expect(parseWords('not json')).toEqual({});
        expect(parseWords('["a"]')).toEqual({});
        expect(parseWords('null')).toEqual({});
    });
});
