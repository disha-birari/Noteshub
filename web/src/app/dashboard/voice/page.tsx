"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { db } from '@/lib/firebase';
import { addDoc, collection, doc, getCountFromServer, limit, onSnapshot, orderBy, query, serverTimestamp } from 'firebase/firestore';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import {
  buildLecturePdfFile,
  searchUserNoteVectors,
  syncLibraryNotesToVectors,
  transcribeLectureAudioDetailed,
  TranscriptSegment,
  vectorizeAndSaveNote,
  VectorSearchMatch,
} from '@/lib/voiceAndVector';
import {
  buildGoogleCalendarUrl,
  downloadIcsEvent,
  ReActAgentResult,
  ReActStep,
  runVoiceReActAgent,
} from '@/lib/reactAgent';
import { checkIsAdminRole, uploadFile } from '@/lib/storage';
import { formatSubjectLabel } from '@/lib/noteUtils';
import {
  Mic,
  Square,
  Upload,
  Loader2,
  CalendarPlus,
  BookOpen,
  Globe,
  CheckCircle2,
  Bot,
  FileAudio,
  AlertCircle,
  ExternalLink,
  Trash2,
  History,
  Layers,
  ChevronDown,
  ChevronUp,
  Search,
  Save,
  RefreshCw,
  Clock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface SavedTranscriptItem {
  id: string;
  subject: string;
  transcript: string;
}

export default function VoiceAssistantPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const mounted = useMounted();

  const [userData, setUserData] = useState<{ branch?: string; semester?: string }>({});
  const [subjectHint, setSubjectHint] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | File | null>(null);
  const [audioName, setAudioName] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [audioNeedsTranscribe, setAudioNeedsTranscribe] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [whisperModelUsed, setWhisperModelUsed] = useState('');
  const [showTimestamps, setShowTimestamps] = useState(false);

  const [processingStage, setProcessingStage] = useState<string>('');
  const [error, setError] = useState('');
  const [liveSteps, setLiveSteps] = useState<ReActStep[]>([]);
  const [traceExpanded, setTraceExpanded] = useState(true);
  const [agentResult, setAgentResult] = useState<ReActAgentResult | null>(null);
  const [vectorsSaved, setVectorsSaved] = useState(0);
  const [totalVectorChunks, setTotalVectorChunks] = useState(0);
  const [pastTranscripts, setPastTranscripts] = useState<SavedTranscriptItem[]>([]);

  // Library vector sync & semantic search
  const [syncingLibrary, setSyncingLibrary] = useState(false);
  const [librarySyncMsg, setLibrarySyncMsg] = useState('');
  const [vectorQuery, setVectorQuery] = useState('');
  const [searchingVectors, setSearchingVectors] = useState(false);
  const [vectorMatches, setVectorMatches] = useState<VectorSearchMatch[] | null>(null);

  // Phase 3: One-click Save Lecture as Note
  const [saveTitle, setSaveTitle] = useState('');
  const [saveSubject, setSaveSubject] = useState('');
  const [saveSemester, setSaveSemester] = useState('1');
  const [savingNote, setSavingNote] = useState(false);
  const [savedNoteState, setSavedNoteState] = useState<{
    docId: string;
    status: 'pending' | 'published';
  } | null>(null);
  const [saveNoteError, setSaveNoteError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user) return;
    const unsubUser = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as { branch?: string; semester?: string };
        setUserData(data);
        if (data.semester) setSaveSemester(String(data.semester));
      }
    });
    const refreshVectorCount = () => {
      getCountFromServer(collection(db, 'users', user.uid, 'noteVectors'))
        .then((snap) => setTotalVectorChunks(snap.data().count))
        .catch((err) => console.warn('Could not load vector count:', err));
    };
    refreshVectorCount();
    const historyQ = query(
      collection(db, 'users', user.uid, 'lectureTranscripts'),
      orderBy('createdAt', 'desc'),
      limit(6)
    );
    const unsubHistory = onSnapshot(
      historyQ,
      (snap) => {
        setPastTranscripts(
          snap.docs.map((d) => {
            const data = d.data() as { subject?: string; transcript?: string };
            return {
              id: d.id,
              subject: data.subject || 'General',
              transcript: data.transcript || '',
            };
          })
        );
      },
      (err) => console.warn('Could not load lecture transcripts:', err)
    );
    return () => {
      unsubUser();
      unsubHistory();
    };
  }, [user]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const setReadyAudio = (blob: Blob | File, name: string) => {
    setAudioBlob(blob);
    setAudioName(name);
    setAudioUrl(URL.createObjectURL(blob));
    setAudioNeedsTranscribe(true);
    setTranscript('');
    setSegments([]);
    setWhisperModelUsed('');
  };

  const clearAudio = () => {
    setAudioBlob(null);
    setAudioName('');
    setAudioUrl('');
    setAudioNeedsTranscribe(false);
    setSegments([]);
    setWhisperModelUsed('');
  };

  const startRecording = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredTypes.find((mime) => MediaRecorder.isTypeSupported(mime))
          : undefined;
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || supportedMime || 'audio/webm';
        const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (blob.size <= 0) {
          setError('Recorded audio was empty. Please speak clearly into the microphone and try again.');
          return;
        }
        setReadyAudio(blob, `Live_Lecture_${new Date().toLocaleTimeString()}.${ext}`);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordingSeconds(0);
      setRecording(true);
    } catch {
      setError('Microphone access denied or unavailable. You can upload an audio file or paste a transcript instead.');
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const handleAudioFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setReadyAudio(file, file.name);
  };

  const handleTranscribeOnly = async () => {
    if (!audioBlob || processingStage) return;
    setError('');
    setProcessingStage('Transcribing lecture audio with Whisper ASR...');
    try {
      const res = await transcribeLectureAudioDetailed(audioBlob);
      setTranscript(res.text);
      setSegments(res.segments);
      setWhisperModelUsed(res.modelUsed);
      setShowTimestamps(res.segments.length > 0);
      setAudioNeedsTranscribe(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Whisper transcription failed.');
    } finally {
      setProcessingStage('');
    }
  };

  const handleRunPipeline = async () => {
    if (!user) return;
    if (!audioBlob && !transcript.trim()) {
      setError('Please record a lecture, upload an audio file, or paste a transcript first.');
      return;
    }

    setError('');
    setAgentResult(null);
    setLiveSteps([]);
    setVectorsSaved(0);
    setSavedNoteState(null);
    setSaveNoteError('');

    try {
      let finalTranscript = transcript.trim();

      if (audioBlob && (audioNeedsTranscribe || !finalTranscript)) {
        setProcessingStage('Transcribing lecture audio with Whisper ASR...');
        const res = await transcribeLectureAudioDetailed(audioBlob);
        finalTranscript = res.text;
        setTranscript(res.text);
        setSegments(res.segments);
        setWhisperModelUsed(res.modelUsed);
        setAudioNeedsTranscribe(false);
      }

      if (!finalTranscript) {
        throw new Error('Transcript is empty after audio transcription.');
      }

      setProcessingStage('Vectorizing lecture chunks into Firestore embeddings...');
      const transcriptDoc = await addDoc(collection(db, 'users', user.uid, 'lectureTranscripts'), {
        subject: subjectHint.trim() || 'General',
        transcript: finalTranscript.slice(0, 50000),
        createdAt: serverTimestamp(),
      });

      const savedChunks = await vectorizeAndSaveNote(
        user.uid,
        transcriptDoc.id,
        `Lecture: ${subjectHint.trim() || 'General'}`,
        subjectHint.trim() || 'General',
        finalTranscript,
        24,
        'transcript'
      );
      setVectorsSaved(savedChunks);
      if (savedChunks > 0) {
        setTotalVectorChunks((prev) => prev + savedChunks);
      }

      setProcessingStage('Running ReAct Agent (Reason -> Act -> Calendar)...');
      const result = await runVoiceReActAgent({
        userId: user.uid,
        transcript: finalTranscript,
        subjectHint: subjectHint.trim() || undefined,
        branch: userData.branch || 'cse',
        semester: userData.semester || '1',
        excludeNoteId: transcriptDoc.id,
        onProgress: (step) => setLiveSteps((prev) => [...prev, step]),
      });

      setAgentResult(result);
      setSaveSubject(formatSubjectLabel(result.detectedSubject || subjectHint || 'General'));
      setSaveTitle(
        `${formatSubjectLabel(result.detectedSubject || subjectHint || 'General')} Lecture Notes (${new Date().toLocaleDateString()})`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Voice pipeline failed.');
    } finally {
      setProcessingStage('');
    }
  };

  const handleSyncLibraryVectors = async () => {
    if (!user || syncingLibrary) return;
    setSyncingLibrary(true);
    setLibrarySyncMsg('Scanning library notes...');
    try {
      const res = await syncLibraryNotesToVectors(user.uid, {
        onProgress: (p) => {
          if (p.total > 0) {
            setLibrarySyncMsg(`Indexing library notes (${p.processed}/${p.total})...`);
          }
        },
      });
      setTotalVectorChunks(res.totalVectors);
      setLibrarySyncMsg(
        res.notesIndexed > 0
          ? `Indexed ${res.notesIndexed} library note(s) (${res.chunksSaved} vector chunks).`
          : 'All eligible library notes are already indexed.'
      );
    } catch (err: unknown) {
      setLibrarySyncMsg(err instanceof Error ? err.message : 'Library vector sync failed.');
    } finally {
      setSyncingLibrary(false);
    }
  };

  const handleSemanticVectorSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !vectorQuery.trim() || searchingVectors) return;
    setSearchingVectors(true);
    try {
      const matches = await searchUserNoteVectors(user.uid, vectorQuery.trim(), 4);
      setVectorMatches(matches);
    } finally {
      setSearchingVectors(false);
    }
  };

  const handleSaveLectureAsNote = async () => {
    if (!user || !agentResult || savingNote) return;
    setSaveNoteError('');
    setSavingNote(true);
    try {
      const cleanTitle = saveTitle.trim() || `${agentResult.detectedSubject} Lecture Notes`;
      const cleanSubject = formatSubjectLabel(saveSubject || agentResult.detectedSubject || 'General');
      const branch = userData.branch || 'cse';
      const sem = saveSemester || userData.semester || '1';
      const year = Math.ceil(Math.max(1, Number(sem) || 1) / 2).toString();
      const bodyText = [
        agentResult.lectureSummary,
        agentResult.enrichedContext.length > 0
          ? `\nWeb Context:\n${agentResult.enrichedContext.map((c) => `- ${c.topic}: ${c.summary}`).join('\n')}`
          : '',
        `\nFull Lecture Transcript:\n${transcript.trim()}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const pdfFile = buildLecturePdfFile(cleanTitle, cleanSubject, bodyText);
      const isAdmin = await checkIsAdminRole();
      const uploaded = await uploadFile(pdfFile, {
        title: cleanTitle,
        subject: cleanSubject,
        branch,
        semester: sem,
        year,
        category: 'Lecture notes',
        description: bodyText.slice(0, 50000),
        userId: user.uid,
        status: isAdmin ? 'published' : 'pending',
      });

      setSavedNoteState({
        docId: uploaded.docId,
        status: uploaded.status,
      });
    } catch (err: unknown) {
      setSaveNoteError(err instanceof Error ? err.message : 'Failed to save lecture note.');
    } finally {
      setSavingNote(false);
    }
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const formatTimestamp = (sec: number) => {
    const whole = Math.max(0, Math.floor(sec));
    const m = Math.floor(whole / 60).toString().padStart(2, '0');
    const s = (whole % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full space-y-6">
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Whisper ASR · Embeddings · ReAct Agent
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
              Voice Lecture &amp; Note Assistant
            </h1>
            <p className="text-sm text-[#575752]">
              Record or upload a lecture to transcribe with Whisper, vectorize notes, look up context, and schedule deadlines.
            </p>
          </div>
          <div className="px-3 py-1.5 bg-white border border-[#E5E5DF] rounded-lg text-xs font-mono text-[#575752] shrink-0">
            {totalVectorChunks} Vector Chunks Indexed
          </div>
        </header>

        {error && (
          <div className="p-3.5 bg-[#FFF1F2] border border-[#FECDD3] rounded-xl text-xs font-medium text-[#BE123C] flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Controls Card */}
        <section className="bg-white p-6 rounded-xl border border-[#E5E5DF] space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                Subject (Optional)
              </label>
              <input
                type="text"
                value={subjectHint}
                onChange={(e) => setSubjectHint(e.target.value)}
                placeholder="e.g. Data Structures, Operating Systems"
                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-end gap-3">
              {!recording ? (
                <Button
                  type="button"
                  onClick={() => void startRecording()}
                  className="h-11 px-5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Mic size={15} /> Record Lecture
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={stopRecording}
                  className="h-11 px-5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer animate-pulse"
                >
                  <Square size={14} /> Stop ({formatTimer(recordingSeconds)})
                </Button>
              )}

              <label className="h-11 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer">
                <Upload size={15} /> Upload Audio
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.webm"
                  onChange={handleAudioFileChange}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {audioName && (
            <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-indigo-700">
                <div className="flex items-center gap-2 min-w-0">
                  <FileAudio size={15} className="shrink-0" />
                  <span className="truncate">
                    Ready audio: {audioName}
                    {audioNeedsTranscribe ? ' (ready to transcribe)' : ' (transcribed)'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {audioNeedsTranscribe && (
                    <button
                      type="button"
                      disabled={Boolean(processingStage)}
                      onClick={() => void handleTranscribeOnly()}
                      className="px-3 py-1 bg-white border border-indigo-200 hover:border-indigo-400 text-indigo-700 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      Transcribe Only
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(processingStage)}
                    onClick={clearAudio}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Remove audio"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              {audioUrl && (
                <audio controls src={audioUrl} className="w-full h-9" />
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                Lecture Transcript (Auto-filled by Whisper or Paste Text)
              </label>
              {segments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowTimestamps((v) => !v)}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Clock size={12} />
                  {showTimestamps ? 'Hide Timestamps' : `View ${segments.length} Timestamped Segments`}
                  {whisperModelUsed ? ` (${whisperModelUsed})` : ''}
                </button>
              )}
            </div>
            <textarea
              rows={5}
              value={transcript}
              onChange={(e) => {
                setTranscript(e.target.value);
                if (e.target.value.trim()) setAudioNeedsTranscribe(false);
              }}
              placeholder="Record/upload lecture audio or paste a lecture transcript to test the ReAct agent..."
              className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium outline-none focus:border-indigo-500"
            />
            {showTimestamps && segments.length > 0 && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl max-h-48 overflow-y-auto space-y-1.5">
                {segments.map((seg, idx) => (
                  <div key={idx} className="flex items-start gap-2.5 text-xs">
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 font-mono text-[10px] font-bold shrink-0">
                      {formatTimestamp(seg.start)} - {formatTimestamp(seg.end)}
                    </span>
                    <span className="text-slate-700 font-medium">{seg.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={Boolean(processingStage) || (!audioBlob && !transcript.trim())}
              onClick={() => void handleRunPipeline()}
              className="h-10 px-5 bg-[#141413] hover:bg-[#272725] text-white rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              {processingStage ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> {processingStage}
                </>
              ) : (
                <>
                  <Bot size={14} /> Transcribe, Vectorize &amp; Run ReAct Agent
                </>
              )}
            </Button>
          </div>
        </section>

        {/* Expandable Live ReAct Reasoning Trace */}
        {liveSteps.length > 0 && (
          <section className="bg-white p-5 rounded-xl border border-[#E5E5DF] space-y-3">
            <button
              type="button"
              onClick={() => setTraceExpanded((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <h2 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
                <Bot size={16} className="text-indigo-600" />
                ReAct Agent Reasoning Trace ({liveSteps.length} Steps • {vectorsSaved} Vector Chunks Indexed)
              </h2>
              {traceExpanded ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
            </button>
            {traceExpanded && (
              <div className="space-y-2.5 pt-1">
                {liveSteps.map((s) => (
                  <div key={s.step} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                    <p className="font-bold text-slate-800">
                      Step {s.step} · Thought: <span className="font-medium text-slate-600">{s.thought}</span>
                    </p>
                    <p className="font-mono text-[11px] text-indigo-600">Tool Call: {s.action}</p>
                    <p className="text-emerald-700 font-semibold">Observation: {s.observation}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Final Agent Results */}
        {agentResult && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="bg-white p-6 rounded-xl border border-[#E5E5DF] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
                  <BookOpen size={16} className="text-indigo-600" />
                  Lecture Summary
                </h3>
                <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-full text-[10px] font-black uppercase">
                  {agentResult.detectedSubject}
                </span>
              </div>

              <StructuredAIResponse content={agentResult.lectureSummary} compact showCopyButton />

              {agentResult.relatedNotes.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Layers size={14} className="text-indigo-600" /> Related Vectorized Notes
                  </h4>
                  {agentResult.relatedNotes.map((match, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-indigo-50/40 border border-indigo-100 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-900 truncate">{match.title}</p>
                        <span className="px-2 py-0.5 rounded-md bg-white text-indigo-700 border border-indigo-100 text-[10px] font-black shrink-0">
                          {Math.round(match.similarity * 100)}% match
                        </span>
                      </div>
                      <p className="text-slate-600 line-clamp-2">{match.text}</p>
                    </div>
                  ))}
                </div>
              )}

              {agentResult.enrichedContext.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Globe size={14} className="text-blue-600" /> Web Context Added
                  </h4>
                  {agentResult.enrichedContext.map((ctx) => (
                    <div key={ctx.topic} className="p-3 rounded-xl bg-blue-50/50 border border-blue-100 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-900">{ctx.topic}</p>
                        {ctx.sourceUrl && (ctx.sourceUrl.startsWith('https://') || ctx.sourceUrl.startsWith('http://')) && (
                          <a
                            href={ctx.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:underline shrink-0"
                          >
                            Source <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                      <p className="text-slate-600">{ctx.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white p-6 rounded-xl border border-[#E5E5DF] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
                  <CalendarPlus size={16} className="text-emerald-600" />
                  Action Items &amp; Calendar ({agentResult.calendarEventsAdded} Synced)
                </h3>
                {agentResult.calendarEventsAdded > 0 && (
                  <button
                    type="button"
                    onClick={() => router.push('/dashboard/planner')}
                    className="px-3 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-[10px] font-black uppercase tracking-wider cursor-pointer"
                  >
                    Open Planner
                  </button>
                )}
              </div>
              {agentResult.actionItems.length > 0 ? (
                <div className="space-y-2.5">
                  {agentResult.actionItems.map((item, idx) => (
                    <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-slate-900">{item.title}</p>
                        <p className="text-[11px] font-semibold text-slate-500">
                          {item.subject} · Due {item.dueDate}
                          {item.addedToPlanner && (
                            <span className="ml-2 inline-flex items-center gap-1 text-emerald-600 font-bold">
                              <CheckCircle2 size={11} /> Added to Planner
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={buildGoogleCalendarUrl(item)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 rounded-xl text-[11px] font-bold text-indigo-700 inline-flex items-center gap-1"
                        >
                          Google Cal <ExternalLink size={10} />
                        </a>
                        <button
                          type="button"
                          onClick={() => downloadIcsEvent(item)}
                          className="px-3 py-1.5 bg-white border border-slate-200 hover:border-indigo-400 rounded-xl text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          .ICS
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 font-medium">
                  No specific homework deadlines or exam dates were mentioned in this transcript.
                </p>
              )}

              {/* Phase 3: One-Click Save Lecture as Note */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <Save size={14} className="text-indigo-600" /> Save Lecture as Note (PDF + Duplicate Check)
                </h4>

                {savedNoteState ? (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs space-y-2">
                    <p className="font-bold text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 size={15} />
                      {savedNoteState.status === 'published'
                        ? 'Lecture PDF published to Library!'
                        : 'Lecture PDF saved privately (Pending Admin Approval)!'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => router.push(`/dashboard/ai-tools/workspace?noteId=${savedNoteState.docId}`)}
                        className="px-3 py-1.5 bg-slate-900 text-white rounded-xl text-[11px] font-bold cursor-pointer"
                      >
                        Open in AI Workspace
                      </button>
                      <button
                        type="button"
                        onClick={() => router.push('/dashboard/library')}
                        className="px-3 py-1.5 bg-white border border-emerald-200 text-emerald-800 rounded-xl text-[11px] font-bold cursor-pointer"
                      >
                        View in My Library
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={saveTitle}
                        onChange={(e) => setSaveTitle(e.target.value)}
                        placeholder="Note Title"
                        className="sm:col-span-2 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      />
                      <select
                        value={saveSemester}
                        onChange={(e) => setSaveSemester(e.target.value)}
                        className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      >
                        {['1', '2', '3', '4', '5', '6', '7', '8'].map((s) => (
                          <option key={s} value={s}>Sem {s}</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={saveSubject}
                        onChange={(e) => setSaveSubject(e.target.value)}
                        placeholder="Subject"
                        className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        disabled={savingNote}
                        onClick={() => void handleSaveLectureAsNote()}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {savingNote ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                        Save Lecture as Note
                      </button>
                    </div>
                    {saveNoteError && (
                      <p className="text-[11px] font-semibold text-rose-600">{saveNoteError}</p>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* Vector Store Sync & Semantic Search Tester */}
        <section className="bg-white p-6 rounded-xl border border-[#E5E5DF] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
                <Layers size={16} className="text-indigo-600" />
                Personal Note Vector Index ({totalVectorChunks} Chunks Indexed)
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Vectorize your uploaded &amp; published notes and search concepts semantically across all lectures and notes.
              </p>
            </div>
            <button
              type="button"
              disabled={syncingLibrary}
              onClick={() => void handleSyncLibraryVectors()}
              className="px-4 py-2 bg-slate-900 hover:bg-black disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {syncingLibrary ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              Sync Library Notes to Vectors
            </button>
          </div>

          {librarySyncMsg && (
            <div className="px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-100 text-xs font-semibold text-indigo-700">
              {librarySyncMsg}
            </div>
          )}

          <form onSubmit={(e) => void handleSemanticVectorSearch(e)} className="flex gap-2">
            <input
              type="text"
              value={vectorQuery}
              onChange={(e) => setVectorQuery(e.target.value)}
              placeholder="Ask semantic query across vectorized notes (e.g., amortized analysis or deadlock avoidance)..."
              className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={searchingVectors || !vectorQuery.trim()}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {searchingVectors ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
              Search Vectors
            </button>
          </form>

          {vectorMatches !== null && (
            vectorMatches.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {vectorMatches.map((m, idx) => (
                  <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 truncate">{m.title}</span>
                      <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-md text-[10px] font-black shrink-0">
                        {Math.round(m.similarity * 100)}%
                      </span>
                    </div>
                    <p className="text-[10px] font-bold uppercase text-slate-400">{m.subject}</p>
                    <p className="text-slate-600 line-clamp-3">{m.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 font-medium">
                No matching vector chunks found yet. Record a lecture or click &quot;Sync Library Notes to Vectors&quot; first.
              </p>
            )
          )}
        </section>

        {/* Saved Lecture Transcripts History */}
        {pastTranscripts.length > 0 && (
          <section className="bg-white p-6 rounded-xl border border-[#E5E5DF] space-y-3">
            <h2 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
              <History size={16} className="text-slate-500" />
              Recent Saved Lectures ({pastTranscripts.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {pastTranscripts.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    clearAudio();
                    setSubjectHint(item.subject === 'General' ? '' : item.subject);
                    setTranscript(item.transcript);
                  }}
                  className="p-3.5 rounded-2xl bg-slate-50 hover:bg-indigo-50/50 border border-slate-200 hover:border-indigo-300 text-left space-y-1 transition-all cursor-pointer"
                >
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600">
                    {item.subject}
                  </span>
                  <p className="text-xs text-slate-600 font-medium line-clamp-2">{item.transcript}</p>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
