/**
 * When one of a person's jobs takes them, as it is kept (docs/engineering/access-taken.md): worked out by the rules in a browser
 * (`takenFrom`, R63), read here whole or not at all, opened out day by day, and put together from what was kept and what was worked
 * out again. The doors in Rust and JavaScript do the same (core/engine/door/src/taken.rs, core/door/takenTimes.ts), held to it by the
 * shared cases. Nothing here plans anything, asks Salesforce anything or knows whose times they are.
 *
 * A day is counted from January 1, 1970, and a time in minutes from its midnight, up to 1440. A stretch of a day is one whole number,
 * its start times 10,000 and its end, so that sorting them puts them in order.
 */
public class KvellTaken {
    /** The version of the rules' answers a kept form must carry (`TAKEN_VERSION` in core/engine/rules; metadata.test.js holds them together). */
    public static final Integer RULES_VERSION = 1;
    /** The longest a kept form may be, as JSON. */
    public static final Integer LONGEST = 100000;
    public static final Integer WHOLE_DAY = 1440;

    private static final Integer MOST_WEEKS = 8; // R45: the longest cycle
    private static final Integer WEEK = 7 * 1440; // in minutes
    private static final Integer WEEKS_COMPARED = 627; // twelve years, in which a date falls on every day of the week
    private static final Integer APART = 10000;
    private static final Date FIRST_DAY = Date.newInstance(1970, 1, 1);
    private static final Pattern A_DAY = Pattern.compile('\\d{4}-\\d{2}-\\d{2}');
    private static final Pattern A_TIME = Pattern.compile('\\d{2}:[0-5]\\d');

    // Asked of the same few again and again; what they answer never changes.
    private static Map<String, Integer> dayNumbers = new Map<String, Integer>();
    private static Map<Integer, String> dayTexts = new Map<Integer, String>();
    private static Map<String, Integer> minutes = new Map<String, Integer>();
    private static Map<String, Integer> shifts = new Map<String, Integer>();
    private static Map<String, List<Integer>> unlike = new Map<String, List<Integer>>();
    private static Map<String, Boolean> pairs = new Map<String, Boolean>();
    private static Map<Integer, String> timeTexts = new Map<Integer, String>();

    // ---------- days and times ----------

    /** A real date written "YYYY-MM-DD", as a number; null for anything else. */
    public static Integer dayOf(Object value) {
        if (!(value instanceof String)) return null;
        String text = (String) value;
        if (!dayNumbers.containsKey(text)) {
            Integer found = null;
            if (A_DAY.matcher(text).matches()) {
                Integer year = Integer.valueOf(text.substring(0, 4));
                Integer month = Integer.valueOf(text.substring(5, 7));
                Integer day = Integer.valueOf(text.substring(8, 10));
                if (year > 0 && month > 0 && month < 13 && day > 0 && day <= Date.daysInMonth(year, month)) found = dayOn(Date.newInstance(year, month, day));
            }
            dayNumbers.put(text, found);
        }
        return dayNumbers.get(text);
    }

    public static Integer dayOn(Date day) {
        return day == null ? null : FIRST_DAY.daysBetween(day);
    }

    public static Date dateOf(Integer day) {
        return FIRST_DAY.addDays(day);
    }

    public static String dayText(Integer day) {
        if (!dayTexts.containsKey(day)) dayTexts.put(day, String.valueOf(dateOf(day)).left(10));
        return dayTexts.get(day);
    }

    /** Every real date in this text: what a change says it is about. */
    public static List<Integer> daysIn(String text) {
        List<Integer> found = new List<Integer>();
        Matcher dates = A_DAY.matcher(text);
        while (dates.find()) {
            Integer day = dayOf(dates.group());
            if (day != null) found.add(day);
        }
        return found;
    }

    /** "HH:MM", up to 24:00, in minutes; null for anything else. */
    private static Integer minutesOf(Object value) {
        if (!(value instanceof String)) return null;
        String text = (String) value;
        if (!minutes.containsKey(text)) {
            Integer total = A_TIME.matcher(text).matches() ? Integer.valueOf(text.substring(0, 2)) * 60 + Integer.valueOf(text.substring(3, 5)) : null;
            minutes.put(text, total != null && total <= WHOLE_DAY ? total : null);
        }
        return minutes.get(text);
    }

