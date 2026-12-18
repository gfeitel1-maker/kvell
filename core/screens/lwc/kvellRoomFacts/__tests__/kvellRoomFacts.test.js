import { DEFAULT_WORDS, pluralOf, word, Word } from 'c/kvellWords';
import { nameOf, sortAgeGroups, youngestFirst, ratioText, ageGroupsOf, childText, napText, readWhole, checkRoom, checkAgeGroup } from 'c/kvellRoomFacts';
import { sortPlaces } from 'c/coveragePlaces';

const room = (extra) => ({ id: null, name: 'Garden', displayOrder: '', childCount: '4', napStart: '', napEnd: '', active: true, ageGroupIds: [], ...extra });

describe('a room in words', () => {
    test('ROOMS-12 plurals follow the center\'s word', () => {
        expect(['age group', 'class', 'box', 'family', 'day', 'bunch'].map(pluralOf)).toEqual(['age groups', 'classes', 'boxes', 'families', 'days', 'bunches']);
    });

    test('ROOMS-12 the age-group plural is the center\'s own when set (Setup lists it), else made from its singular', () => {
        // Setup lists every key of Kvell's words, so a center can set the plural there.
        expect(DEFAULT_WORDS.ageGroups).toBe('age groups');
        expect([word('ageGroups', undefined), word('ageGroups', { ageGroup: 'class' }), word('ageGroups', { ageGroup: 'child', ageGroups: 'children' }), word('ageGroups', { ageGroups: '  ' }), word('ageGroups', { ageGroups: 3 })])
            .toEqual(['age groups', 'classes', 'children', 'age groups', 'age groups']);
        expect(Word('ageGroups', { ageGroups: 'children' })).toBe('Children');
    });

    test('ROOMS-12 a missing or blank name is (no name)', () => {
        expect([nameOf({ name: ' A ' }), nameOf({ name: ' ' }), nameOf({}), nameOf(undefined), nameOf({ name: 3 })]).toEqual(['A', '(no name)', '(no name)', '(no name)', '(no name)']);
    });

    test('ROOMS-1 rooms in display order then name (a missing order counts as 0); age groups by name; missing lists are empty', () => {
        const rooms = [{ name: 'b', displayOrder: 1 }, { name: 'a10', displayOrder: 1 }, { name: 'a9', displayOrder: 1 }, { name: 'z' }];
        expect(sortPlaces(rooms).map((r) => r.name)).toEqual(['z', 'a9', 'a10', 'b']);
        expect(sortAgeGroups([{ name: 'Twos' }, { name: 'Infants' }]).map((g) => g.name)).toEqual(['Infants', 'Twos']);
        expect([sortPlaces(undefined), sortAgeGroups(null)]).toEqual([[], []]);
    });

    test('ROOMS-6 ROOMS-9 age groups youngest first, as the rooms run: by the first room using each, then unused ones by name; a room\'s own list the same', () => {
        const groups = [{ id: 'g-pre', name: 'Pre-K', childrenPerTeacher: 10 }, { id: 'g-inf', name: 'Infants', childrenPerTeacher: 4 }, { id: 'g-two', name: 'Twos', childrenPerTeacher: 8 }, { id: 'g-old', name: 'Afterschool', childrenPerTeacher: 12 }];
        const rooms = [{ name: 'Pre-K 1', displayOrder: 3, ageGroupIds: ['g-pre'] }, { name: 'Infants 1', displayOrder: 1, ageGroupIds: ['g-inf'] }, { name: 'Twos 1', displayOrder: 2, ageGroupIds: ['g-two'] }];
        expect(youngestFirst(groups, rooms).map((g) => g.name)).toEqual(['Infants', 'Twos', 'Pre-K', 'Afterschool']);
        const mixed = { name: 'Mixed', ageGroupIds: ['g-pre', 'gone', 'g-inf', 'g-two'] };
        expect(ageGroupsOf(mixed, groups, undefined, rooms)).toEqual(['Infants, 1 to 4', 'Twos, 1 to 8', 'Pre-K, 1 to 10', '(missing age group)']);
        // Without the center's rooms, by name.
        expect(ageGroupsOf({ ageGroupIds: ['g-two', 'g-inf'] }, groups)).toEqual(['Infants, 1 to 4', 'Twos, 1 to 8']);
    });

    test('ROOMS-1 ratios with nap figures, child counts and nap windows, odd values said plainly', () => {
        expect(ratioText({ childrenPerTeacher: 4, napChildrenPerTeacher: 8 })).toBe('1 to 4, nap 1 to 8');
        expect(ratioText({ childrenPerTeacher: 4, napChildrenPerTeacher: null })).toBe('1 to 4');
        expect(ratioText({ childrenPerTeacher: '4', napChildrenPerTeacher: '' })).toBe('1 to ?');
        expect(ageGroupsOf({}, undefined)).toEqual(['No age group']);
        expect(ageGroupsOf({ ageGroupIds: ['x'] }, undefined)).toEqual(['(missing age group)']);
        expect([childText(0), childText(1), childText(2), childText(1.5), childText(undefined)]).toEqual(['0 children', '1 child', '2 children', 'Child count not set', 'Child count not set']);
        expect(napText({ napStart: '09:05', napEnd: '13:00' })).toBe('Nap 9:05 AM to 1:00 PM');
        expect([napText({}), napText({ napStart: null, napEnd: '' })]).toEqual(['No nap', 'No nap']);
        expect([napText({ napStart: '12:00' }), napText({ napEnd: '12:00' }), napText({ napStart: '12:00', napEnd: '12:00' }), napText({ napStart: '25:00', napEnd: '26:00' })])
            .toEqual(['Nap times not usable', 'Nap times not usable', 'Nap times not usable', 'Nap times not usable']);
    });
});

