# Noteshub — Tech Stack & Architecture Reference

> Presentation-ready technical overview of the **Noteshub** platform, detailing every technology, model, API, security mechanism, and where each is implemented in the codebase.

---

## 1. High-Level Architecture

Noteshub is built as a **Static-Exported Next.js Frontend** deployed on **Firebase Hosting**, backed by **Firebase** (Authentication, Cloud Firestore, Security Rules), **Supabase** (Private Object Storage with PostgreSQL RLS + Deno Edge Functions), **Browser WASM Document/OCR Processing**, and a **Multi-Provider AI + Deep Learning + ReAct Agentic Pipeline**.

```mermaid
flowchart LR
    UI["Next.js 16 + React 19 + Tailwind CSS v4 (Firebase Hosting)"]
    Auth["Firebase Auth (Email / Google OAuth)"]
    FS["Cloud Firestore + Security Rules"]
    Edge["Supabase Edge Function (Deno + jose JWKS)"]
    Bucket["Supabase Private Storage (notes bucket + RESTRICTIVE RLS)"]
    WASM["Client WASM Pipeline (pdfjs-dist + Tesseract.js + SHA-256 / dHash)"]
    LLM["Multi-Provider LLM Cascade (Gemini 2.0 Flash / Groq / OpenRouter)"]
    Voice["Voice DL + ReAct Agent (Whisper ASR + Embeddings + Wikipedia / DuckDuckGo)"]

    UI --> Auth
    UI --> FS
    UI --> WASM
    UI -->|"Bearer Firebase ID Token"| Edge
    Edge -->|"Verify Status & Ownership"| FS
    Edge -->|"300s Signed URLs"| Bucket
    UI --> LLM
    LLM -->|"RAG-lite Cache"| FS
    UI --> Voice
    Voice -->|"Deadlines & Vectors"| FS
```

---

## 2. Frontend & UI Stack

| Technology | Version / Spec | Purpose & Where Used |
|---|---|---|
| **Next.js** | `16.2.4` (App Router, Turbopack, `output: 'export'`) | Powers all 20 routes under `web/src/app/` (Landing, Auth, Dashboard, Library, Saved, AI Assistant, Voice Assistant, AI Study Center, Workspace, Blueprint, Study Circles, Planner, Focus Timer, Activity, Settings, Admin) exported statically to `web/out` via `web/next.config.ts`. |
| **React & TypeScript** | React `19.2.4`, TypeScript `^5` | Strict type-safe UI components, custom hooks (`useAuth`, `useMounted`), and business logic modules in `web/src/lib/`. |
| **Tailwind CSS & UI Primitives** | Tailwind `^4`, `shadcn`, `@base-ui/react`, `lucide-react` | Responsive layout, sidebar navigation (`web/src/components/Sidebar.tsx`), interactive wizards (`web/src/components/UploadNoteModal.tsx`), semester/subject inventory grids (`web/src/components/SemesterSubjectNotesGrid.tsx`), and structured Markdown rendering (`web/src/components/StructuredAIResponse.tsx`). |
| **Framer Motion & date-fns** | `framer-motion ^12.38.0`, `date-fns ^4.3.0` | Smooth page/modal transitions, 3D flashcard flip animations (`web/src/app/dashboard/ai-tools/workspace/page.tsx`), chat animations (`web/src/app/dashboard/ai/page.tsx`), and relative timestamps in Study Circles and Activity feeds. |

---

## 3. Backend, Authentication, Database & Storage Security

