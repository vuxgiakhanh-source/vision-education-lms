$ErrorActionPreference = 'Stop'

$edge = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path -LiteralPath $edge)) { throw 'Microsoft Edge is required to open the notebook.' }

$installRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VisionLmsNotebook'
$appRoot = Join-Path $installRoot 'App\Pages'
$profile = Join-Path $installRoot 'Profile'

New-Item -ItemType Directory -Force -Path $appRoot, $profile | Out-Null
foreach ($asset in 'index.html', 'notebook.css', 'lessons.js', 'notebook.js', 'notebook.ico') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $asset) -Destination $appRoot -Force
}

$pageUri = ([Uri](Join-Path $appRoot 'index.html')).AbsoluteUri
$programs = [Environment]::GetFolderPath('Programs')
$shortcutPath = Join-Path $programs 'So tay doc code LMS.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcutPath)
$shortcut.TargetPath = $edge
$shortcut.Arguments = "--app=`"$pageUri`" --user-data-dir=`"$profile`" --no-first-run --disable-background-mode"
$shortcut.WorkingDirectory = $appRoot
$shortcut.IconLocation = (Join-Path $appRoot 'notebook.ico') + ',0'
$shortcut.Save()

Write-Output $shortcutPath
