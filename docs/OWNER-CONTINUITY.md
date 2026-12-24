# Scoped owner continuity across interruptions

The owner-continuity module is a local private machine instrument for preserving explicitly approved task-level directions. It is independent of the signed multi-actor workroom and the optional private voice transport. Its hash chain is **unkeyed**; an independently retained head is the trust anchor. The module does not authenticate owner identity, verify progress claims, infer semantic conflicts, alter native memory or confer action/disclosure authority.

## Reproduce without native calls

    node tools/roomline.cjs continuity-demo --json

The disposable 12-check fictional exercise creates two independent source segments in one scope, saves a private handoff, reconnects through a fresh local child reader, and revises an unrelated scope without invalidating the handoff. Then it records an exact partial correction, refuses the old retained head, and explicitly advances the fixture host's independent anchor. The returned resume status says one scoped direction changed and one was retained; fresh review is required. Context readiness never authorizes a next action.

For a persistent synthetic fixture only, provide a new absolute destination:

    node tools/owner-continuity-demo.cjs --fixture-dir <new-absolute-directory>

This deliberately saves only fictional local journal and trust files. It refuses an existing destination. Do not use real owner words or private chat in a public demonstration.

## Owner-approved adoption

1. Obtain explicit owner approval for the **specific task scope and relevant checkpoint**. A trusted host adapter supplies each actual source event attribution, exact segment of the owner's words, and separately stored interpretation. Do not treat a model proposal, whole conversation import, adjacent task, or generic preference as an owner instruction.
2. Use the local module's documented append and handoff APIs under appropriate authorization; retain the exact current journal head independently in a separate trusted location. A correction must cite the exact active receipt in the same scope/key. Never copy an untrusted journal's claimed head into the independent anchor merely to make it pass.
3. The operator may approve the exact private local handoff file for metadata-only review. In a distinct, non-nested trust directory, retain fixed UTF-8 JSON owner-checkpoint.json with fields schema (roomline.owner-checkpoint.v1), scope (exact workroom and task labels), expectedHead (64 lowercase hex from the independently retained head), and handoffSha256 (64 lowercase hex of the exact approved handoff.json bytes, or null for scope-only status). Use normal compact or two-space JSON. Put the approved handoff in the same trust directory; it is never returned by the MCP adapter. Protect this local private storage.
4. After interruption, query the scope and resume status. If the head has changed, reverify the exact new receipt and explicitly update the independent anchor only when authorized. If a partial correction affects the scoped handoff, review that specific change and retain unaffected intent. Review conflicts rather than fabricating a winner. If no current authorized direction exists, do not infer one.
5. Even context-ready means only that the local context matched. Obtain any required new authorization for execution, external effects or disclosure. A read-only metadata result is not completion evidence or permission.

    node tools/owner-continuity-read.cjs --store-dir <absolute-journal-dir> --trust-dir <absolute-trust-dir> scope-status
    node tools/owner-continuity-read.cjs --store-dir <absolute-journal-dir> --trust-dir <absolute-trust-dir> resume-status

To opt in to the two local MCP queries independently of workroom or voice state:

    python -B mcp/server.py --state-dir <empty-bridge-fixture-dir> --owner-continuity-dir <absolute-journal-dir> --owner-continuity-trust <absolute-trust-dir>

owner_continuity_scope_status({}) and owner_continuity_resume_status({}) accept no arguments because the host selects the exact scope/file/expected hash. They return only bounded counts, resume decision and reason code, plus explicit negative identity, private-content, memory, disclosure and execution flags. The host-approved handoff hash is checked on each resume query; stale/tampered journal or handoff fails with no private content. No mutation or native registration is available. The underlying local dormant-question APIs are not exposed by these MCP tools and create no automatic task or schedule.

Power-loss durability, OS access isolation, source identity, native integration, and protection of the independent anchor require separate trusted operational controls. This source alpha does not provide those proofs.
