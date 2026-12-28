# Check a staff list before importing it

This experimental module checks proposed staff for one department without reading or saving
staff records. There is no public endpoint, credential, deployment or permission to write.
It is kept out of the production record keeper. Its two callers are the Rust integration test
and a separate synthetic preview. Run the repository check from core/engine with
`cargo test --locked -p kvell-door --test staff_preview`.

## Inputs

The host supplies the current center's [access records](access-question.md), authenticated user,
center-local day and **one** department resolved in that same center. Its part ID, role choices
and group labels come from the host. Never construct these arguments from caller-supplied
claims. A role describes a job and grants no access. A host must separately scope any connector
to its organization and operation before it invokes this check. Do not expose it over HTTP
without authentication, request limits, duplicate-key rejection and audit controls.

The spreadsheet or inbound adapter submits the same parsed value to
`core/engine/door/src/staff_preview.rs`. Version 1 is a preview contract.

```json
{"version":1,"staff":[
  {"name":"Robin West","role":"Unit head"},
  {"name":"Drew Fox","role":"Counselor","group":"Acorns"}
]}
```

Send 1–500 rows. The only row fields are name, role and optional group. Each label is nonblank
text up to 256 UTF-8 bytes without control characters. Match the exact configured role and group,
including case. An ambiguous match needs correction. An omitted, null or empty group leaves the
person unassigned. No day, recurrence, ratio or destination. Names are display text only.
A later save must use a separate stable identity and recheck authorization and current records.

## Results

- **denied** — same response for every refusal, before any batch details. Uses the existing open
  question including inherited positions, dated access, removals and broken hierarchies.
- **invalid** — bad envelope, unsupported version or batch size. No rows processed.
- **check** — correct the listed one-based rows. Each issue names row, name, role or group.
  A row issue means a malformed record or unexpected field. No submitted names appear in issues.
- **ready** — no issues. Both check and ready include count, unassigned and issues. Unassigned
  counts rows of the expected shape without a group, even if a different field needs correction.

A repeat check changes nothing. A ready result cannot be exchanged for write access.
