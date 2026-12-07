// Asking first before a removal (D108 keeps it). Every name here is invented.
import { NOT_ASKING, ask, isAsked, questionFor, escapeKeeps } from 'c/kvellAskFirst';

describe('SHOW-135 removing still asks first', () => {
    test('one question, about one thing', () => {
        const asking = ask('b1', 'Remove it?', { label: 'Infants 1' });
        expect(asking).toEqual({ id: 'b1', question: 'Remove it?', label: 'Infants 1' });
        expect(isAsked(asking, 'b1')).toBe(true);
        expect(isAsked(asking, 'b2')).toBe(false);
        expect(isAsked(NOT_ASKING, 'b1')).toBe(false);
        expect(questionFor(asking, 'b1')).toBe('Remove it?');
        expect(questionFor(asking, 'b2')).toBe('');
    });

    test.each([
        ['Escape keeps', 'Escape', true],
        ['Enter does not', 'Enter', false]
    ])('%s', (_, key, keeps) => {
        const event = { key, stopPropagation: jest.fn(), preventDefault: jest.fn() };
        expect(escapeKeeps(event)).toBe(keeps);
        expect(event.stopPropagation).toHaveBeenCalledTimes(keeps ? 1 : 0);
    });

    test('no event keeps nothing', () => {
        expect(escapeKeeps(undefined)).toBe(false);
    });
});
