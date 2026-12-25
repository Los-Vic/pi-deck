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
    Remove-Item -Recurse -Force $Dst
  }
  if ($Link) {
    New-Item -ItemType SymbolicLink -Path $Dst -Target $Src | Out-Null
    Write-Host "Linked: $Dst -> $Src"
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
