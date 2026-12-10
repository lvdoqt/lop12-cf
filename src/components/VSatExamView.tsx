import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Answer, Question } from '../types';
import QuestionCard from './QuestionCard';
import ReadListQuestion from './ReadListQuestion';
import MatchingQuestion from './MatchingQuestion';
import ClozeTextQuestion from './ClozeTextQuestion';
import { withBase } from '../lib/base';
import { submitAttemptWithRetry } from '../lib/examSubmit';

type Q = Question & { answers: Answer[] };
type Props = { exam: { slug: string; title: string; duration: number }; attempt: { id: string }; questions: Q[]; initialSeconds: number; practiceMode?: boolean; startedAt?: string };
type AnswerMap = Record<string, string | string[] | Record<string, string>>;

const labels: Record<string, string> = { mcq: 'Chọn đáp án', msq: 'Đúng / Sai', read: 'Chọn đáp án', single_choice: 'Chọn đáp án', matching: 'Ghép cặp', sa: 'Trả lời ngắn', cloze_text: 'Điền một từ' };

const typeColors: Record<string, { done: string, todo: string }> = {
  mcq: { done: 'border-green-600 bg-green-600 text-white', todo: 'border-green-300 bg-white text-green-700' },
  single_choice: { done: 'border-green-600 bg-green-600 text-white', todo: 'border-green-300 bg-white text-green-700' },
  multiple_choice: { done: 'border-blue-600 bg-blue-600 text-white', todo: 'border-blue-300 bg-white text-blue-700' },
  msq: { done: 'border-violet-600 bg-violet-600 text-white', todo: 'border-violet-300 bg-white text-violet-700' },
  sa: { done: 'border-amber-500 bg-amber-500 text-white', todo: 'border-amber-300 bg-white text-amber-700' },
  tl: { done: 'border-emerald-600 bg-emerald-600 text-white', todo: 'border-emerald-300 bg-white text-emerald-700' },
  true_false: { done: 'border-orange-500 bg-orange-500 text-white', todo: 'border-orange-300 bg-white text-orange-700' },
  matching: { done: 'border-cyan-600 bg-cyan-600 text-white', todo: 'border-cyan-300 bg-white text-cyan-700' },
  cloze_text: { done: 'border-amber-600 bg-amber-600 text-white', todo: 'border-amber-300 bg-white text-amber-700' },
  read: { done: 'border-indigo-600 bg-indigo-600 text-white', todo: 'border-indigo-300 bg-white text-indigo-700' },
  list: { done: 'border-cyan-600 bg-cyan-600 text-white', todo: 'border-cyan-300 bg-white text-cyan-700' },
  read_cloze: { done: 'border-teal-600 bg-teal-600 text-white', todo: 'border-teal-300 bg-white text-teal-700' },
  default: { done: 'border-sky-700 bg-sky-700 text-white', todo: 'border-slate-300 bg-white text-slate-600' }
};