    private static String timeText(Integer minute) {
        if (!timeTexts.containsKey(minute)) timeTexts.put(minute, String.valueOf(minute / 60).leftPad(2, '0') + ':' + String.valueOf(Math.mod(minute, 60)).leftPad(2, '0'));
        return timeTexts.get(minute);
    }

    /** A stretch of a day as one whole number, and its two times again, in minutes and as text. */
    public static Integer asOne(Integer startAt, Integer endAt) {
        return startAt * APART + endAt;
    }

    public static Integer startMinute(Integer one) {
        return one / APART;
    }

    public static Integer endMinute(Integer one) {
        return Math.mod(one, APART);
    }

    public static String startOf(Integer one) {
        return timeText(startMinute(one));
    }

    public static String endOf(Integer one) {
        return timeText(endMinute(one));
    }

    /** One list of what is in several of the same day: in order, joined where they meet, so nobody can tell what came from where. */
    public static List<Integer> merged(List<Integer> all) {
        if (all.size() < 2) return all;
        List<Integer> sorted = all.clone();
        sorted.sort();
        List<Integer> joined = new List<Integer>();
        Integer startAt = sorted[0] / APART;
        Integer endAt = Math.mod(sorted[0], APART);
        for (Integer i = 1; i < sorted.size(); i++) {
            Integer nextStart = sorted[i] / APART;
            Integer nextEnd = Math.mod(sorted[i], APART);
            if (nextStart <= endAt) {
                endAt = Math.max(endAt, nextEnd);
                continue;
            }
            joined.add(asOne(startAt, endAt));
            startAt = nextStart;
            endAt = nextEnd;
        }
        joined.add(asOne(startAt, endAt));
        return joined;
    }

    // ---------- what is kept ----------

    private static Integer mondayOf(Integer day) {
        return day - Math.mod(Math.mod(day + 3, 7) + 7, 7); // January 1, 1970 was a Thursday
    }

    /** Weeks that repeat, from one day to another, or on and on when `last` is null. */
    private class Weeks {
        Integer first;
        Integer last;
        Integer monday; // of the week `first` is in, which is the first of the weeks
        List<List<Integer>> days; // the days of all its weeks, one after another, each with its stretches in order

        Weeks(Integer first, Integer last, List<List<Integer>> days) {
            this.first = first;
            this.last = last;
            this.days = days;
            monday = mondayOf(first);
        }

        /** The same weeks, said from a later day on. */
        Weeks since(Integer day) {
            Integer gone = Math.mod(mondayOf(day) - monday, days.size());
            List<List<Integer>> turned = new List<List<Integer>>();
            for (Integer i = 0; i < days.size(); i++) turned.add(days[Math.mod(i + gone, days.size())]);
            return new Weeks(day, last, turned);
        }

        List<Integer> timesOn(Integer day) {
            return days[Math.mod(day - monday, days.size())];
        }
    }

    /** The whole of what is kept of one job. */
    public class Kept {
        private Decimal version;
        private List<Weeks> stretches = new List<Weeks>();
        private Map<Integer, List<Integer>> single = new Map<Integer, List<Integer>>(); // the days that differ, in order

        /** Whether this version's rules made it. */
        public Boolean isCurrent() {
            return version == RULES_VERSION;
        }

        /**
         * The most stretches one load can tell of it, whichever dates it is of: a load is of nine weeks at most and a new school year's first
         * 32 days, so no day of the week comes more than 14 times, each as in the fullest of its weeks; and the days that differ, where most are close together.
         */
        public Integer mostInALoad() {
            List<Integer> fullest = new List<Integer>{ 0, 0, 0, 0, 0, 0, 0 };
            for (Weeks s : stretches) for (Integer i = 0; i < s.days.size(); i++) fullest[Math.mod(i, 7)] = Math.max(fullest[Math.mod(i, 7)], s.days[i].size());
            Integer found = mostWithin(63) + mostWithin(32);
            for (Integer times : fullest) found += 14 * times;
            return found;
        }

        /** The most stretches the days that differ have in so many days one after another. */
        private Integer mostWithin(Integer howMany) {
            List<Integer> days = new List<Integer>(single.keySet());
            days.sort();
            Integer found = 0;
            Integer now = 0;
            Integer oldest = 0;
            for (Integer day : days) {
                now += single.get(day).size();
                while (days[oldest] <= day - howMany) {
                    now -= single.get(days[oldest]).size();
                    oldest++;
                }
                found = Math.max(found, now);
            }
            return found;
        }

