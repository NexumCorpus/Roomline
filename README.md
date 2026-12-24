# Roomline
### Discord voice bridge for native assistants — experimental source alpha

**Version:** 0.5.1-alpha.1 · experimental source alpha · independently built and offline-tested

Roomline transports the **existing voice of a native assistant call** into an explicitly authorized private Discord conversation. It does not create a different assistant, generate speech, expose a hidden assistant endpoint, or claim an official integration or affiliation with OpenAI, Discord, or any audio-device vendor.

This source candidate has independent, separately scoped parts:

| Component | Included scope |
|---|---|
| Policy core | Local consent, exact roster, epochs, speaker floor, source/turn metadata, audience boundaries and bounded timing summaries |
| Read-only MCP v2 | Supplied-state planning and status, advisory Room Sense; ten default tools, optional sanitized receipt, and five opt-in public signed-workroom queries. No native registration, live connection check, workroom append, stop/start/arm/renewal tool |
| Optional Windows transport | Source-only private owner duplex, stable endpoint identity, redacted metadata preflight, locked cached build, explicit revoke. Not public/group/silent or unattended |
| Collaboration policy | Signed adapter-attested invites/grants, scoped session/floor policy, one-shot metadata-only handoff. No live event mapper or persistence |
| Durable workroom | Signed shared metadata, retained external checkpoint, actor-role boundaries, artifact references, targeted handoff/acceptance and recovery across processes |
| Workroom reader | Opt-in verified public-only projection: unresolved work, artifact assertions, handoffs, exact digest lookup; no effectful MCP tools |
| Operator onboarding | Read-only prerequisite plan and separately explicit cache-only isolated install with independently trusted manifest, no live setup |
| Owner continuity | Scoped owner-source assertions and partial corrections, independently anchored local journal and private handoff; optional metadata-only resume status, not native memory |
| Standing consent and roaming policy | Exact disclosed reaction/explicit opt-in, independent cross-source and owner revocation, fresh separate session and signed room-transition plan; no live movement |
| Developer workflow | Source integrity, runtime doctor, synthetic quickstart with optional MCP stdio, durable two-writer demo, fixed test orchestration |

No credentials, actual account IDs, media, call transcripts, installed dependencies, active arms, personal config or binaries are included.

## 0.5.1 reliability patch

[Release notes](docs/PATCH-0.5.1.md): bounded, rate-aware private-owner startup metadata verification and bounded atomic workroom HEAD replacement under existing writer lock. No new live voice or native connector modes.

## Offline quickstart

From the extracted source tree (Node.js >=22.12):

    node tools/roomline.cjs validate --strict
    node tools/roomline.cjs doctor
    node tools/roomline.cjs capabilities
    node tools/roomline.cjs quickstart
    node tools/roomline.cjs test

No credentials, installation, Discord bot, virtual device, native call or network are needed for the policy quickstart. It exercises explicit fixture admission, rejects an unapproved source and stale epoch, revokes on a roster change, and denies private history without separate access. The JSON result lists actual passed checks, not media observations.

Python >=3.10 enables the read-only MCP tests and `quickstart --mcp`, which actually exchanges JSON-RPC with the local fixture server and verifies six additional checks; use `test --node-only` to knowingly omit them. The optional Windows adapter build can be attempted offline with cached npm and locked .NET dependencies via `test --windows-adapter`. It performs the dedicated offline build and synthetic self-tests in a temporary source copy and never opens devices. An unavailable SDK/cache or missing runtime is reported as blocked or failed, not as a pass. `doctor` checks only local runtime versions and source integrity.

Use `--json` for a compact single-response machine interface. Exit 0 means the requested offline operation passed, 1 means failure or blocker, 2 means invalid CLI usage. `validate --strict` is intended for clean distributions; ordinary validate ignores only known build/dependency directories and the local onboarding receipt without trusting it, not arbitrary local state. Neither hashes nor the doctor establish publisher authenticity or live readiness.

See [developer workflow and extension contract](docs/DEVELOPER.md), [product capability manifest](product-manifest.json), and the portable core instructions below.

## Continue a workroom across processes

    node tools/roomline.cjs workroom-demo --json

This disposable, fictional exercise starts one signed actor, closes that process, then starts a distinct actor six fixture days later. It verifies retained checkpoint ancestry, reads the shared fixture artifact digest, accepts the exact handoff once, records a replacement result, and leaves owner judgment unresolved. It refuses wrong-recipient acceptance, duplicate acceptance, owner-only decision and private read. It is not a live native assistant connection or permission transfer. The actor processes are trusted local fixture adapters; signed rules are not OS isolation.

The optional read-only MCP workroom interface requires an explicitly selected journal **and** a separately retained trust directory. The public projection excludes private records and global chain details, distinguishes signed assertions from independently verified bytes, and marks accepted historical decisions that rely on changed evidence as review-required.

See [workroom guide](docs/WORKROOM.md) and [onboarding guide](docs/ONBOARDING.md). Operator onboarding is a plan by default. Explicit cache-only install requires an independently trusted source digest and a new isolated target; it does not configure audio drivers/routes, acquire permissions, register the assistant or qualify live voice.

## Owner-directed continuity after interruption

    node tools/roomline.cjs continuity-demo --json

