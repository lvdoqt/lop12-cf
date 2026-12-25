import { useMemo, useRef, useLayoutEffect, memo } from 'react';
import { marked } from 'marked';
import type { Answer, Question } from '../types';
import { enhanceExamScrollables } from '../lib/examMobile';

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

const MathContent = memo(function MathContent({ text, inline = false, as = 'div', className }: {
  text: string;
  inline?: boolean;
  as?: 'div' | 'span';
  className?: string;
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

type Props = {
  question: Question & { answers: Answer[] };
  index: number;
  selected?: Record<string, string>;
  onAnswer?: (questionId: string, subIndex: number, letter: string) => void;
  mode?: 'take' | 'review';
  earnedScore?: number | null;
  maxScore?: number | null;
};

const formatPts = (val: number) => String(Math.round(val * 100) / 100);

export default function MatchingQuestion({ question, index, selected = {}, onAnswer, mode = 'take', earnedScore = null, maxScore = null }: Props) {
  const prompts = (question.metadata as any)?.questions || [];
  const options = (question.metadata as any)?.options || [];

  return <section id={`question-section-${index}`} className="overflow-hidden rounded-2xl border border-cyan-200 dark:border-cyan-800/60 bg-white dark:bg-slate-900 shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-2 bg-cyan-50 dark:bg-cyan-950/40 px-5 py-3">
      <strong className="rounded-xl bg-blue-600 px-3.5 py-1.5 text-sm font-extrabold text-white shadow-sm">Câu {index}</strong>
      <div className="flex items-center gap-2">
        {mode === 'review' && earnedScore !== null && maxScore !== null ? (
          <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold border font-mono ${
            earnedScore >= maxScore && maxScore > 0
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
              : earnedScore > 0
                ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
          }`}>
            {earnedScore > 0 ? `+${formatPts(earnedScore)}` : '0'} / {formatPts(maxScore)} điểm
          </span>
        ) : (
          <span className="text-xs font-bold uppercase tracking-wider text-cyan-800 dark:text-cyan-300">Ghép cặp</span>
        )}
      </div>
    </header>
    <div className="space-y-5 p-5 md:p-6">
      <MathContent className="exam-rich-content min-w-0 prose prose-sm dark:prose-invert max-w-none font-medium text-slate-800 dark:text-slate-100" text={question.content || ''} />
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">Nội dung cần ghép</p>
          {prompts.map((item: any, i: number) => <div className="grid grid-cols-[2rem_1fr_5rem] items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3" key={i}>
            <b className="text-cyan-700 dark:text-cyan-400">{i + 1}.</b>
            <MathContent as="span" inline className="exam-rich-content min-w-0 text-sm text-slate-700 dark:text-slate-200" text={item.question || item.content} />
            <select disabled={mode === 'review'} aria-label={`Đáp án ý ${i + 1}`} value={selected[String(i)] || ''} onChange={e => onAnswer?.(question.id, i, e.target.value)} className="rounded-lg border border-cyan-300 dark:border-cyan-700 bg-white dark:bg-slate-800 px-2 py-2 text-sm font-bold text-cyan-800 dark:text-cyan-200 outline-none focus:ring-2 focus:ring-cyan-300 disabled:opacity-100">
              <option value="">—</option>
              {options.map((opt: any, oi: number) => <option value={opt.key || String.fromCharCode(65 + oi)} key={oi}>{opt.key || String.fromCharCode(65 + oi)}</option>)}
            </select>
            {mode === 'review' && <small className="col-span-3 text-right font-bold text-emerald-700 dark:text-emerald-400">Đáp án: {item.correct_option}</small>}
          </div>)}
        </div>
        <div className="space-y-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
          <p className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">Phương án trả lời</p>
          {options.map((opt: any, i: number) => <div className="flex gap-3 rounded-lg bg-white dark:bg-slate-900 p-3 text-sm text-slate-800 dark:text-slate-200 shadow-sm border border-transparent dark:border-slate-700/60" key={i}>
            <b className="text-cyan-700 dark:text-cyan-400">{opt.key || String.fromCharCode(65 + i)}.</b>
            <MathContent as="span" inline className="exam-rich-content min-w-0 flex-1" text={opt.content || opt.text} />
          </div>)}
        </div>
      </div>
    </div>
  </section>;
}
