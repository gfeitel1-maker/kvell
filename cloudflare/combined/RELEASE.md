# Synthetic combined preview

Run the offline regression from the repository root with the pinned Node runtime.

```sh
node --test cloudflare/combined/readiness.test.mjs
```

The release tests simulate the build, Git, Wrangler and HTTP using temporary synthetic
files. They cover stale bytes, interrupted and denied reads, wrong targets and recovery.
They do not test Cloudflare access, actual routing or browser workflows.

## Authorized publication only

Reserve the target and a clean checkout for the whole operation. Verify the approved
commit, free access, current 100% version, account and HTTPS workers.dev origin against
the private release record. Export CLOUDFLARE_ACCOUNT_ID, KVELL_COMBINED_VERSION and
KVELL_COMBINED_ORIGIN (no trailing slash) from that trusted source. Use existing
authorized Wrangler credentials, pinned Node and Cloudflare dependencies, Rust with
the wasm32 target and Chrome. Retain the previous combined build from the same record.
Use fresh private output and log paths outside Git.

```sh
node scripts/combined-release.mjs "$approved_commit" "$previous_build" "$new_build" > "$proof"
```

This command builds and checks the synthetic preview locally, checks the current
deployment and previous home page, then deploys once. Keep the JSON lines proof
with the build. Only a zero exit and final verified version allow the separate live
browser checks to begin. Confirm that version still serves 100% if checks are delayed.

Each sweep requests every file except _headers, including retained bundles, through
the canonical route. Each request has a 15 second timeout. Require HTTP 200 and
identical bytes twice consecutively, with 12 seconds between sweeps and six sweeps
maximum. No redirects are followed. The evidence covers one client's observations.
It does not establish global propagation, header policy or screen behavior.

On failure stop. A deployment may already have succeeded. Inspect the active version
and preserve the build, stderr and partial proof before considering any further
separately authorized release or recovery. Never automatically retry the write.
