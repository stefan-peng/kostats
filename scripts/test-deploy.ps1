# Exercise failure recovery without modifying Task Scheduler or installing packages.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$task = [pscustomobject]@{
    TaskName = 'KoStats'
    State = 'Running'
    Actions = @(@{
        Execute = Join-Path $root '.venv-windows\Scripts\pythonw.exe'
        WorkingDirectory = $root
        Arguments = '-m backend.app.windows_prod 18745'
    })
}
function Get-ScheduledTask { $task }
function Export-ScheduledTask { $script:xml }
function New-ScheduledTaskAction {}
function New-ScheduledTaskTrigger {}
function New-ScheduledTaskPrincipal {}
function New-ScheduledTaskSettingsSet {}
function Stop-ScheduledTask { $task.State = 'Ready' }
function Start-ScheduledTask { $task.State = 'Running' }
function Register-ScheduledTask { throw 'registration failure' }
function uv {
    if ($replace) { $script:xml = 'replacement' }
    $script:LASTEXITCODE = 0
}
function Test-Path { $true }

foreach ($replace in $false, $true) {
    $script:xml = 'original'
    $task.State = 'Running'
    $socket = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $socket.Start()
    $port = $socket.LocalEndpoint.Port
    $socket.Stop()
    try {
        & "$PSScriptRoot\deploy.ps1" -SkipBuild -Port $port
        throw 'Expected deployment failure'
    } catch {
        if ($replace) {
            if ($_.Exception.Message -ne 'KoStats task changed during deployment.' -or $task.State -ne 'Ready') { throw }
        } elseif ($_.Exception.Message -ne 'registration failure' -or $task.State -ne 'Running') { throw }
    }
}
