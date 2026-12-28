import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { withBase } from '../../lib/base';
import { SAMPLE_ROOM_EXAM_JSON } from '../../lib/exam-json-import';
import type { RoomClassMember } from '../../types';

interface ExamRoom {
  id: string;
  code: string;
  exam_title?: string;
  exam_duration?: number;
  class_id?: string | null;
  class_name?: string | null;
  status: 'waiting' | 'active' | 'closed';
  created_at: string;
  closed_at: string | null;
}

interface Participant {
  id: string;
  user_id?: string | null;
  display_name: string;
  joined_at: string;
  submitted_at: string | null;
  score: number | null;
  total_questions: number;
  answered_count: number;
  tab_switches?: number;
}

function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

function isMemberPresent(member: RoomClassMember, participants: Participant[]): boolean {
  const normFull = normalizeName(member.fullname);
  return participants.some(p => {
    if (p.user_id && member.user_id && p.user_id === member.user_id) return true;
    const normDisp = normalizeName(p.display_name);
    if (!normFull) return false;
    return (
      normDisp === normFull ||
      normDisp.startsWith(`${normFull} `) ||
      normDisp.startsWith(`${normFull}-`) ||
      normDisp.startsWith(`${normFull}(`)
    );
  });
}

interface TeacherClassOption {
  id: string;
  name: string;
  grade: string;
  subject: string;
  memberCount: number;
}

interface ExamOption {
  id: string;
  title: string;
  duration: number;
  subject?: { name: string };
}

interface SubjectOption {
  id: string;
  name: string;
}

interface Props {
  exams: ExamOption[];
  teacherRooms: ExamRoom[];
  classes: TeacherClassOption[];
  subjects: SubjectOption[];
}

function formatTime(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function parseScore(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : n;
}

function previewJsonStatus(raw: string): { ok: boolean; count: number; title?: string; error?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    let cleaned = trimmed;
    const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) cleaned = fence[1].trim();
    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const repaired = cleaned.replace(
        /"((?:\\.|[^"\\])*)"/g,
        (match) => match.replace(/\\(?!["\\/u]|n(?![a-zA-Z]))/g, '\\\\')
      );
      parsed = JSON.parse(repaired);
    }
    const questions = Array.isArray(parsed) ? parsed : parsed?.questions;
    if (!Array.isArray(questions) || questions.length === 0) {
      return { ok: false, count: 0, error: 'JSON phải là mảng [...] hoặc { "questions": [...] } có ít nhất 1 câu.' };
    }
    return {
      ok: true,
      count: questions.length,
      title: !Array.isArray(parsed) && typeof parsed?.title === 'string' ? parsed.title : undefined,
    };
  } catch (e: any) {
    return { ok: false, count: 0, error: e?.message || 'Cú pháp JSON không hợp lệ.' };
  }
}

