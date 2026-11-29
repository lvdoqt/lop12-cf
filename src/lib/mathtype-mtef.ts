/**
 * Pure TypeScript Compound File Binary (OLE2 / CFB) + MathType MTEF v5 to LaTeX converter.
 * Decodes `word/embeddings/oleObject*.bin` embedded by MathType 5/6/7 and Microsoft Equation 3.0
 * directly in the browser without any server binary or AI API.
 * Ported & verified against https://json.lop12.com/
 */

const FREESECT = 0xffffffff;
const ENDOFCHAIN = 0xfffffffe;

/**
 * Extracts a named stream (default: `Equation Native`) from an OLE2 Compound File Binary (`oleObject*.bin`).
 */
export function extractEquationNativeStream(
  buffer: ArrayBuffer | Uint8Array,
  streamName = 'Equation Native'
): Uint8Array | null {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 512) return null;

  // Verify OLE2 magic header: D0 CF 11 E0 A1 B1 1A E1
  const magic = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== magic[i]) return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorShift = view.getUint16(30, true);
  const miniSectorShift = view.getUint16(32, true);
  const sectorSize = 1 << sectorShift; // typically 512 or 4096
  const miniSectorSize = 1 << miniSectorShift; // typically 64
  const firstDirSector = view.getUint32(48, true);
  const miniStreamCutoff = view.getUint32(56, true); // typically 4096
  const firstMiniFatSector = view.getUint32(60, true);
  const firstDifatSector = view.getUint32(68, true);

  const sectorOffset = (sect: number) => (sect + 1) * sectorSize;

  // 1. Collect FAT sector indices from header DIFAT (109 entries) + extended DIFAT chain
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = view.getUint32(76 + i * 4, true);
    if (s === FREESECT) break;
    fatSectors.push(s);
  }

  let difatSect = firstDifatSector;
  let difatGuard = 0;
  while (difatSect !== ENDOFCHAIN && difatSect !== FREESECT && difatGuard++ < 100000) {
    const off = sectorOffset(difatSect);
    if (off + sectorSize > bytes.length) break;
    const entriesPerSect = sectorSize / 4 - 1;
    for (let i = 0; i < entriesPerSect; i++) {
      const s = view.getUint32(off + i * 4, true);
      if (s !== FREESECT) fatSectors.push(s);
    }
    difatSect = view.getUint32(off + entriesPerSect * 4, true);
  }

  // 2. Build full FAT table
  const fat: number[] = [];
  for (const fs of fatSectors) {
    const off = sectorOffset(fs);
    if (off + sectorSize > bytes.length) continue;
    for (let i = 0; i < sectorSize / 4; i++) {
      fat.push(view.getUint32(off + i * 4, true));
    }
  }

  const readFatChain = (startSect: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let cur = startSect;
    let total = 0;
    let guard = 0;
    while (cur !== ENDOFCHAIN && cur !== FREESECT && guard++ < 1000000) {
      const off = sectorOffset(cur);
      if (off + sectorSize > bytes.length) break;
      chunks.push(bytes.subarray(off, off + sectorSize));
      total += sectorSize;
      const next = fat[cur];
      if (next === undefined) break;
      cur = next;
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  };

  // 3. Build Mini-FAT table
  const miniFat: number[] = [];
  {
    let cur = firstMiniFatSector;
    let guard = 0;
    while (cur !== ENDOFCHAIN && cur !== FREESECT && guard++ < 100000) {
      const off = sectorOffset(cur);
      if (off + sectorSize > bytes.length) break;
      for (let i = 0; i < sectorSize / 4; i++) {
        miniFat.push(view.getUint32(off + i * 4, true));
      }
      const next = fat[cur];
      if (next === undefined) break;
      cur = next;
    }
  }

  // 4. Parse Directory entries (128 bytes each)
  const dirBytes = readFatChain(firstDirSector);
  const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);

  interface DirEntry {
    name: string;
    type: number;
    startSector: number;
    size: number;
  }

  const entries: DirEntry[] = [];
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = dirView.getUint16(off + 64, true);
    if (nameLen <= 0) continue;
    let name = '';
    for (let k = 0; k < nameLen - 2 && k < 64; k += 2) {
      const code = dirView.getUint16(off + k, true);
      if (code === 0) break;
      name += String.fromCharCode(code);
    }
    const type = dirBytes[off + 66]; // 5 = Root, 2 = Stream
    const startSector = dirView.getUint32(off + 116, true);
    const size = dirView.getUint32(off + 120, true);
    entries.push({ name, type, startSector, size });
  }

  const rootEntry = entries.find(e => e.type === 5);
  const miniStream = rootEntry ? readFatChain(rootEntry.startSector) : null;

  const readMiniChain = (startSect: number, size: number): Uint8Array => {
    if (!miniStream) return new Uint8Array(0);
    const out = new Uint8Array(size);
    let cur = startSect;
    let pos = 0;
    let guard = 0;
    while (cur !== ENDOFCHAIN && cur !== FREESECT && pos < size && guard++ < 1000000) {
      const mOff = cur * miniSectorSize;
      if (mOff >= miniStream.length) break;
      const len = Math.min(miniSectorSize, size - pos, miniStream.length - mOff);
      out.set(miniStream.subarray(mOff, mOff + len), pos);
      pos += len;
      const next = miniFat[cur];
      if (next === undefined) break;
      cur = next;
    }
    return out;
  };

  const targetLower = streamName.toLowerCase();
  const target = entries.find(e => e.name.toLowerCase() === targetLower);
  if (!target) return null;

  if (target.size < miniStreamCutoff && miniStream) {
    return readMiniChain(target.startSector, target.size);
  }
  return readFatChain(target.startSector).slice(0, target.size);
}

