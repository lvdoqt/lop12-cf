import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { Answer, Exam, ExamSettings, Question, RoomParticipant } from '../../types';
import { supabase } from '../../lib/supabase';
import { uuidToSeed, mulberry32 } from '../../lib/random';
import { buildShuffledExam } from '../../lib/exam';
import { withBase } from '../../lib/base';
import QuestionCard from '../QuestionCard';
import ReadListQuestion from '../ReadListQuestion';
import MatchingQuestion from '../MatchingQuestion';
import ClozeTextQuestion from '../ClozeTextQuestion';

type ExamQ = Question & { answers: Answer[] };
type AnswersMap = Record<string, string | string[] | Record<string, string>>;

interface Props {
  room: {
    id: string;
    code: string;
    exam_title?: string;
    exam_duration?: number;
    status: 'waiting' | 'active' | 'closed';
    activated_at?: string | null;
    class_name?: string | null;
  };
  exam: {
    id: string;
    slug: string;
    title: string;
    duration: number;
    exam_type: Exam['exam_type'];
    settings?: ExamSettings | null;
  };
  questions: ExamQ[];
  initialRemainingSeconds: number;
  preShuffled: boolean;
  preShuffledParticipantId: string;
  initialParticipant: RoomParticipant | null;
}

const SECTION_META: Record<string, { label: string; nav: string; bg: string; border: string }> = {
  mcq: { label: 'Trắc nghiệm chọn 1 phương án', nav: 'bg-emerald-600', bg: 'from-emerald-600 to-teal-600', border: 'border-emerald-200 dark:border-emerald-900/50' },
  multiple_choice: { label: 'Chọn nhiều đáp án', nav: 'bg-blue-500', bg: 'from-blue-500 to-indigo-500', border: 'border-blue-200 dark:border-blue-900/50' },
  msq: { label: 'Trắc nghiệm Đúng / Sai', nav: 'bg-violet-500', bg: 'from-violet-500 to-purple-600', border: 'border-violet-200 dark:border-violet-900/50' },
  sa: { label: 'Trả lời ngắn', nav: 'bg-amber-500', bg: 'from-amber-500 to-orange-500', border: 'border-amber-200 dark:border-amber-900/50' },
  true_false: { label: 'Đúng / Sai đơn', nav: 'bg-orange-500', bg: 'from-orange-500 to-red-500', border: 'border-orange-200 dark:border-orange-900/50' },
  tl: { label: 'Tự luận', nav: 'bg-teal-600', bg: 'from-teal-500 to-emerald-600', border: 'border-teal-200 dark:border-teal-900/50' },
  read: { label: 'Đọc hiểu', nav: 'bg-indigo-500', bg: 'from-indigo-500 to-purple-600', border: 'border-indigo-200 dark:border-indigo-900/50' },
  read_cloze: { label: 'Điền vào chỗ trống', nav: 'bg-teal-500', bg: 'from-teal-500 to-cyan-600', border: 'border-teal-200 dark:border-teal-900/50' },
  list: { label: 'Kỹ năng nghe', nav: 'bg-cyan-500', bg: 'from-cyan-500 to-blue-600', border: 'border-cyan-200 dark:border-cyan-900/50' },
  matching: { label: 'Ghép cặp', nav: 'bg-cyan-600', bg: 'from-cyan-600 to-sky-600', border: 'border-cyan-200 dark:border-cyan-900/50' },
  cloze_text: { label: 'Điền một từ', nav: 'bg-amber-600', bg: 'from-amber-500 to-yellow-600', border: 'border-amber-200 dark:border-amber-900/50' },
  ordering: { label: 'Sắp xếp câu / đoạn văn', nav: 'bg-amber-500', bg: 'from-amber-500 to-yellow-500', border: 'border-amber-200 dark:border-amber-900/50' },
};

function getSectionKey(type?: string | null): string {
  if (!type || type === 'mcq' || type === 'single_choice') return 'mcq';
  if (SECTION_META[type]) return type;
  return 'mcq';
}

function getItemCount(q: ExamQ): number {
  if (q.type === 'read' || q.type === 'list' || q.type === 'read_cloze' || q.type === 'cloze_text') {
    return (q.metadata as any)?.questions?.length || 1;
  }
  return 1;
}

