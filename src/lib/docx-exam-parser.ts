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

export interface DocxParseResult {
  annotatedText: string;
  images: DocxExtractedImage[];
  oleOrWmfCount: number;
  decodedMathTypeCount: number;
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
  warnings: string[];
  saWarnings: string[];
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function localNameOf(node: Node): string {
  const el = node as Element;
  if (el.localName) return el.localName;
  return (el.nodeName || '').replace(/^.*:/, '');
}

function getAttrByLocalName(el: Element, local: string): string | null {
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const aLocal = attr.localName || attr.name.replace(/^.*:/, '');
    if (aLocal === local) return attr.value;
  }
  return null;
}

/**
 * Recursively converts Word Office Math Markup Language (<m:oMath>) nodes into LaTeX.
 */
function ommlNodeToLatex(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue || '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as Element;
  const tag = localNameOf(el);

  const childrenLatex = (parent: Element): string => {
    let out = '';
    for (let i = 0; i < parent.childNodes.length; i++) {
      out += ommlNodeToLatex(parent.childNodes[i]);
    }
    return out;
  };

  const findChild = (parent: Element, childLocal: string): Element | null => {
    for (let i = 0; i < parent.children.length; i++) {
      if (localNameOf(parent.children[i]) === childLocal) {
        return parent.children[i];
      }
    }
    return null;
  };

  switch (tag) {
    case 'oMathPara':
    case 'oMath':
    case 'e':
    case 'num':
    case 'den':
    case 'sub':
    case 'sup':
    case 'deg':
    case 'lim':
      return childrenLatex(el);
    case 'r':
    case 't':
      return el.textContent || '';
    case 'f': {
      const num = findChild(el, 'num');
      const den = findChild(el, 'den');
      return `\\frac{${num ? childrenLatex(num) : ''}}{${den ? childrenLatex(den) : ''}}`;
    }
    case 'rad': {
      const deg = findChild(el, 'deg');
      const base = findChild(el, 'e');
      const degStr = deg ? childrenLatex(deg).trim() : '';
      const baseStr = base ? childrenLatex(base) : '';
      return degStr ? `\\sqrt[${degStr}]{${baseStr}}` : `\\sqrt{${baseStr}}`;
    }
    case 'sSup': {
      const base = findChild(el, 'e');
      const sup = findChild(el, 'sup');
      return `${base ? childrenLatex(base) : ''}^{${sup ? childrenLatex(sup) : ''}}`;
    }
    case 'sSub': {
      const base = findChild(el, 'e');
      const sub = findChild(el, 'sub');
      return `${base ? childrenLatex(base) : ''}_{${sub ? childrenLatex(sub) : ''}}`;
    }
    case 'sSubSup': {
      const base = findChild(el, 'e');
      const sub = findChild(el, 'sub');
      const sup = findChild(el, 'sup');
      return `${base ? childrenLatex(base) : ''}_{${sub ? childrenLatex(sub) : ''}}^{${sup ? childrenLatex(sup) : ''}}`;
    }
    case 'nary': {
      const naryPr = findChild(el, 'naryPr');
      const chrEl = naryPr ? findChild(naryPr, 'chr') : null;
      const chrVal = (chrEl && getAttrByLocalName(chrEl, 'val')) || '∫';
      const op = chrVal === '∑' ? '\\sum' : chrVal === '∏' ? '\\prod' : '\\int';
      const sub = findChild(el, 'sub');
      const sup = findChild(el, 'sup');
      const base = findChild(el, 'e');
      const subPart = sub ? `_{${childrenLatex(sub)}}` : '';
      const supPart = sup ? `^{${childrenLatex(sup)}}` : '';
      return `${op}${subPart}${supPart} ${base ? childrenLatex(base) : ''}`;
    }
    case 'd': {
      const dPr = findChild(el, 'dPr');
      const begChr = (dPr && findChild(dPr, 'begChr') && getAttrByLocalName(findChild(dPr, 'begChr')!, 'val')) || '(';
      const endChr = (dPr && findChild(dPr, 'endChr') && getAttrByLocalName(findChild(dPr, 'endChr')!, 'val')) || ')';
      const parts: string[] = [];
      for (let i = 0; i < el.children.length; i++) {
        if (localNameOf(el.children[i]) === 'e') {
          parts.push(childrenLatex(el.children[i]));
        }
      }
      return `\\left${begChr === '{' ? '\\{' : begChr}${parts.join(', ')}\\right${endChr === '}' ? '\\}' : endChr}`;
    }
    case 'eqArr': {
      const rows: string[] = [];
      for (let i = 0; i < el.children.length; i++) {
        if (localNameOf(el.children[i]) === 'e') {
          rows.push(childrenLatex(el.children[i]));
        }
      }
      return `\\begin{cases} ${rows.join(' \\\\ ')} \\end{cases}`;
    }
    default:
      return childrenLatex(el);
  }
}

