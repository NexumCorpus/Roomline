# Standing consent and room-roaming metadata policy

An experimental, pure Node source module. It is not a Discord bot, native plugin, live voice adapter, speaker recognizer, or consent collector. Its configured Ed25519 public keys attest statements from a trusted interaction adapter, owner controller and transport adapter; they do not prove the underlying statement. All tests use synthetic identities, no credentials, audio or network.

## Standing one-time informed choice

The independently configured policy binds a single named agent and identity binding, exact guild/application, notice version/digest, control panel and designated rooms with audience classes. A signed standing-grant from a genuine reaction-add or explicit informed choice selects exact designated rooms and join (hear-dot and send-mic) or listen (hear-dot only). expiresAt may be null: the same informed standing choice can remain valid across separate calls in its disclosed scope until revoked or materially changed. There is intentionally no per-call human re-click when the standing receipt remains valid. Remove/revoke from either source withdraws the account's entire current cross-source grant for the named agent. Grants replace rather than union permissions. A later grant must be a genuine new signed interaction with distinct event/interaction refs, never inferred from membership, standing role, name, reaction presence, or stale history.

The owner separately enables/disables each designated room; disabling invalidates applicable bound session metadata. Owner re-enable does not grant participant consent, nor does new participant opt-in restore owner-disabled routing. Either withdrawal invalidates relevant bound session metadata; regrant does not revive the old epoch. A private-owner room requires exactly the owner, irrespective of another person's opt-in.

## Pure API

Run node --test roaming/roaming_policy.test.cjs. Exports:

- initializePolicy(config): exact policy normalization and genesis checkpoint; no files.
- signEvent(kind,payload,keyId,privateKey): domain-separated Ed25519 event; signing key belongs to trusted adapter/owner, never a model.
- appendEvent(config,events,expectedCheckpoint,envelope,now): pure validation of existing signed chain and new <=30-second event; returns exact accepted event and checkpoint without modifying input. A trusted host must persist them and separately retain the new head atomically; no storage/persistence implementation is supplied.
- replayPolicy(config,events,expectedCheckpoint,now): signed historical replay against the externally retained checkpoint; exact prefix must exist. Material policy/key/notice/binding differences require fresh trust provisioning; older grants do not transfer automatically.
- standingStatus(config,events,expectedCheckpoint,account,room,now): direction and independent owner/participant status, never a live permit.
- planTransition(config,events,expectedCheckpoint,sourceSnapshot,targetSnapshot,now): metadata-only proposed room transition using a fresh source snapshot and target snapshot. No automatic start/move, media subscriptions, permissions, delivery or room join.

Configuration shape: schema roomline.roaming-policy.v1; exact guild, owner, agent, agentBinding, app, noticeVersion, noticeDigest, panel {channel,message}, rooms [{room,audience}] (private-owner or shared), and exactly three distinct Ed25519 public key entries {keyId,role,publicKey}, roles interaction-adapter, owner-controller, transport-adapter. Numeric account/room fields are opaque exact IDs; no age or identity inference.

Journal event envelope: schema roomline.roaming-event.v1; kind, keyId, payload, signature. Common signed journal payload: eventId, issuedAt (integer UTC ms), guild, seq, previousDigest. Exact kind-specific fields are validated in the source and fixture tests.

| Kind | Attester | Meaning |
|---|---|---|
| standing-grant | interaction-adapter | Exact account, accountIsBot:false, named agent/binding, source reaction/explicit, unique interactionRef, choice join/listen, matching reaction or null, rooms, notice/version/digest/panel, informed:true, optional expiry |
| standing-revoke | interaction-adapter | Same exact account and agent; source reaction-remove with exact disclosed panel/reaction or explicit-withdraw with null panel/reaction, unique interactionRef; revoke current effective grant across sources |
| owner-room-disable / owner-room-enable | owner-controller | Exact owner, named agent/binding, room; separate control |
| session-bound | owner-controller | Exact owner/agent/room/participant set, new sessionId/epoch, callBinding/routeFingerprint, mode duplex or owner-silent, contextClass, expiry <=115s, sourceEpoch (null initially) |
| session-close | transport-adapter | Same source room/session/epoch/call/route binding, flushed:true and stopReason; permanently retires it |
| room-snapshot | transport-adapter | Fresh <=3.5s exact source closed or target prepared metadata; session/epoch/call/route, mode, participant list, readiness/stop/flush/egress flags, activeSpeaker and attribution/overlap/uncertainty; not a journal event |

A bound target must follow exact signed source close/flush, have a fresh distinct epoch/session and current participant standing consent. A shared duplex target requires public-approved context; private-to-shared additionally requires a fresh call binding. All source context is excluded. The target must be prepared but not transmitting, with exact roster, verified current native-call/route metadata, owner present, and no unexpected egress. Listener-only cannot supply mic; uncertain/overlap or unverified active speaker fails closed. Unassigned speaker allows no input candidate. Owner-silent restricts mic candidate to owner and requires a separately attested private reply route; no public voice output. Potential mic count is a policy annotation, not a subscription or admission.

Even an eligible metadata plan requires fresh real host transport admission. Media, native identity, route/consent/speaker facts, external data-plane races and already dispatched remote playout are not verified. Never use this plan to bypass current authorization or treat a Discord reaction/membership snapshot as consent. The independently retained checkpoint must be current; policy cannot detect revocations omitted before an external checkpoint was advanced.

## Offline demo and MCP

See [roaming guide](../docs/ROAMING.md). The optional read-only MCP tool is host-configured only; it never accepts account, room or path inputs, and never registers a live bot.
