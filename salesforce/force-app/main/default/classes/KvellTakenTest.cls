/**
 * When a job takes someone, as it is kept (KvellTaken; docs/engineering/access-taken.md): what is read and what isn't, opened out day by
 * day, put together, and carried from one time zone to another. The doors' shared cases play the same through a load and a change
 * (KvellAccessDoorCasesTest, cases 346 on); here is what they can't reach one by one. It saves nothing.
 *
 * An older version of Kvell put back leaves these tests in the org, so they ask KvellTaken alone.
 */
@IsTest
private class KvellTakenTest {
    private static final String NONE = '[[],[],[],[],[],[],[]]';
    private static final String NEW_YORK = 'America/New_York';
    private static final String LOS_ANGELES = 'America/Los_Angeles';

    private static String times(String startAt, String endAt) {
        return '[{"start":"' + startAt + '","end":"' + endAt + '"}]';
    }

    /** Monday to Friday from one time to another. */
    private static String week(String startAt, String endAt) {
        String day = times(startAt, endAt);
        return '[' + String.join(new List<String>{ day, day, day, day, day, '[]', '[]' }, ',') + ']';
    }

    private static String stretch(String firstDay, String lastDay, String weeks) {
        return '{"from":"' + firstDay + '","to":' + (lastDay == null ? 'null' : '"' + lastDay + '"') + ',"weeks":[' + weeks + ']}';
    }

    private static String form(String stretches, String days) {
        return '{"version":1,"stretches":[' + stretches + '],"days":[' + days + ']}';
    }

    private static String single(String day, String times) {
        return '{"date":"' + day + '","times":' + times + '}';
    }

    /** The stretches of one day, as "09:00-12:00 13:00-15:00". */
    private static String timesAt(KvellTaken.Kept kept, String day) {
        return said(kept.timesOn(KvellTaken.dayOf(day)));
    }

    private static String said(List<Integer> stretches) {
        List<String> found = new List<String>();
        if (stretches != null) for (Integer one : stretches) found.add(KvellTaken.startOf(one) + '-' + KvellTaken.endOf(one));
        return String.join(found, ' ');
    }

    // DATA-76
    @IsTest
    static void whatTheRulesWriteIsReadAndWrittenAgainToTheLetter() {
        String text = form(
            stretch('2026-12-01', '2027-01-31', week('09:00', '12:00')) + ',' + stretch('2027-02-01', null, week('08:00', '24:00') + ',' + NONE),
            single('2026-12-24', '[]') + ',' + single('2027-02-02', '[{"start":"07:00","end":"08:00"},{"start":"09:15","end":"10:00"}]')
        );
        KvellTaken.Kept kept = KvellTaken.read(text);
        Assert.areEqual(text, kept.toText(), 'as it was');
        Assert.isTrue(kept.isCurrent(), 'this version of the rules made it');
        Assert.isFalse(KvellTaken.read(text.replace('"version":1', '"version":2')).isCurrent(), 'another version did');
        Assert.areEqual('09:00-12:00', timesAt(kept, '2026-12-23'), 'a usual Wednesday');
        Assert.areEqual('', timesAt(kept, '2026-12-24'), 'a day that differs');
        Assert.areEqual('', timesAt(kept, '2026-11-30'), 'before anything kept');
        Assert.areEqual('08:00-24:00', timesAt(kept, '2027-02-01'), 'the first of two weeks');
        Assert.areEqual('07:00-08:00 09:15-10:00', timesAt(kept, '2027-02-02'), 'another day that differs');
        Assert.areEqual('', timesAt(kept, '2027-02-08'), 'the second of two weeks');
        Assert.areEqual('08:00-24:00', timesAt(kept, '2027-02-15'), 'and the first again');
        // What it doesn't know is left out, never kept.
        Assert.areEqual(text, KvellTaken.read(text.replace('"days":[', '"why":"a visit","days":[')).toText(), 'nothing else it says');
    }

