# MCP repertoire: evidence and authority roadmap

This is a development roadmap. The included portable read-only stdio v2 export currently exposes ten tools by default, with an optional sanitized General receipt reader. These were fixture-tested; all effectful tools are absent, not merely hidden. The broader roadmap below is not an advertised list of installed tools. The native assistant platform has not been shown to register this MCP server directly. A standards-compatible stdio server can be tested in a separate process without proving native-assistant registration, native voice, or permission to act.

Each tool must declare which evidence it returns and which effects it can perform. A local permit, an online bot, and a live native voice call are different facts.

| Candidate | Class | Evidence/authority ceiling | Qualification required |
|---|---|---|---|
| bridge_status | Read-only | Local permit/presence summary; a permit is not a voice connection. No raw configuration, account IDs, keys or audio. | Synthetic stale, malformed, absent, expired and active metadata; explicit fixture directory; stdio round trip. |
| capability_catalog | Read-only | Declared supported, unqualified and blocked features. A named tool is not proof of availability. | Compare schema and actual exposed tools; distinguish missing integration. |
| release_health | Read-only | Manifest and local package-byte consistency; not model capability or runtime liveness. | Tampered and missing fixtures; independent checksum recomputation; no paths or secrets in output. |
| route_preflight | Read-only candidate | Exact dedicated device enumeration. Neither current native-call binding nor cross-route exclusion follows from a friendly device name. | Read-only device enumeration, explicit operator route witness, unsupported/duplicate/default endpoints rejected. |
| audience_status | Read-only candidate | Current bounded roster/scope/epoch and consent evidence status. Do not expose raw participant IDs in public results. | Stale/withdrawn/new-entrant fixtures; no default private fallback; disagreeing records remain unresolved. |
| turn_status | Read-only candidate | Per-account transport role, open/close/accepted frame aggregates and bounded queue age. No transcript or voice identity claim. | Overlap, source mismatch, missing epoch and uncalibrated timestamp refusal; no audio persistence. |
| prepare_profile | Reversible draft candidate | Produce proposed modes/routes and explicit approval requirements only; not a join/installation/change. | Reject ambiguous/unsupported target, generate no credential or effect. |
| validate_consent | Read-only candidate | Verify specifically authorized current receipt and roster; no inferred opt-in, hidden history access or forged authority. | Wrong author/channel/room/scope, expired or withdrawn consent, stale cache. |
| prepare_start | Reversible draft candidate | Validate a fresh explicit native-call and routes witness; propose one bounded run. No action yet. | Missing call or route proof fails closed. |
| start_bridge | Effectful; withheld by default | One authorized exact room/mode/roster/session only. Nothing authorizes accessing another participant's microphone. | Current consent, route witness, actual human-approved start, verified startup, orphan/failure teardown, no automatic fallback. |
| renew_lease | Effectful; withheld by default | A signed local marker may establish integrity and freshness. It does not establish a real addressed native interaction. | Explicit trusted owner/control or independently verified current addressed-turn witness, hard expiry, replay/downgrade/substitution refusal. |
| stop_bridge | Effectful; withheld by default | Revocation of the exact current permit; not proof of child/device/network silence. | Scope/epoch match, race-safe no wrong-file deletion, controlled process/queue teardown, bounded silence verification. |

Read-only should be the default registration. Effectful tools require explicit supported authority and a distinctly enabled capability, not a tool result, inferred owner mood, or a generic saved preference. Do not use an account's speech merely because packets are available. Private context stays outside a shared audience unless an independently authorized exact disclosure is made through an appropriate channel.

## Expansion sequence

1. Portable, synthetic-state stdio qualification; strict schemas and actual tools/list verification.
2. Read-only current-state integration using an explicitly selected local directory and narrowly documented metadata only.
3. Independent assessment of consent, participant and route freshness.
4. Effectful start/stop with separate authority and observed teardown. No hidden native endpoints.
5. Optional bounded renewal and richer native handoff. If a trustworthy current-call witness is unavailable, remain operator-driven.

Each released manifest identifies which of these steps actually passed and which remain blocked. The roadmap is not an installable voice-bridge claim.

