# FORM: the teacher's time-off form

Part of [Kvell's protocol](README.md). A teacher opens a link, with no Kvell login, and asks for time
off (D65). The page is public, so it is built security first: it shows nothing, saves only a request
for the admin to process, and is shipped turned off. The threats and protections are in
[../SECURITY.md](../SECURITY.md); who may do what is in [access.md](access.md) (ACCESS-28 to
ACCESS-30). What happens to a request afterwards is in [leave.md](leave.md).

| ID | Statement | Status |
| --- | --- | --- |
| FORM-1 | The form MUST ask only for the teacher's email, the kind of time off (sick, vacation or other), the first day, an optional last day, whole day or a start and end time, and an optional note. | in force |
| FORM-2 | The form MUST NOT load or show any staff names, schedules or center data: its page holds only the form, and the server answers only with an outcome and the fields to fix. | in force |
| FORM-3 | Sending MUST create exactly one Kvell Request, with Source "Form" (shown on Time off as the teacher form), Status New and the address in From; nothing becomes an absence until an admin accepts it (D65). | in force |
| FORM-4 | Every field MUST be checked on the server as well as on the page: an email address of up to 254 characters, a kind of sick, vacation or other, a real first day from a week ago to a year ahead, a last day not before the first and at most 60 days after it, both times or neither on 5-minute marks with the end after the start, and a note of up to 1000 characters. When one is wrong nothing is saved, and the page shows what to fix under the field with a summary at the top, and focus MUST move to the first field to fix in the form's order: for the kind, the one chosen, or with none chosen the first (sick), read with the group's name and its error: every kind, and the group, marked invalid and described by the error, all of them or none (SETUP-11). | in force |
| FORM-5 | The page MUST say "Thanks, your request was sent." for every request that goes, whether or not the address belongs to a teacher, so the form never reveals who works at the center. | in force |
| FORM-6 | A request from the address of exactly one active teacher MUST be linked to that teacher; a request from any other address MUST still be saved, with no teacher, so Time off shows it as unmatched and the admin chooses who it is from. | in force |
| FORM-7 | A request whose hidden field is filled (a bot) MUST NOT be saved and MUST get the same thanks; the field MUST be out of sight, out of the Tab order and hidden from screen readers. | in force |
| FORM-8 | A request sent less than 3 seconds after the form opened MUST NOT be saved and MUST get the same thanks. | in force |
| FORM-9 | One address MUST NOT send more than 3 form requests a day; the next is not saved and the page says so, in the same words for any address. | in force |
| FORM-10 | The center MUST NOT take more than 50 form requests a day; the next is not saved and the page asks the teacher to contact the office. | in force |
| FORM-11 | Kvell MUST NOT ship a site, community or guest assignment that puts the form online: the site's file is kept outside the package and inactive, and turning the form on is each center's own step (D88, `salesforce/skills/deploy-to-org`). | in force |
| FORM-12 | When a request isn't taken (no connection, a limit reached, or the form not turned on), the page MUST say so beside the Send button and keep what the teacher typed. | in force |
| FORM-21 | The form MUST keep asking for sick, vacation or other (FORM-1), never offering the center's own reason list, so the public page still reads and shows nothing of the center (FORM-2, D99); Time off MUST show such a request with the closest of the center's reasons (LEAVE-71), and Accept records the reason the admin keeps (LEAVE-73). | in force |
| FORM-22 | The form's link MAY name a location (`location`, its id), checked on the server; with none named it is for the first location there was, so a link given out before others were added goes on working. Naming one that isn't there, the page MUST say the form isn't taking requests, in the same words as when it is off, so it never tells which locations exist. Matching a teacher (FORM-6) and the limits (FORM-9, FORM-10) are the location's own (D126, D128). | in force |
