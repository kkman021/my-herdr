#requires -Version 7.0
<#
.SYNOPSIS
  Brings live changes from the Herdr home back into herdr-app/ of this repository.

.DESCRIPTION
  Use it when a file was changed in place: Herdr's settings screen wrote settings.json, an agent edited a
  live mod, or a shipped mod or layout was cloned there (mod.clone / layout.clone) and should now be tracked.
  - Without -Add: refreshes the files this repository already tracks, and picks up new files inside its
    own mod folders.
  - -Add mods/<name>, layouts/<name>.json or keys.json: starts tracking that item. Herdr's shipped mods and
    layouts are refused (clone them first).
  - Only files that changed live since the last deploy or pull are copied: a repository edit not deployed yet
    is never overwritten (it is listed as "skip").
  Generated or ignored files (jsconfig.json, *.d.ts, hidden files, node_modules) are never copied.
  Review the result with `git diff`.

.EXAMPLE
  ./scripts/pull.ps1
  ./scripts/pull.ps1 -Add mods/my-status, layouts/work.json, keys.json
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$HerdrHome = '',
    [string[]]$Add = @()
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/common.ps1"
$HerdrHome = Get-HerdrHome $HerdrHome
$manifest = Read-Manifest $HerdrHome

$wanted = [Collections.Generic.HashSet[string]]::new()
Get-RepoFiles | ForEach-Object { [void]$wanted.Add($_) }
Assert-NotShipped $HerdrHome @($wanted)

$folders = @(Get-RepoMods | ForEach-Object { "mods/$_" })
$added = @()
foreach ($item in $Add) {
    $rel = $item.Replace('\', '/').Trim('/')
    if ($rel -notmatch '^(mods/[^/.][^/]*|layouts/[^/.][^/]*\.json|keys\.json)$') {
        throw "-Add takes mods/<name>, layouts/<name>.json or keys.json: $item"
    }
    if (-not (Test-Path -LiteralPath (Join-Path $HerdrHome $rel))) { throw "Not found in the Herdr home: $rel" }
    Assert-NotShipped $HerdrHome @($rel)
    if ($rel -like 'mods/*') { $folders += $rel } else { [void]$wanted.Add($rel) }
    $added += $rel
}
foreach ($folder in $folders) {
    Get-OwnFiles $HerdrHome (Join-Path $HerdrHome $folder) | ForEach-Object { [void]$wanted.Add($_) }
}

$changed = 0
$verb = if ($WhatIfPreference) { 'would pull' } else { 'pulled' }
foreach ($rel in ($wanted | Sort-Object)) {
    $live = Join-Path $HerdrHome $rel
    $repo = Join-Path $Script:RepoHerdr $rel
    $liveHash = Get-Hash $live
    if (-not $liveHash) { Write-Warning "missing live (run deploy.ps1, or delete it from the repository): $rel"; continue }
    if ($liveHash -eq (Get-Hash $repo)) { continue }
    # Live unchanged since the last deploy/pull, so the difference is a repository edit: keep it.
    $isNew = $added | Where-Object { $rel -eq $_ -or $rel.StartsWith("$_/") }
    if (-not $isNew -and $manifest.ContainsKey($rel) -and $liveHash -eq $manifest[$rel]) {
        Write-Host "  skip    $rel (the repository is newer; run deploy.ps1)"
        continue
    }
    if ($PSCmdlet.ShouldProcess($repo, 'copy from live')) {
        New-Item -ItemType Directory -Force -Path (Split-Path $repo) | Out-Null
        Copy-Item -LiteralPath $live -Destination $repo -Force
    }
    Write-Host "  $verb  $rel"
    $changed++
}
if ($changed -eq 0) { Write-Host 'Nothing to pull from the live files.' }
if ($WhatIfPreference) { return }

# Record the live hashes of what the repository and the live home now share, so the next deploy sees no drift.
$shared = @(Get-RepoFiles | Where-Object { (Get-Hash (Join-Path $HerdrHome $_)) -eq (Get-Hash (Join-Path $Script:RepoHerdr $_)) })
$keep = @($manifest.Keys | Where-Object { $shared -notcontains $_ -and (Get-RepoFiles) -contains $_ })
Write-Manifest $HerdrHome ($shared + $keep)
