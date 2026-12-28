import { field, form, select } from './controls.ts';

type Block = { start:string; end:string; days:number[] };
type Team = { name:string; role:string }[];
export type Fitness = { session:Block & { label:string }; away:Block & { person:number } };

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
export const defaults:Fitness = {
    session:{ label:'Strength class', start:'10:00', end:'11:00', days:[0,1,2,3,4] },
    away:{ person:1, start:'09:00', end:'10:00', days:[0,1,2,3,4] },
};

export function validateFitness(value:unknown, open:string, close:string, staff:Team):Fitness {
    const settings = value as Fitness;
    const label = settings?.session?.label;
    const person = settings?.away?.person;
    if (typeof label !== 'string' || !label.trim() || label.length > 75 || /[\r\n]/.test(label))
        throw new Error('Enter a class name of up to 75 characters.');
    if (!Number.isInteger(person) || !staff[person] ||
        (settings.away.days?.length && staff[person].role !== 'Trainer'))
        throw new Error('Choose a trainer for the training block.');
    const time = (s:string) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
    function block({start,end,days}:Block, title:string):Block {
        if (!time(start) || !time(end) || start >= end)
            throw new Error(title + ' must start before it ends.');
        if (!Array.isArray(days) || new Set(days).size !== days.length ||
            !Array.from(days).every(day => Number.isInteger(day) && day >= 0 && day < weekdays.length))
            throw new Error('Choose valid weekdays for ' + title + '.');
        if (days.length && (start < open || end > close))
            throw new Error(title + ' must be within Fitness hours.');
        return { start, end, days:[...days] };
    }
    return {
        session:{ label:label.trim(), ...block(settings.session, 'Class') },
        away:{ person, ...block(settings.away, 'Training') },
    };
}

export function fitnessForm(value:Fitness, staff:Team):string {
    function schedule(key:keyof Fitness, title:string) {
        const {start,end,days} = value[key];
        return field(title + ' start', key + 'Start', start, 'time') +
            field(title + ' end', key + 'End', end, 'time') +
            '<div class="kv-actions" role="group" aria-label="' + title + ' days">' +
            weekdays.map((day,i) => '<label class="kv-check"><input class="kv-input" type="checkbox" name="' + key +
                'Day" value="' + i + '"' + (days.includes(i) ? ' checked' : '') + '>' + day + '</label>').join('') + '</div>';
    }
    return form('fitness',
        '<p class="kv-small-muted">These times repeat weekly. Clear all days to turn off a class or training block.</p>' +
        field('Class name', 'classLabel', value.session.label) + schedule('session', 'Class') +
        select('Trainer', 'trainer', staff.map((p,i) => i===value.away.person && p.role!=='Trainer' ? 'Choose a trainer' : p.name),
            value.away.person, i => staff[i].role === 'Trainer' || (!value.away.days.length && value.away.person===i)) +
        schedule('away', 'Training'), 'Save Fitness schedule');
}

export function readFitness(data:FormData):Fitness {
    const number = (v:FormDataEntryValue|null) => typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
    const block = (key:keyof Fitness) => ({
        start:String(data.get(key + 'Start') ?? ''), end:String(data.get(key + 'End') ?? ''),
        days:data.getAll(key + 'Day').map(number),
    });
    return {
        session:{ label:String(data.get('classLabel') ?? '').trim(), ...block('session') },
        away:{ person:number(data.get('trainer')), ...block('away') },
    };
}
