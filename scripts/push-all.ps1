# Push to Gitee (origin) and GitHub (github) in parallel.
#
# - Skips a remote when its local tracking ref already equals HEAD (no network).
# - Pushes the rest concurrently and prints per-remote elapsed time.
#
# Usage:
#   git pushall
#   git pushall -NoGithub
#   git pushall -NoGitee
param(
    [switch]$NoGithub,
    [switch]$NoGitee
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root '.git\push-logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$head = (git -C $root rev-parse HEAD).Trim()
$targets = @()
if (-not $NoGitee) { $targets += @{ Name = 'gitee'; Remote = 'origin' } }
if (-not $NoGithub) { $targets += @{ Name = 'github'; Remote = 'github' } }
if ($targets.Count -eq 0) { Write-Host 'nothing to push'; exit 0 }

$todo = @()
foreach ($t in $targets) {
    $ref = "refs/remotes/$($t.Remote)/master"
    $remoteHead = (git -C $root rev-parse --verify --quiet $ref) 2>$null
    if ($remoteHead -and $remoteHead.Trim() -eq $head) {
        Write-Host "[$($t.Name)] up-to-date" -ForegroundColor DarkGray
    } else {
        $todo += $t
    }
}
if ($todo.Count -eq 0) { exit 0 }

$procs = @()
foreach ($t in $todo) {
    $out = Join-Path $logDir "$($t.Name).log"
    $err = "$out.err"
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $p = Start-Process -FilePath 'git' -ArgumentList @('push', $t.Remote, 'master') -WorkingDirectory $root -NoNewWindow -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
    $procs += [pscustomobject]@{ Name = $t.Name; Proc = $p; Out = $out; Err = $err; Watch = $sw }
}

$failed = $false
foreach ($x in $procs) {
    $x.Proc.WaitForExit()
    $x.Watch.Stop()
    $x.Proc.Refresh()
    $code = $x.Proc.ExitCode
    $text = @()
    if (Test-Path $x.Out) { $text += (Get-Content $x.Out -Raw) }
    if (Test-Path $x.Err) { $text += (Get-Content $x.Err -Raw) }
    $body = ($text -join '').Trim()
    $secs = [math]::Round($x.Watch.Elapsed.TotalSeconds, 2)
    # Start-Process 偶尔拿不到 ExitCode（.cmd 包装层），用 git 的输出兜底判断。
    $textOk = ($body -match '->\s+master|Everything up-to-date') -and ($body -notmatch 'fatal:|error:|rejected')
    $hasCode = ($null -ne $code) -and ("$code".Trim() -ne '')
    $ok = if ($hasCode) { [int]$code -eq 0 } else { $textOk }
    if ($ok) {
        Write-Host "[$($x.Name)] OK ($secs s)" -ForegroundColor Green
    } else {
        $failed = $true
        Write-Host "[$($x.Name)] FAILED (exit $code, $secs s)" -ForegroundColor Red
    }
    if ($body) { Write-Host $body }
}

if ($failed) { exit 1 }
