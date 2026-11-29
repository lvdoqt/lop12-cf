import JSZip from 'jszip';
import { convertMathTypeOleToLatex } from './mathtype-mtef';
import { validateSaAnswerFormat } from './exam';

export interface DocxExtractedImage {
  token: string; // e.g. "[[DOCX_IMG_1]]"
  filename: string;
  mimeType: string;
  blob: Blob;
  previewUrl: string;
}

export interface DocxParseStats {
  omml: number;
  ole: number;
  alt: number;
  image: number;
  mathtype: number;
  embeddings: number;
}

export interface DocxParseResult {
  annotatedText: string;
  images: DocxExtractedImage[];
  oleOrWmfCount: number;
  decodedMathTypeCount: number;
  ommlCount: number;
  stats: DocxParseStats;
  warnings: string[];
}

export interface DocxParsedQuestion {
  type: 'mcq' | 'msq' | 'sa' | 'tl';
  question: string;
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  correct_option: string;
  difficulty_level: 'easy' | 'medium' | 'hard';
  explanation: string;
  is_dynamic: boolean;
  image_url?: string;
  _pendingBlob?: Blob;
  _previewUrl?: string;
  _inlineImages?: DocxExtractedImage[];
}

export interface DocxDirectExamResult {
  title?: string;
  questions: DocxParsedQuestion[];
  images: DocxExtractedImage[];
  annotatedText: string;
  decodedMathTypeCount: number;
  ommlCount: number;
  stats: DocxParseStats;
  warnings: string[];
  saWarnings: string[];
}

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
};

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
};

// ── OMML (Word Office Math) -> LaTeX ──────────────────────────────────────────

const GREEK_MAP: Record<string, string> = {
  α: '\\alpha', β: '\\beta', γ: '\\gamma', δ: '\\delta', ε: '\\varepsilon',
  ϵ: '\\epsilon', ζ: '\\zeta', η: '\\eta', θ: '\\theta', ϑ: '\\vartheta',
  ι: '\\iota', κ: '\\kappa', λ: '\\lambda', μ: '\\mu', ν: '\\nu',
  ξ: '\\xi', π: '\\pi', ρ: '\\rho', σ: '\\sigma', ς: '\\varsigma',
  τ: '\\tau', υ: '\\upsilon', φ: '\\varphi', ϕ: '\\phi', χ: '\\chi',
  ψ: '\\psi', ω: '\\omega',
  Α: 'A', Β: 'B', Γ: '\\Gamma', Δ: '\\Delta', Ε: 'E',
  Ζ: 'Z', Η: 'H', Θ: '\\Theta', Ι: 'I', Κ: 'K',
  Λ: '\\Lambda', Μ: 'M', Ν: 'N', Ξ: '\\Xi', Π: '\\Pi',
  Ρ: 'P', Σ: '\\Sigma', Τ: 'T', Υ: '\\Upsilon', Φ: '\\Phi',
  Χ: 'X', Ψ: '\\Psi', Ω: '\\Omega',
};

const SYMBOL_MAP: Record<string, string> = {
  '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '≈': '\\approx ', '≡': '\\equiv ',
  '∼': '\\sim ', '≃': '\\simeq ', '≅': '\\cong ', '∞': '\\infty ',
  '±': '\\pm ', '∓': '\\mp ', '×': '\\times ', '÷': '\\div ',
  '·': '\\cdot ', '•': '\\cdot ', '∗': '\\ast ', '∘': '\\circ ', '⋅': '\\cdot ',
  '→': '\\to ', '←': '\\leftarrow ', '↔': '\\leftrightarrow ',
  '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ',
  '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊆': '\\subseteq ',
  '⊃': '\\supset ', '⊇': '\\supseteq ', '∪': '\\cup ', '∩': '\\cap ',
  '∅': '\\emptyset ', '∀': '\\forall ', '∃': '\\exists ',
  '∂': '\\partial ', '∇': '\\nabla ', '√': '\\sqrt{}',
  '∫': '\\int ', '∑': '\\sum ', '∏': '\\prod ',
  '∠': '\\angle ', '⊥': '\\perp ', '∥': '\\parallel ',
  '°': '^{\\circ}', '′': "'", '″': "''", '…': '\\ldots ', '⋯': '\\cdots ',
  'ℝ': '\\mathbb{R}', 'ℕ': '\\mathbb{N}', 'ℤ': '\\mathbb{Z}', 'ℚ': '\\mathbb{Q}', 'ℂ': '\\mathbb{C}',
  'ℓ': '\\ell ', 'ℏ': '\\hbar ',
  '〈': '\\langle ', '〉': '\\rangle ',
  '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ',
  '∣': '\\mid ',
};

const ACCENT_MAP: Record<string, string> = {
  '\u0302': '\\hat', '\u0303': '\\tilde', '\u0304': '\\bar', '\u0307': '\\dot',
  '\u0308': '\\ddot', '\u20d7': '\\vec', '\u0305': '\\overline',
  'ˆ': '\\hat', '˜': '\\tilde', '¯': '\\bar', '˙': '\\dot', '¨': '\\ddot',
  '→': '\\vec', '^': '\\hat', '~': '\\tilde', '‾': '\\bar',
};

const DELIM_MAP: Record<string, string> = {
  '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}',
  '|': '|', '‖': '\\|', '〈': '\\langle', '〉': '\\rangle',
  '〈': '\\langle', '〉': '\\rangle', '⌊': '\\lfloor', '⌋': '\\rfloor',
  '⌈': '\\lceil', '⌉': '\\rceil', '⟦': '\\llbracket', '⟧': '\\rrbracket',
};

const FUNC_MAP: Record<string, string> = {
  sin: '\\sin', cos: '\\cos', tan: '\\tan', cot: '\\cot', sec: '\\sec', csc: '\\csc',
  log: '\\log', ln: '\\ln', lg: '\\lg', exp: '\\exp', lim: '\\lim',
  max: '\\max', min: '\\min', sup: '\\sup', inf: '\\inf', det: '\\det', gcd: '\\gcd',
  arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan',
  sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh',
};

function localName(nodeName: string | null | undefined): string {
  if (!nodeName) return '';
  const idx = nodeName.indexOf(':');
  return idx >= 0 ? nodeName.slice(idx + 1) : nodeName;
}

function childElementsByLocal(parent: Node | null, tag: string): Element[] {
  if (!parent) return [];
  return Array.from(parent.childNodes).filter(
    (n): n is Element => n.nodeType === 1 && localName(n.nodeName) === tag
  );
}

function firstChildByLocal(parent: Node | null, tag: string): Element | null {
  return childElementsByLocal(parent, tag)[0] || null;
}

