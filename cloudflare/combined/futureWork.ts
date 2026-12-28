import { weekOf } from './calendar.ts';
export type Placement={name:string; assignment:string};

// Keep the season's original week numbers even when earlier days drop out.
export function futureWork(dates:readonly string[],today:string,placements:(day:number)=>Placement[]){
    const weeks=new Map<number,{day:number;date:string;entries:Placement[]}[]>();
    dates.forEach((date,day)=>{
        if(date<today)return;
        const entries=placements(day);
        if(!entries.length)return;
        const week=weekOf(day)+1;
        const days=weeks.get(week)??[];
        days.push({day,date,entries});
        weeks.set(week,days);
    });
    return Array.from(weeks,([week,days])=>({week,days}));
}
