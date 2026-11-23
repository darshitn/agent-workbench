param([switch]$IfMissing)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$runtime=Join-Path $root 'obj\codex-runtime'
$manifest=Join-Path $runtime 'current.txt'
if($env:AGENT_WORKBENCH_CODEX -and $IfMissing){ exit 0 }
if($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64'){
  $arch='arm64'; $target='aarch64'
} else {
  $arch='x64'; $target='x86_64'
}
$relative="node_modules\@openai\codex\vendor\$target-pc-windows-msvc\bin\codex.exe"
function Get-Runtime([string]$release){
  if($release -notmatch '^\d+\.\d+\.\d+$'){return}
  $exe=Join-Path (Join-Path $runtime $release) $relative
  if(Test-Path -LiteralPath $exe -PathType Leaf){$exe}
}
if($IfMissing -and (Test-Path -LiteralPath $manifest)){
  $active=(Get-Content -Raw -LiteralPath $manifest).Trim()
  if(Get-Runtime $active){exit 0}
}
$registry='--registry=https://registry.npmjs.org'
$release= & npm.cmd view '@openai/codex@latest' version $registry --fetch-retries=0 --fetch-timeout=15000 --json
if($LASTEXITCODE -ne 0){throw 'Could not reach the official Codex release registry.'}
$release=$release | ConvertFrom-Json
if($release -notmatch '^\d+\.\d+\.\d+$'){throw 'The registry did not return a stable Codex version.'}
[IO.Directory]::CreateDirectory($runtime) | Out-Null
$versionPath=Join-Path $runtime $release
if(!(Get-Runtime $release)){
  $staging=Join-Path $runtime ('install-' + [Guid]::NewGuid().ToString('N'))
  [IO.Directory]::CreateDirectory($staging) | Out-Null
  & npm.cmd install --prefix $staging "@openai/codex@$release-win32-$arch" $registry --ignore-scripts --no-audit --no-fund --fetch-retries=1 --fetch-timeout=60000
  if($LASTEXITCODE -ne 0){throw 'The Windows Codex package failed to install.'}
  $binary=Join-Path $staging $relative
  if(!(Test-Path -LiteralPath $binary -PathType Leaf)){throw 'The official package did not contain the Windows CLI.'}
  $check= & $binary --version
  if($LASTEXITCODE -ne 0 -or $check -ne "codex-cli $release"){throw 'The downloaded CLI failed its version check.'}
  if(!(Test-Path -LiteralPath $versionPath)){
    $runtimeRoot=[IO.Path]::GetFullPath($runtime).TrimEnd([IO.Path]::DirectorySeparatorChar)+[IO.Path]::DirectorySeparatorChar
    $source=(Resolve-Path -LiteralPath $staging).Path
    $destination=[IO.Path]::GetFullPath($versionPath)
    if(!$source.StartsWith($runtimeRoot,[StringComparison]::OrdinalIgnoreCase) -or !$destination.StartsWith($runtimeRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'Invalid runtime install location.'}
    [IO.Directory]::Move($source,$destination)
  }
  if(!(Get-Runtime $release)){throw 'The verified runtime could not be staged.'}
}
$pointer=Join-Path $runtime ($release + '-' + [Guid]::NewGuid().ToString('N') + '.tmp')
[IO.File]::WriteAllText($pointer,$release)
if(Test-Path -LiteralPath $manifest){
  [IO.File]::Replace($pointer,$manifest,[System.Management.Automation.Language.NullString]::Value)
} else { [IO.File]::Move($pointer,$manifest) }
Write-Output "Codex $release is ready."
