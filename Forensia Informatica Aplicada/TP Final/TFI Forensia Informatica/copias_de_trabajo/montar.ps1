# Monta en solo lectura los VHD de trabajo (rm1, rm2, pc) y anota qué letra
# recibió cada volumen en montaje.txt. Requiere administrador.
# Para desmontar: .\montar.ps1 -Desmontar
param([switch]$Desmontar)

$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $dir 'montaje.txt'
$vhds = 'rm1.vhd', 'rm2.vhd', 'pc.vhd' | ForEach-Object { Join-Path $dir $_ } | Where-Object { Test-Path $_ }

try {
    if ($Desmontar) {
        $vhds | ForEach-Object { Dismount-DiskImage -ImagePath $_ | Out-Null }
        "Desmontados: $($vhds -join ', ')" | Out-File $log -Encoding utf8
        return
    }
    $lines = foreach ($vhd in $vhds) {
        Set-ItemProperty $vhd -Name IsReadOnly -Value $true
        $img = Mount-DiskImage -ImagePath $vhd -Access ReadOnly -PassThru
        $disk = $img | Get-Disk
        "== $(Split-Path -Leaf $vhd)  (disco $($disk.Number), solo lectura: $($disk.IsReadOnly))"
        foreach ($p in ($disk | Get-Partition)) {
            $v = $p | Get-Volume -ErrorAction SilentlyContinue
            $letter = if ($p.DriveLetter) { "$($p.DriveLetter):" } else { '(sin letra)' }
            "  particion $($p.PartitionNumber): $letter  $($v.FileSystem)  '$($v.FileSystemLabel)'  $([math]::Round($p.Size / 1GB, 2)) GB"
        }
    }
    $lines | Out-File $log -Encoding utf8
} catch {
    "ERROR: $_" | Out-File $log -Encoding utf8
}
