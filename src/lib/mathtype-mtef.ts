/**
 * Pure TypeScript Compound File Binary (OLE2 / CFB) + MathType MTEF (v3 & v5) to LaTeX converter.
 * Decodes `word/embeddings/oleObject*.bin` embedded by MathType 5/6/7 and Microsoft Equation 3.0
 * directly in the browser without any server binary or AI API.
 */

const FREESECT = 0xffffffff;
const ENDOFCHAIN = 0xfffffffe;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;

/**
 * Extracts the `Equation Native` stream from an OLE2 Compound File Binary (`oleObject*.bin`).
 */
export function extractEquationNativeStream(buffer: ArrayBuffer): Uint8Array | null {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 512) return null;

  // Verify OLE2 magic header: D0 CF 11 E0 A1 B1 1A E1
  if (
    bytes[0] !== 0xd0 ||
    bytes[1] !== 0xcf ||
    bytes[2] !== 0x11 ||
    bytes[3] !== 0xe0 ||
    bytes[4] !== 0xa1 ||
    bytes[5] !== 0xb1 ||
    bytes[6] !== 0x1a ||
    bytes[7] !== 0xe1
  ) {
    return null;
  }

  const view = new DataView(buffer);
  const sectorShift = view.getUint16(30, true);
  const miniSectorShift = view.getUint16(32, true);
  const sectorSize = 1 << sectorShift; // typically 512 or 4096
  const miniSectorSize = 1 << miniSectorShift; // typically 64
  const firstDirSector = view.getUint32(48, true);
  const miniStreamCutoff = view.getUint32(56, true); // typically 4096
  const firstMiniFatSector = view.getUint32(60, true);
  const numMiniFatSectors = view.getUint32(64, true);

  const sectorOffset = (sect: number) => (sect + 1) * sectorSize;

  // 1. Build FAT table from DIFAT entries in header (up to 109 FAT sectors)
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = view.getUint32(76 + i * 4, true);
    if (s === FREESECT || s === ENDOFCHAIN || s === FATSECT || s === DIFSECT) break;
    fatSectors.push(s);
  }

  const fat: number[] = [];
  for (const fs of fatSectors) {
    const off = sectorOffset(fs);
    if (off + sectorSize > bytes.length) continue;
    for (let j = 0; j < sectorSize; j += 4) {
      fat.push(view.getUint32(off + j, true));
    }
  }

  const readChain = (startSector: number, maxLen?: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let cur = startSector;
    let total = 0;
    let guard = 0;
    while (cur !== ENDOFCHAIN && cur !== FREESECT && cur < fat.length && guard++ < 4096) {
      const off = sectorOffset(cur);
      if (off + sectorSize > bytes.length) break;
      chunks.push(bytes.subarray(off, off + sectorSize));
      total += sectorSize;
      if (maxLen !== undefined && total >= maxLen) break;
      cur = fat[cur];
    }
    const out = new Uint8Array(maxLen !== undefined ? Math.min(total, maxLen) : total);
    let pos = 0;
    for (const c of chunks) {
      const len = Math.min(c.length, out.length - pos);
      if (len <= 0) break;
      out.set(c.subarray(0, len), pos);
      pos += len;
    }
    return out;
  };

  // 2. Read directory entries (128 bytes each)
  const dirBytes = readChain(firstDirSector);
  const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);

  let rootStartSector = ENDOFCHAIN;
  let rootSize = 0;
  let eqStartSector = ENDOFCHAIN;
  let eqSize = 0;

  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = dirView.getUint16(off + 64, true);
    const entryType = dirBytes[off + 66]; // 5 = Root, 2 = Stream
    if (entryType === 0 || nameLen < 2 || nameLen > 64) continue;

    let name = '';
    for (let k = 0; k < nameLen - 2; k += 2) {
      name += String.fromCharCode(dirView.getUint16(off + k, true));
    }

    const startSect = dirView.getUint32(off + 116, true);
    const size = dirView.getUint32(off + 120, true);

    if (entryType === 5) {
      rootStartSector = startSect;
      rootSize = size;
    } else if (entryType === 2 && name.toLowerCase() === 'equation native') {
      eqStartSector = startSect;
      eqSize = size;
    }
  }

  if (eqStartSector === ENDOFCHAIN || eqSize <= 0) return null;

  // 3. Read from regular FAT or Mini-FAT depending on cutoff
  if (eqSize >= miniStreamCutoff || rootStartSector === ENDOFCHAIN) {
    return readChain(eqStartSector, eqSize);
  }

  // Read Mini-Stream (stored in Root Entry's chain) and Mini-FAT
  const miniStream = readChain(rootStartSector, rootSize);
  const miniFatBytes =
    numMiniFatSectors > 0 && firstMiniFatSector !== ENDOFCHAIN
      ? readChain(firstMiniFatSector, numMiniFatSectors * sectorSize)
      : new Uint8Array(0);
  const miniFatView = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
  const miniFatCount = Math.floor(miniFatBytes.length / 4);

  const out = new Uint8Array(eqSize);
  let cur = eqStartSector;
  let pos = 0;
  let guard = 0;
  while (cur !== ENDOFCHAIN && cur !== FREESECT && pos < eqSize && guard++ < 4096) {
    const mOff = cur * miniSectorSize;
    if (mOff >= miniStream.length) break;
    const len = Math.min(miniSectorSize, eqSize - pos, miniStream.length - mOff);
    out.set(miniStream.subarray(mOff, mOff + len), pos);
    pos += len;
    cur = cur < miniFatCount ? miniFatView.getUint32(cur * 4, true) : ENDOFCHAIN;
  }
  return out;
}

