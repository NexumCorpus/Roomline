# Roomline operator onboarding (source alpha)

The default command plans only. It does not install drivers, register in the native assistant application, set operating-system routes, obtain bot credentials, grant Discord permissions, join, record, render, or open audio streams.

From a clean source release in a local PowerShell console:

    powershell -NoProfile -File .\tools\onboard.ps1

This checks for Windows, Node 24, npm, .NET 10 SDK, SHA256SUMS-listed source integrity, bounded required npm cache content and NuGet lock-cache metadata/archive sidecars. If Node is missing, the wrapper returns a missing-runtime diagnostic without invoking it. The plan never acquires prerequisites. It separates machine checks from operator-only route, call, bot and consent preparation; its receipt is not proof of live integration. No network dependency operation is requested.

For a specific new isolated destination:

    powershell -NoProfile -File .\tools\onboard.ps1 -Target 'C:\your-existing-parent\Roomline-local'

An internal hash list does not prove release origin. Obtain the SHA-256 digest of SHA256SUMS independently from a channel you trust (not merely by hashing the same untrusted download); supply explicitly. A plan with the independently trusted digest:

    powershell -NoProfile -File .\tools\onboard.ps1 -Target 'C:\your-existing-parent\Roomline-local' -TrustedManifestSha256 '<trusted SHA-256>'

Only after reviewing the plan, explicitly request installation:

    powershell -NoProfile -File .\tools\onboard.ps1 -Target 'C:\your-existing-parent\Roomline-local' -TrustedManifestSha256 '<trusted SHA-256>' -InstallOffline

This copies only validated manifest-listed bounded regular source files into a uniquely named sibling staging folder, verifies source bytes again, invokes the existing locked cache-only build and tests, hashes local build/dependency artifacts, writes a local receipt, and promotes by directory rename after the target is rechecked absent. It never overwrites existing destinations or starts sessions. Optional platform npm packages may be absent; actual locked offline install and imports decide whether the selected machine works. NuGet package archives are checked against cache SHA-512 sidecars and lock against NuGet's metadata content hash (not conflated). No deliberate downloads; OS/runtime external connectivity is not controlled by this utility.

If required caches are incomplete, populate them separately via trusted package sources, then rerun. A failed build ordinarily cleans only its newly created verified staging path. Timeout retains its unpromoted staging path (printed as stageName) because a child process might still run; independently confirm child processes exited before manually removing that staging directory. Existing targets are never removed. A matching existing install can be reused after manifest source and recorded artifact bytes match; this is byte integrity, not rerun of tests, and the local receipt is informational, not externally signed. Source/cache/receipt checks assume a trusted local OS account and runtime.

After install, configure dedicated virtual audio devices independently. The source package does not contain or install virtual audio drivers. Run the installed transport-windows/setup.ps1 then npm run doctor. Verify the actual assistant call, exclusive per-app routes and exact private owner-only Discord room consent yourself; only then consider separately invoking launch.ps1. The 115-second private owner-only transport's existing arm/revoke constraints remain unchanged. No group/public mode is covered.

## Developer interface
- `tools/operator-onboard.cjs`: `planOnboarding(input)` is pure and advisory over supplied prerequisite state; it never reads system state or proves it. `collectPlan` combines bounded local metadata checks. `isolatedInstall` is explicit effectful local staging and cache-only build, not available to read-only MCP.
- `tools/packet-simulation.cjs`: pure abstract packet labels, finite expiry, exact fictional roster, route/epoch admission, bounded overflow/stale handling and withdrawal. Native call/routing flags are operator attestation in this simulation, not a proof of native app status. No media consumed or produced.
- `node --test tools/operator-onboard.test.cjs`: deterministic cold-start, trust/traversal, isolated failure/rollback, timeout retention, no-overwrite, reuse/tamper, abstract duplex/expiry fixtures.

Engineering qualification (exact v0.2 archived source): one actual local cache-only staged install passed locked dependency build/test and produced 3,156 artifact hashes. A repeat command returned reused-existing-bytes with changed:false; no live bot, media or native platform registration was exercised. This is not a guarantee of install success on another machine.
