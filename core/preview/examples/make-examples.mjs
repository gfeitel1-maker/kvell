// Writes the preview's example spreadsheets for the import (docs/protocol/import.md), with Kvell's
// own workbook writer, so they are exactly what the template's shape allows. Every name is invented
// and every address uses the reserved .invalid domain. Run: node core/preview/examples/make-examples.mjs
/* global process, console */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWorkbook } from '../../screens/lwc/kvellSheets/kvellSheets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const t = (time) => ({ time });

// A small center loading for the first time: four age groups, six rooms, twelve teachers. Some rows
// are left as an admin might type them, so the review has problems to show and questions to ask:
// a room in two age groups, an age group Kvell doesn't know ("Threes"), a role written "Asst", an
// email that isn't one, and a typed "7:30" with no AM or PM in a sheet that writes them elsewhere.
const ageGroups = {
    name: 'Age groups',
    columns: [{ header: 'Age group', width: 18 }, { header: 'Children per teacher', width: 22 }, { header: 'Children per teacher at nap', width: 28 }],
    rows: [['Infants', 4, 4], ['Toddlers', 6, 12], ['Twos', '1:8', '1:16'], ['Pre-K', 12, 24]]
};
const rooms = {
    name: 'Rooms',
    columns: [{ header: 'Room', width: 18 }, { header: 'Age groups', width: 20 }, { header: 'Children', width: 10 }, { header: 'Nap starts', width: 12 }, { header: 'Nap ends', width: 12 }, { header: 'Order on screens', width: 16 }],
    rows: [
        ['Sunflower', 'Infants', 8, t('12:00'), t('14:00'), 1],
        ['Bluebell', 'Toddlers', 12, t('12:30'), t('14:30'), 2],
        ['Clover', 'Toddlers', 12, t('12:30'), t('14:30'), 3],
        ['Clover', 'Twos', 12, t('12:30'), t('14:30'), 3],
        ['Juniper', 'Twos', 16, t('12:30'), t('14:30'), 4],
        ['Maple', 'Threes', 20, t('13:00'), t('14:30'), 5],
        ['Willow', 'Pre-K', 24, t('13:00'), t('14:30'), 6]
    ]
};
const people = [
    ['Avery Brookfield', 'Lead', 'yes', 'Sunflower'],
    ['Blair Cedarline', 'Assistant', 'no', 'Sunflower'],
    ['Casey Dovetail', 'Lead', 'yes', 'Bluebell'],
    ['Dana Elmstead', 'Asst', 'no', 'Bluebell'],
    ['Eden Fernwood', 'Lead', 'yes', 'Clover'],
    ['Finley Glenmoor', 'Assistant', 'yes', 'Clover'],
    ['Gray Hollowell', 'Lead', 'yes', 'Juniper'],
    ['Harper Ivybank', 'Assistant', 'no', 'Juniper'],
    ['Indy Juniper', 'Lead', 'yes', 'Maple'],
    ['Jules Kestrel', 'Lead', 'yes', 'Willow'],
    ['Kai Larkspur', 'Assistant', 'no', 'Willow'],
    ['Lane Meadowell', 'Float', 'yes', '']
];
const email = (name) => `${name.toLowerCase().replace(' ', '.')}@example.invalid`;
const teachers = {
    name: 'Teachers',
    columns: [{ header: 'Name', width: 22 }, { header: 'Role', width: 12 }, { header: 'Qualified as lead', width: 18 }, { header: 'Email', width: 34 }, { header: 'Mobile', width: 14 }],
    rows: people.map(([name, role, qualified], i) => [name, role, qualified, i === 7 ? 'harper at example' : email(name), `555-01${String(i).padStart(2, '0')}`])
};
const week = {
    name: 'Usual week',
    columns: [{ header: 'Teacher', width: 22 }, { header: 'Days', width: 18 }, { header: 'What', width: 14 }, { header: 'Room', width: 14 }, { header: 'Starts', width: 10 }, { header: 'Ends', width: 10 }],
    // Both teachers of a room through the center's day, so most rooms are covered all day; Juniper's two
    // take their breaks while the room needs both, and Maple has one teacher for twenty, so the first
    // setup's "who is where" shows a normal center with two rooms short (D190).
    rows: people.flatMap(([name, , , room], i) => {
        const rows = room ? [[name, 'Mon-Fri', 'Room', room, i === 0 ? '7:30' : t('07:30'), i === 2 ? '5:30 PM' : t('17:30')]] : [[name, 'Monday to Friday', 'On shift', '', t('08:00'), t('17:00')]];
        if (room === 'Juniper') rows.push([name, 'Mon-Fri', 'Break', '', t(i % 2 ? '13:00' : '11:30'), t(i % 2 ? '13:30' : '12:00')]);
        return rows;
    })
};
const notes = { name: 'Notes', columns: [{ header: 'Notes for the office', width: 40 }], rows: [['Ask about the summer schedule in May.']] };

writeFileSync(join(here, 'maple-street-center.xlsx'), writeWorkbook([ageGroups, rooms, teachers, week, notes]));

// The same teachers as a .csv file, as a center might export them from another system.
const csv = [teachers.columns.map((c) => c.header), ...teachers.rows.slice(0, 6)].map((r) => r.map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\r\n');
writeFileSync(join(here, 'teachers.csv'), `${csv}\r\n`);
console.log('Wrote the example spreadsheets in', here);
process.exitCode = 0;
