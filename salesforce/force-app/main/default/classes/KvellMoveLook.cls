/**
 * The job that looks at what Salesforce shows each person, a query a person, for a center's move (docs/engineering/access-move.md,
 * "The switch"): to fill the page, and again at the yes. 100 people a piece; then it hands what it found to KvellMove, which keeps it
 * or, for a yes, moves the center over in that same last piece. Its id is the look's or the yes's own: one that isn't waited for any
 * more, because another was asked for since, does nothing.
 *
 * Without sharing, for whoever opened the move; it changes nothing itself.
 */
public without sharing class KvellMoveLook implements Database.Batchable<String>, Database.Stateful {
    /** Salesforce answers for one person and 200 records a query, and allows a piece 200 queries: 100 of them are for this. */
    private static final Integer QUERIES_A_PIECE = 100;
    private static final Integer RECORDS_A_QUERY = 200;

    private final String asked;
    private Datetime begun;
    /** All that can be read at once, as it was when this began: a digest. */
    private String print;
    /** The locations, in the order each letter of `shown` is in. */
    private List<Id> locations;
    private Map<Id, String> shown = new Map<Id, String>();
    /** The pieces not yet done; null when it never began. */
    private Integer toLook;

    public KvellMoveLook(String asked) {
        this.asked = asked;
    }

    public Iterable<String> start(Database.BatchableContext context) {
        List<String> pieces = new List<String>();
        String runner = KvellMove.awaited(asked);
        if (runner == null) return pieces;
        begun = KvellAccessNow.moment();
        KvellMoveFacts facts = new KvellMoveFacts(runner);
        print = facts.print();
        locations = facts.locations();
        Integer queriesEach = Math.max(1, (locations.size() + RECORDS_A_QUERY - 1) / RECORDS_A_QUERY);
        Integer size = Math.max(1, QUERIES_A_PIECE / queriesEach);
        List<String> piece = new List<String>();
        for (Id person : facts.toAsk()) {
            piece.add((String) person);
            if (piece.size() < size) continue;
            pieces.add(String.join(piece, ','));
            piece = new List<String>();
        }
        if (!piece.isEmpty()) pieces.add(String.join(piece, ','));
        toLook = pieces.size();
        return pieces;
    }

    public void execute(Database.BatchableContext context, List<String> pieces) {
        for (String piece : pieces) {
            for (String person : piece.split(',')) shown.put((Id) person, KvellMoveFacts.shownTo((Id) person, locations));
            toLook--;
        }
    }

    /** Everything else is read again here, so that all but what Salesforce shows is as it is in the save that moves the center. */
    public void finish(Database.BatchableContext context) {
        String runner = KvellMove.awaited(asked);
        if (runner == null) return;
        if (toLook != 0) {
            KvellMove.found(asked, null, begun, false);
            return;
        }
        KvellMoveFacts facts = new KvellMoveFacts(runner);
        KvellMove.found(asked, facts.text(shown, locations), begun, print.equals(facts.print()));
    }
}