describe('checks before saving', () => {
    test('ROOMS-5 a typed number is blank, whole, or not usable', () => {
        expect([readWhole(''), readWhole('  '), readWhole(undefined), readWhole(' 7 '), readWhole('-1'), readWhole('1e2'), readWhole(3)]).toEqual([null, null, null, 7, NaN, NaN, 3]);
    });

    test('ROOMS-5 ROOMS-40 a room passes, or fails in words, as the Salesforce rules would', () => {
        // ROOMS-40: a room's own hours are checked with it, a blank one standing for the center's.
        const center = { openTime: '07:00', closeTime: '18:00' };
        expect(checkRoom(room({ openTime: '08:00', closeTime: '' }), undefined, center).record).toMatchObject({ openTime: '08:00', closeTime: null });
        expect(checkRoom(room({ openTime: '', closeTime: '06:00' }), undefined, center).errors).toEqual({ closeTime: "Closing must be after opening: the center's opening time is 7:00 AM." });
        expect(checkRoom(room({ openTime: '08:02', closeTime: '' }), undefined, center).errors).toEqual({ openTime: 'Use a time on a 5-minute mark, such as 7:30 or 7:35.' });
        expect(checkRoom(room()).record).not.toHaveProperty('openTime');
        expect(checkRoom(room()).record).toEqual({ name: 'Garden', displayOrder: null, childCount: 4, napStart: null, napEnd: null, active: true, ageGroupIds: [] });
        expect(checkRoom(room({ id: 'r1', napStart: '12:00', napEnd: '12:05' })).record).toMatchObject({ id: 'r1', napStart: '12:00', napEnd: '12:05' });
        expect(checkRoom(room({ name: undefined, napStart: '9am', napEnd: '24:00' })).errors).toEqual({
            name: 'Give the room a name.', napStart: "Nap start isn't a time.", napEnd: "Nap end isn't a time."
        });
        expect(checkRoom(room({ napStart: '12:00', napEnd: '11:55' }), { nap: 'rest' }).errors).toEqual({ napEnd: 'Rest end must be after rest start.' });
        expect(checkRoom(room({ napEnd: '12:01' })).errors).toEqual({ napEnd: 'Nap end must be on a 5-minute mark (for example 12:30 or 12:35).' });
        expect(checkRoom(room({ childCount: undefined })).errors).toEqual({ childCount: 'Enter the child count (0 or more).' });
    });

    test('ROOMS-5 an age group passes with its figures, or fails in words', () => {
        expect(checkAgeGroup({ id: 'g', name: ' Twos ', childrenPerTeacher: '8', napChildrenPerTeacher: '' }).record).toEqual({ id: 'g', name: 'Twos', childrenPerTeacher: 8, napChildrenPerTeacher: null });
        expect(checkAgeGroup({ name: '', childrenPerTeacher: 'x', napChildrenPerTeacher: '2.5' }, { teacher: 'educator', nap: 'rest' }).errors).toEqual({
            name: 'Give the age group a name.',
            childrenPerTeacher: 'Children per educator must be a whole number from 1 to 999.',
            napChildrenPerTeacher: 'Rest children per educator must be a whole number from 1 to 999, or blank.'
        });
    });
});
