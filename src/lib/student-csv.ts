export interface StudentCsvRow {
  line: number;
  fullname: string;
  className: string;
  email: string;
  password: string;
}

function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

/** Parse 1 dòng CSV có hỗ trợ dấu nháy kép. */
function parseLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

type Field = 'stt' | 'fullname' | 'className' | 'email' | 'password';

function detectField(header: string): Field | null {
  const h = stripDiacritics(header);
  if (h === 'stt' || h === 'no' || h === '#') return 'stt';
  if (h.includes('ho ten') || h === 'hoten' || h === 'fullname' || h === 'ten' || h === 'name' || h.includes('full name')) return 'fullname';
  if (h === 'lop' || h === 'class' || h === 'class_name' || h === 'classname') return 'className';
  if (h === 'mail' || h === 'email' || h === 'e-mail' || h === 'gmail') return 'email';
  if (h.includes('mat khau') || h === 'password' || h === 'matkhau' || h === 'pass') return 'password';
  return null;
}

/**
 * Định dạng chính: STT, Họ tên, Lớp, Mail, Mật khẩu (có dòng tiêu đề).
 * Tự nhận cột theo tên tiêu đề; nếu không có tiêu đề: dùng thứ tự cột trên,
 * hoặc định dạng cũ "email,fullname".
 */
export function parseStudentCsv(text: string): StudentCsvRow[] {
  const clean = text.replace(/^\uFEFF/, '');
  const rawLines = clean.split(/\r?\n/);
  const firstNonEmpty = rawLines.find(l => l.trim()) || '';
  const delim = (firstNonEmpty.match(/;/g)?.length || 0) > (firstNonEmpty.match(/,/g)?.length || 0) ? ';' : ',';

  let map: Partial<Record<Field, number>> | null = null;
  const rows: StudentCsvRow[] = [];

  rawLines.forEach((raw, idx) => {
    if (!raw.trim()) return;
    const cols = parseLine(raw, delim);

    if (!map) {
      const detected: Partial<Record<Field, number>> = {};
      cols.forEach((c, i) => { const f = detectField(c); if (f && detected[f] === undefined) detected[f] = i; });
      if (detected.email !== undefined) { map = detected; return; } // dòng tiêu đề
      // Không có tiêu đề
      if (cols.some(c => c.includes('@'))) {
        const emailIdx = cols.findIndex(c => c.includes('@'));
        map = cols.length >= 5
          ? { stt: 0, fullname: 1, className: 2, email: 3, password: 4 }
          : emailIdx === 0
            ? { email: 0, fullname: 1 }
            : { fullname: 0, email: emailIdx };
      } else {
        return; // bỏ qua dòng rác trước tiêu đề
      }
    }

    const get = (f: Field) => (map![f] !== undefined ? (cols[map![f]!] || '').trim() : '');
    const email = get('email').toLowerCase();
    if (!email) return;
    rows.push({ line: idx + 1, fullname: get('fullname'), className: get('className'), email, password: get('password') });
  });

  return rows;
}
