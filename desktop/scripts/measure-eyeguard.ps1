# Run with BlinkSentry already open. No camera controls or settings are changed.
param(
    [ValidateRange(3, 1800)][int]$Seconds = 30,
    [switch]$Compare
)

$ErrorActionPreference = 'Stop'
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$apps = @(Get-Process -Name blinksentry -ErrorAction SilentlyContinue |
    Where-Object { $_.SessionId -eq $session })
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
    $live = @(Get-Process -Id $ids -ErrorAction SilentlyContinue)
    if ($app.HasExited -or $live.Count -lt 2) { throw 'BlinkSentry or its WebView2 workers exited. Retry the test.' }
    $live
}

function Measure-BlinkSentryStage([string]$Stage) {
    $clock = [Diagnostics.Stopwatch]::new()
    $previous = @{}
    $cpuSeconds = 0.0
    $memory = [Collections.Generic.List[double]]::new()
    $hostTotal = 0.0
    $changed = $false
    $batteryStart = $null
    $onBattery = $powerAvailable
    do {
        $current = @{}
        $privateBytes = 0L
        $hostBytes = 0L
        foreach ($worker in Get-BlinkSentryProcesses) {
            # A newly created worker can reuse an old PID.
            $key = "$($worker.Id)/$($worker.StartTime.Ticks)"
            $current[$key] = $worker.TotalProcessorTime.TotalSeconds
            if ($previous.ContainsKey($key)) {
                $cpuSeconds += [Math]::Max(0.0, ($current[$key] - $previous[$key]))
            } elseif ($clock.IsRunning) {
                $changed = $true
            }
            $bytes = $worker.PrivateMemorySize64
            if ($worker.Id -eq $app.Id) { $hostBytes = $bytes }
            $privateBytes += $bytes
        }
        if ($clock.IsRunning -and $previous.Count -ne $current.Count) { $changed = $true }
        $memory.Add($privateBytes / 1MB)
        $hostTotal += $hostBytes / 1MB
        $previous = $current
        if ($onBattery) {
            $power = [System.Windows.Forms.SystemInformation]::PowerStatus
            $onBattery = $power.PowerLineStatus -eq 'Offline' -and
                $power.BatteryChargeStatus -notin @('NoSystemBattery', 'Unknown') -and
                $power.BatteryLifePercent -ge 0 -and $power.BatteryLifePercent -le 1
            $batteryEnd = [Math]::Round(100.0 * $power.BatteryLifePercent)
            if ($null -eq $batteryStart) { $batteryStart = $batteryEnd }
        }
        if (!$clock.IsRunning) { $clock.Start() }
        $remaining = $Seconds - $clock.Elapsed.TotalSeconds
        if ($remaining -le 0) { break }
        if ($Compare) {
            Write-Progress -Activity "Measuring $Stage" -Status "$([Math]::Ceiling($remaining)) seconds left" -PercentComplete (100 - 100 * $remaining / $Seconds)
        }
        Start-Sleep -Milliseconds ([Math]::Min(1000.0, [Math]::Ceiling($remaining * 1000)))
    } while ($true)
    $clock.Stop()
    if ($Compare) { Write-Progress -Activity "Measuring $Stage" -Completed }
    if ($changed) { Write-Warning "$Stage workers changed during sampling. CPU may be understated. Repeat this stage for a stable comparison." }
    $totals = $memory | Measure-Object -Average -Maximum
    $hostAverage = $hostTotal / $memory.Count
    [PSCustomObject]@{
        Stage = $Stage
        Seconds = [Math]::Round($clock.Elapsed.TotalSeconds, 1)
        AverageCpuPercent = [Math]::Round(100 * $cpuSeconds / $clock.Elapsed.TotalSeconds / [Environment]::ProcessorCount, 2)
        AveragePrivateMiB = [Math]::Round($totals.Average, 1)
        PeakPrivateMiB = [Math]::Round($totals.Maximum, 1)
        AverageHostMiB = [Math]::Round($hostAverage, 1)
        AverageWebViewMiB = [Math]::Round($totals.Average - $hostAverage, 1)
        EndPrivateMiB = [Math]::Round($memory[-1], 1)
        ProcessesAtEnd = $previous.Count
        Battery = if ($onBattery) { "$batteryStart% -> $batteryEnd%" } else { 'N/A' }
    }
}

$powerAvailable = $true
try { Add-Type -AssemblyName System.Windows.Forms } catch { $powerAvailable = $false }
if (!$Compare) { Measure-BlinkSentryStage 'Current'; return }

Write-Host "Four $Seconds-second runs. Keep the screen unlocked and use the same lighting and workload."
Write-Host 'You control the camera. The script cannot verify your face or camera state.'
$stages = [ordered]@{
    'Camera off' = 'Stop the camera and close BlinkSentry to the tray.'
    'Tracking' = 'Start the camera, check tracking, close to the tray and keep your face visible.'
    'Away' = 'Leave monitoring on in the tray. After pressing Enter, move out of view.'
    'Stopped' = 'Right-click the tray icon and select Stop camera. Leave BlinkSentry running in the tray.'
}
$results = foreach ($stage in $stages.Keys) {
    [void](Read-Host "$($stages[$stage]) Press Enter when ready")
    Write-Host "$stage - measuring in 5 seconds..."
    Start-Sleep -Seconds 5
    Measure-BlinkSentryStage $stage
}
Write-Host 'CPU is a share of total capacity. Delta is in percentage points above camera off.'
Write-Host 'Private committed MiB: Host and WebView are averages. End is the last sample.'
Write-Host 'WebView includes the UI and detector. Battery covers the whole laptop while unplugged.'
Write-Host ("After stop vs initial camera off (end samples): {0:+0.0;-0.0;0.0} MiB" -f ($results[-1].EndPrivateMiB - $results[0].EndPrivateMiB))
foreach ($row in $results) {
    [PSCustomObject]@{
        Stage = $row.Stage
        'CPU %' = $row.AverageCpuPercent
        'Delta' = [Math]::Round($row.AverageCpuPercent - $results[0].AverageCpuPercent, 2)
        Host = $row.AverageHostMiB
        WebView = $row.AverageWebViewMiB
        Avg = $row.AveragePrivateMiB
        Peak = $row.PeakPrivateMiB
        End = $row.EndPrivateMiB
        Battery = $row.Battery
    }
}
