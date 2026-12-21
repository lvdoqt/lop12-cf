import type { APIRoute } from 'astro';

export const prerender = false;
import { db } from '../../services/db';

import { uuidToSeed, mulberry32 } from '../../lib/random';
import { buildShuffledExam, getEffectiveExamScoring, isShortAnswerMatch } from '../../lib/exam';
import { calculateVsatIRTScore } from '../../lib/irt';

const SUBMIT_GRACE_MS = 120_000;

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const { attemptId, answers, tabSwitches } = await request.json();
    
    if (!attemptId || typeof answers !== 'object' || answers === null || Array.isArray(answers)) {
      return new Response(JSON.stringify({ error: 'Attempt ID and valid answers object are required' }), { status: 400 });
    }

    // 1. Get the attempt details to know which exam is being taken
    const attempt = await db.getAttemptById(attemptId);
    if (!attempt) {
      return new Response(JSON.stringify({ error: 'Attempt not found' }), { status: 404 });
    }

    // Security: Kiểm tra quyền sở hữu attempt (nếu attempt gắn với user)
    const user = locals.user;
    if (attempt.user_id && attempt.user_id !== user?.id) {
      return new Response(JSON.stringify({ error: 'Forbidden: Bạn không có quyền nộp bài thi này' }), { status: 403 });
    }

    // Security: Chặn nộp đè bài thi đã kết thúc
    if (attempt.finished_at || attempt.score !== null) {
      return new Response(JSON.stringify({ error: 'Bài thi này đã được nộp trước đó', alreadySubmitted: true }), { status: 400 });
    }

    const exam = attempt.exam || (await db.getExamById(attempt.exam_id));
    if (!exam) {
      return new Response(JSON.stringify({ error: 'Exam not found' }), { status: 404 });
    }

    const isStaff = Boolean(user && (user.role === 'admin' || user.role === 'teacher'));
    if (!isStaff) {
      const nowMs = Date.now();
      const openMs = exam.settings?.open_at ? new Date(exam.settings.open_at).getTime() : NaN;
      if (!Number.isNaN(openMs) && nowMs < openMs) {
        return new Response(JSON.stringify({ error: 'Ca thi chưa mở.' }), { status: 403 });
      }
      const closeMs = exam.settings?.close_at ? new Date(exam.settings.close_at).getTime() : NaN;
      if (!Number.isNaN(closeMs) && nowMs > closeMs + SUBMIT_GRACE_MS) {
        return new Response(JSON.stringify({ error: 'Ca thi đã đóng, không thể nộp bài sau thời hạn.', expired: true }), { status: 400 });
      }
      const startedMs = attempt.started_at ? new Date(attempt.started_at).getTime() : NaN;
      if (exam.duration > 0 && !Number.isNaN(startedMs)) {
        const deadlineMs = startedMs + exam.duration * 60_000 + SUBMIT_GRACE_MS;
        if (nowMs > deadlineMs) {
          return new Response(JSON.stringify({ error: 'Đã quá thời gian làm bài cho phép của đề thi này.', expired: true }), { status: 400 });
        }
      }
    }
    const scoringCfg = getEffectiveExamScoring(exam);
    const isVsat = scoringCfg.isVsat;
    const ppq = scoringCfg.pointPerQuestion;
    const ppSa = scoringCfg.pointPerSa;

    // 2. Fetch all questions and correct answers for this exam
    const examQuestions = await db.getQuestionsByExamId(attempt.exam_id);
    if (examQuestions.length === 0) {
      return new Response(JSON.stringify({ error: 'No questions found for this exam' }), { status: 400 });
    }

    // 3. Shuffle exactly as the client saw it
    const prng = mulberry32(uuidToSeed(attemptId));
    const shuffledExamQuestions = buildShuffledExam(examQuestions, prng, exam.settings);

    let totalScore = 0;
    const irtItems: Array<{ question: any; scoreFraction: number }> = [];
    const answerDetails: Array<{
      question_id: string;
      question_index: number;
      question_type: string;
      selected_answer: any;
      selected_label: string;
      correct_label: string;
      is_correct: boolean;
      earned_score: number;
      max_score: number;
    }> = [];
    const optLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

    // 4. Grade each question based on the shuffled state
    shuffledExamQuestions.forEach((q, qIdx) => {
      const submitted = answers[q.id]; // Can be string, string[], or Record/string for msq/sa
      const questionIndex = qIdx + 1;

      // Read / Listen / Cloze (read_cloze): each sub-question counts individually
      if (q.type === 'read' || q.type === 'list' || q.type === 'read_cloze') {
        const subs = (q.metadata && (q.metadata as any).questions) || [];
        let correctSubs = 0;
        let qEarned = 0;
        const selParts: string[] = [];
        const corrParts: string[] = [];
        subs.forEach((sq: any, i: number) => {
          const sel = submitted && typeof submitted === 'object' && !Array.isArray(submitted)
            ? (submitted as Record<string, string>)[String(i)]
            : undefined;
          const corr = String(sq.correct_option || '').toUpperCase();
          selParts.push(`${i + 1}:${sel ? String(sel).toUpperCase() : '—'}`);
          corrParts.push(`${i + 1}:${corr || '—'}`);
          if (sel && String(sel).toUpperCase() === corr) {
            const pts = isVsat ? 6 : ppq;
            totalScore += pts;
            qEarned += pts;
            correctSubs++;
          }
        });
        const qMax = subs.length * (isVsat ? 6 : ppq);
        answerDetails.push({
          question_id: q.id,
          question_index: questionIndex,
          question_type: q.type,
          selected_answer: submitted ?? null,
          selected_label: selParts.join(', '),
          correct_label: corrParts.join(', '),
          is_correct: subs.length > 0 && correctSubs === subs.length,
          earned_score: Math.round(qEarned * 100) / 100,
          max_score: Math.round(qMax * 100) / 100,
        });
        irtItems.push({
          question: q,
          scoreFraction: subs.length > 0 ? (correctSubs / subs.length) : 0,
        });
        return;
      }

      // V-SAT matching: every left-side prompt must map to the correct letter.
      if (q.type === 'matching') {
        const subs = (q.metadata as any)?.questions || [];
        let correctPairs = 0;
        const selParts: string[] = [];
        const corrParts: string[] = [];
        subs.forEach((sq: any, i: number) => {
          const sel = submitted && typeof submitted === 'object' && !Array.isArray(submitted)
            ? String((submitted as Record<string, string>)[String(i)] || '').toUpperCase()
            : '';
          const corr = String(sq.correct_option || '').toUpperCase();
          selParts.push(`${i + 1}:${sel || '—'}`);
          corrParts.push(`${i + 1}:${corr || '—'}`);
          if (sel && sel === corr) correctPairs++;
        });
        const qEarned = isVsat ? correctPairs * 1.5 : (correctPairs === subs.length && subs.length > 0 ? ppq : 0);
        const qMax = isVsat ? subs.length * 1.5 : ppq;
        if (submitted && typeof submitted === 'object' && !Array.isArray(submitted)) {
          totalScore += qEarned;
        }
        answerDetails.push({
          question_id: q.id,
          question_index: questionIndex,
          question_type: q.type,
          selected_answer: submitted ?? null,
          selected_label: selParts.join(', '),
          correct_label: corrParts.join(', '),
          is_correct: subs.length > 0 && correctPairs === subs.length,
          earned_score: Math.round(qEarned * 100) / 100,
          max_score: Math.round(qMax * 100) / 100,
        });
        irtItems.push({
          question: q,
          scoreFraction: subs.length > 0 ? (correctPairs / subs.length) : 0,
        });
        return;
      }

      // V-SAT English open cloze: grade every blank independently and
      // case-insensitively; each blank accepts one or more configured answers.
      if (q.type === 'cloze_text') {
        const blanks = (q.metadata as any)?.questions || [];
        let correctBlanks = 0;
        let qEarned = 0;
        const selParts: string[] = [];
        const corrParts: string[] = [];
        blanks.forEach((blank: any, i: number) => {
          const rawActual = submitted && typeof submitted === 'object' && !Array.isArray(submitted)
            ? String((submitted as Record<string, string>)[String(i)] || '').trim()
            : '';
          const actual = rawActual.toLowerCase();
          const accepted = (Array.isArray(blank.accepted_answers) ? blank.accepted_answers : [blank.correct_answer])
            .map((x: any) => String(x || '').trim().toLowerCase());
          selParts.push(`${i + 1}:${rawActual || '—'}`);
          corrParts.push(`${i + 1}:${String(blank.correct_answer || accepted[0] || '—')}`);
          if (actual && accepted.includes(actual)) {
            const pts = isVsat ? 6 : ppq;
            totalScore += pts;
            qEarned += pts;
            correctBlanks++;
          }
        });
        const qMax = blanks.length * (isVsat ? 6 : ppq);
        answerDetails.push({
          question_id: q.id,
          question_index: questionIndex,
          question_type: q.type,
          selected_answer: submitted ?? null,
          selected_label: selParts.join(', '),
          correct_label: corrParts.join(', '),
          is_correct: blanks.length > 0 && correctBlanks === blanks.length,
          earned_score: Math.round(qEarned * 100) / 100,
          max_score: Math.round(qMax * 100) / 100,
        });
        irtItems.push({
          question: q,
          scoreFraction: blanks.length > 0 ? (correctBlanks / blanks.length) : 0,
        });
        return;
      }

      const correctAnswers = q.answers.filter(a => a.is_correct).map(a => a.id);
      const answerLetterById = new Map(
        q.answers.map((a, idx) => [a.id, optLetters[idx] || String(idx + 1)])
      );
      const correctLabelDefault = correctAnswers.map(id => answerLetterById.get(id) || id).join(', ');

      if (!submitted) {
        const qMax = q.type === 'tl' ? 0 : q.type === 'msq' ? (isVsat ? 6 : 1) : q.type === 'sa' ? (isVsat ? 6 : ppSa) : (isVsat ? 6 : ppq);
        answerDetails.push({
          question_id: q.id,
          question_index: questionIndex,
          question_type: q.type,
          selected_answer: null,
          selected_label: 'Bỏ trống',
          correct_label: q.type === 'sa' ? String(q.answer || '') : q.type === 'msq'
            ? q.answers.map((a, idx) => `${String.fromCharCode(97 + idx)}:${a.is_correct ? 'Đúng' : 'Sai'}`).join(', ')
            : correctLabelDefault,
          is_correct: false,
          earned_score: 0,
          max_score: qMax,
        });
        irtItems.push({ question: q, scoreFraction: 0 });
        return; // Left blank
      }

      let isCorrect = false;
      let qEarned = 0;
      let qMax = isVsat ? 6 : ppq;
      let selectedLabel = '';
      let correctLabel = correctLabelDefault;

      // ordering: treat same as single_choice (answer ID comparison)
      if (q.type === 'mcq' || q.type === 'single_choice' || q.type === 'true_false' || q.type === 'ordering') {
        // Submitted is a string representing the answer ID
        const selectedId = typeof submitted === 'string' ? submitted : submitted[0];
        selectedLabel = answerLetterById.get(selectedId) || String(selectedId || '');
        if (correctAnswers.includes(selectedId)) {
          isCorrect = true;
        }
        irtItems.push({ question: q, scoreFraction: isCorrect ? 1.0 : 0.0 });
      } else if (q.type === 'multiple_choice') {
        // Submitted should be an array of answer IDs
        const selectedIds = Array.isArray(submitted) ? submitted : [submitted];
        selectedLabel = selectedIds.map(id => answerLetterById.get(id) || id).join(', ');
        
        // Check if selected matches correct answers exactly (all correct selected and no incorrect selected)
        const allCorrectSelected = correctAnswers.every(id => selectedIds.includes(id));
        const noIncorrectSelected = selectedIds.every(id => correctAnswers.includes(id));
        
        if (allCorrectSelected && noIncorrectSelected && correctAnswers.length === selectedIds.length) {
          isCorrect = true;
        }
        irtItems.push({ question: q, scoreFraction: isCorrect ? 1.0 : 0.0 });
      } else if (q.type === 'msq') {
        qMax = isVsat ? 6 : 1;
        correctLabel = q.answers
          .map((a, idx) => `${String.fromCharCode(97 + idx)}:${a.is_correct ? 'Đúng' : 'Sai'}`)
          .join(', ');
        // Submitted is an object mapping option ID -> "Đúng" or "Sai"
        let fraction = 0;
        if (typeof submitted === 'object' && submitted !== null) {
          let correctSubItems = 0;
          const selParts: string[] = [];
          q.answers.forEach((a, idx) => {
            const studentChoice = (submitted as any)[a.id];
            const correctChoice = a.is_correct ? 'Đúng' : 'Sai';
            selParts.push(`${String.fromCharCode(97 + idx)}:${studentChoice || '—'}`);
            if (studentChoice === correctChoice) correctSubItems++;
          });
          selectedLabel = selParts.join(', ');
          fraction = q.answers.length > 0 ? (correctSubItems / q.answers.length) : 0;
          isCorrect = q.answers.length > 0 && correctSubItems === q.answers.length;
          if (isVsat) {
            const vsatTrueFalsePoints = [0, 1, 2, 3, 6];
            qEarned = vsatTrueFalsePoints[Math.min(correctSubItems, 4)] || 0;
            totalScore += qEarned;
          } else {
            // Chấm theo quy chế Bộ GD&ĐT: đúng 1 ý = 0.1đ, 2 ý = 0.25đ, 3 ý = 0.5đ, 4 ý = 1đ
            const moEdTrueFalsePoints = [0, 0.1, 0.25, 0.5, 1];
            qEarned = moEdTrueFalsePoints[Math.min(correctSubItems, 4)] || 0;
            totalScore += qEarned;
          }
        }
        irtItems.push({ question: q, scoreFraction: fraction });
      } else if (q.type === 'sa') {
        qMax = isVsat ? 6 : ppSa;
        selectedLabel = String(submitted || '').trim();
        correctLabel = String(q.answer || '');
        if (typeof submitted === 'string' && q.answer) {
          isCorrect = isShortAnswerMatch(submitted, q.answer);
        }
        irtItems.push({ question: q, scoreFraction: isCorrect ? 1.0 : 0.0 });
      } else if (q.type === 'tl') {
        qMax = 0;
        selectedLabel = typeof submitted === 'string' ? submitted.trim() : JSON.stringify(submitted);
        correctLabel = 'Tự luận (GV chấm)';
      }

      if (isCorrect && q.type !== 'msq') {
        if (isVsat) {
          qEarned = 6;
          totalScore += 6;
        } else if (q.type === 'sa') {
          qEarned = ppSa;
          totalScore += ppSa; // sa trả lời ngắn: mặc định 0.5đ (hoặc theo cấu hình đề)
        } else {
          qEarned = ppq;
          totalScore += ppq;
        }
      }

      answerDetails.push({
        question_id: q.id,
        question_index: questionIndex,
        question_type: q.type,
        selected_answer: submitted ?? null,
        selected_label: selectedLabel || '—',
        correct_label: correctLabel || '—',
        is_correct: isCorrect,
        earned_score: Math.round(qEarned * 100) / 100,
        max_score: Math.round(qMax * 100) / 100,
      });
    });

    // Làm tròn 2 chữ số thập phân để tránh sai số dấu phẩy động (vd: 0.1 + 0.25)
    const score = Math.round(totalScore * 100) / 100; // V-SAT: raw /150; standard exams: điểm theo cấu hình

    let abilityScore: number | null = null;
    if (isVsat) {
      const irtResult = calculateVsatIRTScore(irtItems);
      abilityScore = irtResult.abilityScore;
    }

    // 5. Save results to database
    const scoringPayload: { raw_score?: number | null; ability_score?: number | null; tab_switches?: number } = {
      ...(isVsat ? { raw_score: score, ability_score: abilityScore } : {}),
      tab_switches: typeof tabSwitches === 'number' ? Math.max(0, Math.floor(tabSwitches)) : 0
    };

    const updatedAttempt = await db.submitAttempt(
      attemptId,
      score,
      answers,
      scoringPayload,
      (attempt.answers_submitted as Record<string, any>) || {}
    );

    // Save per-question detailed student selections to Supabase attempt_answers
    await db.saveAttemptAnswers(attemptId, answerDetails);

    // Ghi nhận hoàn thành đề thi giáo viên giao (nếu học sinh thuộc lớp được giao đề này)
    if (attempt.user_id) {
      await db.recordExamAssignmentCompletion(attempt.user_id, attempt.exam_id, score, { examSlug: exam.slug })
        .catch(err => console.warn('[api/attempts] recordExamAssignmentCompletion error:', err));
    }

    return new Response(JSON.stringify({
      success: true,
      score,
      rawScore: isVsat ? score : null,
      abilityScore,
      attempt: updatedAttempt
    }), { status: 200 });

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
};
