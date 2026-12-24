param([switch]$Offline)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if((Test-Path 'ARM-PCM.json') -or (Test-Path '.session-lock')){throw 'Do not build while a session may be active.'}
if($env:OS -ne 'Windows_NT'){throw 'Windows required.'}
$node=(Get-Command node -CommandType Application | Select-Object -First 1).Source
if((& $node -p "process.versions.node.split('.')[0]") -ne '24'){throw 'Node.js 24 required for this qualified build.'}
if($Offline){
  npm ci --offline --ignore-scripts --no-audit --no-fund
}else{
  npm ci --ignore-scripts
}
if($LASTEXITCODE -ne 0){throw 'Pinned npm install failed; offline requires already cached packages.'}
if($Offline){
  dotnet restore adapter/Roomline.Pcm.csproj --locked-mode --source "$env:USERPROFILE\.nuget\packages" -p:NuGetAudit=false
}else{
  dotnet restore adapter/Roomline.Pcm.csproj --locked-mode
}
if($LASTEXITCODE -ne 0){throw 'Locked adapter restore failed.'}
dotnet build adapter/Roomline.Pcm.csproj --no-restore -c Release
if($LASTEXITCODE -ne 0){throw 'Build failed.'}
npm test
if($LASTEXITCODE -ne 0){throw 'Node offline fixtures failed.'}
& (Join-Path $PSScriptRoot 'adapter\bin\Release\net10.0\Roomline.Pcm.exe') --self-test
if($LASTEXITCODE -ne 0){throw 'Adapter offline fixtures failed.'}
& $node -e "require('discord.js');require('@discordjs/voice');require('opusscript');console.log('Pinned libraries loaded, no connection opened.')"
if($LASTEXITCODE -ne 0){throw 'Pinned dependency import failed.'}
Write-Host 'Build and offline checks passed. No arm or audio/Discord session opened.'
