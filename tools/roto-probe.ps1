<#
  Dev tool (Windows): send one Serial API request to ROTO-CONTROL and print the reply.
    .\tools\roto-probe.ps1 -Port COM5 -Hex "5A 01 01 00 00"     # GET FW
    .\tools\roto-probe.ps1 -Port COM5 -TimeoutMs 10000          # listen only (change setup on Roto meanwhile)
  Close every program that holds the port first (ROTO-SETUP, the editor).
  Roto shows two serial ports; only the first answers. Never send the other more than one probe.
#>
param(
    [Parameter(Mandatory)] [string]$Port,
    [string]$Hex = '',
    [int]$TimeoutMs = 800
)
$sp = New-Object System.IO.Ports.SerialPort $Port, 115200, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)
$sp.DtrEnable = $true
$sp.RtsEnable = $true
$sp.ReadTimeout = 50
try {
    $sp.Open()
} catch {
    Write-Output "$Port OPEN FAILED: $($_.Exception.Message)"
    exit 1
}
Start-Sleep -Milliseconds 100
$sp.DiscardInBuffer()
if ($Hex) {
    $bytes = [byte[]]($Hex -split '\s+' | Where-Object { $_ } | ForEach-Object { [Convert]::ToByte($_, 16) })
    $sp.Write($bytes, 0, $bytes.Length)
}
$buf = New-Object System.Collections.Generic.List[byte]
$sw = [Diagnostics.Stopwatch]::StartNew()
while ($sw.ElapsedMilliseconds -lt $TimeoutMs) {
    while ($sp.BytesToRead -gt 0) { $buf.Add([byte]$sp.ReadByte()) }
    Start-Sleep -Milliseconds 10
}
$sp.Close()
$hexOut = ($buf | ForEach-Object { $_.ToString('X2') }) -join ' '
$ascii = -join ($buf | ForEach-Object { if ($_ -ge 32 -and $_ -lt 127) { [char]$_ } else { '.' } })
Write-Output "$Port  TX: $Hex"
Write-Output "$Port  RX ($($buf.Count) bytes): $hexOut"
Write-Output "$Port  ASCII: $ascii"
