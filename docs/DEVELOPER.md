# Roomline developer workflow

This development candidate starts from the exact published 0.5.0-alpha.1 commit `7a01e82504633237c4914d9f6245b58b60681713`. No active install is modified. It builds on portable policy, supplied metadata, and optional Windows transport as independent modules.

## Choose the least-powerful command

| Command | What it does | What it cannot prove |
|---|---|---|
| `node tools/roomline.cjs capabilities` | Reads verified declarative module inventory and claims | No access, installation or live capability |
| `node tools/roomline.cjs validate --strict` | Re-hashes each listed file, checks missing/extraneous files and module graph | No publisher signature or supply-chain audit |
| `node tools/roomline.cjs doctor` | Probes local Node, Python and .NET versions; does not install anything | No bot access, endpoint isolation, current consent or connected call |
| `node tools/roomline.cjs quickstart` | Executes nine fictional admission/revocation/audience assertions | No media, native identity or real consent |
| `node tools/roomline.cjs quickstart --mcp` | Adds six real local MCP stdio checks with a temporary empty state directory | No live observation or mutation |
| `node tools/roomline.cjs workroom-demo` | Two fictional independent writer subprocesses, trusted checkpoint extension, handoff and review-state checks | No live calls, private data, external execution or authority transfer |
| `node tools/roomline.cjs continuity-demo` | Scoped synthetic owner context, exact partial correction and retained adjacent directive via fresh local child | No actual owner identity, native memory, verified progress or authorization |
| `node tools/roomline.cjs roaming-demo` | Fictional signed standing scope, cross-source withdrawal, fresh room transition metadata | No actual consent, voice, join, live identity or external effects |
| `node tools/roomline.cjs test` | Fixed offline suite commands; pass/fail/block/skip results | No live network or audio checks |
| `node tools/roomline.cjs test --windows-adapter` | Optional cache-only pinned npm and locked .NET build from fresh temporary source, synthetic adapter and dependency-import checks | No live routing or DAVE/media proof |

For a machine caller, use `--json` and check both process exit status and returned `ok`. Never use `ok:true` as authority to start a voice call. If a check fails because source differs, restore a clean release rather than recomputing its hashes to conceal modifications. The release hash list is not a signature. Ordinary source validation ignores the known local onboarding receipt without trusting it; strict distribution validation refuses that receipt. Verify installed artifact bytes separately through the onboarding reuse check.

## Reproduction and failure recovery

1. Fresh source tree, no runtime config or state. Run strict validation before executing product test commands.
2. Doctor reports portable runtime and optional prerequisites. On a Python blocker, install an appropriate Python normally or explicitly run `test --node-only` and record that MCP coverage was omitted. On a Windows cache/SDK blocker, qualify the portable portion separately; do not install dependencies silently.
3. If a suite fails, run its fixed command for detailed local diagnostics: `node --test test/*.test.cjs`, `node --test mcp/room_sense.test.cjs`, `python -B mcp/test_server.py`, `python -B mcp/test_stdio.py`, `node --test tools/roomline.test.cjs`, or `node --test transport-windows/transport.test.cjs`. Do not publish raw local logs if they include paths or state.
4. Optional Windows network-free dependency qualification: use a separate clean copy, then `npm ci --offline --ignore-scripts` in `transport-windows`. If unavailable, report the cache miss. This is not a dependency-audit claim. The unified optional Windows step copies only the twenty fixed transport source files into a temporary tree, runs the module's `build.ps1 -Offline` (cached pinned npm with lifecycle scripts disabled, locked NuGet restore using the local source), and invokes only fixture/build/import checks. If the SDK/cache is missing, report the blocker; never invoke a normal audio path as a diagnostic.
5. The transport's own launch guide is a design/qualification interface, not approval for routine use. Explicit private calls, current roster, independent dedicated route verification, and observed both-way audio/stop behavior are still required to promote it.

## Extension contract

`product-manifest.json` is a declaration, not executable configuration. A module has an id, maturity, dependencies, concrete source entry, fixed verification identifier, scope, and claim ceiling. Dependencies must name included modules and form an acyclic graph. Source entries must be regular relative files covered by the release hash list. The workflow never evaluates shell commands or dynamic code from this manifest.

To extend:
- Isolate new module source and test fixtures, with explicit boundaries on reads, actions and authority. Use synthetic identities and metadata only.
- Add a fixed verifier to the workflow's allowlist during source review, then declare the module and dependencies. Do not allow a data manifest to supply a command line.
- Keep advisory state separate from transport authority. Host-observed roster, consent and route predicates cannot be manufactured by a model or a test.
- Include tests for the shortest realistic failure path (withdrawal, stale epoch, malformed state, wrong mode or audience) and for unavailable dependencies.
- Update the release manifest, source hash list and any nested manifest only after deliberate review. Record the specific observed test results rather than inheriting a prior live claim.

A future platform adapter should be independently qualified against the same ownership, privacy, expiry, shutdown, and claim boundaries. Its existence does not make the native assistant's call state or identity automatically verifiable.


## Collaboration policy

The separately versioned [collaboration module](../collaboration/README.md) exports a pure Node policy namespace; no MCP tool or native connector delivers its handoffs. Its 26 adversarial fixtures cover signed adapter envelopes, exact membership/consent scope, monotonic sequence and digest chain, expiry and source binding, floor advice, one-shot metadata-only handoff and revocation. Signatures verify a configured adapter key, not a real person's approval or native Dot identity. A real adapter must independently prove event mapping, persistent tombstones/replay resistance, and fresh recipient authorization; no such implementation is shipped. A normal recipient remains free to decline.

See [workroom integration](WORKROOM.md) for the exact local trust directory, public-only reader and no-write MCP surface. [Operator onboarding](ONBOARDING.md) is independent, explicit staging only; local installation/reuse does not qualify real media or native identity.

[Owner continuity](OWNER-CONTINUITY.md) is independent of signed workroom authority and live voice. Its opt-in MCP reader takes no paths/content from model callers; explicit host root/scope/head and approved optional handoff digest are required.

[Roaming policy](ROAMING.md) implements signed fixture metadata only; no new actual transport mode or native plugin registration is bundled.

The [0.5.1 patch notes](PATCH-0.5.1.md) document only public startup verification and the workroom HEAD replacement. No live group transport or indefinite qualification is implied.
