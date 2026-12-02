"use client";

import * as React from "react";

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  alignCenters: readonly number[];
}

const QR_SPECS_L: readonly QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: 1, alignCenters: [] },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: 1, alignCenters: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: 1, alignCenters: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: 1, alignCenters: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: 1, alignCenters: [6, 30] },
  {
    version: 6,
    size: 41,
    dataCodewords: 136,
    ecPerBlock: 18,
    blocks: 2,
    alignCenters: [6, 18, 34],
  },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a]! + GF_LOG[b]!) % 255] ?? 0;
}

function buildRsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = (next[j]! ^ poly[j]!) >>> 0;
      next[j + 1] = (next[j + 1]! ^ gfMul(poly[j]!, root)) >>> 0;
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: readonly number[], ecCount: number): number[] {
  const gen = buildRsGenerator(ecCount);
  const buffer = [...data, ...new Array<number>(ecCount).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const factor = buffer[i]!;
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      buffer[i + j] = (buffer[i + j]! ^ gfMul(gen[j]!, factor)) >>> 0;
    }
  }
  return buffer.slice(data.length);
}

function computeFormatBits(maskPattern: number): number {
  const data = (0b01 << 3) | (maskPattern & 0b111); // ECC Level L = 01
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function encodeQrMatrix(value: string): boolean[][] | null {
  const bytes = Array.from(new TextEncoder().encode(value));
  const spec = QR_SPECS_L.find((candidate) => bytes.length + 2 <= candidate.dataCodewords);
  if (!spec) {
    return null;
  }

  // Build data bit stream: mode=0100 (4 bits), length (8 bits), payload bytes, terminator
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxDataBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, maxDataBits - bits.length);
  for (let i = 0; i < terminatorLen; i += 1) {
    bits.push(0);
  }
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byteVal = 0;
    for (let j = 0; j < 8; j += 1) {
      byteVal = (byteVal << 1) | (bits[i + j] ?? 0);
    }
    dataCodewords.push(byteVal);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < spec.dataCodewords) {
    dataCodewords.push(padBytes[padIdx % 2]!);
    padIdx += 1;
  }

  const blockSize = Math.floor(spec.dataCodewords / spec.blocks);
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = dataCodewords.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(computeRsRemainder(slice, spec.ecPerBlock));
  }

  const interleaved: number[] = [];
  for (let i = 0; i < blockSize; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) {
      interleaved.push(dataBlocks[b]![i]!);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) {
      interleaved.push(ecBlocks[b]![i]!);
    }
  }

  const size = spec.size;
  const matrix: Array<Array<boolean | null>> = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => null)
  );
  const isReserved: boolean[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false)
  );

  const setFixed = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      matrix[r]![c] = dark;
      isReserved[r]![c] = true;
    }
  };

  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inSeparator = dr === -1 || dr === 7 || dc === -1 || dc === 7;
        const inOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFixed(r, c, !inSeparator && (inOuter || inCenter));
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Alignment patterns
  for (const cr of spec.alignCenters) {
    for (const cc of spec.alignCenters) {
      const overlapsFinder =
        (cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFixed(cr + dr, cc + dc, dark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    if (!isReserved[6]![i]) setFixed(6, i, dark);
    if (!isReserved[i]![6]) setFixed(i, 6, dark);
  }

  // Dark module & reserve format info strips
  setFixed(size - 8, 8, true);
  for (let i = 0; i < 9; i += 1) {
    if (!isReserved[8]![i]) isReserved[8]![i] = true;
    if (!isReserved[i]![8]) isReserved[i]![8] = true;
  }
  for (let i = size - 8; i < size; i += 1) {
    isReserved[8]![i] = true;
    isReserved[i]![8] = true;
  }

  // Place data bits with mask 0: (r + c) % 2 === 0
  const maskPattern = 0;
  const fullBits: number[] = [];
  for (const byteVal of interleaved) {
    for (let b = 7; b >= 0; b -= 1) {
      fullBits.push((byteVal >> b) & 1);
    }
  }

  let bitIndex = 0;
  let goingUp = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = goingUp ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const c = col - offset;
        if (isReserved[r]![c]) continue;
        const bit = bitIndex < fullBits.length ? fullBits[bitIndex]! : 0;
        bitIndex += 1;
        const maskBit = (r + c) % 2 === 0 ? 1 : 0;
        matrix[r]![c] = (bit ^ maskBit) === 1;
      }
    }
    goingUp = !goingUp;
  }

  // Write format info
  const formatBits = computeFormatBits(maskPattern);
  const formatCoords1: Array<[number, number]> = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  const formatCoords2: Array<[number, number]> = [
    [size - 1, 8],
    [size - 2, 8],
    [size - 3, 8],
    [size - 4, 8],
    [size - 5, 8],
    [size - 6, 8],
    [size - 7, 8],
    [8, size - 8],
    [8, size - 7],
    [8, size - 6],
    [8, size - 5],
    [8, size - 4],
    [8, size - 3],
    [8, size - 2],
    [8, size - 1],
  ];

  for (let i = 0; i < 15; i += 1) {
    const dark = ((formatBits >> i) & 1) === 1;
    const [r1, c1] = formatCoords1[i]!;
    const [r2, c2] = formatCoords2[i]!;
    matrix[r1]![c1] = dark;
    matrix[r2]![c2] = dark;
  }

  return matrix.map((row) => row.map((cell) => Boolean(cell)));
}

export interface QrSvgProps {
  value: string;
  size?: number;
  label?: string;
}

/**
 * Pure SVG QR code renderer (ISO/IEC 18004 Byte mode, ECC-L) with zero external dependencies.
 */
export function QrSvg({ value, size = 168, label }: QrSvgProps) {
  const matrix = React.useMemo(() => encodeQrMatrix(value), [value]);

  if (!matrix) {
    return (
      <div
        className="border-hairline bg-subtle text-text-secondary flex items-center justify-center rounded-md border p-4 text-center text-xs"
        style={{ width: size, height: size }}
      >
        Tautan terlalu panjang untuk pratinjau QR. Gunakan tombol Salin Tautan.
      </div>
    );
  }

  const quietZone = 3;
  const totalModules = matrix.length + quietZone * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${totalModules} ${totalModules}`}
      role="img"
      aria-label={label ?? `Kode QR untuk ${value}`}
      className="border-hairline rounded-md border bg-white p-1"
      shapeRendering="crispEdges"
    >
      <rect width={totalModules} height={totalModules} fill="#FFFFFF" />
      {matrix.map((row, rIdx) =>
        row.map((isDark, cIdx) =>
          isDark ? (
            <rect
              key={`${rIdx}-${cIdx}`}
              x={cIdx + quietZone}
              y={rIdx + quietZone}
              width={1}
              height={1}
              fill="#111827"
            />
          ) : null
        )
      )}
    </svg>
  );
}