        /** The first day it says anything of. */
        public Integer firstDay() {
            return stretches[0].first;
        }

        /** What it says of this day and those after it, alone. */
        public Kept since(Integer day) {
            if (firstDay() >= day) return this;
            Kept found = new Kept();
            found.version = version;
            for (Weeks s : stretches) if (s.last == null || s.last >= day) found.stretches.add(s.first >= day ? s : s.since(day));
            for (Integer one : single.keySet()) if (one >= day) found.single.put(one, single.get(one));
            return found;
        }

        /** The day each of its stretches begins on. */
        public List<Integer> begins() {
            List<Integer> found = new List<Integer>();
            for (Weeks s : stretches) found.add(s.first);
            return found;
        }

        /** The days that differ from the weeks they are in. */
        public Set<Integer> singleDays() {
            return single.keySet();
        }

        /** The stretches of one day; a day before the first kept has none. */
        public List<Integer> timesOn(Integer day) {
            if (single.containsKey(day)) return single.get(day);
            Weeks theirs = weeksOn(day);
            return theirs == null ? new List<Integer>() : theirs.timesOn(day);
        }

        /** The stretch a day is in; null before the first. */
        private Weeks weeksOn(Integer day) {
            for (Integer i = stretches.size() - 1; i >= 0; i--) if (stretches[i].first <= day) return stretches[i];
            return null;
        }

        public String toText() {
            JSONGenerator text = JSON.createGenerator(false);
            text.writeStartObject();
            text.writeNumberField('version', version);
            text.writeFieldName('stretches');
            text.writeStartArray();
            for (Weeks s : stretches) {
                text.writeStartObject();
                text.writeStringField('from', dayText(s.first));
                if (s.last == null) text.writeNullField('to');
                else text.writeStringField('to', dayText(s.last));
                text.writeFieldName('weeks');
                text.writeStartArray();
                for (Integer i = 0; i < s.days.size(); i++) {
                    if (Math.mod(i, 7) == 0) text.writeStartArray();
                    writeTimes(text, s.days[i]);
                    if (Math.mod(i, 7) == 6) text.writeEndArray();
                }
                text.writeEndArray();
                text.writeEndObject();
            }
            text.writeEndArray();
            text.writeFieldName('days');
            text.writeStartArray();
            List<Integer> days = new List<Integer>(single.keySet());
            days.sort();
            for (Integer day : days) {
                text.writeStartObject();
                text.writeStringField('date', dayText(day));
                text.writeFieldName('times');
                writeTimes(text, single.get(day));
                text.writeEndObject();
            }
            text.writeEndArray();
            text.writeEndObject();
            return text.getAsString();
        }
    }

    private static void writeTimes(JSONGenerator text, List<Integer> stretches) {
        text.writeStartArray();
        for (Integer one : stretches) {
            text.writeStartObject();
            text.writeStringField('start', startOf(one));
            text.writeStringField('end', endOf(one));
            text.writeEndObject();
        }
        text.writeEndArray();
    }

    /** What a record keeps, read whole or not at all (null). */
    public static Kept read(String text) {
        if (String.isBlank(text)) return null;
        Kept found;
        try {
            found = shaped(JSON.deserializeUntyped(text));
        } catch (JSONException e) {
            return null;
        }
        // Written again it is no longer than it was, so only a long one is measured.
        return found == null || (text.length() > LONGEST && found.toText().length() > LONGEST) ? null : found;
    }

    /** What a browser worked out, read whole or not at all (null): only what the rules write, and nothing else it says. */
    public static Kept made(Object given) {
        Kept found = shaped(given);
        return found == null || found.toText().length() > LONGEST ? null : found;
    }

