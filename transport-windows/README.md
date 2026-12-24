# Roomline Windows private transport (v0.2 alpha candidate)
## What it is
An explicitly armed, local bridge between an independently opened native assistant call and one owner-only private Discord voice room, using two dedicated audio routes. No native assistant API, hidden app access, user-account automation, transcript, recording, public/group operation, background joining, or autonomous consent. The bridge cannot guarantee that the native call exists or is the actual sound source. Only the operator can verify per-app routing and consent. This candidate validates machine metadata offline; it has not had a vNext live end-to-end test.

## Build
Windows, Node.js 24, .NET 10 SDK. Exact Node versions: discord.js 14.29.0, @discordjs/voice 0.19.2, opusscript 0.1.1. Exact NAudio 2.2.1 and transitive lockfile. Run:

    powershell -NoProfile -File .\build.ps1

This explicitly installs locked dependencies, without npm lifecycle scripts, builds the adapter and runs offline fixtures plus library-import smoke tests. Review package sources/locks before installing. For a strictly cached installation:

    powershell -NoProfile -File .\build.ps1 -Offline

Offline install requires the npm and NuGet dependencies already cached; it never attempts a network restore. No audio streams or Discord connections occur in either build/test. Source release should not include node_modules, adapter/bin, adapter/obj, config.json, config.stage.*.json, active arm/lock, logs, tokens, other local assets or device IDs.

## Select and verify endpoints
Configure an independent virtual audio driver/mixer with four dedicated endpoints, not system defaults or loopback/desktop audio. Roomline does not install drivers or change Windows audio settings. Desired connections:
- Assistant app speaker render (dotOut) -> bridge capture (botIn).
- Bridge render (botOut) -> assistant app microphone capture (dotIn).

Perform this routing in the OS/audio mixer and assistant application. No physical mic/other applications should feed these routes; mute unrelated sources. The selected bridge endpoints require 48 kHz stereo native float32 or PCM32. The assistant endpoints may differ but must be exact, active, direction-correct and nondefault.

    powershell -NoProfile -File .\setup.ps1

Setup locally enumerates active Windows endpoint metadata, filters by role/direction/format, prompts for your four choices plus exact guild/room/owner/bot IDs, and validates the config before saving. A friendly-name or stable MMDevice ID change requires deliberate reconfiguration. Existing config is never overwritten. No audio streams are opened or routes changed. Default inventory is redacted; for explicit local-only device identity view use:

    .\adapter\bin\Release\net10.0\Roomline.Pcm.exe --inventory-local

Inventory names, IDs and defaults are device-specific private data: do not paste inventory publicly. A failed metadata query blocks setup rather than using a default. To check the install/config without credentials:

    npm run doctor

Doctor reports generic status/issue codes, metadata scope, observed timestamp and SHA-256 of the exact local config revision (not its contents). The current file must equal the preflight-read bytes, the adapter must return the matching hash and fresh timestamp, and a new preflight is performed each launch. Pass means exact active IDs/names, capture/render direction, Windows default-role exclusion, unique friendly names within a direction, and compatible bridge mix metadata. It does not establish physical or application routing, real audio stream compatibility, an actual call, owner consent, Discord permission or latency. Independent operator verification remains necessary. If any route is a Windows default (Console, Multimedia, Communications), or endpoints/format changed since setup, reconfigure rather than overriding. The arm creator repeats metadata preflight; the adapter rechecks all four before opening and polls metadata while running at a nominal 250 ms interval. A metadata change stops the bridge; changes to per-app/mixer assignments not visible in endpoint metadata still require immediate manual revocation.

## Discord and launch
**Unqualified alpha: do not use for routine live deployment.** The exact distributable has not completed independent end-to-end live qualification. The launch procedure below documents the intended interface for a separately authorized, consenting private owner-only qualification. No public, group, silent/listener or lease adapter is shipped.

