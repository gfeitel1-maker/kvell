import type { StaffingCover } from 'kvell/types';
import { isDate } from '../../core/screens/lwc/kvellDateTime/kvellDateTime.ts';
import { localProfile } from './department.ts';
import { postPresence } from './staffPlan.ts';
import type { StaffingState, trackEngine } from './staffingState.ts';
import type { DepartmentStore } from './storage.ts';

type GroupPlacement = Readonly<Pick<StaffingCover,'person'|'target'|'date'>>;
type PostPlacement = Readonly<Omit<StaffingCover,'kind'>>;
type Engine = Parameters<typeof trackEngine>[0] & {camp_read(key:number,i:number,d:number):number};
// A delegate cannot read or replace a document through HTTP.
type Grant<Action> = {
    actor:string;
    allows(action:Action):Promise<boolean>;
    load:DepartmentStore['load'];
    // Fresh Rust instance seeded with this installation's jobs, hours and clearances.
    seed():Engine;
    // Recheck authorization and cross-department availability in the same
    // transaction as the revision comparison. Refuse stale or unavailable data.
    commitIfAvailable(action:Action,expected:number,value:StaffingState):Promise<boolean>;
};

const postDepartments=['front-desk','security','fitness','facilities'] as const;
export type GroupGrant = Grant<GroupPlacement> & {kind:'assign-group'};
export type PostGrant = Grant<PostPlacement> & {kind:'assign-post'; department:typeof postDepartments[number]};
export type AssignmentGrant = GroupGrant | PostGrant;

export function matchesDepartment(grant:AssignmentGrant,id:string) {
    return grant.kind==='assign-group' ? id==='camp' :
        grant.kind==='assign-post' && grant.department===id && postDepartments.includes(grant.department);
}

const time=(s:unknown):s is string=>typeof s==='string' && /^(?:[0-3]\d|4[0-7]):[0-5]\d$/.test(s);
const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));

function bind<K extends AssignmentGrant['kind'],T extends GroupPlacement>(grant:Grant<T> & {kind:K},action:T) {
    return {
        kind:grant.kind,action,
        allows:()=>grant.allows(action),
        commit:(expected:number,value:StaffingState)=>grant.commitIfAvailable(action,expected,value),
    };
}

export function assignmentFor(grant:AssignmentGrant,input:unknown) {
    if (!input || typeof input!=='object' || !('person' in input) || !('target' in input) || !('date' in input)) return;
    const {person,target,date}=input;
    if (typeof person!=='number' || !Number.isSafeInteger(person) || person<0 || person>=0xffffffff ||
        typeof target!=='number' || !Number.isSafeInteger(target) || target<1 || target>=0xffffffff ||
        typeof date!=='string' || !isDate(date)) return;
    if (grant.kind==='assign-group') {
        if (Object.keys(input).length!==3) return;
        return bind(grant,Object.freeze({person,target,date}));
    }
    if (Object.keys(input).length!==5 || !('start' in input) || !('end' in input)) return;
    const {start,end}=input;
    if (!time(start) || !time(end) || start>=end || minutes(end)-minutes(start)>=1440) return;
    return bind(grant,Object.freeze({person,target,date,start,end}));
}

export function placePost(engine:Engine,state:StaffingState,slot:number,action:PostPlacement) {
    const {person,target,start,end}=action;
    const {posts,overnight}=localProfile(state.department);
    if (!posts || !time(state.end) || (!overnight && state.end>'24:00') ||
        start<state.start || end>state.end) return 400;
    if (engine.camp_read(9,person,slot)!==0) return 409;
    if (posts.session && !state.fitness) return 409;
    const away=state.fitness ? state.fitness.training.filter(block=>block.days.includes(slot%5))
        .map(block=>({...block,label:'Training'})) : [posts.away];
    if (postPresence(person,action,...away).note) return 409;
    return engine.desk_shift(person,slot,target,minutes(start),minutes(end),minutes(state.start),minutes(state.end))===0 ? 0 : 409;
}
