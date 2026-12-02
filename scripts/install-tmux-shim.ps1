#requires -Version 7.0
<#
.SYNOPSIS
  Installs tmux-shim/ of this repository, which makes Claude Code agent-team teammates start in hc terminals.

.DESCRIPTION
  - Copies tmux.cmd and the .mjs files to the install directory (default
    %LOCALAPPDATA%\Programs\herdr-tmux-shim) and removes .mjs files the repository no longer has.
  - -Enable puts the install directory first on the user PATH, ahead of any real tmux (psmux).
    -Disable takes it off again. Neither touches the machine PATH.
  - Never edits Claude Code's settings: `"teammateMode": "tmux"` in ~/.claude/settings.json is set by hand.
  - New terminals pick up a PATH change only after the programs that start them (Herdr, hc core) restart.

.EXAMPLE
  ./scripts/install-tmux-shim.ps1 -WhatIf    # show what would change
  ./scripts/install-tmux-shim.ps1            # copy the files
  ./scripts/install-tmux-shim.ps1 -Enable    # copy the files and put them first on the user PATH
  ./scripts/install-tmux-shim.ps1 -Disable   # take the install directory off the user PATH
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'Programs\herdr-tmux-shim'),
    [switch]$Enable,
    [switch]$Disable
)
$ErrorActionPreference = 'Stop'
if ($Enable -and $Disable) { throw 'Pass -Enable or -Disable, not both.' }

$source = Join-Path (Split-Path $PSScriptRoot) 'tmux-shim'
$InstallDir = [IO.Path]::GetFullPath($InstallDir)

function Get-UserPathEntries {
    @([Environment]::GetEnvironmentVariable('Path', 'User') -split ';' | Where-Object { $_ })
}
function Test-SameDirectory([string]$a, [string]$b) {
    $a.TrimEnd('\') -ieq $b.TrimEnd('\')
}
function Set-UserPathEntries([string[]]$entries, [string]$action) {
    if ($PSCmdlet.ShouldProcess('user PATH', $action)) {
        [Environment]::SetEnvironmentVariable('Path', ($entries -join ';'), 'User')
    }
}

if ($Disable) {
    $entries = Get-UserPathEntries
    $kept = @($entries | Where-Object { -not (Test-SameDirectory $_ $InstallDir) })
    if ($kept.Count -eq $entries.Count) { Write-Host "Not on the user PATH: $InstallDir"; return }
    Set-UserPathEntries $kept "remove $InstallDir"
    Write-Host "Removed from the user PATH: $InstallDir"
    return
}

# Copy what differs; drop .mjs files the repository no longer has.
$files = @(Get-ChildItem -LiteralPath $source -File | Where-Object { $_.Name -eq 'tmux.cmd' -or $_.Extension -eq '.mjs' })
if ($files.Count -eq 0) { throw "No shim files in $source" }
Write-Host "Install directory: $InstallDir"
foreach ($file in $files) {
    $target = Join-Path $InstallDir $file.Name
    $same = (Test-Path -LiteralPath $target) -and
        ((Get-FileHash -LiteralPath $target).Hash -eq (Get-FileHash -LiteralPath $file.FullName).Hash)
    if ($same) { continue }
    Write-Host "  copy    $($file.Name)"
    if ($PSCmdlet.ShouldProcess($target, 'copy')) {
        New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $target -Force
    }
}
if (Test-Path -LiteralPath $InstallDir) {
    Get-ChildItem -LiteralPath $InstallDir -File -Filter '*.mjs' |
        Where-Object { $files.Name -notcontains $_.Name } |
        ForEach-Object {
            Write-Host "  remove  $($_.Name)"
            if ($PSCmdlet.ShouldProcess($_.FullName, 'remove')) { Remove-Item -LiteralPath $_.FullName -Force }
        }
}

# What the shim needs at run time.
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Warning 'node is not on PATH: tmux.cmd cannot run.' }
$hc = Join-Path $env:LOCALAPPDATA 'Programs\herdr-core\hc.exe'
if (-not (Test-Path -LiteralPath $hc) -and -not (Get-Command hc -ErrorAction SilentlyContinue)) {
    Write-Warning 'hc (herdr-core) was not found.'
}
$sh = Join-Path ($env:ProgramFiles ?? 'C:\Program Files') 'Git\bin\sh.exe'
if (-not (Test-Path -LiteralPath $sh) -and -not (Get-Command sh -ErrorAction SilentlyContinue)) {
    Write-Warning 'sh.exe (Git for Windows) was not found: set HC_TMUX_SH to a POSIX shell.'
}

if ($Enable) {
    $entries = Get-UserPathEntries
    if ($entries.Count -gt 0 -and (Test-SameDirectory $entries[0] $InstallDir)) {
        Write-Host 'Already first on the user PATH.'
    } else {
        $rest = @($entries | Where-Object { -not (Test-SameDirectory $_ $InstallDir) })
        Set-UserPathEntries (@($InstallDir) + $rest) "put $InstallDir first"
        Write-Host "First on the user PATH: $InstallDir"
        Write-Host 'Restart Herdr and hc core so new terminals see it.'
    }
    Write-Host 'Also set "teammateMode": "tmux" in ~/.claude/settings.json, then restart Claude Code.'
} elseif (-not (Get-UserPathEntries | Where-Object { Test-SameDirectory $_ $InstallDir })) {
    Write-Host 'Not on the user PATH yet: run again with -Enable.'
}
