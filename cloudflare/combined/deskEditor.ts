import { clockSpan, wallTime } from './staffPlan.ts';
type Person = { id: number; name: string };
type Times = { start: string; end: string };
type Post = {
    id: number;
    name: string;
    base: number;
    at: string;
    peak: number;
    people: (Person & Times & { index: number })[];
    gaps: (Times & { short: number; need?: number })[];
};
type Model = { day: number; open: string; close: string; posts: Post[]; spares: Person[]; eligible(id:number,post:number):boolean };
type Controls = {
    expand(title: string, detail: string, body: string): string;
    row(title: string, detail: string): string;
    field(label: string, key: string, value: string, type: string): string;
    form(action: string, body: string, label: string): string;
    select(label: string, key: string, options: string[], value: number, allowed?: (option:number)=>boolean): string;
    esc(value: string): string;
};

export function deskEditor(model: Model, ui: Controls): string {
    const { expand, row, field, form, select, esc } = ui;
    const options = ['Choose staff', ...model.spares.map(person => person.name)];
    const posts = ['Choose post', ...model.posts.map(post => post.name)];

    const range = ({ start, end }: Times) => esc(clockSpan(start,end));
    const hours = ({ start, end }: Times) =>
        field('Start', 'start', wallTime(start), 'time') + field('End', 'end', wallTime(end), 'time');

    return model.posts.map(post => {
        const target = `${post.id}:${model.day}`;
        const shifts = post.people.map(person => {
            const destination = select('Post', 'post', posts, 0, id => model.eligible(person.id, id));
            const assignment = `${person.id}:${target}`;
            const segment = `${assignment}:${person.index}`;
            const primary = person.index === 0;
            const edit = form(`shift:${primary ? assignment : segment}`, hours(person), 'Save shift');
            const handoff = expand('Handoff', 'Move to another post for the rest of this shift',
                form(`split:${segment}`, destination + field('Switch at', 'at', '', 'time'), 'Save handoff'));
            const extra = primary
                ? expand('Add shift', 'Choose hours outside existing shifts',
                    form(`leg:${assignment}`, destination + hours({ start: '', end: '' }), 'Add shift'))
                : form(`remove:${segment}`, '', 'Remove this shift');
            return expand(esc(person.name), range(person), edit + handoff + extra);
        }).join('');
        const cleared = (choice:number) => !choice || model.eligible(model.spares[choice-1].id,post.id);
        const relief = post.gaps.map((gap, index) => {
            const detail = `${range(gap)} · ${gap.short} short${gap.need === undefined ? '' : ' of ' + gap.need}`;
            if (!model.spares.length) return row('No unassigned staff', detail);
            if (!model.spares.some(person=>model.eligible(person.id,post.id))) return row('No cleared staff available', detail);
            return expand('Add relief', detail, form(`relieve:${target}:${index}`,
                    select('Staff', 'person', options, 0, cleared) + hours(gap), 'Assign relief'));
        }).join('');
        const needs = expand('Daily staffing', `${post.base} at opening · ${post.peak} from ${esc(wallTime(post.at))}`,
            form(`need:${post.id}`,
                field('At opening', 'base', String(post.base), 'number') +
                field('Change at', 'at', wallTime(post.at), 'time') +
                field('Until closing', 'peak', String(post.peak), 'number'), 'Save for all days'));
        return row(esc(post.name), range({ start: model.open, end: model.close })) + relief +
            expand('Staffing and shifts', esc(post.name), needs + shifts);
    }).join('');
}
