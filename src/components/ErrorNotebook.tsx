import { useEffect, useMemo, useRef, useState } from 'react';
import { parseMarkdownWithMath, renderMathInContainer } from '../lib/markdown';
import { enhanceExamScrollables } from '../lib/examMobile';
import { withBase } from '../lib/base';

export interface WrongAnswerItem {
  questionId: string;
  content: string;
  imageUrl: string | null;
  questionType: string;
  options: any;
  explanation: string | null;
  selectedLabel: string;
  correctLabel: string;
  wrongCount: number;
  lastWrongAt: string;
  examTitle: string;
  examSlug: string;
  attemptId: string;
  subjectId: string;
  subjectName: string;
  subjectSlug: string;
}

interface Props {
  userId: string;
  items: WrongAnswerItem[];
  subjects: Array<{ id: string; name: string; slug: string }>;
}

const TYPE_LABELS: Record<string, string> = {
  mcq: 'TN 4 lựa chọn',
  single_choice: 'TN 4 lựa chọn',
  multiple_choice: 'Chọn nhiều đáp án',
  msq: 'Đúng / Sai 4 ý',
  true_false: 'Đúng / Sai đơn',
  sa: 'Trả lời ngắn',
  read: 'Đọc hiểu',
  read_cloze: 'Đọc điền khuyết',
  cloze_text: 'Điền một từ',
  matching: 'Ghép cặp',
  list: 'Kỹ năng nghe',
  ordering: 'Sắp xếp',
};

function sanitizeHtmlSimple(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/href="(?:javascript|vbscript):[^"]*"/gi, 'href="#"');
}