export default function RoomExamView({
  room,
  exam,
  questions: initialQuestions,
  initialRemainingSeconds,
  preShuffled,
  preShuffledParticipantId,
  initialParticipant,
}: Props) {
  const [phase, setPhase] = useState<'loading' | 'waiting' | 'exam' | 'result'>('loading');
  const [participant, setParticipant] = useState<RoomParticipant | null>(null);
  const [examQuestions, setExamQuestions] = useState<ExamQ[]>(initialQuestions);
  const [answers, setAnswers] = useState<AnswersMap>({});
  const [remainingSeconds, setRemainingSeconds] = useState(
    Math.max(0, Math.floor(initialRemainingSeconds ?? (room.exam_duration ?? exam.duration ?? 90) * 60))
  );
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [closingNotice, setClosingNotice] = useState('');
  const [tabSwitches, setTabSwitches] = useState(0);
  const [tabWarning, setTabWarning] = useState<number | null>(null);
  const [resultData, setResultData] = useState<{
    score: number;
    maxScore: number;
    correctCount: number;
    totalCount: number;
    answeredCount: number;
  } | null>(null);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const realtimeSubscribedRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReportedCountRef = useRef(-1);
  const startedRef = useRef(false);
  const submittingRef = useRef(false);
  const phaseRef = useRef<'loading' | 'waiting' | 'exam' | 'result'>('loading');
  const deadlineMsRef = useRef<number | null>(null);
  const tabSwitchesRef = useRef(0);
  const isAwayRef = useRef(false);
  const lastAwayTimeRef = useRef(0);
  const answersRef = useRef<AnswersMap>({});
  const participantRef = useRef<RoomParticipant | null>(null);

  answersRef.current = answers;
  participantRef.current = participant;
  phaseRef.current = phase;

  // Draft key scoped by room code + participant id
  const draftKey = participant ? `room_draft_${room.code}_${participant.id}` : null;

  // Restore draft answers
  useEffect(() => {
    if (!draftKey) return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setAnswers(parsed);
        }
      }
    } catch {}
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey || Object.keys(answers).length === 0) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(answers));
    } catch {}
  }, [answers, draftKey]);

  const stopWaitPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const beginExam = useCallback((p: RoomParticipant, overrideRemainingSeconds?: number) => {
    if (startedRef.current) return;
    startedRef.current = true;
    stopWaitPolling();

    const durationSec = Math.max(1, Math.round((room.exam_duration ?? exam.duration ?? 90) * 60));
    const startSec =
      typeof overrideRemainingSeconds === 'number' && Number.isFinite(overrideRemainingSeconds)
        ? Math.max(0, Math.min(durationSec, Math.floor(overrideRemainingSeconds)))
        : Math.max(0, Math.min(durationSec, Math.floor(initialRemainingSeconds)));

    deadlineMsRef.current = Date.now() + startSec * 1000;
    setRemainingSeconds(startSec);

    const useServerOrder =
      preShuffled &&
      Boolean(preShuffledParticipantId) &&
      preShuffledParticipantId === p.id;

    const prepared = useServerOrder
      ? initialQuestions
      : buildShuffledExam(initialQuestions, mulberry32(uuidToSeed(p.id)), exam.settings);

    setExamQuestions(prepared);
    setPhase('exam');
    if (startSec <= 0) {
      setTimeout(() => {
        submitExamRef.current(true);
      }, 0);
    }
  }, [initialQuestions, initialRemainingSeconds, preShuffled, preShuffledParticipantId, exam.settings, exam.duration, room.exam_duration, stopWaitPolling]);

  const handleRoomClosed = useCallback(() => {
    stopWaitPolling();
    if (phaseRef.current === 'result') return;
    if (phaseRef.current === 'exam') {
      if (!submittingRef.current) {
        setClosingNotice('Giáo viên đã đóng phòng thi. Hệ thống đang tự động thu và chấm bài của bạn...');
        submitExamRef.current(true, { fromRoomClose: true });
      }
      return;
    }
    window.location.href = withBase('/thi-online?error=closed');
  }, [stopWaitPolling]);

  // Indexed questions & counts
  const indexedQuestions = useMemo(() => {
    let cursor = 1;
    return examQuestions.map(q => {
      const globalIndex = cursor;
      const itemCount = getItemCount(q);
      cursor += itemCount;
      return { ...q, globalIndex, itemCount, sectionKey: getSectionKey(q.type) };
    });
  }, [examQuestions]);

  const { totalItems, answeredItems } = useMemo(() => {
    let total = 0;
    let answered = 0;
    examQuestions.forEach(q => {
      const a = answers[q.id];
      if (q.type === 'read' || q.type === 'list' || q.type === 'read_cloze' || q.type === 'cloze_text') {
        const n = (q.metadata as any)?.questions?.length || 0;
        total += n;
        if (a && typeof a === 'object' && !Array.isArray(a)) {
          answered += Object.values(a).filter(v => String(v || '').trim() !== '').length;
        }
      } else {
        total += 1;
        if (a === undefined || a === null || a === '') return;
        if (Array.isArray(a)) {
          if (a.length > 0) answered += 1;
        } else if (typeof a === 'object') {
          if (Object.values(a).some(v => String(v || '').trim() !== '')) answered += 1;
        } else if (String(a).trim() !== '') {
          answered += 1;
        }
      }
    });
    return { totalItems: total, answeredItems: answered };
  }, [examQuestions, answers]);

  const answeredItemsRef = useRef(0);
  answeredItemsRef.current = answeredItems;

  // Flat navigator items
  const navigatorItems = useMemo(() => {
    const items: Array<{ id: string; globalIndex: number; displayIndex: number; subIndex?: number; isSub: boolean; sectionKey: string; type?: string }> = [];
    indexedQuestions.forEach(q => {
      if (q.type === 'read' || q.type === 'list' || q.type === 'read_cloze' || q.type === 'cloze_text') {
        for (let i = 0; i < q.itemCount; i++) {
          items.push({ id: q.id, globalIndex: q.globalIndex, displayIndex: q.globalIndex + i, subIndex: i, isSub: true, sectionKey: q.sectionKey, type: q.type });
        }
      } else {
        items.push({ id: q.id, globalIndex: q.globalIndex, displayIndex: q.globalIndex, isSub: false, sectionKey: q.sectionKey, type: q.type });
      }
    });
    return items;
  }, [indexedQuestions]);

  // Group consecutive questions by section for cleaner headers
  const renderGroups = useMemo(() => {
    const groups: Array<{ sectionKey: string; items: typeof indexedQuestions }> = [];
    for (const q of indexedQuestions) {
      const last = groups[groups.length - 1];
      if (last && last.sectionKey === q.sectionKey) {
        last.items.push(q);
      } else {
        groups.push({ sectionKey: q.sectionKey, items: [q] });
      }
    }
    return groups;
  }, [indexedQuestions]);

  // Initialize participant (validate room_id match so stale sessions can't cross rooms)
  useEffect(() => {
    let resolved: RoomParticipant | null = null;
    if (initialParticipant && initialParticipant.room_id === room.id) {
      resolved = initialParticipant;
    } else {
      try {
        const perRoom = sessionStorage.getItem(`room_participant_${room.code}`);
        const fallback = sessionStorage.getItem('room_participant');
        const raw = perRoom || fallback;
        if (raw) {
          const parsed = JSON.parse(raw) as RoomParticipant;
          if (parsed && parsed.id && parsed.room_id === room.id) {
            resolved = parsed;
          }
        }
      } catch {}
    }

    if (!resolved) {
      window.location.href = withBase(`/thi-online?code=${room.code}`);
      return;
    }

    try {
      sessionStorage.setItem(`room_participant_${room.code}`, JSON.stringify(resolved));
    } catch {}

    setParticipant(resolved);
    participantRef.current = resolved;
    const initialTabs = Math.max(0, Number(resolved.tab_switches ?? 0) || 0);
    tabSwitchesRef.current = initialTabs;
    setTabSwitches(initialTabs);

    if (resolved.submitted_at && resolved.score !== null) {
      setResultData({
        score: Number(resolved.score),
        maxScore: exam.exam_type === 'vsat' ? 150 : (exam.settings?.max_score || 10),
        correctCount: 0,
        totalCount: resolved.total_questions || initialQuestions.length,
        answeredCount: resolved.answered_count || 0,
      });
      setPhase('result');
      return;
    }

    // Subscribe to realtime channel
    const channel = supabase.channel(`room:${room.code}`);
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'room_status' }, ({ payload }) => {
        if (payload?.status === 'active' && !startedRef.current) {
          const durationSec = Math.max(1, Math.round((room.exam_duration ?? exam.duration ?? 90) * 60));
          let nextSec: number | undefined;
          if (typeof payload?.remainingSeconds === 'number' && Number.isFinite(payload.remainingSeconds)) {
            nextSec = payload.remainingSeconds;
          } else if (typeof payload?.activatedAt === 'string') {
            const actMs = new Date(payload.activatedAt).getTime();
            if (!Number.isNaN(actMs)) {
              const elapsedSec = Math.max(0, Math.floor((Date.now() - actMs) / 1000));
              nextSec = Math.max(0, durationSec - elapsedSec);
            }
          }
          beginExam(resolved!, nextSec ?? durationSec);
        } else if (payload?.status === 'closed') {
          handleRoomClosed();
        }
      })
      .subscribe((status) => {
        realtimeSubscribedRef.current = status === 'SUBSCRIBED';
        if (status === 'SUBSCRIBED') {
          channel.send({
            type: 'broadcast',
            event: 'joined',
            payload: { participant: resolved },
          });
        }
      });

    if (room.status === 'active') {
      beginExam(resolved);
    } else {
      setPhase('waiting');
      const schedulePoll = () => {
        stopWaitPolling();
        if (startedRef.current) return;
        const delay = realtimeSubscribedRef.current
          ? 20000 + Math.floor(Math.random() * 5000)
          : 10000 + Math.floor(Math.random() * 3000);
        pollTimerRef.current = setTimeout(async () => {
          if (startedRef.current) return;
          if (document.visibilityState === 'hidden') {
            schedulePoll();
            return;
          }
          try {
            const res = await fetch(withBase(`/api/rooms/${room.code}`));
            const data = await res.json().catch(() => null);
            if (res.status === 410 || data?.room?.status === 'closed') {
              handleRoomClosed();
              return;
            }
            if (res.ok && data?.room?.status === 'active' && !startedRef.current) {
              const nextSec =
                typeof data.room.remaining_seconds === 'number'
                  ? data.room.remaining_seconds
                  : undefined;
              beginExam(resolved!, nextSec);
              return;
            }
          } catch {}
          schedulePoll();
        }, delay);
      };
      schedulePoll();
    }

    return () => {
      stopWaitPolling();
      channel.unsubscribe();
      channelRef.current = null;
    };
  }, [room.id, room.code, room.status, room.exam_duration, exam.duration, initialParticipant, beginExam, handleRoomClosed, stopWaitPolling, exam.exam_type, exam.settings, initialQuestions.length]);

  // Report live progress to teacher
  const reportProgress = useCallback(async (force = false) => {
    const p = participantRef.current;
    if (!p || !startedRef.current || submittingRef.current) return;
    if (!force && document.visibilityState === 'hidden') return;
    const count = answeredItemsRef.current;
    if (!force && count === lastReportedCountRef.current) return;
    try {
      const res = await fetch(withBase(`/api/rooms/${room.code}/progress`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          participantId: p.id,
          answeredCount: count,
          tabSwitches: tabSwitchesRef.current,
        }),
      });
      if (res.status === 410) {
        handleRoomClosed();
        return;
      }
      if (res.ok) lastReportedCountRef.current = count;
    } catch {}
  }, [room.code, handleRoomClosed]);

  // Broadcast live progress on answer change
  const handleAnswer = useCallback((questionId: string, value: any) => {
    setAnswers(prev => {
      const next = { ...prev, [questionId]: value };
      return next;
    });
  }, []);

  const handleSubAnswer = useCallback((parentId: string, subIndex: number, value: string) => {
    setAnswers(prev => {
      const prevMap = prev[parentId] && typeof prev[parentId] === 'object' && !Array.isArray(prev[parentId])
        ? (prev[parentId] as Record<string, string>)
        : {};
      return { ...prev, [parentId]: { ...prevMap, [subIndex]: value } };
    });
  }, []);

  useEffect(() => {
    if (phase !== 'exam' || !participant) return;
    channelRef.current?.send({
      type: 'broadcast',
      event: 'progress',
      payload: { participantId: participant.id, answeredCount: answeredItems },
    });
  }, [answeredItems, phase, participant]);

  // Submit exam with retry + jittered auto-submit
  const submitExam = useCallback(async (autoSubmit = false, opts?: { fromRoomClose?: boolean }) => {
    const p = participantRef.current;
    if (!p || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setConfirmOpen(false);
    setSubmitError('');

    if (opts?.fromRoomClose) {
      await new Promise(resolve => setTimeout(resolve, Math.floor(Math.random() * 1500)));
    } else if (autoSubmit) {
      await new Promise(resolve => setTimeout(resolve, Math.floor(Math.random() * 2500)));
    }

    const maxRetries = 3;
    let lastError = 'Lỗi kết nối khi nộp bài. Vui lòng bấm nộp lại.';

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch(withBase(`/api/rooms/${room.code}/progress`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            participantId: p.id,
            answers: answersRef.current,
            tabSwitches: tabSwitchesRef.current,
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && typeof data.score === 'number') {
          try {
            if (draftKey) localStorage.removeItem(draftKey);
          } catch {}

          channelRef.current?.send({
            type: 'broadcast',
            event: 'submitted',
            payload: {
              participantId: p.id,
              score: data.score,
              answeredCount: data.answeredCount ?? answeredItemsRef.current,
              displayName: p.display_name,
              tabSwitches: tabSwitchesRef.current,
            },
          });

          setResultData({
            score: data.score,
            maxScore: data.maxScore ?? (exam.exam_type === 'vsat' ? 150 : (exam.settings?.max_score || 10)),
            correctCount: data.correctCount ?? 0,
            totalCount: data.totalCount ?? data.participant?.total_questions ?? totalItems,
            answeredCount: data.answeredCount ?? answeredItemsRef.current,
          });
          setClosingNotice('');
          setPhase('result');
          setSubmitting(false);
          return;
        }
        if (res.status === 409 && data?.alreadySubmitted && typeof data?.score === 'number') {
          try {
            if (draftKey) localStorage.removeItem(draftKey);
          } catch {}
          setResultData({
            score: Number(data.score),
            maxScore: data.maxScore ?? (exam.exam_type === 'vsat' ? 150 : (exam.settings?.max_score || 10)),
            correctCount: data.correctCount ?? 0,
            totalCount: data.totalCount ?? data.participant?.total_questions ?? totalItems,
            answeredCount: data.answeredCount ?? answeredItemsRef.current,
          });
          setClosingNotice('');
          setPhase('result');
          setSubmitting(false);
          return;
        }
        lastError = data?.error || lastError;
        const nonRetryable = res.status === 400 || res.status === 403 || res.status === 409 || res.status === 410;
        if (nonRetryable) break;
        const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
        if (!retryable || attempt >= maxRetries) break;
      } catch {
        if (attempt >= maxRetries) break;
      }
      await new Promise(resolve => setTimeout(resolve, 1000 * attempt + Math.floor(Math.random() * 500)));
    }

    submittingRef.current = false;
    setSubmitting(false);
    setClosingNotice('');
    setSubmitError(lastError);
  }, [room.code, draftKey, exam.exam_type, exam.settings, totalItems]);

  const submitExamRef = useRef(submitExam);
  submitExamRef.current = submitExam;

  // Countdown timer (wall-clock based) & periodic progress/status sync
  useEffect(() => {
    if (phase !== 'exam') return;

    const timer = setInterval(() => {
      const next = deadlineMsRef.current
        ? Math.max(0, Math.ceil((deadlineMsRef.current - Date.now()) / 1000))
        : 0;
      setRemainingSeconds(next);
      if (next <= 0) {
        clearInterval(timer);
        submitExamRef.current(true);
      }
    }, 1000);

    const progressTimer = setInterval(async () => {
      reportProgress(false);
      if (!realtimeSubscribedRef.current) {
        try {
          const res = await fetch(withBase(`/api/rooms/${room.code}`));
          const data = await res.json().catch(() => null);
          if (res.status === 410 || data?.room?.status === 'closed') {
            handleRoomClosed();
          }
        } catch {}
      }
    }, 18000 + Math.floor(Math.random() * 4000));

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (submittingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      clearInterval(timer);
      clearInterval(progressTimer);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [phase, room.code, reportProgress, handleRoomClosed]);

  // Tab-switch / window-blur live reporting to teacher during active exam
  useEffect(() => {
    if (phase !== 'exam') return;

    const handleLeave = () => {
      if (submittingRef.current) return;
      const now = Date.now();
      if (now - lastAwayTimeRef.current < 800) return;

      if (!isAwayRef.current) {
        isAwayRef.current = true;
        lastAwayTimeRef.current = now;
        const newCount = tabSwitchesRef.current + 1;
        tabSwitchesRef.current = newCount;
        setTabSwitches(newCount);

        const p = participantRef.current;
        if (p) {
          channelRef.current?.send({
            type: 'broadcast',
            event: 'tab_switch',
            payload: {
              participantId: p.id,
              displayName: p.display_name,
              tabSwitches: newCount,
            },
          });
          fetch(withBase(`/api/rooms/${room.code}/progress`), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: JSON.stringify({
              participantId: p.id,
              answeredCount: answeredItemsRef.current,
              tabSwitches: newCount,
            }),
          }).catch(() => {});
        }
      }
    };

    const handleReturn = () => {
      if (isAwayRef.current) {
        isAwayRef.current = false;
        setTabWarning(tabSwitchesRef.current);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') handleLeave();
      else if (document.visibilityState === 'visible') handleReturn();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleLeave);
    window.addEventListener('focus', handleReturn);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleLeave);
      window.removeEventListener('focus', handleReturn);
    };
  }, [phase, room.code]);

  const minutes = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const seconds = String(remainingSeconds % 60).padStart(2, '0');
  const isCritical = remainingSeconds <= 300;
  const isLow = remainingSeconds <= 60;

  // ── Loading ────────────────────────────────────────────────────────────────
  if (phase === 'loading') {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-6">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center mb-4 shadow-lg">
          <svg className="w-6 h-6 text-white animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        </div>
        <p className="text-slate-600 dark:text-slate-300 font-medium">Đang tải đề thi...</p>
      </div>
    );
  }

  // ── Waiting Room ───────────────────────────────────────────────────────────
  if (phase === 'waiting') {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-xl">
          <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center mx-auto mb-5 shadow-xl shadow-emerald-500/25">
            <svg className="w-10 h-10 text-white animate-pulse" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white mb-2">Phòng chờ thi</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
            Đang chờ giáo viên bấm <strong>Bắt đầu thi</strong>. Trang sẽ tự động mở đề ngay khi bắt đầu...
          </p>
          <div className="bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl p-5 mb-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1">
              Mã phòng: {room.code}{room.class_name ? ` · Lớp ${room.class_name}` : ''}
            </p>
            <p className="font-bold text-slate-900 dark:text-white">{room.exam_title || exam.title}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Thời gian: {room.exam_duration ?? exam.duration} phút · {totalItems} câu
            </p>
          </div>
          {participant && (
            <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold">
              👤 {participant.display_name}
            </span>
          )}
        </div>
      </div>
    );
  }

  // ── Result Screen ──────────────────────────────────────────────────────────
  if (phase === 'result' && resultData) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 shadow-xl space-y-5">
          <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center mx-auto shadow-xl shadow-emerald-500/25">
            <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">Nộp bài thành công!</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Kết quả đã được lưu và gửi trực tiếp đến giáo viên.
            </p>
          </div>
          <div className="bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl p-6 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Điểm số
            </p>
            <p className="text-5xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
              {resultData.score.toFixed(2)}
              <span className="text-lg font-bold text-slate-400 dark:text-slate-500"> / {resultData.maxScore}</span>
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Đã trả lời <strong>{resultData.answeredCount}/{resultData.totalCount}</strong> câu
              {resultData.correctCount > 0 || resultData.answeredCount === 0
                ? <> · Đúng <strong>{resultData.correctCount}</strong></>
                : null}
            </p>
          </div>
          {participant && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Thí sinh: <strong className="text-slate-700 dark:text-slate-200">{participant.display_name}</strong> · Mã phòng: <strong className="font-mono">{room.code}</strong>
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <a
              href={withBase('/thi-online')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl transition"
            >
              Vào phòng khác
            </a>
            <a
              href={withBase('/dashboard')}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold text-sm rounded-xl transition"
            >
              Về Dashboard
            </a>
          </div>
        </div>
      </div>
    );
  }

  // ── Active Exam View ───────────────────────────────────────────────────────
  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 lg:gap-7 mt-1 md:mt-2 min-w-0">
      {/* Main Questions Column */}
      <div className="lg:col-span-3 space-y-4 md:space-y-6 min-w-0">
        {/* Sticky Mobile & Header Bar */}
        <div
          className={`sticky top-1 z-20 lg:static px-3.5 py-2.5 sm:px-5 sm:py-3.5 rounded-xl md:rounded-2xl shadow-md flex items-center justify-between gap-2 text-white ${
            isCritical ? 'bg-rose-600' : 'bg-gradient-to-r from-emerald-600 to-teal-600'
          }`}
        >
          <div className="flex-1 min-w-0">
            <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-white/80 block truncate">
              {isLow ? '⚠️ Sắp hết giờ' : `Phòng thi ${room.code}`}{room.class_name ? ` · ${room.class_name}` : ''}
            </span>
            <h1 className="text-sm sm:text-lg font-extrabold leading-tight truncate">
              {room.exam_title || exam.title}
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="lg:hidden bg-white/15 rounded-lg px-2.5 py-1 text-center">
              <div className={`font-mono text-sm font-black leading-tight ${isLow ? 'text-amber-200 animate-pulse' : 'text-white'}`}>
                {minutes}:{seconds}
              </div>
              <div className="text-[10px] font-bold text-white/80 leading-tight">
                {answeredItems}/{totalItems} câu
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting}
              className="lg:hidden bg-rose-500 hover:bg-rose-600 active:bg-rose-700 disabled:opacity-60 text-white text-xs font-extrabold px-3 py-2 rounded-lg shadow-sm transition whitespace-nowrap"
            >
              {submitting ? 'Đang nộp...' : 'Nộp bài'}
            </button>
            <div className="hidden lg:block bg-white/15 rounded-xl px-3.5 py-1.5 text-center">
              <div className="text-[10px] font-bold uppercase text-white/80">Thí sinh</div>
              <div className="text-xs font-extrabold max-w-[140px] truncate">{participant?.display_name}</div>
            </div>
          </div>
        </div>

        {closingNotice && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-3">
            <svg className="w-5 h-5 animate-spin shrink-0" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <span>{closingNotice}</span>
          </div>
        )}

        {tabWarning !== null && (
          <div className={`p-3.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
            tabWarning >= 3
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
          }`}>
            <span>
              ⚠️ Cảnh báo: Bạn vừa rời khỏi màn hình làm bài (lần {tabWarning}). Hệ thống đã báo cáo trực tiếp cho giáo viên.
            </span>
            <button
              type="button"
              onClick={() => setTabWarning(null)}
              className={`px-3 py-1 rounded-lg text-xs font-bold text-white shrink-0 ${
                tabWarning >= 3 ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              Đã hiểu
            </button>
          </div>
        )}

        {submitError && (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-sm font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
            <span>⚠️ {submitError}</span>
            <button
              type="button"
              onClick={() => submitExam(false)}
              disabled={submitting}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold shrink-0"
            >
              Thử lại
            </button>
          </div>
        )}

        {/* Questions rendered with full Markdown / KaTeX / mobile scroll support */}
        <div className="space-y-8 pb-20 lg:pb-8 min-w-0">
          {renderGroups.map((group, gi) => {
            const meta = SECTION_META[group.sectionKey] || SECTION_META.mcq;
            return (
              <div key={`${group.sectionKey}-${gi}`} className="space-y-4 min-w-0">
                <div className={`rounded-2xl overflow-hidden border ${meta.border}`}>
                  <div className={`bg-gradient-to-r ${meta.bg} px-4 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between gap-2`}>
                    <h2 className="text-sm sm:text-base font-extrabold text-white leading-tight">{meta.label}</h2>
                    <span className="bg-white/20 rounded-lg px-2.5 py-1 text-white text-xs font-bold shrink-0">
                      {group.items.reduce((sum, q) => sum + q.itemCount, 0)} câu
                    </span>
                  </div>
                </div>
                <div className="space-y-4 min-w-0">
                  {group.items.map(q => {
                    if (q.type === 'matching') {
                      return (
                        <MatchingQuestion
                          key={q.id}
                          question={q}
                          index={q.globalIndex}
                          mode="take"
                          selected={(answers[q.id] as Record<string, string>) || {}}
                          onAnswer={handleSubAnswer}
                        />
                      );
                    }
                    if (q.type === 'cloze_text') {
                      return (
                        <ClozeTextQuestion
                          key={q.id}
                          question={q}
                          index={q.globalIndex}
                          mode="take"
                          selected={(answers[q.id] as Record<string, string>) || {}}
                          onAnswer={handleSubAnswer}
                        />
                      );
                    }
                    if (q.type === 'read' || q.type === 'list' || q.type === 'read_cloze') {
                      return (
                        <ReadListQuestion
                          key={q.id}
                          question={q}
                          index={q.globalIndex}
                          mode="take"
                          selectedAnswers={(answers[q.id] as Record<string, string>) || undefined}
                          onAnswer={handleSubAnswer}
                        />
                      );
                    }
                    const cardSection = (q.sectionKey === 'multiple_choice' || q.sectionKey === 'msq' || q.sectionKey === 'sa' || q.sectionKey === 'tl' || q.sectionKey === 'true_false')
                      ? q.sectionKey
                      : 'mcq';
                    return (
                      <QuestionCard
                        key={q.id}
                        question={q}
                        index={q.globalIndex}
                        mode="take"
                        selectedAnswer={answers[q.id]}
                        onAnswer={handleAnswer}
                        sectionKey={cardSection}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Desktop Sidebar */}
      <aside className="lg:col-span-1">
        <div className="sticky top-20 space-y-5">
          <div className={`rounded-2xl p-5 shadow-sm text-center border ${
            isLow
              ? 'bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">Thời gian còn lại</p>
            <div className={`text-3xl font-black mt-1.5 font-mono tracking-wider ${
              isLow ? 'text-rose-600 dark:text-rose-400 animate-pulse' : 'text-emerald-600 dark:text-emerald-400'
            }`}>
              {minutes}:{seconds}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-medium">
              Đã làm: <strong>{answeredItems}/{totalItems}</strong> câu
            </p>
            {tabSwitches > 0 && (
              <div className={`mt-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                tabSwitches >= 3
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
              }`}>
                ⚠️ Rời màn hình: {tabSwitches} lần
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Mục lục câu hỏi</h3>
            <div className="grid grid-cols-5 gap-2">
              {navigatorItems.map(item => {
                const raw = answers[item.id];
                let done = false;
                if (item.isSub) {
                  done = Boolean(raw && typeof raw === 'object' && !Array.isArray(raw) && (raw as Record<string, string>)[String(item.subIndex)]);
                } else if (Array.isArray(raw)) {
                  done = raw.length > 0;
                } else if (raw && typeof raw === 'object') {
                  done = Object.values(raw).some(v => String(v || '').trim() !== '');
                } else {
                  done = raw !== undefined && raw !== null && String(raw).trim() !== '';
                }
                const meta = SECTION_META[item.sectionKey] || SECTION_META.mcq;
                return (
                  <a
                    key={item.isSub ? `${item.id}-${item.subIndex}` : item.id}
                    href={`#question-section-${item.globalIndex}`}
                    className={`w-full aspect-square max-w-[44px] rounded-xl flex items-center justify-center font-bold text-xs border transition hover:opacity-85 ${
                      done
                        ? `${meta.nav} text-white border-transparent`
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {item.displayIndex}
                  </a>
                );
              })}
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800 my-5" />

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting}
              className="w-full bg-rose-600 hover:bg-rose-700 disabled:bg-rose-400 text-white font-bold py-3 rounded-xl shadow-lg shadow-rose-500/20 transition text-sm"
            >
              {submitting ? 'Đang chấm điểm...' : 'Nộp bài thi'}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Fixed Bottom Submit Bar */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3 shadow-lg">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Đã làm <strong className="text-emerald-600 dark:text-emerald-400">{answeredItems}/{totalItems}</strong> câu
        </p>
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          disabled={submitting}
          className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs rounded-xl shadow-sm transition"
        >
          {submitting ? 'Đang nộp...' : 'Nộp bài'}
        </button>
      </div>

      {/* Confirm Submit Modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">Xác nhận nộp bài</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Bạn đã trả lời <strong>{answeredItems}/{totalItems}</strong> câu.
            </p>
            {answeredItems < totalItems && (
              <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                Còn {totalItems - answeredItems} câu chưa trả lời!
              </p>
            )}
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-sm"
              >
                Làm tiếp
              </button>
              <button
                type="button"
                onClick={() => submitExam(false)}
                disabled={submitting}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm"
              >
                {submitting ? 'Đang nộp...' : 'Nộp bài'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
