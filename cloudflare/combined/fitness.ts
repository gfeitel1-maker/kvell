import { validClock } from './calendar.ts';
import { field, form, select } from './controls.ts';

type Block = { start:string; end:string; days:number[] };
type Team = { name:string; role:string }[];
type Session = Block & { label:string };
type Training = Block & { person:number };
export type Fitness = { assignment?:{post:number; instructor:number}; sessions:Session[]; training:Training[] };

const limit = 32;
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
export function validateFitness(value:unknown, open:string, close:string, staff:Team):Fitness {
    const settings = value as Partial<Fitness> & {session:Session; away:Training};
    const legacy = !('sessions' in settings || 'training' in settings);
    const sessions = legacy ? [settings.session] : settings.sessions;
    const training = legacy ? [settings.away] : settings.training;
    if (!Array.isArray(sessions) || !Array.isArray(training))
        throw new Error('Check the Fitness schedule.');
    if (sessions.length > limit || training.length > limit)
        throw new Error('Keep up to 32 classes and 32 training blocks.');
    const busy = new Map<string,Block[]>();
    function block({start,end,days}:Block, title:string, resource:string):Block {
        if (!validClock(start) || !validClock(end) || start >= end)
            throw new Error(title + ' must start before it ends.');
        if (!Array.isArray(days) || new Set(days).size !== days.length ||
            !Array.from(days).every(day => Number.isInteger(day) && day >= 0 && day < weekdays.length))
            throw new Error('Choose valid weekdays for ' + title + '.');
        if (days.length && (start < open || end > close))
            throw new Error(title + ' must be within Fitness hours.');
        const result = { start, end, days:[...days] };
        for (const day of days) {
            const key = resource + '/' + day;
            const prior = busy.get(key) ?? [];
            if (prior.some(b => start < b.end && b.start < end))
                throw new Error(title + ' overlaps another booking on ' + weekdays[day] + '.');
            prior.push(result);
            busy.set(key, prior);
        }
        return result;
    }
    const assignment=settings.assignment;
    if(assignment!==undefined && (!Number.isInteger(assignment?.post) || assignment.post<1 ||
        !Number.isInteger(assignment.instructor) || staff[assignment.instructor]?.role!=='Instructor'))
        throw new Error('Choose a class post and instructor.');
    return {
        ...(assignment ? {assignment} : {}),
        sessions:Array.from(sessions, session => {
            const label = session?.label;
            if (typeof label !== 'string' || !label.trim() || label.length > 75 || /[\r\n]/.test(label))
                throw new Error('Enter a class name of up to 75 characters.');
            return { label:label.trim(), ...block(session, 'Class', 'studio') };
        }),
        training:Array.from(training, away => {
            const person = away?.person;
            if (!Number.isInteger(person) || !staff[person] ||
                (away.days?.length && staff[person].role !== 'Trainer'))
                throw new Error('Choose a trainer for the training block.');
            return { person, ...block(away, 'Training', String(person)) };
        }),
    };
}

const suffix = (i:number) => i ? String(i) : '';
function rows(value:Fitness, staff:Team, key:'sessions'|'training', labels:readonly string[]):string {
    const isClass = key === 'sessions';
    const name = isClass ? 'class' : 'training block';
    const prefix = isClass ? 'session' : 'away';
    const action = '<button class="kv-button kv-button_secondary" type="button" data-fitness="' + key + '"';
    return value[key].map((item:Session | Training,i:number) => {
        const id = suffix(i);
        const title = (isClass ? 'Class' : 'Training') + (i ? ' ' + (i+1) : '');
        const target = 'label' in item ? field('Class name', 'classLabel' + id, item.label) :
            select('Trainer', 'trainer' + id, staff.map((p,j) => j===item.person && p.role!=='Trainer' ? 'Choose a trainer' : p.name),
                item.person, j => staff[j].role === 'Trainer' || (!item.days.length && item.person===j));
        return '<div class="kv-actions" role="group" aria-label="' + title + '">' + target +
            field(title + ' start', prefix + 'Start' + id, item.start, 'time') +
            field(title + ' end', prefix + 'End' + id, item.end, 'time') +
            '<div class="kv-actions" role="group" aria-label="' + title + ' days">' +
            labels.map((day,j) => '<label class="kv-check"><input class="kv-input" type="checkbox" name="' + prefix +
                'Day' + id + '" value="' + j + '"' + (item.days.includes(j) ? ' checked' : '') + '>' + day + '</label>').join('') + '</div>' +
            action + ' data-remove="' + i + '">Remove ' + name + '</button></div>';
    }).join('') + action + (value[key].length >= limit ? ' disabled' : '') + '>Add ' + name + '</button>';
}

type Choices = {posts:string[]; days:string[]};
export function fitnessForm(value:Fitness, staff:Team, choices?:Choices):string {
    const fields=choices ? select('Class post','classPost',['Choose a post',...choices.posts],value.assignment?.post ?? 0) +
        select('Instructor','classTeacher',['Choose an instructor',...staff.map(p=>p.name)],
            (value.assignment?.instructor ?? -1)+1,i=>!i || staff[i-1].role==='Instructor') : '';
    const labels=choices?.days ?? weekdays;
    return form('fitness',
        '<p class="kv-small-muted">These times repeat weekly. Clear all days to turn off a class or training block.</p>' +
        fields + rows(value,staff,'sessions',labels) + rows(value,staff,'training',labels), 'Save Fitness schedule');
}

export function readFitness(data:FormData):Fitness {
    const number = (v:FormDataEntryValue|null) => typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN;
    const block = (key:string,id:string) => ({
        start:String(data.get(key + 'Start' + id) ?? ''), end:String(data.get(key + 'End' + id) ?? ''),
        days:data.getAll(key + 'Day' + id).map(number),
    });
    function* ids(prefix:string) {
        for(let i=0; data.has(prefix + 'Start' + suffix(i)); i++) yield suffix(i);
    }
    return {
        ...(data.has('classPost') ? {assignment:{post:number(data.get('classPost')), instructor:number(data.get('classTeacher'))-1}} : {}),
        sessions:Array.from(ids('session'), id=>({label:String(data.get('classLabel'+id) ?? ''), ...block('session',id)})),
        training:Array.from(ids('away'), id=>({person:number(data.get('trainer'+id)), ...block('away',id)})),
    };
}

export function editFitness(button:HTMLButtonElement, staff:Team, choices?:Choices):void {
    const form = button.form;
    const {fitness:key, remove} = button.dataset;
    if (!form || (key !== 'sessions' && key !== 'training')) return;
    const draft = readFitness(new FormData(form));
    if (remove !== undefined) draft[key].splice(Number(remove),1);
    else if (key === 'sessions') draft.sessions.push({start:'10:00',end:'11:00',label:'',days:[]});
    else draft.training.push({start:'09:00',end:'10:00',person:staff.findIndex(p => p.role==='Trainer'),days:[]});
    const focus = remove !== undefined ? 'button[data-fitness="' + key + '"]:not([data-remove])' :
        '[name="' + (key === 'sessions' ? 'classLabel' : 'trainer') + suffix(draft[key].length-1) + '"]';
    const parent = form.parentElement;
    form.outerHTML = fitnessForm(draft,staff,choices);
    parent?.querySelector<HTMLElement>(focus)?.focus();
}