export default function VSatExamView({ exam, attempt, questions, initialSeconds, practiceMode = false, startedAt }: Props) {
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [time, setTime] = useState(initialSeconds);
  const [submitting, setSubmitting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [tabSwitches, setTabSwitches] = useState(0);
  const [warningInfo, setWarningInfo] = useState<{ count: number; autoSubmit: boolean } | null>(null);
  const tabSwitchesRef = useRef(0);
  const isAwayRef = useRef(false);
  const lastAwayTimeRef = useRef(0);
  const submitRef = useRef<() => void>(() => undefined);
  const isSubmittingRef = useRef(false);

  // Khôi phục bản nháp bài làm từ localStorage (chỉ cho bài thi tính điểm)
  useEffect(() => {
    if (practiceMode) return;
    try {
      const raw = localStorage.getItem(`exam_draft_${attempt.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
          setAnswers(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [attempt.id, practiceMode]);

  useEffect(() => {
    if (practiceMode || Object.keys(answers).length === 0) return;
    try {
      localStorage.setItem(`exam_draft_${attempt.id}`, JSON.stringify(answers));
    } catch {
      // ignore storage quota errors
    }
  }, [answers, attempt.id, practiceMode]);
  const indexed = useMemo(() => {
    let current = 1;
    return questions.map(q => {
      const displayIndex = current;
      const itemCount = q.type === 'read' || q.type === 'cloze_text' ? ((q.metadata as any)?.questions?.length || 1) : 1;
      current += itemCount;
      return { ...q, displayIndex, itemCount };
    });
  }, [questions]);
  const answered = useMemo(() => indexed.reduce((total, q) => {
    const a = answers[q.id];
    if ((q.type === 'read' || q.type === 'cloze_text') && a && typeof a === 'object' && !Array.isArray(a)) return total + Object.values(a).filter(Boolean).length;
    if (q.type === 'msq') return total + (a && typeof a === 'object' && Object.keys(a).length === q.answers.length ? 1 : 0);
    if (q.type === 'matching') return total + (a && typeof a === 'object' && Object.keys(a).length === ((q.metadata as any)?.questions?.length || 0) ? 1 : 0);
    return total + (a !== undefined && a !== '' ? 1 : 0);
  }, 0), [answers, indexed]);
  const totalItems = useMemo(() => indexed.reduce((n, q) => n + q.itemCount, 0), [indexed]);

  const setAnswer = useCallback((id: string, value: any) => setAnswers(a => ({ ...a, [id]: value })), []);
  const setSubAnswer = useCallback((id: string, i: number, value: string) => setAnswers(a => ({ ...a, [id]: { ...(typeof a[id] === 'object' && !Array.isArray(a[id]) ? a[id] as object : {}), [i]: value } })), []);
  const submit = useCallback(async (auto = false) => {
    if (submitting) return;
    setSubmitting(true); setConfirm(false); setError('');
    if (practiceMode) {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = withBase(`/exams/${exam.slug}/result/practice`);
      const fields: Record<string, string> = {
        seed: attempt.id,
        started_at: startedAt || new Date().toISOString(),
        answers: JSON.stringify(answers),
      };
      Object.entries(fields).forEach(([k, v]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = k;
        input.value = v;
        form.appendChild(input);
      });
      document.body.appendChild(form);
      isSubmittingRef.current = true;
      form.submit();
      return;
    }

    // Khi hết giờ hoặc vi phạm rời tab, rải đều request trong 0–3.5s để tránh dồn 100+ máy cùng 1 giây
    if (auto) {
      const jitterMs = Math.floor(Math.random() * 3500);
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
    }

    const result = await submitAttemptWithRetry({
      attemptId: attempt.id,
      answers,
      tabSwitches: tabSwitchesRef.current,
    });

    if (result.ok) {
      try {
        localStorage.removeItem(`exam_draft_${attempt.id}`);
      } catch {
        // ignore storage errors
      }
      isSubmittingRef.current = true;
      location.href = withBase(`/exams/${exam.slug}/result/${attempt.id}`);
    } else {
      setError(result.message || 'Không thể nộp bài.');
      setSubmitting(false);
    }
  }, [answers, attempt.id, exam.slug, submitting, practiceMode, startedAt]);
  submitRef.current = () => submit(true);

  // Giám sát chuyển tab / rời cửa sổ (chỉ bật ở chế độ Đề thi lấy điểm)
  useEffect(() => {
    if (practiceMode) return;
    const handleLeave = () => {
      const now = Date.now();
      if (now - lastAwayTimeRef.current < 800) return;
      if (submitting) return;

      if (!isAwayRef.current) {
        isAwayRef.current = true;
        lastAwayTimeRef.current = now;
        const newCount = tabSwitchesRef.current + 1;
        tabSwitchesRef.current = newCount;
        setTabSwitches(newCount);
      }
    };

    const handleReturn = () => {
      if (isAwayRef.current) {
        isAwayRef.current = false;
        const currentCount = tabSwitchesRef.current;
        if (currentCount >= 3) {
          setWarningInfo({ count: currentCount, autoSubmit: true });
          setTimeout(() => {
            submitRef.current();
          }, 1800);
        } else {
          setWarningInfo({ count: currentCount, autoSubmit: false });
        }
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') handleLeave();
      else if (document.visibilityState === 'visible') handleReturn();
    };

    const handleBlur = () => handleLeave();
    const handleFocus = () => handleReturn();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, [submitting]);

  useEffect(() => { const t = setInterval(() => setTime(v => { if (v <= 1) { clearInterval(t); submitRef.current(); return 0; } return v - 1; }), 1000); return () => clearInterval(t); }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isSubmittingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const mm = String(Math.floor(time / 60)).padStart(2, '0');
  const ss = String(time % 60).padStart(2, '0');
  return <div className="min-h-screen bg-[#edf2f5] -mx-2.5 -my-2 md:-mx-8 md:-my-8">
    <header className="sticky top-0 z-30 border-b border-slate-300 bg-white shadow-sm">
      <div className="mx-auto flex max-w-[1500px] items-center gap-4 px-4 py-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-[#075985] text-sm font-black text-white">V</div>
        <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[.18em] text-sky-700">Kỳ thi V-SAT · Mô phỏng trên máy tính</p><h1 className="truncate text-sm font-bold text-slate-800 md:text-base">{exam.title}</h1></div>
        {!practiceMode && (
          <div className={`rounded-lg border px-3 py-1.5 text-center ${tabSwitches === 0 ? 'border-slate-200 bg-slate-50 text-slate-700' : tabSwitches < 3 ? 'border-amber-300 bg-amber-50 text-amber-800 font-bold' : 'border-red-300 bg-red-100 text-red-700 font-extrabold animate-pulse'}`}>
            <small className="block text-[9px] font-bold uppercase">Rời tab</small>
            <b className="font-mono text-base">{tabSwitches}/3</b>
          </div>
        )}
        <div className={`rounded-lg border px-4 py-2 text-center ${time < 300 ? 'border-red-300 bg-red-50 text-red-700' : 'border-sky-200 bg-sky-50 text-sky-900'}`}><small className="block text-[9px] font-bold uppercase">Thời gian còn lại</small><b className="font-mono text-xl">{mm}:{ss}</b></div>
      </div>
    </header>
    <main className="mx-auto grid max-w-[1500px] gap-5 p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="space-y-5 min-w-0">
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900"><b>Hướng dẫn:</b> Chọn câu ở bảng bên phải để di chuyển. Câu Đúng/Sai cần trả lời đủ mọi mệnh đề; câu Ghép cặp chọn một chữ cái cho từng ý. Bài tự nộp khi hết giờ.</div>
        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-bold text-red-700">{error}</div>}
        {indexed.map(q => q.type === 'matching' ? <MatchingQuestion key={q.id} question={q} index={q.displayIndex} selected={answers[q.id] as Record<string,string>} onAnswer={setSubAnswer} /> : q.type === 'cloze_text' ? <ClozeTextQuestion key={q.id} question={q} index={q.displayIndex} selected={answers[q.id] as Record<string,string>} onAnswer={setSubAnswer} /> : q.type === 'read' ? <ReadListQuestion key={q.id} question={q} index={q.displayIndex} mode="take" selectedAnswers={answers[q.id] as Record<string,string>} onAnswer={setSubAnswer} /> : <QuestionCard key={q.id} question={q} index={q.displayIndex} mode="take" selectedAnswer={answers[q.id]} onAnswer={setAnswer} sectionKey={q.type === 'msq' ? 'msq' : q.type === 'sa' ? 'sa' : 'mcq'} />)}
      </div>
      <aside className="h-fit rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-24">
        <div className="mb-3 flex justify-between text-sm"><b>Phiếu trả lời</b><span className="text-slate-500">{answered}/{totalItems} câu</span></div>
        <div className="mb-5 grid grid-cols-5 gap-2">{indexed.flatMap(q => Array.from({ length: q.itemCount }, (_, i) => { const a = answers[q.id]; const done = q.itemCount === 1 ? Boolean(a) : Boolean(a && typeof a === 'object' && !Array.isArray(a) && (a as Record<string,string>)[String(i)]); const colors = typeColors[q.type] || typeColors.default; return <a href={`#question-section-${q.displayIndex}`} title={labels[q.type]} key={`${q.id}-${i}`} className={`grid h-9 place-items-center rounded-md border text-xs font-bold transition-colors ${done ? colors.done : colors.todo}`}>{q.displayIndex + i}</a>; }))}</div>
        <div className="mb-4 space-y-1 border-t pt-3 text-xs text-slate-500">{Object.entries(labels).filter(([k]) => indexed.some(q => q.type === k)).map(([k,v]) => <p><span className="font-bold text-slate-700">{indexed.filter(q => q.type === k).length}</span> {v}</p>)}</div>
        <button onClick={() => setConfirm(true)} disabled={submitting} className="w-full rounded-lg bg-[#075985] px-4 py-3 text-sm font-bold text-white hover:bg-sky-800 disabled:opacity-60">{submitting ? 'Đang nộp bài…' : 'NỘP BÀI'}</button>
      </aside>
    </main>
    {confirm && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4"><div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"><h2 className="text-lg font-bold">Xác nhận nộp bài?</h2><p className="mt-2 text-sm text-slate-600">Bạn đã hoàn thành {answered}/{totalItems} câu. Sau khi nộp sẽ không thể sửa đáp án.</p><div className="mt-5 flex justify-end gap-3"><button onClick={() => setConfirm(false)} className="rounded-lg border px-4 py-2 text-sm font-bold">Làm tiếp</button><button onClick={() => submit(false)} className="rounded-lg bg-sky-800 px-4 py-2 text-sm font-bold text-white">Xác nhận nộp</button></div></div></div>}
    {warningInfo && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
        <div className="bg-white rounded-3xl border-2 border-rose-500 shadow-2xl p-6 md:p-8 max-w-md w-full text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-3xl">⚠️</div>
          <div>
            <span className="inline-block px-3 py-1 rounded-full text-xs font-extrabold uppercase bg-rose-100 text-rose-700 mb-2">Cảnh báo giám sát thi ({warningInfo.count}/3)</span>
            <h3 className="text-xl font-black text-gray-900">{warningInfo.autoSubmit ? 'ĐÃ ĐẠT GIỚI HẠN VI PHẠM!' : 'BẠN VỪA RỜI KHỎI BÀI THI!'}</h3>
          </div>
          <p className="text-sm text-gray-600 leading-relaxed font-medium">
            {warningInfo.autoSubmit
              ? 'Bạn đã chuyển tab quá 3 lần. Hệ thống đang tiến hành tự động nộp bài!'
              : 'Hệ thống phát hiện bạn vừa chuyển tab hoặc thu nhỏ cửa sổ. Hành vi này đã được lưu vào nhật ký. Nếu vi phạm quá 3 lần, bài thi sẽ tự động bị thu hồi!'}
          </p>
          {!warningInfo.autoSubmit ? (
            <button type="button" onClick={() => setWarningInfo(null)} className="w-full py-3.5 px-6 rounded-xl bg-sky-800 hover:bg-sky-900 text-white font-bold text-sm shadow-lg transition">Tôi cam kết quay lại làm bài</button>
          ) : (
            <div className="text-sm font-bold text-rose-600">Đang nộp bài...</div>
          )}
        </div>
      </div>
    )}
  </div>;
}