// ── MTEF Record & Option Constants ────────────────────────────────────────────
const REC_END = 0;
const REC_LINE = 1;
const REC_CHAR = 2;
const REC_TMPL = 3;
const REC_PILE = 4;
const REC_MATRIX = 5;
const REC_EMBELL = 6;
const REC_RULER = 7;
const REC_FONT_STYLE_DEF = 8;
const REC_SIZE = 9;
const REC_FULL = 10;
const REC_SUB = 11;
const REC_SUB2 = 12;
const REC_SYM = 13;
const REC_SUBSYM = 14;
const REC_COLOR = 15;
const REC_COLOR_DEF = 16;
const REC_FONT_DEF = 17;
const REC_EQN_PREFS = 18;
const REC_ENCODING_DEF = 19;

const OPT_NUDGE = 0x08;
const OPT_CHAR_EMBELL = 0x01;
const OPT_CHAR_FUNC_START = 0x02;
const OPT_CHAR_ENC_CHAR_8 = 0x04;
const OPT_CHAR_ENC_CHAR_16 = 0x10;
const OPT_CHAR_ENC_NO_MTCODE = 0x20;
const OPT_LINE_NULL = 0x01;
const OPT_LINE_LSPACE = 0x04;
const OPT_LP_RULER = 0x02;

