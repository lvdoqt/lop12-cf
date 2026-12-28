import { shuffleArrayWithPRNG } from './random';
import { instantiateDynamicQuestion } from './dynamic-quiz';
import type { Question, Answer, ExamSettings, Exam, Subject, ExamProgram, ShowAnswersMode } from '../types';

export type ExamQuestion = Question & { answers: Answer[] };

export const QUESTION_TYPE_LABELS_VI: Record<string, string> = {
  mcq: 'TN 4 lựa chọn',
  single_choice: 'TN 4 lựa chọn',
  multiple_choice: 'Chọn nhiều đáp án',
  msq: 'Đúng/Sai 4 ý',
  true_false: 'Đúng/Sai đơn',
  sa: 'Trả lời ngắn',
  tl: 'Tự luận',
  read: 'Đọc hiểu',
  read_cloze: 'Đọc điền khuyết',
  cloze_text: 'Điền một từ',
  ordering: 'Sắp xếp câu/đoạn',
  matching: 'Ghép cặp',
  list: 'Kỹ năng nghe',
};

export function getQuestionTypeLabelVi(type?: string | null): string {
  const key = String(type || 'mcq').toLowerCase().trim();
  return QUESTION_TYPE_LABELS_VI[key] || 'TN 4 lựa chọn';
}

export interface ExamProgramMeta {
  key: ExamProgram;
  dbType: Exam['exam_type'];
  label: string;
  shortLabel: string;
  icon: string;
  badgeClass: string;
  defaultMaxScore: number;
}

export const EXAM_PROGRAM_META: Record<ExamProgram, ExamProgramMeta> = {
  '15m': {
    key: '15m',
    dbType: '15m',
    label: 'Đánh giá thường xuyên (15 phút)',
    shortLabel: 'ĐGTX',
    icon: '⏱️',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/70 dark:bg-sky-950/30 dark:text-sky-300 dark:border-sky-800/50',
    defaultMaxScore: 10,
  },
  midterm: {
    key: 'midterm',
    dbType: '45m',
    label: 'Kiểm tra Giữa kỳ (CV 7991)',
    shortLabel: 'Giữa kỳ',
    icon: '📝',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/70 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800/50',
    defaultMaxScore: 10,
  },
  '45m': {
    key: '45m',
    dbType: '45m',
    label: 'Kiểm tra Giữa kỳ (CV 7991)',
    shortLabel: 'Giữa kỳ',
    icon: '📝',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200/70 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800/50',
    defaultMaxScore: 10,
  },
  semester: {
    key: 'semester',
    dbType: 'semester',
    label: 'Kiểm tra Cuối học kỳ (CV 7991)',
    shortLabel: 'Cuối kỳ',
    icon: '🎓',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/70 dark:bg-violet-950/30 dark:text-violet-300 dark:border-violet-800/50',
    defaultMaxScore: 10,
  },
  mock_thpt: {
    key: 'mock_thpt',
    dbType: 'mock_thpt',
    label: 'Thi thử Tốt nghiệp THPT (Chuẩn 2025)',
    shortLabel: 'Thi thử THPT',
    icon: '🏆',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800/50',
    defaultMaxScore: 10,
  },
  dgnl_hsa: {
    key: 'dgnl_hsa',
    dbType: 'mock_thpt',
    label: 'ĐGNL ĐHQG Hà Nội (HSA)',
    shortLabel: 'ĐGNL HSA',
    icon: '🧠',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/70 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-800/50',
    defaultMaxScore: 150,
  },
  dgnl_vact: {
    key: 'dgnl_vact',
    dbType: 'mock_thpt',
    label: 'ĐGNL ĐHQG TP.HCM (V-ACT)',
    shortLabel: 'ĐGNL V-ACT',
    icon: '🎯',
    badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200/70 dark:bg-cyan-950/30 dark:text-cyan-300 dark:border-cyan-800/50',
    defaultMaxScore: 120,
  },
  dgtd_tsa: {
    key: 'dgtd_tsa',
    dbType: 'mock_thpt',
    label: 'ĐGTD ĐH Bách Khoa (TSA)',
    shortLabel: 'ĐGTD TSA',
    icon: '🔬',
    badgeClass: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200/70 dark:bg-fuchsia-950/30 dark:text-fuchsia-300 dark:border-fuchsia-800/50',
    defaultMaxScore: 100,
  },
  vsat: {
    key: 'vsat',
    dbType: 'vsat',
    label: 'Đánh giá năng lực V-SAT',
    shortLabel: 'Thi V-SAT',
    icon: '🎯',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/50',
    defaultMaxScore: 150,
  },
  hsg: {
    key: 'hsg',
    dbType: 'semester',
    label: 'Thi Học sinh giỏi (Thang 20đ)',
    shortLabel: 'Đề HSG',
    icon: '🥇',
    badgeClass: 'bg-yellow-50 text-yellow-800 border-yellow-300/70 dark:bg-yellow-950/30 dark:text-yellow-300 dark:border-yellow-800/50',
    defaultMaxScore: 20,
  },
};