Use your own authorized Discord application bot via the official developer portal; never use a user-account token. Grant only the required View Channel, Connect and Speak permissions, never Administrator. Deny @everyone both View Channel and Connect in the exact private voice channel. Allow only explicit owner and bot member overrides. Server administrators or owners may bypass overrides: the transport stops on an observed join/permission change, not magically preventing joins or stopping previously buffered audio. The owner must be a verified non-bot account, exactly alone before join. No guest or public channel support in this mode. Guilds and GuildVoiceStates intents only.

After starting the native assistant call and verifying dedicated app routing and room privacy:

    powershell -NoProfile -File .\launch.ps1

Doctor gates the launch before prompting for the bot token. Confirm the private-owner attestation phrase only when the room, real native call, route isolation and consent are correct. Enter the bot token into the masked prompt. It is delivered to Node over an anonymous stdin pipe and not stored in configuration, command arguments, environment, or logs. Plaintext is necessarily transiently present in process memory during login. The local OS account must be trusted; local file writers can impersonate local attestation and this package is not a defense against a compromised host. The process opens only the exact authorized Discord room and adapter endpoints after gating. The separate arm lasts at most 115 seconds including startup; no automatic expansion, rejoin or renewal.

## Stop/recovery
From another local console:

    powershell -NoProfile -File .\revoke.ps1

Or Ctrl-C in the launcher. Also revoke before changing native call, routing, consent, audience or app assignments. The receipt is only removal of local authorization; confirm both transport and adapter quit and bot disconnected. Expiry, arm/config change, observed roster/room/permission/gateway changes, adapter failure, device metadata change or IPC heartbeat loss revoke; child guard permanently latches observed arm deletion/replacement, and native/Node deadlines have monotonic cutoffs. Device/library/network layers may already contain a short tail of previously accepted frames. No claim of instant remote playout stop. End the native call and restore normal physical per-app audio independently. No auto-restore of OS routing (Roomline never sets it).

On a crash, check both processes exited and the bot disconnected, revoke authorization, then manually remove a stale .session-lock if safe. Never remove a live lock or start another bridge while one may still run. Do not recover an old arm; launch deliberately again. An unattended/native-call-ended case cannot be automatically observed without a supported call-state interface; revoke as operator.

## Local metrics and evidence
Normal shutdown prints aggregate counts only (owner/dot PCM frames, packet ticks/misses, local queue drops and stale frames, queue-age p50/p95 **upper buckets** and max). Queue age measures time spent in Node's bounded local queue only, not network, codec, device or native assistant response latency. No audio samples or text are stored in logs. Diagnostics and fixtures explicitly mark no streams opened and actual route verification false.

Observed on engineering Windows machine: pinned cached npm installation and locked NuGet restore succeeded, .NET build with zero warnings/errors, 11 Node tests, 9 PCM/arm groups and 8 endpoint-policy fixtures passed. A separate engineering no-stream inventory returned redacted aggregate endpoint metadata, including default-role observations; no per-machine IDs or names are part of this source distribution. Missing-config doctor refused; an all-fictional endpoint-ID configuration refused with four missing-identity reasons. These are narrow engineering checks. There was no vNext login, join, audio playback/capture, positive route validation or live latency proof. Qualify a fresh consenting test on the new machine before use. Never silently fall back to a default or public route.


## Startup verification patch

The private owner-only launcher now observes gateway changes before its startup guild/channel/member verification reads. The reads use a single at-most-15-second verification budget inside the original immutable arm. Channel and owner member are fetched explicitly, with the owner-member cache bypassed. A clearly indicated rate-limit response may permit one serial re-read after its explicit retry_after seconds or SDK RateLimitError retryAfter milliseconds, but only if the complete wait fits the remaining budget and the arm still matches. Unknown delay, other failures, repeated rate limit, stale arm, monotonic regression, revoked route, or gateway stop refuses admission. A delayed SDK completion is discarded; SDK-internal requests may continue while the caller stops/destroys the client. No polling loop, automatic rejoin, reaction monitor, new group transport, or indefinite session claim is added. The actual live integration of this patch is unqualified; new tests use synthetic errors and timing gates only.
