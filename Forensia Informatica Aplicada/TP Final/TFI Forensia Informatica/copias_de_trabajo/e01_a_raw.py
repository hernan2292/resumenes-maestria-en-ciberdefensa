"""Convierte una imagen EWF/E01 (uno o varios segmentos) a imagen cruda y la verifica.

Uso: python e01_a_raw.py <imagen.E01> <salida.iso|salida.img|salida.vhd>

Abre la evidencia sólo en lectura. Si la imagen tiene varios segmentos
(.E01, .E02, ...), los toma en orden desde la misma carpeta. Descomprime
cada chunk según las tablas de offsets y, al terminar, compara el MD5 y el
SHA-1 de la imagen cruda con los que guardó el software de adquisición. Si
no coinciden, borra la salida y termina con error.

Con salida .vhd agrega, después de verificar, el pie de 512 bytes de un VHD
fijo: el contenido sigue siendo la imagen cruda byte a byte, pero Windows
puede montarlo (Mount-DiskImage) como disco de sólo lectura.
"""
import hashlib
import os
import struct
import sys
import time
import uuid
import zlib

DESCRIPTOR_SIZE = 76
FILE_HEADER_SIZE = 13
EWF_SIGNATURE = b'EVF\x09\x0d\x0a\xff\x00'


def segment_paths(first):
    """E01 -> [E01, E02, ...] mientras existan en la carpeta."""
    base, ext = first[:-2], first[-2:]
    paths, n = [], int(ext)
    while os.path.exists(f'{base}{n:02d}'):
        paths.append(f'{base}{n:02d}')
        n += 1
    return paths


def read_sections(f):
    """Recorre la cadena de secciones: devuelve [(tipo, offset_descriptor, tamaño)]."""
    sections = []
    offset = FILE_HEADER_SIZE
    while True:
        f.seek(offset)
        desc = f.read(DESCRIPTOR_SIZE)
        kind = desc[:16].rstrip(b'\x00').decode('ascii')
        next_offset, size = struct.unpack('<QQ', desc[16:32])
        sections.append((kind, offset, size))
        if kind in ('done', 'next') or next_offset == offset:
            return sections
        offset = next_offset


def chunk_runs(f, sections):
    """Por cada sección 'table': [(offset_chunk, comprimido, fin_de_su_sección_sectors)]."""
    runs, sectors_end = [], None
    for kind, off, size in sections:
        if kind == 'sectors':
            sectors_end = off + size
        elif kind == 'table':
            f.seek(off + DESCRIPTOR_SIZE)
            count, base = struct.unpack('<I4xQ', f.read(16))
            f.seek(off + DESCRIPTOR_SIZE + 24)
            raw = struct.unpack(f'<{count}I', f.read(4 * count))
            entries = [(base + (e & 0x7FFFFFFF), bool(e & 0x80000000)) for e in raw]
            for i, (start, compressed) in enumerate(entries):
                end = entries[i + 1][0] if i + 1 < len(entries) else sectors_end
                runs.append((start, compressed, end))
    return runs


def vhd_footer(size):
    """Pie de un VHD fijo (especificación Microsoft VHD, sección 'Hard Disk Footer')."""
    total_sectors = min(size // 512, 65535 * 16 * 255)
    if total_sectors >= 65535 * 16 * 63:
        spt, heads = 255, 16
        cyl_heads = total_sectors // spt
    else:
        spt = 17
        cyl_heads = total_sectors // spt
        heads = max((cyl_heads + 1023) // 1024, 4)
        if cyl_heads >= heads * 1024 or heads > 16:
            spt, heads = 31, 16
            cyl_heads = total_sectors // spt
        if cyl_heads >= heads * 1024:
            spt, heads = 63, 16
            cyl_heads = total_sectors // spt
    cylinders = cyl_heads // heads
    timestamp = int(time.time()) - 946684800  # segundos desde 2000-01-01
    footer = bytearray(struct.pack(
        '>8sIIQI4sI4sQQHBBII16sB',
        b'conectix', 2, 0x00010000, 0xFFFFFFFFFFFFFFFF, timestamp,
        b'osa ', 0x00010000, b'Wi2k', size, size,
        cylinders, heads, spt, 2, 0, uuid.uuid4().bytes, 0,
    ))
    footer += b'\x00' * (512 - len(footer))
    checksum = (~sum(footer)) & 0xFFFFFFFF
    struct.pack_into('>I', footer, 64, checksum)
    return bytes(footer)


def main(src, dst):
    paths = segment_paths(src)
    md5, sha1 = hashlib.md5(), hashlib.sha1()
    written = 0
    total = chunk_size = None
    stored_md5 = stored_sha1 = None
    with open(dst, 'wb') as out:
        for n, path in enumerate(paths, 1):
            with open(path, 'rb') as f:
                if f.read(8) != EWF_SIGNATURE:
                    sys.exit(f'{path}: no es un segmento EWF (E01)')
                sections = read_sections(f)
                for kind, off, _ in sections:
                    if kind in ('volume', 'disk'):  # 'disk' en imágenes de EnCase más viejas
                        f.seek(off + DESCRIPTOR_SIZE)
                        _, spc, bps, sector_count = struct.unpack('<4xIIIQ', f.read(24))
                        chunk_size, total = spc * bps, sector_count * bps
                    elif kind == 'hash':
                        f.seek(off + DESCRIPTOR_SIZE)
                        stored_md5 = f.read(16).hex()
                    elif kind == 'digest':
                        f.seek(off + DESCRIPTOR_SIZE)
                        stored_sha1 = f.read(36)[16:36].hex()
                for start, compressed, end in chunk_runs(f, sections):
                    f.seek(start)
                    blob = f.read(end - start)
                    data = zlib.decompress(blob) if compressed else blob[:chunk_size]
                    data = data[:total - written]
                    out.write(data)
                    md5.update(data)
                    sha1.update(data)
                    written += len(data)
            print(f'segmento {n}/{len(paths)} listo ({written / 2**30:.2f} GiB)', flush=True)

    ok = md5.hexdigest() == stored_md5 and (stored_sha1 is None or sha1.hexdigest() == stored_sha1)
    print(f'segmentos: {len(paths)}; bytes: {written} de {total}')
    print(f'MD5  calculado {md5.hexdigest()}  guardado {stored_md5}')
    print(f'SHA1 calculado {sha1.hexdigest()}  guardado {stored_sha1}')
    if not ok or written != total:
        os.remove(dst)
        sys.exit('ERROR: la imagen cruda no coincide con los hashes del E01; se borró la salida')
    if dst.lower().endswith('.vhd'):
        with open(dst, 'ab') as out:
            out.write(vhd_footer(written))
        print('pie VHD agregado (el contenido previo es la imagen cruda verificada)')
    print('OK: la imagen cruda es idéntica a la adquirida')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
