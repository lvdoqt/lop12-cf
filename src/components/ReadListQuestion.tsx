import { memo, useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { marked } from 'marked';
import type { Question, Answer } from '../types';
import { enhanceExamScrollables } from '../lib/examMobile';

interface ReadListQuestionProps {
  question: Question & { answers: Answer[] };
  index: number;
  mode: 'take' | 'review';
  selectedAnswers?: Record<string, string> | null;
  onAnswer?: (parentId: string, subIndex: number, letter: string) => void;
  pointPerSub?: number;
}

const formatPts = (val: number) => String(Math.round(val * 100) / 100);

const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F'];

const parseMarkdownWithMath = (text: string = '', isInline = false) => {
  if (!text) return '';
  const mathBlocks: string[] = [];
  let mIndex = 0;
  const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]*?\$)/g;

  const textWithoutMath = text.replace(mathRegex, (match) => {
    mathBlocks.push(match);
    return `@@MATH_BLOCK_${mIndex++}@@`;
  });

  let html = (isInline ? marked.parseInline(textWithoutMath) : marked.parse(textWithoutMath)) as string;

  mathBlocks.forEach((block, i) => {
    html = html.replace(`@@MATH_BLOCK_${i}@@`, block);
  });

  return html;
};

// Keep KaTeX-owned DOM isolated from answer changes and the exam's timer ticks.
// Recreating dangerouslySetInnerHTML on those renders restores the raw LaTeX.
const MathContent = memo(function MathContent({ text, inline = false, as = 'div', className }: {
  text: string;
  inline?: boolean;
  as?: 'div' | 'span';
  className: string;
}) {
  const rootRef = useRef<HTMLDivElement & HTMLSpanElement>(null);
  const html = useMemo(() => ({ __html: parseMarkdownWithMath(text, inline) }), [text, inline]);

  useLayoutEffect(() => {
    let retryTimer: number | undefined;
    let cleanupScrollables: (() => void) | undefined;
    let attempts = 0;
    const renderMath = () => {
      if (!rootRef.current) return;
      const autoRender = (window as any).renderMathInElement;
      if (typeof autoRender !== 'function') {
        if (attempts++ < 20) retryTimer = window.setTimeout(renderMath, 150);
        return;
      }
      autoRender(rootRef.current, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true },
        ],
        throwOnError: false,
      });
      cleanupScrollables?.();
      cleanupScrollables = enhanceExamScrollables(rootRef.current);
    };
    // Render before paint when KaTeX is ready; retry if its CDN script is late.
    renderMath();
    if (!cleanupScrollables) {
      cleanupScrollables = enhanceExamScrollables(rootRef.current);
    }
    return () => {
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      cleanupScrollables?.();
    };
  }, [html, as]);

  const Tag = as;
  return <Tag ref={rootRef} className={className} dangerouslySetInnerHTML={html} />;
});