function StatusBadge({ status }: { status: ExamRoom['status'] }) {
  const map = {
    waiting: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
    active: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
    closed: 'bg-gray-100 text-gray-500 dark:bg-slate-800 dark:text-slate-400',
  };
  const label = { waiting: 'Chờ vào', active: 'Đang thi', closed: 'Đã đóng' };
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${map[status]}`}>
      {status === 'active' && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse inline-block" />}
      {label[status]}
    </span>
  );
}

export default function ExamRoomManager({ exams: initialExams, teacherRooms: initialRooms, classes, subjects }: Props) {
  const [rooms, setRooms] = useState<ExamRoom[]>(initialRooms);
  const [examList, setExamList] = useState<ExamOption[]>(initialExams);
  const [activeRoom, setActiveRoom] = useState<ExamRoom | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [classMembers, setClassMembers] = useState<RoomClassMember[]>([]);

  // Create mode: existing exam vs paste JSON
  const [createMode, setCreateMode] = useState<'existing' | 'json'>('existing');
  const [selectedExamId, setSelectedExamId] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [jsonTitle, setJsonTitle] = useState('');
  const [jsonDuration, setJsonDuration] = useState('45');
  const [jsonSubjectId, setJsonSubjectId] = useState(subjects[0]?.id || '');

  const [selectedClassId, setSelectedClassId] = useState('');
  const [notifyStudents, setNotifyStudents] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const postCloseTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);
  const lastFetchedAtRef = useRef<number>(Date.now());

  const clearPostCloseTimers = useCallback(() => {
    postCloseTimersRef.current.forEach(t => clearTimeout(t));
    postCloseTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearPostCloseTimers();
    };
  }, [clearPostCloseTimers]);

  const broadcastRoomStatus = useCallback((code: string, payload: Record<string, any>) => {
    let cleaned = false;
    const ch = supabase.channel(`room:${code}`);
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      ch.unsubscribe();
    };
    const safetyTimer = setTimeout(cleanup, 4000);
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        ch.send({
          type: 'broadcast',
          event: 'room_status',
          payload,
        }).finally(() => {
          setTimeout(() => {
            clearTimeout(safetyTimer);
            cleanup();
          }, 500);
        });
      }
    });
  }, []);

  const jsonPreview = useMemo(() => previewJsonStatus(jsonText), [jsonText]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 6000);
  }, []);

  // Fetch participants for a room (works for waiting, active, AND closed rooms)
  const pollParticipants = useCallback(async (room: ExamRoom) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await fetch(withBase(`/api/rooms/${room.code}/participants`));
      if (res.ok) {
        const data = await res.json();
        setParticipants(data.participants || []);
        if (Array.isArray(data.classMembers)) {
          setClassMembers(data.classMembers);
        }
        if (data.room) {
          setActiveRoom(prev => prev && prev.id === room.id ? { ...prev, status: data.room.status } : prev);
        }
        lastFetchedAtRef.current = Date.now();
      }
    } catch (_) {
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    clearPostCloseTimers();
    if (!activeRoom) return;
    pollParticipants(activeRoom);

    if (activeRoom.status === 'closed') return;
    pollRef.current = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      pollParticipants(activeRoom);
    }, 12000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAtRef.current >= 5000) {
        pollParticipants(activeRoom);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [activeRoom?.id, activeRoom?.status, pollParticipants, clearPostCloseTimers]);

  function handleJsonFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const content = String(ev.target?.result ?? '');
      setJsonText(content);
      setError('');
      const check = previewJsonStatus(content);
      if (check?.ok && check.title && !jsonTitle.trim()) {
        setJsonTitle(check.title);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  }

  async function createRoom() {
    setError('');
    setToast('');

    if (createMode === 'existing' && !selectedExamId) {
      setError('Vui lòng chọn đề thi');
      return;
    }
    if (createMode === 'json') {
      if (!jsonText.trim()) {
        setError('Vui lòng dán nội dung JSON đề thi');
        return;
      }
      if (jsonPreview && !jsonPreview.ok) {
        setError(jsonPreview.error || 'JSON không hợp lệ');
        return;
      }
    }

    setCreating(true);
    try {
      const payload =
        createMode === 'existing'
          ? {
              examId: selectedExamId,
              classId: selectedClassId || null,
              notifyStudents: selectedClassId ? notifyStudents : false,
            }
          : {
              jsonRaw: jsonText,
              examTitle: jsonTitle.trim() || undefined,
              duration: Number(jsonDuration) || 45,
              subjectId: jsonSubjectId || undefined,
              classId: selectedClassId || null,
              notifyStudents: selectedClassId ? notifyStudents : false,
            };

      const res = await fetch(withBase('/api/giao-vien/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Lỗi tạo phòng');
        return;
      }

      if (data.createdExam) {
        setExamList(prev => [data.createdExam, ...prev]);
        setJsonText('');
        setJsonTitle('');
      }

      setRooms(prev => [data.room, ...prev]);
      setActiveRoom(data.room);
      setParticipants([]);

      if (selectedClassId && notifyStudents) {
        const clsName = data.room?.class_name || classes.find(c => c.id === selectedClassId)?.name || 'lớp';
        const cnt = Number(data.notifiedCount || 0);
        showToast(
          cnt > 0
            ? `Đã tạo phòng ${data.room.code} và thông báo đến ${cnt} học sinh lớp ${clsName}.`
            : `Đã tạo phòng ${data.room.code} và giao vào lớp ${clsName}.`
        );
      } else {
        showToast(
          data.createdExam
            ? `Đã tạo đề từ JSON & mở phòng thi ${data.room.code}.`
            : `Đã tạo phòng thi ${data.room.code}.`
        );
      }
    } catch (e: any) {
      setError(e.message || 'Lỗi kết nối');
    } finally {
      setCreating(false);
    }
  }

  async function activateRoom(room: ExamRoom) {
    const res = await fetch(withBase('/api/giao-vien/rooms'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: room.id }),
    });
    if (res.ok) {
      const data = await res.json();
      setActiveRoom(data.room);
      setRooms(prev => prev.map(r => r.id === data.room.id ? data.room : r));
      broadcastRoomStatus(room.code, {
        status: 'active',
        activatedAt: data.room?.activated_at ?? new Date().toISOString(),
      });
    }
  }

  async function closeRoom(room: ExamRoom) {
    if (!confirm('Đóng phòng thi và tự động thu bài của tất cả học sinh đang làm?')) return;
    const res = await fetch(withBase(`/api/giao-vien/rooms?id=${room.id}`), { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      setActiveRoom(data.room);
      setRooms(prev => prev.map(r => r.id === data.room.id ? data.room : r));
      broadcastRoomStatus(room.code, {
        status: 'closed',
        autoSubmit: true,
        closedAt: data.room?.closed_at ?? new Date().toISOString(),
      });
      showToast('Đã đóng phòng thi. Đang tự động thu bài của học sinh còn đang làm...');
      clearPostCloseTimers();
      postCloseTimersRef.current = [3000, 8000, 16000].map(delay =>
        setTimeout(() => {
          pollParticipants(data.room);
        }, delay)
      );
    }
  }

  async function deleteRoom(room: ExamRoom, e?: React.MouseEvent) {
    if (e) e.stopPropagation();
    if (!confirm(`Xóa vĩnh viễn phòng thi ${room.code} (${room.exam_title || 'Đề thi'})? Dữ liệu học sinh trong phòng cũng sẽ bị xóa.`)) {
      return;
    }
    setDeletingId(room.id);
    setError('');
    try {
      const res = await fetch(withBase(`/api/giao-vien/rooms?id=${room.id}&action=delete`), {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'Không thể xóa phòng thi.');
        return;
      }
      setRooms(prev => prev.filter(r => r.id !== room.id));
      if (activeRoom?.id === room.id) {
        setActiveRoom(null);
        setParticipants([]);
        setClassMembers([]);
        setShowQrModal(false);
      }
      showToast(`Đã xóa phòng thi ${room.code}.`);
    } catch (err: any) {
      setError(err?.message || 'Lỗi kết nối khi xóa phòng thi.');
    } finally {
      setDeletingId(null);
    }
  }

  function getJoinUrl(code: string) {
    if (typeof window === 'undefined') return withBase(`/thi-online?code=${code}`);
    return `${window.location.origin}${withBase(`/thi-online?code=${code}`)}`;
  }

  function copyCode(code: string) {
    navigator.clipboard.writeText(code);
    setCopied('code');
    setTimeout(() => setCopied(null), 2000);
  }

  function copyLink(code: string) {
    navigator.clipboard.writeText(getJoinUrl(code));
    setCopied('link');
    setTimeout(() => setCopied(null), 2000);
  }

  function exportCSV(room: ExamRoom) {
    const headers = ['STT', 'Họ và tên', 'Trạng thái', 'Số câu đã làm', 'Tổng số câu', 'Số lần chuyển tab', 'Điểm số', 'Thời gian nộp'];
    const rows: (string | number)[][] = participants.map((p, idx) => {
      const score = parseScore(p.score);
      return [
        idx + 1,
        `"${p.display_name.replace(/"/g, '""')}"`,
        p.submitted_at ? 'Đã nộp bài' : 'Đang làm bài',
        p.answered_count,
        p.total_questions,
        p.tab_switches ?? 0,
        score !== null ? score.toFixed(2) : '',
        p.submitted_at ? formatTime(p.submitted_at) : '',
      ];
    });
    if (absentMembers.length > 0) {
      absentMembers.forEach((m, idx) => {
        rows.push([
          participants.length + idx + 1,
          `"${m.fullname.replace(/"/g, '""')}"`,
          'Chưa vào phòng (Vắng)',
          0,
          '',
          0,
          '',
          '',
        ]);
      });
    }
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Bang_diem_phong_${room.code}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const submitted = participants.filter(p => p.submitted_at).length;
  const inProgress = participants.filter(p => !p.submitted_at).length;
  const flaggedCount = participants.filter(p => (p.tab_switches ?? 0) > 0).length;
  const absentMembers = useMemo(
    () => classMembers.filter(m => !isMemberPresent(m, participants)),
    [classMembers, participants]
  );
  const validScores = participants.map(p => parseScore(p.score)).filter((s): s is number => s !== null);
  const avgScore = validScores.length > 0
    ? (validScores.reduce((sum, s) => sum + s, 0) / validScores.length).toFixed(2)
    : null;

  // ── Panel: watch active (or closed) room ───────────────────────────────────
  if (activeRoom) {
    const joinUrl = getJoinUrl(activeRoom.code);
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(joinUrl)}`;

    return (
      <div className="space-y-5">
        {toast && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-sm font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span>✓ {toast}</span>
            <button onClick={() => setToast('')} className="text-xs underline">Đóng</button>
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/50 text-sm font-semibold text-red-600 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Room header */}
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge status={activeRoom.status} />
                {activeRoom.class_name && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                    🏫 Lớp {activeRoom.class_name}
                  </span>
                )}
                <button
                  onClick={() => { setActiveRoom(null); setParticipants([]); setClassMembers([]); setShowQrModal(false); }}
                  className="text-xs font-semibold text-gray-400 hover:text-gray-600 dark:hover:text-slate-300 transition"
                >
                  ← Quay lại danh sách
                </button>
              </div>
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">{activeRoom.exam_title || 'Phòng thi'}</h2>
              <p className="text-sm text-gray-500 dark:text-slate-400">
                Thời gian: {activeRoom.exam_duration ?? 90} phút · Tạo lúc {formatTime(activeRoom.created_at)}
              </p>
            </div>

            {/* Room code + QR card */}
            <div className="flex flex-col sm:flex-row items-center gap-4 bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/20 dark:to-teal-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl p-4 shrink-0">
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="p-2 bg-white rounded-xl border-2 border-emerald-400 shadow-sm hover:scale-105 transition shrink-0"
                title="Bấm để phóng to mã QR"
              >
                <img src={qrSrc} alt={`QR phòng thi ${activeRoom.code}`} className="w-24 h-24 object-contain" />
              </button>

              <div className="flex flex-col items-center sm:items-start">
                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">Mã phòng</p>
                <p className="text-4xl font-black tracking-[0.2em] text-emerald-600 dark:text-emerald-400 font-mono">{activeRoom.code}</p>
                <div className="flex flex-wrap gap-2 mt-2.5">
                  <button
                    onClick={() => copyCode(activeRoom.code)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition"
                  >
                    {copied === 'code' ? '✓ Đã sao' : 'Sao mã'}
                  </button>
                  <button
                    onClick={() => copyLink(activeRoom.code)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition"
                  >
                    {copied === 'link' ? '✓ Đã sao' : 'Sao link'}
                  </button>
                  <button
                    onClick={() => setShowQrModal(true)}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:opacity-90 transition"
                  >
                    Phóng to QR
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Student join URL hint */}
          <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/40 rounded-xl text-sm text-blue-700 dark:text-blue-400 break-all">
            <span className="font-semibold">Học sinh quét QR hoặc vào:</span>{' '}
            <a href={joinUrl} target="_blank" rel="noreferrer" className="underline font-mono text-xs">{joinUrl}</a>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-3 mt-4">
            <a
              href={withBase(`/giao-vien/phong-thi/${activeRoom.id}`)}
              className="flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-sm font-bold rounded-xl shadow-sm transition"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Màn hình Live Dashboard →
            </a>
            {activeRoom.status === 'waiting' && (
              <button
                onClick={() => activateRoom(activeRoom)}
                className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl transition"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Bắt đầu thi
              </button>
            )}
            <button
              onClick={() => exportCSV(activeRoom)}
              disabled={participants.length === 0}
              className="flex items-center gap-2 px-4 py-2 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/30 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50 text-sm font-semibold rounded-xl transition disabled:opacity-50"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Xuất CSV bảng điểm
            </button>
            {activeRoom.status !== 'closed' && (
              <button
                onClick={() => closeRoom(activeRoom)}
                className="flex items-center gap-2 px-4 py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/20 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40 text-sm font-semibold rounded-xl transition"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
                Đóng phòng & Thu bài
              </button>
            )}
            <button
              onClick={() => deleteRoom(activeRoom)}
              disabled={deletingId === activeRoom.id}
              className="flex items-center gap-2 px-4 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/40 text-sm font-semibold rounded-xl transition disabled:opacity-50"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              {deletingId === activeRoom.id ? 'Đang xóa...' : 'Xóa phòng'}
            </button>
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: classMembers.length > 0 ? `Đã vào (${absentMembers.length} vắng)` : 'Đã tham gia', value: classMembers.length > 0 ? `${participants.length}/${classMembers.length}` : participants.length, color: 'text-blue-600 dark:text-blue-400' },
            { label: 'Đang làm', value: inProgress, color: 'text-amber-600 dark:text-amber-400' },
            { label: flaggedCount > 0 ? `Đã nộp (${flaggedCount} rời tab)` : 'Đã nộp', value: submitted, color: 'text-emerald-600 dark:text-emerald-400' },
            { label: 'Điểm TB', value: avgScore ?? '—', color: 'text-violet-600 dark:text-violet-400' },
          ].map(s => (
            <div key={s.label} className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl p-4 text-center shadow-sm">
              <p className={`text-2xl font-black ${s.color}`}>{s.value}</p>
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5 font-medium">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Participant table */}
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-bold text-gray-900 dark:text-white">Danh sách học sinh & Điểm số</h3>
            <span className="text-xs text-gray-400 dark:text-slate-500">
              {activeRoom.status === 'closed' ? 'Phòng đã đóng' : 'Tự động cập nhật 12s'}
            </span>
          </div>
          {participants.length === 0 ? (
            <div className="py-16 text-center text-gray-400 dark:text-slate-500">
              <svg className="w-12 h-12 mx-auto mb-3 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <p className="font-medium">Chưa có học sinh tham gia</p>
              <p className="text-sm mt-1">Chiếu mã QR hoặc chia sẻ mã phòng <strong className="text-emerald-500">{activeRoom.code}</strong> để học sinh vào</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 dark:bg-slate-800/50 text-left">
                    <th className="px-5 py-3 font-semibold text-gray-600 dark:text-slate-400">#</th>
                    <th className="px-5 py-3 font-semibold text-gray-600 dark:text-slate-400">Học sinh</th>
                    <th className="px-5 py-3 font-semibold text-gray-600 dark:text-slate-400">Tiến độ</th>
                    <th className="px-5 py-3 font-semibold text-gray-600 dark:text-slate-400">Trạng thái</th>
                    <th className="px-5 py-3 font-semibold text-gray-600 dark:text-slate-400 text-center">Chuyển tab</th>
                    <th className="px-5 py-3 font-semibold text-gray-600 dark:text-slate-400 text-right">Điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {participants.map((p, i) => {
                    const pct = p.total_questions > 0 ? Math.min(100, Math.round((p.answered_count / p.total_questions) * 100)) : 0;
                    const score = parseScore(p.score);
                    const tabs = p.tab_switches ?? 0;
                    return (
                      <tr key={p.id} className="hover:bg-gray-50 dark:hover:bg-slate-800/30 transition-colors">
                        <td className="px-5 py-3.5 text-gray-400 dark:text-slate-500 font-mono text-xs">{i + 1}</td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white font-bold text-xs shrink-0">
                              {p.display_name.charAt(0).toUpperCase()}
                            </div>
                            <span className="font-medium text-gray-900 dark:text-white">{p.display_name}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="w-24 h-1.5 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${p.submitted_at ? 'bg-emerald-500' : 'bg-blue-500'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-xs text-gray-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                              {p.answered_count}/{p.total_questions} câu
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          {p.submitted_at ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 whitespace-nowrap">
                              ✓ Đã nộp {formatTime(p.submitted_at)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 whitespace-nowrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse inline-block" />
                              Đang làm
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          {tabs >= 3 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 whitespace-nowrap">
                              🚨 {tabs} lần
                            </span>
                          ) : tabs > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 whitespace-nowrap">
                              ⚠️ {tabs} lần
                            </span>
                          ) : (
                            <span className="text-xs text-gray-300 dark:text-slate-600 font-mono">0</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold tabular-nums">
                          {score !== null ? (
                            <span className="text-emerald-600 dark:text-emerald-400">{score.toFixed(2)}</span>
                          ) : (
                            <span className="text-gray-300 dark:text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Absent class members summary */}
        {classMembers.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/50 rounded-2xl p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-bold text-gray-900 dark:text-white text-sm flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-500" />
                Điểm danh lớp {activeRoom.class_name || ''}
              </h3>
              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                Có mặt {classMembers.length - absentMembers.length}/{classMembers.length} · Chưa vào: {absentMembers.length}
              </span>
            </div>
            {absentMembers.length === 0 ? (
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                ✓ Tất cả học sinh trong lớp đã vào phòng thi!
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {absentMembers.map(m => (
                  <span
                    key={m.user_id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/40"
                  >
                    {m.fullname}
                    {m.sbd ? <span className="text-[10px] opacity-70">({m.sbd})</span> : null}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Fullscreen QR Modal */}
        {showQrModal && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowQrModal(false)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">Quét mã QR vào phòng thi</h3>
                <button
                  onClick={() => setShowQrModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  ✕
                </button>
              </div>
              <div className="inline-block p-4 bg-white rounded-2xl border-4 border-emerald-500 shadow-lg">
                <img src={qrSrc} alt={`QR Code phòng thi ${activeRoom.code}`} className="w-64 h-64 sm:w-72 sm:h-72 object-contain" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Mã phòng thi</p>
                <p className="text-5xl font-black font-mono tracking-[0.25em] text-emerald-600 dark:text-emerald-400 mt-1">
                  {activeRoom.code}
                </p>
                {activeRoom.class_name && (
                  <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400 mt-1">Lớp {activeRoom.class_name}</p>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-all">{joinUrl}</p>
              <button
                onClick={() => copyLink(activeRoom.code)}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition"
              >
                {copied === 'link' ? '✓ Đã sao chép đường dẫn' : 'Sao chép link tham gia'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Panel: create room / room list ─────────────────────────────────────────
  return (
    <div className="space-y-6">
      {toast && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-sm font-semibold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span>✓ {toast}</span>
          <button onClick={() => setToast('')} className="text-xs underline">Đóng</button>
        </div>
      )}

      {/* Create room card */}
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <svg className="w-5 h-5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Tạo phòng thi mới
          </h2>

          {/* Mode Tabs */}
          <div className="inline-flex rounded-xl bg-gray-100 dark:bg-slate-800 p-1 text-xs font-bold self-start">
            <button
              type="button"
              onClick={() => { setCreateMode('existing'); setError(''); }}
              className={`px-3.5 py-1.5 rounded-lg transition ${
                createMode === 'existing'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
              }`}
            >
              Từ đề thi có sẵn
            </button>
            <button
              type="button"
              onClick={() => { setCreateMode('json'); setError(''); }}
              className={`px-3.5 py-1.5 rounded-lg transition ${
                createMode === 'json'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                  : 'text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
              }`}
            >
              {'{ }'} Dán JSON tạo đề
            </button>
          </div>
        </div>

        {createMode === 'existing' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1.5">Đề thi *</label>
              <select
                value={selectedExamId}
                onChange={e => { setSelectedExamId(e.target.value); setError(''); }}
                className="w-full px-4 py-2.5 border border-gray-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">— Chọn đề thi —</option>
                {examList.map(e => (
                  <option key={e.id} value={e.id}>{e.title} ({e.duration}p)</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1.5">Giao cho lớp (tùy chọn)</label>
              <select
                value={selectedClassId}
                onChange={e => setSelectedClassId(e.target.value)}
                className="w-full px-4 py-2.5 border border-gray-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">— Không chọn lớp (chỉ dùng mã/QR) —</option>
                {classes.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.subject ? ` · ${c.subject}` : ''} ({c.memberCount} HS)
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-1">
                <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1.5">Tên đề thi (tùy chọn)</label>
                <input
                  type="text"
                  value={jsonTitle}
                  onChange={e => setJsonTitle(e.target.value)}
                  placeholder="Tự lấy từ JSON nếu bỏ trống"
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1.5">Môn học</label>
                <select
                  value={jsonSubjectId}
                  onChange={e => setJsonSubjectId(e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {subjects.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1.5">Thời gian (phút)</label>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={jsonDuration}
                  onChange={e => setJsonDuration(e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-semibold text-gray-500 dark:text-slate-400">
                  Dán JSON câu hỏi * <span className="font-normal">(hỗ trợ single_choice, msq, true_false_multi, sa, read, matching, LaTeX)</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleJsonFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 transition"
                  >
                    Tải file .json
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setJsonText(SAMPLE_ROOM_EXAM_JSON);
                      if (!jsonTitle.trim()) setJsonTitle('Kiểm tra nhanh 15 phút - Toán 12');
                      setError('');
                    }}
                    className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 transition"
                  >
                    Chèn mẫu JSON
                  </button>
                  {jsonText && (
                    <button
                      type="button"
                      onClick={() => { setJsonText(''); setError(''); }}
                      className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300 hover:bg-gray-200 transition"
                    >
                      Xóa trắng
                    </button>
                  )}
                </div>
              </div>
              <textarea
                value={jsonText}
                onChange={e => { setJsonText(e.target.value); setError(''); }}
                rows={8}
                placeholder={'{\n  "title": "Đề kiểm tra nhanh",\n  "questions": [\n    { "type": "single_choice", "question": "...", "option_a": "...", "option_b": "...", "option_c": "...", "option_d": "...", "correct_option": "A" }\n  ]\n}'}
                className="w-full px-4 py-3 border border-gray-300 dark:border-slate-700 rounded-xl bg-gray-50 dark:bg-slate-800/80 text-gray-900 dark:text-slate-100 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {jsonPreview && (
                <p className={`mt-1.5 text-xs font-semibold ${jsonPreview.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                  {jsonPreview.ok
                    ? `✓ JSON hợp lệ: ${jsonPreview.count} câu hỏi${jsonPreview.title ? ` — "${jsonPreview.title}"` : ''}`
                    : `✕ ${jsonPreview.error}`}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1.5">Giao cho lớp (tùy chọn)</label>
              <select
                value={selectedClassId}
                onChange={e => setSelectedClassId(e.target.value)}
                className="w-full md:w-1/2 px-4 py-2.5 border border-gray-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">— Không chọn lớp (chỉ dùng mã/QR) —</option>
                {classes.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.subject ? ` · ${c.subject}` : ''} ({c.memberCount} HS)
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          {selectedClassId ? (
            <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={notifyStudents}
                onChange={e => setNotifyStudents(e.target.checked)}
                className="w-4 h-4 rounded accent-emerald-600"
              />
              <span>Gửi thông báo & giao phòng thi vào chuông/Dashboard của học sinh lớp này</span>
            </label>
          ) : (
            <span className="text-xs text-gray-400 dark:text-slate-500">
              Chọn lớp học để tự động gửi thông báo mời học sinh vào làm bài.
            </span>
          )}

          <button
            onClick={createRoom}
            disabled={
              creating ||
              (createMode === 'existing' ? !selectedExamId : !jsonText.trim() || (jsonPreview !== null && !jsonPreview.ok))
            }
            className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm rounded-xl transition flex items-center justify-center gap-2 shrink-0"
          >
            {creating ? (
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
            )}
            {createMode === 'json' ? 'Tạo đề từ JSON & Mở phòng' : 'Mở phòng & Tạo QR'}
          </button>
        </div>

        {error && <p className="text-sm text-red-500 font-medium">{error}</p>}
      </div>

      {/* Recent rooms */}
      {rooms.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider mb-3">Phòng thi gần đây</h3>
          <div className="space-y-2">
            {rooms.slice(0, 30).map(room => (
              <div
                key={room.id}
                className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl px-5 py-4 flex items-center justify-between gap-4 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors cursor-pointer"
                onClick={() => { setActiveRoom(room); setParticipants([]); }}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="font-mono font-black text-lg text-emerald-600 dark:text-emerald-400 tracking-widest w-16 shrink-0">
                    {room.code}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">{room.exam_title || 'Đề thi'}</p>
                    <p className="text-xs text-gray-400 dark:text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                      <span>{formatTime(room.created_at)}</span>
                      {room.class_name && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-300 font-semibold text-[10px]">
                          Lớp {room.class_name}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <StatusBadge status={room.status} />
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hidden sm:inline">
                    {room.status === 'closed' ? 'Xem điểm →' : 'Quản lý →'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => deleteRoom(room, e)}
                    disabled={deletingId === room.id}
                    title="Xóa phòng thi"
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 border border-transparent hover:border-red-200 dark:hover:border-red-800/40 transition disabled:opacity-50"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {rooms.length === 0 && (
        <div className="py-12 text-center text-gray-400 dark:text-slate-500">
          <svg className="w-16 h-16 mx-auto mb-4 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
          </svg>
          <p className="font-medium text-base">Chưa có phòng thi nào</p>
          <p className="text-sm mt-1">Chọn một đề thi có sẵn hoặc dán JSON rồi nhấn <strong>Mở phòng & Tạo QR</strong></p>
        </div>
      )}
    </div>
  );
}
