"use client";

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import InAppDocumentViewer from '@/components/InAppDocumentViewer';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { db } from '@/lib/firebase';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { generateAI } from '@/lib/aiClient';
import { resolveNoteStudyText } from '@/lib/storage';
import {
  createSM2Card,
  ExamScheduleRef,
  getDeckDueStats,
  getDueCards,
  getNearestExamForSubject,
  saveDeckCardReview,
  SM2Card,
  SM2Quality,
  upsertSM2CardsInDeck,
} from '@/lib/spacedRepetition';
import {
  transcribeLectureAudioDetailed,
  TranscriptSegment,
} from '@/lib/voiceAndVector';
import { saveViewerHighlight } from '@/lib/cheatSheet';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Bot,
  Layers,
  Loader2,
  MessageSquareText,
  Mic,
  Send,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';

interface NoteMeta {
  id: string;
  title?: string;
  subject?: string;
  url?: string;
  fileName?: string;
  fileType?: string;
  description?: string;
}

interface VoiceNoteRecord {
  id: string;
  transcript: string;
  segments?: TranscriptSegment[];
  modelUsed?: string;
  createdAt?: { seconds: number };
}

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = Math.floor(sec % 60)
    .toString()
    .padStart(2, '0');
  return `${m}:${s}`;
}

