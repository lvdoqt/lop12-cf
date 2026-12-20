export interface StudyCombo {
  code: string;
  label: string;
  description: string;
  subjectSlugs: string[];
  defaultTarget: number;
  maxTarget: number;
  unit: string;
}

export interface StudyGoal {
  combo: string;
  targetScore: number;
}

export const STUDY_GOAL_COOKIE = 'lop12-study-goal';

export const STUDY_COMBOS: StudyCombo[] = [
  {
    code: 'A00',
    label: 'A00 · Toán – Vật lí – Hóa học',
    description: 'Kỹ thuật, Công nghệ, Khoa học tự nhiên',
    subjectSlugs: ['toan-12', 'vat-ly-12', 'hoa-hoc-12'],
    defaultTarget: 24,
    maxTarget: 30,
    unit: 'điểm',
  },
  {
    code: 'A01',
    label: 'A01 · Toán – Vật lí – Tiếng Anh',
    description: 'CNTT, Kinh tế quốc tế, Kỹ thuật',
    subjectSlugs: ['toan-12', 'vat-ly-12', 'tieng-anh-12'],
    defaultTarget: 24,
    maxTarget: 30,
    unit: 'điểm',
  },
  {
    code: 'B00',
    label: 'B00 · Toán – Hóa học – Sinh học',
    description: 'Y Dược, Sinh học, Nông nghiệp công nghệ cao',
    subjectSlugs: ['toan-12', 'hoa-hoc-12', 'sinh-hoc-12'],
    defaultTarget: 25,
    maxTarget: 30,
    unit: 'điểm',
  },
  {
    code: 'C00',
    label: 'C00 · Ngữ văn – Lịch sử – Địa lí',
    description: 'Báo chí, Luật, Sư phạm xã hội',
    subjectSlugs: ['ngu-van-12', 'lich-su-12', 'dia-ly-12'],
    defaultTarget: 24,
    maxTarget: 30,
    unit: 'điểm',
  },
  {
    code: 'D01',
    label: 'D01 · Toán – Ngữ văn – Tiếng Anh',
    description: 'Kinh tế, Ngoại ngữ, Marketing, Truyền thông',
    subjectSlugs: ['toan-12', 'ngu-van-12', 'tieng-anh-12'],
    defaultTarget: 24,
    maxTarget: 30,
    unit: 'điểm',
  },
  {
    code: 'D07',
    label: 'D07 · Toán – Hóa học – Tiếng Anh',
    description: 'Hóa dược, Thực phẩm, Kinh doanh quốc tế',
    subjectSlugs: ['toan-12', 'hoa-hoc-12', 'tieng-anh-12'],
    defaultTarget: 24,
    maxTarget: 30,
    unit: 'điểm',
  },
  {
    code: 'VSAT_DGNL',
    label: 'V-SAT / ĐGNL / ĐGTD',
    description: 'Xét tuyển bằng kỳ thi đánh giá năng lực riêng',
    subjectSlugs: ['toan-12', 'ngu-van-12', 'tieng-anh-12'],
    defaultTarget: 110,
    maxTarget: 150,
    unit: 'điểm',
  },
];

export function getStudyCombo(code?: string | null): StudyCombo | undefined {
  if (!code) return undefined;
  return STUDY_COMBOS.find((c) => c.code === code);
}

export function parseStudyGoalCookie(raw?: string | null): StudyGoal | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw));
    const combo = getStudyCombo(parsed?.combo);
    const targetScore = Number(parsed?.targetScore);
    if (!combo || Number.isNaN(targetScore) || targetScore <= 0 || targetScore > combo.maxTarget) {
      return null;
    }
    return {
      combo: combo.code,
      targetScore: Math.round(targetScore * 100) / 100,
    };
  } catch {
    try {
      const parsed = JSON.parse(raw);
      const combo = getStudyCombo(parsed?.combo);
      const targetScore = Number(parsed?.targetScore);
      if (!combo || Number.isNaN(targetScore) || targetScore <= 0 || targetScore > combo.maxTarget) {
        return null;
      }
      return {
        combo: combo.code,
        targetScore: Math.round(targetScore * 100) / 100,
      };
    } catch {
      return null;
    }
  }
}

const vnDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const vnWeekdayLabels = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function toVnDateKey(date: Date): string {
  return vnDateFormatter.format(date);
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return vnDateFormatter.format(dt);
}

function weekdayLabelFromDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return vnWeekdayLabels[dt.getUTCDay()] || '';
}

export interface StudyStreakResult {
  currentStreak: number;
  longestStreak: number;
  studiedToday: boolean;
  totalActiveDays: number;
  last7Days: Array<{
    dateKey: string;
    label: string;
    active: boolean;
    isToday: boolean;
  }>;
}

export function calculateStudyStreak(isoTimestamps: string[], now: Date = new Date()): StudyStreakResult {
  const activeDates = new Set<string>();
  for (const ts of isoTimestamps) {
    if (!ts) continue;
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) {
      activeDates.add(toVnDateKey(d));
    }
  }

  const todayKey = toVnDateKey(now);
  const studiedToday = activeDates.has(todayKey);

  // Current streak: start from today if active, otherwise yesterday
  let currentStreak = 0;
  let cursor = studiedToday ? todayKey : shiftDateKey(todayKey, -1);
  while (activeDates.has(cursor)) {
    currentStreak++;
    cursor = shiftDateKey(cursor, -1);
  }

  // Longest streak across all active dates
  const sortedKeys = Array.from(activeDates).sort();
  let longestStreak = 0;
  let run = 0;
  let prevKey: string | null = null;
  for (const key of sortedKeys) {
    if (prevKey && shiftDateKey(prevKey, 1) === key) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevKey = key;
  }

  const last7Days: StudyStreakResult['last7Days'] = [];
  for (let i = 6; i >= 0; i--) {
    const dk = shiftDateKey(todayKey, -i);
    last7Days.push({
      dateKey: dk,
      label: i === 0 ? 'Nay' : weekdayLabelFromDateKey(dk),
      active: activeDates.has(dk),
      isToday: i === 0,
    });
  }

  return {
    currentStreak,
    longestStreak,
    studiedToday,
    totalActiveDays: activeDates.size,
    last7Days,
  };
}
