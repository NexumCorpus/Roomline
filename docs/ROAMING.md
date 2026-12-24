# Room transitions with disclosed standing consent

Run the fictional 10-check disposable plan:

    node tools/roomline.cjs roaming-demo --json

It demonstrates the same once-informed reaction/explicit consent across designated rooms, an independent owner session permit, closed and flushed old epoch, prepared target with fresh call/route metadata, listener-only guest, cross-source withdrawal, and revoked checkpoint rollback denial. It creates no actual room, joins no call, and transports no media. Source assertions are signed adapter fixtures, not real external facts.

The [policy module](../roaming/README.md) has the full exact event and local read-only/replay contract. A future trusted Discord interaction adapter may record a real explicit reaction-add or explicit response only after displaying the named agent, exact media directions, designated room/audience, notice version/digest and withdrawal method. Do not repeatedly ask for human re-clicks when the same valid standing grant remains unchanged. Withdrawal or material change stops that permission; a new genuine informed choice is necessary to restore participant consent. Owner routing authority and current native-call/session readiness remain independent.

## Optional MCP plan

A host operator may configure fixed, distinct, non-nested directories:

    python -B mcp/server.py --state-dir <empty-bridge-fixture-dir> --roaming-dir <absolute-bundle-dir> --roaming-trust <absolute-trust-dir>

The bundle directory contains only the selected metadata file roaming-bundle.json with exact fields events, sourceSnapshot and targetSnapshot. The separately retained trust directory contains roaming-policy.json (public keys and exact policy) and roaming-checkpoint.json (current retained chain head). Use standard compact or two-space JSON. The MCP reader requires the verified current journal head to match that independent checkpoint, not merely an earlier valid prefix. The trusted host must advance that checkpoint independently after new events/revocations; never copy an untrusted claim just to make it pass. Both transport snapshots must be no older than 3.5 seconds; even an unchanged file eventually fails stale. This package does not supply real adapter mapping, atomic durable persistence, checkpoint retention, live event delivery, or native connection.

Opt-in advertises one read-only tool, room_transition_plan({}). No model-supplied room, account, snapshot, path, arbitrary command, or consent flag is accepted. The result gives phase/audience counts, current scope and source/target metadata conditions, explicit required separate transport admission and negative join/transmit/deliver/execute/identity flags. No raw individual account IDs, private context or audio is returned. An eligible metadata plan is not a verified live transition or permission to start voice.

To retain a fictional test bundle briefly:

    node tools/roaming-demo.cjs --fixture-dir <new-absolute-directory>

The generated random fixture private signing keys are never saved. The fixture includes only synthetic signed metadata/public trust config, not actual Discord IDs or audio. Because snapshot age is intentionally bounded, a saved fixture quickly becomes stale; do not edit timestamps or recompute a forged signature. Recreate a fresh disposable demo instead.

The packaged Windows transport remains private-owner-only and independently unqualified for live deployment. A shared-room or roaming metadata plan does not add a public/group/silent voice adapter or imply actual native plugin/MCP registration.
