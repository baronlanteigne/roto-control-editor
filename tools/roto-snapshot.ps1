<#
  Dev tool (Windows): reads every control of all 64 setups into a text file, as Roto's replies in hex. Writes nothing to Roto.
    .\tools\roto-snapshot.ps1 -Port COM5 -Out before.txt
  Then: node tools/compare-snapshots.mjs before.txt after.txt
  Close every program that holds the port first. Takes about 75 s.
#>
param([Parameter(Mandatory)] [string]$Port, [Parameter(Mandatory)] [string]$Out)
$ErrorActionPreference = 'Stop'
$sp = New-Object System.IO.Ports.SerialPort $Port, 115200, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)
$sp.DtrEnable = $true; $sp.RtsEnable = $true
try { $sp.Open() } catch { Write-Output "$Port OPEN FAILED: $($_.Exception.Message)"; exit 1 }
Start-Sleep -Milliseconds 100
$sp.DiscardInBuffer()

# One request, its reply ($length bytes when its code is 00, else 2). Roto's own messages (5A …) are skipped.
function Ask([byte[]]$tx, [int]$length) {
  $sp.Write($tx, 0, $tx.Length)
  $buf = New-Object System.Collections.Generic.List[byte]
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt 500) {
    while ($sp.BytesToRead -gt 0) { $buf.Add([byte]$sp.ReadByte()) }
    while ($buf.Count -gt 0 -and $buf[0] -ne 0xA5) {
      if ($buf[0] -ne 0x5A) { $buf.RemoveAt(0); continue }
      if ($buf.Count -lt 5) { break }
      $n = 5 + $buf[3] * 256 + $buf[4]
      if ($buf.Count -lt $n) { break }
      $buf.RemoveRange(0, $n)
    }
    if ($buf.Count -ge 2 -and $buf[0] -eq 0xA5) {
      $n = if ($buf[1] -eq 0) { $length } else { 2 }
      if ($buf.Count -ge $n) { return ,($buf.GetRange(0, $n).ToArray()) }
    }
    Start-Sleep -Milliseconds 1
  }
  throw "no reply to $(Hex $tx)"
}
function Hex($b) { ($b | ForEach-Object { $_.ToString('X2') }) -join ' ' }

try {
  $null = Ask @(0x5A, 1, 1, 0, 0) 12
  $lines = New-Object System.Collections.Generic.List[string]
  for ($si = 0; $si -lt 64; $si++) {
    $lines.Add("$si name $(Hex (Ask @(0x5A, 2, 2, 0, 1, $si) 16))")
    foreach ($kind in 5, 6) { for ($ci = 0; $ci -lt 32; $ci++) {
      $r = Ask @(0x5A, 2, $kind, 0, 2, $si, $ci) 239
      if ($r[1] -eq 0xFD) { $lines.Add("$si $kind $ci FD"); continue }
      if ($r[1] -ne 0 -or $r[2] -ne $si -or $r[3] -ne $ci) { throw "setup $($si + 1), control $($ci + 1): $(Hex $r[0..3])" }
      $lines.Add("$si $kind $ci $(Hex $r)")
    } }
  }
  [IO.File]::WriteAllLines($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Out), $lines)
  Write-Output "$($lines.Count) entries in $Out"
} catch { Write-Output "ERROR: $($_.Exception.Message)"; exit 1 }
finally { $sp.Close() }
