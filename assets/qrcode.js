/**
 * 零外部依赖 · 纯前端 ISO/IEC 18004 真二维码生成引擎（支持 Byte 模式，Version 1-10，ECC Level M）
 * 特点：断网环境 100% 离线实时生成可被微信/手机相机直接扫描的标准 QR Code，支持高清 Canvas 导出。
 */
(function (global) {
  "use strict";

  // GF(256) 对数/指数表（多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11D）
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1];
      rem[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return rem;
  }

  // Version 1..10, ECC Level M (00 -> format bits 00): [totalCodewords, ecPerBlock, blocksG1, dataG1, blocksG2, dataG2, alignmentCenters]
  const VER_M = {
    1:  [26,  10, 1, 16, 0, 0,  []],
    2:  [44,  16, 1, 28, 0, 0,  [6, 18]],
    3:  [70,  26, 1, 44, 0, 0,  [6, 22]],
    4:  [100, 18, 2, 32, 0, 0,  [6, 26]],
    5:  [134, 24, 2, 43, 0, 0,  [6, 30]],
    6:  [172, 16, 4, 27, 0, 0,  [6, 34]],
    7:  [196, 18, 4, 31, 0, 0,  [6, 22, 38]],
    8:  [242, 22, 2, 38, 2, 39, [6, 24, 42]],
    9:  [292, 22, 3, 36, 2, 37, [6, 26, 46]],
    10: [346, 26, 4, 43, 1, 44, [6, 28, 50]]
  };

  // Format info for ECC M (00) + mask 0..7 (precomputed ISO BCH(15,5) ^ 0x5412)
  const FORMAT_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
  // Version info bits for v7..v10 (ISO BCH(18,6))
  const VERSION_BITS = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") return Array.from(new TextEncoder().encode(str));
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return bytes;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const cfg = VER_M[v];
      const dataCap = cfg[2] * cfg[3] + cfg[4] * cfg[5];
      const countBits = v <= 9 ? 8 : 16;
      const neededBits = 4 + countBits + byteLen * 8;
      if (Math.ceil(neededBits / 8) <= dataCap) return v;
    }
    throw new Error("URL过长，超出QR版本10容量（上限213字节）");
  }

  function buildCodewords(bytes, version) {
    const cfg = VER_M[version];
    const [totalCw, ecLen, b1, d1, b2, d2] = cfg;
    const totalData = b1 * d1 + b2 * d2;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    // Terminator + byte alignment
    const maxBits = totalData * 8;
    const term = Math.min(4, maxBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let val = 0;
      for (let k = 0; k < 8; k++) val = (val << 1) | bits[i + k];
      dataCw.push(val);
    }
    const pads = [0xec, 0x11];
    let pi = 0;
    while (dataCw.length < totalData) dataCw.push(pads[pi++ % 2]);

    // Split blocks & compute RS EC
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < b1; i++) {
      const blk = dataCw.slice(offset, offset + d1);
      offset += d1;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecLen));
    }
    for (let i = 0; i < b2; i++) {
      const blk = dataCw.slice(offset, offset + d2);
      offset += d2;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecLen));
    }

    // Interleave data then EC
    const out = [];
    const maxDataLen = Math.max(d1, d2);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
    }
    for (let i = 0; i < ecLen; i++) {
      for (const ec of ecBlocks) out.push(ec[i]);
    }
    return out;
  }

  function makeMatrix(version, codewords) {
    const size = version * 4 + 17;
    const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(r, c, val) {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        grid[r][c] = val ? 1 : 0;
        isFunc[r][c] = 1;
      }
    }

    // Finder patterns + separators
    function drawFinder(r0, c0) {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r, cc = c0 + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const onBorder = r === -1 || r === 7 || c === -1 || c === 7;
          const dark = !onBorder && (
            r === 0 || r === 6 || c === 0 || c === 6 ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4)
          );
          setFunc(rr, cc, dark);
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const centers = VER_M[version][6];
    for (const r0 of centers) {
      for (const c0 of centers) {
        if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === size - 7) || (r0 === size - 7 && c0 === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(r0 + dr, c0 + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Dark module + reserve format areas
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
      if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
    }

    // Version info for v >= 7
    if (version >= 7) {
      const vb = VERSION_BITS[version];
      for (let i = 0; i < 18; i++) {
        const bit = ((vb >> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    // Place data bits (zigzag)
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const row = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (!isFunc[row][c]) {
            const bit = bitIdx < totalBits ? (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1 : 0;
            grid[row][c] = bit;
            bitIdx++;
          }
        }
      }
      upward = !upward;
    }

    // Evaluate masks 0..7 & pick minimum penalty
    const maskFn = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function applyFormat(mat, maskId) {
      const fmt = FORMAT_M[maskId];
      for (let i = 0; i <= 5; i++) mat[8][i] = (fmt >> (14 - i)) & 1;
      mat[8][7] = (fmt >> 8) & 1;
      mat[8][8] = (fmt >> 7) & 1;
      mat[7][8] = (fmt >> 6) & 1;
      for (let i = 9; i < 15; i++) mat[14 - i][8] = (fmt >> (14 - i)) & 1;

      for (let i = 0; i < 8; i++) mat[8][size - 1 - i] = (fmt >> i) & 1;
      for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = (fmt >> (14 - i)) & 1;
    }

    function penalty(mat) {
      let score = 0;
      for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
          if (mat[r][c] === mat[r][c - 1]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
          if (mat[r][c] === mat[r - 1][c]) {
            run++;
            if (run === 5) score += 3;
            else if (run > 5) score += 1;
          } else run = 1;
        }
      }
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const v = mat[r][c];
          if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
        }
      }
      return score;
    }

    let bestMat = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const cand = grid.map((row) => Int8Array.from(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && maskFn[m](r, c)) cand[r][c] ^= 1;
        }
      }
      applyFormat(cand, m);
      const sc = penalty(cand);
      if (sc < bestScore) {
        bestScore = sc;
        bestMat = cand;
      }
    }
    return bestMat;
  }

  function generateMatrix(text) {
    const bytes = toUtf8Bytes(String(text || "https://bupt.edu.cn"));
    const ver = pickVersion(bytes.length);
    const cw = buildCodewords(bytes, ver);
    return makeMatrix(ver, cw);
  }

  function renderToCanvas(canvas, text, opts = {}) {
    const mat = generateMatrix(text);
    const size = mat.length;
    const quiet = opts.quiet ?? 4;
    const total = size + quiet * 2;
    const px = opts.size ?? 280;
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = opts.bg || "#FFFFFF";
    ctx.fillRect(0, 0, px, px);

    const cell = px / total;
    ctx.fillStyle = opts.fg || "#12233E";
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (mat[r][c] === 1) {
          const x = Math.floor((c + quiet) * cell);
          const y = Math.floor((r + quiet) * cell);
          const w = Math.ceil((c + quiet + 1) * cell) - x;
          const h = Math.ceil((r + quiet + 1) * cell) - y;
          ctx.fillRect(x, y, w, h);
        }
      }
    }
    return mat;
  }

  global.OfflineQR = { generateMatrix, renderToCanvas };
})(window);