function getMathAttr(el: Element | null, name: string): string {
  if (!el || !el.getAttribute) return '';
  return (
    el.getAttribute(name) ||
    el.getAttribute('m:' + name) ||
    el.getAttributeNS?.(NS.m, name) ||
    ''
  );
}

function textOf(el: Node | null): string {
  return el ? (el.textContent || '').replace(/\u00a0/g, ' ') : '';
}

function escapeMathChar(ch: string): string {
  if (GREEK_MAP[ch]) return GREEK_MAP[ch] + ' ';
  if (SYMBOL_MAP[ch]) return SYMBOL_MAP[ch];
  if (ch === '&') return '\\&';
  if (ch === '%') return '\\%';
  if (ch === '#') return '\\#';
  if (ch === '_') return '\\_';
  if (ch === '{') return '\\{';
  if (ch === '}') return '\\}';
  if (ch === '$') return '\\$';
  return ch;
}

function formatMathRunText(raw: string, style: string): string {
  let out = '';
  for (const ch of raw) out += escapeMathChar(ch);
  out = out.replace(/\s+/g, ' ');
  if ((style === 'p' || style === 'bi') && /^[A-Za-z0-9.,;:!?'\s\-]+$/.test(raw) && raw.trim()) {
    return `\\text{${raw.replace(/[{}]/g, '')}}`;
  }
  if (style === 'b') {
    const trimmed = out.trim();
    if (/^[A-Za-z]$/.test(trimmed)) return `\\mathbf{${trimmed}}`;
  }
  return out;
}

function wrapBase(expr: string): string {
  const s = (expr || '').trim();
  if (!s) return '{}';
  if (/^[A-Za-z0-9]$/.test(s)) return s;
  if (/^\\[a-zA-Z]+$/.test(s)) return s + ' ';
  return `{${s}}`;
}

function ommlNodeToLatex(el: Element | null): string {
  if (!el || el.nodeType !== 1) return '';
  const tag = localName(el.nodeName);

  switch (tag) {
    case 'oMath':
    case 'oMathPara':
    case 'e':
    case 'den':
    case 'num':
    case 'sub':
    case 'sup':
    case 'fName':
    case 'deg':
    case 'lim':
    case 'arg':
      return ommlChildrenToLatex(el);
    case 'r': {
      const tEl = firstChildByLocal(el, 't');
      const sty = getMathAttr(firstChildByLocal(firstChildByLocal(el, 'rPr'), 'sty'), 'val') || '';
      return formatMathRunText(textOf(tEl || el), sty);
    }
    case 't':
      return formatMathRunText(textOf(el), '');
    case 'f': {
      const fType = (getMathAttr(firstChildByLocal(firstChildByLocal(el, 'fPr'), 'type'), 'val') || 'bar').toLowerCase();
      const num = ommlNodeToLatex(firstChildByLocal(el, 'num')).trim();
      const den = ommlNodeToLatex(firstChildByLocal(el, 'den')).trim();
      if (fType === 'skw' || fType === 'lin') return `{${num}}/{${den}}`;
      if (fType === 'nobar') return `{{${num}} \\choose {${den}}}`;
      return `\\frac{${num}}{${den}}`;
    }
    case 'rad': {
      const degEl = firstChildByLocal(el, 'deg');
      const degHide = getMathAttr(firstChildByLocal(firstChildByLocal(el, 'radPr'), 'degHide'), 'val');
      const base = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const deg = degEl && degHide !== '1' && degHide !== 'on' ? ommlNodeToLatex(degEl).trim() : '';
      return deg ? `\\sqrt[${deg}]{${base}}` : `\\sqrt{${base}}`;
    }
    case 'sSup': {
      const base = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const sup = ommlNodeToLatex(firstChildByLocal(el, 'sup')).trim();
      if (/^'+$|^′+$/.test(sup)) {
        const cnt = (sup.match(/'|′/g) || []).length || 1;
        return `${wrapBase(base)}${"'".repeat(cnt)}`;
      }
      return `${wrapBase(base)}^{${sup}}`;
    }
    case 'sSub': {
      const base = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const sub = ommlNodeToLatex(firstChildByLocal(el, 'sub')).trim();
      return `${wrapBase(base)}_{${sub}}`;
    }
    case 'sSubSup': {
      const base = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const sub = ommlNodeToLatex(firstChildByLocal(el, 'sub')).trim();
      const sup = ommlNodeToLatex(firstChildByLocal(el, 'sup')).trim();
      if (/^'+$|^′+$/.test(sup)) {
        const cnt = (sup.match(/'|′/g) || []).length || 1;
        return `${wrapBase(base)}_{${sub}}${"'".repeat(cnt)}`;
      }
      return `${wrapBase(base)}_{${sub}}^{${sup}}`;
    }
    case 'sPre': {
      const base = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const sub = ommlNodeToLatex(firstChildByLocal(el, 'sub')).trim();
      const sup = ommlNodeToLatex(firstChildByLocal(el, 'sup')).trim();
      let pre = '';
      if (sub) pre += `_{${sub}}`;
      if (sup) pre += `^{${sup}}`;
      return `{}${pre}${wrapBase(base)}`;
    }
    case 'nary': {
      const pr = firstChildByLocal(el, 'naryPr');
      const chr = getMathAttr(firstChildByLocal(pr, 'chr'), 'val') || '∫';
      const subHide = getMathAttr(firstChildByLocal(pr, 'subHide'), 'val');
      const supHide = getMathAttr(firstChildByLocal(pr, 'supHide'), 'val');
      const sub = subHide === '1' || subHide === 'on' ? '' : ommlNodeToLatex(firstChildByLocal(el, 'sub')).trim();
      const sup = supHide === '1' || supHide === 'on' ? '' : ommlNodeToLatex(firstChildByLocal(el, 'sup')).trim();
      const body = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const naryMap: Record<string, string> = {
        '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint',
        '∑': '\\sum', '∏': '\\prod', '⋃': '\\bigcup', '⋂': '\\bigcap',
        '⋁': '\\bigvee', '⋀': '\\bigwedge', '⊕': '\\bigoplus', '⊗': '\\bigotimes',
      };
      let op = naryMap[chr] || `\\operatorname*{${escapeMathChar(chr).trim()}}`;
      if (sub) op += `_{${sub}}`;
      if (sup) op += `^{${sup}}`;
      return `${op} ${body}`;
    }
    case 'd': {
      const dPr = firstChildByLocal(el, 'dPr');
      const begRaw = getMathAttr(firstChildByLocal(dPr, 'begChr'), 'val');
      const endRaw = getMathAttr(firstChildByLocal(dPr, 'endChr'), 'val');
      const sepRaw = getMathAttr(firstChildByLocal(dPr, 'sepChr'), 'val') || ',';
      // In OMML, omitted begChr/endChr defaults to '(' and ')', while explicit val="" means invisible delimiter '.'
      const begEl = firstChildByLocal(dPr, 'begChr');
      const endEl = firstChildByLocal(dPr, 'endChr');
      const begCh = begEl ? (begRaw === '' ? '.' : DELIM_MAP[begRaw] ?? begRaw) : '(';
      const endCh = endEl ? (endRaw === '' ? '.' : DELIM_MAP[endRaw] ?? endRaw) : ')';
      const parts = childElementsByLocal(el, 'e')
        .map(c => ommlNodeToLatex(c).trim())
        .join(` ${sepRaw === '&' ? '\\&' : sepRaw} `);
      return `\\left${begCh}${parts}\\right${endCh}`;
    }
    case 'acc': {
      const chr = getMathAttr(firstChildByLocal(firstChildByLocal(el, 'accPr'), 'chr'), 'val') || '\u0302';
      const body = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      return `${ACCENT_MAP[chr] || '\\hat'}{${body}}`;
    }
    case 'bar': {
      const pos = getMathAttr(firstChildByLocal(firstChildByLocal(el, 'barPr'), 'pos'), 'val');
      const body = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      return pos === 'bot' ? `\\underline{${body}}` : `\\overline{${body}}`;
    }
    case 'box':
    case 'borderBox':
      return ommlNodeToLatex(firstChildByLocal(el, 'e'));
    case 'groupChr': {
      const pr = firstChildByLocal(el, 'groupChrPr');
      const chr = getMathAttr(firstChildByLocal(pr, 'chr'), 'val') || '⏟';
      const pos = getMathAttr(firstChildByLocal(pr, 'pos'), 'val');
      const body = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      return chr.includes('⏟') || pos === 'bot' ? `\\underbrace{${body}}` : `\\overbrace{${body}}`;
    }
    case 'func': {
      const nameRaw = ommlNodeToLatex(firstChildByLocal(el, 'fName')).trim();
      const arg = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const key = nameRaw.replace(/\\/g, '').replace(/\s+/g, '');
      const fn = FUNC_MAP[key] || `\\operatorname{${key}}`;
      return `${fn}\\left(${arg}\\right)`;
    }
    case 'limLow': {
      const base = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const lim = ommlNodeToLatex(firstChildByLocal(el, 'lim')).trim();
      return `${wrapBase(base)}_{${lim}}`;
    }
    case 'limUpp': {
      const base = ommlNodeToLatex(firstChildByLocal(el, 'e')).trim();
      const lim = ommlNodeToLatex(firstChildByLocal(el, 'lim')).trim();
      return `${wrapBase(base)}^{${lim}}`;
    }
    case 'm': {
      const rows = childElementsByLocal(el, 'mr').map(mr =>
        childElementsByLocal(mr, 'e')
          .map(cell => ommlNodeToLatex(cell).trim())
          .join(' & ')
      );
      return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
    }
    case 'eqArr': {
      const rows = childElementsByLocal(el, 'e').map(row => ommlNodeToLatex(row).trim());
      return `\\begin{aligned}${rows.join(' \\\\ ')}\\end{aligned}`;
    }
    case 'phant':
      return ommlNodeToLatex(firstChildByLocal(el, 'e'));
    case 'argSz':
    case 'ctrlPr':
    case 'rPr':
    case 'fPr':
    case 'radPr':
    case 'naryPr':
    case 'dPr':
    case 'accPr':
    case 'barPr':
    case 'sSubPr':
    case 'sSupPr':
    case 'sSubSupPr':
    case 'funcPr':
    case 'mPr':
    case 'mr':
      return '';
    default:
      return el.childNodes && el.childNodes.length ? ommlChildrenToLatex(el) : '';
  }
}

function ommlChildrenToLatex(el: Element): string {
  let out = '';
  Array.from(el.childNodes || []).forEach(child => {
    if (child.nodeType === 3) {
      out += formatMathRunText(child.textContent || '', '');
    } else if (child.nodeType === 1) {
      out += ommlNodeToLatex(child as Element);
    }
  });
  return out;
}

function wrapOmmlLatex(el: Element, isBlock: boolean): string {
  let latex = ommlNodeToLatex(el).trim();
  latex = latex
    .replace(/\s+/g, ' ')
    .replace(/\s*([{},_^])\s*/g, '$1')
    .replace(/\{\s+/g, '{')
    .replace(/\s+\}/g, '}')
    .replace(/\s*\\\\\s*/g, ' \\\\ ')
    .replace(/\s*&\s*/g, ' & ')
    .replace(/\s*([=+\-±])\s*/g, '$1')
    .replace(/(\d)\s+(?=[A-Za-z\\])/g, '$1')
    .replace(/([A-Za-z])\s+(?=\d)/g, '$1')
    .replace(/\s+dx\b/g, '\\,dx')
    .replace(/′/g, "'")
    .replace(/'\s+\(/g, "'(")
    .replace(/([A-Za-z0-9}])\s+\(/g, '$1(')
    .trim();

  if (!latex) return '';
  return isBlock ? `$$${latex}$$` : `$${latex}$`;
}

// ── Word XML Relationship & Attribute Helpers ─────────────────────────────────

function getRelIdAttr(el: Element): string | null {
  if (!el.attributes) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (localName(a.name) === 'id' && /(^r:|relationships)/i.test(a.name + (a.namespaceURI || ''))) {
      return a.value;
    }
  }
  return el.getAttribute?.('r:id') || el.getAttributeNS?.(NS.r, 'id') || null;
}

function getEmbedAttr(el: Element): string | null {
  if (!el || !el.attributes) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (localName(a.name) === 'embed') return a.value;
  }
  return el.getAttribute?.('r:embed') || el.getAttributeNS?.(NS.r, 'embed') || null;
}

function findBlipEmbedId(el: Element): string | null {
  if (!el) return null;
  const all = el.getElementsByTagName ? el.getElementsByTagName('*') : [];
  for (let i = 0; i < all.length; i++) {
    if (localName(all[i].nodeName) === 'blip') {
      const id = getEmbedAttr(all[i]);
      if (id) return id;
    }
  }
  return null;
}

function isRedHighlightColor(val: string | null): boolean {
  if (!val) return false;
  const v = val.toLowerCase().trim();
  if (v === 'red' || v === 'darkred') return true;
  if (/^[0-9a-f]{6}$/.test(v)) {
    const r = parseInt(v.slice(0, 2), 16);
    const g = parseInt(v.slice(2, 4), 16);
    const b = parseInt(v.slice(4, 6), 16);
    return r >= 170 && g <= 80 && b <= 80;
  }
  return false;
}

// Control-character markers for underlined/red runs (matches json.lop12.com)
const MARK_START = '\u0001';
const MARK_END = '\u0002';
const MARK_RE = /[\u0001\u0002]/g;

function stripMarks(s: string): string {
  return (s || '').replace(MARK_RE, '');
}

/**
 * Parses a Word `.docx` file into annotated text (with OMML & MathType decoded to LaTeX,
 * underlined/red runs marked with \u0001...\u0002, tables as HTML, and images as [[DOCX_IMG_k]] tokens).
 */
export async function parseDocxExamFile(file: File): Promise<DocxParseResult> {
  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  const docXmlStr = await zip.file('word/document.xml')?.async('string');
  if (!docXmlStr) {
    throw new Error(
      'Tệp không phải định dạng Word .docx hợp lệ (thiếu word/document.xml). Nếu là file .doc cũ (Word 97-2003), vui lòng lưu lại dưới dạng .docx.'
    );
  }

  // 1. Parse relationships (rId -> target)
  const relMap: Record<string, string> = {};
  const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('string');
  if (relsXml) {
    const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
    const relEls = relsDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < relEls.length; i++) {
      const id = relEls[i].getAttribute('Id');
      const target = relEls[i].getAttribute('Target');
      if (id && target) {
        relMap[id] = target.replace(/^\//, '');
      }
    }
  }

  // 2. Pre-decode all embedded MathType OLE objects (oleObject*.bin -> LaTeX)
  const oleLatexMap: Record<string, string> = {};
  for (const [rId, target] of Object.entries(relMap)) {
    if (!/oleObject.*\.bin$/i.test(target)) continue;
    const zipPath = target.startsWith('word/') ? target : `word/${target.replace(/^\.\.\//, '')}`;
    const entry = zip.file(zipPath) || zip.file(`word/${target}`);
    if (!entry) continue;
    try {
      const bytes = await entry.async('uint8array');
      const latex = convertMathTypeOleToLatex(bytes);
      if (latex) oleLatexMap[rId] = latex;
    } catch {
      // ignore undecodable OLE
    }
  }

  // 3. Walk document.xml body recursively
  const xmlDoc = new DOMParser().parseFromString(docXmlStr, 'application/xml');
  if (xmlDoc.querySelector('parsererror')) {
    throw new Error('Lỗi đọc cấu trúc XML trong file Word (word/document.xml).');
  }

  const stats: DocxParseStats = {
    omml: 0,
    ole: 0,
    alt: 0,
    image: 0,
    mathtype: 0,
    embeddings: Object.keys(zip.files).filter(k => /embeddings\/oleObject.*\.bin$/i.test(k)).length,
  };

  const imageRIds: string[] = [];

  const walkNode = (node: Node | null): string => {
    if (!node) return '';
    if (node.nodeType === 3) {
      return (node.textContent || '').replace(/\u00a0/g, ' ');
    }
    if (node.nodeType !== 1) return '';

    const el = node as Element;
    const tag = localName(el.nodeName);

    // Avoid duplicating content inside <mc:AlternateContent>
    if (tag === 'AlternateContent') {
      const choice = firstChildByLocal(el, 'Choice');
      const fallback = firstChildByLocal(el, 'Fallback');
      const choiceOut = choice ? walkNode(choice) : '';
      return choiceOut.trim() ? choiceOut : (fallback ? walkNode(fallback) : '');
    }

    // Word Office Math (<m:oMath> / <m:oMathPara>)
    if (tag === 'oMath' || tag === 'oMathPara') {
      stats.omml += 1;
      const latex = wrapOmmlLatex(el, tag === 'oMathPara');
      return latex ? ` ${latex} ` : '';
    }

    // MathType OLEObject
    if (tag === 'OLEObject') {
      const rId = getRelIdAttr(el);
      if (rId && oleLatexMap[rId]) {
        stats.mathtype += 1;
        return ` $${oleLatexMap[rId]}$ `;
      }
      stats.ole += 1;
      return ' ⟦MathType⟧ ';
    }

    // <w:object> wrapper (contains <o:OLEObject> + VML preview)
    if (tag === 'object') {
      const all = el.getElementsByTagName ? el.getElementsByTagName('*') : [];
      for (let i = 0; i < all.length; i++) {
        if (localName(all[i].nodeName) === 'OLEObject') {
          return walkNode(all[i]);
        }
      }
      stats.ole += 1;
      return ' ⟦MathType⟧ ';
    }

    // <w:drawing> (embedded image or alt-text math)
    if (tag === 'drawing') {
      const descr =
        el.getAttribute?.('descr') ||
        el.querySelector?.('[descr]')?.getAttribute('descr') ||
        '';
      if (descr && /[=\\^_{}]/.test(descr)) {
        stats.alt += 1;
        return ` $${descr}$ `;
      }
      stats.image += 1;
      const embedId = findBlipEmbedId(el);
      if (embedId) {
        const idx = imageRIds.length;
        imageRIds.push(embedId);
        return ` [[DOCX_IMG_${idx + 1}]] `;
      }
      return ' ⟦hình⟧ ';
    }

    // <w:pict> (legacy VML image not inside <w:object>)
    if (tag === 'pict') {
      const all = el.getElementsByTagName ? el.getElementsByTagName('*') : [];
      for (let i = 0; i < all.length; i++) {
        if (localName(all[i].nodeName) === 'imagedata') {
          const rId = getRelIdAttr(all[i]);
          if (rId) {
            stats.image += 1;
            const idx = imageRIds.length;
            imageRIds.push(rId);
            return ` [[DOCX_IMG_${idx + 1}]] `;
          }
        }
      }
      return '';
    }

    if (tag === 'br' || tag === 'cr') return '\n';
    if (tag === 'tab') return '\t';

    // Text run <w:r>: detect underline OR red highlight for answer key marking
    if (tag === 'r') {
      let isMarked = false;
      for (let i = 0; i < el.childNodes.length; i++) {
        const child = el.childNodes[i];
        if (child.nodeType === 1 && localName(child.nodeName) === 'rPr') {
          for (let j = 0; j < child.childNodes.length; j++) {
            const prop = child.childNodes[j] as Element;
            if (prop.nodeType !== 1) continue;
            const pName = localName(prop.nodeName);
            if (pName === 'u') {
              const uVal =
                prop.getAttribute?.('w:val') ||
                prop.getAttributeNS?.(NS.w, 'val') ||
                prop.getAttribute?.('val') ||
                '';
              if (uVal && uVal !== 'none') isMarked = true;
            } else if (pName === 'color') {
              const cVal =
                prop.getAttribute?.('w:val') ||
                prop.getAttributeNS?.(NS.w, 'val') ||
                prop.getAttribute?.('val') ||
                '';
              if (isRedHighlightColor(cVal)) isMarked = true;
            } else if (pName === 'highlight') {
              const hVal =
                prop.getAttribute?.('w:val') ||
                prop.getAttributeNS?.(NS.w, 'val') ||
                prop.getAttribute?.('val') ||
                '';
              if (hVal && hVal !== 'none') isMarked = true;
            }
          }
        }
      }
      let runOut = '';
      Array.from(el.childNodes).forEach(c => {
        runOut += walkNode(c);
      });
      return isMarked && runOut.trim() ? `${MARK_START}${runOut}${MARK_END}` : runOut;
    }

    // Paragraph <w:p>
    if (tag === 'p') {
      let pOut = '';
      Array.from(el.childNodes).forEach(c => {
        pOut += walkNode(c);
      });
      return pOut.replace(/[ \t]+\n/g, '\n').trimEnd() + '\n';
    }

    // Table <w:tbl> -> HTML table (matches json.lop12.com)
    if (tag === 'tbl') {
      const rows: string[] = [];
      Array.from(el.childNodes).forEach(c => {
        if (c.nodeType === 1 && localName(c.nodeName) === 'tr') {
          rows.push(walkNode(c));
        }
      });
      return `<table border="1" cellspacing="0" cellpadding="4" style="border-collapse: collapse;">${rows.join('')}</table>\n`;
    }

    if (tag === 'tr') {
      const cells: string[] = [];
      Array.from(el.childNodes).forEach(c => {
        if (c.nodeType === 1 && localName(c.nodeName) === 'tc') {
          const cellHtml = walkNode(c).replace(/\n+/g, ' ').trim();
          cells.push(`<td style="border: 1px solid #000; padding: 4px;">${cellHtml}</td>`);
        }
      });
      return `<tr>${cells.join('')}</tr>`;
    }

    // Skip non-content metadata nodes
    if (tag === 'pPr' || tag === 'rPr' || tag === 'tblPr' || tag === 'tblGrid' || tag === 'sectPr' || tag === 'bookmarkStart' || tag === 'bookmarkEnd') {
      return '';
    }

    let out = '';
    Array.from(el.childNodes || []).forEach(c => {
      out += walkNode(c);
    });
    return out;
  };

  const bodyEl =
    xmlDoc.getElementsByTagNameNS(NS.w, 'body')[0] ||
    xmlDoc.getElementsByTagName('w:body')[0] ||
    xmlDoc.documentElement;

  let text = walkNode(bodyEl);
  text = text
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // 4. Extract actual image blobs for every recorded image rId
  const images: DocxExtractedImage[] = [];
  for (let i = 0; i < imageRIds.length; i++) {
    const rId = imageRIds[i];
    const token = `[[DOCX_IMG_${i + 1}]]`;
    const rawTarget = relMap[rId];
    if (!rawTarget) continue;
    const zipPath = rawTarget.startsWith('word/')
      ? rawTarget
      : `word/${rawTarget.replace(/^\.\.\//, '')}`;
    const imgEntry = zip.file(zipPath) || zip.file(`word/${rawTarget}`);
    if (!imgEntry) continue;

    const ext = (zipPath.split('.').pop() || 'png').toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'image/png';
    const blobData = await imgEntry.async('blob');
    const typedBlob = new Blob([blobData], { type: mime });
    images.push({
      token,
      filename: zipPath.split('/').pop() || `hinh-${i + 1}.${ext}`,
      mimeType: mime,
      blob: typedBlob,
      previewUrl: URL.createObjectURL(typedBlob),
    });
  }

  const warnings: string[] = [];
  if (stats.ole > 0) {
    warnings.push(
      `Đã giải mã ${stats.mathtype}/${stats.mathtype + stats.ole} công thức MathType OLE sang LaTeX. Còn ${stats.ole} đối tượng không đọc được nhị phân (đánh dấu ⟦MathType⟧).`
    );
  }

  return {
    annotatedText: text,
    images,
    oleOrWmfCount: stats.mathtype + stats.ole,
    decodedMathTypeCount: stats.mathtype,
    ommlCount: stats.omml,
    stats,
    warnings,
  };
}

// ============================================================================
// VIETNAMESE & ENGLISH EXAM STRUCTURE PARSER (Word Text -> Exam JSON)
// Ported & enhanced from https://json.lop12.com/
// ============================================================================

const RE_PAGE = /Trang\s+\d+\s*\/\s*\d+/i;
const RE_END = /THE\s+END|HẾT|----------/i;
const RE_INSTR = /^(Read the following|Mark the letter|Read the passage|Read the advertisement)/i;
const RE_Q_START = /^(?:Question|Câu|Cau|Bài)\s*(\d+)\s*[\.\:\)]\s*(.*)$/i;
const RE_OPT_SINGLE = /^\s*([A-Da-d])[\.\)]\s*(.+?)\s*$/i;
const RE_EXPLICIT_ANS = /^(?:Đáp\s*án|Dap\s*an|Answer|Correct)\s*[:：]\s*([A-Da-d](?:\s*[,;/]\s*[A-Da-d])*)\s*$/i;
const RE_EXPL_HEADER = /^(?:L[ờo]i\s*gi[ảa]i|Loi\s*giai|Hướng\s*dẫn\s*giải|Giải\s*chi\s*tiết|Solution|Gi[ảa]i|HDG)\s*[:\.]?\s*(.*)$/i;
const RE_SA_ANS = /^\s*(?:Đáp\s*số|Dap\s*so|Trả\s*lời|Tra\s*loi|Đáp\s*án|Dap\s*an|Answer|KQ|Kết\s*quả)\s*[:\.=]\s*(.+?)\.?\s*$/i;

function collapseSpaces(s: string): string {
  return (s || '').replace(/[ \t]+/g, ' ').trim();
}

function cleanOptionText(s: string): string {
  return collapseSpaces(s)
    .replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '')
    .replace(/\s{2,}/g, ' ');
}

/**
 * Detects marked (underlined / red) option letters on a line (e.g. \u0001A.\u0002 or A. \u0001answer\u0002).
 */
function detectMarkedOptionLetters(line: string): Set<string> {
  const marked = new Set<string>();
  if (!line || line.indexOf(MARK_START) === -1) return marked;

  const rx = /(^|[\s\u0001\u0002])([A-Da-d])[\u0001\u0002]*[\.\)]/gi;
  const hits: Array<{ letter: string; matchStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = rx.exec(line)) !== null) {
    hits.push({ letter: m[2].toUpperCase(), matchStart: m.index });
  }
  for (let i = 0; i < hits.length; i++) {
    const start = hits[i].matchStart;
    const end = i + 1 < hits.length ? hits[i + 1].matchStart : line.length;
    if (line.slice(start, end).indexOf(MARK_START) !== -1) {
      marked.add(hits[i].letter);
    }
  }
  return marked;
}