export default function ReadListQuestion({ question, index, mode, selectedAnswers, onAnswer, pointPerSub }: ReadListQuestionProps) {
  const subQuestions: any[] = (question.metadata as any)?.questions || [];
  const audioUrl = (question.metadata as any)?.audio_url;
  const isList = question.type === 'list';
  const isClozeRaw = question.type === 'read_cloze';
  const hasPlaceholders = useMemo(() => {
    if (!isClozeRaw) return false;
    if (/\(\d+\)/.test(question.content || '')) return true;
    for (const sq of subQuestions) {
      if (/\(\d+\)/.test(sq.question || '')) return true;
    }
    return false;
  }, [isClozeRaw, question.content, subQuestions]);
  const isCloze = isClozeRaw && hasPlaceholders;
  const typeLabel = isList ? 'Kỹ năng nghe' : isCloze ? 'Điền vào chỗ trống' : 'Đọc hiểu';
  // Màu sắc theo loại: indigo (read), teal (read_cloze), cyan (list)
  const headerGradient = isList
    ? 'from-cyan-50 to-blue-50 dark:from-cyan-950/30 dark:to-blue-950/30'
    : isCloze
    ? 'from-teal-50 to-cyan-50 dark:from-teal-950/30 dark:to-cyan-950/30'
    : 'from-indigo-50 to-purple-50 dark:from-indigo-950/30 dark:to-purple-950/30';
  const badgeBg = isList
    ? 'from-cyan-500 to-blue-600'
    : isCloze
    ? 'from-teal-500 to-cyan-600'
    : 'from-indigo-500 to-purple-600';
  const labelColor = isList
    ? 'text-cyan-700 dark:text-cyan-300'
    : isCloze
    ? 'text-teal-700 dark:text-teal-300'
    : 'text-indigo-700 dark:text-indigo-300';
  const borderColor = isList
    ? 'border-cyan-200/60 dark:border-cyan-900/40'
    : isCloze
    ? 'border-teal-200/60 dark:border-teal-900/40'
    : 'border-indigo-200/60 dark:border-indigo-900/40';
  const subDivider = isList
    ? 'border-cyan-100/70 dark:border-cyan-900/20'
    : isCloze
    ? 'border-teal-100/70 dark:border-teal-900/20'
    : 'border-indigo-100/70 dark:border-indigo-900/20';
  const subNumColor = isList
    ? 'text-cyan-500 dark:text-cyan-400'
    : isCloze
    ? 'text-teal-500 dark:text-teal-400'
    : 'text-indigo-500 dark:text-indigo-400';
  const selectedStyle = isList
    ? 'border-cyan-500 bg-cyan-50/60 dark:border-cyan-500/50 dark:bg-cyan-950/20 text-cyan-700 dark:text-cyan-400 ring-2 ring-cyan-400/40'
    : isCloze
    ? 'border-teal-500 bg-teal-50/60 dark:border-teal-500/50 dark:bg-teal-950/20 text-teal-700 dark:text-teal-400 ring-2 ring-teal-400/40'
    : 'border-indigo-500 bg-indigo-50/60 dark:border-indigo-500/50 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-400 ring-2 ring-indigo-400/40';
  const selectedLetterStyle = isList
    ? 'bg-cyan-600 border-transparent text-white'
    : isCloze
    ? 'bg-teal-600 border-transparent text-white'
    : 'bg-indigo-600 border-transparent text-white';

  const passage = useMemo(() => {
    let content = question.content || '';
    if (isCloze && subQuestions.length > 0) {
      const matches = Array.from(content.matchAll(/\((\d+)\)/g));
      const nums = Array.from(new Set(matches.map(m => parseInt(m[1], 10))));
      nums.sort((a, b) => a - b);
      
      const numMap = new Map<number, number>();
      for (let i = 0; i < Math.min(nums.length, subQuestions.length); i++) {
        numMap.set(nums[i], index + i);
      }

      content = content.replace(/\((\d+)\)/g, (match, p1) => {
        const num = parseInt(p1, 10);
        if (numMap.has(num)) {
          return `(${numMap.get(num)})`;
        }
        return match;
      });
    }
    return content;
  }, [question.content, isCloze, subQuestions.length, index]);
  const [selection, setSelection] = useState<Record<string, string>>(
    selectedAnswers && typeof selectedAnswers === 'object' ? { ...selectedAnswers } : {}
  );

  useEffect(() => {
    setSelection(selectedAnswers && typeof selectedAnswers === 'object' ? { ...selectedAnswers } : {});
  }, [selectedAnswers]);

  const handleClick = (subIdx: number, letter: string) => {
    if (mode !== 'take') return;
    const next = { ...selection, [subIdx]: letter };
    setSelection(next);
    onAnswer?.(question.id, subIdx, letter);
  };

  // Dùng layout 2 cột khi là bài đọc (không phải audio list)
  // Bên trái: bài đọc cố định (sticky + scroll riêng), bên phải: câu hỏi scroll
  const isTwoColumn = !isList && passage.trim().length > 0;

  const correctSubCount = subQuestions.reduce((acc, sq, i) => {
    const correctLetter = (sq.correct_option || '').toUpperCase();
    const sel = (selection[String(i)] || '').toUpperCase();
    return acc + (sel && sel === correctLetter ? 1 : 0);
  }, 0);
  const groupEarnedScore = pointPerSub !== undefined ? correctSubCount * pointPerSub : null;
  const groupMaxScore = pointPerSub !== undefined ? subQuestions.length * pointPerSub : null;

  return (
    <div
      id={`question-section-${index}`}
      className={`bg-white dark:bg-slate-900 border ${borderColor} rounded-2xl shadow-sm mb-6 overflow-hidden`}
    >
      {/* Header */}
      <div className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-gradient-to-r ${headerGradient}`}>
        <span className={`inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl text-sm font-extrabold ${mode === 'review' ? 'bg-blue-600' : `bg-gradient-to-br ${badgeBg}`} text-white shadow-sm`}>
          <span className="leading-none">{isCloze ? 'Nhóm' : 'Câu'} {index}{subQuestions.length > 1 ? ` – ${index + subQuestions.length - 1}` : ''}</span>
        </span>
        {mode === 'review' && groupEarnedScore !== null && groupMaxScore !== null ? (
          <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold border font-mono ${
            groupEarnedScore >= groupMaxScore && groupMaxScore > 0
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800/60'
              : groupEarnedScore > 0
                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800/60'
                : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/60'
          }`}>
            {groupEarnedScore > 0 ? `+${formatPts(groupEarnedScore)}` : '0'} / {formatPts(groupMaxScore)} điểm
          </span>
        ) : !isCloze ? (
          <div className="flex items-center gap-2">
            <span className={`text-xs font-semibold ${labelColor}`}>{typeLabel}</span>
          </div>
        ) : null}
      </div>

      {isTwoColumn ? (
        /* ── Layout 2 cột: trái = bài đọc, phải = câu hỏi
             Desktop (lg+): side-by-side, mỗi cột cuộn riêng, tối đa 80vh
             Mobile: bài đọc chiếm 42vh (nền riêng), câu hỏi bên dưới cuộn riêng ── */
        <div className="flex flex-col lg:flex-row lg:min-h-[400px]">
          {/* Cột trái / trên – bài đọc */}
          <div
            className={`lg:w-1/2 border-b lg:border-b-0 lg:border-r ${borderColor} overflow-y-auto
              h-[42vh] lg:h-auto
              ${isCloze
                ? 'bg-teal-50/70 dark:bg-teal-950/25'
                : 'bg-indigo-50/70 dark:bg-indigo-950/25'
              }`}
            style={{ maxHeight: '80vh' }}
          >
            <div className="p-4 lg:p-6">
              <p className={`text-[10px] font-bold uppercase tracking-wider mb-3 ${labelColor} opacity-70`}>
                📖 Bài đọc
              </p>
              <MathContent
                className="exam-rich-content min-w-0 text-sm md:text-base text-gray-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap select-text question-text [&_img]:max-w-full [&_img]:rounded-lg [&_img]:mx-auto [&_img]:my-3"
                text={passage}
              />
              {audioUrl && (
                <audio controls preload="none" className="w-full h-9 mt-4">
                  <source src={audioUrl} />
                </audio>
              )}
            </div>
          </div>

          {/* Cột phải / dưới – câu hỏi cuộn */}
          <div
            className="lg:w-1/2 overflow-y-auto flex-1"
            style={{ maxHeight: '80vh' }}
          >
            <div className="p-5 lg:p-6">
              <p className={`text-[10px] font-bold uppercase tracking-wider mb-3 ${labelColor} opacity-70`}>
                ✏️ Câu hỏi ({subQuestions.length} câu)
              </p>
              <ol className="space-y-4">
                {subQuestions.map((sq, i) => {
                  const correctLetter = (sq.correct_option || '').toUpperCase();
                  const sel = selection[String(i)];

                  let displayQuestion = sq.question || '';
                  if (isCloze) {
                    displayQuestion = displayQuestion.replace(/\((\d+)\)/g, `(${index + i})`);
                  }

                  return (
                    <li key={i} className={`border-t ${subDivider} pt-3 first:border-t-0 first:pt-0`}>
                      <div className="flex items-start justify-between gap-2 mb-2 min-w-0">
                        <p className="min-w-0 flex-1 text-sm md:text-base font-semibold text-gray-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                          <span className={`${mode === 'review' ? 'text-blue-600 dark:text-blue-400 font-extrabold' : subNumColor} mr-1`}>Câu {index + i}.</span>
                          <MathContent
                            as="span"
                            inline
                            className="exam-rich-content min-w-0 inline [&_img]:max-w-full [&_img]:rounded-md [&_img]:my-1"
                            text={displayQuestion}
                          />
                        </p>
                        {mode === 'review' && pointPerSub !== undefined && (
                          <span className={`shrink-0 px-2 py-0.5 rounded-md text-xs font-extrabold font-mono border ${
                            sel && sel.toUpperCase() === correctLetter
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800/60'
                              : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/60'
                          }`}>
                            {sel && sel.toUpperCase() === correctLetter ? `+${formatPts(pointPerSub)}đ` : '0đ'}
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {optionLetters.filter(l => sq['option_' + l.toLowerCase()]).map(l => {
                          const text = sq['option_' + l.toLowerCase()] || '';
                          const isCorrect = l === correctLetter;
                          const isSel = sel === l;

                          let optStyle = 'border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800/40 text-gray-700 dark:text-slate-300';
                          let letterStyle = 'bg-gray-100 border-gray-300 text-gray-500 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400';

                          if (mode === 'review') {
                            if (isCorrect) {
                              optStyle = 'border-emerald-500 bg-emerald-50/60 dark:border-emerald-500/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400';
                              letterStyle = 'bg-emerald-600 border-emerald-600 text-white';
                            } else if (isSel && !isCorrect) {
                              optStyle = 'border-rose-500 bg-rose-50/60 dark:border-rose-500/50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-400';
                              letterStyle = 'bg-rose-600 border-rose-600 text-white';
                            }
                          } else if (isSel) {
                            optStyle = selectedStyle;
                            letterStyle = selectedLetterStyle;
                          }

                          return (
                            <div
                              key={l}
                              onClick={() => handleClick(i, l)}
                              className={`flex items-center p-3.5 rounded-xl border-2 transition-all duration-150 select-none ${mode === 'take' ? 'cursor-pointer' : ''} ${optStyle}`}
                            >
                              <div className={`w-6 h-6 rounded-lg mr-3 flex items-center justify-center font-bold text-xs transition-colors border shrink-0 ${letterStyle}`}>
                                {l}
                              </div>
                              <MathContent className="exam-rich-content min-w-0 text-sm md:text-base font-medium flex-1" text={text} inline />
                              {mode === 'review' && isCorrect && (
                                <svg className="w-5 h-5 text-emerald-600 dark:text-emerald-400 ml-auto shrink-0" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                                </svg>
                              )}
                              {mode === 'review' && isSel && !isCorrect && (
                                <svg className="w-5 h-5 text-rose-600 dark:text-rose-400 ml-auto shrink-0" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 00-1.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                                </svg>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {mode === 'review' && sq.explanation && (
                        <div className="mt-2 p-3 rounded-xl bg-blue-50/40 border border-blue-100/30 dark:bg-slate-900/60 dark:border-slate-800/80">
                          <p className="text-xs font-bold text-blue-600 dark:text-blue-400 mb-1">💡 Giải thích:</p>
                          <MathContent
                            className="text-sm text-gray-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed"
                            text={sq.explanation}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </div>
      ) : (
        /* ── Layout 1 cột (list/audio hoặc không có bài đọc) ── */
        <div className="p-6 space-y-4">
          <MathContent
            className="exam-rich-content min-w-0 text-base md:text-lg font-semibold text-gray-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap select-none question-text [&_img]:max-w-full [&_img]:rounded-lg [&_img]:mx-auto [&_img]:my-3 [&_p]:inline"
            text={passage}
          />

          {audioUrl && (
            <audio controls preload="none" className="w-full h-9 mt-2">
              <source src={audioUrl} />
            </audio>
          )}

          <ol className="space-y-4 mt-3">
            {subQuestions.map((sq, i) => {
              const correctLetter = (sq.correct_option || '').toUpperCase();
              const sel = selection[String(i)];

              let displayQuestion = sq.question || '';
              if (isCloze) {
                displayQuestion = displayQuestion.replace(/\((\d+)\)/g, `(${index + i})`);
              }

              return (
                <li key={i} className={`border-t ${subDivider} pt-3 first:border-t-0 first:pt-0`}>
                  <div className="flex items-start justify-between gap-2 mb-2 min-w-0">
                    <p className="min-w-0 flex-1 text-sm md:text-base font-semibold text-gray-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                      <span className={`${mode === 'review' ? 'text-blue-600 dark:text-blue-400 font-extrabold' : subNumColor} mr-1`}>Câu {index + i}.</span>
                      <MathContent
                        as="span"
                        inline
                        className="exam-rich-content min-w-0 inline [&_img]:max-w-full [&_img]:rounded-md [&_img]:my-1"
                        text={displayQuestion}
                      />
                    </p>
                    {mode === 'review' && pointPerSub !== undefined && (
                      <span className={`shrink-0 px-2 py-0.5 rounded-md text-xs font-extrabold font-mono border ${
                        sel && sel.toUpperCase() === correctLetter
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800/60'
                          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/60'
                      }`}>
                        {sel && sel.toUpperCase() === correctLetter ? `+${formatPts(pointPerSub)}đ` : '0đ'}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {optionLetters.filter(l => sq['option_' + l.toLowerCase()]).map(l => {
                      const text = sq['option_' + l.toLowerCase()] || '';
                      const isCorrect = l === correctLetter;
                      const isSel = sel === l;

                      let optStyle = 'border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800/40 text-gray-700 dark:text-slate-300';
                      let letterStyle = 'bg-gray-100 border-gray-300 text-gray-500 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400';

                      if (mode === 'review') {
                        if (isCorrect) {
                          optStyle = 'border-emerald-500 bg-emerald-50/60 dark:border-emerald-500/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400';
                          letterStyle = 'bg-emerald-600 border-emerald-600 text-white';
                        } else if (isSel && !isCorrect) {
                          optStyle = 'border-rose-500 bg-rose-50/60 dark:border-rose-500/50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-400';
                          letterStyle = 'bg-rose-600 border-rose-600 text-white';
                        }
                      } else if (isSel) {
                        optStyle = selectedStyle;
                        letterStyle = selectedLetterStyle;
                      }

                      return (
                        <div
                          key={l}
                          onClick={() => handleClick(i, l)}
                          className={`flex items-center p-3.5 rounded-xl border-2 transition-all duration-150 select-none ${mode === 'take' ? 'cursor-pointer' : ''} ${optStyle}`}
                        >
                          <div className={`w-6 h-6 rounded-lg mr-3 flex items-center justify-center font-bold text-xs transition-colors border shrink-0 ${letterStyle}`}>
                            {l}
                          </div>
                          <MathContent className="exam-rich-content min-w-0 text-sm md:text-base font-medium flex-1" text={text} inline />
                          {mode === 'review' && isCorrect && (
                            <svg className="w-5 h-5 text-emerald-600 dark:text-emerald-400 ml-auto shrink-0" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                            </svg>
                          )}
                          {mode === 'review' && isSel && !isCorrect && (
                            <svg className="w-5 h-5 text-rose-600 dark:text-rose-400 ml-auto shrink-0" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 00-1.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                            </svg>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {mode === 'review' && sq.explanation && (
                    <div className="mt-2 p-3 rounded-xl bg-blue-50/40 border border-blue-100/30 dark:bg-slate-900/60 dark:border-slate-800/80">
                      <p className="text-xs font-bold text-blue-600 dark:text-blue-400 mb-1">💡 Giải thích:</p>
                      <MathContent
                        className="text-sm text-gray-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed"
                        text={sq.explanation}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