function DocumentViewerStudioContent() {
  const searchParams = useSearchParams();
  const noteId = searchParams.get('noteId') || '';
  const initialTab = searchParams.get('tab');

  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const mounted = useMounted();

  const [note, setNote] = useState<NoteMeta | null>(null);
  const [noteText, setNoteText] = useState('');
  const [loadingNote, setLoadingNote] = useState(true);
  const [activeTab, setActiveTab] = useState<'tutor' | 'flashcards' | 'voice'>(
    initialTab === 'flashcards' ? 'flashcards' : initialTab === 'voice' ? 'voice' : 'tutor'
  );

  // Split-screen AI Tutor states
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'model'; text: string }>>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  // SM-2 Flashcard Deck states
  const [cards, setCards] = useState<SM2Card[]>([]);
  const [studyPlans, setStudyPlans] = useState<ExamScheduleRef[]>([]);
  const [reviewIdx, setReviewIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [generatingCards, setGeneratingCards] = useState(false);
  const [nowMs] = useState(() => Date.now());

  // Timestamped Voice Notes states
  const [voiceNotes, setVoiceNotes] = useState<VoiceNoteRecord[]>([]);
  const [recording, setRecording] = useState(false);
  const [transcribingVoice, setTranscribingVoice] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (mounted && !authLoading && !user) {
      router.push('/auth');
    }
  }, [mounted, authLoading, user, router]);

  useEffect(() => {
    if (!noteId || !user || !mounted) return;
    let active = true;

    const load = async () => {
      setLoadingNote(true);
      try {
        const snap = await getDoc(doc(db, 'notes', noteId));
        if (!snap.exists()) {
          toast.error('Note not found or deleted.');
          router.push('/dashboard/library');
          return;
        }
        const data = snap.data() as Omit<NoteMeta, 'id'>;
        const meta: NoteMeta = { id: snap.id, ...data };
        if (active) setNote(meta);

        const resolvedText = await resolveNoteStudyText(meta);
        if (active) setNoteText(resolvedText);
      } catch (err) {
        console.error('Error loading viewer note:', err);
      } finally {
        if (active) setLoadingNote(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [noteId, user, mounted, router]);

  useEffect(() => {
    if (!user || !noteId) return;

    const unsubDeck = onSnapshot(doc(db, 'users', user.uid, 'flashcardDecks', noteId), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as { cards?: SM2Card[] };
        setCards(Array.isArray(data.cards) ? data.cards : []);
      } else {
        setCards([]);
      }
    });

    const voiceQ = query(
      collection(db, 'users', user.uid, 'noteVoiceNotes'),
      where('noteId', '==', noteId)
    );
    const unsubVoice = onSnapshot(
      voiceQ,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VoiceNoteRecord, 'id'>),
        }));
        items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setVoiceNotes(items);
      },
      (err) => {
        console.error('Failed to load noteVoiceNotes:', err);
        toast.error('Could not load voice notes for this document.');
      }
    );

    const unsubPlans = onSnapshot(
      collection(db, 'users', user.uid, 'studyPlans'),
      (snap) => {
        setStudyPlans(snap.docs.map((d) => ({ id: d.id, ...(d.data() as ExamScheduleRef) })));
      },
      () => {}
    );

    return () => {
      unsubDeck();
      unsubVoice();
      unsubPlans();
    };
  }, [user, noteId]);

  const askTutor = async (promptText: string) => {
    if (!promptText.trim() || chatBusy) return;
    const nextHistory = [...chatMessages, { role: 'user' as const, text: promptText }];
    setChatMessages(nextHistory);
    setChatBusy(true);

    try {
      const reply = await generateAI({
        type: 'chat',
        message: promptText,
        history: chatMessages.map((m) => ({ role: m.role, text: m.text })),
        systemInstruction: `Document Title: ${note?.title || 'Study Note'}\nSubject: ${
          note?.subject || 'General'
        }\nGrounded Note Content:\n${noteText.slice(0, 12000)}`,
      });
      setChatMessages([...nextHistory, { role: 'model', text: String(reply) }]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'AI Tutor unavailable.');
    } finally {
      setChatBusy(false);
    }
  };

  const handleExplainSelection = (selection: string) => {
    setActiveTab('tutor');
    if (user && note) {
      void saveViewerHighlight(user.uid, {
        subject: note.subject || 'General',
        noteId: note.id,
        noteTitle: note.title,
        snippet: selection,
      }).catch(() => {});
    }
    void askTutor(`Explain this excerpt from the note clearly with an example:\n\n"${selection}"`);
  };

  const handleSaveToCheatSheet = async (selection: string) => {
    if (!user || !note) return;
    try {
      await saveViewerHighlight(user.uid, {
        subject: note.subject || 'General',
        noteId: note.id,
        noteTitle: note.title,
        snippet: selection,
      });
      toast.success('Saved highlight to Exam-Eve Cheat-Sheet!');
    } catch {
      toast.error('Could not save highlight.');
    }
  };

  const handleTurnSelectionIntoFlashcard = async (selection: string) => {
    if (!user || !note) return;
    setActiveTab('flashcards');
    setGeneratingCards(true);
    try {
      let created: SM2Card[] = [];
      try {
        const res = await generateAI({ type: 'flashcards', text: selection });
        if (Array.isArray(res) && res.length > 0) {
          const first = res[0] as { front?: string; back?: string };
          if (first.front && first.back) {
            created = [createSM2Card(first.front, first.back, selection)];
          }
        }
      } catch {
        // Fallback direct card if offline
      }

      if (created.length === 0) {
        created = [
          createSM2Card(
            `Explain key concept from ${note.title || 'note'}`,
            selection,
            selection
          ),
        ];
      }

      await upsertSM2CardsInDeck(
        user.uid,
        note.id,
        { title: note.title || 'Note Deck', subject: note.subject || 'General', noteId: note.id },
        created
      );
      toast.success('Flashcard added to SM-2 deck!');
    } finally {
      setGeneratingCards(false);
    }
  };

  const handleGenerateDeck = async () => {
    if (!user || !note) return;
    const material = noteText.trim() || `${note.title || ''} - ${note.subject || ''}`;
    if (!material) return;
    setGeneratingCards(true);
    try {
      const res = await generateAI({ type: 'flashcards', text: material.slice(0, 12000) });
      if (!Array.isArray(res) || res.length === 0) {
        throw new Error('Could not generate flashcards.');
      }
      const sm2Cards = (res as Array<{ front: string; back: string }>).map((c) =>
        createSM2Card(c.front, c.back)
      );
      await upsertSM2CardsInDeck(
        user.uid,
        note.id,
        { title: note.title || 'Note Deck', subject: note.subject || 'General', noteId: note.id },
        sm2Cards
      );
      setReviewIdx(0);
      setFlipped(false);
      toast.success(`Added ${sm2Cards.length} SM-2 flashcards!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Flashcard generation failed.');
    } finally {
      setGeneratingCards(false);
    }
  };

  const nearestExam = note?.subject ? getNearestExamForSubject(note.subject, studyPlans) : null;
  const dueCards = getDueCards(
    {
      id: noteId,
      title: note?.title || '',
      subject: note?.subject || '',
      cards,
    },
    nowMs,
    nearestExam?.daysUntilExam
  );
  const activeReviewList = dueCards.length > 0 ? dueCards : cards;
  const activeCard = activeReviewList[reviewIdx % Math.max(1, activeReviewList.length)];
  const deckStats = getDeckDueStats(
    {
      id: noteId,
      title: note?.title || '',
      subject: note?.subject || '',
      cards,
    },
    nowMs
  );

  const handleGradeCard = async (quality: SM2Quality) => {
    if (!user || !activeCard) return;
    await saveDeckCardReview(
      user.uid,
      noteId,
      activeCard.id,
      quality,
      nearestExam?.daysUntilExam ?? null
    );
    setFlipped(false);
    if (dueCards.length > 0) {
      // Reviewed card leaves dueCards, so keep index at 0 to avoid skipping the next due card
      setReviewIdx(0);
    } else {
      setReviewIdx((idx) => (idx + 1 >= activeReviewList.length ? 0 : idx + 1));
    }
    toast.success(
      quality <= 2 ? 'Scheduled again for 1 day (SM-2).' : 'SM-2 review interval updated!'
    );
  };

  const processVoiceAudio = async (audio: Blob | File) => {
    if (!user || !note) return;
    setTranscribingVoice(true);
    try {
      const res = await transcribeLectureAudioDetailed(audio);
      await addDoc(collection(db, 'users', user.uid, 'noteVoiceNotes'), {
        noteId: note.id,
        title: note.title || 'Note Voice Memo',
        transcript: res.text,
        segments: res.segments,
        modelUsed: res.modelUsed,
        createdAt: serverTimestamp(),
      });
      toast.success('Timestamped voice note saved!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Voice transcription failed.');
    } finally {
      setTranscribingVoice(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) void processVoiceAudio(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      toast.error('Microphone permission denied or unavailable.');
    }
  };

  if (!mounted || authLoading || !user || loadingNote) {
    return (
      <div className="min-h-screen bg-[#F6F6F3] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#141413]" size={36} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 flex flex-col h-screen pt-14 lg:pt-0 overflow-hidden">
        {/* Top Bar */}
        <header className="px-4 py-2.5 bg-[#FBFBF9] border-b border-[#E5E5DF] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => router.back()}
              className="p-2 rounded-lg hover:bg-[#F1F1EC] text-[#575752] hover:text-[#141413] cursor-pointer"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-[#141413] truncate">
                {note?.title || 'Document Viewer'}
              </h1>
              <p className="text-[11px] text-[#8A8A83] truncate">
                {note?.subject || 'General'} · Highlight text on left for AI Explain or Flashcard
              </p>
            </div>
          </div>

          <div className="inline-flex p-1 bg-[#F1F1EC] rounded-lg border border-[#E5E5DF] shrink-0">
            {(
              [
                { id: 'tutor', label: 'AI Tutor', Icon: MessageSquareText },
                { id: 'flashcards', label: `SM-2 (${deckStats.dueNow})`, Icon: Layers },
                { id: 'voice', label: 'Voice Notes', Icon: Mic },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white text-[#141413] shadow-xs'
                    : 'text-[#575752] hover:text-[#141413]'
                }`}
              >
                <tab.Icon size={13} />
                {tab.label}
              </button>
            ))}
          </div>
        </header>

        {/* Split-Screen Body */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* Left: In-App Document Viewer */}
          <div className="lg:col-span-7 min-h-[45vh] lg:min-h-0 h-full overflow-hidden">
            {note && (
              <InAppDocumentViewer
                noteId={note.id}
                title={note.title}
                fileName={note.fileName}
                fileType={note.fileType}
                fallbackUrl={note.url}
                fallbackText={noteText}
                onExplainSelection={handleExplainSelection}
                onTurnIntoFlashcard={(sel) => void handleTurnSelectionIntoFlashcard(sel)}
                onSaveToCheatSheet={(sel) => void handleSaveToCheatSheet(sel)}
              />
            )}
          </div>

          {/* Right: Split-Screen Studio */}
          <div className="lg:col-span-5 bg-white flex flex-col min-h-0 h-full overflow-hidden">
            {activeTab === 'tutor' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {chatMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-3 text-[#575752]">
                      <Bot size={28} className="text-[#1D4ED8]" />
                      <p className="text-sm font-semibold text-[#141413]">
                        Split-Screen AI Tutor Ready
                      </p>
                      <p className="text-xs leading-relaxed">
                        Highlight any passage in the PDF/image on the left and click{' '}
                        <strong>Explain Selection</strong>, or ask a question below.
                      </p>
                    </div>
                  ) : (
                    chatMessages.map((m, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl text-xs ${
                          m.role === 'user'
                            ? 'bg-[#141413] text-white ml-8'
                            : 'bg-[#FBFBF9] border border-[#E5E5DF] text-[#141413] mr-4'
                        }`}
                      >
                        {m.role === 'user' ? (
                          <p className="whitespace-pre-wrap">{m.text}</p>
                        ) : (
                          <StructuredAIResponse content={m.text} compact />
                        )}
                      </div>
                    ))
                  )}
                  {chatBusy && (
                    <div className="flex items-center gap-2 text-xs text-[#575752]">
                      <Loader2 size={14} className="animate-spin text-[#1D4ED8]" /> Thinking...
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const q = chatInput.trim();
                    if (!q) return;
                    setChatInput('');
                    void askTutor(q);
                  }}
                  className="p-3 border-t border-[#E5E5DF] bg-[#FBFBF9] flex gap-2 shrink-0"
                >
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask about this document..."
                    className="flex-1 h-10 px-3 rounded-lg bg-white border border-[#E5E5DF] text-xs outline-none focus:border-[#1D4ED8]"
                  />
                  <button
                    type="submit"
                    disabled={chatBusy || !chatInput.trim()}
                    className="h-10 px-3.5 rounded-lg bg-[#141413] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                  >
                    <Send size={13} />
                  </button>
                </form>
              </div>
            )}

            {activeTab === 'flashcards' && (
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#141413]">SM-2 Spaced Repetition</h2>
                    <p className="text-[11px] text-[#575752]">
                      {deckStats.total} cards · {deckStats.dueNow} due now · {deckStats.masteredCount}{' '}
                      mastered
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={generatingCards}
                    onClick={() => void handleGenerateDeck()}
                    className="h-8 px-3 rounded-lg bg-[#141413] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {generatingCards ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Sparkles size={12} />
                    )}
                    Generate Deck
                  </button>
                </div>

                {activeCard ? (
                  <div className="space-y-3">
                    <div
                      onClick={() => setFlipped((f) => !f)}
                      className="min-h-[200px] p-5 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] flex flex-col justify-between cursor-pointer hover:border-[#C7D2FE] transition-colors"
                    >
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#1D4ED8]">
                        {flipped ? 'Answer' : 'Prompt'} · Click to flip
                      </span>
                      <p className="text-sm font-semibold text-[#141413] leading-relaxed my-4">
                        {flipped ? activeCard.back : activeCard.front}
                      </p>
                      <span className="text-[10px] text-[#8A8A83]">
                        Reps: {activeCard.repetitions} · Interval: {activeCard.intervalDays}d · EF:{' '}
                        {activeCard.easeFactor}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {(
                        [
                          { label: 'Again', q: 1, cls: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]' },
                          { label: 'Hard', q: 3, cls: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' },
                          { label: 'Good', q: 4, cls: 'bg-[#EEF2FF] text-[#1D4ED8] border-[#C7D2FE]' },
                          { label: 'Easy', q: 5, cls: 'bg-[#ECFDF5] text-[#15803D] border-[#BBF7D0]' },
                        ] as const
                      ).map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => void handleGradeCard(btn.q)}
                          className={`py-2 rounded-lg border text-xs font-semibold cursor-pointer ${btn.cls}`}
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-8 rounded-xl border border-dashed border-[#D6D6CE] text-center space-y-2">
                    <Layers size={24} className="mx-auto text-[#8A8A83]" />
                    <p className="text-xs font-semibold text-[#141413]">No flashcards yet</p>
                    <p className="text-[11px] text-[#575752]">
                      Highlight text in the viewer → <strong>Turn into Flashcard</strong>, or click{' '}
                      <strong>Generate Deck</strong> above.
                    </p>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'voice' && (
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#141413]">Timestamped Voice Notes</h2>
                    <p className="text-[11px] text-[#575752]">
                      Record or upload lecture clips linked directly to this note.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={transcribingVoice}
                      onClick={() => void toggleRecording()}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        recording
                          ? 'bg-[#BE123C] text-white'
                          : 'bg-[#141413] text-white hover:bg-[#272725]'
                      }`}
                    >
                      {recording ? <Square size={12} /> : <Mic size={12} />}
                      {recording ? 'Stop' : 'Record'}
                    </button>
                    <label className="h-8 px-3 rounded-lg border border-[#E5E5DF] bg-white text-xs font-semibold text-[#141413] inline-flex items-center gap-1.5 cursor-pointer">
                      <Upload size={12} /> Upload
                      <input
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void processVoiceAudio(f);
                        }}
                      />
                    </label>
                  </div>
                </div>

                {transcribingVoice && (
                  <div className="p-3 rounded-lg bg-[#EEF2FF] text-xs font-semibold text-[#1D4ED8] flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin" /> Transcribing with Whisper ASR...
                  </div>
                )}

                {voiceNotes.length === 0 ? (
                  <div className="p-8 rounded-xl border border-dashed border-[#D6D6CE] text-center space-y-2">
                    <Mic size={24} className="mx-auto text-[#8A8A83]" />
                    <p className="text-xs font-semibold text-[#141413]">No linked voice notes yet</p>
                    <p className="text-[11px] text-[#575752]">
                      Record a quick explanation or upload a lecture clip to get clickable timestamps.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {voiceNotes.map((vn) => (
                      <div
                        key={vn.id}
                        className="p-3.5 rounded-xl border border-[#E5E5DF] bg-[#FBFBF9] space-y-2"
                      >
                        {Array.isArray(vn.segments) && vn.segments.length > 0 ? (
                          <div className="space-y-1.5 max-h-60 overflow-y-auto">
                            {vn.segments.map((seg, i) => (
                              <div
                                key={i}
                                className="flex items-start justify-between gap-2 text-xs bg-white p-2 rounded-lg border border-[#E5E5DF]"
                              >
                                <div className="min-w-0">
                                  <span className="font-mono text-[10px] text-[#1D4ED8] mr-1.5">
                                    [{formatSec(seg.start)}]
                                  </span>
                                  <span className="text-[#141413]">{seg.text}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleExplainSelection(seg.text)}
                                  className="text-[10px] font-semibold text-[#1D4ED8] hover:underline shrink-0 cursor-pointer"
                                >
                                  Explain
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-[#141413]">{vn.transcript}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function DocumentViewerPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F6F3] flex items-center justify-center">
          <Loader2 className="animate-spin text-[#141413]" size={36} />
        </div>
      }
    >
      <DocumentViewerStudioContent />
    </Suspense>
  );
}
