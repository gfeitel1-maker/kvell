/**
 * The tidying after a center is moved over (docs/engineering/access-move.md, "The switch"): every department given to the empty
 * queue, kept to the people chosen, and its shares matched, 10 departments a piece. Kvell opens and refuses exactly as it should
 * before any of it; this makes Salesforce's own pages agree. One whose shares can't all be saved is put back whole, keeps its
 * owner, who may have no share of their own, and is named on the page until it is done. Doing it again changes nothing more.
 *
 * Without sharing, in system mode, for whoever's yes or "Put this right" began it; it decides nothing about who may.
 */
public without sharing class KvellMoveTidy implements Database.Batchable<String> {
    private static final Integer DEPARTMENTS_A_PIECE = 10;

    public Iterable<String> start(Database.BatchableContext context) {
        List<String> pieces = new List<String>();
        if (!KvellAccessStore.movedOver()) return pieces;
        List<String> piece = new List<String>();
        for (Kvell_Center__c c : [SELECT Id FROM Kvell_Center__c WITH SYSTEM_MODE ORDER BY Name, Id]) {
            piece.add((String) c.Id);
            if (piece.size() < DEPARTMENTS_A_PIECE) continue;
            pieces.add(String.join(piece, ','));
            piece = new List<String>();
        }
        if (!piece.isEmpty()) pieces.add(String.join(piece, ','));
        return pieces;
    }

    public void execute(Database.BatchableContext context, List<String> pieces) {
        for (String piece : pieces) {
            for (String department : piece.split(',')) tidy((Id) department);
        }
    }

    public void finish(Database.BatchableContext context) {
        if (KvellAccessStore.movedOver()) KvellMove.startIfItCan('oldPermission', null);
    }

    /** All of one department, or none of it. */
    private static void tidy(Id department) {
        Savepoint asItWas = Database.setSavepoint();
        try {
            if (KvellAccessDepartments.giveToQueue(department) && KvellAccessShares.matchPiece(new Set<Id>{ department })) return;
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'One department was left as it was: ' + e.getMessage());
        }
        Database.rollback(asItWas);
        KvellAccessStore.letGo(); // that lock went with it
    }
}