    // DATA-76
    @IsTest
    static void anythingElseIsNotReadAtAll() {
        String usual = week('09:00', '12:00');
        String open = stretch('2026-12-01', null, usual);
        List<String> torn = new List<String>{
            null, '', '09:00 to 12:00', '[]', '{}', 'null',
            form(open, '').replace('"version":1', '"version":"1"'),
            form('', ''), // no stretch at all
            form(stretch('2026-12-01', '2026-12-31', usual), ''), // it ends
            form(open + ',' + stretch('2027-01-01', null, usual), ''), // one goes on under the next
            form(stretch('2026-12-01', '2026-12-31', usual) + ',' + stretch('2027-01-02', null, usual), ''), // a day between them
            form(stretch('2026-12-01', '2026-11-30', usual) + ',' + stretch('2026-12-01', null, usual), ''), // over before it begins
            form(stretch('2026-02-30', null, usual), ''), // no such day
            form(stretch('2026-12-01', null, ''), ''), // no week
            form(stretch('2026-12-01', null, '[[],[],[]]'), ''), // a week of three days
            form(stretch('2026-12-01', null, String.join(new List<String>{ NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE, NONE }, ',')), ''), // nine weeks
            form(stretch('2026-12-01', null, week('12:00', '09:00')), ''), // backwards
            form(stretch('2026-12-01', null, week('9:00', '12:00')), ''), // no time of ours
            form(stretch('2026-12-01', null, week('09:00', '24:05')), ''), // past midnight
            form(open, single('2026-12-24', '[{"start":"09:00","end":"10:00"},{"start":"10:00","end":"11:00"}]')), // two that meet
            form(open, single('2026-11-30', '[]')), // before the first
            form(open, single('2026-12-24', '[]') + ',' + single('2026-12-24', '[]')), // a day twice
            form(open, single('2026-12-24', '"none"'))
        };
        for (Integer i = 0; i < torn.size(); i++) Assert.isNull(KvellTaken.read(torn[i]), 'torn ' + i + ' was read: ' + torn[i]);
        Assert.isNull(KvellTaken.made('a word'), 'nor what a browser sends that is no form');
        Assert.isNotNull(KvellTaken.made(JSON.deserializeUntyped(form(open, ''))), 'what it sends that is one is read');
    }

    // DATA-76
    @IsTest
    static void whatIsTooLongIsNotKept() {
        List<String> days = new List<String>();
        String many = '[{"start":"01:00","end":"02:00"},{"start":"03:00","end":"04:00"},{"start":"05:00","end":"06:00"},{"start":"07:00","end":"08:00"}]';
        for (Integer i = 0; i < 700; i++) days.add(single(String.valueOf(Date.newInstance(2026, 12, 1).addDays(i)), many));
        String text = form(stretch('2026-12-01', null, NONE), String.join(days, ','));
        Assert.isTrue(text.length() > KvellTaken.LONGEST, 'it is too long: ' + text.length());
        Assert.isNull(KvellTaken.read(text), 'so it isn\'t read');
        Assert.isNull(KvellTaken.made(JSON.deserializeUntyped(text)), 'nor taken from a browser');
        // Two that fit, too long together: the new alone.
        String early = form(stretch('2026-12-01', null, NONE), String.join(slice(days, 0, 350), ','));
        String late = form(stretch('2027-11-16', null, week('09:00', '10:00')), String.join(slice(days, 350, 700), ','));
        Assert.areEqual(late, KvellTaken.putOn(KvellTaken.read(early), KvellTaken.read(late)).toText(), 'the new alone');
    }

    private static List<String> slice(List<String> all, Integer first, Integer until) {
        List<String> found = new List<String>();
        for (Integer i = first; i < until; i++) found.add(all[i]);
        return found;
    }

