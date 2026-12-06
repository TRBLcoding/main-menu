import React, { useMemo } from 'react';

// ISO/IEC 18004 QR Code Generator (Byte mode, Error Correction Level M, Versions 1-10)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function getGeneratorPoly(ecLength) {
  let poly = [1];
  for (let i = 0; i < ecLength; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeECCodewords(data, ecLength) {
  const gen = getGeneratorPoly(ecLength);
  const res = new Array(ecLength).fill(0);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.shift();
    res.push(0);
    if (factor !== 0) {
      for (let j = 0; j < ecLength; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

// Level M version capacities & block structures (Versions 1..10)
const VERSION_SPECS = [
  null,
  { size: 21, totalData: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
  { size: 25, totalData: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
  { size: 29, totalData: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
  { size: 33, totalData: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
  { size: 37, totalData: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
  { size: 41, totalData: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
  { size: 45, totalData: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { size: 49, totalData: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { size: 53, totalData: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { size: 57, totalData: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] }
];

const VERSION_INFO_BITS = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3
};

// Format info for Error Correction Level M + Mask 0 ((r + c) % 2 === 0)
const FORMAT_INFO_M_MASK0 = 0x5412;

export function generateQRMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let version = 1;
  for (let v = 1; v < VERSION_SPECS.length; v++) {
    const headerBytes = v <= 9 ? 2 : 3;
    if (bytes.length + headerBytes <= VERSION_SPECS[v].totalData) {
      version = v;
      break;
    }
    if (v === VERSION_SPECS.length - 1) {
      version = v;
    }
  }

  const spec = VERSION_SPECS[version];
  const maxBytes = spec.totalData - (version <= 9 ? 2 : 3);
  const payload = bytes.slice(0, Math.max(0, maxBytes));

  // Build bit stream
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(payload.length, version <= 9 ? 8 : 16);
  for (const b of payload) pushBits(b, 8);
  pushBits(0, Math.min(4, spec.totalData * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    dataCodewords.push(byte);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < spec.totalData) {
    dataCodewords.push(padBytes[padIdx % 2]);
    padIdx++;
  }

  // Split into blocks & compute EC
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of spec.blocks) {
    for (let b = 0; b < count; b++) {
      const slice = dataCodewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(computeECCodewords(slice, spec.ecPerBlock));
    }
  }

  // Interleave codewords
  const finalCodewords = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) finalCodewords.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const block of ecBlocks) {
      if (i < block.length) finalCodewords.push(block[i]);
    }
  }

  const size = spec.size;
  const modules = Array.from({ length: size }, () => new Array(size).fill(null));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));

  const setFunctionModule = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = val ? 1 : 0;
      isFunction[r][c] = true;
    }
  };

  // Finder patterns + separators
  const placeFinder = (topR, leftC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const inRing = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunctionModule(r, c, inOuter && (inRing || inCore));
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunctionModule(6, i, i % 2 === 0);
    setFunctionModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.align;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const rCenter = centers[i];
      const cCenter = centers[j];
      const overlapsFinder =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (overlapsFinder) continue;

      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const val = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunctionModule(rCenter + dr, cCenter + dc, val);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunctionModule(8, i, false);
      setFunctionModule(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunctionModule(8, size - 1 - i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFunctionModule(size - 1 - i, 8, false);
  }
  setFunctionModule(size - 8, 8, true); // Dark module

  // Version info for >= 7
  if (version >= 7 && VERSION_INFO_BITS[version]) {
    const vBits = VERSION_INFO_BITS[version];
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = i % 3;
      setFunctionModule(size - 11 + b, a, bit);
      setFunctionModule(a, size - 11 + b, bit);
    }
  }

  // Place data bits in zigzag
  const allBits = [];
  for (const cw of finalCodewords) {
    for (let i = 7; i >= 0; i--) allBits.push((cw >>> i) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (!isFunction[r][c]) {
          const rawBit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          const maskBit = (r + c) % 2 === 0 ? 1 : 0; // Mask 0
          modules[r][c] = rawBit ^ maskBit;
        }
      }
    }
    upward = !upward;
  }

  // Write format info bits (Level M, Mask 0)
  const fmt = FORMAT_INFO_M_MASK0;
  for (let i = 0; i <= 5; i++) setFunctionModule(8, i, ((fmt >>> i) & 1) === 1);
  setFunctionModule(8, 7, ((fmt >>> 6) & 1) === 1);
  setFunctionModule(8, 8, ((fmt >>> 7) & 1) === 1);
  setFunctionModule(7, 8, ((fmt >>> 8) & 1) === 1);
  for (let i = 9; i <= 14; i++) setFunctionModule(14 - i, 8, ((fmt >>> i) & 1) === 1);

  for (let i = 0; i <= 7; i++) setFunctionModule(size - 1 - i, 8, ((fmt >>> i) & 1) === 1);
  for (let i = 8; i <= 14; i++) setFunctionModule(8, size - 15 + i, ((fmt >>> i) & 1) === 1);

  return modules;
}

export function QRCodeSVG({ value, size = 220, className = '' }) {
  const matrix = useMemo(() => generateQRMatrix(value || '0000'), [value]);
  const count = matrix.length;
  const quietZone = 4;
  const totalSize = count + quietZone * 2;

  return (
    <svg
      viewBox={`0 0 ${totalSize} ${totalSize}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={className}
      aria-label={`QR-code voor ${value}`}
    >
      <rect width={totalSize} height={totalSize} fill="#FFFFFF" />
      {matrix.map((row, r) =>
        row.map((cell, c) =>
          cell === 1 ? (
            <rect
              key={`${r}-${c}`}
              x={c + quietZone}
              y={r + quietZone}
              width={1}
              height={1}
              fill="#000000"
            />
          ) : null
        )
      )}
    </svg>
  );
}