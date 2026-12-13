# Запуск Android-эмулятора с конкурентами (запускать НА МАШИНЕ, не из песочницы DSH).
#
#   powershell -ExecutionPolicy Bypass -File tools\android-emulator.ps1
#
# Что делает:
#   1. поднимает эмулятор с окном (образ android-34, уже скачан);
#   2. ждёт загрузку;
#   3. ставит APK, если они лежат в refs\apk\*.apk;
#   4. открывает настройки, чтобы можно было включить установку из неизвестных источников.
#
# Почему запускать нужно на машине, а не из песочницы DSH: adb слушает порт 5037,
# а песочница не даёт открывать порты и писать в профиль пользователя.
#
# Исторические грабли (уже обойдены):
#   • netsimd падал с "Failed to open %LOCALAPPDATA%\Temp\netsim.ini.lock" —
#     поэтому LOCALAPPDATA перенаправлен, а сам netsimd отключён (переименован в .off);
#   • после падения остаются hardware-qemu.ini.lock и multiinstance.lock, из-за
#     которых следующий запуск падает с "Running multiple emulators with the same AVD".
#     Скрипт убирает и локи, и зависшие процессы.

$ErrorActionPreference = 'Stop'

# Ищем корень рабочей папки вверх: там лежит tools\asdk.
$root = $PSScriptRoot
for ($i = 0; $i -lt 6; $i++) {
  if (Test-Path (Join-Path $root 'tools\asdk')) { break }
  $root = Split-Path $root -Parent
}
$asdk = Join-Path $root 'tools\asdk'
if (-not (Test-Path $asdk)) { throw "Нет tools\asdk — скачайте Android SDK (инструкция в README проекта)." }

$env:ANDROID_HOME = Join-Path $asdk 'sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_AVD_HOME = Join-Path $asdk 'avd'
$env:ANDROID_EMULATOR_HOME = Join-Path $asdk 'home\.android'
$env:TMP = Join-Path $asdk 'tmp'
$env:TEMP = $env:TMP
# netsimd берёт путь не из TEMP, а из %LOCALAPPDATA%\Temp — и там ему отказывают
# в доступе. Подменяем LOCALAPPDATA на папку внутри asdk.
$env:LOCALAPPDATA = Join-Path $asdk 'localappdata'
New-Item -ItemType Directory -Force $env:TMP, $env:ANDROID_EMULATOR_HOME, (Join-Path $env:LOCALAPPDATA 'Temp') | Out-Null

# Старые процессы и локи от прошлых запусков ломают старт ("multiple emulators").
# Процесс эмулятора называется qemu-system-x86_64-headless, поэтому шаблон шире.
Get-Process -ErrorAction SilentlyContinue |
  Where-Object { $_.ProcessName -match 'qemu-system|^emulator$' } |
  Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$avdName = 'medcard2'
$avdDir = Join-Path $env:ANDROID_AVD_HOME "$avdName.avd"
if (-not (Test-Path $avdDir)) {
  $template = Join-Path $env:ANDROID_AVD_HOME 'medcard.avd\config.ini'
  if (-not (Test-Path $template)) { throw "Нет config.ini ни для $avdName, ни для medcard." }
  New-Item -ItemType Directory -Force $avdDir | Out-Null
  (Get-Content $template -Encoding UTF8) `
    -replace '^AvdId=.*', "AvdId=$avdName" `
    -replace '^avd.ini.displayname=.*', "avd.ini.displayname=$avdName" |
    Set-Content (Join-Path $avdDir 'config.ini') -Encoding UTF8
  $iniText = "avd.ini.encoding=UTF-8`npath=$avdDir`npath.rel=avd\$avdName.avd`ntarget=android-34`n"
  [System.IO.File]::WriteAllText((Join-Path $env:ANDROID_AVD_HOME "$avdName.ini"), $iniText)
}
foreach ($lock in @('hardware-qemu.ini.lock', 'multiinstance.lock')) {
  $lockPath = Join-Path $avdDir $lock
  try {
    if ([System.IO.Directory]::Exists($lockPath)) { [System.IO.Directory]::Delete($lockPath, $true) }
    elseif ([System.IO.File]::Exists($lockPath)) { [System.IO.File]::Delete($lockPath) }
  } catch { Write-Warning "Не смог убрать $lock — закройте окно эмулятора и повторите." }
}

$emulator = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'

# adb пишет служебные строки в stderr ("* daemon not running…"). При
# $ErrorActionPreference = 'Stop' PowerShell считает это фатальной ошибкой и
# обрывает скрипт — именно поэтому сервер adb не поднимался.
function Invoke-Adb {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $adb @Arguments 2>&1 } finally { $ErrorActionPreference = $previous }
}

New-Item -ItemType Directory -Force (Join-Path $env:USERPROFILE '.android') | Out-Null
Write-Host 'Поднимаю сервер adb…'
Invoke-Adb kill-server | Out-Null
$adbVersion = Invoke-Adb start-server
Write-Host ("adb: " + (($adbVersion | Select-Object -First 1) -join ''))

Write-Host 'Запускаю эмулятор (окно появится через 10-30 секунд)…'
$proc = Start-Process -FilePath $emulator -ArgumentList @(
  '-avd', $avdName, '-no-snapshot', '-no-audio', '-gpu', 'swiftshader_indirect',
  '-no-metrics'
) -PassThru

Write-Host 'Жду загрузку Android…'
$deadline = (Get-Date).AddMinutes(5)
do {
  Start-Sleep -Seconds 5
  $booted = (Invoke-Adb -s emulator-5554 shell getprop sys.boot_completed) -join ''
} while ($booted.Trim() -ne '1' -and (Get-Date) -lt $deadline)

if ($booted.Trim() -ne '1') {
  Write-Warning 'Android не загрузился за 5 минут. Проверьте окно эмулятора.'
  exit 1
}

Write-Host 'Android загружен.'

$apkDir = Join-Path $root 'refs\apk'
if (Test-Path $apkDir) {
  foreach ($apk in Get-ChildItem $apkDir -Filter *.apk) {
    Write-Host "Ставлю $($apk.Name)…"
    Invoke-Adb install -r $apk.FullName
  }
} else {
  Write-Host "Папки refs\apk нет. Создайте её и положите туда APK (например RuStore)."
}

Write-Host ''
Write-Host 'Дальше:'
Write-Host '  • окно эмулятора — там Android; мышью всё работает как на телефоне;'
Write-Host ("  • скриншот: " + $adb + ' exec-out screencap -p > shot.png')
Write-Host '  • или нажмите Ctrl+S в окне эмулятора — снимок появится в папке Screenshots.'
Write-Host ''
Write-Host "Эмулятор PID: $($proc.Id). Закрыть — закройте окно."
