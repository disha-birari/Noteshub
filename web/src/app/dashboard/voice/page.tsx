"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { db } from '@/lib/firebase';
import { addDoc, collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp } from 'firebase/firestore';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import {
  transcribeLectureAudio,
  vectorizeAndSaveNote,
} from '@/lib/voiceAndVector';
import {
  downloadIcsEvent,
  ReActAgentResult,
  ReActStep,
  runVoiceReActAgent,
} from '@/lib/reactAgent';
import {
  Mic,
  Square,
  Upload,
  Sparkles,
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

  const [processingStage, setProcessingStage] = useState<string>('');
  const [error, setError] = useState('');
  const [liveSteps, setLiveSteps] = useState<ReActStep[]>([]);
  const [agentResult, setAgentResult] = useState<ReActAgentResult | null>(null);
  const [vectorsSaved, setVectorsSaved] = useState(0);
  const [pastTranscripts, setPastTranscripts] = useState<SavedTranscriptItem[]>([]);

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
        setUserData(snap.data() as { branch?: string; semester?: string });
      }
    });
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
  };

  const clearAudio = () => {
    setAudioBlob(null);
    setAudioName('');
    setAudioUrl('');
    setAudioNeedsTranscribe(false);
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
      const text = await transcribeLectureAudio(audioBlob);
      setTranscript(text);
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

    try {
      let finalTranscript = transcript.trim();

      if (audioBlob && (audioNeedsTranscribe || !finalTranscript)) {
        setProcessingStage('Transcribing lecture audio with Whisper ASR...');
        finalTranscript = await transcribeLectureAudio(audioBlob);
        setTranscript(finalTranscript);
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
        finalTranscript
      );
      setVectorsSaved(savedChunks);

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
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Voice pipeline failed.');
    } finally {
      setProcessingStage('');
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

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-4 pt-16 lg:pt-10 lg:p-10 max-w-5xl mx-auto space-y-6">
        <header className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-7 rounded-3xl text-white shadow-xl">
          <span className="px-3 py-1 bg-indigo-500/20 text-indigo-300 text-[10px] font-black uppercase rounded-full tracking-widest inline-flex items-center gap-1.5 mb-2">
            <Sparkles size={12} /> Whisper ASR + Embeddings + ReAct Agent
          </span>
          <h1 className="text-2xl sm:text-3xl font-black">Voice-Activated Study &amp; Note Assistant</h1>
          <p className="text-slate-300 text-xs sm:text-sm mt-1">
            Record or upload a lecture to transcribe with Whisper, vectorize notes, search missing context on the web, and auto-schedule deadlines to your calendar.
          </p>
        </header>

        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-semibold text-rose-700 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Controls Card */}
        <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-5">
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
            <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
              Lecture Transcript (Auto-filled by Whisper or Paste Text)
            </label>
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
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={Boolean(processingStage) || (!audioBlob && !transcript.trim())}
              onClick={() => void handleRunPipeline()}
              className="h-12 px-6 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              {processingStage ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> {processingStage}
                </>
              ) : (
                <>
                  <Bot size={15} /> Transcribe, Vectorize &amp; Run ReAct Agent
                </>
              )}
            </Button>
          </div>
        </section>

        {/* Live ReAct Reasoning Trace */}
        {liveSteps.length > 0 && (
          <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-3">
            <h2 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
              <Bot size={16} className="text-indigo-600" />
              ReAct Agent Reasoning Trace ({vectorsSaved} Vector Chunks Indexed)
            </h2>
            <div className="space-y-2.5">
              {liveSteps.map((s) => (
                <div key={s.step} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                  <p className="font-bold text-slate-800">
                    Step {s.step} · Thought: <span className="font-medium text-slate-600">{s.thought}</span>
                  </p>
                  <p className="font-mono text-[11px] text-indigo-600">Action: {s.action}</p>
                  <p className="text-emerald-700 font-semibold">Observation: {s.observation}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Final Agent Results */}
        {agentResult && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-4">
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

            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-4">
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
                    <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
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
                      <button
                        type="button"
                        onClick={() => downloadIcsEvent(item)}
                        className="px-3 py-1.5 bg-white border border-slate-200 hover:border-indigo-400 rounded-xl text-[11px] font-bold text-slate-700 cursor-pointer shrink-0"
                      >
                        .ICS Export
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 font-medium">
                  No specific homework deadlines or exam dates were mentioned in this transcript.
                </p>
              )}
            </section>
          </div>
        )}

        {/* Saved Lecture Transcripts History */}
        {pastTranscripts.length > 0 && (
          <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-3">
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