    private static Kept shaped(Object value) {
        if (!(value instanceof Map<String, Object>)) return null;
        Map<String, Object> given = (Map<String, Object>) value;
        Kept found = new Kept();
        found.version = numberIn(given.get('version'));
        if (found.version == null || !(given.get('stretches') instanceof List<Object>) || !(given.get('days') instanceof List<Object>)) return null;
        List<Object> stretches = (List<Object>) given.get('stretches');
        if (stretches.isEmpty()) return null;
        Integer next = null; // the day the next one begins on
        for (Integer i = 0; i < stretches.size(); i++) {
            if (!(stretches[i] instanceof Map<String, Object>)) return null;
            Map<String, Object> one = (Map<String, Object>) stretches[i];
            Integer firstDay = dayOf(one.get('from'));
            Integer lastDay = dayOf(one.get('to'));
            if (firstDay == null || (next != null && firstDay != next)) return null;
            // The last goes on and on, and says so; no other does.
            Boolean isLast = i == stretches.size() - 1;
            if (isLast ? !one.containsKey('to') || one.get('to') != null : lastDay == null || lastDay < firstDay) return null;
            List<List<Integer>> days = daysOfWeeks(one.get('weeks'));
            if (days == null) return null;
            found.stretches.add(new Weeks(firstDay, lastDay, days));
            next = isLast ? null : lastDay + 1;
        }
        Integer before = found.stretches[0].first - 1;
        for (Object raw : (List<Object>) given.get('days')) {
            if (!(raw instanceof Map<String, Object>)) return null;
            Integer day = dayOf(((Map<String, Object>) raw).get('date'));
            List<Integer> times = timesIn(((Map<String, Object>) raw).get('times'));
            if (times == null || day == null || day <= before) return null;
            found.single.put(day, times);
            before = day;
        }
        return found;
    }

    private static Decimal numberIn(Object value) {
        return value instanceof Integer || value instanceof Long || value instanceof Decimal || value instanceof Double ? Decimal.valueOf(String.valueOf(value)) : null;
    }

    /** The days of one week to eight, of seven days each; null for anything else. */
    private static List<List<Integer>> daysOfWeeks(Object value) {
        if (!(value instanceof List<Object>)) return null;
        List<Object> weeks = (List<Object>) value;
        if (weeks.isEmpty() || weeks.size() > MOST_WEEKS) return null;
        List<List<Integer>> days = new List<List<Integer>>();
        for (Object week : weeks) {
            if (!(week instanceof List<Object>) || ((List<Object>) week).size() != 7) return null;
            for (Object day : (List<Object>) week) {
                List<Integer> times = timesIn(day);
                if (times == null) return null;
                days.add(times);
            }
        }
        return days;
    }

    /** A day's stretches, in order and never meeting; null for anything else. */
    private static List<Integer> timesIn(Object value) {
        if (!(value instanceof List<Object>)) return null;
        List<Integer> found = new List<Integer>();
        Integer before = -1;
        for (Object raw : (List<Object>) value) {
            if (!(raw instanceof Map<String, Object>)) return null;
            Integer startAt = minutesOf(((Map<String, Object>) raw).get('start'));
            Integer endAt = minutesOf(((Map<String, Object>) raw).get('end'));
            if (startAt == null || endAt == null || startAt >= endAt || startAt <= before) return null;
            found.add(asOne(startAt, endAt));
            before = endAt;
        }
        return found;
    }

    /** What was kept until the day `made` begins, and `made` from there on; `made` alone where the two would be too long to keep. */
    public static Kept putOn(Kept had, Kept made) {
        Integer firstDay = made.firstDay();
        List<Weeks> before = new List<Weeks>();
        if (had != null) for (Weeks s : had.stretches) if (s.first < firstDay) before.add(s);
        if (before.isEmpty()) return made;
        Kept whole = new Kept();
        whole.version = made.version;
        Weeks last = before.remove(before.size() - 1);
        Weeks next = made.stretches[0];
        whole.stretches.addAll(before);
        Boolean isOne = goesOn(last, next);
        whole.stretches.add(new Weeks(last.first, isOne ? next.last : firstDay - 1, last.days));
        for (Integer i = isOne ? 1 : 0; i < made.stretches.size(); i++) whole.stretches.add(made.stretches[i]);
        for (Integer day : had.single.keySet()) if (day < firstDay) whole.single.put(day, had.single.get(day));
        whole.single.putAll(made.single);
        return whole.toText().length() > LONGEST ? made : whole;
    }

    /** Whether a stretch goes on as `last` did, every day of it, so the two are one. */
    private static Boolean goesOn(Weeks last, Weeks next) {
        // Both cycles have met by then.
        Integer finish = next.first + last.days.size() / 7 * next.days.size() - 1;
        if (next.last != null) finish = Math.min(finish, next.last);
        for (Integer day = next.first; day <= finish; day++) if (!last.timesOn(day).equals(next.timesOn(day))) return false;
        return true;
    }

