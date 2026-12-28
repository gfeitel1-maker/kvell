export const editions = new Map([['camp', 'Camp'], ['front-desk', 'Front Desk'], ['security', 'Security'], ['fitness', 'Fitness']]);

export function selection(ids: readonly string[]) {
    const available = new Map([...editions, ['eclc', 'ECLC']]);
    if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !available.has(id))) {
        throw new Error('Choose each department once from ' + [...available.keys()].join(', '));
    }
    return new Map(ids.map(id => [id, available.get(id)!]));
}
