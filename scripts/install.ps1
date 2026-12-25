param(
  [switch]$Link
)

$ErrorActionPreference = "Stop"

$RepoDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$HerdrModDir = Join-Path $HOME ".config\herdr-app\mods"
$PiAgentDir = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { Join-Path $HOME ".pi\agent" }
$PiExtDir = Join-Path $PiAgentDir "extensions"

New-Item -ItemType Directory -Force -Path $HerdrModDir | Out-Null
New-Item -ItemType Directory -Force -Path $PiExtDir | Out-Null

function Install-Dir {
  param([string]$Src, [string]$Dst)
  if (Test-Path $Dst) {
    $item = Get-Item -LiteralPath $Dst -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      # Remove link only without traversing into target directory
      [System.IO.Directory]::Delete($Dst)
    } else {
      Remove-Item -Recurse -Force -LiteralPath $Dst
    }
  }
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

Install-Dir (Join-Path $RepoDir "mod\pi-deck") (Join-Path $HerdrModDir "pi-deck")
Install-Dir (Join-Path $RepoDir "extension\pi-deck-bridge") (Join-Path $PiExtDir "pi-deck-bridge")

Write-Host ""
Write-Host "Installed pi-deck ($(if ($Link) { 'link' } else { 'copy' }) mode)."
Write-Host "Next: add examples/layout-snippet.json into your Herdr layout sidebar (see README.md)."