    // DATA-76 DATA-78
    @IsTest
    static void whatWasKeptStandsUntilTheDayTheNewBegins() {
        KvellTaken.Kept had = KvellTaken.read(form(stretch('2026-12-01', null, week('09:00', '12:00')), single('2026-12-10', '[]') + ',' + single('2027-01-05', '[]')));
        KvellTaken.Kept other = KvellTaken.putOn(had, KvellTaken.read(form(stretch('2026-12-23', null, week('13:00', '15:00')), '')));
        Assert.areEqual(
            form(stretch('2026-12-01', '2026-12-22', week('09:00', '12:00')) + ',' + stretch('2026-12-23', null, week('13:00', '15:00')), single('2026-12-10', '[]')),
            other.toText(), 'until the day before, and the new from there'
        );
        KvellTaken.Kept same = KvellTaken.putOn(had, KvellTaken.read(form(stretch('2026-12-23', null, week('09:00', '12:00')), single('2027-01-05', '[]'))));
        Assert.areEqual(had.toText(), same.toText(), 'one that goes on as it did is one with it');
        Assert.areEqual('', runs(had, same), 'and says the same');
        String fresh = form(stretch('2026-12-01', null, week('13:00', '15:00')), '');
        Assert.areEqual(fresh, KvellTaken.putOn(had, KvellTaken.read(fresh)).toText(), 'from the first day, the new alone');
        Assert.areEqual(fresh, KvellTaken.putOn(null, KvellTaken.read(fresh)).toText(), 'and so where nothing was kept');
    }

    // DATA-78: Salesforce keeps a year and a little of days gone by.
    @IsTest
    static void whatIsOlderThanADayGoesAndTheRestSaysTheSame() {
        KvellTaken.Kept whole = KvellTaken.read(form(
            stretch('2025-01-01', '2025-06-30', week('07:00', '08:00')) + ',' + stretch('2025-07-01', null, week('09:00', '12:00') + ',' + NONE + ',' + week('13:00', '15:00')),
            single('2025-11-12', '[]') + ',' + single('2025-11-20', '[]')
        ));
        Integer day = KvellTaken.dayOf('2025-11-15'); // a Saturday, in the middle of its weeks
        KvellTaken.Kept rest = whole.since(day);
        Assert.areEqual(day, rest.firstDay(), 'from that day');
        Assert.isFalse(rest.toText().contains('2025-11-12') || rest.toText().contains('07:00'), 'nothing of before: ' + rest.toText());
        for (Integer i = 0; i < 60; i++) Assert.areEqual(said(whole.timesOn(day + i)), said(rest.timesOn(day + i)), KvellTaken.dayText(day + i));
        Assert.areEqual(rest.toText(), KvellTaken.read(rest.toText()).toText(), 'and it is a form as any is');
        Assert.areEqual(whole.toText(), whole.since(KvellTaken.dayOf('2024-12-31')).toText(), 'one that begins later is as it was');
    }

    /** The days two forms don't say the same of, as "2026-12-23 on, 2027-01-05 to 2027-01-05". */
    private static String runs(KvellTaken.Kept one, KvellTaken.Kept other) {
        List<String> found = new List<String>();
        for (List<Integer> run : KvellTaken.differing(one, other)) found.add(KvellTaken.dayText(run[0]) + (run[1] == null ? ' on' : ' to ' + KvellTaken.dayText(run[1])));
        return String.join(found, ', ');
    }

    // DATA-79
    @IsTest
    static void onlyTheDaysTwoFormsDifferOnAreFound() {
        KvellTaken.Kept usual = KvellTaken.read(form(stretch('2026-12-01', null, week('09:00', '12:00')), single('2027-01-05', '[]')));
        Assert.areEqual('', runs(usual, usual), 'none in itself');
        Assert.areEqual('', runs(null, null), 'nor in nothing');
        KvellTaken.Kept nextYear = KvellTaken.read(form(stretch('2026-12-01', '2027-08-29', week('09:00', '12:00')) + ',' + stretch('2027-08-30', null, week('08:00', '12:00')), single('2027-01-05', '[]')));
        Assert.areEqual('2027-08-30 on', runs(usual, nextYear), 'from the day another usual week begins');
        Assert.areEqual('2027-08-30 on', runs(nextYear, usual), 'whichever is first');
        KvellTaken.Kept twice = KvellTaken.read(form(stretch('2026-12-01', null, week('09:00', '12:00') + ',' + week('09:00', '12:00')), single('2027-01-05', '[]')));
        Assert.areEqual('', runs(usual, twice), 'two weeks alike are one');
        KvellTaken.Kept second = KvellTaken.read(form(stretch('2026-12-01', null, week('09:00', '12:00') + ',' + NONE), single('2027-01-12', '[]')));
        Assert.areEqual('2026-12-01 on, 2027-01-12 to 2027-01-12', runs(usual, second), 'every other week, and a day that differs; January 5, in a week without any, is none in both');
        KvellTaken.Kept later = KvellTaken.read(form(stretch('2026-12-23', null, week('09:00', '12:00')), single('2027-01-05', '[]')));
        Assert.areEqual('2026-12-01 to 2026-12-22', runs(usual, later), 'before the other says anything');
        Assert.areEqual('2027-02-01 on', runs(null, KvellTaken.read(form(stretch('2026-12-01', '2027-01-31', NONE) + ',' + stretch('2027-02-01', null, week('09:00', '10:00')), single('2026-12-24', '[]')))), 'beside nothing: where there is any time');
    }