/**
 * Extracts MSQ true letters from explanation text (e.g., "a) đúng", "c) Đúng").
 */
function detectMsqFromExplanation(expl: string): Set<string> {
  const out = new Set<string>();
  if (!expl) return out;
  const rx = /([A-Da-d])\s*[.)]\s*(?:đúng|Đ\b)/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(expl)) !== null) {
    out.add(m[1].toUpperCase());
  }
  return out;
}

/**
 * Splits a line containing 2+ options (e.g. "A. 1   B. 2   C. 3   D. 4" or "A.$x=1$ B.$x=2$").
 */
function splitInlineOptions(line: string): { stem: string; options: Record<string, string> } | null {
  const t = line || '';
  const hits: Array<{ letter: string; start: number; contentStart: number }> = [];
  const rx = /(^|[\s])([A-Da-d])[\.\)](?:\s+|(?=\$))/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(t)) !== null) {
    const start = m.index + m[1].length;
    hits.push({
      letter: m[2].toUpperCase(),
      start,
      contentStart: m.index + m[0].length,
    });
  }
  if (hits.length < 2) return null;

  const seen = new Set<string>();
  const uniq: typeof hits = [];
  for (const h of hits) {
    if (!seen.has(h.letter)) {
      seen.add(h.letter);
      uniq.push(h);
    }
  }
  if (uniq.length < 2) return null;

  const options: Record<string, string> = {};
  let stem = t.slice(0, uniq[0].start).trim();
  stem = stem.replace(/[\s:–\-]+$/, '').trim();
  for (let i = 0; i < uniq.length; i++) {
    const end = i + 1 < uniq.length ? uniq[i + 1].start : t.length;
    options[uniq[i].letter] = cleanOptionText(t.slice(uniq[i].contentStart, end));
  }
  return { stem, options };
}

