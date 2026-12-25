/**
 * An empty center, for trying the first setup (D95, D190, SETUP-170): exactly what kvellRecords reads from an org
 * with no Kvell records at all (DATA-4). Written out rather than imported so the org loader, which
 * runs in plain Node, can use it too; a test keeps it equal to toCenterData({}).
 */
export function emptyExampleCenter() {
    return {
        center: { absenceReasons: [], openTime: null, closeTime: null, channels: [], defaultChannel: null, setupDone: [], draftsOff: false, tellRoom: false, payrollHours: false, payPeriod: 'weekly', payPeriodFrom: null, breaksInTotals: false, cycleWeeks: 1, weekMarks: [], noticeHours: null, formWords: null, noteRoomOut: false, centerContact: null, tellTeacher: false, teachersEmail: false, formOff: false, specialDays: [], lastIdNumber: null },
        words: {},
        ownWords: {},
        ageGroups: [],
        rooms: [],
        teachers: [],
        usualBlocks: [],
        absences: [],
        covers: [],
        dayChanges: [],
        meetings: [],
        programs: [],
        programDays: [],
        overrides: [],
        requests: [],
        messages: [],
        messageTemplates: [],
        calendarEvents: [],
        links: { roomAgeGroups: [], specialDayRooms: [] }
    };
}
