# Run with BlinkSentry already open. No camera controls or settings are changed.
param([ValidateRange(3, 300)][int]$Seconds = 30)

$ErrorActionPreference = 'Stop'
$apps = @(Get-Process -Name blinksentry -ErrorAction SilentlyContinue)
if ($apps.Count -ne 1) { throw 'Open exactly one BlinkSentry instance before measuring.' }
$app = $apps[0]

function Get-BlinkSentryProcesses {
    if ($app.HasExited) { throw 'BlinkSentry exited during measurement.' }
    $ids = @($app.Id)
    if ($PSVersionTable.PSVersion.Major -ge 7) {
        $workers = Get-Process -Name msedgewebview2 -ErrorAction SilentlyContinue |
            Select-Object Id, @{Name='ParentId'; Expression={$_.Parent.Id}}
    } else {
        $workers = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" |
            Select-Object @{Name='Id'; Expression={$_.ProcessId}}, @{Name='ParentId'; Expression={$_.ParentProcessId}}
    }
    do {
        $size = $ids.Count
        foreach ($worker in $workers) {
            if ($worker.ParentId -in $ids -and $worker.Id -notin $ids) { $ids += $worker.Id }
        }
    } while ($size -lt $ids.Count)
    if ($ids.Count -eq 1) { throw 'WebView2 processes unavailable. Wait for BlinkSentry to load and retry.' }
    Get-Process -Id $ids -ErrorAction SilentlyContinue
}

$clock = [Diagnostics.Stopwatch]::StartNew()
$previous = @{}
$cpuSeconds = 0
$memory = @()
do {
    $current = @{}
    $privateBytes = 0
    foreach ($worker in Get-BlinkSentryProcesses) {
        $key = $worker.Id
        $current[$key] = $worker.CPU
        if ($previous.ContainsKey($key)) {
            $cpuSeconds += [Math]::Max(0.0, ($current[$key] - $previous[$key]))
        }
        $privateBytes += $worker.PrivateMemorySize64
    }
    $memory += $privateBytes / 1MB
    $previous = $current
    if ($clock.Elapsed.TotalSeconds -ge $Seconds) { break }
    Start-Sleep -Milliseconds 1000
} while ($true)
$clock.Stop()
$totals = $memory | Measure-Object -Average -Maximum
[PSCustomObject]@{
    Seconds = [Math]::Round($clock.Elapsed.TotalSeconds, 1)
    AverageCpuPercent = [Math]::Round(100 * $cpuSeconds / $clock.Elapsed.TotalSeconds / [Environment]::ProcessorCount, 2)
    AveragePrivateMiB = [Math]::Round($totals.Average, 1)
    PeakPrivateMiB = [Math]::Round($totals.Maximum, 1)
    ProcessesAtEnd = $previous.Count
}
