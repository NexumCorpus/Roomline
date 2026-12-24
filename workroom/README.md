# Roomline durable workroom ledger

Standalone MIT candidate, Node 18+ built-ins only. No network, native accounts, credentials, real IDs, private content, audio, Discord/voice, file-execution tools or publication. Tests use fictional actors, ephemeral Ed25519 keys and temporary directories. Based on the v0.2 collaboration module's canonical signed-event approach, but with an independent workroom domain and durable journal. **It is metadata evidence, not a claim that referenced artifacts were read or verified, not a grant of native agent authority.**

## API and boundaries

```js
const {
  initializeWorkroom, verifyWorkroom, WorkroomLedger,
  signEvent, signRead, LedgerError
} = require('./workroom_ledger.cjs');
```

Trusted configuration is provided separately by the operator, not retrieved from the journal or model output. Exact config: `{workroomId, ownerActor, actors:[{actorId,keyId,publicKey,role,writeKinds,writeScopes,readScopes}]}`. Strings are bounded pseudonymous IDs; `publicKey` is canonicalizable **public SPKI PEM only**, Ed25519. Private PEM and duplicate normalized public-key material are rejected even when key/actor IDs differ. Roles `owner`, `dot`, `reviewer`; owner-only `decision`, `revoke_actor`, `narrow_actor`. Actor scope is a configured allowlist, not an instruction found inside an artifact. The verified journal can narrow/revoke only, never add/expand actors. A signer's signature proves the configured signing key, not real-world identity, native GPT Dot identity, truth, or authority not explicitly granted in this config. Keep private keys outside agent access. Key rotation/addition needs a separately authorized new trust/config migration, not a work proposal or handoff.

- `initializeWorkroom(absRoot, config)` creates a new empty directory journal only if the root is empty; returns `{workroomId,policyDigest,seq:0,digest}`. Never overwrites existing state.
- `new WorkroomLedger(absRoot,config,{clock=Date.now,expectedCheckpoint})` binds a trusted root (no event can specify a path). `append(envelope)` returns `{seq,digest,checkpoint,status:'committed_metadata'}`. `inspect()` calls read-only verifier; `lockInfo()` returns state and opaque hash. `recover({expectedLockDigest,writerStoppedConfirmed:true})` is explicit operator-controlled recovery, described below.
- `verifyWorkroom(absRoot,config,{expectedCheckpoint,now})` is **read-only**: never creates root, lock, temp, or state. Returns `{status:'verified'|'recovery-required',checkpoint,publicView,pendingRecovery,claimCeiling,directorySync}` or throws `LedgerError(code)`. `checkpoint={workroomId,policyDigest,seq,digest}` must be retained independently by the owner/trusted verifier. It permits verified later extension if the exact trusted prefix exists. Do not accept a checkpoint stored only alongside the journal as independent anti-rollback evidence. Public-view callers should receive only `publicView` or projected status without the global checkpoint/sequence, because private-event count/existence is sensitive metadata. A valid pending orphan remains outside committed view; do not advertise a complete newest state while recovery is pending.
- `signEvent(payload,keyId,privateKey)` / `signRead` are convenience signing functions for trusted callers, different domain separators. No private key ever written by the module. `readView(signedRead)` validates fresh current actor/read scope and returns only selected-scope metadata records; public/private remain separate. Read requests have a bounded in-process nonce cache and short expiry, **not durable read nonce history**; private access must also be protected by the client's authenticated channel. The append-only event replay/tombstones are durable. No direct network/MCP live authorization follows.

## Event format and semantics

Envelope `{schema:1,keyId,payload,signature}` with Ed25519 over canonical domain-separated JSON. Exact payload `{eventId,workroomId,actorId,issuedAt,expiresAt,expectedSeq,expectedPrev,scope,kind,data}`. `issuedAt`/`expiresAt` are integer UTC ms; expiry strictly later, max 30s. `expectedSeq=HEAD.seq+1`; `expectedPrev=HEAD.digest`; scope is `public` or `private-owner`. No arbitrary strings for prose, command, URI, filepath, or artifact payload. A reference is `{seq,digest}` to an exact earlier record, same work ID and exact scope; cannot reference private metadata from public work. Write-only actors may deposit standalone metadata but cannot probe references without current read scope. Evidence digests describe a claimed source; not evidence that bytes were loaded or claim is true.

| `kind` | Exact `data` fields |
|---|---|
| proposal | `workId`, `objectiveCode` (`research/review/build/coordination`), `evidenceRefs` |
| artifact_ref | `workId`, `artifactDigest` (SHA-256), `artifactKind` (`document/code/test/media/other`), `evidenceStatus` (`observed/reported/unknown`) |
| result | `workId`, `proposalRef`, `outcomeCode` (`completed/blocked/partial`), `evidenceRefs` |
| decision | `workId`, `resultRef`, `decisionCode` (`accept/reject/revise`), `evidenceRefs`; owner-only. Conflicting unsuperseded decisions remain visible; no false automatic resolution. |
| correction | `workId`, `targetRef`, `replacementRef`, `correctionCode` (`scope/fact/status/attribution`), `evidenceRefs` |
| supersession | `workId`, `targetRef`, `replacementRef`, `reasonCode` (`new-evidence/revision/withdrawal`), `evidenceRefs` |
| handoff | `workId`, `targetActor`, `taskRef` (proposal/result/decision), `artifactRef` (artifact_ref), `purposeCode` (`review/continue/coordination`) |
| handoff_accept | `workId`, `handoffRef`, `acceptanceCode` (`accept/decline`) |
| revoke_actor | `targetActor`, `reasonCode` (`withdrawn/scope-ended/security`); owner-only private-owner scope |
| narrow_actor | `targetActor`, `writeKinds`, `writeScopes`, `readScopes`; subsets of existing actor permissions; owner-only private-owner scope |