function isBoilerplateLine(line: string): boolean {
  const t = stripMarks(line).trim();
  return Boolean(
    !t ||
    RE_PAGE.test(t) ||
    (RE_END.test(t) && t.length < 80) ||
    /^Mã đề/i.test(t) ||
    /^PHẦN\s+(?:[IVX]+|\d+)\b/i.test(t) ||
    /^Trắc nghiệm\b/i.test(t) ||
    /^Thí sinh trả lời/i.test(t) ||
    /^Thí sinh không/i.test(t) ||
    /^Giám thị không/i.test(t) ||
    /^\(\s*Adapted from/i.test(t) ||
    /^KỲ THI/i.test(t) ||
    /^Môn thi:/i.test(t) ||
    /^Thời gian làm bài/i.test(t) ||
    /^Nếu có bất kỳ/i.test(t)
  );
}

function detectExamTitle(lines: string[], fileName: string): string {
  const cleanLines = lines.map(l => stripMarks(l));
  const subjLine = cleanLines.find(l => /Môn thi:/i.test(l));
  const codeLine = cleanLines.find(l => /Mã đề/i.test(l));
  const examLine = cleanLines.find(l => /KỲ THI|ĐỀ THI/i.test(l));
  const parts: string[] = [];
  if (examLine) parts.push(collapseSpaces(examLine));
  if (subjLine) {
    const m = subjLine.match(/Môn thi:\s*([^(]+)/i);
    parts.push(m ? `Môn ${collapseSpaces(m[1])}` : collapseSpaces(subjLine));
  }
  if (codeLine) {
    const m = codeLine.match(/Mã đề[^:]*:\s*(\S+)/i);
    if (m) parts.push(`Mã đề ${m[1]}`);
  }
  if (parts.length > 0) return parts.join(' - ').slice(0, 140);
  return (fileName || '').replace(/\.docx$/i, '') || 'Đề thi';
}

function parseAnswerKeyTables(fullText: string): {
  mcqAnswers: Map<number, string>;
  msqAnswers: Map<number, string>;
  saAnswers: Map<number, string>;
} {
  const mcqAnswers = new Map<number, string>();
  const msqAnswers = new Map<number, string>();
  const saAnswers = new Map<number, string>();

  const keyMatch = fullText.match(
    /(?:^|\n)(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s+THAM\s+KHẢO|ĐÁP\s+ÁN\s+CHI\s+TIẾT|ĐÁP\s+ÁN\s*[:.]?\s*\n)([\s\S]+)$/i
  );
  if (!keyMatch) return { mcqAnswers, msqAnswers, saAnswers };

  const keyBlock = stripMarks(keyMatch[1]).replace(/<[^>]+>/g, ' | ');

  // Pattern 1: "1.A  2.C  3.D" or "Câu 1: A"
  const pairRegex = /(?:Câu\s*)?(\d{1,2})\s*[.:)\-]\s*([ABCD])(?![a-zA-Z0-9])/g;
  let m: RegExpExecArray | null;
  while ((m = pairRegex.exec(keyBlock)) !== null) {
    const qNum = parseInt(m[1], 10);
    if (!mcqAnswers.has(qNum)) mcqAnswers.set(qNum, m[2].toUpperCase());
  }

  // Pattern 2: MSQ "Câu 1: a) Đ, b) S, c) Đ, d) S"
  const msqLineRegex =
    /(?:Câu\s*)?(\d{1,2})\s*[:.]?\s*a[).]\s*([ĐDS])[,;\s]+b[).]\s*([ĐDS])[,;\s]+c[).]\s*([ĐDS])[,;\s]+d[).]\s*([ĐDS])/gi;
  while ((m = msqLineRegex.exec(keyBlock)) !== null) {
    const qNum = parseInt(m[1], 10);
    const letters: string[] = [];
    ['A', 'B', 'C', 'D'].forEach((ltr, idx) => {
      const val = m![idx + 2].toUpperCase();
      if (val === 'Đ' || val === 'D') letters.push(ltr);
    });
    msqAnswers.set(qNum, letters.join(','));
  }

  return { mcqAnswers, msqAnswers, saAnswers };
}

