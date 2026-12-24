# Roomline 0.5.1-alpha.1

Two narrowly scoped reliability changes to shipped public source. A separate local group-voice prototype was partially exercised and exposed rate-limit and Windows-sharing failure modes. It is not part of this public package's live implementation; no indefinite voice, automatic roaming, or group-voice qualification is claimed.

## Rate-aware startup verification

The optional private-owner Windows adapter performs only startup guild/channel/member metadata verification; there is no continuously polling public standing-reaction adapter. Move gateway stop listeners ahead of those reads. Use a shared <=15-second monotonic verification budget, inside the existing shorter remaining arm, with one serial read and at most one explicit 429 re-read. The server's retry_after seconds or pinned SDK RateLimitError.retryAfter milliseconds must be explicit; use at least a 250 ms pause and never retry outside the available budget. Unknown delays, non-rate failures, a second 429, current arm mismatch, monotonic regression or gateway stop fail closed. Before, during, and after a read or backoff, recheck authorization and deadline. Ignore late completion; destroying the client is the transport's responsibility and this helper cannot guarantee cancellation of SDK-internal work. Exact owner member is fetched with the cache bypassed. A real live run still requires independent private-call qualification; no permission expansion or automatic join is added.

## Bounded atomic workroom HEAD replacement

The public durable workroom already used a same-directory fsynced staged HEAD and an exclusive local writer/recovery lock. The patch verifies exact prior HEAD and staged bytes before each attempt, retries only transient EPERM/EACCES/EBUSY with short bounded waits, never deletes the target to force a rename, and verifies new bytes after success. Exhaustion preserves the prior committed checkpoint and leaves the published next journal event as an explicit, verified orphan requiring recovery. This assumes trusted writers respect the existing lock, not an atomic compare-and-swap against arbitrary outsiders or a guaranteed power-loss-safe transaction.

## Reproduction

    node --test transport-windows/verification_budget.test.cjs workroom/atomic_replace.test.cjs workroom/workroom_ledger.test.cjs
    node tools/roomline.cjs test --windows-adapter

The focused offline fixtures simulate rate limits, late completions, revoked arms, monotonic regressions, transient sharing refusals, stale bytes and failed readback; actual local replacement and orphan recovery are exercised. No real Discord login, interaction, audio capture/playback, private consent data or active bridge changes were performed. Public policy modules and their read-only MCP scope are unchanged.
