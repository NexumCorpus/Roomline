# Roomline Collaboration Policy

Standalone MIT candidate (license copied from owner's local Roomline candidate), Node 18+, no external packages. No Discord SDK, bot credentials, network, capture, audio, private transcripts, live settings, user-specific IDs or publication. All fixture IDs are fictional and keys are randomly generated for each test. This is a policy library, not a native GPT Dot connector or evidence of live voice.

## Run

```sh
node --test roomline_collaboration.test.cjs
```

Mergeable entry point: `roomline_collaboration.cjs`. A separate integration should bind real verified transport events; never accept model-provided booleans as authority.

## Design and API

- `RoomlinePolicy(config)` accepts an exact guild, owner, Dots role, app, disclosure version/hash, versioned directory of exact Dot account IDs + verified identity bindings, exact rooms/control panel IDs, and attester public keys. No user/store secrets are bundled.
- `signEnvelope(kind,keyId,payload,privateKey)` and `verifyEnvelope(...)` implement bounded canonical JSON and Ed25519 domain-separated signatures. **This authenticates the configured adapter's attestation, not the Discord user or native Dot by itself.** The adapter must establish real external provenance and keep its private key out of any model/tool interface. Owner controller, interaction adapter, transport adapter have disjoint event roles; wrong role/tamper/replay/staleness fail closed.
- `invitation(envelope,now)` accepts role metadata from authenticated member adapter. `invited` means role discovery only; a directory match is separately reported. It grants no mic, voice, private context, or automatic delivery.
- `apply(envelope,now)` accepts owner-signed directory/notice updates, routing grants and withdrawals, or authenticated participant consent/withdrawal events. Participant consent enumerates exact **currently displayed named IDs**, selected subset, notice version/digest, directory revision, room/panel/control IDs, user account, choice and finite expiry. Newly added Dots do not inherit old receipts. Changed identity binding or notice invalidates affected grants. Listener-only never gets mic. Age is neither inferred nor stored; if eligibility is separately required, verify it outside this policy before admission.
- `issueSession(request,signedState,now)` creates an in-process immutable permit if the current verified owner routing grant, exact participant choice, native call/route/existing transport state and room roster all match. One active Dot per room and one active room per Dot. Other present Dots must be known, self-muted and self-deaf. Hard expiry is at most 15 min and never beyond any relevant consent/routing expiry. Owner-silent mode subscribes only isolated owner stream, no room output. No mixed-room audio permitted. A role or current presence never constitutes consent.
- `permitsFrame(permit,frameMetadata,signedState,now)` is per-frame gate. This function accepts metadata only, not PCM. Signed state is ≤3.5s old, bound to active epoch, session ID, call binding, route fingerprint; source speaker must match verified per-speaker stream with no overlap/uncertainty. State sequence/digest rollback revokes permanently, as do route, roster, context, consent, native end or expiry. Frame freshness ≤220ms, monotonic sequence per direction/source. Forged cloned permit, stale frames, unexpected participant or role/context changes cannot resume. Caller must destroy receiver/player/queues on revoke; these pure functions cannot flush real transport buffers. Global network ordering can race, so use restricted room permissions and immediate event-driven teardown as well as per-frame checks.
- `floorAdvice(permit,signedState,signedFloor,proposal,now)` returns a non-transmitting conversation recommendation. Exact verified direct address vs another addressee/overheard topic/unknown invitation; overlap or another active floor silence; independent contribution only after actual intended recipient answers; private/unknown material never public. Proposal is model judgment, not authorization. Even `consider`/`ask` requires fresh real gate and separate delivery decision.
- `handoff(ownerGrantEnvelope,request,now)` produces **metadata-only** interoperable envelope schema `roomline-handoff-metadata/1`: exact origin/target binding, artifact digest (no path), purpose enum, status, evidence status, expiry. Owner-signed one-shot authorization binds exact metadata; private-origin requires explicit metadata scope. `contextIncluded:false`, `autoDeliver:false`, fresh recipient authorization remains necessary. No private context copied, fetched or implied transferable. Metadata can itself be sensitive; don't publish it by default.
- `revokeSession(permit)` is monotonic. `auditSnapshot()` returns a private local immutable audit of metadata, versions, revisions and event IDs; never expose this raw audit publicly. No audio or raw content is recorded by the module.

## Signed event contract

All envelopes are `{schema:1,kind,keyId,payload,signature}`. Payload starts with unique opaque `eventId`, integer `issuedAt` UTC ms, exact `guild`. Additional **exact** fields (no arbitrary text/paths):

| Event kind | Attester role | Bound action |
|---|---|---|
| `invitation` | interaction-adapter | account, bot, observed roles, identity binding; invitation marker only |
| `directory` / `notice` | owner-controller | exact owner, new increasing directory version and named bindings, or new disclosure version/digest |
| `routing` / `revoke-routing` | owner-controller | exact owner/Dot/room, identity binding and notice scope, mode, context scope, finite expiry; revoke separate |
| `consent` / `withdraw` | interaction-adapter | exact originating application/guild/room/panel/control channel/account, bot false, current version/list/selected IDs and join/listen choice; withdraw does not need current notice version |
| `state` | transport-adapter | exact room/session/epoch/Dot/identity/call/route, current roster kinds+flags, sequence, current native/consent/transport/context state, verified per-speaker isolation and active speaker or uncertainty |
| `floor` | transport-adapter | exact room/session/epoch, verified speaker/addressee relationship, current floor and actual recipient response |
| `handoff-grant` | owner-controller | exact origin/target identity bindings, artifact digest, purpose/context class, explicit metadata-only permission and finite expiry |

The test fixture helpers enumerate all exact keys and concrete schema examples. `proposal` and `frameMetadata` are bounded exact inputs only; in real deployment, frame metadata must originate at the trusted transport, not from model text. The policy checks attestations; it never manufactures Discord-origin events or grants itself new permissions. Owner routing for shared room must use an explicitly public-facing or expressly authorized bounded native call/context. PCM cannot classify content; if that context boundary is unknown or changes, stop rather than assume sharing permission. Standing voice consent never covers visual capture, raw private context, arbitrary text transmission, or future Dots.

## Deployment contract and remaining gaps

1. A signed Discord interaction adapter displays the named set and exact processing disclosure, records voluntary Join voice / Listen only / Withdraw, and emits signed `consent`/`withdraw`; role assignment is only display/invitation. No repetitive consent question for unchanged current grants, but public/native route is still separately owner-scoped.
2. Trusted owner controller signs directory/notice and routing grant only after actual authority. Store keys outside model access. Rotate/revoke attester keys by rebuilding trusted configuration and invalidate sessions.
3. A trusted transport signs fresh state from independently verified exact room membership, endpoints, native session and per-source attribution. Existing Discord permissions and narrower actual mode limits apply. No auto-join on role presence, no auto-resume after end. Stop and discard queued media immediately on failed checks.
4. Production persistence is deliberately **not implemented**: atomically store versioned receipt/tombstone/replay and used-session identifiers across restart, protect private audit, enforce retention/deletion and refresh trusted key configuration. In-memory test receipts do not prove crash recovery, event delivery, access or consent. The event replay set is bounded at 100,000 entries per process and fails closed at capacity.
5. Perform explicit harmless qualification of live signed adapter inputs, roster transitions and stop behavior before enabling real audio. DNS/network/device races and Discord egress buffering are not tested by these fixtures. This package does not register a plugin or perform network actions.

26 synthetic adversarial fixtures cover signature tampering/roles, replay, named-set addition/identity change, expiry/notice changes, explicit owner routing, audience boundary, unconsented/isolated owner-only branch, room/floor, stale/reordered frames and state, monotonic revoke, and metadata-only one-shot handoffs. No real IDs, audio, credentials or network.

`metadata-export.example.json` is a sanitized, synthetic handoff envelope illustration, not a grant, signature, real artifact or delivery. Unknown keys, duplicate signed event IDs across types, signed wrong owner/audience, expired grants, tampered fields and mismatched artifact digests are separately tested.