Corrections/supersession never rewrite original data. Replacement must be a newer active same-kind record and target must be active; only author, reviewer or owner can revise non-decision record, only owner can revise decision. New records cannot cite superseded refs. Handoff is explicit targeted durable metadata, not a role transfer: distinct active sender/recipient, recipient current read scope, task+artifact exact digests within same work/scope, acceptance once by exact targeted actor with current read and write scope. No private context or automatic transmission. A recipient can be offline; signed target acknowledgment can occur later with a fresh event, after restart. It gains no permissions or decision authority from acceptance.

The public projection has `{recordDigest,actorRole,actorRef,kind,scope,issuedAt,data,superseded}`. `actorRef` and public handoff `data.targetActorRef` are hashes of normalized public SPKI PEM (pseudonymous within this key identity, not an account label). No raw target actor or private records/control events/global sequence numbers; nested reference `seq` removed. The global checkpoint remains trusted owner-side verification metadata. Private-owner views require current signed read envelope `{requestId,workroomId,actorId,scope,issuedAt,expiresAt}`.

## Storage and crash handling

Fixed trusted directory only: `workroom.json` = schema, workroom ID, normalized public policy digest, genesis digest; `HEAD.json` = schema, seq, digest; `events/000000000001.json` etc = `{schema:1,seq,prevDigest,committedAt,envelope,digest}`. Canonical UTF-8 plus newline is enforced. Every digest and signature, prior seq/digest, current historical scope, unique event ID and typed semantics are verified on each reopen. Bounded 512 events, ≤32 KiB each, max 8 evidence refs. No compaction implemented; stop at bound, plan separately authorized checkpointed migration. No arbitrary path or execution from metadata. Symlink/reparse-like linked trace inputs refused where detectable; root itself is trusted operator-selected directory. Local filesystem and lock are not a security boundary against an attacker with full write access.

A writer acquires exclusive create-only `writer.lock`, validates committed chain, fsyncs an event temp file and hard-links it create-only to immutable sequence filename, then fsyncs a new HEAD temp and atomically renames HEAD. No in-place rewrite of events. Best-effort directory fsync; filesystem/hardware semantics determine true power-loss durability. If hard links or atomic replace unavailable, refuse; no unsafe fallback. One valid orphan after event publication before HEAD is visible as `recovery-required` but excluded from committed view. More than one orphan, broken signature/digest, missing HEAD, missing/truncated/malformed record, wrong config or trusted checkpoint all fail closed. Recovery acquires exclusive `recovery.lock`, verifies the orphan against committed state, and only then advances HEAD. If stale writer lock exists, supply its exact `lockInfo().digest` and explicit operator confirmation that writer stopped (no PID assumption/automatic stale deletion). An interrupted recovery lock requires controlled manual diagnosis; no automated removal. Never silently repair tampered or truncated records. Read-only verifier writes no locks or temps. Concurrent writers from same signed expected head cannot both commit.

`committedAt` is local clock attestation at admission, **not trusted external timestamp proof**; signed `issuedAt <= committedAt <= expiresAt`. Historical replay verifies against that committed time and historical scopes/tombstones. Day 1 valid record remains valid history on Day 6; new append/read still requires current fresh signature, latest head, and unrevoked permissions. Current timestamps cannot reanimate a stale grant or revive a revoked actor. Synthetic clock tests prove policy behavior, not a fact about wall-clock synchronization. Audit/tombstone replay persists across restart; externally retain checkpoint to detect rollback of both tail and HEAD to an earlier consistent prefix. Without independent checkpoint, a self-consistent old prefix cannot be distinguished from a never-extended journal. This is a local durable design, not distributed consensus or authenticated remote storage.

## Qualification

```sh
node --test workroom_ledger.test.cjs
```

21 fixtures: write/reopen, historical replay and current expiry/tombstones, tampered signature/wrong role/key, public/private isolation, blinded writer, corrected/superseded evidence, conflicting owner verdicts, actor scope narrowing, targeted handoff+accept across restart, duplicate public key/private key refusal, external checkpoint rollback, corrupted/truncated/missing state, real child-process crash after event publication+explicit recovery, concurrent separate child writers (one commit), and signed read access. Tests create and clean only temporary fictional ledgers. No live registration, native identity assertion or publication.


## HEAD replacement patch

Under the existing trusted local workroom writer/recovery lock, the staged next HEAD is written and fsynced in the same directory. The replacement helper checks the exact known prior HEAD bytes and staged bytes before each atomic rename attempt. It retries only EPERM, EACCES or EBUSY (short bounded 15/35/75 ms waits), never removes the current target to force the operation, and checks exact new bytes after success. Exhausted transient retry leaves the previous HEAD intact; the published next event is a verified orphan visible only through explicit recovery. This is not a general compare-and-swap against arbitrary processes that ignore the writer lock, nor a guarantee of power-loss durability. Offline tests simulate sharing errors and verify actual same-directory replacement, prior/staged mutation denial, exhaustion and explicit recovery.