    // DATA-75
    @IsTest
    static void howManyStretchesALoadCanTellIsNeverFewerThanItDoes() {
        Assert.areEqual(70, KvellTaken.read(form(stretch('2026-12-01', null, week('09:00', '12:00')), '')).mostInALoad(), 'five in a week, and 14 weeks');
        Assert.areEqual(70, KvellTaken.read(form(stretch('2026-12-01', '2027-08-29', week('09:00', '12:00') + ',' + NONE) + ',' + stretch('2027-08-30', null, week('08:00', '12:00')), '')).mostInALoad(), 'the fullest weeks, not all of them');
        String two = '[{"start":"07:00","end":"08:00"},{"start":"09:15","end":"10:00"}]';
        // The first three are within nine weeks and the first two within 32 days; the last is by itself.
        String days = String.join(new List<String>{ single('2026-12-02', two), single('2026-12-24', two), single('2027-02-02', two), single('2027-09-01', two) }, ',');
        Assert.areEqual(10, KvellTaken.read(form(stretch('2026-12-01', null, NONE), days)).mostInALoad(), 'the days that differ where most are close together');
        Assert.areEqual(0, KvellTaken.read(form(stretch('2026-12-01', null, NONE), single('2026-12-24', '[]'))).mostInALoad(), 'none of none');
    }

    // DATA-79
    @IsTest
    static void twoZonesWithTheSameClocksAreToldApartOnlyWhereTheirClocksChange() {
        Integer december = KvellTaken.dayOf('2026-12-23') / 28;
        Assert.isNull(KvellTaken.toldApart(december, 'America/Detroit', NEW_YORK, NEW_YORK), 'the same all winter');
        Assert.isNull(KvellTaken.toldApart(december, 'America/Detroit', NEW_YORK, LOS_ANGELES), 'from another zone too');
        List<Integer> spring = KvellTaken.toldApart(KvellTaken.dayOf('2027-03-14') / 28, 'America/Detroit', NEW_YORK, NEW_YORK);
        Assert.isNotNull(spring, 'an hour is skipped on March 14');
        Assert.isTrue(spring[0] <= KvellTaken.dayOf('2027-03-14') && KvellTaken.dayOf('2027-03-14') <= spring[1], 'so that day is compared: ' + spring);
        Assert.isTrue(spring[1] - spring[0] < 10, 'and few beside it: ' + spring);
        Assert.areEqual(new List<Integer>{ december * 28, december * 28 + 27 }, KvellTaken.toldApart(december, 'America/Chicago', NEW_YORK, NEW_YORK), 'an hour apart, every day');
    }

    // DATA-75
    @IsTest
    static void onlyClocksThatEverShowAnotherTimeDiffer() {
        Integer day = KvellTaken.dayOf('2025-11-15');
        Integer startedAt = Limits.getCpuTime();
        Assert.isFalse(KvellTaken.clocksDiffer(NEW_YORK, 'America/Detroit', day), 'two names, one time');
        Integer used = Limits.getCpuTime() - startedAt;
        Assert.isTrue(used < 1000, 'the longest there is to compare took ' + used + ' ms');
        Assert.isFalse(KvellTaken.clocksDiffer('America/Detroit', NEW_YORK, day), 'whichever is first');
        Assert.isFalse(KvellTaken.clocksDiffer(NEW_YORK, NEW_YORK, day), 'one zone');
        Assert.isTrue(KvellTaken.clocksDiffer(NEW_YORK, 'America/Chicago', day), 'an hour apart');
        Assert.isTrue(KvellTaken.clocksDiffer('America/Denver', 'America/Phoenix', day), 'the same in winter alone');
        Assert.isTrue(KvellTaken.clocksDiffer('America/Havana', NEW_YORK, day), 'changed the same night, two hours apart');
    }