function isRedHighlightColor(hexOrName: string | null): boolean {
  if (!hexOrName) return false;
  const v = hexOrName.toLowerCase().trim();
  if (v === 'red' || v === 'darkred') return true;
  if (/^[0-9a-f]{6}$/.test(v)) {
    const r = parseInt(v.slice(0, 2), 16);
    const g = parseInt(v.slice(2, 4), 16);
    const b = parseInt(v.slice(4, 6), 16);
    return r >= 170 && g <= 80 && b <= 80;
  }
  return false;
}

export async function parseDocxExamFile(file: File): Promise<DocxParseResult> {
  const arrayBuffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(arrayBuffer);

  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Tệp không phải định dạng Word .docx hợp lệ (thiếu word/document.xml). Nếu là file .doc cũ (Word 97-2003), vui lòng lưu lại dưới dạng .docx.');
  }

  // Map relationship rId -> target path (images AND embedded MathType OLE objects)
  const rIdToTarget = new Map<string, string>();
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    const relsXml = await relsFile.async('string');
    const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
    const relEls = relsDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < relEls.length; i++) {
      const id = relEls[i].getAttribute('Id');
      const target = relEls[i].getAttribute('Target');
      if (id && target) {
        rIdToTarget.set(id, target.replace(/^\//, ''));
      }
    }
  }

  const images: DocxExtractedImage[] = [];
  const rIdToToken = new Map<string, string>();
  let oleOrWmfCount = 0;
  let decodedMathTypeCount = 0;

  const resolveOleToLatex = async (rId: string): Promise<string | null> => {
    const rawTarget = rIdToTarget.get(rId);
    if (!rawTarget) return null;
    const zipPath = rawTarget.startsWith('word/') ? rawTarget : `word/${rawTarget.replace(/^\.\.\//, '')}`;
    const oleEntry = zip.file(zipPath);
    if (!oleEntry) return null;
    oleOrWmfCount++;
    const buf = await oleEntry.async('arraybuffer');
    const latex = convertMathTypeOleToLatex(buf);
    if (latex) {
      decodedMathTypeCount++;
      return `$${latex}$`;
    }
    return null;
  };

  const resolveImageToken = async (rId: string): Promise<string | null> => {
    if (rIdToToken.has(rId)) return rIdToToken.get(rId)!;
    const rawTarget = rIdToTarget.get(rId);
    if (!rawTarget) return null;
    const zipPath = rawTarget.startsWith('word/') ? rawTarget : `word/${rawTarget.replace(/^\.\.\//, '')}`;
    const ext = (zipPath.split('.').pop() || '').toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) return null;

    const imgEntry = zip.file(zipPath);
    if (!imgEntry) return null;
    const blobData = await imgEntry.async('blob');
    const typedBlob = new Blob([blobData], { type: mime });
    const token = `[[DOCX_IMG_${images.length + 1}]]`;
    images.push({
      token,
      filename: zipPath.split('/').pop() || `img-${images.length + 1}.${ext}`,
      mimeType: mime,
      blob: typedBlob,
      previewUrl: URL.createObjectURL(typedBlob),
    });
    rIdToToken.set(rId, token);
    return token;
  };

  const docXml = await docXmlFile.async('string');
  const xmlDoc = new DOMParser().parseFromString(docXml, 'application/xml');
  const bodyEl = xmlDoc.getElementsByTagNameNS('*', 'body')[0] || xmlDoc.documentElement;

  const extractParagraph = async (pEl: Element): Promise<string> => {
    let line = '';
    for (let i = 0; i < pEl.childNodes.length; i++) {
      const child = pEl.childNodes[i];
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = localNameOf(el);

      if (tag === 'oMath' || tag === 'oMathPara') {
        const latex = ommlNodeToLatex(el).trim();
        if (latex) line += ` $${latex}$ `;
        continue;
      }

      if (tag === 'hyperlink') {
        line += await extractParagraph(el);
        continue;
      }

      if (tag === 'r') {
        let isUnderlined = false;
        let isRed = false;
        let runText = '';

        for (let j = 0; j < el.childNodes.length; j++) {
          const rChild = el.childNodes[j];
          if (rChild.nodeType !== Node.ELEMENT_NODE) continue;
          const rEl = rChild as Element;
          const rTag = localNameOf(rEl);

          if (rTag === 'rPr') {
            for (let k = 0; k < rEl.children.length; k++) {
              const prop = rEl.children[k];
              const pName = localNameOf(prop);
              if (pName === 'u') {
                const uVal = getAttrByLocalName(prop, 'val');
                if (!uVal || uVal !== 'none') isUnderlined = true;
              } else if (pName === 'color') {
                if (isRedHighlightColor(getAttrByLocalName(prop, 'val'))) isRed = true;
              } else if (pName === 'highlight') {
                const hl = getAttrByLocalName(prop, 'val');
                if (hl && hl !== 'none') isRed = true;
              }
            }
          } else if (rTag === 't') {
            runText += rEl.textContent || '';
          } else if (rTag === 'tab') {
            runText += '    ';
          } else if (rTag === 'br' || rTag === 'cr') {
            runText += '\n';
          } else if (rTag === 'object') {
            // Check for embedded MathType OLEObject first!
            const oleNodes = rEl.getElementsByTagNameNS('*', 'OLEObject');
            let oleDecoded = false;
            for (let o = 0; o < oleNodes.length; o++) {
              const oleRid = getAttrByLocalName(oleNodes[o], 'id');
              if (oleRid) {
                const latex = await resolveOleToLatex(oleRid);
                if (latex) {
                  runText += ` ${latex} `;
                  oleDecoded = true;
                }
              }
            }
            // Only extract preview image if OLE decoding failed (don't duplicate MathType as image!)
            if (!oleDecoded) {
              const imgDatas = rEl.getElementsByTagNameNS('*', 'imagedata');
              for (let d = 0; d < imgDatas.length; d++) {
                const relId = getAttrByLocalName(imgDatas[d], 'id');
                if (relId) {
                  const tok = await resolveImageToken(relId);
                  if (tok) runText += ` ${tok} `;
                }
              }
            }
          } else if (rTag === 'drawing' || rTag === 'pict') {
            const blips = rEl.getElementsByTagNameNS('*', 'blip');
            for (let b = 0; b < blips.length; b++) {
              const embedId = getAttrByLocalName(blips[b], 'embed');
              if (embedId) {
                const tok = await resolveImageToken(embedId);
                if (tok) runText += ` ${tok} `;
              }
            }
            const imgDatas = rEl.getElementsByTagNameNS('*', 'imagedata');
            for (let d = 0; d < imgDatas.length; d++) {
              const relId = getAttrByLocalName(imgDatas[d], 'id');
              if (relId) {
                const tok = await resolveImageToken(relId);
                if (tok) runText += ` ${tok} `;
              }
            }
          }
        }

        const trimmed = runText.trim();
        if (trimmed && trimmed.length <= 20 && (isUnderlined || isRed)) {
          line += `[[MARK]]${runText}[[/MARK]]`;
        } else {
          line += runText;
        }
      }
    }
    return line.replace(/[ \t]{2,}/g, ' ').trim();
  };

  const blocks: string[] = [];
  for (let i = 0; i < bodyEl.children.length; i++) {
    const node = bodyEl.children[i];
    const tag = localNameOf(node);
    if (tag === 'p') {
      const pText = await extractParagraph(node);
      if (pText) blocks.push(pText);
    } else if (tag === 'tbl') {
      const rows: string[] = [];
      const trList = node.children;
      for (let r = 0; r < trList.length; r++) {
        if (localNameOf(trList[r]) !== 'tr') continue;
        const cells: string[] = [];
        const tcList = trList[r].children;
        for (let c = 0; c < tcList.length; c++) {
          if (localNameOf(tcList[c]) !== 'tc') continue;
          const cellParts: string[] = [];
          for (let p = 0; p < tcList[c].children.length; p++) {
            if (localNameOf(tcList[c].children[p]) === 'p') {
              const txt = await extractParagraph(tcList[c].children[p]);
              if (txt) cellParts.push(txt);
            }
          }
          cells.push(cellParts.join(' '));
        }
        if (cells.some(Boolean)) {
          rows.push(`| ${cells.join(' | ')} |`);
        }
      }
      if (rows.length > 0) {
        blocks.push(rows.join('\n'));
      }
    }
  }

  const warnings: string[] = [];
  const undecodedOle = Math.max(0, oleOrWmfCount - decodedMathTypeCount);
  if (undecodedOle > 0) {
    warnings.push(
      `Đã giải mã tự động ${decodedMathTypeCount}/${oleOrWmfCount} công thức MathType OLE sang LaTeX. Còn ${undecodedOle} đối tượng không đọc được nhị phân — bạn nên kiểm tra nhanh trên bản xem trước.`
    );
  }

  return {
    annotatedText: blocks.join('\n'),
    images,
    oleOrWmfCount,
    decodedMathTypeCount,
    warnings,
  };
}

