# ACCESS: who is allowed where

Part of [Kvell's protocol](README.md). Kvell is for a center's early childhood admin team only
(D4): not teachers, and not the front desk. Nothing may depend on teachers having Microsoft
accounts (D8).

| ID | Statement | Status |
| --- | --- | --- |
| ACCESS-1 | Kvell MUST give people access through one permission set, Kvell Admin, and MUST NOT grant anything to any profile or other permission set, except Kvell Time Off Form, which is only for the guest user of the teacher form's site (ACCESS-28). | in force |
| ACCESS-2 | Kvell Admin MUST grant read, create and edit on every Kvell object but the history and the support log (ACCESS-20, ACCESS-21), and access to every field that can carry it, so an admin never meets a field they can't see. | in force |
| ACCESS-3 | Kvell Admin MUST NOT be able to delete teachers, rooms, age groups or the center; teachers and rooms are made inactive instead, so the history of past days survives. | in force |
| ACCESS-4 | The Kvell tab MUST be shown only to people with Kvell Admin. | in force |
| ACCESS-5 | Kvell's Apex MUST read and save as the signed-in person (user mode, with sharing), so someone without Kvell Admin can neither load nor save Kvell records. | in force |
| ACCESS-6 | Kvell MUST NOT have a field for weekly hours, pay or HR records (D5). | in force |
| ACCESS-7 | An absence's reason MUST NOT be shown anywhere but the Time off screen's absences list (D25, LEAVE-15): not on the grid, in Assign cover, on the home or in a plan. | in force |
| ACCESS-8 | Teachers MUST NOT be able to sign in to Kvell or receive anything from it except the messages an admin reviews and sends (D4, D27, D30). | planned |
| ACCESS-9 | Kvell Admin MAY delete only what a screen removes: absences, covers (ACT-18), usual blocks, special days, special programs and the days they are placed on (ACCESS-37, ACT-68), and the links between rooms and age groups and between special days and rooms. It MUST NOT be able to delete daily counts, requests or messages to teachers, which no screen removes (a message not sent is marked discarded, MSG-16). A special day is the center's, not one admin's, so Kvell Admin MUST be able to change and remove any special day, whoever made it (two admins, D93); everything else it removes belongs to a teacher, a room or a special day, whose access carries to it. | in force |
| ACCESS-10 | Admins MUST reach Kvell through its own Salesforce app, Kvell, in the App Launcher: standard navigation, Kvell blue, and the Kvell tab as its only tab. | in force |
| ACCESS-11 | The Kvell app MUST be shown only to people with Kvell Admin, and Kvell MUST NOT make it anyone's default app. | in force |
| ACCESS-20 | Kvell Admin MUST be able only to read and create history entries (R16, HIST-6), never edit or delete them, so the history can't be changed after the fact. | in force |
| ACCESS-21 | Kvell Admin MUST be able only to read and create support logs (HIST-10), never edit or delete them. | in force |
| ACCESS-22 | Kvell's door MUST refuse any change, and the history MUST NOT be read, by someone who can't keep the history (without Kvell Admin), in plain words, with nothing saved (ACCESS-5). | in force |
| ACCESS-25 | Kvell's email address MUST take a request only from an active Salesforce user who holds Kvell Admin, matched by the email address on their user (compared without case), so a center's admins can forward without any other list to keep; it MUST save the request as the user the address runs as (user mode, ACCESS-5), so an address set to run as someone without Kvell Admin saves nothing. | in force |
| ACCESS-26 | Kvell MUST NOT keep any attachment of a forwarded email: its email service MUST take no attachments, and the request MUST keep only the email's text. | in force |
| ACCESS-28 | Kvell Time Off Form MUST grant only what sending a request needs: read and create on Kvell Request (Salesforce requires read for create), edit on the seven fields the form fills, the form's page and its Apex class. It MUST NOT grant anything on any other object, nor edit, delete, view all or modify all. | in force |
| ACCESS-29 | The form's Apex MUST run with sharing as the site's guest and MUST save nothing unless the guest may create a request and every field it fills. Only its inner Guarded class MAY step outside the guest's access, to count today's form requests, find a teacher's Id by address and save the checked request; nothing it reads is returned to the page. | in force |
| ACCESS-30 | The form's guest MUST NOT be able to read, change or delete any Kvell record: it has no access to any other object, and every Kvell object is private to people outside the org, with a guest's records owned by the site's default owner. | in force |
| ACCESS-33 | Kvell Admin MUST let an admin read, mark and remove marks that a room is fine (Kvell Override); a mark MUST belong to its room (master-detail), so any admin who can change the room can remove one whoever made it (two admins, D93), and it MUST hold no field for children (its note's help says not to write children's names). Kvell's door MUST accept it as a record it saves. | in force |
| ACCESS-37 | Kvell Admin MUST let an admin read, add, change and remove special programs and the days they are placed on, whoever made them: like special days, they are the center's, not one admin's (D93, D106); Kvell's door MUST accept both as records it saves. | in force |
| ACCESS-38 | A cover MUST name exactly one room or one special program: Salesforce MUST refuse a cover with both or neither, and the door MUST refuse it first in plain words ("A cover is for one room or one special program, not both.", "Choose a room."). | in force |
