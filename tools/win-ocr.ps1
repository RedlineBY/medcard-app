# Распознавание бланка через Windows.Media.Ocr (без npm и без интернета).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\win-ocr.ps1 -Image <путь> -Out <json>
#
# Возвращает JSON: { image, language, lines: [...], words: [{text,x0,y0,x1,y1}] }.
# Слова с координатами нужны разметке (src/layout.js), строки — для отладки глазами.
#
# Зачем: в песочнице DSH npm недоступен, а Windows OCR умеет русский. Это не
# замена браузерному движку (браузер WinRT не вызовет), но позволяет проверить
# конвейер на настоящих фото и получить честную метрику, а не пересказ с картинки.

param(
  [Parameter(Mandatory = $true)][string]$Image,
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Language = 'ru'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime] | Out-Null

function Open-Bitmap([string]$path) {
  # StorageFile.GetFileFromPathAsync в песочнице получает UnauthorizedAccess:
  # WinRT-брокер не пускает к произвольным путям. Читаем файл обычным .NET
  # и заливаем байты в InMemoryRandomAccessStream — брокер тут не участвует.
  $bytes = [System.IO.File]::ReadAllBytes($path)

  $stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
  $writer = [Windows.Storage.Streams.DataWriter]::new($stream)
  $writer.WriteBytes($bytes)
  Await ($writer.StoreAsync()) ([uint32]) | Out-Null
  $writer.DetachStream() | Out-Null
  $stream.Seek(0)

  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

  # OCR принимает не любой формат пикселей: приводим к BGRA8.
  if ($bitmap.BitmapPixelFormat -ne [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8 -or
      $bitmap.BitmapAlphaMode -ne [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied) {
    $bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert(
      $bitmap,
      [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
      [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
    )
  }
  return $bitmap
}

$full = (Resolve-Path $Image).Path
$bitmap = Open-Bitmap $full

$lang = [Windows.Globalization.Language]::new($Language)
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
if ($null -eq $engine) {
  throw "Windows OCR не умеет язык $Language (доступны: $(([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }) -join ', '))"
}

try {
  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
} catch {
  $inner = $_.Exception.InnerException
  Write-Error ("OCR упал: " + $(if ($inner) { $inner.Message } else { $_.Exception.Message }))
  exit 1
}

$words = New-Object System.Collections.ArrayList
$lines = New-Object System.Collections.ArrayList

foreach ($line in $result.Lines) {
  [void]$lines.Add($line.Text)
  foreach ($word in $line.Words) {
    $r = $word.BoundingRect
    [void]$words.Add([ordered]@{
      text = $word.Text
      x0   = [math]::Round($r.X, 1)
      y0   = [math]::Round($r.Y, 1)
      x1   = [math]::Round($r.X + $r.Width, 1)
      y1   = [math]::Round($r.Y + $r.Height, 1)
    })
  }
}

$payload = [ordered]@{
  image    = [System.IO.Path]::GetFileName($full)
  language = $Language
  lines    = $lines
  words    = $words
}

$dir = Split-Path -Parent $Out
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
$payload | ConvertTo-Json -Depth 5 | Set-Content -Path $Out -Encoding UTF8

Write-Output "OCR: $($words.Count) слов, $($lines.Count) строк -> $Out"
