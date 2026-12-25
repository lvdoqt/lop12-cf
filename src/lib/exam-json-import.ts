import { parseAiExamJson } from './ai-exam-prompts';

export interface ExamJsonBatchItem {
  question: {
    subject_id: string;
    content: string;
    explanation: string;
    difficulty: 'easy' | 'medium' | 'hard';
    type: string;
    answer: string | null;
    image_url: string | null;
    created_by: string;
    metadata?: Record<string, any>;
  };
  answers: Array<{ content: string; is_correct: boolean }>;
}

export interface ParsedExamJsonBatch {
  title?: string;
  batchItems: ExamJsonBatchItem[];
  saWarnings: string[];
}

export const SAMPLE_ROOM_EXAM_JSON = JSON.stringify(
  {
    title: 'Kiểm tra nhanh 15 phút - Toán 12',
    questions: [
      {
        type: 'single_choice',
        question: 'Đạo hàm của hàm số $y = x^3 - 3x + 2$ là:',
        option_a: "$y' = 3x^2 - 3$",
        option_b: "$y' = 3x^2 + 3$",
        option_c: "$y' = x^2 - 3$",
        option_d: "$y' = 3x^2 - 1$",
        correct_option: 'A',
        explanation: 'Áp dụng quy tắc $(x^n)\' = nx^{n-1}$ ta được $y\' = 3x^2 - 3$.',
        difficulty: 'easy',
      },
      {
        type: 'msq',
        question: 'Cho hàm số $y = x^2 - 4x + 3$. Xét tính đúng/sai của các mệnh đề sau:',
        options: [
          'Hàm số có giá trị nhỏ nhất bằng $-1$.',
          'Đồ thị hàm số đi qua điểm $(0; 3)$.',
          'Trục đối xứng của parabol là $x = -2$.',
          'Hàm số đồng biến trên $(2; +\\infty)$.',
        ],
        correct_option: 'A,B,D',
        explanation: 'Đỉnh parabol $I(2; -1)$, trục đối xứng $x = 2$, đồng biến trên $(2; +\\infty)$.',
        difficulty: 'medium',
      },
      {
        type: 'sa',
        question: 'Tìm giá trị của $x$ sao cho $2x - 6 = 0$.',
        correct_answer: '3',
        explanation: '$2x = 6 \\Rightarrow x = 3$.',
        difficulty: 'easy',
      },
    ],
  },
  null,
  2
);

const ALPHABET = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

const DIFFICULTY_MAP: Record<string, 'easy' | 'medium' | 'hard'> = {
  easy: 'easy',
  medium: 'medium',
  hard: 'hard',
  very_hard: 'hard',
  'dễ': 'easy',
  'trung bình': 'medium',
  'khó': 'hard',
  nb: 'easy',
  th: 'medium',
  vd: 'hard',
  vdc: 'hard',
};

const TYPE_MAP: Record<string, string> = {
  mcq: 'single_choice',
  single_choice: 'single_choice',
  msq: 'msq',
  multiple_choice: 'multiple_choice',
  tf_cluster: 'msq',
  true_false_multi: 'msq',
  tf: 'true_false',
  true_false: 'true_false',
  sa: 'sa',
  tl: 'tl',
  read: 'read',
  reading: 'read',
  list: 'list',
  read_cloze: 'read_cloze',
  ordering: 'ordering',
  matching: 'matching',
  cloze_text: 'cloze_text',
};

/**
 * Parses pasted JSON exam payload (AI-generated or manual) into batch items
 * compatible with `db.createQuestionsBatch()`.
 */
