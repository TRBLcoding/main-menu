import React, { useMemo } from 'react';

// EAN-13 Encoding Tables
const EAN_L = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011'
];
const EAN_G = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111'
];
const EAN_R = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100'
];
const EAN_PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'
];

function isValidEAN13(code) {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === Number(code[12]);
}

function encodeEAN13Bits(code) {
  const firstDigit = Number(code[0]);
  const parityPattern = EAN_PARITY[firstDigit];
  let bits = '101'; // Start guard

  for (let i = 1; i <= 6; i++) {
    const d = Number(code[i]);
    bits += parityPattern[i - 1] === 'L' ? EAN_L[d] : EAN_G[d];
  }

  bits += '01010'; // Center guard

  for (let i = 7; i <= 12; i++) {
    const d = Number(code[i]);
    bits += EAN_R[d];
  }

  bits += '101'; // End guard
  return bits;
}

// Code 128 (Set B) Encoding Table (values 0..106)
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112'
];

function encodeCode128Bits(text) {
  const sanitized = String(text || '')
    .split('')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');

  const input = sanitized || '0000';
  const codes = [104]; // Start B
  let checksum = 104;

  for (let i = 0; i < input.length; i++) {
    const val = input.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }

  codes.push(checksum % 103); // Check character
  codes.push(106); // Stop

  let bits = '';
  for (const sym of codes) {
    const widths = CODE128_PATTERNS[sym];
    for (let i = 0; i < widths.length; i++) {
      const isBar = i % 2 === 0;
      const count = Number(widths[i]);
      bits += (isBar ? '1' : '0').repeat(count);
    }
  }
  return bits;
}

export function BarcodeSVG({ value, height = 140, className = '' }) {
  const { bits, format } = useMemo(() => {
    const trimmed = String(value || '').trim();
    if (isValidEAN13(trimmed)) {
      return { bits: encodeEAN13Bits(trimmed), format: 'EAN-13' };
    }
    return { bits: encodeCode128Bits(trimmed), format: 'Code 128' };
  }, [value]);

  const quietZone = 6;
  const totalWidth = bits.length + quietZone * 2;

  return (
    <svg
      viewBox={`0 0 ${totalWidth} 100`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      style={{ width: '100%', height: `${height}px` }}
      className={`block w-full ${className}`}
      aria-label={`Streepjescode (${format}) voor ${value}`}
    >
      <rect width={totalWidth} height={100} fill="#FFFFFF" />
      {bits.split('').map((bit, idx) =>
        bit === '1' ? (
          <rect key={idx} x={idx + quietZone} y={0} width={1} height={100} fill="#000000" />
        ) : null
      )}
    </svg>
  );
}