import type { APIRoute } from 'astro';
import { createAdminSupabase } from '../../../../lib/supabase';

export const prerender = false;

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

async function sha1Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-1', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

async function uploadToCloudinary(params: {
  file: File;
  cloudName: string;
  uploadPreset?: string;
  apiKey?: string;
  apiSecret?: string;
  folder?: string;
}): Promise<string | null> {
  const cloudName = params.cloudName.trim();
  if (!cloudName) return null;

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;
  const folder = params.folder || 'lop12-exams';

  // Mode 1: Unsigned Upload Preset (fastest & works from client UI or server env)
  if (params.uploadPreset && params.uploadPreset.trim()) {
    const fd = new FormData();
    fd.append('file', params.file);
    fd.append('upload_preset', params.uploadPreset.trim());
    fd.append('folder', folder);

    const res = await fetch(endpoint, { method: 'POST', body: fd });
    if (res.ok) {
      const data = await res.json();
      if (data?.secure_url) return String(data.secure_url);
    } else {
      const errText = await res.text().catch(() => '');
      console.warn('[upload-image] Cloudinary unsigned upload failed:', res.status, errText);
    }
  }

  // Mode 2: Signed Upload via API Key + Secret (Web Crypto SHA-1, Cloudflare Workers compatible)
  if (params.apiKey && params.apiSecret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const toSign = `folder=${folder}&timestamp=${timestamp}${params.apiSecret.trim()}`;
    const signature = await sha1Hex(toSign);

    const fd = new FormData();
    fd.append('file', params.file);
    fd.append('folder', folder);
    fd.append('timestamp', timestamp);
    fd.append('api_key', params.apiKey.trim());
    fd.append('signature', signature);

    const res = await fetch(endpoint, { method: 'POST', body: fd });
    if (res.ok) {
      const data = await res.json();
      if (data?.secure_url) return String(data.secure_url);
    } else {
      const errText = await res.text().catch(() => '');
      console.warn('[upload-image] Cloudinary signed upload failed:', res.status, errText);
    }
  }

  return null;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user;
  if (!user || (user.role !== 'admin' && user.role !== 'teacher')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ error: 'Chưa có tệp hình ảnh.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const ext = ALLOWED_MIME[file.type];
    if (!ext) {
      return new Response(JSON.stringify({ error: 'Chỉ hỗ trợ ảnh PNG, JPG, WebP hoặc GIF.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return new Response(JSON.stringify({ error: 'Ảnh minh họa vượt quá giới hạn 5 MB.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const runtimeEnv = (locals as any).runtimeEnv as Record<string, string | undefined> | undefined;
    const envGet = (k: string) => (runtimeEnv && runtimeEnv[k]) || (import.meta.env as any)[k] || '';

    // 1. Priority #1: Upload to Cloudinary (from form fields or server env)
    const cloudName =
      ((formData.get('cloudinary_cloud_name') as string) || '').trim() || envGet('CLOUDINARY_CLOUD_NAME');
    const uploadPreset =
      ((formData.get('cloudinary_upload_preset') as string) || '').trim() || envGet('CLOUDINARY_UPLOAD_PRESET');
    const apiKey = envGet('CLOUDINARY_API_KEY');
    const apiSecret = envGet('CLOUDINARY_API_SECRET');

    if (cloudName && (uploadPreset || (apiKey && apiSecret))) {
      const cloudinaryUrl = await uploadToCloudinary({
        file,
        cloudName,
        uploadPreset,
        apiKey,
        apiSecret,
      });
      if (cloudinaryUrl) {
        return new Response(JSON.stringify({ success: true, url: cloudinaryUrl, provider: 'cloudinary' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 2. Priority #2: Fallback to Supabase Storage (`exam-assets` -> `forum-files`)
    const bytes = await file.arrayBuffer();
    const adminSupabase = createAdminSupabase(runtimeEnv);

    if (adminSupabase) {
      const storagePath = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await adminSupabase.storage.from('exam-assets').upload(storagePath, bytes, {
        contentType: file.type,
        upsert: false,
      });

      if (!error) {
        const { data } = adminSupabase.storage.from('exam-assets').getPublicUrl(storagePath);
        return new Response(JSON.stringify({ success: true, url: data.publicUrl, provider: 'supabase' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const { error: fallbackErr } = await adminSupabase.storage.from('forum-files').upload(`exams/${storagePath}`, bytes, {
        contentType: file.type,
        upsert: false,
      });
      if (!fallbackErr) {
        const { data } = adminSupabase.storage.from('forum-files').getPublicUrl(`exams/${storagePath}`);
        return new Response(JSON.stringify({ success: true, url: data.publicUrl, provider: 'supabase' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // 3. Priority #3: Local mock fallback -> Data URL
    const bytesUint8 = new Uint8Array(bytes);
    let binary = '';
    for (let i = 0; i < bytesUint8.byteLength; i++) {
      binary += String.fromCharCode(bytesUint8[i]);
    }
    const dataUrl = `data:${file.type};base64,${btoa(binary)}`;
    return new Response(JSON.stringify({ success: true, url: dataUrl, provider: 'inline' }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Không thể tải ảnh minh họa lên hệ thống.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