// ── MTEF Character & Embellishment Maps ───────────────────────────────────────

const UNICODE_TO_LATEX: Record<number, string> = {
  0x00d7: '\\times ',
  0x00f7: '\\div ',
  0x00b1: '\\pm ',
  0x2213: '\\mp ',
  0x2260: '\\ne ',
  0x2264: '\\le ',
  0x2265: '\\ge ',
  0x2248: '\\approx ',
  0x2261: '\\equiv ',
  0x223c: '\\sim ',
  0x2245: '\\cong ',
  0x221e: '\\infty ',
  0x2192: '\\to ',
  0x2190: '\\leftarrow ',
  0x2194: '\\leftrightarrow ',
  0x21d2: '\\Rightarrow ',
  0x21d0: '\\Leftarrow ',
  0x21d4: '\\Leftrightarrow ',
  0x2208: '\\in ',
  0x2209: '\\notin ',
  0x2282: '\\subset ',
  0x2286: '\\subseteq ',
  0x2283: '\\supset ',
  0x2287: '\\supseteq ',
  0x222a: '\\cup ',
  0x2229: '\\cap ',
  0x2205: '\\varnothing ',
  0x2200: '\\forall ',
  0x2203: '\\exists ',
  0x2202: '\\partial ',
  0x2207: '\\nabla ',
  0x2211: '\\sum ',
  0x220f: '\\prod ',
  0x222b: '\\int ',
  0x221a: '\\sqrt ',
  0x2220: '\\angle ',
  0x22a5: '\\perp ',
  0x2225: '\\parallel ',
  0x22c5: '\\cdot ',
  0x2219: '\\cdot ',
  0x00b7: '\\cdot ',
  0x2026: '\\ldots ',
  0x22ef: '\\cdots ',
  0x2032: "'",
  0x2033: "''",
  0x00b0: '^{\\circ}',
  0x212f: 'e',
  0x2113: '\\ell ',
  0x211d: '\\mathbb{R}',
  0x2115: '\\mathbb{N}',
  0x2124: '\\mathbb{Z}',
  0x211a: '\\mathbb{Q}',
  0x2102: '\\mathbb{C}',
  0x2135: '\\aleph ',
  0x27e8: '\\langle ',
  0x27e9: '\\rangle ',
  0x230a: '\\lfloor ',
  0x230b: '\\rfloor ',
  0x2308: '\\lceil ',
  0x2309: '\\rceil ',
  0x21a6: '\\mapsto ',
  0x2218: '\\circ ',
  0x2295: '\\oplus ',
  0x2297: '\\otimes ',
  0x2216: '\\setminus ',
  0x2223: '\\mid ',
  0x00a0: ' ',
  0x2212: '-',
  0x2044: '/',
  0x2062: '',
  0x2061: '',
  // Greek uppercase
  0x0394: '\\Delta ',
  0x03a9: '\\Omega ',
  0x03a3: '\\Sigma ',
  0x03a0: '\\Pi ',
  0x0393: '\\Gamma ',
  0x039b: '\\Lambda ',
  0x03a6: '\\Phi ',
  0x03a8: '\\Psi ',
  0x0398: '\\Theta ',
  0x039e: '\\Xi ',
  0x03a5: '\\Upsilon ',
  // Greek lowercase
  0x03b1: '\\alpha ',
  0x03b2: '\\beta ',
  0x03b3: '\\gamma ',
  0x03b4: '\\delta ',
  0x03b5: '\\varepsilon ',
  0x03b6: '\\zeta ',
  0x03b7: '\\eta ',
  0x03b8: '\\theta ',
  0x03b9: '\\iota ',
  0x03ba: '\\kappa ',
  0x03bb: '\\lambda ',
  0x03bc: '\\mu ',
  0x03bd: '\\nu ',
  0x03be: '\\xi ',
  0x03c0: '\\pi ',
  0x03c1: '\\rho ',
  0x03c3: '\\sigma ',
  0x03c4: '\\tau ',
  0x03c5: '\\upsilon ',
  0x03c6: '\\varphi ',
  0x03c7: '\\chi ',
  0x03c8: '\\psi ',
  0x03c9: '\\omega ',
  0x03d5: '\\phi ',
  0x03f5: '\\epsilon ',
  0x03d1: '\\vartheta ',
};

