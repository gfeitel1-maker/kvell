// Arrow keys along a tab list or a row of filter chips: one helper for Time off, To send and History.
import { nextChoice, moveChoice } from 'c/kvellChoiceKeys';

describe('nextChoice: where a key moves along a row of choices', () => {
    test.each([
        ['ArrowRight', 0, 3, 1],
        ['ArrowDown', 1, 3, 2],
        ['ArrowRight', 2, 3, 0], // round the end
        ['ArrowLeft', 2, 3, 1],
        ['ArrowUp', 1, 3, 0],
        ['ArrowLeft', 0, 3, 2], // round the start
        ['Home', 2, 3, 0],
        ['End', 0, 3, 2],
        ['ArrowRight', 0, 1, 0], // one choice stays where it is
        ['Enter', 1, 3, null],
        ['Tab', 1, 3, null],
        ['a', 1, 3, null],
        ['ArrowRight', 0, 0, null] // nothing to move to
    ])('%s from %i of %i goes to %p', (key, at, count, to) => {
        expect(nextChoice(key, at, count)).toBe(to);
    });
});

describe('moveChoice: the keydown handler on the row', () => {
    function row() {
        const group = document.createElement('div');
        const clicked = [];
        for (const name of ['A', 'B', 'C']) {
            const b = document.createElement('button');
            b.textContent = name;
            b.addEventListener('click', () => clicked.push(name));
            group.appendChild(b);
        }
        group.addEventListener('keydown', moveChoice);
        document.body.appendChild(group);
        return { group, buttons: [...group.querySelectorAll('button')], clicked };
    }

    afterEach(() => {
        document.body.innerHTML = '';
    });

    test('a key it takes chooses the button landed on, moves focus there and is kept from the page', () => {
        const { buttons, clicked } = row();
        const event = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
        buttons[0].dispatchEvent(event);
        expect([clicked, document.activeElement === buttons[2], event.defaultPrevented]).toEqual([['C'], true, true]);
    });

    test('LEAVE-77 MSG-10 HIST-12 a key pressed on something in the row that is not one of its choices chooses nothing', () => {
        const { group, clicked } = row();
        const other = document.createElement('a');
        other.href = '#';
        group.appendChild(other);
        for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            other.dispatchEvent(event);
            expect([key, event.defaultPrevented]).toEqual([key, false]);
        }
        expect(clicked).toEqual([]);
    });

    test('any other key is left alone', () => {
        const { buttons, clicked } = row();
        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        buttons[1].dispatchEvent(event);
        expect([clicked, event.defaultPrevented]).toEqual([[], false]);
    });
});