    /**
     * The days two kept forms (null: none) don't say the same of, whichever version made them, each as [first, last], the last null for on
     * and on: every stretch of days whose weeks aren't the same in both, and each single day that isn't. None when they say the same. Weeks
     * that repeat are looked at once round, so it takes no longer for a stretch that begins next year than for one that begins today.
     */
    public static List<List<Integer>> differing(Kept one, Kept other) {
        Set<Integer> begins = new Set<Integer>();
        Set<Integer> singles = new Set<Integer>();
        for (Kept either : new List<Kept>{ one, other }) {
            if (either == null) continue;
            begins.addAll(either.begins());
            singles.addAll(either.singleDays());
        }
        List<Integer> firsts = new List<Integer>(begins);
        firsts.sort();
        List<List<Integer>> found = new List<List<Integer>>();
        for (Integer i = 0; i < firsts.size(); i++) {
            Integer last = i == firsts.size() - 1 ? null : firsts[i + 1] - 1;
            if (!isAlike(one == null ? null : one.weeksOn(firsts[i]), other == null ? null : other.weeksOn(firsts[i]), firsts[i], last)) found.add(new List<Integer>{ firsts[i], last });
        }
        for (Integer day : singles) {
            List<Integer> times = one == null ? new List<Integer>() : one.timesOn(day);
            if (!times.equals(other == null ? new List<Integer>() : other.timesOn(day))) found.add(new List<Integer>{ day, day });
        }
        return found;
    }

    /** Whether two weeks that repeat (null: no times at all) are the same on every day from one to another (null: on and on). */
    private static Boolean isAlike(Weeks one, Weeks other, Integer firstDay, Integer lastDay) {
        Integer round = one == null ? 7 : one.days.size();
        Integer otherRound = other == null ? 7 : other.days.size();
        // Both cycles have met by then.
        Integer finish = firstDay + (round == otherRound ? round : round / 7 * otherRound) - 1;
        if (lastDay != null) finish = Math.min(finish, lastDay);
        List<Integer> none = new List<Integer>();
        for (Integer day = firstDay; day <= finish; day++) {
            List<Integer> times = one == null ? none : one.timesOn(day);
            if (!times.equals(other == null ? none : other.timesOn(day))) return false;
        }
        return true;
    }

    // ---------- two time zones ----------

    /** A location's time zone when Salesforce knows it by that very name; else null. Salesforce reads one it doesn't know as GMT. */
    public static String zoneIn(String zone) {
        return String.isBlank(zone) || !zone.equals(TimeZone.getTimeZone(zone).getID()) ? null : zone;
    }

    /**
     * A stretch of a day in the zone `there`, put in `found` as the days and times it is in the zone `here`: two, when midnight falls in it
     * here. Time out without a start or an end runs from or to midnight here, so that no odd hour says how far off the other zone is.
     */
    public static void addAcross(Map<Integer, List<Integer>> found, Integer day, Integer startAt, Integer endAt, String there, String here) {
        Integer begun = startAt == null ? null : onOtherWall(day, startAt, there, here);
        Integer ended = endAt == null ? null : onOtherWall(day, endAt, there, here);
        Integer first = begun != null ? begun : ((ended != null ? ended : (day + 1) * WHOLE_DAY) - 1) / WHOLE_DAY * WHOLE_DAY;
        Integer last = ended != null ? ended : (first / WHOLE_DAY + 1) * WHOLE_DAY;
        for (Integer d = first / WHOLE_DAY; d * WHOLE_DAY < last; d++) {
            Integer s = Math.max(first - d * WHOLE_DAY, 0);
            Integer e = Math.min(last - d * WHOLE_DAY, WHOLE_DAY);
            if (s < e) add(found, d, asOne(s, e));
        }
    }

    public static void add(Map<Integer, List<Integer>> found, Integer day, Integer one) {
        if (!found.containsKey(day)) found.put(day, new List<Integer>());
        found.get(day).add(one);
    }

