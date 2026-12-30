import {departmentAccess,type Access,type Administration} from './organization.ts';
import {publicSchedule,type Schedule} from './scheduleView.ts';

type Directory=Pick<Administration,'departments'|'people'>;
type Store=Administration['store'];
export const canReadSchedule=(level:Access)=>level==='edit'||level==='view';
export const canAssign=(level:Access)=>level==='edit'||level==='assign';

export function supervision(directory:Directory,store:Store,person:string){
    return {
        async assign(department:string,expectedRevision:number,commit:(revision:number)=>Promise<boolean>){
            const snapshot=await store.load();
            if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||snapshot.revision!==expectedRevision)return 409;
            if(!canAssign(await departmentAccess(directory,{...store,load:async()=>snapshot},person,department)))return 403;
            return await commit(expectedRevision)===true ? 200 : 409;
        },
        async schedules(date:string,read:(department:string)=>Promise<Schedule|null>){
            const snapshot=await store.load();
            const {revision}=snapshot;
            if(!Number.isSafeInteger(revision)||revision<0)return null;
            const grants={...store,load:async()=>snapshot};
            const schedules:{department:string;schedule:Schedule}[]=[];
            for(const department of directory.departments){
                if(!canReadSchedule(await departmentAccess(directory,grants,person,department)))continue;
                const schedule=await read(department);
                if(!schedule || schedule.date!==date)return null;
                schedules.push({department,schedule:publicSchedule(schedule)});
            }
            return (await store.load()).revision===revision ? {revision,schedules} : null;
        }
    };
}
