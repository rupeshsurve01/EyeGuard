# Script-scoped process fixtures exercise both Windows PowerShell and pwsh.
# No running app, camera, or interactive input is required.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$profiler = Join-Path $PSScriptRoot '../scripts/measure-eyeguard.ps1'
$fixture = @{ Stage = 0; Ticks = 0; Missing = $false }
$sessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId
$workers = @(
    @{ Id = 13; Parent = @{ Id = 12 } }
    @{ Id = 12; Parent = @{ Id = 11 } }
    @{ Id = 20; Parent = @{ Id = 19 } }
)

function Read-Host {
    $fixture.Stage++
    return ''
}

function Get-CimInstance {
    foreach ($worker in $workers) {
        [PSCustomObject]@{ ProcessId = $worker.Id; ParentProcessId = $worker.Parent.Id }
    }
}

function Get-Process($Name, $Id) {
    if ($Name -eq 'blinksentry') {
        if (!$fixture.Missing) {
            [PSCustomObject]@{ Id = 11; SessionId = $sessionId; HasExited = $false }
        }
        [PSCustomObject]@{ Id = 19; SessionId = $sessionId + 1; HasExited = $false }
    } elseif ($Name -eq 'msedgewebview2') {
        foreach ($worker in $workers) { [PSCustomObject]$worker }
    } else {
        if (($Id | Sort-Object) -join ',' -ne '11,12,13') { throw "Unexpected process tree: $Id" }
        $fixture.Ticks++
        foreach ($processId in $Id) {
            $ms = if ($fixture.Stage -eq 2 -and $processId -eq 13) { 500 * $fixture.Ticks } else { 0 }
            [PSCustomObject]@{
                Id = $processId
                StartTime = [datetime]'2026-01-01'
                TotalProcessorTime = [timespan]::FromMilliseconds($ms)
                PrivateMemorySize64 = if ($processId -eq 11) { 10MB } elseif ($fixture.Stage -eq 4) { 12MB } else { $fixture.Stage * 10MB }
            }
        }
    }
}

$rows = @(& $profiler -Compare -Seconds 3)
if ($rows.Count -ne 4 -or $rows.Stage -join ',' -ne 'Camera off,Tracking,Away,Stopped') { throw 'Unexpected stages' }
if ($rows.Avg -join ',' -ne '30,50,70,34') { throw 'Private memory totals are incorrect' }
if ($rows.Host -join ',' -ne '10,10,10,10' -or $rows.WebView -join ',' -ne '20,40,60,24') { throw 'Wrong host/worker split' }
if (($rows[-1].End - $rows[0].End) -ne 4) { throw 'Wrong post-stop difference' }
if ($rows[1].Delta -le 0 -or $rows[0].Delta -ne 0 -or $rows[2].Delta -ne 0) { throw 'CPU carried across stages' }
if ($rows.Battery -match '^(?!N/A$|[0-9]+% -> [0-9]+%$)') { throw 'Invalid battery display' }
$fixture.Missing = $true
try {
    & $profiler -Seconds 3
    throw 'Accepted a different Windows session'
} catch {
    if ($_.Exception.Message -notlike 'Open exactly one BlinkSentry*') { throw }
}
Write-Host 'Desktop profiling checks passed.'
