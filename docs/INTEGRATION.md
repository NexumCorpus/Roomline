# Integration contract and milestones

Roomline is an authored policy core surrounding a host-operated audio transport. Host facts must come from trusted, current observations; a true boolean constructed by a model cannot confer consent or authority.

## Components

- LinkGate validates mode, exact target room, current roster, distinct route labels, explicit microphone/listener opt-ins, local owner control, epoch and expiry. Call update and permit before each delivery. Revoke and flush on relevant changes. Subscribe only to admitted accounts.
- SpeakerFloor arbitrates a private consented group: one active account turn, bounded 20-ms frames, source provenance and overlap suppression. Owner control path does not seize the speech floor. The private-room arm cannot be reclassified as public. A public-specific adapter must preserve the arbitration while explicitly validating public scope rather than claiming it is private.
- AudienceSession is a response-scope policy for a worker handling native-assistant delegated requests. Transitions require stopping/flushing old transport and a fresh operator-confirmed call tag. Shared replies draw on current shared dialogue and safe public sources. Private access requires actual separate authorization. Call tags are local correlation markers, not official platform identifiers.
- TurnSidecar retains short-lived, bounded, in-memory exact-source metadata. Do not persist or publish account IDs. Calibrated utterance spans can match only a unique delivered interval; transcript arrival timestamps, incomplete windows and uncertain clocks remain unassigned.
- qualifyTurnWitness checks an independently observed ordered declared-alias/challenge exchange against transport evidence and native observations. Synthetic matches are not live qualification.
- DelaySummary is a fixed histogram of local received-frame to accepted-delivery delay. It does not measure native perception, model response, or audible round trip.

## Optional private Windows adapter and future data-plane integrations

The separate transport-windows source candidate covers manually armed private owner duplex only; no public/group/silent/lease modes are packaged. A host adapter should verify the exact authorized bot identity and channel through supported Discord APIs, subscribe only to gate-approved streams, and qualify encrypted receive from actual media. Use a maintained compatible bot voice library, not automated user accounts.

The development prototype used a Discord.js voice stack with DAVE-capable dependencies, Windows WASAPI render/capture and isolated virtual audio devices. A future adapter should pin and audit versions and use only user-visible device selections.

Duplex connects: Discord per-account receive → qualified source decoder → floor queue → dedicated native microphone; genuine native selected speaker → dedicated transport receive → bounded queue → Discord Opus player.

Use dedicated endpoints, not default system mix. With a 40-ms capture callback producing two 20-ms frames, let the Discord player's demand clock drive outgoing frames, not a competing interval and prefilled raw-audio transformation. Expire stale queued frames and check the epoch at ingress and delivery. No raw audio logging or persistence.

In silent mode the outbound path must not exist: no player, outgoing encoder or native-output capture. Verify bot self-mute at each delivery. Only the owner microphone subscription is admitted, even if other present accounts previously opted into shared calls.

Already accepted platform or device-buffered audio cannot be recalled. Stop all local queues and streams on revocation, and independently verify audible silence. No guaranteed automatic native-call end event exists in this core; revoke manually at call end or route change, with expiry as backstop.

## Public rooms and root handoffs

A public check establishes a current roster, not future audience membership. A newcomer could hear already-dispatched audio before membership notification. Private room consent isn't public distribution consent. Every shared-output participant must consent to the exact audience; the owner must explicitly acknowledge public-join risk.

On private/public switch, stop old transport, clear scope, require a fresh appropriately scoped call, and re-arm only with exact roster and opt-ins. If audience scope is unresolved, do not retrieve or send private material. This protects worker-delegated actions; the policy cannot guarantee the native application's direct speech never discloses memory.

For low-latency metadata publish a bounded private snapshot only on turn open/close/revoke, off the audio path. Never serialize speech, PCM, credentials or transcript content. An addressed worker may read current audience and source provenance. Without an independently calibrated native utterance span, do not infer speaker identity from nearby timestamps. Missing, expired or inconsistent metadata means unresolved, not private.

## Milestones

| Stage | Status here | Required to promote |
|---|---|---|
| M0 — Policy core | Offline fixtures pass | Exact consent, roster, role, mode, TTL/epoch, overlap/uncertainty and stale metadata rejection |
| M1 — Transport/device adapter | Private owner-only Windows source, stable endpoint identity and redacted metadata receipt; clean locked cache-only build/self-tests pass | Independent source review, supported OS/device and bot setup, no live action before authorization |
| M2 — Owner-only native call | Local prototype observed; package unqualified | Private consent, audible round trip, native conversation continuity challenge, route/disconnect negatives |
| M3 — Group native call | Local prototype observed; package unqualified | Exact roster, per-account reception, overlap suppression, newcomer/revocation test, audience isolation |
| M4 — Silent mode | Offline policy coverage here; no silent adapter included | Owner-only input, no outgoing player/capture, private reply, no other subscriptions |
| M5 — Native handoff integration | Portable read-only stdio MCP fixture checks passed; native registration and live handoff unqualified | Supported interface, current audience, calibrated utterance clock or unassigned speaker, independent evidence |
| M6 - Distribution | MIT-licensed experimental v0.5.1 source alpha; remote status documented by GitHub release | Portable adapter, dependency review, leak scan, manifest, and independently verified remote release; no live qualification implied |

| M7 - Collaboration | Pure signed adapter-attested policy and 26 offline fixtures; no live mapper or persistence | Independently trusted event mapping, durable replay/tombstone boundaries, actual consent/native identity and fresh recipient authorization; metadata-only handoff cannot auto-deliver |

| M8 - Durable workroom | Local signed metadata journal with independently retained checkpoint; process/restart, handoff and correction fixtures | Actual agent-key binding, separately trusted checkpoint retention, native identity, artifact-byte verification when authorized, OS isolation and recovery policy |
| M9 - Operator onboarding | Advisory plan plus explicit isolated cached installation/reuse verified on staging machine | Independent source digest and runtime qualification on the actual target; no live route/consent or native registration implied |

| M10 - Owner continuity | Local scoped owner-event assertions, independently pinned unkeyed chain and private handoff hash; 12-check interruption/correction demo and optional two metadata-only MCP queries | Independently trusted source/owner attribution, explicit approved scope and checkpoint retention, current authorization for each effect; no native memory or completion proof |

| M11 - Standing consent and roaming | Signed synthetic reaction/explicit informed receipts, cross-source and independent owner revocation, external checkpoint replay, fresh source/target plan and read-only MCP fixture | Trusted real interaction/transport mapping, current retained revocation checkpoint, actual native call/route/speaker/consent, separate admission; no new public/silent transport or automatic movement |

0.5.1 patch: bounded startup read verification guards the existing private-owner metadata preflight; exact prior/staged-byte replacement guards the trusted-local workroom HEAD under its existing writer lock. Neither adds an actual recurring reaction monitor, new live room mode, general external compare-and-swap, or indefinite voice qualification. See [patch notes](PATCH-0.5.1.md).

No milestone promotes another just because a hash, file, login or test exists. The included private transport still requires independent end-to-end live qualification; broader live modes are outside this alpha.


