param(
  [switch]$Link
)

$ErrorActionPreference = "Stop"

$RepoDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$HerdrModDir = Join-Path $HOME ".config\herdr-app\mods"
$HerdrThemesDir = Join-Path $HOME ".config\herdr-app\themes"
$PiAgentDir = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { Join-Path $HOME ".pi\agent" }
$PiExtDir = Join-Path $PiAgentDir "extensions"
$PiThemesDir = Join-Path $PiAgentDir "themes"

New-Item -ItemType Directory -Force -Path $HerdrModDir | Out-Null
New-Item -ItemType Directory -Force -Path $HerdrThemesDir | Out-Null
New-Item -ItemType Directory -Force -Path $PiExtDir | Out-Null
New-Item -ItemType Directory -Force -Path $PiThemesDir | Out-Null

function Remove-Target {
  param([string]$Dst)
  $existing = Get-Item -LiteralPath $Dst -Force -ErrorAction SilentlyContinue
  if ($null -eq $existing) {
    return
  }
  if ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    # Remove link only without traversing into target
    if ($existing.PSIsContainer) {
      [System.IO.Directory]::Delete($Dst)
    } else {
      [System.IO.File]::Delete($Dst)
    }
  } elseif ($existing.PSIsContainer) {
    Remove-Item -Recurse -Force -LiteralPath $Dst
  } else {
    Remove-Item -Force -LiteralPath $Dst
  }
}

function Install-Dir {
  param([string]$Src, [string]$Dst)
  if ([IO.Path]::GetFullPath($Src) -ieq [IO.Path]::GetFullPath($Dst)) {
    Write-Host "Skipped (same path): $Dst"
    return
  }
  Remove-Target $Dst
  if ($Link) {
    try {
      New-Item -ItemType SymbolicLink -Path $Dst -Target $Src -ErrorAction Stop | Out-Null
      Write-Host "Linked (symlink): $Dst -> $Src"
    } catch {
      New-Item -ItemType Junction -Path $Dst -Target $Src -ErrorAction Stop | Out-Null
      Write-Host "Linked (junction): $Dst -> $Src"
    }
  } else {
    Copy-Item -Recurse -Force -Path $Src -Destination $Dst
    Write-Host "Copied: $Src -> $Dst"
  }
}

function Install-File {
  param([string]$Src, [string]$Dst)
  if ([IO.Path]::GetFullPath($Src) -ieq [IO.Path]::GetFullPath($Dst)) {
    Write-Host "Skipped (same path): $Dst"
    return
  }
  Remove-Target $Dst
  if ($Link) {
    try {
      New-Item -ItemType SymbolicLink -Path $Dst -Target $Src -ErrorAction Stop | Out-Null
      Write-Host "Linked (symlink): $Dst -> $Src"
    } catch {
      try {
        New-Item -ItemType HardLink -Path $Dst -Target $Src -ErrorAction Stop | Out-Null
        Write-Host "Linked (hardlink): $Dst -> $Src"
      } catch {
        Copy-Item -Force -LiteralPath $Src -Destination $Dst
        Write-Host "Copied (link fallback): $Src -> $Dst"
      }
    }
  } else {
    Copy-Item -Force -LiteralPath $Src -Destination $Dst
    Write-Host "Copied: $Src -> $Dst"
  }
}

Install-Dir (Join-Path $RepoDir "mod\pi-deck") (Join-Path $HerdrModDir "pi-deck")
Install-Dir (Join-Path $RepoDir "extension\pi-deck-bridge") (Join-Path $PiExtDir "pi-deck-bridge")
Remove-Target (Join-Path $PiThemesDir "grays-cockpit.json")
Remove-Target (Join-Path $HerdrThemesDir "grays-cockpit.json")
Remove-Target (Join-Path $PiThemesDir "grays-platinum.json")
Remove-Target (Join-Path $HerdrThemesDir "grays-platinum.json")
Install-File (Join-Path $RepoDir "themes\grays-amethyst.json") (Join-Path $PiThemesDir "grays-amethyst.json")
Install-File (Join-Path $RepoDir "themes\grays-vermilion.json") (Join-Path $PiThemesDir "grays-vermilion.json")
Install-File (Join-Path $RepoDir "themes\herdr-grays-amethyst.json") (Join-Path $HerdrThemesDir "grays-amethyst.json")
Install-File (Join-Path $RepoDir "themes\herdr-grays-vermilion.json") (Join-Path $HerdrThemesDir "grays-vermilion.json")

Write-Host ""
Write-Host "Installed pi-deck ($(if ($Link) { 'link' } else { 'copy' }) mode)."
Write-Host "Next: add examples/layout-snippet.json into your Herdr layout sidebar (see README.md)."
