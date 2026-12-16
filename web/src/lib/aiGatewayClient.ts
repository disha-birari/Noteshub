import { auth } from './firebase';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

/**
 * Sends an authenticated POST request (JSON or multipart FormData) to the
 * server-side `ai-gateway` Supabase Edge Function using the caller's Firebase ID token.
 */
export async function callAIGateway<T>(body: FormData | Record<string, unknown>): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to use AI and voice features.');
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Supabase Edge Function configuration is missing.');
  }

  const firebaseToken = await currentUser.getIdToken();
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${firebaseToken}`,
    apikey: SUPABASE_ANON_KEY,
  };
  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/ai-gateway`, {
    method: 'POST',
    headers,
    body: isFormData ? body : JSON.stringify(body),
  });

  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `AI gateway returned status ${response.status}.`);
  }

  return data;
}

/**
 * Streams text tokens from `ai-gateway` over SSE (`onToken` callback),
 * returning the full accumulated response string.
 */
export async function streamAIGateway(
  payload: Record<string, unknown>,
  onToken: (accumulated: string) => void
): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to use AI and voice features.');
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Supabase Edge Function configuration is missing.');
  }

  const firebaseToken = await currentUser.getIdToken();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/ai-gateway`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseToken}`,
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'generate', stream: true, payload }),
  });

  if (!response.ok) {
    const errData = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || `AI gateway returned status ${response.status}.`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !response.body) {
    const data = (await response.json().catch(() => ({}))) as { result?: unknown };
    const text = typeof data.result === 'string' ? data.result : String(data.result ?? '');
    onToken(text);
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as { token?: string; done?: boolean };
        if (parsed.token) {
          accumulated += parsed.token;
          onToken(accumulated);
        }
      } catch {
        // Ignore malformed SSE chunk
      }
    }
  }

  return accumulated;
}
