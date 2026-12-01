#requires -Version 7.0
# Shared by deploy.ps1 and pull.ps1. Dot-source it: . "$PSScriptRoot/common.ps1"

$Script:RepoHerdr = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..' 'herdr-app')).Path
# Hidden, so Herdr's hot reload ignores it: the hash of every file the last deploy or pull left in place.
$Script:ManifestName = '.my-herdr-deployed.json'

# Files Herdr writes or ignores inside a mod folder: never copied, removed or recorded either way.
# (AGENTS.md: jsconfig.json and *.d.ts are generated; hidden files and node_modules are not reloaded.)
function Test-Generated([string]$Relative) {
    $name = Split-Path $Relative -Leaf
    $parts = $Relative.Replace('\', '/') -split '/'
    # A hidden folder anywhere in the path (a tool's state such as .omc/) is left out too, not only hidden files.
    return $name -eq 'jsconfig.json' -or $name -like '*.d.ts' -or
        @($parts | Where-Object { $_.StartsWith('.') }).Count -gt 0 -or $parts -contains 'node_modules'
}

function Get-HerdrHome([string]$Given) {
    $home_ = if ($Given) { $Given } elseif ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME '.config' 'herdr-app' }
    if (-not (Test-Path -LiteralPath $home_ -PathType Container)) {
        throw "Herdr home not found: $home_. Install Herdr and start it once first."
    }
    # One absolute form, so relative paths computed from it never depend on the current directory.
    return (Resolve-Path -LiteralPath $home_).Path
}

function Get-HerdrApp {
    $cmd = Get-Command herdr-app -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    if ($env:LOCALAPPDATA) {
        $default = Join-Path $env:LOCALAPPDATA 'Programs' 'herdr-app' 'herdr-app.exe'
        if (Test-Path -LiteralPath $default) { return $default }
    }
    return $null
}

# herdr-app.exe is a GUI-subsystem program: called directly, PowerShell neither waits for it nor gets its
# output or exit code (every herdr-app command: check, status, shot, do, commands). Start-Process -Wait
# with redirected streams gets all three.
function Invoke-HerdrApp([string]$App, [string[]]$Arguments) {
    $out = New-TemporaryFile; $err = New-TemporaryFile
    try {
        $quoted = $Arguments | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }
        $p = Start-Process -FilePath $App -ArgumentList $quoted -Wait -PassThru -NoNewWindow `
            -RedirectStandardOutput $out -RedirectStandardError $err
        return [pscustomobject]@{
            ExitCode = $p.ExitCode
            Output   = "$(Get-Content -LiteralPath $out -Raw)$(Get-Content -LiteralPath $err -Raw)".Trim()
        }
    } finally { Remove-Item -LiteralPath $out, $err -ErrorAction SilentlyContinue }
}

function ConvertTo-Relative([string]$Root, [string]$FullName) {
    return [IO.Path]::GetRelativePath($Root, $FullName).Replace('\', '/')
}

# Relative paths ("mods/ado/main.js", "/" separated) of the files under a folder, generated ones left out.
function Get-OwnFiles([string]$Root, [string]$Folder) {
    if (-not (Test-Path -LiteralPath $Folder -PathType Container)) { return @() }
    Get-ChildItem -LiteralPath $Folder -Recurse -File |
        ForEach-Object { ConvertTo-Relative $Root $_.FullName } |
        Where-Object { -not (Test-Generated $_) }
}

function Get-RepoFiles { Get-OwnFiles $Script:RepoHerdr $Script:RepoHerdr }

# The mod folders this repository owns ("ado", "my-tabs", ...): those with a mod.json. A deleted mod's
# folder can stay behind holding only ignored files Herdr wrote (gpui-kit.d.ts, jsconfig.json); counting
# it would keep its live files and `herdr-app check` an empty folder.
function Get-RepoMods {
    # .Name, not `ForEach-Object Name`: that form honours -WhatIf and would return nothing under it.
    (Get-ChildItem -LiteralPath (Join-Path $Script:RepoHerdr 'mods') -Directory |
        Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'mod.json') -PathType Leaf }).Name
}

# Herdr's shipped mod and layout names, from <home>/installed.json: { "<mod>": {...}, "layout:<name>": {...} }.
function Get-ShippedNames([string]$HerdrHome) {
    $path = Join-Path $HerdrHome 'installed.json'
    $result = @{ Mods = @(); Layouts = @() }
    if (-not (Test-Path -LiteralPath $path)) { return $result }
    foreach ($key in (Get-Content -LiteralPath $path -Raw | ConvertFrom-Json).PSObject.Properties.Name) {
        if ($key.StartsWith('layout:')) { $result.Layouts += $key.Substring(7) } else { $result.Mods += $key }
    }
    return $result
}

# Throws when this repository would own a Herdr-shipped mod or layout: Herdr replaces those on start.
function Assert-NotShipped([string]$HerdrHome, [string[]]$Relative) {
    $shipped = Get-ShippedNames $HerdrHome
    foreach ($rel in $Relative) {
        if ($rel -match '^mods/([^/]+)' -and $shipped.Mods -contains $Matches[1]) {
            throw "mods/$($Matches[1]) is shipped by Herdr. Clone it first (herdr-app do mod.clone --name $($Matches[1]) --as my-$($Matches[1])) and track the clone."
        }
        if ($rel -match '^layouts/([^/]+)\.json$' -and $shipped.Layouts -contains $Matches[1]) {
            throw "layouts/$($Matches[1]).json is shipped by Herdr. Clone it first (layout.clone) and track the clone."
        }
    }
}

function Get-Hash([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

function Read-Manifest([string]$HerdrHome) {
    $path = Join-Path $HerdrHome $Script:ManifestName
    $table = @{}
    if (-not (Test-Path -LiteralPath $path)) { return $table }
    (Get-Content -LiteralPath $path -Raw | ConvertFrom-Json).PSObject.Properties |
        Where-Object { -not $_.Name.StartsWith('$') } |
        ForEach-Object { $table[$_.Name] = $_.Value }
    return $table
}

# "$source": this clone's folder on this machine, so an agent working in the Herdr home can find the repository.
function Write-Manifest([string]$HerdrHome, [string[]]$Relative) {
    $table = [ordered]@{ '$source' = (Split-Path $Script:RepoHerdr) }
    foreach ($rel in ($Relative | Sort-Object)) {
        $hash = Get-Hash (Join-Path $HerdrHome $rel)
        if ($hash) { $table[$rel] = $hash }
    }
    $table | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $HerdrHome $Script:ManifestName) -Encoding utf8NoBOM
}