// ============================================================================
// PURE-CODE VIETNAMESE EXAM STRUCTURE PARSER (Word Text -> Exam JSON)
// ============================================================================

function stripMarkers(s: string): string {
  return s.replace(/\[\[\/?MARK\]\]/g, '').trim();
}

function parseAnswerKeyTables(fullText: string): {
  mcqAnswers: Map<number, string>;
  msqAnswers: Map<number, string>;
  saAnswers: Map<number, string>;
} {
  const mcqAnswers = new Map<number, string>();
  const msqAnswers = new Map<number, string>();
  const saAnswers = new Map<number, string>();

  // Locate answer key section at bottom (if present)
  const keyMatch = fullText.match(/(?:^|\n)(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s+THAM\s+KHẢO|ĐÁP\s+ÁN\s+CHI\s+TIẾT|ĐÁP\s+ÁN\s*[:.]?\s*\n)([\s\S]+)$/i);
  if (!keyMatch) return { mcqAnswers, msqAnswers, saAnswers };

  const keyBlock = stripMarkers(keyMatch[1]);

  // Pattern 1: "1.A  2.C  3.D" or "Câu 1: A"
  const pairRegex = /(?:Câu\s*)?(\d{1,2})\s*[.:)\-]\s*([ABCD])(?![a-zA-Z0-9])/g;
  let m: RegExpExecArray | null;
  while ((m = pairRegex.exec(keyBlock)) !== null) {
    const qNum = parseInt(m[1], 10);
    if (!mcqAnswers.has(qNum)) mcqAnswers.set(qNum, m[2].toUpperCase());
  }

  // Pattern 2: Markdown table pairs "| 1 | 2 | 3 |" followed by "| A | B | C |"
  const lines = keyBlock.split('\n').map(l => l.trim()).filter(l => l.startsWith('|'));
  for (let i = 0; i < lines.length - 1; i++) {
    const row1 = lines[i].split('|').map(c => c.trim()).filter(Boolean);
    const row2 = lines[i + 1].split('|').map(c => c.trim()).filter(Boolean);
    if (row1.length === row2.length && row1.length >= 2) {
      for (let c = 0; c < row1.length; c++) {
        const nMatch = row1[c].match(/^(?:Câu\s*)?(\d{1,2})$/i);
        const aMatch = row2[c].match(/^([ABCD])$/i);
        if (nMatch && aMatch) {
          mcqAnswers.set(parseInt(nMatch[1], 10), aMatch[1].toUpperCase());
        }
      }
    }
  }

  // Pattern 3: MSQ Đúng/Sai table e.g. "Câu 1: a) Đ, b) S, c) Đ, d) S" or "1: Đ-S-Đ-S"
  const msqLineRegex = /(?:Câu\s*)?(\d{1,2})\s*[:.]?\s*a[).]\s*([ĐDS])[,;\s]+b[).]\s*([ĐDS])[,;\s]+c[).]\s*([ĐDS])[,;\s]+d[).]\s*([ĐDS])/gi;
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

