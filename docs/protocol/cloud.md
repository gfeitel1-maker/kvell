# CLOUD: Kvell on Cloudflare

Part of [Kvell's protocol](README.md). Kvell without Salesforce, shared (D142): several admins use one
Kvell, kept on the center's own Cloudflare account. Kvell's own screens run in each admin's browser,
unchanged, as on one computer (DESK-6 holds here too: the same `core/door/host.js` answers every call).

Where it lives: `cloudflare/`. `worker.js` hands two parts to Cloudflare: the front (`front.js`), a Worker
that answers the browser, and the place (`place.js`), one Durable Object that keeps the center in its
own SQLite storage (`core/door/kept.js`, as on one computer) and answers every call through the one door
(the record keeper in Rust, `core/door/rustDoor.js` over `core/door/kvellDoor.wasm`, CLOUD-7). `signin.js` checks who is asking; `apex.js` and `app.js` build the screens
with their calls sent here. Build with `npm run cloudflare:build`; run on the Mac with `npm run cloudflare:dev`.
Its tests run with `node --test cloudflare/cloud.test.mjs`.

| ID | Statement | Status |
| --- | --- | --- |
| CLOUD-1 | Kvell on Cloudflare MUST answer only someone the center's Cloudflare Access signed in, shown by Access's signed note for this Kvell (from the center's team, for this Kvell, unexpired); without one it MUST answer nothing, not even the page. A call MUST come from Kvell's own page. Only on the builder's own computer, under Cloudflare's local tool, MAY a person be named without signing in. | in force |
| CLOUD-2 | A change MUST be kept before Kvell says it is saved, all of it or none of it; when it can't be kept Kvell MUST say so in plain words, and MUST hold only what is kept. Started again, as Cloudflare does, Kvell MUST hold everything as it was. | in force |
| CLOUD-3 | Several admins MUST share one Kvell: every call is answered by the one keeper, one at a time, each change is kept as made by the admin who made it, under their name, and no change MAY write over one saved after its admin read the record (HIST-3). | in force |
| CLOUD-4 | The admins who oversee every location MUST be the ones the center names by email, or every admin when it says everyone; when it names nobody, or the setting is lost, nobody MUST oversee. | in force |
| CLOUD-5 | Kvell on Cloudflare MUST NOT send email yet: an email message MUST be marked failed, saying how to send it instead (choose Copy, send it another way, mark it as sent); a copied one is marked sent. | in force |
| CLOUD-6 | Kvell MUST be put on a center's own Cloudflare account, with Access in front of it, by following a written skill, with nothing to pay on Cloudflare's free plan. | in force |
| CLOUD-7 | When Kvell on Cloudflare moves to its record keeper in Rust (`core/engine/door`, D177), everything a center kept before MUST open unchanged, and the new keeper MUST keep them in the same form (the same lists of records, the same history entries, the same fields of its state), so nothing is lost and either keeper can open what the other kept. What it stores MAY differ only where it checks fields (D177): a blank number stored as null, a yes or no or a number sent as text stored as the yes, no or number, a number or a yes or no sent to a field of text stored as its text, and a field that isn't what it must be refused rather than stored. Where it and Salesforce read the same change differently, only these are allowed: a number sent as a JSON number is read as JavaScript reads it before any keeper sees it (12.0000000000000000001 as 12 and 1e-400 as 0, both whole, where Salesforce refuses both for a whole number), and a JSON number sent to a field of text is written as JavaScript writes it (12.0 as "12", 1e21 as "1e+21", where Salesforce writes "12.0" and "1E+21"); a number sent as text is read as Salesforce reads it, any decimal digit of the Basic Multilingual Plane included. A call's cost in the keeper MUST NOT grow with the history beyond what the call itself reads: it is put back after a failure by undoing only what it changed, and the records and state read after it carry only what changed since they were last read, giving exactly what reading all of them would. | in force |
