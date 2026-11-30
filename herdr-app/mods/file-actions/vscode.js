// Open a file or folder in VS Code (Windows, this computer).
import { exec } from "herdr";

// `code` on PATH is `bin\code.cmd`, which exec cannot start by its bare name (only .exe is
// looked up). Code.exe sits one folder above it. It is started detached with Start-Process:
// with no VS Code running, Code.exe becomes the app itself and never exits, and exec would wait
// for it until its timeout. The path is a script argument, never part of the script text.
const OPEN = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); "
  + "& { param($p) "
  + "$c = Get-Command code.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; "
  + "$dirs = @(); if ($c) { $dirs += Split-Path (Split-Path $c.Source) }; "
  + "$dirs += (Join-Path $env:LOCALAPPDATA 'Programs\\Microsoft VS Code'), (Join-Path $env:ProgramFiles 'Microsoft VS Code'); "
  + "$exe = $dirs | ForEach-Object { Join-Path $_ 'Code.exe' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1; "
  + "if (-not $exe) { [Console]::Error.Write('VS Code (Code.exe) was not found'); exit 2 }; "
  // [char]34 is the double quote: a literal one in -Command is taken by Windows PowerShell's
  // own command-line parsing and eats the path's backslashes (tested).
  + "Start-Process -FilePath $exe -ArgumentList ([char]34 + $p + [char]34) -ErrorAction Stop } ";

// PowerShell reads curly single quotes as quotes too, so they are doubled like ' (as Herdr's files mod does).
const quoted = (text) => `'${text.replace(/['‘’‚‛]/g, "$&$&")}'`;

export async function openInVSCode({ path }) {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", OPEN + quoted(path)], { timeout: 15000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `PowerShell exited with ${r.code}`);
}