const UNICODE_TO_LATEX: Record<number, string> = {
  0x00b1: '\\pm ',
  0x00d7: '\\times ',
  0x00f7: '\\div ',
  0x00b7: '\\cdot ',
  0x00b0: '^\\circ ',
  0x2026: '\\dots ',
  0x2200: '\\forall ',
  0x2202: '\\partial ',
  0x2203: '\\exists ',
  0x2205: '\\emptyset ',
  0x2207: '\\nabla ',
  0x2208: '\\in ',
  0x2209: '\\notin ',
  0x2211: '\\sum ',
  0x2212: '-',
  0x2213: '\\mp ',
  0x2217: '*',
  0x2219: '\\cdot ',
  0x221a: '\\sqrt{}',
  0x221e: '\\infty ',
  0x2220: '\\angle ',
  0x2225: '\\parallel ',
  0x2227: '\\wedge ',
  0x2228: '\\vee ',
  0x2229: '\\cap ',
  0x222a: '\\cup ',
  0x222b: '\\int ',
  0x2248: '\\approx ',
  0x2260: '\\neq ',
  0x2261: '\\equiv ',
  0x2264: '\\le ',
  0x2265: '\\ge ',
  0x2282: '\\subset ',
  0x2283: '\\supset ',
  0x2286: '\\subseteq ',
  0x2287: '\\supseteq ',
  0x22a5: '\\perp ',
  0x22c5: '\\cdot ',
  0x2190: '\\leftarrow ',
  0x2192: '\\rightarrow ',
  0x2194: '\\leftrightarrow ',
  0x21d0: '\\Leftarrow ',
  0x21d2: '\\Rightarrow ',
  0x21d4: '\\Leftrightarrow ',
  0x211d: '\\mathbb{R}',
  0x2115: '\\mathbb{N}',
  0x2124: '\\mathbb{Z}',
  0x211a: '\\mathbb{Q}',
  0x2102: '\\mathbb{C}',
  // Greek lowercase
  0x03b1: '\\alpha ',
  0x03b2: '\\beta ',
  0x03b3: '\\gamma ',
  0x03b4: '\\delta ',
  0x03b5: '\\varepsilon ',
  0x03b6: '\\zeta ',
  0x03b7: '\\eta ',
  0x03b8: '\\theta ',
  0x03bb: '\\lambda ',
  0x03bc: '\\mu ',
  0x03bd: '\\nu ',
  0x03be: '\\xi ',
  0x03c0: '\\pi ',
  0x03c1: '\\rho ',
  0x03c3: '\\sigma ',
  0x03c4: '\\tau ',
  0x03c6: '\\varphi ',
  0x03c8: '\\psi ',
  0x03c9: '\\omega ',
  // Greek uppercase
  0x0393: '\\Gamma ',
  0x0394: '\\Delta ',
  0x0398: '\\Theta ',
  0x039b: '\\Lambda ',
  0x03a0: '\\Pi ',
  0x03a3: '\\Sigma ',
  0x03a6: '\\Phi ',
  0x03a8: '\\Psi ',
  0x03a9: '\\Omega ',
  // Symbol font / private use common MathType codes
  0xe90b: '\\cdot ',
  0xf02b: '+',
  0xf02d: '-',
  0xf03d: '=',
  0xf0b1: '\\pm ',
  0xf0b4: '\\times ',
  0xf0b7: '\\cdot ',
  0xf0b8: '\\div ',
  0xf0b9: '\\neq ',
  0xf0a3: '\\le ',
  0xf0b3: '\\ge ',
  0xf0a5: '\\infty ',
  0xf0de: '\\Rightarrow ',
  0xf0db: '\\Leftrightarrow ',
  0xf0ce: '\\in ',
  0xf0cf: '\\notin ',
  0xf0c7: '\\cap ',
  0xf0c8: '\\cup ',
  0xf0cc: '\\subset ',
  0xf0cd: '\\subseteq ',
  0xf061: '\\alpha ',
  0xf062: '\\beta ',
  0xf067: '\\gamma ',
  0xf064: '\\delta ',
  0xf065: '\\varepsilon ',
  0xf071: '\\theta ',
  0xf06c: '\\lambda ',
  0xf06d: '\\mu ',
  0xf070: '\\pi ',
  0xf072: '\\rho ',
  0xf073: '\\sigma ',
  0xf066: '\\varphi ',
  0xf077: '\\omega ',
  0xf044: '\\Delta ',
  0xf057: '\\Omega ',
};

function mtCodeToLatex(code: number): string {
  if (UNICODE_TO_LATEX[code] !== undefined) return UNICODE_TO_LATEX[code];
  if (code >= 0x20 && code <= 0x7e) {
    const ch = String.fromCharCode(code);
    if (ch === '{') return '\\{';
    if (ch === '}') return '\\}';
    if (ch === '%') return '\\%';
    return ch;
  }
  if (code > 0x7e && code < 0xe000) {
    return String.fromCharCode(code);
  }
  return '';
}

class MtefReader {
  private buf: Uint8Array;
  private pos = 0;
  private version = 5;

  constructor(buf: Uint8Array) {
    this.buf = buf;
  }

  private eof(): boolean {
    return this.pos >= this.buf.length;
  }

  private u8(): number {
    return this.pos < this.buf.length ? this.buf[this.pos++] : 0;
  }

  private u16(): number {
    if (this.pos + 2 > this.buf.length) {
      this.pos = this.buf.length;
      return 0;
    }
    const v = this.buf[this.pos] | (this.buf[this.pos + 1] << 8);
    this.pos += 2;
    return v;
  }

  private skipCString(): string {
    let s = '';
    while (!this.eof()) {
      const b = this.u8();
      if (b === 0) break;
      s += String.fromCharCode(b);
    }
    return s;
  }

  private skipNudge(): void {
    const b1 = this.u8();
    const b2 = this.u8();
    if (b1 === 128 && b2 === 128) {
      this.u16();
      this.u16();
    }
  }

