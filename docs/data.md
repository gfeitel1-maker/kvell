# Data: the Salesforce objects

Kvell's records, as built in `force-app/main/default/objects/`. The spec's data section
(`../wiki/product/spec.md`, section 3) is the source; this page records how it was built.

| Object | Holds | Parent |
|---|---|---|
| `Kvell_Center__c` | Hours, open weekdays, words (JSON), absence reasons (one per line), default channel | none |
| `Kvell_Age_Group__c` | Children per teacher, nap children per teacher | none |
| `Kvell_Room__c` | Display order, active, child count (upper limit), nap start and end | none |
| `Kvell_Room_Age_Group__c` | One age group of a room (several allowed, strictest wins) | Room |
| `Kvell_Daily_Count__c` | A room's count for one date, and its source | Room |
| `Kvell_Teacher__c` | Role, active, email, mobile, preferred channel | none |
| `Kvell_Usual_Block__c` | Kind, room, weekday, start, end, effective from and until | Teacher |
| `Kvell_Absence__c` | Date, start and end (both blank = whole day), reason | Teacher |
| `Kvell_Cover__c` | Room, date, start, end | Teacher |
| `Kvell_Special_Day__c` | Date, closed all day, opens, closes | none |
| `Kvell_Special_Day_Room__c` | A room the special day applies to (none = whole center) | Special day |

Message and change-history objects come with the messages and history work (R16, R18).

## Choices made while building (for review)

- **Times are Salesforce Time fields.** A Time field has no time zone, so 9:00 stays 9:00.
- **Words are one JSON field, and absence reasons one text field, on the center record.** The
  spec said one field per term. With about twenty terms, one field is simpler to change, and
  Kvell's own Setup screen edits it, never the raw field.
- **Children of a teacher, room or special day are master-detail.** Deleting the parent deletes
  them, and their sharing follows the parent.
- **Lookups to rooms and age groups refuse deletion while in use.** Rooms and age groups are
  deactivated, not deleted.
- **Validation rules refuse what R11 refuses:** an end not after its start, and times off a
  5-minute mark. They also refuse a room block with no room, an effective-until before
  effective-from, and a special day that changes nothing.
- **Nothing to deploy to yet (D19).** `scripts/metadata.test.js` checks what can be checked
  locally: well-formed files, names, relationships, validation rules naming real fields, and the
  admin permission set. Deploy errors only an org can find are **not yet checked**.
