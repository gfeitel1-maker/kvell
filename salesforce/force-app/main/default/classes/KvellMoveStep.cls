/**
 * The small steps of a center's move, each a job and a save of its own (docs/engineering/access-move.md, "The switch"), since
 * Salesforce won't save a queue, a schedule or a permission set together with Kvell's own records. Each asks for the next as it ends:
 * - `queue`: makes the empty queue where the package didn't bring it; then the look;
 * - `try`: whether a page can work out this move in one call (KvellMove.tryIt), after a look;
 * - `schedule`: the hourly job, once the center is moved over; then the tidying (KvellMoveTidy);
 * - `oldPermission`: takes the old permission from whoever holds it by itself and is shown every department they open without it, after the tidying;
 * - `match`: every department's shares matched once more; when they are right the move is done (KvellMove.sharesAreRight).
 * Any of them can be done twice. One that fails saves nothing, and the page or a super admin goes on from there.
 */
public without sharing class KvellMoveStep implements Queueable {
    @TestVisible
    private static final String JOB_NAME = 'Kvell: matches who Salesforce shows each department';
    /** Ten minutes past every hour. */
    private static final String EVERY_HOUR = '0 10 * * * ?';
    private static final Integer LATE_HOURS = 3;

    private final String what;
    private final String asked;

    /** `asked` is the look's own id, for the two steps about one. */
    public KvellMoveStep(String what, String asked) {
        this.what = what;
        this.asked = asked;
    }

    public void execute(QueueableContext context) {
        if (what.equals('queue')) {
            if (KvellMove.awaited(asked) == null) return;
            if (KvellAccessDepartments.queueId() == null) makeQueue(KvellAccessDepartments.nameOfQueue());
            KvellMove.startIfItCan('look', asked);
            return;
        }
        if (what.equals('try')) {
            KvellMove.tryIt(asked);
            return;
        }
        if (!KvellAccessStore.movedOver()) return;
        if (what.equals('schedule')) {
            schedule();
            KvellMove.startIfItCan('tidy', null);
        } else if (what.equals('oldPermission')) {
            KvellAccessSets.takeOldPermission();
            KvellMove.startIfItCan('match', null);
        } else if (what.equals('match')) {
            KvellAccessShares.matchEverything();
        }
    }

    /** As queues/Kvell_Departments.queue-meta.xml has it: for locations alone, with nobody in it. */
    private static void makeQueue(String name) {
        List<Group> there = [SELECT Id FROM Group WHERE Type = 'Queue' AND DeveloperName = :name WITH SYSTEM_MODE LIMIT 1];
        Group queue = there.isEmpty() ? new Group(Name = 'Kvell Departments', DeveloperName = name, Type = 'Queue', DoesSendEmailToMembers = false) : there[0];
        if (there.isEmpty()) insert as system queue;
        insert as system new QueueSobject(QueueId = queue.Id, SobjectType = 'Kvell_Center__c');
    }

    // ---------- the hourly job ----------

    /** Schedules the hourly job as whoever this runs as, unless it is there and runs. One that is there and is late, as when whoever it ran as is gone, is ended first. */
    private static void schedule() {
        List<CronTrigger> there = scheduled();
        if (!there.isEmpty() && !isLate(KvellMove.since())) return;
        try {
            for (CronTrigger old : there) System.abortJob(old.Id);
            System.schedule(JOB_NAME, EVERY_HOUR, new KvellAccessHourly());
        } catch (Exception e) {
            // The rest of the move goes on without it, and it is named until it is there.
            System.debug(LoggingLevel.WARN, 'The hourly job was not scheduled: ' + e.getMessage());
        }
    }

    /** Whether the hourly job is there and has found the shares right in the last 3 hours, or the center was moved over since then. */
    public static Boolean isScheduled(Datetime since) {
        return !scheduled().isEmpty() && !isLate(since);
    }

    private static Boolean isLate(Datetime since) {
        Datetime last = KvellAccessStore.sharesAt();
        if (last == null || (since != null && since > last)) last = since;
        return last != null && last < KvellAccessNow.moment().addHours(-LATE_HOURS);
    }

    private static List<CronTrigger> scheduled() {
        return [SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME AND State NOT IN ('DELETED', 'COMPLETE', 'ERROR') WITH SYSTEM_MODE];
    }
}
