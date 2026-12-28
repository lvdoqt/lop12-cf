export interface User {
  id: string;
  email: string;
  fullname: string | null;
  avatar_url: string | null;
  role: 'student' | 'teacher' | 'admin';
  sbd?: string | null;
  class_name?: string | null;
  created_at: string;
}

export interface AttemptAnswerDetail {
  attempt_id: string;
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

export interface Subject {
  id: string;
  name: string;
  slug: string;
}

export interface Category {
  id: string;
  subject_id: string;
  name: string;
  slug: string;
  created_by: string | null;
  created_at: string;
}

export interface Lesson {
  id: string;
  subject_id: string;
  title: string;
  slug: string;
  description?: string | null;
  content: string | null;
  video_url: string | null;
  created_at: string;
}

export interface Question {
  id: string;
  de_id: string;
  so_cau: number;
  phan: string;
  content: string;
  options: any; // jsonb, typically string[]
  answer: string | null;
  image_url: string | null;
  metadata: {
    grade?: string;
    chapter?: string;
    difficulty?: 'easy' | 'medium' | 'hard';
    dang_toan?: string;
    type?: 'mcq' | 'single_choice' | 'multiple_choice' | 'true_false' | 'msq' | 'sa' | 'tl' | 'read' | 'list' | 'read_cloze' | 'ordering' | 'matching' | 'cloze_text';
    explanation?: string | null;
    subject_id?: string;
    category_id?: string | null;
    is_dynamic?: boolean;
    question_type_id?: string;
    [key: string]: any;
  } | null;
  created_at?: string;
  updated_at?: string;

