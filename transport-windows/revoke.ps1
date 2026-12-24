# No credential, join, recording or route modification. Removes only the local authorization marker.
$ErrorActionPreference='Stop'
$arm=Join-Path $PSScriptRoot 'ARM-PCM.json'
if(Test-Path -LiteralPath $arm){Remove-Item -LiteralPath $arm;Write-Host 'Local authorization removed. Bridge should stop; confirm adapter and Discord bot disconnect.'}
else{Write-Host 'No local authorization marker present.'}
if(Test-Path -LiteralPath (Join-Path $PSScriptRoot '.session-lock')){Write-Host 'Session lock remains; shutdown is not yet independently verified. Do not remove a lock before confirming both processes stopped.'}