  private readSignedInt(): number {
    const b = this.u8();
    if (b === 0xff) {
      return this.u16();
    }
    return b - 128;
  }

  private skipRuler(): void {
    const nStops = this.u8();
    for (let i = 0; i < nStops; i++) {
      this.u8();
      this.u16();
    }
  }

  private skipDimensionArray(): void {
    // MTEF EQN_PREFS encodes sizes/spacings/styles as nibble-packed arrays
    const nSizes = this.u8();
    this.skipNibbles(nSizes);
    const nSpaces = this.u8();
    this.skipNibbles(nSpaces);
    const nStyles = this.u8();
    for (let i = 0; i < nStyles; i++) {
      const c = this.u8();
      if (c !== 0) this.u8();
    }
  }

  private skipNibbles(count: number): void {
    let remaining = count;
    let high = true;
    let cur = 0;
    while (remaining > 0 && !this.eof()) {
      let nib: number;
      if (high) {
        cur = this.u8();
        nib = (cur >> 4) & 0x0f;
        high = false;
      } else {
        nib = cur & 0x0f;
        high = true;
      }
      if (nib === 0x0f) {
        remaining--;
      }
    }
  }

  public decode(): string {
    if (this.buf.length < 32) return '';

    // Equation Native header starts with cbHdr (uint16 LE, typically 28)
    const cbHdr = this.buf[0] | (this.buf[1] << 8);
    if (cbHdr >= 20 && cbHdr <= 64 && cbHdr < this.buf.length) {
      this.pos = cbHdr;
    } else {
      // Fallback: scan for MTEF v5 header signature (0x05, platform 0|1, product 0|1)
      this.pos = 0;
    }

    this.version = this.u8();
    if (this.version !== 5 && this.version !== 3) {
      return '';
    }
    this.u8(); // platform
    this.u8(); // product
    this.u8(); // product version
    this.u8(); // product subversion

    if (this.version === 5) {
      this.skipCString(); // application key e.g. "DSMT7"
      this.u8(); // equation options (inline/display)
    }

    const result = this.readObjectList().trim();
    return result.replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').trim();
  }

