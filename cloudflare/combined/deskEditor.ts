import {expand,row,field,form,select,esc} from './controls.ts';
import { clockSpan, shiftClock, wallTime } from './staffPlan.ts';
type Person = { id: number; name: string };
type Times = { start: string; end: string };
type Post = {
    id: number;
    name: string;
    sessions?: (Times & {label:string;need:number})[];
    base: number;
    at: string;
    peak: number;
    people: (Person & Times & { index: number })[];
    gaps: (Times & { short: number; need?: number })[];
};
type Model = { day: number; open: string; close: string; posts: Post[]; spares(post:number): Person[]; eligible(id:number,post:number):boolean; canExtend(id:number,gap:Times):boolean };
export function deskEditor(model: Model, pending: Map<string, () => string>): string {
    const posts = ['Choose post', ...model.posts.map(post => post.name)];

    const range = ({ start, end }: Times) => esc(clockSpan(start,end));
    const hours = ({ start, end }: Times) =>
        field('Start', 'start', wallTime(start), 'time') + field('End', 'end', wallTime(end), 'time');

    return model.posts.map(post => {
        const target = `${post.id}:${model.day}`;
        const shifts = post.people.map(person => {
            const assignment = `${person.id}:${target}`;
            const segment = `${assignment}:${person.index}`;
            pending.set(segment, () => {
                const allowedPosts = new Set(model.posts.filter(p => model.eligible(person.id, p.id)).map(p => p.id));
                const destination = (handoff: boolean) => select('Post', 'post', posts, 0,
                    id => !id || ((!handoff || id !== post.id) && allowedPosts.has(id)));
                const primary = person.index === 0;
                const edit = form(`shift:${primary ? assignment : segment}`, hours(person), 'Save shift');
                const handoff = model.posts.some(p => p.id !== post.id && allowedPosts.has(p.id)) ? expand('Handoff', 'Move to another post for the rest of this shift',
                    form(`split:${segment}`, destination(true) + field('Switch at', 'at', '', 'time'), 'Save handoff')) : '';
                const extra = primary
                    ? expand('Add shift', 'Choose hours outside existing shifts',
                        form(`leg:${assignment}`, destination(false) + hours({ start: '', end: '' }), 'Add shift'))
                    : form(`remove:${segment}`, '', 'Remove this shift');
                return edit + handoff + extra;
            });
            return expand(`<span data-shift-label="${segment}">${esc(person.name)}</span>`, range(person), `<template data-shift="${segment}"></template>`);
        }).join('');
        const spares=post.gaps.length ? model.spares(post.id) : [];
        const options = ['Choose staff', ...spares.map(person => person.name)];
        const cleared=spares.map(person=>model.eligible(person.id,post.id));
        const choices=cleared.some(Boolean) ? select('Staff','person',options,0,i=>!i || cleared[i-1]) : '';
        const relief = post.gaps.map((gap, index) => {
            const detail = `${range(gap)} · ${gap.short} short${gap.need === undefined ? '' : ' of ' + gap.need}`;
            const adjacent = choices || post.sessions ? '' : post.people.filter(person =>
                (person.start === gap.end || person.end === gap.start) &&
                model.eligible(person.id,post.id) && model.canExtend(person.id,gap)
            ).map(person => `<button type="button" class="kv-button kv-button_secondary" data-edit-shift="${person.id}:${target}:${person.index}">Edit ${esc(person.name)}’s shift · ${range(person)}</button>`).join('');
            const body = choices ? expand('Find coverage', detail, form(`relieve:${target}:${index}`,
                choices + hours(gap), 'Assign staff')) : row(spares.length ? 'No unassigned staff cleared for this post' : 'No unassigned staff', detail) + adjacent;
            return `<div data-post-relief="${post.id}" data-from="${gap.start}" data-until="${gap.end}">${body}</div>`;
        }).join('');
        const needs = post.sessions ? post.sessions.map(item=>row(esc(item.label),item.need+' required · '+range(item))).join('') || row('No class scheduled','') :
            expand('Daily staffing', `${post.base} at opening · ${post.peak} from ${esc(shiftClock(post.at))}`,
            form(`need:${post.id}`,
                field('At opening', 'base', String(post.base), 'number') +
                field('Change at', 'at', wallTime(post.at), 'time') +
                field('Until closing', 'peak', String(post.peak), 'number'), 'Save for all days'));
        return row(esc(post.name), post.sessions ? post.sessions.map(range).join(', ') : range({ start: model.open, end: model.close })) + relief +
            expand('Staffing and shifts', esc(post.name), needs + shifts);
    }).join('');
}