function mtCodeToLatex(cp: number | null): string {
  if (cp == null) return '';
  if (UNICODE_TO_LATEX[cp] !== undefined) return UNICODE_TO_LATEX[cp];
  // Private Use Area (e.g. MathType custom spacing/glyphs)
  if (cp >= 0xe000 && cp <= 0xf8ff) return ' ';
  if (cp < 128) {
    const ch = String.fromCharCode(cp);
    return '#$%&_{}'.includes(ch) ? '\\' + ch : ch;
  }
  try {
    return String.fromCharCode(cp);
  } catch {
    return '';
  }
}

const EMBELL_MAP: Record<number, [string, boolean]> = {
  2: ['\\dot', true],
  3: ['\\ddot', true],
  4: ['\\dddot', true],
  5: ['PRIME', false],
  6: ['PRIME2', false],
  18: ['PRIME3', false],
  8: ['\\tilde', true],
  9: ['\\hat', true],
  10: ['\\not', false],
  11: ['\\vec', true],
  12: ['\\overleftarrow', true],
  13: ['\\overleftrightarrow', true],
  16: ['\\bar', true],
  17: ['\\overline', true],
  19: ['\\overfrown', true],
  20: ['\\overparen', true],
};

// MTEF option flags
const OPT_NUDGE = 0x08;
const OPT_CHAR_EMBELL = 0x01;
const OPT_CHAR_FUNC_START = 0x02;
const OPT_CHAR_ENC_CHAR_8 = 0x04;
const OPT_CHAR_ENC_CHAR_16 = 0x10;
const OPT_CHAR_ENC_NO_MTCODE = 0x20;
const OPT_LINE_NULL = 0x01;
const OPT_LP_RULER = 0x02;
const OPT_LINE_LSPACE = 0x04;

// ── MTEF Binary Reader ────────────────────────────────────────────────────────

class ByteReader {
  d: Uint8Array;
  i = 0;

  constructor(data: Uint8Array) {
    this.d = data;
  }

  eof(): boolean {
    return this.i >= this.d.length;
  }

  u8(): number {
    return this.i < this.d.length ? this.d[this.i++] : 0;
  }

  u16(): number {
    if (this.i + 2 > this.d.length) {
      this.i = this.d.length;
      return 0;
    }
    const v = this.d[this.i] | (this.d[this.i + 1] << 8);
    this.i += 2;
    return v;
  }

  uint(): number {
    const b = this.u8();
    return b < 255 ? b : this.u16();
  }