function MathBlock({ text, className = '' }: { text: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => sanitizeHtmlSimple(parseMarkdownWithMath(text || '')), [text]);

  useEffect(() => {
    renderMathInContainer(ref.current);
    return enhanceExamScrollables(ref.current);
  }, [html]);

  return (
    <div
      ref={ref}
      className={`exam-rich-content min-w-0 max-w-full overflow-x-auto ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export default function ErrorNotebook({ userId, items, subjects }: Props) {
  const storageKey = `lop12_mastered_${userId}`;
  const [masteredIds, setMasteredIds] = useState<string[]>([]);
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'todo' | 'mastered' | 'all'>('todo');
  const [search, setSearch] = useState<string>('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [mode, setMode] = useState<'list' | 'flashcard'>('list');
  const [flashIdx, setFlashIdx] = useState(0);
  const [flashFlipped, setFlashFlipped] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setMasteredIds(parsed.filter((x) => typeof x === 'string'));
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  const masteredSet = useMemo(() => new Set(masteredIds), [masteredIds]);

  const toggleMastered = (questionId: string) => {
    setMasteredIds((prev) => {
      const next = prev.includes(questionId)
        ? prev.filter((id) => id !== questionId)
        : [...prev, questionId];
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  const toggleReveal = (questionId: string) => {
    setRevealedIds((prev) => ({ ...prev, [questionId]: !prev[questionId] }));
  };

  const availableSubjects = useMemo(() => {
    const ids = new Set(items.map((it) => it.subjectId).filter(Boolean));
    return subjects.filter((s) => ids.has(s.id));
  }, [items, subjects]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (subjectFilter !== 'all' && it.subjectId !== subjectFilter) return false;
      const isMastered = masteredSet.has(it.questionId);
      if (statusFilter === 'todo' && isMastered) return false;
      if (statusFilter === 'mastered' && !isMastered) return false;
      if (q) {
        const hay = `${it.content} ${it.examTitle} ${it.subjectName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, subjectFilter, statusFilter, search, masteredSet]);

  const todoItems = useMemo(
    () => items.filter((it) => !masteredSet.has(it.questionId) && (subjectFilter === 'all' || it.subjectId === subjectFilter)),
    [items, masteredSet, subjectFilter]
  );

  const todoCount = items.filter((it) => !masteredSet.has(it.questionId)).length;
  const masteredCount = items.filter((it) => masteredSet.has(it.questionId)).length;
  const weakSubjectCount = new Set(
    items.filter((it) => !masteredSet.has(it.questionId)).map((it) => it.subjectId).filter(Boolean)
  ).size;

  const activeFlashItem = todoItems.length > 0 ? todoItems[flashIdx % todoItems.length] : null;

  const handleForumAsk = (item: WrongAnswerItem) => {
    const cleanSnippet = item.content.replace(/\s+/g, ' ').replace(/[#*`]/g, '').trim().slice(0, 120);
    const title = `Hỏi về câu sai (${item.subjectName}): ${cleanSnippet}`;
    return withBase(`/forum/dang-bai?title=${encodeURIComponent(title)}`);
  };

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-3xl flex items-center justify-center">
          🎉
        </div>
        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Chưa có lỗi sai nào cần ôn!</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
          Khi bạn hoàn thành các đề thi có mở đáp án chi tiết, mọi câu làm sai sẽ tự động được lưu vào đây để bạn ôn lại bất cứ lúc nào.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a href={withBase('/de-thi')} className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition">
            Làm đề thi thử →
          </a>
          <a href={withBase('/ly-thuyet')} className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold transition">
            Ôn lý thuyết 12
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-rose-200/70 dark:border-rose-900/40 bg-rose-50/70 dark:bg-rose-950/20 p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">Cần ôn lại</p>
          <p className="text-3xl font-black text-rose-700 dark:text-rose-300 mt-1">{todoCount}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200/70 dark:border-emerald-900/40 bg-emerald-50/70 dark:bg-emerald-950/20 p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Đã nắm vững</p>
          <p className="text-3xl font-black text-emerald-700 dark:text-emerald-300 mt-1">{masteredCount}</p>
        </div>
        <div className="rounded-2xl border border-amber-200/70 dark:border-amber-900/40 bg-amber-50/70 dark:bg-amber-950/20 p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">Môn cần củng cố</p>
          <p className="text-3xl font-black text-amber-700 dark:text-amber-300 mt-1">{weakSubjectCount}</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value);
              setFlashIdx(0);
              setFlashFlipped(false);
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="all">Tất cả môn ({items.length})</option>
            {availableSubjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'todo' | 'mastered' | 'all')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="todo">Cần ôn ({todoCount})</option>
            <option value="mastered">Đã nắm vững ({masteredCount})</option>
            <option value="all">Tất cả ({items.length})</option>
          </select>

          <input
            type="search"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
            placeholder="Tìm từ khóa, tên đề..."
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/30 min-w-[180px]"
          />
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setMode('list')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              mode === 'list'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Danh sách ôn tập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('flashcard');
              setFlashIdx(0);
              setFlashFlipped(false);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              mode === 'flashcard'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Luyện Flashcard ({todoItems.length})
          </button>
        </div>
      </div>

      {/* Flashcard Mode */}
      {mode === 'flashcard' ? (
        !activeFlashItem ? (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/70 dark:bg-emerald-950/20 p-10 text-center space-y-3">
            <div className="text-4xl">🏆</div>
            <h3 className="text-lg font-extrabold text-emerald-800 dark:text-emerald-300">
              Bạn đã nắm vững hết các câu sai trong bộ lọc này!
            </h3>
            <p className="text-xs text-emerald-700/80 dark:text-emerald-400/80">
              Chuyển sang môn khác hoặc làm thêm đề thi để tiếp tục rèn luyện.
            </p>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto min-w-0 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                  {activeFlashItem.subjectName}
                </span>
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                  {TYPE_LABELS[activeFlashItem.questionType] || activeFlashItem.questionType}
                </span>
                {activeFlashItem.wrongCount > 1 && (
                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300">
                    Sai {activeFlashItem.wrongCount} lần
                  </span>
                )}
              </div>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                Thẻ {(flashIdx % todoItems.length) + 1} / {todoItems.length}
              </span>
            </div>

            <div className="p-6 md:p-8 space-y-5">
              <MathBlock
                text={activeFlashItem.content}
                className="prose dark:prose-invert max-w-none text-base leading-relaxed text-slate-800 dark:text-slate-100"
              />

              {activeFlashItem.imageUrl && (
                <img
                  src={activeFlashItem.imageUrl}
                  alt="Hình minh họa câu hỏi"
                  className="max-h-72 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
                />
              )}

              {Array.isArray(activeFlashItem.options) && activeFlashItem.options.length > 0 && (
                <ul className="space-y-2 pt-2">
                  {activeFlashItem.options.map((opt: any, i: number) => (
                    <li
                      key={i}
                      className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-200 flex items-start gap-2.5"
                    >
                      <span className="font-bold text-blue-600 dark:text-blue-400 shrink-0">
                        {String.fromCharCode(65 + i)}.
                      </span>
                      <MathBlock text={typeof opt === 'string' ? opt : String(opt?.content || '')} className="min-w-0 flex-1" />
                    </li>
                  ))}
                </ul>
              )}

              {flashFlipped && (
                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/20 p-5 space-y-3">
                  <div className="flex flex-wrap gap-4 text-sm">
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      Bạn từng chọn: <strong>{activeFlashItem.selectedLabel}</strong>
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                      Đáp án đúng: <strong>{activeFlashItem.correctLabel}</strong>
                    </span>
                  </div>
                  {activeFlashItem.explanation && (
                    <div className="pt-3 border-t border-emerald-200/70 dark:border-emerald-900/40">
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1.5">
                        Lời giải chi tiết
                      </p>
                      <MathBlock
                        text={activeFlashItem.explanation}
                        className="prose prose-sm dark:prose-invert max-w-none text-slate-700 dark:text-slate-200"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFlashFlipped((f) => !f)}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition"
                >
                  {flashFlipped ? 'Ẩn đáp án' : 'Lật xem đáp án'}
                </button>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFlashFlipped(false);
                      setFlashIdx((i) => i + 1);
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold transition"
                  >
                    Ôn lại sau →
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleMastered(activeFlashItem.questionId);
                      setFlashFlipped(false);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition"
                  >
                    ✓ Đã nắm vững
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      ) : (
        /* List Mode */
        filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Không có câu hỏi nào khớp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="space-y-4">
            {filteredItems.map((item) => {
              const isMastered = masteredSet.has(item.questionId);
              const isRevealed = Boolean(revealedIds[item.questionId]);
              return (
                <article
                  key={item.questionId}
                  className={`min-w-0 overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 p-4 sm:p-5 md:p-6 shadow-sm transition ${
                    isMastered
                      ? 'border-emerald-200/80 dark:border-emerald-900/50 opacity-85'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/40">
                        {item.subjectName}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {TYPE_LABELS[item.questionType] || item.questionType}
                      </span>
                      {item.wrongCount > 1 && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/40">
                          Sai {item.wrongCount} lần
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      {new Date(item.lastWrongAt).toLocaleDateString('vi-VN')} · {item.examTitle}
                    </span>
                  </div>

                  <MathBlock
                    text={item.content}
                    className="prose prose-sm md:prose-base dark:prose-invert max-w-none text-slate-800 dark:text-slate-100 mb-3"
                  />

                  {item.imageUrl && (
                    <img
                      src={item.imageUrl}
                      alt="Hình minh họa câu hỏi"
                      className="max-h-60 rounded-xl border border-slate-200 dark:border-slate-700 mb-3 object-contain"
                    />
                  )}

                  {Array.isArray(item.options) && item.options.length > 0 && (
                    <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-4">
                      {item.options.map((opt: any, i: number) => (
                        <li
                          key={i}
                          className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 px-3 py-2 text-xs md:text-sm text-slate-700 dark:text-slate-300 flex items-start gap-2"
                        >
                          <span className="font-bold text-slate-500 shrink-0">{String.fromCharCode(65 + i)}.</span>
                          <MathBlock text={typeof opt === 'string' ? opt : String(opt?.content || '')} className="min-w-0 flex-1" />
                        </li>
                      ))}
                    </ul>
                  )}

                  {isRevealed && (
                    <div className="mb-4 rounded-xl border border-emerald-200/70 dark:border-emerald-900/40 bg-emerald-50/60 dark:bg-emerald-950/20 p-4 space-y-2">
                      <div className="flex flex-wrap gap-4 text-xs md:text-sm">
                        <span className="text-rose-600 dark:text-rose-400">
                          Chọn sai: <strong>{item.selectedLabel}</strong>
                        </span>
                        <span className="text-emerald-700 dark:text-emerald-300">
                          Đáp án đúng: <strong>{item.correctLabel}</strong>
                        </span>
                      </div>
                      {item.explanation && (
                        <MathBlock
                          text={item.explanation}
                          className="prose prose-sm dark:prose-invert max-w-none text-slate-700 dark:text-slate-200 pt-2 border-t border-emerald-200/60 dark:border-emerald-900/30"
                        />
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleReveal(item.questionId)}
                        className="px-3.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-xs font-bold transition"
                      >
                        {isRevealed ? 'Ẩn đáp án' : 'Hiện đáp án & lời giải'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleMastered(item.questionId)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                          isMastered
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isMastered ? '✓ Đã nắm vững' : 'Đánh dấu đã hiểu'}
                      </button>
                    </div>

                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <a
                        href={withBase(`/exams/${item.examSlug}/result/${item.attemptId}`)}
                        className="text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 transition"
                      >
                        Xem bài thi gốc
                      </a>
                      <a
                        href={handleForumAsk(item)}
                        className="text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 transition"
                      >
                        Hỏi trên Diễn đàn →
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
