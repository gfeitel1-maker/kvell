// Installation data only. The host owns navigation, authority and rendering.
export type AssignmentProfile = Readonly<{
    name: string;
    words: Readonly<Record<'center' | 'teacher' | 'teachers' | 'room' | 'rooms' | 'ageGroup' | 'ageGroups', string>>;
    minimum: number;
    ideal: number;
    imports: 'allowed' | 'disabled';
}>;

export const campProfile: AssignmentProfile = {
    name: 'Willow Day Camp',
    words: { center: 'Camp', teacher: 'staff member', teachers: 'staff', room: 'group', rooms: 'groups', ageGroup: 'unit', ageGroups: 'units' },
    minimum: 2,
    ideal: 3,
    imports: 'allowed',
};

export function assignmentProfile(profile: AssignmentProfile) {
    const { minimum, ideal, words, name, imports } = profile;
    if (![minimum, ideal].every(Number.isSafeInteger) || minimum < 1 || ideal < minimum || ideal > 0xffff ||
        !['allowed', 'disabled'].includes(imports) ||
        ![name, ...Object.keys(campProfile.words).map(key => words[key as keyof typeof words])].every(
            word => typeof word === 'string' && /^[A-Za-z][A-Za-z -]{0,60}$/.test(word)
        )) throw new Error('Invalid assignment profile');
    // The public room service knows only the seeded Camp fixture identities.
    return { minimum, ideal, words, name, canImport: imports === 'allowed', shared: profile === campProfile };
}

// A shared booking can be released by another director. The local engine
// only guarantees the minimum for a move using independently available staff.
export function reliefDecision(minimum: number, local: number, shared: number) {
    if (local > minimum) return 'assign';
    return local + shared > minimum ? 'review' : 'blocked';
}