/**
 * Converts a Word `.docx` file directly into structured Exam JSON using 100% pure client-side code:
 * - Text -> Text
 * - Word Equation (OMML) & MathType OLE (MTEF) -> LaTeX `$...$`
 * - Images extracted as Blobs ready for Cloudinary upload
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

  const lines = bodyText.split('\n');
  let detectedTitle: string | undefined;
  let currentSection: 'mcq' | 'msq' | 'sa' | 'tl' = 'mcq';

  // Grab first meaningful header line as suggested exam title
  for (const l of lines.slice(0, 6)) {
    const clean = stripMarkers(l).replace(/\[\[DOCX_IMG_\d+\]\]/g, '').trim();
    if (clean.length >= 10 && !/^(?:Câu|Bài|Question|PHẦN)\s+\d+/i.test(clean)) {
      detectedTitle = clean.slice(0, 120);
      break;
    }
  }

  interface RawQuestionBlock {
    number: number;
    sectionHint: 'mcq' | 'msq' | 'sa' | 'tl';
    rawLines: string[];
  }

  const rawBlocks: RawQuestionBlock[] = [];
  let currentBlock: RawQuestionBlock | null = null;

  for (const rawLine of lines) {
    const cleanLine = stripMarkers(rawLine);

    // Detect Section Headers (PHẦN I / II / III / IV)
    if (/^PHẦN\s+(?:I|1)\b/i.test(cleanLine) || /trắc\s+nghiệm\s+nhiều\s+phương\s+án/i.test(cleanLine)) {
      currentSection = 'mcq';
      continue;
    }
    if (/^PHẦN\s+(?:II|2)\b/i.test(cleanLine) || /trắc\s+nghiệm\s+đúng\s+sai/i.test(cleanLine)) {
      currentSection = 'msq';
      continue;
    }
    if (/^PHẦN\s+(?:III|3)\b/i.test(cleanLine) || /trả\s+lời\s+ngắn/i.test(cleanLine)) {
      currentSection = 'sa';
      continue;
    }
    if (/^PHẦN\s+(?:IV|4)\b/i.test(cleanLine) || /^(?:PHẦN\s+)?TỰ\s+LUẬN\b/i.test(cleanLine)) {
      currentSection = 'tl';
      continue;
    }

    // Detect start of a new question: "Câu 1.", "Câu 1:", "Question 1.", "Bài 1."
    const qStartMatch = rawLine.match(/^\s*(?:\[\[MARK\]\])?(?:Câu|Question|Bài)\s+(\d{1,3})\s*[:.)]\s*(?:\[\[\/MARK\]\])?\s*(.*)$/i);
    if (qStartMatch) {
      if (currentBlock) rawBlocks.push(currentBlock);
      currentBlock = {
        number: parseInt(qStartMatch[1], 10),
        sectionHint: currentSection,
        rawLines: [qStartMatch[2] || ''],
      };
    } else if (currentBlock) {
      currentBlock.rawLines.push(rawLine);
    }
  }
  if (currentBlock) rawBlocks.push(currentBlock);

  const questions: DocxParsedQuestion[] = [];
  const saWarnings: string[] = [];

  for (const blk of rawBlocks) {
    const fullRaw = blk.rawLines.join('\n').trim();
    if (!fullRaw) continue;

    // 1. Separate explanation ("Lời giải:", "Hướng dẫn giải:", "HDG:")
    let mainPart = fullRaw;
    let explanation = '';
    const explMatch = fullRaw.match(/(?:^|\n)\s*(?:\[\[MARK\]\])?(?:Lời\s+giải|Hướng\s+dẫn\s+giải|Giải\s+chi\s+tiết|HDG)\s*[:.]?(?:\[\[\/MARK\]\])?\s*([\s\S]+)$/i);
    if (explMatch) {
      mainPart = fullRaw.slice(0, explMatch.index).trim();
      explanation = stripMarkers(explMatch[1]).trim();
    }

    // Extract inline images belonging to this question
    const matchedTokens = Array.from(new Set(mainPart.match(/\[\[DOCX_IMG_\d+\]\]/g) || []));
    const primaryImg = matchedTokens.length > 0 ? imgByToken.get(matchedTokens[0]) : undefined;
    const inlineImages = matchedTokens.map(t => imgByToken.get(t)).filter(Boolean) as DocxExtractedImage[];

    // 2. Try parsing MCQ options (A. ... B. ... C. ... D. ...)
    const mcqParts = splitOptions(mainPart, ['A', 'B', 'C', 'D'], true);
    // 3. Try parsing MSQ statements (a) ... b) ... c) ... d) ...)
    const msqParts = splitOptions(mainPart, ['a', 'b', 'c', 'd'], false);

    if (mcqParts && blk.sectionHint !== 'msq') {
      let correct = mcqParts.markedLetters[0] || '';
      // Check explanation for "Chọn A" / "Đáp án A"
      if (!correct && explanation) {
        const chMatch = explanation.match(/(?:Chọn|Đáp\s+án)\s*[:.]?\s*([ABCD])\b/i);
        if (chMatch) correct = chMatch[1].toUpperCase();
      }
      if (!correct && keyTables.mcqAnswers.has(blk.number)) {
        correct = keyTables.mcqAnswers.get(blk.number)!;
      }

      questions.push({
        type: 'mcq',
        question: cleanQuestionText(mcqParts.stem, primaryImg?.token),
        option_a: stripMarkers(mcqParts.options[0]),
        option_b: stripMarkers(mcqParts.options[1]),
        option_c: stripMarkers(mcqParts.options[2]),
        option_d: stripMarkers(mcqParts.options[3]),
        correct_option: correct,
        difficulty_level: 'medium',
        explanation,
        ...(primaryImg ? { _pendingBlob: primaryImg.blob, _previewUrl: primaryImg.previewUrl } : {}),
        _inlineImages: inlineImages,
      });
      continue;
    }

    if (msqParts || blk.sectionHint === 'msq') {
      const mParts = msqParts;
      let correct = mParts ? mParts.markedLetters.join(',') : '';
      if (!correct && keyTables.msqAnswers.has(blk.number)) {
        correct = keyTables.msqAnswers.get(blk.number)!;
      }
      if (!correct && explanation) {
        const found: string[] = [];
        ['a', 'b', 'c', 'd'].forEach((ch, idx) => {
          const rx = new RegExp(`${ch}[).]\\s*(?:Đúng|Đ\\b)`, 'i');
          if (rx.test(explanation)) found.push(['A', 'B', 'C', 'D'][idx]);
        });
        if (found.length > 0) correct = found.join(',');
      }

      questions.push({
        type: 'msq',
        question: cleanQuestionText(mParts ? mParts.stem : mainPart, primaryImg?.token),
        option_a: mParts ? stripMarkers(mParts.options[0]) : '',
        option_b: mParts ? stripMarkers(mParts.options[1]) : '',
        option_c: mParts ? stripMarkers(mParts.options[2]) : '',
        option_d: mParts ? stripMarkers(mParts.options[3]) : '',
        correct_option: correct,
        difficulty_level: 'medium',
        explanation,
        ...(primaryImg ? { _pendingBlob: primaryImg.blob, _previewUrl: primaryImg.previewUrl } : {}),
        _inlineImages: inlineImages,
      });
      continue;
    }

    // 4. Short Answer (sa) or Essay (tl)
    let saAns = '';
    const ansInlineMatch = (mainPart + '\n' + explanation).match(/(?:Đáp\s+(?:án|số)|Trả\s+lời|KQ|Kết\s+quả)\s*[:=]\s*([-+]?\d+(?:[.,]\d+)?)/i);
    if (ansInlineMatch) {
      saAns = ansInlineMatch[1].trim();
    } else if (keyTables.saAnswers.has(blk.number)) {
      saAns = keyTables.saAnswers.get(blk.number)!;
    }

    const qType: 'sa' | 'tl' = blk.sectionHint === 'tl' ? 'tl' : (blk.sectionHint === 'sa' || saAns ? 'sa' : 'tl');
    if (qType === 'sa' && saAns) {
      const check = validateSaAnswerFormat(saAns);
      if (!check.validSheetLength && check.warning) {
        saWarnings.push(`Câu #${blk.number}: ${check.warning}`);
      }
    }

    questions.push({
      type: qType,
      question: cleanQuestionText(mainPart, primaryImg?.token),
      correct_option: saAns,
      difficulty_level: 'hard',
      explanation,
      ...(primaryImg ? { _pendingBlob: primaryImg.blob, _previewUrl: primaryImg.previewUrl } : {}),
      _inlineImages: inlineImages,
    });
  }

  const warnings = [...parsedMain.warnings];
  if (questions.length === 0) {
    warnings.push(
      'Không tìm thấy cấu trúc "Câu 1.", "Câu 2." trong file Word. Hãy đảm bảo mỗi câu hỏi bắt đầu bằng "Câu 1.", "Câu 2." hoặc "Bài 1.".'
    );
  }

  return {
    title: detectedTitle,
    questions,
    images: parsedMain.images,
    annotatedText: parsedMain.annotatedText,
    decodedMathTypeCount: parsedMain.decodedMathTypeCount,
    warnings,
    saWarnings,
  };
}

function cleanQuestionText(text: string, primaryToken?: string): string {
  let out = stripMarkers(text);
  if (primaryToken) {
    out = out.replace(primaryToken, '').trim();
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function splitOptions(
  text: string,
  letters: [string, string, string, string],
  requireUppercase: boolean
): { stem: string; options: [string, string, string, string]; markedLetters: string[] } | null {
  const [lA, lB, lC, lD] = letters;
  const sep = requireUppercase ? '[.)]' : '[).]';
  const flags = requireUppercase ? 'g' : 'g';

  // Match markers like `[[MARK]]A.[[/MARK]]`, `*A.`, or `A.` at start of line or preceded by whitespace
  const buildOptRegex = (ltr: string) =>
    new RegExp(`(?:^|\\s)(\\[\\[MARK\\]\\])?(\\*?)(${ltr}${sep})(\\[\\[\\/MARK\\]\\])?\\s+`, flags);

  const findFirst = (ltr: string, fromIdx: number) => {
    const rx = buildOptRegex(ltr);
    rx.lastIndex = fromIdx;
    return rx.exec(text);
  };

  const mA = findFirst(lA, 0);
  if (!mA) return null;
  const mB = findFirst(lB, mA.index + mA[0].length);
  if (!mB) return null;
  const mC = findFirst(lC, mB.index + mB[0].length);
  if (!mC) return null;
  const mD = findFirst(lD, mC.index + mC[0].length);
  if (!mD) return null;

  const stem = text.slice(0, mA.index).trim();
  const optA = text.slice(mA.index + mA[0].length, mB.index).trim();
  const optB = text.slice(mB.index + mB[0].length, mC.index).trim();
  const optC = text.slice(mC.index + mC[0].length, mD.index).trim();
  const optD = text.slice(mD.index + mD[0].length).trim();

  const markedLetters: string[] = [];
  const checkMarked = (m: RegExpExecArray, optText: string, upperLetter: string) => {
    const hasPrefixMark = Boolean(m[1] || m[2] === '*');
    const hasInlineMark = optText.startsWith('[[MARK]]');
    if (hasPrefixMark || hasInlineMark) markedLetters.push(upperLetter);
  };

  checkMarked(mA, optA, 'A');
  checkMarked(mB, optB, 'B');
  checkMarked(mC, optC, 'C');
  checkMarked(mD, optD, 'D');

  return {
    stem,
    options: [optA, optB, optC, optD],
    markedLetters,
  };
}