  sint(): number {
    const b = this.u8();
    return b === 255 ? this.u16() - 32768 : b - 128;
  }

  cstr(): string {
    let s = '';
    while (!this.eof()) {
      const b = this.u8();
      if (b === 0) break;
      s += String.fromCharCode(b);
    }
    return s;
  }
}

interface MtefEmbell {
  t: 'embell';
  e: number;
}

interface MtefChar {
  t: 'char';
  cp: number | null;
  tf: number;
  func: boolean;
  emb: MtefEmbell[];
}

interface MtefLine {
  t: 'line';
  objs: MtefObj[];
}

interface MtefTmpl {
  t: 'tmpl';
  sel: number;
  var: number;
  objs: MtefObj[];
}

interface MtefPile {
  t: 'pile';
  objs: MtefObj[];
}

interface MtefMatrix {
  t: 'matrix';
  rows: number;
  cols: number;
  objs: MtefObj[];
}

type MtefObj = MtefChar | MtefLine | MtefTmpl | MtefPile | MtefMatrix | MtefEmbell;

// ── MTEF v5 Parser & LaTeX Renderer ───────────────────────────────────────────

class MtefParser {
  private r: ByteReader;

  constructor(data: Uint8Array) {
    this.r = new ByteReader(data);
  }

  parse(): string {
    const r = this.r;
    // MTEF v5 header: version, platform, product, prodVer, prodSubver, appKey (cstr), eqnOpts
    r.u8();
    r.u8();
    r.u8();
    r.u8();
    r.u8();
    r.cstr();
    r.u8();
    const objs = this.readList();
    return this.renderSeq(objs);
  }

  private skipNudge(): void {
    const r = this.r;
    if (r.u8() === 128) {
      r.u16();
      r.u16();
    } else {
      r.u8();
    }
  }

  private readList(): MtefObj[] {
    const r = this.r;
    const list: MtefObj[] = [];
    while (!r.eof()) {
      const tag = r.u8();
      if (tag === 0) break; // END
      if (tag === 1) list.push(this.readLine());
      else if (tag === 2) list.push(this.readChar());
      else if (tag === 3) list.push(this.readTmpl());
      else if (tag === 4) list.push(this.readPile());
      else if (tag === 5) list.push(this.readMatrix());
      else if (tag === 6) list.push(this.readEmbell());
      else if (tag === 7) this.readRuler();
      else if (tag === 8) {
        r.uint();
        r.u8();
      } else if (tag === 9) this.readSize();
      else if (tag >= 10 && tag <= 14) {
        // FULL, SUB, SUB2, SYM, SUBSYM — no payload
      } else if (tag === 15) r.uint(); // COLOR
      else if (tag === 16) this.readColorDef();
      else if (tag === 17) {
        r.uint();
        r.cstr();
      } else if (tag === 18) this.readEqnPrefs();
      else if (tag === 19) r.cstr(); // ENCODING_DEF
      else if (tag >= 100) {
        // FUTURE record: length-prefixed skip
        const len = r.uint();
        r.i += len;
      }
    }
    return list;
  }

  private readLine(): MtefLine {
    const r = this.r;
    const opt = r.u8();
    if (opt & OPT_NUDGE) this.skipNudge();
    if (opt & OPT_LINE_LSPACE) r.u16();
    if (opt & OPT_LP_RULER) {
      if (r.u8() === 7) this.readRuler();
    }
    return opt & OPT_LINE_NULL
      ? { t: 'line', objs: [] }
      : { t: 'line', objs: this.readList() };
  }

  private readChar(): MtefChar {
    const r = this.r;
    const opt = r.u8();
    if (opt & OPT_NUDGE) this.skipNudge();
    const tf = r.sint();
    let cp: number | null = null;
    if (!(opt & OPT_CHAR_ENC_NO_MTCODE)) {
      cp = r.u16();
    }
    if (opt & OPT_CHAR_ENC_CHAR_8) r.u8();
    if (opt & OPT_CHAR_ENC_CHAR_16) r.u16();
    let emb: MtefEmbell[] = [];
    if (opt & OPT_CHAR_EMBELL) {
      emb = this.readEmbellList();
    }
    return { t: 'char', cp, tf, func: Boolean(opt & OPT_CHAR_FUNC_START), emb };
  }

