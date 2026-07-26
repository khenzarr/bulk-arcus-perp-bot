param(
    [Parameter(Mandatory = $true)]
    [string]$InputPath
)

$ErrorActionPreference = "Stop"

if (
    -not (
        "System.Security.Cryptography.ProtectedData" `
            -as [type]
    )
) {
    Add-Type `
        -AssemblyName `
            System.Security.Cryptography.ProtectedData `
        -ErrorAction Stop
}

$encryptedBase64 = $null
$cipherBytes = $null
$plainBytes = $null
$entropyBytes = $null
$outputStream = $null

try {
    $absolutePath =
        [System.IO.Path]::GetFullPath(
            $InputPath
        )

    if (
        -not [System.IO.File]::Exists(
            $absolutePath
        )
    ) {
        throw "Encrypted secret file does not exist."
    }

    $encryptedBase64 =
        [System.IO.File]::ReadAllText(
            $absolutePath
        ).Trim()

    if (
        [string]::IsNullOrWhiteSpace(
            $encryptedBase64
        )
    ) {
        throw "Encrypted secret file is empty."
    }

    $cipherBytes =
        [System.Convert]::FromBase64String(
            $encryptedBase64
        )

    $entropyBytes =
        [System.Text.Encoding]::UTF8.GetBytes(
            "bulk-arcus-perp-bot:bulk-testnet:v1"
        )

    $plainBytes =
        [System.Security.Cryptography.ProtectedData]::
            Unprotect(
                $cipherBytes,
                $entropyBytes,
                [System.Security.Cryptography.DataProtectionScope]::
                    CurrentUser
            )

    $outputStream =
        [Console]::OpenStandardOutput()

    $outputStream.Write(
        $plainBytes,
        0,
        $plainBytes.Length
    )

    $outputStream.Flush()
}
finally {
    if ($plainBytes -ne $null) {
        [System.Array]::Clear(
            $plainBytes,
            0,
            $plainBytes.Length
        )
    }

    if ($cipherBytes -ne $null) {
        [System.Array]::Clear(
            $cipherBytes,
            0,
            $cipherBytes.Length
        )
    }

    if ($entropyBytes -ne $null) {
        [System.Array]::Clear(
            $entropyBytes,
            0,
            $entropyBytes.Length
        )
    }

    if ($outputStream -ne $null) {
        $outputStream.Dispose()
    }

    $encryptedBase64 = $null
    $cipherBytes = $null
    $plainBytes = $null
    $entropyBytes = $null
    $outputStream = $null
}

