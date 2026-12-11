// The edited draft every editing screen keeps (D108). Every name here is invented.
import {
    edited, hasChanges, changedFields, edit, sent, refused, putBack, follow, droppedWords, sameValues,
    keep, kept, letGo, keptKeys, forgetKept, showDraftsOf, draftsAt
} from 'c/kvellDraft';

const ROOM = { id: 'r1', name: 'Pre-K', childCount: '12', active: true, ageGroupIds: ['g1', 'g2'] };

afterEach(() => forgetKept());

describe('SHOW-134 values compare as the admin sees them', () => {
    test.each([
        ['text trimmed', 'Pre-K ', 'Pre-K', true],
        ['different text', 'Pre-K', 'Pre-K 2', false],
        ['blank and missing', '', undefined, true],
        ['null and blank', null, '', true],
        ['a list in any order', ['g1', 'g2'], ['g2', 'g1'], true],
        ['a longer list', ['g1'], ['g1', 'g2'], false],
        ['a number and its text', 12, '12', true],
        ['true and false', true, false, false],
        ['drafts with blank fields', { a: 'x', b: '' }, { a: 'x' }, true],
        ['drafts that differ', { a: 'x' }, { a: 'y' }, false]
    ])('%s', (_, a, b, same) => {
        expect(sameValues(a, b)).toBe(same);
    });
});

describe('SHOW-134 an edited draft', () => {
    test('starts with nothing changed, and an edit is a change', () => {
        const ed = edited(ROOM);
        expect(hasChanges(ed)).toBe(false);
        expect(hasChanges(null)).toBe(false);
        const changed = edit(ed, 'name', 'Pre-K Blue');
        expect(hasChanges(changed)).toBe(true);
        expect(changedFields(changed)).toEqual(['name']);
        expect(changedFields(null)).toEqual([]);
        expect(ed.draft.name).toBe('Pre-K'); // never changed in place
    });

    test('sent moves the baseline; refused puts it back; putBack drops the typing', () => {
        const typed = edit(edited(ROOM), 'childCount', '14');
        const { ed, before } = sent(typed);
        expect(hasChanges(ed)).toBe(false);
        expect(before).toBe(ROOM);
        const back = refused(ed, before);
        expect(hasChanges(back)).toBe(true);
        expect(putBack(back).draft).toBe(ROOM);
    });

    test.each([
        ['nothing new in the records', ROOM, null, ROOM, false],
        ['nothing typed: the draft follows', { ...ROOM, childCount: '10' }, null, { ...ROOM, childCount: '10' }, false],
        ['typed name kept, count follows', { ...ROOM, childCount: '10' }, ['name', 'Pre-K Blue'], { ...ROOM, name: 'Pre-K Blue', childCount: '10' }, true],
        ['typed list kept', { ...ROOM, name: 'Pre-K 2' }, ['ageGroupIds', ['g1']], { ...ROOM, name: 'Pre-K 2', ageGroupIds: ['g1'] }, true]
    ])('follow: %s', (_, stored, typing, draft, elsewhere) => {
        const start = typing ? edit(edited(ROOM), ...typing) : edited(ROOM);
        const out = follow(start, stored);
        expect(out.ed.draft).toEqual(draft);
        expect(out.ed.baseline).toEqual(stored);
        expect(out.elsewhere).toBe(elsewhere);
    });

    test('follow names the fields both changed, to different values', () => {
        const typedEd = edit(edit(edited(ROOM), 'name', 'Pre-K Blue'), 'childCount', '14');
        expect(follow(typedEd, { ...ROOM, name: 'Pre-K Red', childCount: '14', active: false }).conflicts).toEqual(['name']);
        expect(follow(edited(ROOM), ROOM).conflicts).toEqual([]);
    });

    test('follow leaves no draft alone', () => {
        expect(follow(null, ROOM)).toEqual({ ed: null, elsewhere: false, conflicts: [] });
    });

    test.each([
        [{ name: 'Pre-K', isNew: false, kind: 'room' }, "Your changes to Pre-K weren't saved."],
        [{ name: '', isNew: true, kind: 'age group' }, "The new age group wasn't added."]
    ])('droppedWords %#', (about, words) => {
        expect(droppedWords(about)).toBe(words);
    });
});

describe('SHOW-134 drafts kept while the admin is away', () => {
    test('a draft with changes is kept until let go; one without is not', () => {
        keep('rooms:room:r1', edit(edited(ROOM), 'childCount', 'many'));
        keep('rooms:room:r2', edited(ROOM));
        keep('teachers:t1', edit(edited({ name: 'A' }), 'name', 'B'));
        expect(kept('rooms:room:r1').draft.childCount).toBe('many');
        expect(kept('rooms:room:r2')).toBeNull();
        expect(keptKeys('rooms:')).toEqual(['rooms:room:r1']);
        expect(keptKeys()).toHaveLength(2);
        keep('rooms:room:r1', edited(ROOM)); // saved since: no longer kept
        expect(kept('rooms:room:r1')).toBeNull();
        letGo('teachers:t1');
        expect(keptKeys()).toEqual([]);
    });
});

describe('SHOW-137 drafts wait at their own location', () => {
    test('another\'s never show, and its own are there when it is shown again', () => {
        const typed = edit(edited(ROOM), 'name', 'Birch name');
        showDraftsOf('birch');
        keep('rooms:new', typed);
        expect(showDraftsOf('birch')).toBe(false);
        expect(showDraftsOf('maple')).toBe(true);
        expect([kept('rooms:new'), keptKeys(), draftsAt()]).toEqual([null, [], 'maple']);
        keep('rooms:new', edit(edited(ROOM), 'name', 'Maple name'));
        showDraftsOf('birch');
        expect([kept('rooms:new'), draftsAt()]).toEqual([typed, 'birch']);
        showDraftsOf('maple');
        expect(kept('rooms:new').draft.name).toBe('Maple name');
    });

    test('what is typed before there is a location goes with the first there is', () => {
        const typed = edit(edited(ROOM), 'name', 'Birch name');
        keep('rooms:new', typed);
        showDraftsOf(undefined);
        expect(showDraftsOf('birch')).toBe(false);
        expect([kept('rooms:new'), draftsAt()]).toEqual([typed, 'birch']);
    });
});