  private readEmbellList(): MtefEmbell[] {
    const r = this.r;
    const list: MtefEmbell[] = [];
    while (!r.eof()) {
      const tag = r.u8();
      if (tag === 0) break;
      if (tag === 6) list.push(this.readEmbell());
      else if (tag === 8) {
        r.uint();
        r.u8();
      } else if (!(tag >= 10 && tag <= 14)) {
        break;
      }
    }
    return list;
  }

  private readEmbell(): MtefEmbell {
    const r = this.r;
    if (r.u8() & OPT_NUDGE) this.skipNudge();
    return { t: 'embell', e: r.u8() };
  }

  private readTmpl(): MtefTmpl {
    const r = this.r;
    if (r.u8() & OPT_NUDGE) this.skipNudge();
    const sel = r.u8();
    let variation = r.u8();
    if (variation & 0x80) {
      variation = (variation & 0x7f) | (r.u8() << 8);
    }
    r.u8(); // template-specific options
    return { t: 'tmpl', sel, var: variation, objs: this.readList() };
  }

  private readPile(): MtefPile {
    const r = this.r;
    const opt = r.u8();
    if (opt & OPT_NUDGE) this.skipNudge();
    r.u8(); // halign
    r.u8(); // valign
    if (opt & OPT_LP_RULER) {
      if (r.u8() === 7) this.readRuler();
    }
    return { t: 'pile', objs: this.readList() };
  }

  private readMatrix(): MtefMatrix {
    const r = this.r;
    if (r.u8() & OPT_NUDGE) this.skipNudge();
    r.u8(); // valign
    r.u8(); // h_just
    r.u8(); // v_just
    const rows = r.u8();
    const cols = r.u8();
    r.i += (2 * (rows + 1) + 7) >> 3;
    r.i += (2 * (cols + 1) + 7) >> 3;
    return { t: 'matrix', rows, cols, objs: this.readList() };
  }

  private readRuler(): void {
    const r = this.r;
    const nStops = r.u8();
    for (let i = 0; i < nStops; i++) {
      r.u8();
      r.u16();
    }
  }

  private readSize(): void {
    const r = this.r;
    const b = r.u8();
    if (b === 101) r.u16();
    else if (b === 100) {
      r.u8();
      r.u16();
    } else {
      r.u8();
    }
  }

  private readColorDef(): void {
    const r = this.r;
    const opt = r.u8();
    const nVals = opt & 1 ? 4 : 3;
    for (let i = 0; i < nVals; i++) r.u16();
    if (opt & 4) r.cstr();
  }

  private readEqnPrefs(): void {
    const r = this.r;
    r.u8(); // options
    this.readDimArray(); // sizes
    this.readDimArray(); // spaces
    const nStyles = r.u8();
    for (let i = 0; i < nStyles; i++) {
      if (r.uint() !== 0) r.u8();
    }
  }

  private readDimArray(): void {
    const r = this.r;
    const count = r.u8();
    let high = true;
    let done = 0;
    while (done < count && !r.eof()) {
      const byte = r.d[r.i];
      const nib = high ? byte >> 4 : byte & 0x0f;
      if (high) {
        high = false;
      } else {
        high = true;
        r.i += 1;
      }
      if (nib === 0x0f) done += 1;
    }
    if (!high) r.i += 1;
  }

  // ── AST -> LaTeX ──────────────────────────────────────────────────────────

  private renderSeq(objs: MtefObj[]): string {
    const out: string[] = [];
    for (let i = 0; i < objs.length; i++) {
      const obj = objs[i];
      if (obj.t === 'tmpl' && (obj.sel === 27 || obj.sel === 28 || obj.sel === 29)) {
        const base = out.length ? out.pop()! : '';
        out.push(this.renderScript(base, obj));
      } else {
        out.push(this.renderObj(obj));
      }
    }
    return out.join('');
  }

