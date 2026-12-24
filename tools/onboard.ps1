param(
  [string]$Target,
  [string]$TrustedManifestSha256,
  [switch]$InstallOffline,
  [string]$Source=(Split-Path -Parent $PSScriptRoot)
)
# Default read-only. Explicit install mode requires both target and independently obtained digest.
$ErrorActionPreference='Stop'
$cmd=Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if(!$cmd){
  [pscustomobject]@{schema='roomline.onboarding-plan.v1';state='prerequisites-required';steps=@(@{id='node-24';status='blocked';action='Install Node.js 24 from your trusted official distribution, then rerun. No source/runtime checks beyond local command discovery were attempted.'});canInstallOffline=$false;canReuseWithoutBuild=$false;nativeRegistration=$false;nativeCallVerified=$false;routesVerified=$false;mediaEffects=$false;permissionEffects=$false;networkRequested=$false;credentialAcquisition=$false}|ConvertTo-Json -Depth 6
  if($InstallOffline){exit 3}else{exit 0}
}
$argsList=@($(if($InstallOffline){'install-offline'}else{'plan'}),'--source',$Source)
if($Target){$argsList+=@('--target',$Target)}
if($TrustedManifestSha256){$argsList+=@('--trusted-manifest-sha256',$TrustedManifestSha256.ToLowerInvariant())}
& $cmd.Source (Join-Path $PSScriptRoot 'operator-onboard.cjs') @argsList
exit $LASTEXITCODE
