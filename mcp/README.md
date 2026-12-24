# Roomline read-only MCP v2 export

Portable stdio server for explicit supplied-state fixtures. No default host or parent bridge directory, no credential access, no network, no device enumeration, no arm creation, no mutation/stop tool, no automatic registration. A state directory is required.

Run: python -B server.py --state-dir <sanitized-fixture-directory>

The chosen directory may contain permit.json, presence.json, and exact optional sanitized receipt files named in the server. Do not point this export at live permit, secret, credential or private communication storage. In lease fixtures use an attested renewal_key_present boolean, never a renewal key. Metadata is supplied, not independently verified live.

Node.js must be available from the host's trusted PATH for the fixed Room Sense adapter. The model proposal/snapshot is caller supplied; no recommendation can transmit or confer authority. Exact room and account-shaped identifiers supplied to planning are not echoed; a plan digest is not authorization. Optional General aggregate is disabled by default. No API/model clone or native-assistant MCP registration is asserted.

Test: python -B test_server.py; node --test room_sense.test.cjs.

The TTL values displayed by planning tools are schema bounds inherited from the staged profiles, not proof of a qualified live duration. Mode readiness always reports adapters absent from this package. Independent actual-stdio test: python -B test_stdio.py.