  private renderObj(obj: MtefObj): string {
    switch (obj.t) {
      case 'char':
        return this.renderChar(obj);
      case 'line':
        return this.renderSeq(obj.objs);
      case 'pile': {
        const rows = obj.objs
          .filter((o): o is MtefLine => o.t === 'line')
          .map(o => this.renderSeq(o.objs));
        return rows.length > 1
          ? `\\begin{array}{l}${rows.join(' \\\\ ')}\\end{array}`
          : rows.join('');
      }
      case 'matrix':
        return this.renderMatrix(obj);
      case 'tmpl':
        return this.renderTmpl(obj);
      default:
        return '';
    }
  }

  private renderChar(ch: MtefChar): string {
    let base = mtCodeToLatex(ch.cp);
    let primes = '';
    for (const em of ch.emb || []) {
      const spec = EMBELL_MAP[em.e];
      if (!spec) continue;
      const [cmd, wrap] = spec;
      if (cmd === 'PRIME') primes += "'";
      else if (cmd === 'PRIME2') primes += "''";
      else if (cmd === 'PRIME3') primes += "'''";
      else if (cmd === '\\not') base = '\\not' + base;
      else if (wrap) base = `${cmd}{${base.trim()}}`;
    }
    return base + primes;
  }

  private renderScript(baseRaw: string, tmpl: MtefTmpl): string {
    const lines = tmpl.objs
      .filter((o): o is MtefLine => o.t === 'line')
      .map(o => this.renderSeq(o.objs));
    let base = (baseRaw || '').trim();
    if (!base) base = '{}';
    const wrappedBase = base.length === 1 || base.startsWith('\\') ? base : `{${base}}`;
    const sub = lines.length > 0 ? lines[0] : '';
    const sup = lines.length > 1 ? lines[1] : lines.length ? lines[0] : '';

    if (tmpl.sel === 27) return `${wrappedBase}_{${sub}}`;
    if (tmpl.sel === 28) {
      if (sup === "'" || sup === "''" || sup === "'''") return `${base}${sup}`;
      return `${wrappedBase}^{${sup}}`;
    }
    if (tmpl.sel === 29) return `${wrappedBase}_{${sub}}^{${sup}}`;
    return base;
  }

  private renderMatrix(m: MtefMatrix): string {
    const cells = m.objs
      .filter((o): o is MtefLine => o.t === 'line')
      .map(o => this.renderSeq(o.objs));
    const rows: string[] = [];
    for (let r = 0; r < m.rows; r++) {
      rows.push(cells.slice(r * m.cols, (r + 1) * m.cols).join(' & '));
    }
    return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
  }

