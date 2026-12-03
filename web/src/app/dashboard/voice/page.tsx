"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { db } from '@/lib/firebase';
import { addDoc, collection, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';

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
  const [transcript, setTranscript] = useState('');

  const [processingStage, setProcessingStage] = useState<string>('');
  const [error, setError] = useState('');
  const [liveSteps, setLiveSteps] = useState<ReActStep[]>([]);
  const [agentResult, setAgentResult] = useState<ReActAgentResult | null>(null);
  const [vectorsSaved, setVectorsSaved] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(doc(db, 'users', user.uid), (snap) => {
      if (snap.exists()) {
        setUserData(snap.data() as { branch?: string; semester?: string });
      }
    });
  }, [user]);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const startRecording = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        setAudioBlob(blob);
        setAudioName(`Live_Lecture_${new Date().toLocaleTimeString()}.webm`);
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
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
    if (!file) return;
    setError('');
    setAudioBlob(file);
    setAudioName(file.name);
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

      if (audioBlob && !finalTranscript) {
        setProcessingStage('Transcribing lecture audio with Whisper ASR...');
        finalTranscript = await transcribeLectureAudio(audioBlob);
        setTranscript(finalTranscript);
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
            <div className="px-4 py-2.5 bg-indigo-50 border border-indigo-100 rounded-xl text-xs font-bold text-indigo-700 flex items-center gap-2">
              <FileAudio size={15} />
              <span>Ready audio: {audioName}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
              Lecture Transcript (Auto-filled by Whisper or Paste Text)
            </label>
            <textarea
              rows={5}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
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
            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-3">
              <h3 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
                <BookOpen size={16} className="text-indigo-600" />
                Lecture Summary
              </h3>
              <p className="text-sm text-slate-700 leading-relaxed font-medium">
                {agentResult.lectureSummary}
              </p>

              {agentResult.enrichedContext.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <h4 className="text-xs font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Globe size={14} className="text-blue-600" /> Web Context Added
                  </h4>
                  {agentResult.enrichedContext.map((ctx) => (
                    <div key={ctx.topic} className="p-3 rounded-xl bg-blue-50/50 border border-blue-100 text-xs space-y-1">
                      <p className="font-bold text-slate-900">{ctx.topic}</p>
                      <p className="text-slate-600">{ctx.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-3">
              <h3 className="text-sm font-black text-slate-500 uppercase tracking-wider flex items-center gap-2">
                <CalendarPlus size={16} className="text-emerald-600" />
                Action Items &amp; Calendar ({agentResult.calendarEventsAdded} Synced)
              </h3>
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
      </main>
    </div>
  );
}
