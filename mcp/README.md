# Roomline read-only MCP v2.1 export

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
