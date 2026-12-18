import type { APIRoute } from 'astro';
import { DEFAULT_GEMINI_MODEL } from '../../lib/ai-exam-prompts';

export const prerender = false;

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const MAX_MESSAGE_LENGTH = 4000;
const BURST_WINDOW_MS = 60_000;
const BURST_LIMIT = 5;
const DAILY_WINDOW_MS = 24 * 60 * 60_000;
const DAILY_LIMIT_STUDENT = 30;
const DAILY_LIMIT_STAFF = 100;

const burstBuckets = new Map<string, number[]>();
const dailyBuckets = new Map<string, number[]>();

function checkAiQuota(userId: string, role: string): { ok: true } | { ok: false; retryAfter: number; error: string } {
  const now = Date.now();

  const burstHits = (burstBuckets.get(userId) || []).filter((t) => now - t < BURST_WINDOW_MS);
  if (burstHits.length >= BURST_LIMIT) {
    burstBuckets.set(userId, burstHits);
    const retryAfter = Math.max(1, Math.ceil((burstHits[0] + BURST_WINDOW_MS - now) / 1000));
    return {
      ok: false,
      retryAfter,
      error: `Bạn gửi quá nhanh. Vui lòng đợi ${retryAfter} giây rồi thử lại.`,
    };
  }

  const dailyLimit = role === 'admin' || role === 'teacher' ? DAILY_LIMIT_STAFF : DAILY_LIMIT_STUDENT;
  const dailyHits = (dailyBuckets.get(userId) || []).filter((t) => now - t < DAILY_WINDOW_MS);
  if (dailyHits.length >= dailyLimit) {
    dailyBuckets.set(userId, dailyHits);
    const retryAfter = Math.max(60, Math.ceil((dailyHits[0] + DAILY_WINDOW_MS - now) / 1000));
    return {
      ok: false,
      retryAfter,
      error: `Bạn đã dùng hết ${dailyLimit} lượt hỏi Trợ lý AI trong 24 giờ qua.`,
    };
  }

  burstHits.push(now);
  dailyHits.push(now);
  burstBuckets.set(userId, burstHits);
  dailyBuckets.set(userId, dailyHits);

  if (burstBuckets.size > 1000) {
    for (const [k, hits] of burstBuckets) {
      if (hits.length === 0 || now - hits[hits.length - 1] >= BURST_WINDOW_MS) burstBuckets.delete(k);
    }
  }
  if (dailyBuckets.size > 1000) {
    for (const [k, hits] of dailyBuckets) {
      if (hits.length === 0 || now - hits[hits.length - 1] >= DAILY_WINDOW_MS) dailyBuckets.delete(k);
    }
  }

  return { ok: true };
}

function extractRecommendedGeminiModel(detail: string): string | null {
  const match = detail.match(/use\s+models\/(gemini-[a-z0-9.-]+)/i);
  return match ? match[1] : null;
}

