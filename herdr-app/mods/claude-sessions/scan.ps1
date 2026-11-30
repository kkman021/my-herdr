# Lists the newest Claude Code sessions of one project folder (~/.claude/projects/<key>) as JSON.
# Known entries ("<id>=<stamp>,<id>=<stamp>") whose file is unchanged get no details: the caller keeps them.
# Known is one comma-separated string: under `pwsh -File` a [string[]] parameter takes only the
# first of several arguments and the rest fail as positional ones.
# Errors come back as {"error": "..."} on stdout in UTF-8: stderr uses the console code page.
param(
  [Parameter(Mandatory)][string]$Dir,
  [int]$Limit = 30,
  [string]$Known = ''
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
trap {
  ConvertTo-Json -InputObject @{ error = $_.Exception.Message } -Compress
  exit 0
}

$knownStamps = @{}
foreach ($k in ($Known -split ',')) {
  $i = $k.LastIndexOf('=')
  if ($i -gt 0) { $knownStamps[$k.Substring(0, $i)] = $k.Substring($i + 1) }
}

if (-not (Test-Path -LiteralPath $Dir -PathType Container)) { '[]'; exit 0 }

function Read-Details([string]$path) {
  $d = [ordered]@{ title = $null; custom = $null; prompt = $null; cwd = $null; branch = $null; prompts = 0 }
  # Claude Code keeps the file open for writing: share ReadWrite or the open fails.
  $stream = [System.IO.FileStream]::new($path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
  $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::UTF8)
  try {
    while ($null -ne ($line = $reader.ReadLine())) {
      if ($line.Contains('"type":"custom-title"')) {
        try { $v = ($line | ConvertFrom-Json).customTitle; if ($v) { $d.custom = $v } } catch { }
      }
      elseif ($line.Contains('"type":"ai-title"')) {
        try { $v = ($line | ConvertFrom-Json).aiTitle; if ($v) { $d.title = $v } } catch { }
      }
      elseif ($line.Contains('"type":"user"') -and $line.Contains('"role":"user","content":"') -and -not $line.Contains('"isMeta":true')) {
        try { $o = $line | ConvertFrom-Json } catch { continue }
        $text = [string]$o.message.content
        # Slash commands, command output and injected caveats start with a tag.
        if ($text.TrimStart().StartsWith('<')) { continue }
        $d.prompts++
        if (-not $d.prompt) {
          $d.prompt = if ($text.Length -gt 400) { $text.Substring(0, 400) } else { $text }
          $d.cwd = $o.cwd
          $d.branch = $o.gitBranch
        }
      }
    }
  }
  finally {
    $reader.Dispose()
  }
  $d
}

$files = Get-ChildItem -LiteralPath $Dir -Filter *.jsonl -File |
  Sort-Object LastWriteTimeUtc -Descending |
  Select-Object -First $Limit

$out = foreach ($f in $files) {
  $id = $f.BaseName
  $stamp = [string]$f.LastWriteTimeUtc.Ticks
  $item = [ordered]@{
    id       = $id
    stamp    = $stamp
    modified = [DateTimeOffset]::new($f.LastWriteTimeUtc).ToUnixTimeMilliseconds()
    size     = $f.Length
    cached   = ($knownStamps[$id] -eq $stamp)
  }
  if (-not $item.cached) {
    $d = Read-Details $f.FullName
    $item.title = if ($d.custom) { $d.custom } else { $d.title }
    $item.prompt = $d.prompt
    $item.cwd = $d.cwd
    $item.branch = $d.branch
    $item.prompts = $d.prompts
  }
  [pscustomobject]$item
}

ConvertTo-Json -InputObject @($out) -Compress -Depth 3
