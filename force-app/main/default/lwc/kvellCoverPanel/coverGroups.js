/**
 * Assign cover's groups (D98, SHOW-100): who could cover a stretch, grouped by the facts for that
 * stretch, alphabetically within each group. Plain JavaScript with no Salesforce imports, so the
 * Windows version can reuse it. It never ranks, scores or drops anyone (D23): every teacher given
 * comes back in exactly one group.
 *
 * The groups, in their order:
 *   free      on shift and in no room for the whole stretch
 *   away      on their break or planning time (choosing them takes it)
 *   elsewhere in another room (or covering one, or double-booked)
 *   off       not scheduled (substitutes and anyone off)
 *   here      already in this room (choosing them adds no one)
 *   absent    absent (choosing them fills nothing), always last
 *
 * A teacher whose facts are all of one kind for the whole stretch goes in that kind's group. One
 * who is in more than one kind of place during the stretch (a partial fit, such as free until 11:00
 * and then in Threes 2) goes in the first of these that any part of the stretch has: elsewhere,
 * absent, away, here, off; and is marked `partial`, so the row can say each part.
 */

export const GROUP_ORDER = Object.freeze(['free', 'away', 'elsewhere', 'off', 'here', 'absent']);

/** Where a partial fit goes: the first of these that any part of their stretch has. */
const PARTIAL_ORDER = ['elsewhere', 'absent', 'away', 'here', 'off', 'free'];

const COLLATOR = new Intl.Collator('en', { sensitivity: 'base' });

/** The group one fact belongs to, from coverageRules' fact statuses. */
export function kindOf(status) {
    switch (status) {
        case 'onShift':
            return 'free';
        case 'break':
        case 'planning':
            return 'away';
        case 'notScheduled':
            return 'off';
        case 'inThisRoom':
            return 'here';
        case 'absent':
            return 'absent';
        default:
            return 'elsewhere'; // in another room, covering one, double-booked
    }
}

/** { group, partial } for one teacher's facts for the stretch. No facts reads as not scheduled. */
export function groupOf(facts) {
    const kinds = new Set((facts ?? []).map((f) => kindOf(f.status)));
    if (kinds.size === 0) return { group: 'off', partial: false };
    if (kinds.size === 1) return { group: [...kinds][0], partial: false };
    return { group: PARTIAL_ORDER.find((k) => kinds.has(k)), partial: true };
}

/**
 * The options (coverageRules.coverOptions' shape) in their groups: [{ key, options }] in
 * GROUP_ORDER, each group alphabetical by name, with groups that hold nobody left out. Each option
 * comes back with `partial` set.
 */
export function groupOptions(options) {
    const byGroup = new Map(GROUP_ORDER.map((k) => [k, []]));
    for (const option of options ?? []) {
        const { group, partial } = groupOf(option.facts);
        byGroup.get(group).push({ ...option, partial });
    }
    const name = (o) => (typeof o.name === 'string' ? o.name.trim() : '');
    return GROUP_ORDER.filter((k) => byGroup.get(k).length > 0).map((key) => ({
        key,
        options: byGroup.get(key).sort((a, b) => COLLATOR.compare(name(a), name(b)) || String(a.teacherId).localeCompare(String(b.teacherId)))
    }));
}
