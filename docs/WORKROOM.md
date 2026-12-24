# Durable workroom across conversations

Roomline v0.3 introduces a metadata-only workroom independent of an audio session. A call may end, an agent process may restart, or the next participant may not be the original actor. None of those events renews live voice consent, confers an owner role, or authorizes private context sharing.

## Try the fictional workroom

    node tools/roomline.cjs workroom-demo --json

This is a disposable offline exercise, not a live Dot call. It generates independent fixture actor keys, commits signed workroom operations, closes one writer process, then starts a distinct writer process bound to the same externally retained policy/checkpoint. It checks handoff metadata, artifact digest provenance, unresolved decisions, authority denial, and public-only inspection. The complete demo reports fourteen actual checks and metadata provenance. A separate optional fixture command retains only synthetic journal, public policy/checkpoint and fixture artifact in a new explicitly named directory: `node tools/workroom-demo.cjs --fixture-dir <new-absolute-directory>`. No existing directory is overwritten; private signing keys are not persisted. The fictional processes operate as locally trusted writer adapters and have filesystem access to their synthetic journal: signed role/read-scope enforcement is **not** OS-level isolation of mutually hostile agents. No private keys, actual account IDs, private chat, media or external actions are part of the release. Trust roots and signing keys are operator-provisioned; no hidden native account integration is implemented. No live connection or native identity follows from success.

## Trust and read-only interface

For a separately authorized local workroom, the operator supplies **two distinct, non-nested directories**. One contains the workroom's journal. The other contains separately retained, independently supplied public-key `policy.json` and `checkpoint.json`. The trust files must be regular UTF-8 JSON, serialized in normal compact or two-space JSON format; ambiguous/duplicate keys are refused. A checkpoint copied from an untrusted journal is not an independent pin. Keep the retained trust directory inaccessible to an untrusted journal writer; Roomline cannot prove those filesystem permissions itself.

The host selects both paths. No MCP tool accepts a path argument:

    node tools/workroom-read.cjs --workroom-dir <absolute-workroom-dir> --workroom-trust <absolute-trust-dir> summary
    node tools/workroom-read.cjs --workroom-dir <absolute-workroom-dir> --workroom-trust <absolute-trust-dir> decisions
    node tools/workroom-read.cjs --workroom-dir <absolute-workroom-dir> --workroom-trust <absolute-trust-dir> artifacts
    node tools/workroom-read.cjs --workroom-dir <absolute-workroom-dir> --workroom-trust <absolute-trust-dir> handoffs
    node tools/workroom-read.cjs --workroom-dir <absolute-workroom-dir> --workroom-trust <absolute-trust-dir> provenance <record-digest>

Direct reads and optional MCP tools verify on every query. Lists return at most 32 records and 32 KiB of record JSON, with count/truncation explicitly reported; unresolved decisions are prioritized. Exact public digest lookup is not limited to the list window. They expose only the shared public metadata projection; private-owner records, private global chain identifiers and artifact bytes are not returned. Record signatures and pinned chain checks prove what qualified actor key signed and what exact metadata was recorded, not the truth of a claim or identity of a human/assistant. Artifact digests are declared evidence unless the separately authorized artifact bytes were independently compared. Missing evidence stays unresolved. A superseded dependency propagates review-required status through the public provenance graph; an earlier owner verdict is not silently rewritten. A superseded result remains historical while an active replacement needs fresh owner review. No automatic delivery or live authority is inferred.

To expose the same fixed read-only projection over MCP, explicitly configure three separate directories:

    python -B mcp/server.py --state-dir <empty-bridge-fixture-dir> --workroom-dir <absolute-workroom-dir> --workroom-trust <absolute-trust-dir>

The ten existing read-only tools remain the default. Opting in adds exactly five queries: `workroom_summary`, `workroom_decisions`, `workroom_artifacts`, `workroom_handoffs`, and `workroom_provenance`. Only provenance takes an exact public record digest; the other four take an empty object. Unknown or private record digests return the same unavailable result. No effectful append, sign, grant, revoke, transmit, call, execute, or automatic native registration tool is exposed. Incomplete/invalid/ambiguous trust is an error, not an empty successful room.

## What remains deliberately outside this release

A valid prefix checkpoint can verify a signed extension; rollback to before a separately retained checkpoint or a conflicting chain is refused. Keep checkpoint advancement under independently trusted authority. Any orphan/pending recovery is withheld by the MCP projection until separately resolved; filesystem durability and directory fsync are best-effort, not a guarantee against power loss.

A real deployment needs independent trust provisioning and retention, verified mapping between actual native agents and signing keys, explicit consent and role grant, durable backup/recovery, and authorized artifact byte verification. A file or locally signed statement is not proof of current live native voice, original artifact ownership, or consent. Do not substitute another assistant or use a hidden API to simulate that proof.