async function callGeminiText(apiKey: string, model: string, prompt: string): Promise<string | null> {
  const doRequest = (modelName: string) =>
    fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      }
    );

  let activeModel = model;
  let response = await doRequest(activeModel);

  if (!response.ok && response.status === 404) {
    const errBody = await response.json().catch(() => null);
    const detail = String(errBody?.error?.message || '');
    const fallbackModel = extractRecommendedGeminiModel(detail) || (activeModel !== 'gemini-2.5-flash' ? 'gemini-2.5-flash' : null);
    if (fallbackModel && fallbackModel !== activeModel) {
      activeModel = fallbackModel;
      response = await doRequest(activeModel);
    }
  }

  if (!response.ok) return null;
  const data = await response.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || null;
}

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const user = locals.user;
    if (!user) {
      return new Response(JSON.stringify({ error: 'Vui lòng đăng nhập để sử dụng Trợ lý AI.' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const body = await request.json().catch(() => null);
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!rawMessage) {
      return new Response(JSON.stringify({ error: 'Vui lòng nhập câu hỏi.' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }
    if (rawMessage.length > MAX_MESSAGE_LENGTH) {
      return new Response(
        JSON.stringify({ error: `Câu hỏi tối đa ${MAX_MESSAGE_LENGTH} ký tự.` }),
        { status: 400, headers: JSON_HEADERS }
      );
    }

    const quota = checkAiQuota(user.id, user.role);
    if (!quota.ok) {
      return new Response(JSON.stringify({ error: quota.error }), {
        status: 429,
        headers: { ...JSON_HEADERS, 'Retry-After': String(quota.retryAfter) },
      });
    }

    // Resolve Gemini API key from Cloudflare runtime env or static env
    const runtimeEnv = locals.runtimeEnv;
    const apiKey = (runtimeEnv && runtimeEnv['GEMINI_API_KEY']) || import.meta.env.GEMINI_API_KEY || '';
    const modelName =
      (runtimeEnv && runtimeEnv['GEMINI_MODEL']) || import.meta.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

    // 1. If Gemini API Key is valid (not empty and not placeholder), fetch response from Google Gemini
    const isValidKey = apiKey && !apiKey.includes('placeholder') && !apiKey.includes('YOUR_KEY') && apiKey.length > 15;
    if (isValidKey) {
      try {
        const prompt = `Bạn là trợ lý học tập lớp 12 chuyên nghiệp theo chương trình GDPT 2018 dành cho học sinh Việt Nam. Hãy trả lời câu hỏi sau một cách dễ hiểu, có ví dụ cụ thể. Sử dụng Markdown để định dạng và sử dụng cú pháp LaTeX (dùng $ cho inline math và $$ cho block math) khi viết các công thức toán, lý, hóa.\n\nCâu hỏi: ${rawMessage}`;
        const aiResponse = await callGeminiText(apiKey, modelName, prompt);
        if (aiResponse) {
          return new Response(JSON.stringify({ response: aiResponse }), { status: 200, headers: JSON_HEADERS });
        }
      } catch (geminiError) {
        console.error('Gemini API call failed, falling back to mock responder:', geminiError);
      }
    }

    // 2. Mock Responder Fallback (Intelligent curriculum answer matching — GDPT 2018)
    const promptLower = rawMessage.toLowerCase();
    let reply = '';

    if (promptLower.includes('đạo hàm') || promptLower.includes('toán') || promptLower.includes('tích phân')) {
      reply = `**Đạo hàm và ứng dụng của Đạo hàm trong chương trình Toán 12 (GDPT 2018):**\n\nTrong Toán học lớp 12, Đạo hàm là công cụ cốt lõi để khảo sát sự biến thiên và vẽ đồ thị hàm số.\n\n1. **Công thức đạo hàm cơ bản:**\n- Hàm đa thức: $(x^n)' = n \\cdot x^{n-1}$\n- Hàm logarit: $(\\ln x)' = \\frac{1}{x}$ và $(\\log_a x)' = \\frac{1}{x \\ln a}$\n- Hàm mũ: $(e^x)' = e^x$ và $(a^x)' = a^x \\ln a$\n\n2. **Ý nghĩa hình học:** Đạo hàm của hàm số $f(x)$ tại điểm $x_0$ là hệ số góc của tiếp tuyến của đồ thị hàm số tại điểm $M(x_0; f(x_0))$:\n$$k = f'(x_0)$$\n\n3. **Cực trị hàm số:** Nếu hàm số $y=f(x)$ đạt cực trị tại điểm $x_0$ và có đạo hàm tại đó thì $f'(x_0) = 0$, đồng thời $f'(x)$ đổi dấu khi đi qua $x_0$.`;
    } else if (promptLower.includes('nhiệt') || promptLower.includes('khí') || promptLower.includes('từ trường') || promptLower.includes('hạt nhân') || promptLower.includes('vật lý')) {
      reply = `**Trọng tâm Vật lí 12 theo chương trình GDPT 2018:**\n\nChương trình Vật lí 12 gồm 4 chủ đề cốt lõi:\n\n1. **Vật lí nhiệt:** Định luật I nhiệt động lực học:\n$$\\Delta U = A + Q$$\nNhiệt lượng chuyển thể / nóng chảy / hóa hơi: $Q = m c \\Delta T$, $Q = \\lambda m$, $Q = L m$.\n\n2. **Khí lí tưởng:** Phương trình trạng thái khí lí tưởng (Clapeyron):\n$$pV = nRT \\quad \\text{và} \\quad \\frac{p_1 V_1}{T_1} = \\frac{p_2 V_2}{T_2}$$\n\n3. **Từ trường & Cảm ứng điện từ:** Lực từ tác dụng lên đoạn dây dẫn mang dòng điện $F = B I L \\sin\\alpha$ và suất điện động cảm ứng $e_c = -\\frac{\\Delta \\Phi}{\\Delta t}$.\n\n4. **Vật lí hạt nhân:** Hệ thức năng lượng liên kết $E_{lk} = \\Delta m c^2$ và định luật phóng xạ $N(t) = N_0 \\cdot 2^{-t/T}$.`;
    } else if (promptLower.includes('ester') || promptLower.includes('lipid') || promptLower.includes('este') || promptLower.includes('hóa') || promptLower.includes('phản ứng') || promptLower.includes('carboxylic')) {
      reply = `**Chuyên đề Ester – Lipid (Hóa học 12 – GDPT 2018):**\n\nEster là dẫn xuất của carboxylic acid, thường có mùi thơm dễ chịu.\n\n1. **Khái niệm:** Khi thay thế nhóm $-OH$ ở nhóm carboxyl của carboxylic acid bằng nhóm $-OR'$ ta thu được ester. Công thức chung của ester no, đơn chức, mạch hở:\n$$C_nH_{2n}O_2 \\quad (n \\ge 2)$$\n\n2. **Tính chất hóa học tiêu biểu (Phản ứng thủy phân):**\n- *Trong môi trường acid (thuận nghịch):*\n$$R-COO-R' + H_2O \\overset{H^+, t^o}{\\rightleftharpoons} R-COOH + R'-OH$$\n- *Trong môi trường kiềm (phản ứng xà phòng hóa - một chiều):*\n$$R-COO-R' + NaOH \\xrightarrow{t^o} R-COONa + R'-OH$$\n\n3. **Phản ứng điều chế (Ester hóa):** Đun nóng carboxylic acid với alcohol có xúc tác $H_2SO_4$ đặc:\n$$R-COOH + R'-OH \\overset{H_2SO_4 \\text{ đặc}, t^o}{\\rightleftharpoons} R-COO-R' + H_2O$$`;
    } else if (promptLower.includes('gen') || promptLower.includes('sinh') || promptLower.includes('di truyền') || promptLower.includes('dna')) {
      reply = `**Cơ chế di truyền và Biến dị (Sinh học 12):**\n\nĐây là phần kiến thức nền tảng trong Sinh học lớp 12.\n\n1. **Quá trình nhân đôi DNA (Tái bản):**\n- Diễn ra trong nhân tế bào, ở pha S của chu kỳ tế bào.\n- Nguyên tắc: *Bán bảo toàn* (giữ lại một nửa sợi cũ) và *Bổ sung* ($A$ liên kết với $T$, $G$ liên kết với $C$).\n\n2. **Phiên mã và Dịch mã:**\n- *Phiên mã:* Tổng hợp phân tử RNA từ mạch mã gốc của gene.\n- *Dịch mã:* Tổng hợp chuỗi polypeptide (protein) từ khuôn mẫu mRNA.\n\n3. **Cơ chế liên kết bổ sung:**\nSố lượng nucleotide của DNA được xác định theo nguyên tắc bổ sung:\n$$A = T, \\quad G = C$$\n$$N = 2A + 2G = 2T + 2C$$`;
    } else if (promptLower.includes('relative') || promptLower.includes('tiếng anh') || promptLower.includes('grammar') || promptLower.includes('mệnh đề')) {
      reply = `**Mệnh đề quan hệ (Relative Clauses) trong Tiếng Anh 12:**\n\nMệnh đề quan hệ được dùng để bổ nghĩa cho danh từ đứng trước nó.\n\n1. **Đại từ quan hệ làm Chủ ngữ/Tân ngữ:**\n- **Who**: Chỉ người (làm chủ ngữ/tân ngữ).\n- **Whom**: Chỉ người (chỉ làm tân ngữ).\n- **Which**: Chỉ vật (làm chủ ngữ/tân ngữ).\n- **That**: Dùng thay thế cho *who, whom, which* trong mệnh đề xác định (Defining Clause).\n\n2. **Đại từ quan hệ chỉ Sở hữu:**\n- **Whose**: Đứng giữa hai danh từ để chỉ mối quan hệ sở hữu ($N_1 + \\text{whose} + N_2$).\n\n3. **Trạng từ quan hệ (Relative Adverbs):**\n- **When**: Chỉ thời gian (= *at/on/in which*).\n- **Where**: Chỉ nơi chốn (= *at/in/to which*).\n- **Why**: Chỉ lý do (= *for which*).`;
    } else {
      reply = `Chào cậu! Mình là Trợ lý Học tập AI lớp 12 (chương trình GDPT 2018) đây.\n\nHãy đặt các câu hỏi cụ thể hơn về các môn học Toán, Lí, Hóa, Sinh, Anh để mình có thể giải thích chi tiết nhất kèm các công thức dưới dạng LaTeX nhé.\n\nVí dụ cậu có thể gõ:\n- *"Ứng dụng đạo hàm khảo sát hàm số"*\n- *"Phương trình trạng thái khí lí tưởng"*\n- *"Tính chất hóa học của ester"*`;
    }

    return new Response(JSON.stringify({ response: reply }), { status: 200, headers: JSON_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: JSON_HEADERS });
  }
};