The 12-check fictional exercise preserves two scoped source segments, reopens via a fresh child, leaves an unrelated task correction outside the current scope, and shows one corrected/one retained intent after an explicit partial correction. It refuses a stale retained head and a non-owner correction. It never acquires action or disclosure authority.

The [owner continuity guide](docs/OWNER-CONTINUITY.md) describes explicit owner-approved checkpoint adoption and two optional metadata-only MCP queries. The host pins a separate scope/head and exact approved private handoff hash; callers cannot supply paths or content. This is an unkeyed local hash chain with an external anchor, not the signed workroom, native memory, identity, progress or completion proof.

## Disclosed standing consent and room transition planning

    node tools/roomline.cjs roaming-demo --json

The fictional plan demonstrates one-time informed consent for exact named agent, directions and designated rooms, separate owner session authorization, source close/flush and fresh prepared target. No human re-click is needed for the unchanged current standing grant; no automatic join, speaker subscription, private context carry or voice transmission is authorized. Withdrawal from either reaction or explicit source revokes the effective grant. Current owner control remains separate.

See [roaming guide](docs/ROAMING.md) for the one optional metadata-only MCP tool with independently retained host policy/current checkpoint and fresh signed state. The shipped Windows adapter remains private-owner-only; the plan is not a public roaming transport or native registration.

## Try the portable core

Node.js >=22.12.0; no package installation needed for this section.

    npm test

Optional read-only MCP uses Python 3 and a trusted Node.js PATH:

    python -B mcp/test_server.py
    python -B mcp/test_stdio.py
    node --test mcp/room_sense.test.cjs

For the optional Windows transport, follow [its separate README](transport-windows/README.md). It requires Windows, Node 24, .NET 10 SDK, pinned Discord bot voice dependencies, virtual audio routing separately configured by the operator, and an explicit private-room setup. Source was built from a clean copy using cached dependencies offline and tested without opening devices. **Do not launch against a real call until the integration gates are independently qualified.**

## Why the architecture

- **Dedicated audio paths:** no desktop-wide loopback; only consented source audio enters a native microphone.
- **Exact room and roster per epoch:** no fallback, permission widening, or automatic reconnect. Roster changes or consent withdrawal invalidate the run and flush queued audio. Already dispatched media cannot be recalled.
- **Bounded human turn handling:** the policy core supports group floor arbitration; overlapping or uncertain audio is suppressed rather than mixed. The included transport is private owner-only, not a group adapter.
- **Shared audience scope:** earlier private conversation history is not an approved source for shared replies. Public rooms have a newcomer race that membership checks cannot eliminate.
- **Account attribution is not voice recognition:** delivered frames from an account do not prove who spoke or that the native assistant knows the account name.

## Observed vs unproven

A separate development prototype demonstrated audible native-call duplex operation and multi-account reception under manually verified routing and participant conditions. The portable source package has **not** been live-tested.

Offline checks passed: 5 policy-core suites; 23 Room Sense fixtures; 29 Python MCP cases including 12 real stdio cases; 21 Windows transport Node tests (including 10 startup verification fixtures); 9 PCM/arm plus 8 endpoint-policy .NET groups; 26 collaboration fixtures; 23 durable workroom ledger fixtures and 7 atomic replacement tests; 3 workroom reader tests; 12 onboarding/packet fixtures; 15 owner continuity fixtures; 16 roaming policy fixtures; 8 developer-workflow tests; 9 policy and 6 MCP quickstart checks plus a 14-check signed workroom demo 12-check owner continuity demo and 10-check roaming demo. A clean cache-only dependency install, pinned dependency imports, .NET build and PowerShell syntax parse also passed. A separate explicit v0.3 staging qualification built an isolated target, verified 3,156 recorded build artifact hashes on reuse (no writes), then ran the installed 14-check workroom demo; no native registration or actual routes were verified. No suite joins Discord, captures or plays device audio, or calls a model. Independent standing consent/roaming acceptance passed 41/41, including private-owner exact roster and owner-silent guest-source denial. Independent owner continuity acceptance passed 12/12 on integrated source, including exact partial correction; independent durable workroom acceptance passed 18/18 and integrated week-style acceptance passed 20/20, including actual MCP public/private/tamper checks and downstream review after evidence changes.

Native utterance-clock calibration, general speaker-name recognition, continuous native-call awareness, audio route exclusivity, perfect shared-context isolation, newcomer exclusion, and end-to-end live latency remain unestablished for this package. An online bot or installed decoder is not proof that media crossed the bridge.

See [integration contract](docs/INTEGRATION.md), [release gates](docs/RELEASE-GATE-MATRIX.md), [MCP roadmap](docs/MCP-ROADMAP.md), [MCP instructions](mcp/README.md) and [release manifest](release-manifest.json).

**Status:** experimental v0.5 source alpha with an optional buildable private transport; not production-ready, a certified native connector, or a qualified live deployment. The exact distributable has not been live-tested.

**License:** [MIT](LICENSE), copyright (c) 2026 Nexum Corpus. Third-party dependencies are not bundled and retain their respective licenses; the MIT license applies to the authored Roomline source and documentation. This is an independent project, not an official integration or affiliation.