function normalizeLettersList(raw: string): string {
  const letters = String(raw || '')
    .toUpperCase()
    .split(/[,;/\s]+/)
    .filter(x => /^[A-D]$/.test(x));
  return Array.from(new Set(letters)).sort().join(',');
}

/**
 * Converts a Word `.docx` file directly into structured Exam JSON using 100% pure client-side code:
 * - Text -> Text
 * - Word Equation (OMML) & MathType OLE (MTEF v5) -> LaTeX `$...$`
 * - Tables -> HTML `<table>`
 * - Images -> `[[DOCX_IMG_k]]` tokens paired with Blobs ready for Cloudinary upload
 * - No Gemini API key required!
 */
export async function convertDocxToExamDirectly(
  mainFile: File,
  answerFile?: File | null
): Promise<DocxDirectExamResult> {
  const parsedMain = await parseDocxExamFile(mainFile);
  let combinedAnswerText = parsedMain.annotatedText;

  if (answerFile) {
    const parsedAns = await parseDocxExamFile(answerFile);
    combinedAnswerText += `\n\nBẢNG ĐÁP ÁN\n${parsedAns.annotatedText}`;
  }

  const keyTables = parseAnswerKeyTables(combinedAnswerText);
  const imgByToken = new Map(parsedMain.images.map(img => [img.token, img]));

  // Strip trailing answer-key-only block from main text so it doesn't turn into fake questions
  const bodyText = parsedMain.annotatedText.replace(
    /\n(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s+THAM\s+KHẢO)[\s\S]*$/i,
    ''
  );

  const rawLines = bodyText
    .split('\n')
    .map(l => l.replace(/\u00a0/g, ' ').replace(/\s+$/g, ''));

  const detectedTitle = detectExamTitle(rawLines, mainFile.name);

  type SectionHint = 'mcq' | 'msq' | 'sa' | 'tl' | null;
  type ParsedBlock =
    | { kind: 'instr'; lines: string[] }
    | { kind: 'q'; num: number; sectionHint: SectionHint; head: string; lines: string[] };

  const blocks: ParsedBlock[] = [];
  let curQ: Extract<ParsedBlock, { kind: 'q' }> | null = null;
  let curInstr: Extract<ParsedBlock, { kind: 'instr' }> | null = null;
  let currentSection: SectionHint = null;

  const flushQ = () => {
    if (curQ) {
      blocks.push(curQ);
      curQ = null;
    }
  };
  const flushInstr = () => {
    if (curInstr && curInstr.lines.some(l => stripMarks(l).trim())) {
      blocks.push(curInstr);
    }
    curInstr = null;
  };

  for (const line of rawLines) {
    const cleanTrim = stripMarks(line).trim();

    // Update section hint before boilerplate filtering skips "PHẦN I / II / III / IV"
    if (/^PHẦN\s+(?:I|1)\b/i.test(cleanTrim) || /trắc\s+nghiệm\s+nhiều\s+phương\s+án/i.test(cleanTrim)) {
      currentSection = 'mcq';
      continue;
    }
    if (/^PHẦN\s+(?:II|2)\b/i.test(cleanTrim) || /trắc\s+nghiệm\s+đúng\s+sai/i.test(cleanTrim)) {
      currentSection = 'msq';
      continue;
    }
    if (/^PHẦN\s+(?:III|3)\b/i.test(cleanTrim) || /trả\s+lời\s+ngắn/i.test(cleanTrim)) {
      currentSection = 'sa';
      continue;
    }
    if (/^PHẦN\s+(?:IV|4)\b/i.test(cleanTrim) || /^(?:PHẦN\s+)?TỰ\s+LUẬN\b/i.test(cleanTrim)) {
      currentSection = 'tl';
      continue;
    }

    const qMatch = cleanTrim.match(RE_Q_START);
    if (isBoilerplateLine(line) && !qMatch) continue;

    if (qMatch) {
      flushInstr();
      flushQ();
      // Preserve marks on the remainder of the question header line
      const rawAfterPrefix = line.replace(
        /^\s*(?:[\u0001\u0002]*(?:Question|Câu|Cau|Bài)[\u0001\u0002]*\s*\d+[\u0001\u0002]*\s*[\.\:\)][\u0001\u0002]*\s*)/i,
        ''
      );
      curQ = {
        kind: 'q',
        num: parseInt(qMatch[1], 10),
        sectionHint: currentSection,
        head: rawAfterPrefix,
        lines: [],
      };
      if (rawAfterPrefix.trim()) curQ.lines.push(rawAfterPrefix);
      continue;
    }

    if (RE_INSTR.test(cleanTrim)) {
      flushQ();
      flushInstr();
      curInstr = { kind: 'instr', lines: [cleanTrim] };
      continue;
    }

    if (curQ) {
      curQ.lines.push(line);
    } else if (curInstr) {
      curInstr.lines.push(cleanTrim);
    } else if (cleanTrim) {
      curInstr = { kind: 'instr', lines: [cleanTrim] };
    }
  }
  flushInstr();
  flushQ();

  let activePassage = '';
  const questions: DocxParsedQuestion[] = [];
  const saWarnings: string[] = [];

  for (const blk of blocks) {
    if (blk.kind === 'instr') {
      activePassage = blk.lines.map(l => stripMarks(l).trim()).filter(Boolean).join('\n');
      continue;
    }

    // Separate body lines from explanation lines
    const rawBodyLines: string[] = [];
    const rawExplLines: string[] = [];
    let inExpl = false;

    for (const line of blk.lines) {
      const cleanTrim = stripMarks(line).trim();
      if (!inExpl) {
        const explMatch = cleanTrim.match(RE_EXPL_HEADER);
        if (explMatch) {
          inExpl = true;
          if (explMatch[1] && explMatch[1].trim()) {
            rawExplLines.push(explMatch[1].trim());
          }
          continue;
        }
      }
      if (inExpl) rawExplLines.push(line);
      else rawBodyLines.push(line);
    }

    // Detect explicit "Đáp án: A" line and underlined/red options
    const markedLetters = new Set<string>();
    let explicitAnswer = '';
    const cleanBodyLines: string[] = [];

    for (const line of rawBodyLines) {
      for (const ltr of detectMarkedOptionLetters(line)) {
        markedLetters.add(ltr);
      }
      const clean = stripMarks(line);
      const ansLineMatch = clean.trim().match(RE_EXPLICIT_ANS);
      if (ansLineMatch) {
        explicitAnswer = normalizeLettersList(ansLineMatch[1]);
      } else {
        cleanBodyLines.push(clean);
      }
    }

    const cleanExplLines = rawExplLines.map(l => stripMarks(l));
    const explanation = cleanExplLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

    // Extract short-answer (sa) from explanation or body
    let saFromExpl = '';
    for (const line of cleanExplLines) {
      const m = line.trim().match(RE_SA_ANS);
      if (m) {
        const val = m[1].trim();
        if (!/^[A-Da-d](\s*[,;/]\s*[A-Da-d])*$/i.test(val)) {
          saFromExpl = val;
          break;
        }
      }
    }

    // Parse options A-D / a-d from cleanBodyLines
    const opts: Record<'A' | 'B' | 'C' | 'D', string> = { A: '', B: '', C: '', D: '' };
    const stemLines: string[] = [];
    let seenOption = false;

    for (const line of cleanBodyLines) {
      const t = line.trim();
      if (!t) {
        if (!seenOption) stemLines.push('');
        continue;
      }

      const singleMatch = t.match(RE_OPT_SINGLE);
      const multiMatch = splitInlineOptions(t);

      if (singleMatch && (!multiMatch || Object.keys(multiMatch.options).length <= 1)) {
        seenOption = true;
        const key = singleMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
        opts[key] = cleanOptionText(singleMatch[2]);
        continue;
      }

      if (multiMatch && Object.keys(multiMatch.options).length >= 2) {
        seenOption = true;
        if (multiMatch.stem) stemLines.push(multiMatch.stem);
        for (const [k, v] of Object.entries(multiMatch.options)) {
          if (k === 'A' || k === 'B' || k === 'C' || k === 'D') {
            opts[k] = v;
          }
        }
        continue;
      }

      if (!seenOption) {
        stemLines.push(t);
      } else {
        const lastKey = (['D', 'C', 'B', 'A'] as const).find(k => opts[k]);
        if (lastKey && !/^[A-Da-d][\.\)]/i.test(t)) {
          opts[lastKey] = cleanOptionText(`${opts[lastKey]} ${t}`);
        } else {
          stemLines.push(t);
        }
      }
    }

    for (const k of ['A', 'B', 'C', 'D'] as const) {
      opts[k] = stripMarks(opts[k]).replace(/^\.\s*/, '').trim();
    }

    let stem = stripMarks(stemLines.join('\n').replace(/\n{3,}/g, '\n\n').trim());
    const hasOptions = Boolean(opts.A || opts.B || opts.C || opts.D);

    // Attach reading passage if applicable (e.g., English cloze/reading)
    let questionText = stem;
    if (activePassage) {
      const passageLooksRelevant =
        /\(\d+\)_{2,}|\(\d+\)______|blank|paragraph|passage|leaflet|advertisement|following/i.test(activePassage) ||
        /paragraph|closest in meaning|refers to|NOT agree|best title|summarises|inferred/i.test(stem) ||
        /\(\d+\)_{2,}|\(1\)|\(2\)/.test(activePassage);
      const stemLooksSub = /^[a-e]\./im.test(stem) || /Dear |Customer:|Assistant:/.test(stem);
      if (passageLooksRelevant || stemLooksSub || !stem) {
        questionText = stem ? `${activePassage}\n\n${stem}` : `${activePassage}\n\n(Question ${blk.num})`;
      }
    }
    if (!questionText) questionText = `Câu ${blk.num}`;

    // Determine question type & correct_option
    let qType: 'mcq' | 'msq' | 'sa' | 'tl' = 'mcq';
    let correctOption = '';
    const markedSorted = Array.from(markedLetters).sort().join(',');

    if (hasOptions) {
      let hasLowercaseMsq = false;
      for (const line of cleanBodyLines) {
        const t = line.trim();
        if (/^[a-d]\)/.test(t) || /\s[a-d]\)\s/.test(t)) {
          hasLowercaseMsq = true;
          break;
        }
      }
      qType = hasLowercaseMsq || blk.sectionHint === 'msq' ? 'msq' : 'mcq';

      if (markedSorted) {
        correctOption = markedSorted;
      } else if (explicitAnswer) {
        correctOption = explicitAnswer;
      } else if (qType === 'msq') {
        const fromExpl = detectMsqFromExplanation(explanation);
        if (fromExpl.size > 0) {
          correctOption = Array.from(fromExpl).sort().join(',');
        } else if (keyTables.msqAnswers.has(blk.num)) {
          correctOption = keyTables.msqAnswers.get(blk.num)!;
        }
      } else {
        // Check explanation for "Chọn A" / "Đáp án A"
        const chMatch = explanation.match(/(?:Chọn|Đáp\s+án)\s*[:.]?\s*([ABCD])\b/i);
        if (chMatch) {
          correctOption = chMatch[1].toUpperCase();
        } else if (keyTables.mcqAnswers.has(blk.num)) {
          correctOption = keyTables.mcqAnswers.get(blk.num)!;
        }
      }
    } else {
      // No A-D options -> sa or tl
      let saVal = saFromExpl;
      if (!saVal) {
        const inlineSa = (questionText + '\n' + explanation).match(
          /(?:Đáp\s+(?:án|số)|Trả\s+lời|KQ|Kết\s+quả)\s*[:=]\s*([-+]?\d+(?:[.,]\d+)?)/i
        );
        if (inlineSa) saVal = inlineSa[1].trim();
        else if (keyTables.saAnswers.has(blk.num)) saVal = keyTables.saAnswers.get(blk.num)!;
      }

      if (blk.sectionHint === 'tl') {
        qType = 'tl';
        correctOption = saVal;
      } else if (saVal || blk.sectionHint === 'sa') {
        qType = 'sa';
        correctOption = saVal;
      } else {
        qType = 'tl';
        correctOption = '';
      }
    }

    if (qType === 'sa' && correctOption) {
      const check = validateSaAnswerFormat(correctOption);
      if (!check.validSheetLength && check.warning) {
        saWarnings.push(`Câu #${blk.num}: ${check.warning}`);
      }
    }

    // Estimate difficulty (matches json.lop12.com)
    const qLen = questionText.length;
    const manyMath = (questionText.match(/\$/g) || []).length > 4;
    const longExpl = explanation.length > 100;
    const difficulty: 'easy' | 'medium' | 'hard' =
      manyMath || qLen > 300 || longExpl ? 'hard' : qLen < 100 && !manyMath ? 'easy' : 'medium';

    // Collect all inline image tokens referenced anywhere in this question
    const allFieldsText = [questionText, opts.A, opts.B, opts.C, opts.D, explanation].join('\n');
    const matchedTokens = Array.from(new Set(allFieldsText.match(/\[\[DOCX_IMG_\d+\]\]/g) || []));
    const inlineImages = matchedTokens
      .map(tok => imgByToken.get(tok))
      .filter((img): img is DocxExtractedImage => Boolean(img));

    const qObj: DocxParsedQuestion = {
      type: qType,
      question: questionText,
      correct_option: correctOption || '',
      explanation,
      difficulty_level: difficulty,
      is_dynamic: false,
      ...(qType === 'mcq' || qType === 'msq'
        ? {
            option_a: opts.A || '',
            option_b: opts.B || '',
            option_c: opts.C || '',
            option_d: opts.D || '',
          }
        : {}),
      ...(inlineImages.length > 0 ? { _inlineImages: inlineImages } : {}),
    };

    questions.push(qObj);
  }

  const warnings = [...parsedMain.warnings];
  if (questions.length === 0) {
    warnings.push(
      'Không tìm thấy cấu trúc "Câu 1.", "Câu 2." trong file Word. Hãy đảm bảo mỗi câu hỏi bắt đầu bằng "Câu 1.", "Question 1." hoặc "Bài 1.".'
    );
  }

  return {
    title: detectedTitle,
    questions,
    images: parsedMain.images,
    annotatedText: stripMarks(parsedMain.annotatedText),
    decodedMathTypeCount: parsedMain.decodedMathTypeCount,
    ommlCount: parsedMain.ommlCount,
    stats: parsedMain.stats,
    warnings,
    saWarnings,
  };
}
