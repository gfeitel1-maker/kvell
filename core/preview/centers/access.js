/**
 * A center whose access Kvell keeps itself (docs/engineering/access-door.md), for the People and access screen: Maple Community
 * Center, with two divisions and five departments, someone in charge of most of them, two super admins, requests waiting and an access
 * record. Built around the moment it is given, as the other examples are around their day. Never offered in the picker, and left out of
 * the trial: ?center=access opens it as Morgan, a super admin also let in to Camp; ?center=access-<name> as anyone else in it, such as
 * access-casey (in charge of Camp) and access-dana (a super admin who opens no department). ?center=access-named is the same with Riley named a
 * super admin from the account since, which nobody has said they have seen; access-named-riley opens it as Riley. Every name is invented.
 */
import { smallExampleCenter } from './small.js';
import { splitExampleCenter } from './split.js';
import { emptyExampleCenter } from './empty.js';
import { withOwnIds } from './locations.js';

const KEY = /^access(-named)?(?:-([a-z]+))?$/;
const ZONE = 'America/New_York';
const HOUR = 3600000;
const DAY = 24 * HOUR;

const USERS = {
    alex: 'Alex Example', casey: 'Casey Example', chris: 'Chris Example', dana: 'Dana Example', jordan: 'Jordan Example', lee: 'Lee Example',
    morgan: 'Morgan Example', quinn: 'Quinn Example', quinn2: 'Quinn Example', riley: 'Riley Example', robin: 'Robin Example', sam: 'Sam Example'
};
// Two people of one name, told apart by their emails as a door gives them.
const EMAILS = { quinn: 'quinn@example.invalid', quinn2: 'q.example@example.invalid' };

/** Who a key opens this center as, or null when it names another center or nobody here. */
export function accessPerson(key) {
    const found = KEY.exec(key ?? '');
    const id = found ? found[2] ?? 'morgan' : null;
    return id && Object.hasOwn(USERS, id) ? id : null;
}