  private readObjectList(): string {
    let out = '';
    let guard = 0;
    while (!this.eof() && guard++ < 5000) {
      const rawType = this.u8();
      if (rawType === REC_END) break;

      const recType = this.version === 5 ? rawType & 0x7f : rawType & 0x0f;
      const isFuture = this.version === 5 && rawType >= 100;
      if (isFuture) break;

      const opt = this.version === 5 ? this.u8() : (rawType >> 4) & 0x0f;

      switch (recType) {
        case REC_LINE: {
          if (opt & OPT_NUDGE) this.skipNudge();
          if (opt & OPT_LINE_LSPACE) this.u16();
          if (opt & OPT_LP_RULER) this.skipRuler();
          if (!(opt & OPT_LINE_NULL)) {
            out += this.readObjectList();
          }
          break;
        }
        case REC_CHAR: {
          if (opt & OPT_NUDGE) this.skipNudge();
          const typeface = this.readSignedInt();
          let mtCode = 0;
          if (this.version === 5) {
            if (!(opt & OPT_CHAR_ENC_NO_MTCODE)) {
              mtCode = this.u16();
            }
            if (opt & OPT_CHAR_ENC_CHAR_8) {
              const ch8 = this.u8();
              if (!mtCode) mtCode = ch8;
            }
            if (opt & OPT_CHAR_ENC_CHAR_16) {
              const ch16 = this.u16();
              if (!mtCode) mtCode = ch16;
            }
          } else {
            mtCode = this.u16();
          }

          let chLatex = mtCodeToLatex(mtCode);
          // Apply embellishment if present (e.g., prime, bar, hat, vec)
          if (opt & OPT_CHAR_EMBELL) {
            const emb = this.readEmbellList();
            if (emb && chLatex) {
              if (emb === "'") chLatex = `${chLatex}'`;
              else if (emb === "''") chLatex = `${chLatex}''`;
              else chLatex = `${emb}{${chLatex}}`;
            }
          }
          void typeface;
          if (opt & OPT_CHAR_FUNC_START && chLatex) {
            out += chLatex;
          } else {
            out += chLatex;
          }
          break;
        }
        case REC_TMPL: {
          if (opt & OPT_NUDGE) this.skipNudge();
          const selector = this.u8();
          let variation = this.u8();
          if (variation & 0x80) {
            variation = (variation & 0x7f) | (this.u8() << 8);
          }
          this.u8(); // template-specific options
          const slots = this.readTemplateSlots();
          out += this.formatTemplate(selector, variation, slots);
          break;
        }
        case REC_PILE: {
          if (opt & OPT_NUDGE) this.skipNudge();
          this.u8(); // halign
          this.u8(); // valign
          if (opt & OPT_LP_RULER) this.skipRuler();
          const lines = this.readTemplateSlots();
          if (lines.length > 1) {
            out += `\\begin{cases} ${lines.join(' \\\\ ')} \\end{cases}`;
          } else if (lines.length === 1) {
            out += lines[0];
          }
          break;
        }
        case REC_MATRIX: {
          if (opt & OPT_NUDGE) this.skipNudge();
          this.u8(); // valign
          this.u8(); // h_just
          this.u8(); // v_just
          const rows = this.u8();
          const cols = this.u8();
          // Skip row & col partition bytes (2 bits each)
          const skipPartBytes = (n: number) => Math.ceil((n + 1) / 4);
          for (let i = 0; i < skipPartBytes(rows) + skipPartBytes(cols); i++) this.u8();
          const cells = this.readTemplateSlots();
          const rowStrs: string[] = [];
          for (let r = 0; r < rows; r++) {
            rowStrs.push(cells.slice(r * cols, (r + 1) * cols).join(' & '));
          }
          out += `\\begin{matrix} ${rowStrs.join(' \\\\ ')} \\end{matrix}`;
          break;
        }
        case REC_RULER:
          this.skipRuler();
          break;
        case REC_FONT_STYLE_DEF:
          this.readSignedInt();
          this.u8();
          break;
        case REC_SIZE: {
          const b = this.u8();
          if (b === 100) {
            this.u8();
            this.u16();
          } else if (b === 101) {
            this.u16();
          } else {
            this.u8();
          }
          break;
        }
        case REC_FULL:
        case REC_SUB:
        case REC_SUB2:
        case REC_SYM:
        case REC_SUBSYM:
          break;
        case REC_COLOR:
          this.readSignedInt();
          break;
        case REC_COLOR_DEF: {
          const cOpt = opt;
          const nVals = cOpt & 0x01 ? 4 : 3; // CMYK vs RGB
          for (let i = 0; i < nVals; i++) this.u16();
          if (cOpt & 0x04) this.skipCString();
          break;
        }
        case REC_FONT_DEF:
          this.readSignedInt();
          this.skipCString();
          break;
        case REC_EQN_PREFS:
          this.u8(); // options
          this.skipDimensionArray();
          break;
        case REC_ENCODING_DEF:
          this.skipCString();
          break;
        default:
          break;
      }
    }
    return out;
  }

  private readEmbellList(): string {
    let emb = '';
    let guard = 0;
    while (!this.eof() && guard++ < 20) {
      const recType = this.u8();
      if (recType === REC_END) break;
      const opt = this.version === 5 ? this.u8() : (recType >> 4) & 0x0f;
      if (opt & OPT_NUDGE) this.skipNudge();
      const embType = this.u8();
      if (embType === 2) emb = '\\dot';
      else if (embType === 3) emb = '\\ddot';
      else if (embType === 8) emb = "'";
      else if (embType === 9) emb = "''";
      else if (embType === 11) emb = '\\tilde';
      else if (embType === 12) emb = '\\hat';
      else if (embType === 17) emb = '\\overline';
      else if (embType === 21 || embType === 22) emb = '\\vec';
    }
    return emb;
  }