| Technology | Role & Implementation Details |
|---|---|
| **Firebase Authentication** (`firebase ^12.12.1`) | Supports Email/Password and Google Sign-In (`GoogleAuthProvider`) configured in `web/src/lib/firebase.ts` and `firebase.json`. Issues JWT ID tokens verified by both Firestore Rules and Supabase Edge Functions. |
| **Cloud Firestore** | Real-time (`onSnapshot`) NoSQL database storing `users`, `notes`, `bookmarks`, `studyPlans`, `blueprints`, `circles`, `messages`, `admins`, `aiCache`, `lectureTranscripts`, and `noteVectors`. |
| **Firestore Security Rules** (`firestore.rules`) | Enforces owner-only access on user subcollections (`studyPlans`, `blueprints`, `lectureTranscripts`, `noteVectors`, etc.), admin RBAC (`isAdmin()`), and note privacy (`status == 'published'`, uploader, or admin only). Student uploads are forced to start as `status: 'pending'` and cannot self-publish. |
| **Firebase Hosting** | Serves the production static bundle at `https://dishas-project.web.app` with `cleanUrls: true` (`firebase.json`). |
| **Supabase Storage (Private Bucket)** | Stores uploaded PDFs and handwritten image notes inside a private `notes` bucket (`public = false`, 25 MB max, PDF/PNG/JPEG). Locked down with PostgreSQL `AS RESTRICTIVE` `SELECT` / `INSERT` / `UPDATE` / `DELETE` RLS policies (`web/supabase/migrations/20261203160000_private_notes_bucket_and_rls.sql`) so direct anonymous/client access is rejected. |
| **Supabase Edge Function (Deno + `jose@5`)** | `web/supabase/functions/notes-storage/index.ts` verifies incoming Firebase ID tokens against Google's JWKS keys, checks note authorization in Firestore via REST, and uses Supabase `service_role` to mint single-use signed upload URLs, 300-second signed read URLs, and authorized object deletes (`web/src/lib/storage.ts`). |

---

## 4. Document Processing, OCR & Multi-Layer Duplicate Prevention

| Technology | Role & Implementation Details |
|---|---|
| **`pdfjs-dist ^5.7.284`** | Runs locally in the browser using `/pdf.worker.min.mjs` (`web/src/lib/pdfParser.ts`) to extract text from up to 10 PDF pages and render page 1 onto a `9x8` canvas for visual perceptual hashing. |
| **`tesseract.js ^7.0.0`** | Performs browser-side OCR (`eng`) on uploaded handwritten notes and image files (`web/src/lib/tesseractParser.ts`). |
| **Web Crypto SHA-256 + Jaccard + 64-bit dHash** | Implemented in `web/src/lib/noteUtils.ts`, `web/src/components/UploadNoteModal.tsx`, and `web/src/lib/storage.ts` to block duplicate uploads across four layers: exact file bytes (`contentHash`), normalized extracted text (`textHash`), `>= 80%` 3-word shingle Jaccard overlap, and visual similarity via 64-bit dHash Hamming distance (`<= 6` bits) for scanned/handwritten PDFs and images. |
| **In-Browser PDF Builder** | `buildLecturePdfFile` in `web/src/lib/voiceAndVector.ts` generates multi-page PDF files directly in-browser from Voice Assistant summaries, web context, and lecture transcripts before passing them through duplicate checks and private upload. |

---

## 5. Generative AI, Deep Learning & Agentic Workflows

| Technology / Model | Role & Implementation Details |
|---|---|
| **Multi-Provider LLM Failover** | Implemented in `web/src/lib/aiClient.ts`, `web/src/lib/aiHelpers.ts`, and `web/src/app/api/ai/generate/route.ts`. Automatically cascades across **Gemini 2.0 Flash** (`@google/generative-ai ^0.24.1`), **Groq** (`openai/gpt-oss-120b`), and **OpenRouter** (`google/gemini-4-neon`, `nvidia/nemotron-3.5-super-vl:free`). |
| **RAG-lite Semantic Cache** | Stores and retrieves structured Q&A and summaries in Firestore (`aiCache`, `formatVersion: 2`) using exact query lookup and keyword-tag Jaccard similarity (`>= 0.3`), serving repeat queries in `<50ms` (`web/src/lib/aiClient.ts`). |
| **Structured AI Output Pipeline** | `STRUCTURED_ANSWER_FORMAT_GUIDE` (`web/src/lib/aiHelpers.ts`) + custom Markdown parser/renderer `StructuredAIResponse` (`web/src/components/StructuredAIResponse.tsx`) format AI responses with section headings, comparison tables, copyable syntax blocks, numbered steps, and academic scope guardrails across `ai/page.tsx`, `ai-tools/workspace/page.tsx`, `ai-tools/blueprint/page.tsx`, `PDFStudyStudio.tsx`, `circles/chat/page.tsx`, and `voice/page.tsx`. |
| **Groq Whisper ASR** (`whisper-large-v3-turbo` → `whisper-large-v3`) | Transcribes live microphone recordings (`MediaRecorder` API) and uploaded lecture audio (`.mp3`, `.wav`, `.m4a`, `.webm`, `.ogg`) with segment timestamps (`response_format: 'verbose_json'`) in `web/src/lib/voiceAndVector.ts` and `web/src/app/dashboard/voice/page.tsx`. |
| **Dense Embeddings & Vector Search** | Generates `1536`-dim vectors via **OpenRouter `openai/text-embedding-3-small`** (with fallbacks to Gemini `gemini-embedding-001` and deterministic `256`-dim local word/trigram hashing), indexes lecture and library note chunks in Firestore `users/{uid}/noteVectors`, and performs cosine similarity retrieval (`>= 0.28`). |
| **ReAct (Reason + Act) Agent** | `runVoiceReActAgent` (`web/src/lib/reactAgent.ts`) analyzes transcripts (`voice-react` JSON mode), searches personal vectorized notes, looks up missing technical definitions via **Wikipedia OpenSearch/REST** and **DuckDuckGo Instant Answer APIs**, syncs detected deadlines to Firestore `studyPlans` (**AI Study Planner** & **Exam Timeline**), and generates **Google Calendar** links + `.ics` files. |

