/**
 * What Salesforce runs every hour in a center moved over to People and access, once it is scheduled there, which is a step of
 * the move and which nothing in Kvell does (docs/engineering/access-salesforce.md, "Shares"). It only finds the worker by its
 * name, so that a job waiting for its hour needn't hold up a deploy of the worker.
 */
public without sharing class KvellAccessHourly implements Schedulable {
    public void execute(SchedulableContext context) {
        Type worker = Type.forName('KvellAccessJob');
        if (worker != null) ((Schedulable) worker.newInstance()).execute(context);
    }
}
