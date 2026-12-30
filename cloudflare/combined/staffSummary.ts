import { esc } from './controls.ts';

type AssignmentRow = { label:string; names:string[] };
type WeekGroup = { label:string; count:number; days:AssignmentRow[] };
type StaffSummary =
    | { kind:'day'; metadata:string[]; rows:AssignmentRow[] }
    | { kind:'week'; metadata:string[]; units:{ label:string; groups:WeekGroup[] }[] };

function cells(label:string, value:string) {
    return `<span class="kv-staff-label">${esc(label)}</span><span class="kv-staff-value">${esc(value)}</span>`;
}

function assignments(rows:AssignmentRow[]) {
    return rows.map(({label,names}) =>
        `<div class="kv-staff-row">${cells(label, names.join(', ') || 'No assignment')}</div>`).join('');
}

export function staffSummary(summary:StaffSummary) {
    const meta = esc(summary.metadata.join(' · '));
    const body = summary.kind === 'day' ? assignments(summary.rows) : summary.units.map(unit =>
        `<h3 class="kv-title kv-staff-unit">${esc(unit.label)}</h3>` + unit.groups.map(group =>
            `<details><summary class="kv-staff-row">${cells(group.label, group.count+' staff')}</summary>` +
            `<div class="kv-staff-days">${assignments(group.days)}</div></details>`).join('')
    ).join('');
    return `<div class="kv-staff-summary"><p class="kv-staff-meta${summary.kind==='day'?' sr':''}">${meta}</p>${body}</div>`;
}