  // Compatibility fields for the frontend
  subject_id: string;
  explanation: string | null;
  difficulty: 'easy' | 'medium' | 'hard';
  type: 'mcq' | 'single_choice' | 'multiple_choice' | 'true_false' | 'msq' | 'sa' | 'tl' | 'read' | 'list' | 'read_cloze' | 'ordering' | 'matching' | 'cloze_text';
  created_by?: string | null;
  category_id?: string | null;
}

export interface Answer {
  id: string;
  question_id: string;
  content: string;
  is_correct: boolean;
}

/** Per-type random question pool config.
 *  key = question type (e.g. 'read', 'cloze_text', 'mcq', 'single_choice', ...)
 *  value = how many questions to pick out of the pool for that type.
 *  Types not listed → include all.
 */
export interface ExamPickPerType {
  [type: string]: number;
}

export type ExamProgram =
  | '15m'
  | 'midterm'
  | '45m'
  | 'semester'
  | 'mock_thpt'
  | 'dgnl_hsa'
  | 'dgnl_vact'
  | 'dgtd_tsa'
  | 'vsat'
  | 'hsg';

export type ShowAnswersMode = 'always' | 'after_close' | 'never';

export interface ExamSettings {
  /** Random k-from-n selection per question type */
  pick_per_type?: ExamPickPerType;
  /**
   * Points awarded per correctly answered leaf question (sub-question).
   * Defaults to 0.25 if not set. Applies to non-VSAT exams only.
   */
  point_per_question?: number;
  /**
   * Points awarded per correctly answered short-answer (sa) question.
   * Defaults to 0.5 for Math and 0.25 for other subjects if not set.
   */
  point_per_sa?: number;
  /**
   * Maximum scale score for display (e.g. 10 for standard exams, 20 for HSG, 100 for TSA/HSA).
   */
  max_score?: number;
  /**
   * Specific Vietnamese exam program (stored in JSONB so existing DB check constraints stay compatible).
   */
  exam_program?: ExamProgram;
  /**
   * When true, this exam is a graded exam (requires student info & saves attempts to Supabase).
   * When false or omitted, it runs in practice mode (no student info, no DB writes).
   */
  is_graded?: boolean;
  /** Optional ISO datetime when the exam session opens for students */
  open_at?: string | null;
  /** Optional ISO datetime when the exam session closes for students */
  close_at?: string | null;
  /** Optional limit on number of graded attempts per student / SBD */
  max_attempts?: number | null;
  /** Controls when students can view correct answers and explanations after submitting */
  show_answers_mode?: ShowAnswersMode;
  /** When true, this exam was created exclusively for virtual exam rooms (/giao-vien/phong-thi) and must not appear publicly on /de-thi */
  room_only?: boolean;
}

export interface Exam {
  id: string;
  slug: string;           // SEO-friendly URL slug, e.g. 'de-kiem-tra-15-phut-toan-12'
  title: string;
  duration: number; // in minutes
  subject_id: string;
  category_id?: string | null; // Chuyên mục (con của môn học)
  exam_type: '15m' | '45m' | 'semester' | 'mock_thpt' | 'vsat';
  password?: string | null; // Optional: if set, students must enter password before taking the exam
  created_by?: string | null; // UUID of the creator (teacher/admin)
  created_at: string;
  /** Optional per-exam configuration (e.g. pick_per_type) */
  settings?: ExamSettings | null;
}

export interface ExamQuestion {
  exam_id: string;
  question_id: string;
}

export interface Attempt {
  id: string;
  user_id: string;
  exam_id: string;
  score: number | null;
  /** Official V-SAT raw score, maximum 150. */
  raw_score?: number | null;
  /** IRT scaled score (mean 500, SD 100); null until calibrated externally. */
  ability_score?: number | null;
  answers_submitted: Record<string, any> | null; // question_id -> answer choice & metadata
  started_at: string;
  finished_at: string | null;
  student_name?: string | null;
  student_class?: string | null;
  student_sbd?: string | null;
  tab_switches?: number | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export interface Comment {
  id: string;
  blog_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

export interface Blog {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  content: string | null;
  cover_url: string | null;
  created_by?: string | null; // UUID of the creator (teacher/admin)
  created_at: string;
  categories?: number[];
}

// ── Course (Khóa học) ──────────────────────────────────────────────────────
export interface Course {
  id: string;
  title: string;
  description: string | null;
  slug: string;
  subject_id: string | null;
  cover_url: string | null;
  is_published: boolean;
  created_by: string | null;
  created_at: string;
}

export interface CourseLesson {
  id: string;
  course_id: string;
  title: string;
  content: string | null;   // Markdown content
  video_url: string | null;
  order_index: number;
  duration: number | null;  // in minutes
  is_published: boolean;
  is_free: boolean;
  created_at: string;
}

export interface CourseEnrollment {
  id: string;
  course_id: string;
  user_id: string;
  enrolled_at: string;
  status?: 'active' | 'completed' | 'paused';
  last_activity_at?: string | null;
  completed_at?: string | null;
}

export interface LessonProgress {
  id: string;
  lesson_id: string;
  user_id: string;
  completed: boolean;
  completed_at: string | null;
  status?: 'in_progress' | 'completed';
  started_at?: string | null;
  last_accessed_at?: string | null;
  updated_at?: string;
  time_spent_seconds?: number;
  video_position_seconds?: number;
  video_duration_seconds?: number;
  video_watched_seconds?: number;
  visit_count?: number;
  last_session_id?: string | null;
}

// ── Phòng thi ảo (Virtual Exam Room) ─────────────────────────────────────────

export interface ExamRoom {
  id: string;
  code: string;            // 4-digit code or alphanum
  exam_id: string;
  exam_title?: string;     // denormalized for display
  exam_duration?: number;  // denormalized for display (minutes)
  teacher_id: string;
  class_id?: string | null;
  class_name?: string | null;
  status: 'waiting' | 'active' | 'closed';
  created_at: string;
  activated_at?: string | null;
  closed_at: string | null;
}

// ── Interactive Video Quizzes ─────────────────────────────────────────────────
export interface CourseLessonQuiz {
  id: string;
  lesson_id: string;
  timestamp_sec: number;   // second in video when player pauses
  question: string;
  options: string[];       // ["A. ...", "B. ...", "C. ...", "D. ..."]
  answer: string;          // correct letter: "A" | "B" | "C" | "D"
  explanation: string | null;
  knowledge_tag: string;
  difficulty: 1 | 2 | 3;
  order_index: number;
  created_at: string;
}

export interface VideoQuizResponse {
  id: string;
  quiz_id: string;
  lesson_id: string;
  user_id: string | null;   // null for guest
  guest_id: string | null;  // browser fingerprint for guests
  selected_answer: string;
  is_correct: boolean;
  attempt_number: number;
  answered_at: string;
  response_time_ms?: number | null;
  video_position_seconds?: number | null;
  client_event_id?: string | null;
}

// ── Quiz ôn tập độc lập ở cuối bài học ──────────────────────────────────────
export interface CourseLessonReviewQuestion {
  id: string;
  lesson_id: string;
  question: string;
  options: string[];
  answer: string;
  explanation: string | null;
  knowledge_tag: string;
  difficulty: 1 | 2 | 3;
  points: number;
  order_index: number;
  created_at: string;
}

export interface CourseLessonReviewAttempt {
  id: string;
  lesson_id: string;
  user_id: string;
  attempt_number: number;
  score: number;
  correct_count: number;
  total_questions: number;
  earned_points: number;
  total_points: number;
  submitted_at: string;
}

export interface CourseLessonReviewAnswer {
  id: string;
  attempt_id: string;
  question_id: string;
  selected_answer: string;
  is_correct: boolean;
  awarded_points: number;
  answered_at: string;
}

// ── Notices for teachers ────────────────────────────────────────────────────
export type TeacherNoticeKind = 'task' | 'timetable';
export type TeacherNoticePriority = 'normal' | 'important' | 'urgent';

export interface TeacherNotice {
  id: string;
  kind: TeacherNoticeKind;
  title: string;
  content: string | null;
  priority: TeacherNoticePriority;
  due_at: string | null;
  image_url: string | null;
  is_published: boolean;
  created_by: string | null;
  /** null = thông báo chung; có giá trị = dữ liệu riêng của một giáo viên. */
  recipient_teacher_id: string | null;
  created_at: string;
}

/** Aggregated learning data for one enrolled user in a course. */
export interface CourseLearningStatistic {
  enrollment: CourseEnrollment & { user?: Pick<User, 'id' | 'fullname' | 'email' | 'avatar_url' | 'role'> };
  completedLessons: number;
  totalLessons: number;
  completionPercent: number;
  answeredQuizzes: number;
  totalQuizzes: number;
  correctQuizzes: number;
  quizAccuracy: number | null;
  quizScore: number | null;
  reviewQuizAttempts: number;
  reviewQuizAverageScore: number | null;
  reviewQuizBestScore: number | null;
  totalQuizAttempts: number;
  wrongQuizAttempts: number;
  firstTryAccuracy: number | null;
  timeSpentSeconds: number;
  videoWatchedPercent: number | null;
  weakKnowledgeTags: string[];
  lastActivityAt: string | null;
}

/** Mastery for a teacher-defined concept, calculated from every quiz attempt. */
export interface LearnerSkillMastery {
  user_id: string;
  course_id: string;
  knowledge_tag: string;
  questions_attempted: number;
  questions_mastered: number;
  total_attempts: number;
  wrong_attempts: number;
  first_try_accuracy: number;
  eventual_accuracy: number;
  average_attempts_to_master: number;
  last_attempt_at: string;
  mastery_score: number;
}

export interface UserCourseInsights {
  lessonProgress: LessonProgress[];
  skills: LearnerSkillMastery[];
  totalTimeSpentSeconds: number;
  averageVideoPercent: number | null;
  totalAttempts: number;
  wrongAttempts: number;
}

export interface RoomParticipant {
  id: string;
  room_id: string;
  user_id?: string | null;
  display_name: string;
  joined_at: string;
  submitted_at: string | null;
  score: number | null;
  total_questions: number;
  answered_count: number; // how many questions answered so far
  tab_switches?: number;
}

export interface RoomClassMember {
  user_id: string;
  fullname: string;
  email?: string;
  sbd?: string | null;
  class_name?: string | null;
}

// ── Class Management (Quản lý lớp học) ────────────────────────────────────────
export interface Class {
  id: string;
  name: string;
  grade: string;
  subject: string;
  color: string;
  teacher_id: string | null;
  created_at: string;
  /** Denormalized: number of students in this class */
  memberCount?: number;
}

export interface ClassMember {
  class_id: string;
  user_id: string;
  joined_at: string;
  /** Joined user info */
  user?: Pick<User, 'id' | 'email' | 'fullname' | 'avatar_url' | 'role'> & Partial<Pick<User, 'class_name' | 'sbd'>>;
}

export interface ClassAssignment {
  id: string;
  class_id: string;
  type: 'course' | 'exam' | 'material' | 'lesson';
  ref_id: string;
  ref_title: string;
  assigned_by: string | null;
  assigned_at: string;
  deadline: string | null;
  note: string;
  /** Link file tài liệu (Google Drive, hoặc URL file Word, PPT, PDF) */
  attachment_url?: string | null;
  /** Loại tài liệu: word, ppt, pdf, drive, link */
  attachment_type?: 'pdf' | 'word' | 'ppt' | 'drive' | 'link' | null;
  /** Link video YouTube */
  youtube_url?: string | null;
}

export interface ClassAssignmentView {
  id: string;
  assignment_id: string;
  user_id: string;
  document_views: number;
  youtube_views: number;
  completed_count?: number;
  best_score?: number | null;
  last_score?: number | null;
  completed_at?: string | null;
  last_viewed_at: string;
  created_at?: string;
  user?: Pick<User, 'id' | 'email' | 'fullname' | 'avatar_url' | 'role'> & Partial<Pick<User, 'class_name' | 'sbd'>>;
}

// ---------------------------------------------------------------------------
// PADLET TYPES
// ---------------------------------------------------------------------------
export type PadletColor = 'yellow' | 'blue' | 'green' | 'pink' | 'purple' | 'orange';
export type PadletTheme = 'chalkboard' | 'corkboard' | 'gradient' | 'minimal' | 'dark' | 'lavender';
export type PadletLayoutMode = 'wall' | 'columns';

export interface PadletColumn {
  id: string;
  title: string;
}

export interface PadletComment {
  id: string;
  author_name: string;
  content: string;
  created_at: string;
}

export interface PadletNote {
  id: string;
  board_code: string;
  author_name: string;
  title?: string;
  content: string;
  color: PadletColor;
  column_id?: string;
  likes: number;
  is_pinned: boolean;
  comments: PadletComment[];
  created_at: string;
}

export interface PadletBoard {
  id: string;
  code: string;
  title: string;
  description?: string;
  theme: PadletTheme;
  layout_mode: PadletLayoutMode;
  columns?: PadletColumn[];
  is_locked: boolean;
  allow_comments: boolean;
  allow_likes: boolean;
  created_by: string;
  created_at: string;
  notes: PadletNote[];
}

// ---------------------------------------------------------------------------
// DIỄN ĐÀN HỌC SINH (/hoc-sinh)
// ---------------------------------------------------------------------------
export type ForumThreadStatus = 'open' | 'solved' | 'locked' | 'archived';

export interface ForumCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  subject_id: string | null;
  parent_id: string | null;
  order_index: number;
  is_active: boolean;
  created_at: string;
  /** Denormalized for the category grid. */
  thread_count?: number;
  subject?: Subject | null;
}

export type ForumAuthor = Pick<User, 'id' | 'fullname' | 'avatar_url' | 'role'>;

export type ForumReactionKind = 'like' | 'helpful' | 'heart';

export interface ForumPost {
  id: string;
  thread_id: string;
  author_id: string;
  parent_id: string | null;
  body: string;
  is_answer: boolean;
  created_at: string;
  updated_at?: string;
  author?: ForumAuthor | null;
  /** Phase 2 — tổng hợp cảm xúc theo loại. */
  reaction_counts?: Record<ForumReactionKind, number>;
  /** Phase 2 — cảm xúc của người đang xem (null nếu chưa đăng nhập). */
  viewer_reaction?: ForumReactionKind | null;
}

export interface ForumThread {
  id: string;
  category_id: string;
  author_id: string;
  title: string;
  slug: string;
  body: string;
  tags: string[];
  /** Phase 4 — tóm tắt do AI tạo (tuỳ chọn). */
  summary?: string | null;
  status: ForumThreadStatus;
  is_pinned: boolean;
  is_anonymous: boolean;
  views_count: number;
  reply_count: number;
  last_activity_at: string;
  accepted_post_id: string | null;
  created_at: string;
  updated_at?: string;
  category?: ForumCategory | null;
  author?: ForumAuthor | null;
  posts?: ForumPost[];
}

export interface ForumThreadQuery {
  categoryId?: string;
  categorySlug?: string;
  status?: ForumThreadStatus | 'all';
  tag?: string;
  search?: string;
  sort?: 'latest' | 'active' | 'popular';
  limit?: number;
  offset?: number;
}

export interface ForumStats {
  threads: number;
  replies: number;
  members: number;
  solved: number;
}

// ── Phase 2 → 4 ─────────────────────────────────────────────────────────────

export interface ForumReaction {
  post_id: string;
  user_id: string;
  kind: ForumReactionKind;
  created_at?: string;
}

/** Trạng thái tương tác của người đang đăng nhập, load 1 lần cho cả trang. */
export interface ForumInteractionState {
  reactions: Record<string, ForumReactionKind>;
  bookmarks: string[];
  follows: string[];
}

export type ForumNotificationType = 'reply' | 'mention' | 'answer' | 'follow' | 'report';

export interface ForumNotification {
  id: string;
  user_id: string;
  type: ForumNotificationType;
  payload: {
    thread_id?: string;
    thread_title?: string;
    post_id?: string;
    actor?: string;
    [key: string]: unknown;
  };
  read_at: string | null;
  created_at: string;
}

export type ForumReportReason = 'spam' | 'offtopic' | 'abuse' | 'wrong' | 'other';
export type ForumReportStatus = 'open' | 'resolved' | 'dismissed';

export interface ForumReport {
  id: string;
  thread_id: string | null;
  post_id: string | null;
  reporter_id: string;
  reason: ForumReportReason;
  details: string | null;
  status: ForumReportStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  thread?: ForumThread | null;
  reporter?: ForumAuthor | null;
}

export interface ForumUserStat {
  user_id: string;
  threads_count: number;
  answers_count: number;
  accepted_count: number;
  helpful_count: number;
  reputation: number;
  badges: string[];
  user?: ForumAuthor | null;
}

export interface ForumAnalytics {
  totalThreads: number;
  totalReplies: number;
  solvedRate: number;
  openThreads: number;
  reportsOpen: number;
  byCategory: Array<{
    slug: string;
    name: string;
    icon: string | null;
    threads: number;
    replies: number;
    solved: number;
  }>;
  topTags: Array<{ tag: string; count: number }>;
}

export interface ForumThreadPage {
  threads: ForumThread[];
  total: number;
  page: number;
  pageSize: number;
}