  private renderTmpl(tmpl: MtefTmpl): string {
    const sel = tmpl.sel;
    const v = tmpl.var;
    const lines = tmpl.objs.filter((o): o is MtefLine => o.t === 'line');
    const slot = (idx: number) => (idx < lines.length ? this.renderSeq(lines[idx].objs) : '');

    // tmFRACT (11)
    if (sel === 11) {
      const num = slot(0);
      const den = slot(1);
      return v & 2 ? `{${num}}/{${den}}` : `\\frac{${num}}{${den}}`;
    }

    // tmROOT (10)
    if (sel === 10) {
      if (v === 1) return `\\sqrt[${slot(0)}]{${slot(1)}}`;
      const rad = (lines.length > 1 ? slot(1) : slot(0)) || slot(0);
      return `\\sqrt{${rad}}`;
    }

    // Fences (0..9)
    if (sel >= 0 && sel <= 9) {
      const fenceMap: Record<number, [string, string]> = {
        0: ['\\langle', '\\rangle'],
        1: ['(', ')'],
        2: ['\\{', '\\}'],
        3: ['[', ']'],
        4: ['|', '|'],
        5: ['\\|', '\\|'],
        6: ['\\lfloor', '\\rfloor'],
        7: ['\\lceil', '\\rceil'],
        8: ['[', ']'],
        9: ['(', ')'],
      };
      const [leftCh, rightCh] = fenceMap[sel] || ['(', ')'];
      let hasLeft = true;
      let hasRight = true;
      if (sel <= 8) {
        hasLeft = Boolean(v & 1);
        hasRight = Boolean(v & 2);
      }

      const bodyObjs = tmpl.objs.filter(
        o => o.t === 'line' || o.t === 'pile' || o.t === 'matrix' || o.t === 'tmpl'
      );
      let body: string;
      if (bodyObjs.length === 1 && bodyObjs[0].t === 'pile') {
        const pileRows = bodyObjs[0].objs
          .filter((o): o is MtefLine => o.t === 'line')
          .map(o => this.renderSeq(o.objs));
        if (pileRows.length > 1 && hasLeft && !hasRight) {
          return sel === 2
            ? `\\begin{cases}${pileRows.join(' \\\\ ')}\\end{cases}`
            : `\\left${leftCh}\\begin{array}{l}${pileRows.join(' \\\\ ')}\\end{array}\\right.`;
        }
        body =
          pileRows.length > 1
            ? `\\begin{array}{l}${pileRows.join(' \\\\ ')}\\end{array}`
            : pileRows[0] || '';
      } else {
        body = bodyObjs.map(o => this.renderObj(o)).join('');
      }
      return `\\left${hasLeft ? leftCh : '.'}${body}\\right${hasRight ? rightCh : '.'}`;
    }

    // tmUBAR / tmOBAR
    if (sel === 12) return `\\underline{${slot(0)}}`;
    if (sel === 13) return `\\overline{${slot(0)}}`;

    // tmINTEG (15)
    if (sel === 15) {
      const integrand = slot(0);
      const upper = slot(1);
      const lower = slot(2);
      let count = 1;
      if (v & 2) count = 2;
      if ((v & 3) === 3) count = 3;
      let op = count === 2 ? '\\iint' : count === 3 ? '\\iiint' : '\\int';
      if (v & 4 || v & 8 || v & 12) op = '\\oint';
      const subPart = lower ? `_{${lower}}` : '';
      const supPart = upper ? `^{${upper}}` : '';
      return `${op}${subPart}${supPart} ${integrand}`;
    }

    // Big operators (16..22)
    if (sel >= 16 && sel <= 22) {
      const opMap: Record<number, string> = {
        16: '\\sum',
        17: '\\prod',
        18: '\\coprod',
        19: '\\bigcup',
        20: '\\bigcap',
        21: '\\int',
        22: '\\sum',
      };
      const integrand = slot(0);
      const upper = slot(1);
      const lower = slot(2);
      const op = opMap[sel] || '\\sum';
      return `${op}${lower ? `_{${lower}}` : ''}${upper ? `^{${upper}}` : ''} ${integrand}`;
    }

    // tmLIM (23)
    if (sel === 23) return `${slot(0)}_{${slot(1)}}`;
    // Braces (24, 25)
    if (sel === 24) return `\\overbrace{${slot(0)}}`;
    if (sel === 25) return `\\underbrace{${slot(0)}}`;
    // Accents / vectors (31..35)
    if (sel === 31) return `\\vec{${slot(0)}}`;
    if (sel === 32) return `\\tilde{${slot(0)}}`;
    if (sel === 33) return `\\hat{${slot(0)}}`;
    if (sel === 34) return `\\overparen{${slot(0)}}`;
    if (sel === 35) return slot(0);

    let fallback = '';
    for (let i = 0; i < lines.length; i++) fallback += slot(i);
    return fallback;
  }
}

function cleanMtefLatex(latex: string): string {
  return latex
    .replace(/\s+/g, ' ')
    .replace(/\s*([_^])\s*/g, '$1')
    .replace(/\s+'/g, "'")
    .trim();
}

/**
 * Converts a MathType OLE `.bin` binary buffer into a LaTeX string (without surrounding `$`).
 */
export function convertMathTypeOleToLatex(oleBuffer: ArrayBuffer | Uint8Array): string | null {
  try {
    const nativeStream = extractEquationNativeStream(oleBuffer, 'Equation Native');
    if (!nativeStream || nativeStream.length <= 28) return null;

    // Equation Native header starts with cbHdr (uint16 LE, typically 28)
    const cbHdr = nativeStream[0] | (nativeStream[1] << 8);
    const offset = cbHdr >= 20 && cbHdr <= 64 && cbHdr < nativeStream.length ? cbHdr : 28;

    const parser = new MtefParser(nativeStream.subarray(offset));
    const latex = cleanMtefLatex(parser.parse());
    return latex ? latex : null;
  } catch (err) {
    console.warn('[mathtype-mtef] MTEF parse failed:', err);
    return null;
  }
}
