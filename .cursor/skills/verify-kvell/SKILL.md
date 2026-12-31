---
name: verify-kvell
description: Use after Facilities preview changes to check week navigation, eligibility, Undo and technician records in local Chrome.
---

# Verify Kvell

## When to use

Check a Facilities change in the local Chrome preview.

## Inputs

Isolated build, pinned tools, Chrome and a private evidence directory.

## Allowed changes

Write only temporary preview data and local evidence.

## Execute

### Launch

Start at the repository root in an isolated checkout. Use the exact Node version in
`.nvmrc`, installed root and Cloudflare dependencies, the pinned Rust toolchain
with `wasm32-unknown-unknown`, and Chrome. Set `KVELL_CHROME` to the browser
executable outside the default macOS Chrome installation. Use a private,
writable project evidence folder outside Git.

```sh
mkdir -p ../verify-proof
node .cursor/skills/verify-kvell/drive.mjs doctor ../verify-proof
```

Each invocation builds a fresh site using `node cloudflare/combined/build.mjs`
with a private output directory and `--only facilities`. It starts its own
loopback server and throwaway Chrome profile on separate automatic ports.
No sign-in, database or migration is required. The fixture opens on Monday,
December 7, 2026 in New York using the screen check clock. `READY Facilities`
means the browser rendered the expected five dates in the correct edition.
The command tears itself down. Use separate checkouts for concurrent builds.

### Doctor

Run the launch command again whenever the app looks wrong. Doctor reads the
fresh UI without editing staffing. It checks Node, the navigated server URL,
Facilities identity, week length and first date. Require `PASS doctor` and a
zero exit. Inspect the recorded checkout changes before attributing results
to a revision. No existing browser or deployed site is used.

### Drive

```sh
node .cursor/skills/verify-kvell/drive.mjs all ../verify-proof
```

Use [the feature map](features/README.md) for the three individual commands.
The driver uses Kvell's `skills/tools/browser.mjs` and Chrome input events.
It moves through visible controls across shadow roots. It checks the exact
Plant room gap, allowed and refused choices, the changed staff cards and
their restoration. Each journey also runs independently from the seeded home.
This desktop smoke test does not establish mobile, hosted, shared-room,
persisted installation, Salesforce or Windows behavior.

### Evidence

Keep the printed run folder. Save the invocation, stdout, stderr and exit code
in the private change record. Review `trace.jsonl` for revision, local changes,
runtime, viewport, requests, input sequence and outcomes. Each observed step
has a PNG and Chrome accessibility tree JSON under the same name. Verify both
the action and visible result. The driver blocks and reports requests outside
its own GET-only site. Check for the JS and WASM reads, no external calls,
and no writes. No delivery or provider APIs are exercised. For saved changes
in a separate authorized installation require a fresh read after reopening.

### Cleanup

On normal exit or a failed assertion the driver closes only the browser and
server it created and removes that run's scratch directory. Confirm
`"clean":true`, preserved screenshots, and the expected `passed` entry.
A nonzero exit or missing artifacts means incomplete proof. If interrupted,
inspect the printed directory and exact profile ownership before cleanup.
Never kill by process name or remove the proof folder.

### Helpers

`drive.mjs` is the sole executable. The commands above run doctor and the
complete mapped set. Rerun the affected feature after corrections and update
its entry when navigation or seed requirements change.

## Verify

Compare week navigation, eligible coverage, Undo and technician records against the expected results below.

## Recover

Capture the failed step before cleanup. Fix missing prerequisites and repeat from a fresh fixture.

## Hand back

List the revision, viewport, failed journey and evidence location.