    // DATA-75
    @IsTest
    static void stretchesThatMeetAreOneList() {
        List<Integer> all = new List<Integer>{ KvellTaken.asOne(780, 900), KvellTaken.asOne(540, 720), KvellTaken.asOne(720, 750), KvellTaken.asOne(550, 560), KvellTaken.asOne(890, 1440) };
        Assert.areEqual('09:00-12:30 13:00-24:00', said(KvellTaken.merged(all)), 'in order, joined where they meet');
        Assert.areEqual('', said(KvellTaken.merged(new List<Integer>())), 'none of none');
    }

    private static String across(String day, Integer startAt, Integer endAt, String there, String here) {
        Map<Integer, List<Integer>> found = new Map<Integer, List<Integer>>();
        KvellTaken.addAcross(found, KvellTaken.dayOf(day), startAt, endAt, there, here);
        List<Integer> days = new List<Integer>(found.keySet());
        days.sort();
        List<String> all = new List<String>();
        for (Integer one : days) all.add(KvellTaken.dayText(one) + ' ' + said(found.get(one)));
        return String.join(all, ', ');
    }

    // DATA-75
    @IsTest
    static void aTimeInAnotherZoneIsToldInThisOne() {
        Assert.areEqual('2026-12-23 12:00-15:00', across('2026-12-23', 540, 720, LOS_ANGELES, NEW_YORK), 'three hours on');
        Assert.areEqual('2026-12-23 22:00-24:00, 2026-12-24 00:00-02:00', across('2026-12-23', 1140, 1380, LOS_ANGELES, NEW_YORK), 'over midnight there');
        // Time out with one of its times runs from midnight, or to it, of the location told.
        Assert.areEqual('2026-12-23 00:00-15:00', across('2026-12-23', null, 720, LOS_ANGELES, NEW_YORK), 'without a start');
        Assert.areEqual('2026-12-23 12:00-24:00', across('2026-12-23', 540, null, LOS_ANGELES, NEW_YORK), 'without an end');
        // Phoenix keeps one time all year: the clocks of the other change on March 14 and November 7, 2027, at 2 in the morning.
        Assert.areEqual('2027-03-13 11:00-12:00', across('2027-03-13', 540, 600, 'America/Phoenix', NEW_YORK), 'the day before');
        Assert.areEqual('2027-03-14 01:00-03:00', across('2027-03-13', 1380, 1440, 'America/Phoenix', NEW_YORK), 'the hour they skip: the time they show then');
        Assert.areEqual('2027-03-14 03:00-04:00', across('2027-03-14', 0, 60, 'America/Phoenix', NEW_YORK), 'and the hour after it');
        Assert.areEqual('2027-03-14 12:00-13:00', across('2027-03-14', 540, 600, 'America/Phoenix', NEW_YORK), 'the day itself');
        Assert.areEqual('2027-11-08 11:00-12:00', across('2027-11-08', 540, 600, 'America/Phoenix', NEW_YORK), 'and back');
    }

    // DATA-75
    @IsTest
    static void aDayAndAZoneAreTakenOnlyAsTheyAreWritten() {
        Assert.areEqual(20810, KvellTaken.dayOf('2026-12-23'), 'counted from January 1, 1970');
        Assert.areEqual('2026-12-23', KvellTaken.dayText(20810), 'and back');
        for (Object odd : new List<Object>{ null, '', '2026-12-3', '2026-13-01', '2027-02-29', '2026-12-23T10:00', 5 }) Assert.isNull(KvellTaken.dayOf(odd), 'no day: ' + odd);
        Assert.areEqual(2, KvellTaken.daysIn('From 2026-12-23 to 2026-12-24, not 2026-02-30').size(), 'the days in a text');
        Assert.areEqual(NEW_YORK, KvellTaken.zoneIn(NEW_YORK), 'a zone Salesforce knows');
        for (String odd : new List<String>{ null, '', 'New York', 'America/Nowhere' }) Assert.isNull(KvellTaken.zoneIn(odd), 'no zone: ' + odd);
    }
}
