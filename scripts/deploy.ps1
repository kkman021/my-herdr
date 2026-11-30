#requires -Version 7.0
<#
.SYNOPSIS
  Deploys herdr-app/ of this repository to the Herdr home (~/.config/herdr-app, or $env:HERDR_APP_HOME).

.DESCRIPTION
  - Copies only files that differ; mod.json files go first, so a new mod folder is never seen without it.
  - Removes files from this repository's own mod folders that the repository no longer has, and the files of
    a mod folder this repository deployed before and has since deleted.
  - Never touches generated or ignored files (jsconfig.json, *.d.ts, hidden files, node_modules), Herdr's shipped
    mods and layouts, or anything outside the paths it owns; refuses to own a shipped mod or layout name.
  - Refuses when a live file it would overwrite or remove changed since the last deploy or pull, or was never
    deployed by this repository (Herdr's settings screen, an edit made in place, a file an agent added live):
    run pull.ps1 first to bring that change into the repository, or pass -Force to overwrite it.
  - Backs up every file it overwrites or removes to ~/.config/herdr-app-backups/<time>-deploy/.
  - Runs `herdr-app check` on each own mod afterwards.

.EXAMPLE
  ./scripts/deploy.ps1 -WhatIf     # show what would change
  ./scripts/deploy.ps1
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$HerdrHome = '',
    [switch]$Force,
    [switch]$NoBackup,
    [switch]$SkipCheck
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/common.ps1"
$HerdrHome = Get-HerdrHome $HerdrHome

$manifest = Read-Manifest $HerdrHome
$repoFiles = @(Get-RepoFiles)
Assert-NotShipped $HerdrHome $repoFiles

# Files to copy: differ from the live copy, mod.json first, then everything else, layouts last.
$copies = @($repoFiles | Where-Object { (Get-Hash (Join-Path $Script:RepoHerdr $_)) -ne (Get-Hash (Join-Path $HerdrHome $_)) } |
    Sort-Object { if ($_ -like '*/mod.json') { 0 } elseif ($_ -like 'layouts/*') { 2 } else { 1 } }, { $_ })

# Files to remove: live in an own mod folder but gone from the repository, plus the live files of a mod folder
# the manifest says this repository deployed and the repository no longer has.
$repoMods = @(Get-RepoMods)
$goneMods = @($manifest.Keys | Where-Object { $_ -match '^mods/([^/]+)/' -and $repoMods -notcontains $Matches[1] } |
    ForEach-Object { ($_ -split '/')[1] } | Sort-Object -Unique)
$removals = @(foreach ($mod in $repoMods + $goneMods) {
    Get-OwnFiles $HerdrHome (Join-Path $HerdrHome 'mods' $mod) | Where-Object { $repoFiles -notcontains $_ }
})

# A live file this deploy would overwrite or remove is protected when it changed since the last deploy/pull
# (drift), or exists without ever having been deployed by this repository (unknown). A file deleted live is
# neither: it is simply restored.
$touched = $copies + $removals
$drift = @($touched | Where-Object {
    $live = Get-Hash (Join-Path $HerdrHome $_)
    $live -and $manifest.ContainsKey($_) -and $live -ne $manifest[$_]
})
$unknown = @($touched | Where-Object { -not $manifest.ContainsKey($_) -and (Test-Path -LiteralPath (Join-Path $HerdrHome $_)) })

Write-Host "Herdr home: $HerdrHome"
if ($touched.Count -eq 0) { Write-Host 'Nothing to deploy: the live files match the repository.' }
$copies | ForEach-Object { Write-Host "  copy    $_" }
$removals | ForEach-Object { Write-Host "  remove  $_" }

if (($drift.Count -gt 0 -or $unknown.Count -gt 0) -and -not $Force) {
    $drift | ForEach-Object { Write-Warning "changed live since the last deploy/pull: $_" }
    $unknown | ForEach-Object { Write-Warning "live file not deployed by this repository before: $_" }
    if (-not $WhatIfPreference) {
        throw 'Live files would be overwritten or removed. Run ./scripts/pull.ps1 to keep those changes, or -Force to overwrite them (a backup is kept).'
    }
}

if (-not $NoBackup -and -not $WhatIfPreference -and $touched.Count -gt 0) {
    $backup = Join-Path (Split-Path $HerdrHome) 'herdr-app-backups' ("{0}-deploy" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
    foreach ($rel in $touched) {
        $live = Join-Path $HerdrHome $rel
        if (Test-Path -LiteralPath $live) {
            $dst = Join-Path $backup $rel
            New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
            Copy-Item -LiteralPath $live -Destination $dst -Force
        }
    }
    if (Test-Path -LiteralPath $backup) { Write-Host "Backup: $backup" }
}

foreach ($rel in $copies) {
    $dst = Join-Path $HerdrHome $rel
    if ($PSCmdlet.ShouldProcess($dst, 'copy')) {
        New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
        Copy-Item -LiteralPath (Join-Path $Script:RepoHerdr $rel) -Destination $dst -Force
    }
}
foreach ($rel in $removals) {
    $dst = Join-Path $HerdrHome $rel
    if ($PSCmdlet.ShouldProcess($dst, 'remove')) { Remove-Item -LiteralPath $dst -Force }
}
if ($WhatIfPreference) { return }

Write-Manifest $HerdrHome $repoFiles

if ($SkipCheck) { return }
$app = Get-HerdrApp
if (-not $app) { Write-Warning 'herdr-app not found: skipped `herdr-app check`.'; return }
$failed = @()
foreach ($mod in $repoMods) {
    $r = Invoke-HerdrApp $app @('check', (Join-Path $HerdrHome 'mods' $mod))
    if ($r.ExitCode -ne 0) { $failed += $mod; Write-Warning "check failed: $mod`n$($r.Output)" } else { Write-Host "  check   ${mod}: ok" }
}
if ($failed.Count -gt 0) { throw "herdr-app check failed for: $($failed -join ', ')" }
