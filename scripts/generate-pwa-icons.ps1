Add-Type -AssemblyName System.Drawing

$publicDirectory = Join-Path $PSScriptRoot '..\public'

function New-RoundedPath([float]$X, [float]$Y, [float]$Width, [float]$Height, [float]$Radius) {
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $diameter = $Radius * 2
  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-GiftBitmap([int]$Size, [bool]$Maskable = $false) {
  $bitmap = [System.Drawing.Bitmap]::new($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $red = [System.Drawing.ColorTranslator]::FromHtml('#C9232D')
  $cream = [System.Drawing.ColorTranslator]::FromHtml('#F7F0E2')
  $gold = [System.Drawing.ColorTranslator]::FromHtml('#C6A15B')
  $background = if ($Maskable) { [System.Drawing.RectangleF]::new(0, 0, $Size, $Size) } else {
    [System.Drawing.RectangleF]::new(0, 0, $Size, $Size)
  }
  if ($Maskable) {
    $graphics.FillRectangle([System.Drawing.SolidBrush]::new($red), $background)
  } else {
    $backgroundPath = New-RoundedPath 0 0 $Size $Size ($Size * 0.22)
    $graphics.FillPath([System.Drawing.SolidBrush]::new($red), $backgroundPath)
    $backgroundPath.Dispose()
  }

  $body = New-RoundedPath ($Size * 0.255) ($Size * 0.47) ($Size * 0.49) ($Size * 0.33) ($Size * 0.018)
  $graphics.FillPath([System.Drawing.SolidBrush]::new($cream), $body)
  $graphics.DrawPath([System.Drawing.Pen]::new($gold, [Math]::Max(1, $Size * 0.008)), $body)
  $body.Dispose()

  $graphics.FillRectangle([System.Drawing.SolidBrush]::new($gold), ($Size * 0.205), ($Size * 0.385), ($Size * 0.59), ($Size * 0.135))
  $graphics.FillRectangle([System.Drawing.SolidBrush]::new($red), ($Size * 0.455), ($Size * 0.385), ($Size * 0.09), ($Size * 0.415))

  $bow = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $bow.AddBezier(($Size * 0.5), ($Size * 0.395), ($Size * 0.34), ($Size * 0.38), ($Size * 0.27), ($Size * 0.18), ($Size * 0.37), ($Size * 0.18))
  $bow.AddBezier(($Size * 0.37), ($Size * 0.18), ($Size * 0.45), ($Size * 0.18), ($Size * 0.49), ($Size * 0.30), ($Size * 0.5), ($Size * 0.395))
  $bow.AddBezier(($Size * 0.5), ($Size * 0.395), ($Size * 0.66), ($Size * 0.38), ($Size * 0.73), ($Size * 0.18), ($Size * 0.63), ($Size * 0.18))
  $bow.AddBezier(($Size * 0.63), ($Size * 0.18), ($Size * 0.55), ($Size * 0.18), ($Size * 0.51), ($Size * 0.30), ($Size * 0.5), ($Size * 0.395))
  $bowPen = [System.Drawing.Pen]::new($cream, [Math]::Max(1.4, $Size * 0.043))
  $bowPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $bowPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $bowPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawPath($bowPen, $bow)
  $bowPen.Dispose()
  $bow.Dispose()
  $graphics.Dispose()
  return $bitmap
}

function Save-GiftPng([int]$Size, [string]$Name, [bool]$Maskable = $false) {
  $bitmap = New-GiftBitmap $Size $Maskable
  $path = Join-Path $publicDirectory $Name
  $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
}

Save-GiftPng 192 'icon-192.png'
Save-GiftPng 512 'icon-512.png'
Save-GiftPng 512 'icon-maskable-512.png' $true
Save-GiftPng 180 'apple-touch-icon.png'
Save-GiftPng 32 'favicon-32.png'

$sizes = @(16, 32, 48)
$pngImages = foreach ($size in $sizes) {
  $bitmap = New-GiftBitmap $size
  $stream = [System.IO.MemoryStream]::new()
  $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
  $bytes = $stream.ToArray()
  $stream.Dispose()
  [pscustomobject]@{ Size = $size; Bytes = $bytes }
}

$icoStream = [System.IO.MemoryStream]::new()
$writer = [System.IO.BinaryWriter]::new($icoStream)
$writer.Write([uint16]0)
$writer.Write([uint16]1)
$writer.Write([uint16]$pngImages.Count)
$offset = 6 + (16 * $pngImages.Count)
foreach ($image in $pngImages) {
  $dimension = if ($image.Size -eq 256) { [byte]0 } else { [byte]$image.Size }
  $writer.Write($dimension)
  $writer.Write($dimension)
  $writer.Write([byte]0)
  $writer.Write([byte]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]32)
  $writer.Write([uint32]$image.Bytes.Length)
  $writer.Write([uint32]$offset)
  $offset += $image.Bytes.Length
}
foreach ($image in $pngImages) { $writer.Write($image.Bytes) }
[System.IO.File]::WriteAllBytes((Join-Path $publicDirectory 'favicon.ico'), $icoStream.ToArray())
$writer.Dispose()
$icoStream.Dispose()
