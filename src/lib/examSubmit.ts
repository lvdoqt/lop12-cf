import { withBase } from './base';

export interface SubmitAttemptPayload {
  attemptId: string;
  answers: Record<string, any>;
  tabSwitches: number;
}

export interface SubmitAttemptResult {
  ok: boolean;
  alreadySubmitted?: boolean;
  message?: string;
}

/**
 * Submits an exam attempt with automatic retry + jittered backoff
 * to survive transient 429/5xx/network spikes when 100+ students finish at once.
 */
export async function submitAttemptWithRetry(
  payload: SubmitAttemptPayload,
  options?: { maxRetries?: number }
): Promise<SubmitAttemptResult> {
  const maxRetries = Math.max(1, options?.maxRetries ?? 3);
  let lastMessage = 'Có lỗi xảy ra khi nộp bài. Vui lòng bấm Nộp bài lại.';

  for (let attemptIndex = 1; attemptIndex <= maxRetries; attemptIndex++) {
    try {
      const res = await fetch(withBase('/api/attempts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);

      if (res.ok) {
        return { ok: true };
      }

      if (data?.alreadySubmitted) {
        return { ok: true, alreadySubmitted: true };
      }

      lastMessage = data?.message || data?.error || lastMessage;

      const isRetryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (!isRetryable || attemptIndex >= maxRetries) {
        return { ok: false, message: lastMessage };
      }
    } catch {
      lastMessage = 'Lỗi kết nối mạng, vui lòng thử lại.';
      if (attemptIndex >= maxRetries) {
        return { ok: false, message: lastMessage };
      }
    }

    const delayMs = 1000 * attemptIndex + Math.floor(Math.random() * 500);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  return { ok: false, message: lastMessage };
}
