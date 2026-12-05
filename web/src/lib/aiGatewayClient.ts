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