export function getExamProgramKey(exam: Pick<Exam, 'exam_type' | 'settings'>): ExamProgram {
  const prog = exam.settings?.exam_program;
  if (prog && EXAM_PROGRAM_META[prog]) {
    return prog;
  }
  if (exam.exam_type === '45m') return 'midterm';
  return (exam.exam_type as ExamProgram) || 'mock_thpt';
}

export function getExamProgramMeta(exam: Pick<Exam, 'exam_type' | 'settings'>): ExamProgramMeta {
  return EXAM_PROGRAM_META[getExamProgramKey(exam)] || EXAM_PROGRAM_META.mock_thpt;
}

export function mapProgramToDbExamType(program: string): Exam['exam_type'] {
  const meta = EXAM_PROGRAM_META[program as ExamProgram];
  if (meta) return meta.dbType;
  if (program === '15m' || program === '45m' || program === 'semester' || program === 'mock_thpt' || program === 'vsat') {
    return program;
  }
  return 'mock_thpt';
}

function isMathSubject(subject?: Pick<Subject, 'name' | 'slug'> | null): boolean {
  if (!subject) return false;
  const raw = `${subject.slug || ''} ${subject.name || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return raw.includes('toan');
}

/**
 * Resolves accurate per-question points & max scale score according to Vietnamese exam rules.
 * Fixes the trap where non-Math subjects (Physics, Chemistry, Biology, Geography, Informatics, etc.)
 * must default to 0.25 points per short-answer (`sa`) question in THPT 2025 instead of 0.5.
 */
export function getEffectiveExamScoring(
  exam: Pick<Exam, 'exam_type' | 'settings'> & { subject?: Pick<Subject, 'name' | 'slug'> | null }
): {
  isVsat: boolean;
  pointPerQuestion: number;
  pointPerSa: number;
  maxScore: number;
} {
  const isVsat = exam.exam_type === 'vsat';
  if (isVsat) {
    return {
      isVsat: true,
      pointPerQuestion: 6,
      pointPerSa: 6,
      maxScore: 150,
    };
  }

  const progMeta = getExamProgramMeta(exam);
  const defaultPpq = progMeta.key === 'dgnl_hsa' || progMeta.key === 'dgtd_tsa' ? 1 : (progMeta.key === 'hsg' ? 0.5 : 0.25);
  const defaultPpSa =
    progMeta.key === 'dgnl_hsa' || progMeta.key === 'dgtd_tsa'
      ? 1
      : progMeta.key === 'hsg'
        ? 1.0
        : isMathSubject(exam.subject)
          ? 0.5
          : 0.25;

  const pointPerQuestion =
    exam.settings?.point_per_question && exam.settings.point_per_question > 0
      ? exam.settings.point_per_question
      : defaultPpq;

  const pointPerSa =
    exam.settings?.point_per_sa && exam.settings.point_per_sa > 0
      ? exam.settings.point_per_sa
      : defaultPpSa;

  const maxScore =
    exam.settings?.max_score && exam.settings.max_score > 0
      ? exam.settings.max_score
      : progMeta.defaultMaxScore;

  return {
    isVsat: false,
    pointPerQuestion,
    pointPerSa,
    maxScore,
  };
}

/**
 * Normalizes Vietnamese short-answer (`sa`) input:
 * - Converts Vietnamese comma decimals (`-2,5` -> `-2.5`) across all commas
 * - Collapses spaces around minus sign (`- 2,5` -> `-2.5`)
 */
export function normalizeShortAnswer(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/,/g, '.')
    .replace(/^-\s+/, '-')
    .replace(/\s+/g, ' ');
}

export function isShortAnswerMatch(submitted: string | null | undefined, expected: string | null | undefined): boolean {
  const normSub = normalizeShortAnswer(submitted);
  const normExp = normalizeShortAnswer(expected);
  if (!normSub || !normExp) return false;

  // Support multiple accepted variants separated by `|` or `;` (e.g. "12.5 | 25/2")
  const variants = normExp.split(/[|;]/).map(s => s.trim()).filter(Boolean);
  for (const v of variants) {
    if (normSub === v) return true;
    const nSub = Number(normSub);
    const nExp = Number(v);
    if (!Number.isNaN(nSub) && !Number.isNaN(nExp) && nSub === nExp) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a short-answer (`sa`) string conforms to Bộ GD&ĐT's 4-character bubble sheet rule
 * (digits, `-`, and `,` or `.`, max 4 characters).
 */
export function validateSaAnswerFormat(raw: string | null | undefined): {
  validSheetLength: boolean;
  length: number;
  warning?: string;
} {
  const val = String(raw ?? '').trim();
  if (!val) {
    return { validSheetLength: false, length: 0, warning: 'Chưa có đáp án cho câu trả lời ngắn (sa).' };
  }
  // Ignore dynamic formula placeholders like {tinh: ...}
  if (val.includes('{tinh:') || val.includes('!')) {
    return { validSheetLength: true, length: val.length };
  }
  const primary = val.split(/[|;]/)[0].trim();
  if (primary.length > 4) {
    return {
      validSheetLength: false,
      length: primary.length,
      warning: `Đáp án "${primary}" dài ${primary.length} ký tự (phiếu tô THPT chuẩn Bộ GD&ĐT tối đa 4 ký tự tính cả dấu "-" và ",").`,
    };
  }
  return { validSheetLength: true, length: primary.length };
}

export function formatVietnamDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function checkExamSessionWindow(
  settings?: ExamSettings | null,
  nowMs: number = Date.now()
): {
  state: 'open' | 'not_open' | 'closed';
  openAtFormatted?: string;
  closeAtFormatted?: string;
} {
  if (!settings) return { state: 'open' };
  const openMs = settings.open_at ? new Date(settings.open_at).getTime() : NaN;
  const closeMs = settings.close_at ? new Date(settings.close_at).getTime() : NaN;
  const openAtFormatted = formatVietnamDateTime(settings.open_at);
  const closeAtFormatted = formatVietnamDateTime(settings.close_at);

  if (!Number.isNaN(openMs) && nowMs < openMs) {
    return { state: 'not_open', openAtFormatted, closeAtFormatted };
  }
  if (!Number.isNaN(closeMs) && nowMs > closeMs) {
    return { state: 'closed', openAtFormatted, closeAtFormatted };
  }
  return { state: 'open', openAtFormatted, closeAtFormatted };
}

export function canStudentViewDetailedAnswers(
  settings?: ExamSettings | null,
  isTeacherOrAdmin = false,
  nowMs: number = Date.now()
): { allowed: boolean; reason?: string } {
  if (isTeacherOrAdmin) return { allowed: true };
  const mode: ShowAnswersMode = settings?.show_answers_mode || 'always';
  if (mode === 'always') return { allowed: true };
  if (mode === 'never') {
    return {
      allowed: false,
      reason: 'Giáo viên đã cấu hình chỉ công bố điểm tổng, không hiển thị đáp án và lời giải chi tiết cho đề thi này.',
    };
  }
  // mode === 'after_close'
  const closeMs = settings?.close_at ? new Date(settings.close_at).getTime() : NaN;
  if (!Number.isNaN(closeMs) && nowMs >= closeMs) {
    return { allowed: true };
  }
  const closeStr = formatVietnamDateTime(settings?.close_at);
  return {
    allowed: false,
    reason: closeStr
      ? `Đáp án và lời giải chi tiết sẽ được mở tự động sau khi kết thúc ca thi (${closeStr}).`
      : 'Đáp án và lời giải chi tiết hiện đang khóa cho đến khi giáo viên đóng ca thi.',
  };
}

/**
 * Pick exactly `k` items from a shuffled array.
 * If k >= array.length, return the full array.
 */
function pickK<T>(arr: T[], k: number): T[] {
  if (k <= 0 || arr.length === 0) return [];
  return arr.slice(0, Math.min(k, arr.length));
}

export function buildShuffledExam(
  allQuestions: ExamQuestion[],
  prng: () => number,
  settings?: ExamSettings | null,
): ExamQuestion[] {
  const resolvedQuestions = allQuestions.map(q => instantiateDynamicQuestion(q, prng));

  if (resolvedQuestions.some(q => q.type === 'matching')) {
    const order: Record<string, number> = { msq: 0, mcq: 1, single_choice: 1, read: 1, matching: 2, sa: 3, cloze_text: 3 };
    return resolvedQuestions
      .map((q, index) => ({ q, index }))
      .sort((a, b) => (order[a.q.type] ?? 9) - (order[b.q.type] ?? 9) || a.index - b.index)
      .map(x => x.q);
  }
  const bySection = {
    mcq: resolvedQuestions.filter(q => !q.type || q.type === 'mcq' || q.type === 'single_choice'),
    multiple_choice: resolvedQuestions.filter(q => q.type === 'multiple_choice'),
    msq: resolvedQuestions.filter(q => q.type === 'msq'),
    sa: resolvedQuestions.filter(q => q.type === 'sa'),
    true_false: resolvedQuestions.filter(q => q.type === 'true_false'),
    tl: resolvedQuestions.filter(q => q.type === 'tl'),
    read: resolvedQuestions.filter(q => q.type === 'read'),
    read_cloze: resolvedQuestions.filter(q => q.type === 'read_cloze'),
    ordering: resolvedQuestions.filter(q => q.type === 'ordering'),
    list: resolvedQuestions.filter(q => q.type === 'list'),
    matching: resolvedQuestions.filter(q => q.type === 'matching'),
    cloze_text: resolvedQuestions.filter(q => q.type === 'cloze_text'),
  };

  const ppt = settings?.pick_per_type;
  const applyPick = <T extends ExamQuestion>(pool: T[], typeKey: string): T[] => {
    if (!ppt) return pool;
    const k = ppt[typeKey] ?? (typeKey === 'mcq' ? ppt['single_choice'] : undefined) ?? (typeKey === 'single_choice' ? ppt['mcq'] : undefined);
    if (k === undefined) return pool;
    return pickK(pool, k) as T[];
  };

  const shuffled = {
    mcq: applyPick(shuffleArrayWithPRNG(bySection.mcq, prng).map(q => ({ ...q, answers: shuffleArrayWithPRNG(q.answers || [], prng) })), 'mcq'),
    multiple_choice: applyPick(shuffleArrayWithPRNG(bySection.multiple_choice, prng).map(q => ({ ...q, answers: shuffleArrayWithPRNG(q.answers || [], prng) })), 'multiple_choice'),
    msq: applyPick(shuffleArrayWithPRNG(bySection.msq, prng).map(q => ({ ...q, answers: shuffleArrayWithPRNG(q.answers || [], prng) })), 'msq'),
    sa: applyPick(shuffleArrayWithPRNG(bySection.sa, prng).map(q => ({ ...q, answers: shuffleArrayWithPRNG(q.answers || [], prng) })), 'sa'),
    true_false: applyPick(shuffleArrayWithPRNG(bySection.true_false, prng).map(q => ({ ...q, answers: shuffleArrayWithPRNG(q.answers || [], prng) })), 'true_false'),
    tl: applyPick(shuffleArrayWithPRNG(bySection.tl, prng).map(q => ({ ...q, answers: shuffleArrayWithPRNG(q.answers || [], prng) })), 'tl'),
    ordering: applyPick(shuffleArrayWithPRNG(bySection.ordering, prng).map(q => ({ ...q, answers: shuffleArrayWithPRNG(q.answers || [], prng) })), 'ordering'),
    list: applyPick(shuffleArrayWithPRNG(bySection.list, prng), 'list'),
    matching: applyPick(bySection.matching, 'matching'),
    cloze_text: applyPick(bySection.cloze_text, 'cloze_text'),
  };

  const readPoolAll = [
    ...bySection.read.map(q => shuffleReadQuestion(q, prng, true)),
    ...bySection.read_cloze.map(q => shuffleReadQuestion(q, prng, false)),
  ];
  const shuffledReadPoolAll = shuffleArrayWithPRNG(readPoolAll, prng);

  const pickedRead = ppt?.['read'] !== undefined
    ? pickK(shuffledReadPoolAll.filter(q => q.type === 'read'), ppt['read'])
    : shuffledReadPoolAll.filter(q => q.type === 'read');
  const pickedReadCloze = ppt?.['read_cloze'] !== undefined
    ? pickK(shuffledReadPoolAll.filter(q => q.type === 'read_cloze'), ppt['read_cloze'])
    : shuffledReadPoolAll.filter(q => q.type === 'read_cloze');

  const pickedReadSet = new Set([...pickedRead, ...pickedReadCloze]);
  const shuffledReadPool = shuffledReadPoolAll.filter(q => pickedReadSet.has(q));

  return [
    ...shuffled.mcq,
    ...shuffledReadPool,
    ...shuffled.msq,
    ...shuffled.sa,
    ...shuffled.tl,
    ...shuffled.multiple_choice,
    ...shuffled.list,
    ...shuffled.matching,
    ...shuffled.cloze_text,
    ...shuffled.ordering,
    ...shuffled.true_false,
  ];
}

function shuffleReadQuestion(q: ExamQuestion, prng: () => number, shuffleSubquestions = true): ExamQuestion {
  const cloned: ExamQuestion = JSON.parse(JSON.stringify(q));
  let subs = cloned.metadata?.questions;

  if (!subs && (cloned as any).questions) {
    subs = (cloned as any).questions;
  }

  if (!subs || !Array.isArray(subs)) return cloned;

  subs.forEach((sq: any) => {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const validOptions: { letter: string; text: string }[] = [];

    for (const l of letters) {
      const text = sq[`option_${l.toLowerCase()}`];
      if (text !== undefined && text !== '') {
        validOptions.push({ letter: l, text });
      }
    }

    if (validOptions.length === 0) return;

    const originalCorrectLetter = sq.correct_option;
    const shuffledOptions = shuffleArrayWithPRNG(validOptions, prng);

    shuffledOptions.forEach((opt, idx) => {
      const newLetter = letters[idx];
      sq[`option_${newLetter.toLowerCase()}`] = opt.text;

      if (opt.letter === originalCorrectLetter) {
        sq.correct_option = newLetter;
      }
    });

    for (let i = shuffledOptions.length; i < letters.length; i++) {
      delete sq[`option_${letters[i].toLowerCase()}`];
    }
  });

  cloned.metadata = cloned.metadata || {};
  if (shuffleSubquestions) {
    cloned.metadata.questions = shuffleArrayWithPRNG(subs, prng);
  } else {
    cloned.metadata.questions = subs;
  }

  return cloned;
}

export function calculateEffectiveQuestionCount(
  questions: Array<{ type?: string; metadata?: any }>,
  settings?: { pick_per_type?: Record<string, number> } | null
): number {
  if (!questions || questions.length === 0) return 0;

  const countSingleOrGroup = (q: { type?: string; metadata?: any }): number => {
    const rawType = q.metadata?.type || q.type;
    if (rawType === 'read' || rawType === 'read_cloze' || rawType === 'list' || rawType === 'matching' || rawType === 'cloze_text') {
      const subs = q.metadata?.questions || (q as any).questions || [];
      return subs.length > 0 ? subs.length : 1;
    }
    return 1;
  };

  const ppt = settings?.pick_per_type;
  if (!ppt || Object.keys(ppt).length === 0) {
    return questions.reduce((sum, q) => sum + countSingleOrGroup(q), 0);
  }

  const byType: Record<string, Array<{ type?: string; metadata?: any }>> = {};
  for (const q of questions) {
    const rawType = q.metadata?.type || q.type || 'mcq';
    const t = rawType === 'single_choice' ? 'mcq' : rawType;
    if (!byType[t]) byType[t] = [];
    byType[t].push(q);
  }

  let total = 0;
  for (const [type, pool] of Object.entries(byType)) {
    let k = ppt[type];
    if (k === undefined && type === 'mcq') k = ppt['single_choice'];
    if (k === undefined && type === 'single_choice') k = ppt['mcq'];

    const countToTake = (k !== undefined && typeof k === 'number')
      ? Math.min(Math.max(0, k), pool.length)
      : pool.length;

    const takenItems = pool.slice(0, countToTake);
    for (const q of takenItems) {
      total += countSingleOrGroup(q);
    }
  }

  return total;
}

const SENSITIVE_META_KEYS = [
  'explanation',
  'answer',
  'correct_option',
  'correct_answer',
  'accepted_answers',
  'solution',
  'is_correct',
] as const;

/**
 * Strips all answer keys, correctness flags, and explanations before
 * serializing questions into client-side Astro islands or inline scripts.
 */
export function sanitizeQuestionsForClient(questions: ExamQuestion[]): ExamQuestion[] {
  return (questions || []).map((q) => {
    const sanitizedAnswers: Answer[] = (q.answers || []).map((a) => {
      const { is_correct: _ic, ...rest } = a;
      return rest as Answer;
    });

    let sanitizedMetadata: Question['metadata'] = null;
    if (q.metadata && typeof q.metadata === 'object') {
      const clonedMeta: Record<string, any> = { ...q.metadata };
      for (const key of SENSITIVE_META_KEYS) {
        delete clonedMeta[key];
      }
      if (Array.isArray(clonedMeta.questions)) {
        clonedMeta.questions = clonedMeta.questions.map((sq: any) => {
          if (!sq || typeof sq !== 'object') return sq;
          const cleanSq: Record<string, any> = { ...sq };
          for (const key of SENSITIVE_META_KEYS) {
            delete cleanSq[key];
          }
          return cleanSq;
        });
      }
      sanitizedMetadata = clonedMeta as Question['metadata'];
    }

    return {
      ...q,
      answer: null,
      explanation: null,
      answers: sanitizedAnswers,
      metadata: sanitizedMetadata,
    };
  });
}

export interface GradedAnswerDetail {
  question_id: string;
  question_index: number;
  question_type: string;
  selected_answer: any;
  selected_label: string;
  correct_label: string;
  is_correct: boolean;
  earned_score: number;
  max_score: number;
}

export interface GradeExamResult {
  score: number;
  maxScore: number;
  correctCount: number;
  totalCount: number;
  answeredCount: number;
  answerDetails: GradedAnswerDetail[];
  irtItems: Array<{ question: ExamQuestion; scoreFraction: number }>;
}

function normalizeMsqChoice(val: unknown): 'true' | 'false' | null {
  const s = String(val ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'đúng' || s === 'dung' || s === 'true' || s === 'đ' || s === 'd') return 'true';
  if (s === 'sai' || s === 'false' || s === 's') return 'false';
  return null;
}

/**
 * Shared grading engine used by both /api/attempts and /api/rooms/[code]/progress.
 * Matches Ministry of Education (THPT 2025) and V-SAT scoring rules identically.
 */
export function gradeExamAnswers(
  exam: Pick<Exam, 'exam_type' | 'settings'> & { subject?: Pick<Subject, 'name' | 'slug'> | null },
  shuffledExamQuestions: ExamQuestion[],
  answers: Record<string, any>
): GradeExamResult {
  const scoringCfg = getEffectiveExamScoring(exam);
  const isVsat = scoringCfg.isVsat;
  const ppq = scoringCfg.pointPerQuestion;
  const ppSa = scoringCfg.pointPerSa;

  let totalScore = 0;
  let correctCount = 0;
  let totalCount = 0;
  let answeredCount = 0;
  const irtItems: Array<{ question: ExamQuestion; scoreFraction: number }> = [];
  const answerDetails: GradedAnswerDetail[] = [];
  const optLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  shuffledExamQuestions.forEach((q, qIdx) => {
    const submitted = answers[q.id];
    const questionIndex = qIdx + 1;

    // Read / Listen / Cloze (read_cloze): each sub-question counts individually
    if (q.type === 'read' || q.type === 'list' || q.type === 'read_cloze') {
      const subs = (q.metadata && (q.metadata as any).questions) || [];
      let correctSubs = 0;
      let qEarned = 0;
      const selParts: string[] = [];
      const corrParts: string[] = [];
      totalCount += subs.length;
      subs.forEach((sq: any, i: number) => {
        const sel = submitted && typeof submitted === 'object' && !Array.isArray(submitted)
          ? (submitted as Record<string, string>)[String(i)]
          : undefined;
        if (sel !== undefined && String(sel).trim() !== '') {
          answeredCount++;
        }
        const corr = String(sq.correct_option || '').trim().toUpperCase();
        selParts.push(`${i + 1}:${sel ? String(sel).trim().toUpperCase() : '—'}`);
        corrParts.push(`${i + 1}:${corr || '—'}`);
        if (sel && String(sel).trim().toUpperCase() === corr) {
          const pts = isVsat ? 6 : ppq;
          totalScore += pts;
          qEarned += pts;
          correctSubs++;
        }
      });
      correctCount += correctSubs;
      const qMax = subs.length * (isVsat ? 6 : ppq);
      answerDetails.push({
        question_id: q.id,
        question_index: questionIndex,
        question_type: q.type,
        selected_answer: submitted ?? null,
        selected_label: selParts.join(', '),
        correct_label: corrParts.join(', '),
        is_correct: subs.length > 0 && correctSubs === subs.length,
        earned_score: Math.round(qEarned * 100) / 100,
        max_score: Math.round(qMax * 100) / 100,
      });
      irtItems.push({
        question: q,
        scoreFraction: subs.length > 0 ? (correctSubs / subs.length) : 0,
      });
      return;
    }

    // V-SAT matching: every left-side prompt maps to a letter
    if (q.type === 'matching') {
      const subs = (q.metadata as any)?.questions || [];
      let correctPairs = 0;
      let answeredPairs = 0;
      const selParts: string[] = [];
      const corrParts: string[] = [];
      totalCount += 1;
      subs.forEach((sq: any, i: number) => {
        const sel = submitted && typeof submitted === 'object' && !Array.isArray(submitted)
          ? String((submitted as Record<string, string>)[String(i)] || '').trim().toUpperCase()
          : '';
        if (sel) answeredPairs++;
        const corr = String(sq.correct_option || '').trim().toUpperCase();
        selParts.push(`${i + 1}:${sel || '—'}`);
        corrParts.push(`${i + 1}:${corr || '—'}`);
        if (sel && sel === corr) correctPairs++;
      });
      if (answeredPairs > 0) answeredCount += 1;
      const allCorrect = subs.length > 0 && correctPairs === subs.length;
      if (allCorrect) correctCount += 1;
      const qEarned = isVsat ? correctPairs * 1.5 : (allCorrect ? ppq : 0);
      const qMax = isVsat ? subs.length * 1.5 : ppq;
      if (submitted && typeof submitted === 'object' && !Array.isArray(submitted)) {
        totalScore += qEarned;
      }
      answerDetails.push({
        question_id: q.id,
        question_index: questionIndex,
        question_type: q.type,
        selected_answer: submitted ?? null,
        selected_label: selParts.join(', '),
        correct_label: corrParts.join(', '),
        is_correct: allCorrect,
        earned_score: Math.round(qEarned * 100) / 100,
        max_score: Math.round(qMax * 100) / 100,
      });
      irtItems.push({
        question: q,
        scoreFraction: subs.length > 0 ? (correctPairs / subs.length) : 0,
      });
      return;
    }

    // V-SAT English open cloze: each blank graded independently
    if (q.type === 'cloze_text') {
      const blanks = (q.metadata as any)?.questions || [];
      let correctBlanks = 0;
      let qEarned = 0;
      const selParts: string[] = [];
      const corrParts: string[] = [];
      totalCount += blanks.length;
      blanks.forEach((blank: any, i: number) => {
        const rawActual = submitted && typeof submitted === 'object' && !Array.isArray(submitted)
          ? String((submitted as Record<string, string>)[String(i)] || '').trim()
          : '';
        if (rawActual) answeredCount++;
        const actual = rawActual.toLowerCase();
        const accepted = (Array.isArray(blank.accepted_answers) ? blank.accepted_answers : [blank.correct_answer])
          .map((x: any) => String(x || '').trim().toLowerCase());
        selParts.push(`${i + 1}:${rawActual || '—'}`);
        corrParts.push(`${i + 1}:${String(blank.correct_answer || accepted[0] || '—')}`);
        if (actual && accepted.includes(actual)) {
          const pts = isVsat ? 6 : ppq;
          totalScore += pts;
          qEarned += pts;
          correctBlanks++;
        }
      });
      correctCount += correctBlanks;
      const qMax = blanks.length * (isVsat ? 6 : ppq);
      answerDetails.push({
        question_id: q.id,
        question_index: questionIndex,
        question_type: q.type,
        selected_answer: submitted ?? null,
        selected_label: selParts.join(', '),
        correct_label: corrParts.join(', '),
        is_correct: blanks.length > 0 && correctBlanks === blanks.length,
        earned_score: Math.round(qEarned * 100) / 100,
        max_score: Math.round(qMax * 100) / 100,
      });
      irtItems.push({
        question: q,
        scoreFraction: blanks.length > 0 ? (correctBlanks / blanks.length) : 0,
      });
      return;
    }

    totalCount += 1;
    const qAnswers = q.answers || [];
    const correctAnswers = qAnswers.filter(a => a.is_correct).map(a => a.id);
    const answerLetterById = new Map(
      qAnswers.map((a, idx) => [a.id, optLetters[idx] || String(idx + 1)])
    );
    const answerIdByLetter = new Map(
      qAnswers.map((a, idx) => [optLetters[idx] || String(idx + 1), a.id])
    );
    const correctLabelDefault = correctAnswers.map(id => answerLetterById.get(id) || id).join(', ');

    const isEmpty =
      submitted === undefined ||
      submitted === null ||
      submitted === '' ||
      (Array.isArray(submitted) && submitted.length === 0) ||
      (typeof submitted === 'object' && !Array.isArray(submitted) && Object.keys(submitted).length === 0);

    if (isEmpty) {
      const qMax = q.type === 'tl' ? 0 : q.type === 'msq' ? (isVsat ? 6 : 1) : q.type === 'sa' ? (isVsat ? 6 : ppSa) : (isVsat ? 6 : ppq);
      answerDetails.push({
        question_id: q.id,
        question_index: questionIndex,
        question_type: q.type,
        selected_answer: null,
        selected_label: 'Bỏ trống',
        correct_label: q.type === 'sa' ? String(q.answer || '') : q.type === 'msq'
          ? qAnswers.map((a, idx) => `${String.fromCharCode(97 + idx)}:${a.is_correct ? 'Đúng' : 'Sai'}`).join(', ')
          : correctLabelDefault,
        is_correct: false,
        earned_score: 0,
        max_score: qMax,
      });
      irtItems.push({ question: q, scoreFraction: 0 });
      return;
    }

    // Count as answered (for msq, only if at least one sub-item has a valid choice)
    if (q.type === 'msq') {
      const hasAnyMsq = typeof submitted === 'object' && submitted !== null &&
        qAnswers.some(a => normalizeMsqChoice((submitted as any)[a.id]) !== null);
      if (hasAnyMsq) answeredCount += 1;
    } else if (typeof submitted === 'string') {
      if (submitted.trim() !== '') answeredCount += 1;
    } else {
      answeredCount += 1;
    }

    let isCorrect = false;
    let qEarned = 0;
    let qMax = isVsat ? 6 : ppq;
    let selectedLabel = '';
    let correctLabel = correctLabelDefault;

    const resolveSelectedId = (rawVal: unknown): string => {
      const s = String(rawVal ?? '').trim();
      if (!s) return '';
      if (answerLetterById.has(s)) return s;
      // Fallback: client sent a bare option letter like 'A', 'B', ...
      const upper = s.replace(/\.$/, '').toUpperCase();
      if (answerIdByLetter.has(upper)) return answerIdByLetter.get(upper)!;
      return s;
    };

    if (!q.type || q.type === 'mcq' || q.type === 'single_choice' || q.type === 'true_false' || q.type === 'ordering') {
      const rawSelected = typeof submitted === 'string' ? submitted : (Array.isArray(submitted) ? submitted[0] : '');
      const selectedId = resolveSelectedId(rawSelected);
      selectedLabel = answerLetterById.get(selectedId) || String(rawSelected || '');
      if (selectedId && correctAnswers.includes(selectedId)) {
        isCorrect = true;
      }
      irtItems.push({ question: q, scoreFraction: isCorrect ? 1.0 : 0.0 });
    } else if (q.type === 'multiple_choice') {
      const rawSelectedArr = Array.isArray(submitted) ? submitted : [submitted];
      const selectedIds = [...new Set(rawSelectedArr.map(resolveSelectedId).filter(Boolean))];
      selectedLabel = selectedIds.map(id => answerLetterById.get(id) || id).join(', ');
      const allCorrectSelected = correctAnswers.every(id => selectedIds.includes(id));
      const noIncorrectSelected = selectedIds.every(id => correctAnswers.includes(id));
      if (allCorrectSelected && noIncorrectSelected && correctAnswers.length === selectedIds.length && correctAnswers.length > 0) {
        isCorrect = true;
      }
      irtItems.push({ question: q, scoreFraction: isCorrect ? 1.0 : 0.0 });
    } else if (q.type === 'msq') {
      qMax = isVsat ? 6 : 1;
      correctLabel = qAnswers
        .map((a, idx) => `${String.fromCharCode(97 + idx)}:${a.is_correct ? 'Đúng' : 'Sai'}`)
        .join(', ');
      let fraction = 0;
      if (typeof submitted === 'object' && submitted !== null) {
        let correctSubItems = 0;
        const selParts: string[] = [];
        qAnswers.forEach((a, idx) => {
          const rawChoice = (submitted as any)[a.id] ?? (submitted as any)[optLetters[idx]];
          const normChoice = normalizeMsqChoice(rawChoice);
          const expectedNorm = a.is_correct ? 'true' : 'false';
          selParts.push(`${String.fromCharCode(97 + idx)}:${normChoice === 'true' ? 'Đúng' : normChoice === 'false' ? 'Sai' : '—'}`);
          if (normChoice !== null && normChoice === expectedNorm) correctSubItems++;
        });
        selectedLabel = selParts.join(', ');
        fraction = qAnswers.length > 0 ? (correctSubItems / qAnswers.length) : 0;
        isCorrect = qAnswers.length > 0 && correctSubItems === qAnswers.length;
        if (isVsat) {
          const vsatTrueFalsePoints = [0, 1, 2, 3, 6];
          qEarned = vsatTrueFalsePoints[Math.min(correctSubItems, 4)] || 0;
          totalScore += qEarned;
        } else {
          // Chấm theo quy chế Bộ GD&ĐT: đúng 1 ý = 0.1đ, 2 ý = 0.25đ, 3 ý = 0.5đ, 4 ý = 1đ
          const moEdTrueFalsePoints = [0, 0.1, 0.25, 0.5, 1];
          qEarned = moEdTrueFalsePoints[Math.min(correctSubItems, 4)] || 0;
          totalScore += qEarned;
        }
      }
      irtItems.push({ question: q, scoreFraction: fraction });
    } else if (q.type === 'sa') {
      qMax = isVsat ? 6 : ppSa;
      selectedLabel = String(submitted || '').trim();
      correctLabel = String(q.answer || '');
      if (typeof submitted === 'string' && q.answer) {
        isCorrect = isShortAnswerMatch(submitted, q.answer);
      }
      irtItems.push({ question: q, scoreFraction: isCorrect ? 1.0 : 0.0 });
    } else if (q.type === 'tl') {
      qMax = 0;
      selectedLabel = typeof submitted === 'string' ? submitted.trim() : JSON.stringify(submitted);
      correctLabel = 'Tự luận (GV chấm)';
    }

    if (isCorrect) {
      correctCount += 1;
      if (q.type !== 'msq') {
        if (isVsat) {
          qEarned = 6;
          totalScore += 6;
        } else if (q.type === 'sa') {
          qEarned = ppSa;
          totalScore += ppSa;
        } else {
          qEarned = ppq;
          totalScore += ppq;
        }
      }
    }

    answerDetails.push({
      question_id: q.id,
      question_index: questionIndex,
      question_type: q.type,
      selected_answer: submitted ?? null,
      selected_label: selectedLabel || '—',
      correct_label: correctLabel || '—',
      is_correct: isCorrect,
      earned_score: Math.round(qEarned * 100) / 100,
      max_score: Math.round(qMax * 100) / 100,
    });
  });

  const score = Math.round(totalScore * 100) / 100;

  return {
    score,
    maxScore: scoringCfg.maxScore,
    correctCount,
    totalCount,
    answeredCount,
    answerDetails,
    irtItems,
  };
}

// ── Virtual Exam Room Timer Constants & Helpers ──────────────────────────────
export const ROOM_SUBMIT_TIME_GRACE_MS = 120_000;
export const ROOM_CLOSE_COLLECT_GRACE_MS = 35_000;

export function computeRoomRemainingSeconds(
  room: { status: string; activated_at?: string | null; exam_duration?: number | null },
  fallbackStartIso?: string | null,
  examDurationMinutes?: number | null,
  nowMs = Date.now()
): number {
  const durationMin = Math.max(1, Number(examDurationMinutes || room.exam_duration || 90));
  const durationSec = Math.round(durationMin * 60);
  if (room.status === 'waiting') return durationSec;
  const startIso = room.activated_at || fallbackStartIso || null;
  if (!startIso) return durationSec;
  const startMs = new Date(startIso).getTime();
  if (Number.isNaN(startMs)) return durationSec;
  const elapsedSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  return Math.max(0, durationSec - elapsedSec);
}
