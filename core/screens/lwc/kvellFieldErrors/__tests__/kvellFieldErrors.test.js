// Field errors, the same on every editing screen (ROOMS-13, D108). Every name here is invented.
import { NO_ERRORS, clearField, fieldAria, hasErrors, summaryWords, firstInError, isEmail, emailError, lengthOf, clip, keepLength } from 'c/kvellFieldErrors';

const NAP = ['napStart', 'napEnd'];

describe('SHOW-134 field errors', () => {
    test.each([
        ['its own error', { name: 'Give it a name.', childCount: 'A number.' }, 'name', { childCount: 'A number.' }],
        ['both nap times when one changes', { napStart: 'x', napEnd: 'y', name: 'z' }, 'napEnd', { name: 'z' }],
        ['nothing when it had none', { name: 'z' }, 'childCount', { name: 'z' }]
    ])('a field changed clears %s', (_, errors, field, left) => {
        expect(clearField(errors, field, [NAP])).toEqual(left);
    });

    test('nothing to clear gives the same errors back', () => {
        const errors = { name: 'z' };
        expect(clearField(errors, 'childCount')).toBe(errors);
        expect(clearField(undefined, 'name')).toBe(NO_ERRORS);
    });

    test.each([
        ['an error and a hint', { name: 'Give it a name.' }, 'Lower first.', { error: 'Give it a name.', invalid: 'true', hintId: 'hint-name', describedBy: 'error-name hint-name' }],
        ['an error alone', { name: 'Give it a name.' }, '', { invalid: 'true', hintId: null, describedBy: 'error-name' }],
        ['a hint alone', {}, 'Lower first.', { error: '', invalid: 'false', describedBy: 'hint-name' }],
        ['neither', undefined, '', { error: '', invalid: 'false', describedBy: null }]
    ])('fieldAria ties %s to the field', (_, errors, hint, expected) => {
        expect(fieldAria(errors, 'name', hint)).toMatchObject({ errorId: 'error-name', ...expected });
    });

    test.each([
        [{}, '', false],
        [{ a: 'x' }, 'One thing to fix before saving.', true],
        [{ a: 'x', b: 'y' }, '2 things to fix before saving.', true],
        [undefined, '', false]
    ])('summary of %j', (errors, words, any) => {
        expect(summaryWords(errors)).toBe(words);
        expect(hasErrors(errors)).toBe(any);
    });

    test.each([
        [['name', 'childCount', 'napStart'], { napStart: 'x', childCount: 'y' }, 'childCount'],
        [['name'], {}, null],
        [undefined, { name: 'x' }, null]
    ])('firstInError keeps the form\'s order %#', (order, errors, first) => {
        expect(firstInError(order, errors)).toBe(first);
    });
});

describe('TEACH-6 ACCESS-36 one email check, each field its own length', () => {
    const SHAPE = "Enter an email address like name@example.org.";
    test.each([
        ['ana.example@example.org', true],
        ["o'neil+kvell@mail.example-school.org", true],
        ['kvell_requests@abc123.example.apex.salesforce.com', true],
        ['ana@example', false],
        ['.ana@example.org', false],
        ['ana@-example.org', false],
        ['ana@example-.org', false],
        ['ana@example..org', false],
        ['ana@example.org.', false],
        ['ana@exa_mple.org', false],
        ['ana at example.org', false],
        // Salesforce keeps these too (tried on its org, rust-plan follow-up 11): Kvell is never stricter.
        ['ana..b@example.org', true],
        ['ana.@example.org', true],
        ['ana@example.o', true],
        ['ana@example.org1', true],
        ['ana@123.45.67.89', true]
    ])('%s is shaped as an address: %s', (text, shaped) => {
        expect(isEmail(text)).toBe(shaped);
    });

    test('blank is fine, the shape and the length are said in one wording', () => {
        expect(emailError('', 80)).toBe('');
        expect(emailError('ana@example.org', 80)).toBe('');
        expect(emailError('ana@example', 80)).toBe(SHAPE);
        expect(emailError(`${'a'.repeat(70)}@example.org`, 80)).toBe('Keep the email address to 80 characters.');
        expect(emailError(`${'a'.repeat(70)}@example.org`, 255)).toBe('');
        expect(emailError(`${'a'.repeat(250)}@example.org`, 255)).toBe('Keep the email address to 255 characters.');
    });
});

// Rust-plan follow-up 17: the browser's maxlength counts an emoji as two, so a field stopped at half.
describe('SHOW-178 a field\'s limit is counted as Salesforce counts, an emoji as one', () => {
    const SEED = '\u{1F331}';
    const field = (value, max, tag = 'input') => {
        const f = document.createElement(tag);
        f.dataset.max = String(max);
        f.value = value;
        f.addEventListener('beforeinput', keepLength);
        document.body.appendChild(f);
        f.setSelectionRange(value.length, value.length);
        return f;
    };
    const put = (f, data, inputType = 'insertText', more = {}) => {
        const e = new InputEvent('beforeinput', { data, inputType, cancelable: true, ...more });
        f.dispatchEvent(e);
        return e.defaultPrevented;
    };
    afterEach(() => {
        document.body.innerHTML = '';
    });

    test('lengthOf and clip count an emoji as one, and clip never cuts one in half', () => {
        expect([lengthOf(SEED.repeat(3)), lengthOf('abc'), lengthOf(null)]).toEqual([3, 3, 0]);
        expect([clip(`a${SEED}b`, 2), clip('abc', 5), clip(SEED.repeat(4), 0)]).toEqual([`a${SEED}`, 'abc', '']);
    });

    test('typing stops at the limit, an emoji taking one place', () => {
        const f = field(`a${SEED}`, 3);
        expect(put(f, SEED)).toBe(false);
        const full = field(`ab${SEED}`, 3);
        expect([put(full, 'c'), put(full, SEED), full.value]).toEqual([true, true, `ab${SEED}`]);
        full.setSelectionRange(0, 2);
        expect(put(full, SEED)).toBe(false);
        expect([put(full, null, 'deleteContentBackward'), put(full, 'x', 'insertCompositionText')]).toEqual([false, false]);
    });

    test('a paste that only partly fits keeps the part that fits, as maxlength did, and says so to the screen', () => {
        const f = field('a', 3);
        const typed = jest.fn();
        f.addEventListener('input', typed);
        expect(put(f, `x${SEED}yz`, 'insertFromPaste')).toBe(true);
        expect([f.value, typed.mock.calls.length]).toEqual([`ax${SEED}`, 1]);
        const lines = field('ab', 2, 'textarea');
        expect([put(lines, null, 'insertLineBreak'), lines.value]).toEqual([true, 'ab']);
    });

    test('the email check counts the same way', () => {
        expect(emailError(`${SEED.repeat(3)}@example.org`, 15)).toBe('Enter an email address like name@example.org.');
    });
});
