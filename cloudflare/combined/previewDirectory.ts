import {savePositions,type Administration,type Entry} from './organization.ts';
import {editions} from './editions.ts';

export function previewDirectory(){
    let revision=0;
    let entries:Entry[]=[
        {person:'p1',department:'camp',positions:['Director'],access:'edit'},
        {person:'p1',department:'eclc',positions:[],access:'view'},
        {person:'p2',department:'fitness',positions:['Trainer','Instructor'],access:'assign'}
    ];
    const admin:Administration={
        actor:'preview',departments:['eclc',...editions.keys()],
        people:[{id:'p1',name:'Robin West'},{id:'p2',name:'Ari Lane'},{id:'p3',name:'Jo Park'}],
        store:{
            async load(){return {revision,entries};},
            async commit(expected,next){
                if(expected!==revision)return false;
                entries=next;
                revision++;
                return true;
            }
        }
    };
    return async (body?:string)=>body===undefined
        ? Response.json({revision,entries,people:admin.people,departments:admin.departments})
        : savePositions(admin,{revision,entries},body);
}
