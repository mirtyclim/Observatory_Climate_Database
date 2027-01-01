[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = "High")]
param(
    [string]$PdfFolder = (Join-Path $PSScriptRoot "..\backend\notebook\name_norm\files"),
    [string]$ManifestPath,
    [string]$ApiBaseUrl = "http://localhost:8000",
    [int]$ExpectedFileCount = 138,
    [switch]$Start
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $PdfFolder -PathType Container)) {
    throw "No existe la carpeta de PDF: $PdfFolder"
}
$resolvedPdfFolder = (Resolve-Path -LiteralPath $PdfFolder).Path
$availableFiles = @(
    Get-ChildItem -LiteralPath $resolvedPdfFolder -Filter "*.pdf" -File |
        Sort-Object Name
)

if ($ManifestPath) {
    if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
        throw "No existe el manifiesto: $ManifestPath"
    }
    $manifestNames = @(
        Get-Content -LiteralPath $ManifestPath |
            ForEach-Object { $_.Trim() } |
            Where-Object { $_ -and -not $_.StartsWith("#") }
    )
    $duplicates = @(
        $manifestNames |
            Group-Object |
            Where-Object { $_.Count -gt 1 }
    )
    if ($duplicates.Count -gt 0) {
        throw "El manifiesto contiene nombres repetidos: $($duplicates.Name -join ', ')"
    }
    $files = @()
    foreach ($name in $manifestNames) {
        if ([System.IO.Path]::GetFileName($name) -ne $name) {
            throw "El manifiesto debe contener solo nombres de archivo, sin rutas: $name"
        }
        $filePath = Join-Path $resolvedPdfFolder $name
        if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
            throw "El archivo del manifiesto no existe en la carpeta: $name"
        }
        $files += Get-Item -LiteralPath $filePath
    }
}
else {
    $files = $availableFiles
}

Write-Host "Carpeta: $resolvedPdfFolder"
Write-Host "PDF encontrados: $($availableFiles.Count)"
Write-Host "PDF seleccionados: $($files.Count)"
if ($availableFiles.Count -ne $ExpectedFileCount) {
    Write-Warning "Se esperaban $ExpectedFileCount PDF y se encontraron $($availableFiles.Count)."
}
$files | ForEach-Object { Write-Host "  $($_.Name)" }

if (-not $Start) {
    Write-Host "Vista previa solamente; no se envió ningún archivo. Agregue -Start para iniciar."
    return
}
if ($files.Count -ne $ExpectedFileCount) {
    throw "Carga cancelada: se esperaban exactamente $ExpectedFileCount PDF seleccionados."
}

$apiBase = $ApiBaseUrl.TrimEnd("/")
$healthUrl = "$apiBase/health"
$ingestionUrl = "$apiBase/api/v1/ingestions/ledesma-pdf"
if (-not $PSCmdlet.ShouldProcess("$($files.Count) PDF", "Enviar a $ingestionUrl")) {
    return
}

$health = Invoke-RestMethod -Uri $healthUrl -Method Get -TimeoutSec 10
if ($health.status -ne "ok") {
    throw "El API no confirmó estado saludable en $healthUrl"
}

$curlHelp = & curl.exe --help all
if ($LASTEXITCODE -ne 0 -or ($curlHelp -join "`n") -notmatch "--fail-with-body") {
    throw "Se requiere curl.exe con soporte para --fail-with-body (curl 7.76.0 o posterior)."
}

$failures = [System.Collections.Generic.List[string]]::new()
foreach ($file in $files) {
    Write-Host "Enviando $($file.Name)"
    $response = & curl.exe --silent --show-error --fail-with-body `
        --form "file=@$($file.FullName);type=application/pdf" $ingestionUrl
    $curlExitCode = $LASTEXITCODE
    $responseText = $response -join "`n"

    if ($curlExitCode -ne 0) {
        $failures.Add("$($file.Name): curl exit $curlExitCode; $responseText")
        Write-Warning "No se pudo completar $($file.Name)."
        continue
    }

    try {
        $result = $responseText | ConvertFrom-Json
    }
    catch {
        $failures.Add("$($file.Name): respuesta JSON inválida; $responseText")
        Write-Warning "El API devolvió una respuesta inválida para $($file.Name)."
        continue
    }

    if ($result.status -eq "already_received") {
        $failures.Add("$($file.Name): ya recibido anteriormente sin procesar; revisar en el API.")
        Write-Warning "$($file.Name) ya estaba recibido, pero no figura como procesado."
        continue
    }
    Write-Host "  Estado: $($result.status); fecha: $($result.report_date); duplicado: $($result.duplicate)"
}

Write-Host "Seleccionados: $($files.Count); requieren revisión: $($failures.Count)."
foreach ($failure in $failures) {
    Write-Warning $failure
}
if ($failures.Count -gt 0) {
    exit 1
}
