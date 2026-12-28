// Full-day assignments use the shared message protocol (MSG-5 through MSG-8).
// A director's own written notes never enter this conversation.
export type Assignment = { place: string; hours: string; away?: boolean };
type Previous = { baseline: Assignment; edited?: boolean; status?: string | null; kind?: string };
const same = (a: Assignment, b: Assignment) =>
    a.place === b.place && a.hours === b.hours && !!a.away === !!b.away;

export function nextNotice(was: Assignment, now: Assignment, prior?: Previous) {
    const sent = prior?.status === 'sent';
    const open = prior && !sent && prior.status !== 'discarded';
    // An unsent substitution withdrawn on absence never reached the recipient.
    // Compare their return with the plan they knew, not the temporary absence.
    const returning = was.away && prior?.status === 'discarded' && prior.kind === 'new';
    const baseline = open || returning ? prior.baseline : was;
    const kind = sent || prior?.kind === 'update' ? 'update' : 'new';
    const back = same(baseline, now);
    const action = same(was,now) ? 'same' :
        open && prior.edited ? 'review' :
        back || (now.away && kind === 'new') ? 'discard' : 'draft';
    return { baseline, kind, back, action };
}