    /** A time on the wall in one zone, on the wall in another, in minutes from January 1, 1970. One the clocks skip is the time they show then. */
    private static Integer onOtherWall(Integer day, Integer minute, String there, String here) {
        Integer wall = day * WHOLE_DAY + minute;
        Integer shift = shiftOn(day, there, here);
        if (shift != null) return wall + shift;
        Integer near = wall - clockAhead(there, wall);
        Integer moment = wall - clockAhead(there, near);
        return moment + clockAhead(here, moment);
    }

    /** How far ahead of the clocks there those here are all of a day; null when either change about then. */
    private static Integer shiftOn(Integer day, String there, String here) {
        String key = there + '|' + here + '|' + day;
        if (!shifts.containsKey(key)) {
            // The clocks of both the same a day before and a day after: so far apart all that day.
            Integer thereAt = clockAhead(there, (day - 1) * WHOLE_DAY);
            Integer hereAt = clockAhead(here, (day - 1) * WHOLE_DAY);
            Boolean isEven = thereAt == clockAhead(there, (day + 2) * WHOLE_DAY) && hereAt == clockAhead(here, (day + 2) * WHOLE_DAY);
            shifts.put(key, isEven ? hereAt - thereAt : null);
        }
        return shifts.get(key);
    }

    /**
     * Of the four weeks that begin on day `block` times 28, the days here, as [first, last], on which a time in the zone `there` may not be
     * told as the same time in the zone `was` is; null when each day's is. A zone that isn't known, or is this one, is told as it stands.
     */
    public static List<Integer> toldApart(Integer block, String there, String was, String here) {
        String key = there + '|' + was + '|' + here + '|' + block;
        if (!unlike.containsKey(key)) {
            Integer first = null;
            Integer last = null;
            for (Integer day = block * 28 - 2; day < block * 28 + 30; day++) {
                Integer shift = there == null || here == null || there.equals(here) ? 0 : shiftOn(day, there, here);
                Integer before = was == null || here == null || was.equals(here) ? 0 : shiftOn(day, was, here);
                if (shift != null && shift == before) continue;
                // Another zone may move a day's times to the day before it or after.
                if (first == null) first = Math.max(day - 2, block * 28);
                last = Math.min(day + 2, block * 28 + 27);
            }
            unlike.put(key, first == null ? null : new List<Integer>{ first, last });
        }
        return unlike.get(key);
    }

    /**
     * Whether the clocks of two zones ever show another time, from this day on for twelve years: New York's and Chicago's do, New York's and
     * Detroit's don't. Worked out once for two zones, a week at a time, and to the minute in a week in which they change.
     */
    public static Boolean clocksDiffer(String one, String other, Integer firstDay) {
        if (one.equals(other)) return false;
        String key = (one < other ? one + '|' + other : other + '|' + one) + '|' + firstDay;
        if (!pairs.containsKey(key)) pairs.put(key, isEverApart(one, other, firstDay * WHOLE_DAY));
        return pairs.get(key);
    }

    private static Boolean isEverApart(String one, String other, Integer firstMinute) {
        Integer ahead = clockAhead(one, firstMinute);
        if (ahead != clockAhead(other, firstMinute)) return true;
        for (Integer i = 1; i <= WEEKS_COMPARED; i++) {
            Integer minute = firstMinute + i * WEEK;
            Integer next = clockAhead(one, minute);
            if (next != clockAhead(other, minute) || (next != ahead && !changeAtOnce(one, other, minute - WEEK, minute, ahead))) return true;
            ahead = next;
        }
        return false;
    }

    /** Whether two zones' clocks, alike at both of these moments (`ahead` at the first) and changed between them, change in the same minute. */
    private static Boolean changeAtOnce(String one, String other, Integer before, Integer after, Integer ahead) {
        Integer lastBefore = before;
        Integer firstAfter = after;
        while (firstAfter - lastBefore > 1) {
            Integer middle = (lastBefore + firstAfter) / 2;
            Integer now = clockAhead(one, middle);
            if (now != clockAhead(other, middle)) return false;
            if (now == ahead) lastBefore = middle;
            else firstAfter = middle;
        }
        return true;
    }

    /** How many minutes the clocks of a zone are ahead of GMT at a moment. */
    private static Integer clockAhead(String zone, Integer minute) {
        return TimeZone.getTimeZone(zone).getOffset(Datetime.newInstance(minute * 60000L)) / 60000;
    }
}
