param(
    [Parameter(Mandatory = $true)]
    [string]$OutputPath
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

$plainText = $null
$plainBytes = $null
$cipherBytes = $null
$entropyBytes = $null
$encryptedBase64 = $null

try {
    $plainText =
        [Console]::In.ReadToEnd()

    if ([string]::IsNullOrEmpty($plainText)) {
        throw "Secret input is empty."
    }

    $plainBytes =
        [System.Text.Encoding]::UTF8.GetBytes(
            $plainText
        )

    $entropyBytes =
        [System.Text.Encoding]::UTF8.GetBytes(
            "bulk-arcus-perp-bot:bulk-testnet:v1"
        )

    $cipherBytes =
        [System.Security.Cryptography.ProtectedData]::
            Protect(
                $plainBytes,
                $entropyBytes,
                [System.Security.Cryptography.DataProtectionScope]::
                    CurrentUser
            )

    $encryptedBase64 =
        [System.Convert]::ToBase64String(
            $cipherBytes
        )

    $absolutePath =
        [System.IO.Path]::GetFullPath(
            $OutputPath
        )

    $directory =
        [System.IO.Path]::GetDirectoryName(
            $absolutePath
        )

    [System.IO.Directory]::CreateDirectory(
        $directory
    ) | Out-Null

    [System.IO.File]::WriteAllText(
        $absolutePath,
        $encryptedBase64,
        [System.Text.UTF8Encoding]::new(
            $false
        )
    )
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

    $plainText = $null
    $plainBytes = $null
    $cipherBytes = $null
    $entropyBytes = $null
    $encryptedBase64 = $null
}

