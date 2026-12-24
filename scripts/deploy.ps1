param(
    [switch]$SkipBuild,
    [ValidateRange(1, 65535)][int]$Port = 18745,
    [ValidatePattern('^(https://[a-z0-9-]+(\.[a-z0-9-]+)+)?$')][string]$ServeOrigin = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$exe = Join-Path $root '.venv-windows\Scripts\pythonw.exe'
$name = 'KoStats'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$lock = [Threading.Mutex]::new($false, 'Local\KoStats.Deploy')
try {
    try { $owned = $lock.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owned = $true }
    if (!$owned) { throw 'Another KoStats deployment is running.' }
    $old = Get-ScheduledTask -TaskPath '\' | Where-Object TaskName -eq $name
    if ($old) {
        $definition = Export-ScheduledTask -TaskName $name -TaskPath '\'
        if ($old.Actions.Count -ne 1 -or $old.Actions.Execute -ne $exe -or
            $old.Actions.WorkingDirectory -ne $root -or
            $old.Actions.Arguments -cnotmatch '^-m backend\.app\.windows_prod (\d+)(?: (https://[a-z0-9.-]+))?$') {
            throw 'Existing KoStats task belongs to another installation.'
        }
        if (!$PSBoundParameters.ContainsKey('Port')) { $Port = $Matches[1] }
        if (!$PSBoundParameters.ContainsKey('ServeOrigin')) { $ServeOrigin = [string]$Matches[2] }
    }
    $arguments = "-m backend.app.windows_prod $Port"
    if ($ServeOrigin) { $arguments += ' ' + $ServeOrigin.ToLowerInvariant() }
    $action = New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1)

    Push-Location $root
    $previous = $env:UV_PROJECT_ENVIRONMENT
    $restart = $false
    try {
        if (!$SkipBuild) {
            npm.cmd ci --include=dev --prefer-offline --no-audit --no-fund --prefix frontend
            if ($LASTEXITCODE) { throw 'npm ci failed' }
            npm.cmd run build --prefix frontend
            if ($LASTEXITCODE) { throw 'Frontend build failed' }
        }
        if (!(Test-Path frontend/dist/index.html)) { throw 'Missing frontend build.' }
        if ($old) {
            if ((Export-ScheduledTask -TaskName $name -TaskPath '\') -cne $definition) {
                throw 'KoStats task changed during the build.'
            }
            $restart = $old.State -eq 'Running'
            Stop-ScheduledTask -InputObject $old
            for ($i = 0; $i -lt 30; $i++) {
                if ((Get-ScheduledTask -TaskName $name -TaskPath '\').State -ne 'Running') { break }
                Start-Sleep -Milliseconds 300
            }
            if ($i -eq 30) { throw 'Previous task did not stop.' }
        }
        $probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
        # Task Scheduler can report Ready before pythonw releases its socket.
        for ($i = 0; ; $i++) {
            try {
                $probe.Start()
                break
            } catch [Net.Sockets.SocketException] {
                if (!$old -or $i -ge 40 -or $_.Exception.ErrorCode -ne 10048) { throw }
                Start-Sleep -Milliseconds 250
            } finally { $probe.Stop() }
        }
        $env:UV_PROJECT_ENVIRONMENT = '.venv-windows'
        uv sync --locked
        if ($LASTEXITCODE) { throw 'uv sync failed' }
        $options = @{ TaskName = $name; Action = $action; Trigger = $trigger; Principal = $principal; Settings = $settings }
        if ($old) {
            if ((Export-ScheduledTask -TaskName $name -TaskPath '\') -cne $definition) {
                throw 'KoStats task changed during deployment.'
            }
            $options.Force = $true
        }
        Register-ScheduledTask @options | Out-Null
    } catch {
        if ($restart -and (Export-ScheduledTask -TaskName $name -TaskPath '\') -ceq $definition) {
            Start-ScheduledTask -InputObject $old
        }
        throw
    } finally {
        $env:UV_PROJECT_ENVIRONMENT = $previous
        Pop-Location
    }
    Start-ScheduledTask -TaskName $name -TaskPath '\'
    $url = "http://127.0.0.1:$Port/"
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 1
        try { $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2 } catch { continue }
        if ($response.StatusCode -eq 200 -and (Get-ScheduledTask -TaskName $name -TaskPath '\').State -eq 'Running') {
            Write-Host "KoStats running at $url"
            return
        }
    }
    throw "KoStats did not start at $url. Check Get-ScheduledTaskInfo KoStats."
} finally {
    if ($owned) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