---

## 6. External Academic Data Integrations

| Service / API | Where Used |
|---|---|
| **ROR v2 Official University Registry API + Curated Directory** | Provides live autocomplete and institution verification for real existing universities during student and admin uploads (`web/src/lib/universities.ts`, `web/src/components/UniversitySelect.tsx`). |

---

## 7. Feature-to-Tech Quick Reference (For Slides)

1. **Authentication & Personalization**: Firebase Auth (Email + Google OAuth) + Firestore `users` profiles (Branch, Semester, University).
2. **Smart Note Library & Moderation**: Next.js + `pdfjs-dist` + `tesseract.js` + SHA-256/dHash deduplication + ROR Registry + Firestore Rules + Supabase Private Storage + Deno Edge Function (`jose` JWT verification + 300s Signed URLs).
3. **AI Study Center & Grounded Tutor**: Gemini 2.0 Flash / Groq / OpenRouter failover + RAG-lite Firestore Cache + `StructuredAIResponse` (Summaries, Cheatsheets, 3D Flashcards, Practice Quizzes, Mock Exams, Exam Blueprint PYQ Mapper).
4. **Voice-Activated Study & Note Assistant**: Browser `MediaRecorder` + Groq Whisper ASR (timestamped) + `text-embedding-3-small` Cosine Vector Search + ReAct Agent (Wikipedia/DuckDuckGo Search + Firestore Study Planner sync + `.ics` / Google Calendar + One-click PDF Note Export).
5. **Collaborative Study Circles & Focus Tools**: Real-time Firestore `circles` chat & typing indicators with AI Catch-Up summaries + Focus Pomodoro timer + Study Planner & Progress Tracker.

---

## 8. Key Talking Points for Presentation Q&A

- **Why use both Firebase and Supabase?**
  Firebase provides real-time NoSQL listeners (`onSnapshot`), Authentication, and static Hosting out of the box; Supabase provides PostgreSQL Row-Level Security (`RESTRICTIVE` policies) on object storage plus serverless Edge Functions (`jose` JWKS) to verify Firebase tokens and mint short-lived signed URLs so pending/unapproved notes stay private.
- **Why run `pdfjs-dist`, `tesseract.js`, and hashing client-side?**
  Extracting PDF text, running OCR on handwritten notes, and computing SHA-256 + 64-bit dHash locally in WASM avoids server compute overhead, prevents duplicate files from ever consuming cloud storage, and integrates seamlessly with static Firebase Hosting.
- **Why Multi-Provider AI Failover + RAG-lite Cache?**
  Automatic cascade across Gemini, Groq, and OpenRouter protects against rate limits or single-provider downtime, while Firestore `aiCache` cuts latency to `<50ms` for common study questions.
- **How does the Voice Assistant combine Deep Learning with Agentic AI?**
  Two deep learning models handle perception and retrieval (Whisper ASR for speech-to-text + `text-embedding-3-small` for semantic vectorization), while a multi-step ReAct agent reasons over transcripts, calls external web search and vector tools, and schedules deadlines directly into the student's Study Planner and calendar.
