import { isDate } from '../../core/screens/lwc/kvellDateTime/kvellDateTime.ts';
export type Schedule = {heading:string;date:string;rows:{label:string;names:string[]}[]};
export type ScheduleGrant = {
    kind:'view-schedule';
    department:string;
    schedule():Promise<Schedule>;
    load?:never;
    commit?:never;
};

export function publicSchedule({heading,date,rows}:Schedule):Schedule {
    if(!isDate(date))throw new Error('Invalid schedule date');
    const text=(value:string)=>{
        if(typeof value!=='string') throw new Error('Invalid schedule');
        return value;
    };
    return {heading:text(heading),date:text(date),rows:rows.map(({label,names})=>({label:text(label),names:names.map(text)}))};
}
