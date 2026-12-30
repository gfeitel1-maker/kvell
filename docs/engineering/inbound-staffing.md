# Preview an incoming staff list

The combined staffing module can check a file or a decoded API batch before review.
This is an offline host interface. No installation enables a connector, receives requests,
saves jobs or links people through it. Windows and Salesforce have no adapter.

Call [previewStaff](../../cloudflare/combined/inboundStaffing.ts) with a fresh host context and the
input as separate arguments. The installation authenticates the actor, checks current access
and issues a previewStaff grant for that installation, department and source. Pass null when
access is unavailable. Resolve the department profile, roles and actual group names locally.
Omit the Unassigned placeholder. Never derive permission or identity from an input row.

- For **file**, pass the existing tab-separated staff import text. It accepts up to 100 rows
  and 24,000 characters. Use Name, Job / role and optionally the department's placement
  heading. Labels resolve case-insensitively only when unique.
- For **api**, map the provider data to the [version 1 preview format](staff-preview.md).
  Pass parsed JSON with exact role and group labels. Enforce payload limits and reject
  duplicate keys before decoding. Send at most 500 rows. For example,
  `{"version":1,"staff":[{"name":"Sky Blue","role":"Counselor"}]}`.
  Leave out IDs, permissions, dates, repeating schedules and private fields.

Both routes cap names at 75 UTF-16 code units and labels at 256 UTF-8 bytes.
A missing placement leaves the job unassigned. A denied or invalid result returns no rows.
For check, correct the indicated one-based row and field, then resubmit the entire batch.
A review result carries a fresh normalized batch. This adapter does not invoke the Rust
access check or authorize a save.

Keep verified identity evidence inside the host. For this exact input only, supply the
one-based data row numbers with verified matches as verifiedMatches. They return as
pendingHumanConfirmation. Namesakes stay separate. Every link requires a separate
authorized human decision, even with a verified ID. Declining leaves jobs separate.
Never use preview row numbers as durable identities or carry them across edits.

Run `node --test cloudflare/combined/inboundStaffing.test.mjs` from the repository root
with the pinned Node runtime. The synthetic checks cover refusal, correction and replay.
They use no account, network, local database or persistent test data.

## Host request adapter

Call `previewStaffRequest(request, authenticate)` in a trusted host. No route is registered.
The asynchronous authenticate callback receives request headers. Verify the session, resolve
the intended installation and department independently, then return the API host context
with a fresh grant and an asynchronous matches(batch) function. Return null on denial.
Do not trust identity or scope headers as proof of access. The adapter checks the grant
before consuming the body. The matches function receives only this request's validated
batch and returns one-based row numbers, or an empty array for no verified matches.
Keep that lookup scoped to the authenticated installation and exact rows. Never infer a
match from a name. Throw on lookup failure.

Send POST with application/json in UTF-8 and no content encoding. The adapter checks
declared size and streamed bytes against 1 MiB, rejects duplicate keys and disables
response caching. Expect 405 for the wrong method, 415 for unsupported media, 413 for
oversize input, 400 for malformed data or rows requiring correction and 403 for denied
access or a failed host lookup. A 200 response means the batch awaits human review.