export function parseExamJsonToBatchItems(
  jsonRaw: string,
  options: { subjectId: string; createdBy: string; categoryId?: string | null }
): ParsedExamJsonBatch {
  const trimmed = (jsonRaw || '').trim();
  if (!trimmed) {
    throw new Error('Vui lòng nhập dữ liệu JSON đề thi.');
  }

  let parsedPayload: { title?: string; questions: any[]; saWarnings: string[] };
  try {
    parsedPayload = parseAiExamJson(trimmed);
  } catch (e: any) {
    throw new Error(`JSON không hợp lệ: ${e?.message || 'Vui lòng kiểm tra cú pháp.'}`);
  }

  let rawRootObj: any = null;
  try {
    rawRootObj = JSON.parse(trimmed);
  } catch {
    rawRootObj = null;
  }

  const rootQuestionTypeId =
    rawRootObj && !Array.isArray(rawRootObj) && typeof rawRootObj?.question_type_id === 'string'
      ? rawRootObj.question_type_id.trim()
      : undefined;

  const { subjectId, createdBy, categoryId } = options;
  const batchItems: ExamJsonBatchItem[] = [];

  for (const [idx, q] of parsedPayload.questions.entries()) {
    const rawType = String(q?.type || '').toLowerCase().trim();
    const qType = TYPE_MAP[rawType] || 'single_choice';
    const rawDiffKey = String(q?.difficulty_level || q?.difficulty || q?.cognitive_level || 'medium')
      .toLowerCase()
      .trim();
    const qDiff = DIFFICULTY_MAP[rawDiffKey] || 'medium';
    const qContent = String(q?.question ?? q?.content ?? '').trim();
    if (!qContent) {
      throw new Error(`Câu ${idx + 1}: thiếu trường "question" hoặc "content".`);
    }

    const qExpl = String(q?.explanation ?? q?.metadata?.explanation ?? '');
    const correctStr = String(q?.correct_option ?? q?.correct_answer ?? q?.answer ?? '').trim();
    const qImageUrl = typeof q?.image_url === 'string' && q.image_url.trim() ? q.image_url.trim() : null;
    const isDynamic = Boolean(q?.is_dynamic || q?.metadata?.is_dynamic);
    const qTypeId =
      (typeof q?.question_type_id === 'string' ? q.question_type_id.trim() : undefined) ||
      rootQuestionTypeId;
    const cognitiveLevel =
      typeof q?.cognitive_level === 'string' ? q.cognitive_level.toLowerCase().trim() : undefined;

    let answers: Array<{ content: string; is_correct: boolean }> = [];
    let metadata: Record<string, any> | undefined;

    if (qType === 'read' || qType === 'list' || qType === 'read_cloze') {
      const metaQuestions = Array.isArray(q?.metadata?.questions)
        ? q.metadata.questions
        : Array.isArray(q?.questions)
          ? q.questions
          : [];
      if (metaQuestions.length === 0) {
        throw new Error(`Câu ${idx + 1}: dạng ${qType} thiếu mảng questions.`);
      }
      const mappedQuestions = metaQuestions.map((sq: any) => {
        const out: Record<string, any> = {
          question: sq.question || sq.content || '',
          option_a: sq.option_a || '',
          option_b: sq.option_b || '',
          option_c: sq.option_c || '',
          option_d: sq.option_d || '',
          correct_option: String(sq.correct_option || '').toUpperCase(),
          ...(sq.explanation ? { explanation: sq.explanation } : {}),
        };
        if (sq.option_e) out.option_e = sq.option_e;
        if (sq.option_f) out.option_f = sq.option_f;
        return out;
      });
      const audioUrl = q?.metadata?.audio_url ? q.metadata.audio_url : undefined;
      metadata = {
        questions: mappedQuestions,
        ...(audioUrl ? { audio_url: audioUrl } : {}),
        ...(categoryId ? { category_id: categoryId } : {}),
      };
    } else if (qType === 'matching') {
      const metaQuestions = Array.isArray(q?.metadata?.questions)
        ? q.metadata.questions
        : Array.isArray(q?.questions)
          ? q.questions
          : [];
      const metaOptions = Array.isArray(q?.metadata?.options)
        ? q.metadata.options
        : Array.isArray(q?.options)
          ? q.options
          : [];
      metadata = {
        questions: metaQuestions,
        options: metaOptions,
        ...(categoryId ? { category_id: categoryId } : {}),
      };
    } else if (qType === 'cloze_text') {
      const metaQuestions = Array.isArray(q?.metadata?.questions)
        ? q.metadata.questions
        : Array.isArray(q?.questions)
          ? q.questions
          : [];
      metadata = {
        questions: metaQuestions,
        ...(categoryId ? { category_id: categoryId } : {}),
      };
    } else if (rawType === 'true_false_multi' && Array.isArray(q?.items)) {
      answers = q.items.map((item: any, i: number) => ({
        content: String(item?.statement ?? item?.content ?? '').trim() || `Mệnh đề ${ALPHABET[i] || i + 1}`,
        is_correct: item?.is_correct === true || String(item?.is_correct).toLowerCase() === 'true',
      }));
    } else if (Array.isArray(q?.answers)) {
      answers = q.answers.map((a: any) => ({
        content: a?.content ?? String(a),
        is_correct: Boolean(a?.is_correct || a?.isCorrect || false),
      }));
    } else if (Array.isArray(q?.options)) {
      const correctKeys = correctStr
        ? correctStr.split(',').map((k: string) => k.trim().replace(/\.$/, '').toUpperCase()).filter(Boolean)
        : [];
      answers = q.options.map((opt: any, i: number) => ({
        content: typeof opt === 'string' ? opt : String(opt?.content ?? opt ?? ''),
        is_correct: correctKeys.includes(ALPHABET[i]) || correctStr.toUpperCase() === ALPHABET[i],
      }));
    } else if (
      qType === 'single_choice' ||
      qType === 'multiple_choice' ||
      qType === 'msq' ||
      qType === 'ordering'
    ) {
      const opts = [
        { key: 'A', text: q?.option_a },
        { key: 'B', text: q?.option_b },
        { key: 'C', text: q?.option_c },
        { key: 'D', text: q?.option_d },
        { key: 'E', text: q?.option_e },
        { key: 'F', text: q?.option_f },
      ].filter(o => typeof o.text === 'string' && o.text.trim().length > 0);
      const correctKeys = correctStr
        ? correctStr.split(',').map((k: string) => k.trim().replace(/\.$/, '').toUpperCase()).filter(Boolean)
        : [];

      answers = opts.map(o => ({
        content: o.text,
        is_correct: correctKeys.includes(o.key),
      }));
    } else if (qType === 'true_false') {
      const upper = correctStr.toUpperCase();
      answers = [
        { content: 'Đúng', is_correct: upper === 'TRUE' || upper === 'Đ' || upper === 'ĐÚNG' || upper === 'A' },
        { content: 'Sai', is_correct: upper === 'FALSE' || upper === 'S' || upper === 'SAI' || upper === 'B' },
      ];
    }

    const extraMeta: Record<string, any> = {
      ...(q?.metadata && typeof q.metadata === 'object' ? q.metadata : {}),
      ...(metadata || {}),
      ...(categoryId ? { category_id: categoryId } : {}),
      ...(isDynamic ? { is_dynamic: true } : {}),
      ...(qTypeId ? { question_type_id: qTypeId } : {}),
      ...(cognitiveLevel ? { cognitive_level: cognitiveLevel } : {}),
    };

    batchItems.push({
      question: {
        subject_id: subjectId,
        content: qContent,
        explanation: qExpl,
        difficulty: qDiff,
        type: qType,
        answer: qType === 'sa' || qType === 'tl' ? correctStr : null,
        image_url: qImageUrl,
        created_by: createdBy,
        metadata: Object.keys(extraMeta).length > 0 ? extraMeta : undefined,
      },
      answers,
    });
  }

  return {
    title: parsedPayload.title,
    batchItems,
    saWarnings: parsedPayload.saWarnings || [],
  };
}