/** A department with a room and nobody yet. */
function newDepartment(id, name) {
    const empty = emptyExampleCenter();
    return {
        ...empty,
        center: { ...empty.center, name, openTime: '08:00', closeTime: '17:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: ZONE },
        ageGroups: [{ id: `${id}-ag`, name: 'Mixed ages', childrenPerTeacher: 8 }],
        rooms: [{ id: `${id}-room`, name: 'Main room', displayOrder: 1, active: true, childCount: 6, ageGroupIds: [`${id}-ag`] }]
    };
}

/** { data (the departments, as exampleLocations gives them), access (the access records), users, emails }, `day` the day shown, `now` the moment (ms) and `key` which of the two it is. */
export function accessCenter(day, now, key = 'access') {
    const isNamed = Boolean(KEY.exec(key)?.[1]);
    const ago = (ms) => new Date(now - ms).toISOString();
    const date = (days) => new Date(now + days * DAY).toLocaleDateString('en-CA', { timeZone: ZONE });
    const named = (data, name) => ({ ...data, center: { ...data.center, name, timeZone: ZONE } });
    const hold = (User, days = -90) => ({ User, From: date(days), To: null });
    const asked = (What, request, hours) => ({ At: ago(hours * HOUR), By: request.AskedBy, What, ...request, AskedAt: ago(hours * HOUR) });
    const riley = { Want: 'hold', Position: 'after-lead', User: 'riley', SameAs: null, From: date(14), To: null, AskedBy: 'sam' };
    const jordan = { Want: 'letIn', Part: 'camp', User: 'jordan', From: date(1), To: null, AskedBy: 'casey' };
    const dana = { Want: 'letIn', Part: 'fitness', User: 'dana', From: date(1), To: null, AskedBy: 'alex' };
    const waiting = (Id, request, hours) => ({ Id, ...request, AskedAt: ago(hours * HOUR) });
    const decided = (What, By, days, request) => ({ At: ago(days * DAY), By, What, ...request, AskedAt: ago(days * DAY + HOUR) });
    return {
        users: { ...USERS }, // each its own: taking a name out takes it out of these
        emails: { ...EMAILS },
        data: [
            { id: 'early', data: named(withOwnIds(smallExampleCenter(day), 'early'), 'Early childhood') },
            { id: 'after', data: newDepartment('after', 'After school') },
            { id: 'camp', data: named(withOwnIds(splitExampleCenter(day), 'camp'), 'Camp') },
            { id: 'fitness', data: newDepartment('fitness', 'Fitness') },
            { id: 'seniors', data: newDepartment('seniors', 'Seniors') }
        ],
        access: {
            zone: ZONE,
            parts: [
                { Id: 'maple', Under: null, Name: 'Maple Community Center' },
                { Id: 'children', Under: 'maple', Name: 'Children and youth' },
                { Id: 'early', Under: 'children' },
                { Id: 'after', Under: 'children' },
                { Id: 'camp', Under: 'children' },
                { Id: 'adults', Under: 'maple', Name: 'Adults and community' },
                { Id: 'fitness', Under: 'adults' },
                { Id: 'seniors', Under: 'adults' }
            ],
            users: [
                ...['alex', 'casey', 'jordan', 'lee', 'robin', 'sam'].map((id) => ({ Id: id, Person: id })),
                ...['dana', 'morgan', ...(isNamed ? ['riley'] : [])].map((id) => ({ Id: id, Person: id, Super: true })),
                ...['chris', 'gone'].map((id) => ({ Id: id, Person: id, Removed: true }))
            ],
            positions: [
                { Id: 'maple-lead', Part: 'maple', Title: 'Executive Director', Holders: [hold('alex')] },
                { Id: 'children-lead', Part: 'children', Title: 'Sr. Director', Holders: [hold('sam')] },
                { Id: 'early-lead', Part: 'early', Title: 'Department admin', Holders: [hold('jordan'), hold('lee')] },
                { Id: 'after-lead', Part: 'after', Title: 'Department admin', Holders: [] },
                { Id: 'camp-lead', Part: 'camp', Title: 'Department admin', Holders: [hold('casey')] },
                { Id: 'adults-lead', Part: 'adults', Title: 'Sr. Director', Holders: [] },
                { Id: 'fitness-lead', Part: 'fitness', Title: 'Department admin', Holders: [hold('robin')] },
                { Id: 'seniors-lead', Part: 'seniors', Title: 'Department admin', Holders: [] }
            ],
            letIns: [
                { Id: 'in-jordan', User: 'jordan', Part: 'after', From: date(-30), To: date(190) },
                { Id: 'in-morgan', User: 'morgan', Part: 'camp', From: date(-30), To: null }
            ],
            requests: [waiting('ask-riley', riley, 2), waiting('ask-jordan', jordan, 5), waiting('ask-dana', dana, 23)],
            record: [
                decided('approved', 'dana', 40, { Want: 'super', User: 'morgan', SameAs: null, AskedBy: 'dana', Alone: true, NewPerson: true }),
                decided('approved', 'dana', 30, { Want: 'letIn', Part: 'after', User: 'jordan', From: date(-30), To: date(190), AskedBy: 'sam' }),
                { At: ago(14 * DAY), By: 'dana', What: 'removed', User: 'chris', Holders: [{ Position: 'seniors-lead', User: 'chris', From: date(-60), To: null }] },
                decided('refused', 'morgan', 7, { Want: 'hold', Position: 'camp-lead', User: 'gone', From: date(-7), To: null, AskedBy: 'sam' }),
                ...(isNamed ? [{ At: ago(5 * DAY), What: 'triedToName', Account: 'cloudflare' }] : []),
                asked('asked', dana, 23), asked('asked', jordan, 5), asked('asked', riley, 2),
                ...(isNamed ? [{ At: ago(HOUR), What: 'named', User: 'riley', Account: 'cloudflare', WayBack: true, NewPerson: true }] : [])
            ]
        }
    };
}
