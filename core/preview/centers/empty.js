/**
 * An empty center, for trying "Set up Kvell" on Today (D95, SETUP-104): exactly what kvellRecords reads from an org
 * with no Kvell records at all (DATA-4). Written out rather than imported so the org loader, which
 * runs in plain Node, can use it too; a test keeps it equal to toCenterData({}).
 */
export function emptyExampleCenter() {
    return {
        center: { absenceReasons: [], openTime: null, closeTime: null, channels: [], defaultChannel: null, setupDone: [], specialDays: [] },
        words: {},
        ageGroups: [],
        rooms: [],
        teachers: [],
        usualBlocks: [],
        absences: [],
        covers: [],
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
