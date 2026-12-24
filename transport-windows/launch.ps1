# Requires PowerShell 7+ or Windows PowerShell 5.1, Node 24 and locally built .NET adapter.
$ErrorActionPreference='Stop'
$base=$PSScriptRoot
Set-Location -LiteralPath $base
if(Test-Path -LiteralPath (Join-Path $base 'ARM-PCM.json')){throw 'Existing arm; revoke and verify no active session first.'}
if(Test-Path -LiteralPath (Join-Path $base '.session-lock')){throw 'Existing session lock; check no running bridge before recovery.'}
if(!(Test-Path -LiteralPath (Join-Path $base 'adapter\bin\Release\net10.0\Roomline.Pcm.exe'))){throw 'Build adapter before launch.'}
$node=(Get-Command node -CommandType Application | Select-Object -First 1).Source
& $node (Join-Path $base 'doctor.cjs')
if($LASTEXITCODE -ne 0){throw 'Doctor refused; no credential requested, no arm created.'}
Write-Host 'The selected config is stored locally. Inspect it privately if needed; not printed here.'
Write-Host 'Confirm this is your authorized private room with only you present; native assistant call started; dedicated endpoint routing checked; no other desktop sources feed routes. Stop if any change.'
$accept=Read-Host 'Type ARM PRIVATE OWNER'
if($accept -cne 'ARM PRIVATE OWNER'){throw 'Not armed.'}
$secret=Read-Host -Prompt 'Bot token (never paste in config/arguments)' -AsSecureString
if($secret.Length -lt 20 -or $secret.Length -gt 256){$secret.Dispose();throw 'Credential length refused; no arm created.'}
$secretPointer=[IntPtr]::Zero
$process=$null
$plain=$null
$armHash=$null
try {
  & $node (Join-Path $base 'new-arm.cjs') --operator-attested
  if($LASTEXITCODE -ne 0){throw 'Arm refused.'}
  $armHash=(Get-FileHash -LiteralPath (Join-Path $base 'ARM-PCM.json') -Algorithm SHA256).Hash
  $psi=New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName=$node
  $psi.WorkingDirectory=$base
  $psi.Arguments='transport.cjs'
  $psi.UseShellExecute=$false
  $psi.RedirectStandardInput=$true
  $psi.CreateNoWindow=$false
  $process=[System.Diagnostics.Process]::Start($psi)
  $secretPointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  $plain=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
  $process.StandardInput.WriteLine($plain)
  $process.StandardInput.Close()
  $plain=$null
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
  $secretPointer=[IntPtr]::Zero
  $process.WaitForExit()
  if($process.ExitCode -ne 0){Write-Warning 'Transport closed or refused. Check generic status above.'}
} finally {
  if($secretPointer -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)}
  $plain=$null
  $secret.Dispose()
  $armPath=Join-Path $base 'ARM-PCM.json'
  if($armHash -and (Test-Path -LiteralPath $armPath) -and (Get-FileHash -LiteralPath $armPath -Algorithm SHA256).Hash -eq $armHash){Remove-Item -LiteralPath $armPath}
  if($process -and !$process.HasExited){if(!$process.WaitForExit(3000)){$process.Kill()}}
  if($process){$process.Dispose()}
}
