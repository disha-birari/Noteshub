import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createRemoteJWKSet, jwtVerify } from 'https://esm.sh/jose@5';

const FIREBASE_PROJECT_ID = 'dishas-project';
const ADMIN_EMAIL = 'dishabirari21@gmail.com';
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
]);
const ALLOWED_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg']);
const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  isClaimAdmin: boolean;
  idToken: string;
}

async function verifyFirebaseAuth(req: Request): Promise<VerifiedFirebaseUser> {
  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new Error('Missing Firebase Authorization Bearer token.');
  }

  const idToken = match[1].trim();
  const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    audience: FIREBASE_PROJECT_ID,
  });

  const uid = String(payload.sub || '');
  if (!uid) {
    throw new Error('Invalid Firebase token subject.');
  }

  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: payload.email_verified === true,
    isClaimAdmin: payload.admin === true,
    idToken,
  };
}

interface FirestoreField {
  stringValue?: string;
}

async function fetchNoteFromFirestore(noteId: string, idToken: string) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/notes/${encodeURIComponent(
    noteId
  )}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (res.status === 403) {
    throw new Error('FORBIDDEN: Note is pending approval or you lack permission.');
  }
  if (res.status === 404) {
    throw new Error('NOT_FOUND: Note document does not exist.');
  }
  if (!res.ok) {
    throw new Error(`Firestore read failed with status ${res.status}`);
  }

  const doc = (await res.json()) as {
    fields?: Record<string, FirestoreField>;
  };
  const fields = doc.fields || {};
  return {
    status: fields.status?.stringValue || 'pending',
    uploadedBy: fields.uploadedBy?.stringValue || '',
    filePath: fields.filePath?.stringValue || '',
    url: fields.url?.stringValue || '',
  };
}

async function checkIsAdmin(user: VerifiedFirebaseUser): Promise<boolean> {
  if (user.isClaimAdmin) return true;
  if (user.emailVerified && user.email === ADMIN_EMAIL) return true;
  try {
    const adminDocUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/admins/${encodeURIComponent(
      user.uid
    )}`;
    const res = await fetch(adminDocUrl, {
      headers: { Authorization: `Bearer ${user.idToken}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    let user: VerifiedFirebaseUser;
    try {
      user = await verifyFirebaseAuth(req);
    } catch (authErr: unknown) {
      const authMessage = authErr instanceof Error ? authErr.message : String(authErr);
      return jsonResponse({ error: authMessage || 'Invalid or expired Firebase authentication token.' }, 401);
    }
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server storage credentials not configured.' }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const body = (await req.json()) as {
      action?: string;
      noteId?: string;
      fileName?: string;
      mimeType?: string;
      fileSize?: number;
      filePath?: string;
    };

    if (body.action === 'create-upload-url') {
      const fileName = String(body.fileName || '');
      const mimeType = String(body.mimeType || '').toLowerCase();
      const fileSize = Number(body.fileSize || 0);
      const ext = fileName.split('.').pop()?.toLowerCase() || '';

      if (!ALLOWED_EXTS.has(ext) || !ALLOWED_MIME_TYPES.has(mimeType)) {
        return jsonResponse({ error: 'Only PDF, PNG, and JPG files are allowed.' }, 400);
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_FILE_SIZE) {
        return jsonResponse({ error: 'File size must be between 1 byte and 25MB.' }, 400);
      }

      const objectPath = `${user.uid}/${crypto.randomUUID()}_${Date.now()}.${ext}`;
      const { data, error } = await supabaseAdmin.storage
        .from('notes')
        .createSignedUploadUrl(objectPath);

      if (error || !data) {
        return jsonResponse({ error: error?.message || 'Could not create signed upload URL.' }, 500);
      }

      return jsonResponse({
        signedUrl: data.signedUrl,
        token: data.token,
        filePath: objectPath,
      });
    }

    if (body.action === 'get-signed-url') {
      const noteId = String(body.noteId || '').trim();
      if (!noteId) {
        return jsonResponse({ error: 'noteId is required.' }, 400);
      }

      const note = await fetchNoteFromFirestore(noteId, user.idToken);
      if (note.status !== 'published' && note.uploadedBy !== user.uid) {
        const isAdmin = await checkIsAdmin(user);
        if (!isAdmin) {
          return jsonResponse({ error: 'FORBIDDEN: Note is pending approval.' }, 403);
        }
      }
      if (!note.filePath) {
        return jsonResponse({ error: 'No private storage path associated with this note.' }, 404);
      }

      const { data, error } = await supabaseAdmin.storage
        .from('notes')
        .createSignedUrl(note.filePath, 300);

      if (error || !data?.signedUrl) {
        return jsonResponse({ error: error?.message || 'Failed to generate signed URL.' }, 500);
      }

      return jsonResponse({ signedUrl: data.signedUrl, expiresIn: 300 });
    }

    if (body.action === 'delete-object') {
      const noteId = String(body.noteId || '').trim();
      if (!noteId) {
        return jsonResponse({ error: 'noteId is required.' }, 400);
      }

      const note = await fetchNoteFromFirestore(noteId, user.idToken);
      const isAdmin = await checkIsAdmin(user);
      if (note.uploadedBy !== user.uid && !isAdmin) {
        return jsonResponse({ error: 'Only the uploader or an admin can delete this file.' }, 403);
      }

      if (note.filePath) {
        const { error } = await supabaseAdmin.storage.from('notes').remove([note.filePath]);
        if (error) {
          return jsonResponse({ error: error.message }, 500);
        }
      }

      return jsonResponse({ deleted: true });
    }

    if (body.action === 'rollback-upload') {
      const filePath = String(body.filePath || '').trim();
      if (!filePath || !filePath.startsWith(`${user.uid}/`)) {
        return jsonResponse({ error: 'Forbidden: can only roll back your own upload path.' }, 403);
      }
      await supabaseAdmin.storage.from('notes').remove([filePath]);
      return jsonResponse({ rolledBack: true });
    }

    return jsonResponse({ error: 'Unsupported storage action.' }, 400);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.startsWith('FORBIDDEN:')
      ? 403
      : message.startsWith('NOT_FOUND:')
      ? 404
      : message.includes('Token') || message.includes('Firebase')
      ? 401
      : 500;
    return jsonResponse({ error: message }, status);
  }
});
