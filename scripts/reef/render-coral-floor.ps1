param(
    [ValidateSet('reef', 'deep')][string]$Arena = 'reef',
    [string]$Configuration = 'scripts/reef/coral-floor-blend.json',
    [string]$ReviewName = 'coral-floor'
)
$ErrorActionPreference = 'Stop'
$reefRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
if ($ReviewName -notmatch '^[a-z0-9-]+$') { throw 'ReviewName must contain lowercase letters, digits and hyphens only.' }
$reefConfiguration = (Resolve-Path -LiteralPath (Join-Path $reefRoot $Configuration)).Path
$reefOutput = Join-Path $reefRoot "artifacts\unreal-quality-$ReviewName-$Arena"
[IO.Directory]::CreateDirectory($reefOutput) | Out-Null
$reefStatusPath = Join-Path $reefOutput 'render-status.json'
if (Test-Path -LiteralPath $reefStatusPath) { throw 'Review output already exists. Choose a new ReviewName to preserve earlier renders.' }
$env:SEAREALM_REEF_RENDER_MODE = 'realtime'
$env:SEAREALM_REEF_HERO = '1'
$env:SEAREALM_REEF_CLEAN = '1'
$env:SEAREALM_REEF_ARENA = $Arena
$env:SEAREALM_REEF_OUTPUT = $reefOutput
$env:SEAREALM_REEF_CORAL_BLEND = $reefConfiguration
$reefEditor = 'C:\Program Files\Epic Games\UE_5.8\Engine\Binaries\Win64\UnrealEditor-Cmd.exe'
$reefArguments = @(
    '"C:\UnrealProjects\Ocean\Ocean.uproject"',
    "-ExecutePythonScript=`"$(Join-Path $PSScriptRoot 'render-original-reference.py')`"",
    '-EnablePlugins=PythonScriptPlugin,EditorScriptingUtilities',
    '-unattended', '-nosplash', '-RenderOffscreen', '-NoSound',
    "-abslog=`"$(Join-Path $reefOutput 'render.log')`""
)
Write-Output "Rendering $Arena with $reefConfiguration into $reefOutput"
$reefProcess = Start-Process -FilePath $reefEditor -ArgumentList $reefArguments -WindowStyle Hidden -PassThru -Wait
$processReport = @{ exitCode = $reefProcess.ExitCode; processId = $reefProcess.Id } | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $reefOutput 'render-process.json'), $processReport)
if ($reefProcess.ExitCode -ne 0) { throw "Unreal exited with code $($reefProcess.ExitCode); see $reefOutput\render.log" }
if (!(Test-Path -LiteralPath $reefStatusPath)) { throw 'Unreal did not produce a render status.' }
$reefStatus = Get-Content -LiteralPath $reefStatusPath -Raw | ConvertFrom-Json
if ($reefStatus.status -ne 'complete' -or !$reefStatus.success) { throw "Capture did not complete: $($reefStatus.status)" }
Write-Output "Completed $Arena capture in $($reefStatus.elapsedSeconds) seconds. Source level and materials were not saved."