  private readTemplateSlots(): string[] {
    const slots: string[] = [];
    let guard = 0;
    while (!this.eof() && guard++ < 64) {
      const next = this.buf[this.pos];
      if (next === REC_END) {
        this.pos++;
        break;
      }
      const recType = this.version === 5 ? next & 0x7f : next & 0x0f;
      if (recType === REC_LINE) {
        this.pos++;
        const opt = this.version === 5 ? this.u8() : (next >> 4) & 0x0f;
        if (opt & OPT_NUDGE) this.skipNudge();
        if (opt & OPT_LINE_LSPACE) this.u16();
        if (opt & OPT_LP_RULER) this.skipRuler();
        slots.push(opt & OPT_LINE_NULL ? '' : this.readObjectList());
      } else if (recType === REC_PILE) {
        this.pos++;
        const opt = this.version === 5 ? this.u8() : (next >> 4) & 0x0f;
        if (opt & OPT_NUDGE) this.skipNudge();
        this.u8();
        this.u8();
        if (opt & OPT_LP_RULER) this.skipRuler();
        const subLines = this.readTemplateSlots();
        slots.push(subLines.length > 1 ? `\\begin{cases} ${subLines.join(' \\\\ ')} \\end{cases}` : (subLines[0] || ''));
      } else {
        // Consume any trailing non-slot record (e.g. SYM/CHAR fence characters in template)
        this.readObjectList();
        break;
      }
    }
    return slots;
  }

  private formatTemplate(selector: number, variation: number, slots: string[]): string {
    const s0 = (slots[0] || '').trim();
    const s1 = (slots[1] || '').trim();
    const s2 = (slots[2] || '').trim();

    switch (selector) {
      case 0: // tmANGLE
        return `\\left\\langle ${s0} \\right\\rangle`;
      case 1: // tmPAREN
        return `\\left( ${s0} \\right)`;
      case 2: // tmBRACE
        if (variation === 1) return `\\left\\{ ${s0} \\right.`;
        if (variation === 2) return `\\left. ${s0} \\right\\}`;
        return `\\left\\{ ${s0} \\right\\}`;
      case 3: // tmBRACK
        return `\\left[ ${s0} \\right]`;
      case 4: // tmBAR
        return `\\left| ${s0} \\right|`;
      case 5: // tmDBAR
        return `\\left\\| ${s0} \\right\\|`;
      case 6: // tmFLOOR
        return `\\lfloor ${s0} \\rfloor`;
      case 7: // tmCEILING
        return `\\lceil ${s0} \\rceil`;
      case 10: // tmROOT
        return s1 ? `\\sqrt[${s1}]{${s0}}` : `\\sqrt{${s0}}`;
      case 11: // tmFRACT
        return `\\frac{${s0}}{${s1}}`;
      case 12: // tmUBAR
        return `\\underline{${s0}}`;
      case 13: // tmOBAR
        return `\\overline{${s0}}`;
      case 14: // tmARROW
        return `\\xrightarrow{${s0}}`;
      case 15: // tmINTEG
        return `\\int${s1 ? `_{${s1}}` : ''}${s2 ? `^{${s2}}` : ''} ${s0}`;
      case 16: // tmSUM
        return `\\sum${s1 ? `_{${s1}}` : ''}${s2 ? `^{${s2}}` : ''} ${s0}`;
      case 17: // tmPROD
        return `\\prod${s1 ? `_{${s1}}` : ''}${s2 ? `^{${s2}}` : ''} ${s0}`;
      case 19: // tmUNION
        return `\\bigcup${s1 ? `_{${s1}}` : ''}${s2 ? `^{${s2}}` : ''} ${s0}`;
      case 20: // tmINTER
        return `\\bigcap${s1 ? `_{${s1}}` : ''}${s2 ? `^{${s2}}` : ''} ${s0}`;
      case 23: // tmLIM
        return `\\lim_{${s1 || s0}} ${s1 ? s0 : ''}`;
      case 27: // tmSUB
        return `_{${s0}}`;
      case 28: // tmSUP
        return `^{${s1 || s0}}`;
      case 29: // tmSUBSUP
        return `_{${s0}}^{${s1}}`;
      case 31: // tmVEC
        return `\\overrightarrow{${s0}}`;
      case 32: // tmHAT
        return `\\widehat{${s0}}`;
      case 33: // tmARC
        return `\\stackrel{\\frown}{${s0}}`;
      default:
        return slots.filter(Boolean).join(' ');
    }
  }
}

/**
 * Converts a MathType OLE `.bin` binary buffer into a LaTeX string (without surrounding `$`).
 */
export function convertMathTypeOleToLatex(oleBuffer: ArrayBuffer): string | null {
  try {
    const nativeStream = extractEquationNativeStream(oleBuffer);
    if (!nativeStream || nativeStream.length < 16) return null;
    const reader = new MtefReader(nativeStream);
    const latex = reader.decode();
    return latex ? latex : null;
  } catch {
    return null;
  }
}
