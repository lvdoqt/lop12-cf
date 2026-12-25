import { useState, useEffect, useCallback, useRef } from 'react';
import { withBase } from '../../lib/base';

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
  display_name: string;
  joined_at: string;
  submitted_at: string | null;
  score: number | null;
  total_questions: number;
  answered_count: number;
}

interface TeacherClassOption {
  id: string;
  name: string;
  grade: string;
  subject: string;
  memberCount: number;
}

interface Props {
  exams: { id: string; title: string; duration: number; subject?: { name: string } }[];
  teacherRooms: ExamRoom[];
  classes: TeacherClassOption[];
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

export default function ExamRoomManager({ exams, teacherRooms: initialRooms, classes }: Props) {
  const [rooms, setRooms] = useState<ExamRoom[]>(initialRooms);
  const [activeRoom, setActiveRoom] = useState<ExamRoom | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [notifyStudents, setNotifyStudents] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [showQrModal, setShowQrModal] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inFlightRef = useRef(false);
  const lastFetchedAtRef = useRef<number>(Date.now());

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 5000);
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
    if (!activeRoom) return;
    // Always fetch once so closed rooms still show saved scores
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
  }, [activeRoom?.id, activeRoom?.status, pollParticipants]);

  async function createRoom() {
    if (!selectedExamId) { setError('Vui lòng chọn đề thi'); return; }
    setCreating(true); setError(''); setToast('');
    try {
      const res = await fetch(withBase('/api/giao-vien/rooms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examId: selectedExamId,
          classId: selectedClassId || null,
          notifyStudents: selectedClassId ? notifyStudents : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Lỗi tạo phòng'); return; }
      setRooms(prev => [data.room, ...prev]);
      setActiveRoom(data.room);
      setParticipants([]);
      if (selectedClassId && notifyStudents) {
        const clsName = data.room?.class_name || classes.find(c => c.id === selectedClassId)?.name || 'lớp';
        const cnt = Number(data.notifiedCount || 0);
        showToast(cnt > 0
          ? `Đã tạo phòng ${data.room.code} và thông báo đến ${cnt} học sinh lớp ${clsName}.`
          : `Đã tạo phòng ${data.room.code} và giao vào lớp ${clsName}.`);
      } else {
        showToast(`Đã tạo phòng thi ${data.room.code}.`);
      }
    } catch (e: any) {
      setError(e.message);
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
    }
  }

  async function closeRoom(room: ExamRoom) {
    if (!confirm('Đóng phòng thi? Học sinh đang làm bài sẽ không thể tiếp tục.')) return;
    const res = await fetch(withBase(`/api/giao-vien/rooms?id=${room.id}`), { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      setActiveRoom(data.room);
      setRooms(prev => prev.map(r => r.id === data.room.id ? data.room : r));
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
    const headers = ['STT', 'Họ và tên', 'Trạng thái', 'Số câu đã làm', 'Tổng số câu', 'Điểm số', 'Thời gian nộp'];
    const rows = participants.map((p, idx) => {
      const score = parseScore(p.score);
      return [
        idx + 1,
        `"${p.display_name.replace(/"/g, '""')}"`,
        p.submitted_at ? 'Đã nộp bài' : 'Đang làm bài',
        p.answered_count,
        p.total_questions,
        score !== null ? score.toFixed(2) : '',
        p.submitted_at ? formatTime(p.submitted_at) : '',
      ];
    });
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
                  onClick={() => { setActiveRoom(null); setParticipants([]); setShowQrModal(false); }}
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
                className="flex items-center gap-2 px-4 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/40 text-sm font-semibold rounded-xl transition"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
                Đóng phòng
              </button>
            )}
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Đã tham gia', value: participants.length, color: 'text-blue-600 dark:text-blue-400' },
            { label: 'Đang làm', value: inProgress, color: 'text-amber-600 dark:text-amber-400' },
            { label: 'Đã nộp', value: submitted, color: 'text-emerald-600 dark:text-emerald-400' },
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
                    <th className="px-5 py-3 font-semibold text-gray-600 dark:text-slate-400 text-right">Điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {participants.map((p, i) => {
                    const pct = p.total_questions > 0 ? Math.min(100, Math.round((p.answered_count / p.total_questions) * 100)) : 0;
                    const score = parseScore(p.score);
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
      {/* Create room card */}
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <svg className="w-5 h-5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          Tạo phòng thi mới
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 mb-1.5">Đề thi *</label>
            <select
              value={selectedExamId}
              onChange={e => { setSelectedExamId(e.target.value); setError(''); }}
              className="w-full px-4 py-2.5 border border-gray-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">— Chọn đề thi —</option>
              {exams.map(e => (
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
            disabled={creating || !selectedExamId}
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
            Mở phòng & Tạo QR
          </button>
        </div>

        {error && <p className="text-sm text-red-500 font-medium">{error}</p>}
      </div>

      {/* Recent rooms */}
      {rooms.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider mb-3">Phòng thi gần đây</h3>
          <div className="space-y-2">
            {rooms.slice(0, 20).map(room => (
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
                <div className="flex items-center gap-3 shrink-0">
                  <StatusBadge status={room.status} />
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hidden sm:inline">
                    {room.status === 'closed' ? 'Xem điểm →' : 'Quản lý →'}
                  </span>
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
          <p className="text-sm mt-1">Chọn một đề thi (và lớp học nếu muốn) rồi nhấn <strong>Mở phòng & Tạo QR</strong></p>
        </div>
      )}
    </div>
  );
}
