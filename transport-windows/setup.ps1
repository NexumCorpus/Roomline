# Local-only interactive setup. Does not open audio streams, authenticate, set OS routes or arm.
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$dest=Join-Path $PSScriptRoot 'config.json'
if(Test-Path -LiteralPath $dest){throw 'config.json already exists. Keep or manually move it before running setup again.'}
if((Test-Path 'ARM-PCM.json') -or (Test-Path '.session-lock')){throw 'A session may be active; stop it before setup.'}
$adapter=Join-Path $PSScriptRoot 'adapter\bin\Release\net10.0\Roomline.Pcm.exe'
if(!(Test-Path -LiteralPath $adapter)){throw 'Build Roomline.Pcm first.'}
$node=(Get-Command node -CommandType Application | Select-Object -First 1).Source
$inventory=& $adapter --inventory-local
if($LASTEXITCODE -ne 0){throw 'Native endpoint enumeration failed.'}
$inv=$inventory|ConvertFrom-Json
if($inv.schema -ne 'roomline.endpoints.v1' -or $inv.openedStreams -ne $false){throw 'Unexpected inventory result.'}
$devices=@($inv.devices)
$selected=@()
$names=[ordered]@{}
$ids=[ordered]@{}
foreach($route in 'dotIn','dotOut','botIn','botOut'){
  $flow=if($route.EndsWith('In')){'Capture'}else{'Render'}
  $choices=@($devices|Where-Object {$_.flow -eq $flow -and $_.active -eq $true -and @($_.defaultRoles).Count -eq 0 -and $_.id -notin $selected -and $_.name -notmatch 'default|desktop|system mixer|loopback' -and (!$route.StartsWith('bot') -or ($_.mixReadable -and $_.sampleRate -eq 48000 -and $_.channels -eq 2 -and $_.bits -eq 32 -and $_.sampleKind -in @('Float32','Pcm32')))})
  if($choices.Count -eq 0){throw "No eligible $route endpoint. Configure dedicated virtual devices first."}
  Write-Host ("Select {0} ({1}), dedicated only:" -f $route,$flow)
  for($i=0;$i -lt $choices.Count;$i++){Write-Host ('  {0}. {1}' -f ($i+1),$choices[$i].name)}
  $index=0
  if(![int]::TryParse((Read-Host 'Number'),[ref]$index) -or $index -lt 1 -or $index -gt $choices.Count){throw 'Selection cancelled or invalid.'}
  $device=$choices[$index-1]
  $selected+=@($device.id);$names[$route]=$device.name;$ids[$route]=$device.id
}
$c=[ordered]@{schema='roomline.private.v2';guild=(Read-Host 'Discord guild ID');room=(Read-Host 'Exact private voice channel ID');owner=(Read-Host 'Your owner user ID');bot=(Read-Host 'Bot user ID');routes=$names;endpointIds=$ids}
Write-Host 'Selection does not establish actual routing. You must independently bind assistant output to bridge capture and bridge render to assistant microphone.'
if((Read-Host 'Type SAVE LOCAL CONFIG to save') -cne 'SAVE LOCAL CONFIG'){throw 'Not saved.'}
$temp=Join-Path $PSScriptRoot ('config.stage.'+[Guid]::NewGuid().ToString('N')+'.json')
try{
  $utf=New-Object System.Text.UTF8Encoding($false)
  [IO.File]::WriteAllText($temp,($c|ConvertTo-Json -Depth 6),$utf)
  & $node -e "const {inspectConfig}=require('./preflight.cjs');const r=inspectConfig(process.argv[1]);console.log(JSON.stringify({ok:r.ok,code:r.code,issues:r.issues||[]}));process.exitCode=r.ok?0:3" $temp
  if($LASTEXITCODE -ne 0){throw 'Metadata preflight refused. No config saved.'}
  [IO.File]::Move($temp,$dest)
  Write-Host 'Local configuration saved; no stream or session opened. Run doctor, configure and independently verify routes before launch.'
}finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp}}
