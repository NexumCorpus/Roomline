# Roomline read-only MCP v5 export

Portable stdio server for explicit supplied-state fixtures. No default host or parent bridge directory, no credential access, no network, no device enumeration, no arm creation, no mutation/stop tool, no automatic registration. A state directory is required.

Run: python -B server.py --state-dir <sanitized-fixture-directory>

The chosen directory may contain permit.json, presence.json, and exact optional sanitized receipt files named in the server. Do not point this export at live permit, secret, credential or private communication storage. In lease fixtures use an attested renewal_key_present boolean, never a renewal key. Metadata is supplied, not independently verified live.

Node.js must be available from the host's trusted PATH for the fixed Room Sense adapter. The model proposal/snapshot is caller supplied; no recommendation can transmit or confer authority. Exact room and account-shaped identifiers supplied to planning are not echoed; a plan digest is not authorization. Optional General aggregate is disabled by default. No API/model clone or native-assistant MCP registration is asserted.

Test: python -B test_server.py; node --test room_sense.test.cjs.

The TTL values displayed by planning tools are schema bounds inherited from the staged profiles, not proof of a qualified live duration. Mode readiness distinguishes packaged private source files from unshipped modes and does not report any adapter or live call as ready. Independent actual-stdio test: python -B test_stdio.py.



### Portable v0.2 corrections

- Private owner mode planning is capped at 115 seconds to match the shipped transport. Room and participant account IDs must be distinct roles.
- Mode readiness exposes `packaged_source_present` only for the fixed, present, regular source bundle. `artifact_presence_ready` and `live_ready` remain false; source presence is not an installed adapter or current consent.
- Route diagnostics describe operator-selected dedicated endpoint roles without prescribing a virtual audio vendor. No device is inspected.
- A supplied silent-mode receipt reporting egress retains its bounded observation under `scope_violation` and an explicit warning, not ordinary successful status. Supplied coarse time uses a bounded timezone label and precision; no exact time, verified timezone, age or current connection is inferred.
- All ten default MCP endpoints remain read-only. Non-private modes in planning are policy descriptions, not shipped transport features.


### Optional durable workroom projection

No workroom directory is discovered automatically. Use separate explicit `--workroom-dir` and `--workroom-trust` alongside the required bridge fixture `--state-dir`. All must be distinct, non-nested. The trusted policy and checkpoint are separately retained; the fixed Node reader verifies the signed public metadata projection on each query. The host operator, not a model, chooses the paths.

Opt-in adds `workroom_summary`, `workroom_decisions`, `workroom_artifacts`, `workroom_handoffs`, and `workroom_provenance` (only provenance takes one exact `record_digest`). Unknown and private digest lookups are equally unavailable. No private content/global chain identifier, artifact bytes, private key, or mutation tool is returned. A prior accepted decision remains historical if supporting evidence is superseded; the projection marks the active dependent result as `evidence_changed_review_required` instead of implying current acceptance.

See [workroom guide](../docs/WORKROOM.md). Test the actual opt-in stdio interface with `python -B test_workroom_stdio.py`; default ten-tool contract is unchanged.


### Optional owner-direction continuity status

The owner-continuity adapter is a separate local instrument, not native ChatGPT memory and not the signed multi-actor workroom. The explicit host launch flags --owner-continuity-dir and --owner-continuity-trust configure a specific journal and independently retained scope/head/optional approved handoff hash. Both must be present and non-nested with the bridge or workroom roots. No path, scope, handoff body or owner content is accepted from an MCP tool caller.

Two read-only queries are added only on opt-in: owner_continuity_scope_status({}) and owner_continuity_resume_status({}). They return counts, resume decision/code, and explicit negative authority/identity/memory flags. They never return the exact owner words, interpretations, progress claims, unknowns, task IDs, source paths, receipt hash or handoff body. Stale journal head, changed private handoff bytes, malformed trust or unapproved scope fail closed. No event intake, append, native registration, memory injection, automatic action or external disclosure tool is exposed.

See [owner continuity integration](../docs/OWNER-CONTINUITY.md); actual opt-in stdio tests: python -B test_owner_continuity_stdio.py. Default ten-tool catalog stays unchanged (workroom and owner continuity are separately opt-in).


### Optional standing-consent roaming plan

Explicitly configure both --roaming-dir (signed host-selected metadata bundle) and --roaming-trust (independently retained exact policy and current checkpoint). The directories must be distinct and non-nested with bridge/workroom/owner-continuity roots. This adds one read-only tool room_transition_plan({}) on opt-in; default ten tools are unchanged. No account, room, snapshot, path, arbitrary effect or consent claim is accepted from the caller. See [roaming guide](../docs/ROAMING.md). Snapshot freshness, exact distinct epoch/session and source stop/flush, independently signed owner permit, current one-time standing consent and absence of private context carry are checked, but no native identity, consent truth, actual room state, live audio or execution is established. No auto-join or live handoff is supported.
