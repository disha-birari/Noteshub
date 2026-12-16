"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { db } from '@/lib/firebase';
import {
  collection,
  doc,
  increment,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { playSynthChime } from '@/lib/ambientAudio';
import { toast } from 'sonner';
import {
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Megaphone,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  Users,
  X,
} from 'lucide-react';

export interface CirclePin {
  id: string;
  text: string;
  pinnedBy: string;
  pinnedByName: string;
  noteId?: string;
  noteTitle?: string;
  noteSubject?: string;
  noteUrl?: string;
  createdAt?: { seconds: number };
}

export interface CirclePoll {
  id: string;
  question: string;
  options: string[];
  kind: 'poll' | 'quiz';
  correctIndex?: number | null;
  createdBy: string;
  creatorName: string;
  createdAt?: { seconds: number };
}

export interface CirclePomodoroState {
  status: 'idle' | 'running' | 'paused';
  mode: 'study' | 'break';
  durationSeconds: number;
  endTimestampMs: number | null;
  remainingSeconds: number;
  startedByName?: string;
  participants?: Record<string, string>;
}

const POMODORO_DURATIONS = {
  study: 25 * 60,
  break: 5 * 60,
  sprint50: 50 * 60,
  doubt10: 10 * 60,
} as const;

export function CirclePomodoroBar({
  circleId,
  userId,
  userName,
}: {
  circleId: string;
  userId: string;
  userName: string;
}) {
  const [session, setSession] = useState<CirclePomodoroState>({
    status: 'idle',
    mode: 'study',
    durationSeconds: POMODORO_DURATIONS.study,
    endTimestampMs: null,
    remainingSeconds: POMODORO_DURATIONS.study,
    participants: {},
  });
  const [displaySeconds, setDisplaySeconds] = useState<number>(POMODORO_DURATIONS.study);
  const [expanded, setExpanded] = useState(false);
  const [sprintCount, setSprintCount] = useState(0);
  const [checkingIn, setCheckingIn] = useState(false);
  const completedRef = useRef(false);

  useEffect(() => {
    return onSnapshot(doc(db, 'circles', circleId), (snap) => {
      if (snap.exists()) {
        setSprintCount(Number(snap.data().sprintBlocksCompleted || 0));
      }
    });
  }, [circleId]);

  const handleSprintCheckIn = async () => {
    if (checkingIn) return;
    setCheckingIn(true);
    try {
      await updateDoc(doc(db, 'circles', circleId), {
        sprintBlocksCompleted: increment(1),
      });
      toast.success('Sprint block checked in for the circle!');
    } catch {
      toast.error('Could not check in sprint block.');
    } finally {
      setCheckingIn(false);
    }
  };

  useEffect(() => {
    const sessionRef = doc(db, 'circles', circleId, 'session', 'pomodoro');
    return onSnapshot(sessionRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data() as CirclePomodoroState;
        setSession(data);
        if (data.status === 'running' && data.endTimestampMs) {
          completedRef.current = false;
          setDisplaySeconds(Math.max(0, Math.ceil((data.endTimestampMs - Date.now()) / 1000)));
        } else {
          setDisplaySeconds(data.remainingSeconds ?? POMODORO_DURATIONS[data.mode || 'study']);
        }
      }
    });
  }, [circleId]);

  useEffect(() => {
    if (session.status !== 'running' || !session.endTimestampMs) return;

    const tick = () => {
      if (!session.endTimestampMs) return;
      const rem = Math.max(0, Math.ceil((session.endTimestampMs - Date.now()) / 1000));
      setDisplaySeconds(rem);
      if (rem <= 0 && !completedRef.current) {
        completedRef.current = true;
        playSynthChime();
        toast.success(
          session.mode === 'study'
            ? 'Circle Focus Session complete! Time for a 5m break.'
            : 'Circle Break complete! Ready to resume studying.'
        );
      }
    };

    tick();
    const timer = setInterval(tick, 500);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [session.status, session.endTimestampMs, session.mode]);

  const updateSession = async (patch: Partial<CirclePomodoroState>) => {
    await setDoc(
      doc(db, 'circles', circleId, 'session', 'pomodoro'),
      { ...patch, updatedAt: serverTimestamp() },
      { merge: true }
    );
  };

  const handleToggleRun = () => {
    if (session.status === 'running') {
      const rem = session.endTimestampMs
        ? Math.max(0, Math.ceil((session.endTimestampMs - Date.now()) / 1000))
        : displaySeconds;
      void updateSession({
        status: 'paused',
        endTimestampMs: null,
        remainingSeconds: rem,
      });
    } else {
      const base = displaySeconds > 0 ? displaySeconds : POMODORO_DURATIONS[session.mode];
      void updateSession({
        status: 'running',
        mode: session.mode,
        durationSeconds: POMODORO_DURATIONS[session.mode],
        endTimestampMs: Date.now() + base * 1000,
        remainingSeconds: base,
        startedByName: userName,
        participants: { ...(session.participants || {}), [userId]: userName },
      });
    }
  };

  const handleReset = (nextMode: 'study' | 'break' = session.mode) => {
    void updateSession({
      status: 'idle',
      mode: nextMode,
      durationSeconds: POMODORO_DURATIONS[nextMode],
      endTimestampMs: null,
      remainingSeconds: POMODORO_DURATIONS[nextMode],
    });
  };

  const participantsMap = session.participants || {};
  const isJoined = Boolean(participantsMap[userId]);
  const participantNames = Object.values(participantsMap);

  const handleToggleJoin = () => {
    const next = { ...participantsMap };
    if (isJoined) {
      delete next[userId];
    } else {
      next[userId] = userName;
    }
    void setDoc(
      doc(db, 'circles', circleId, 'session', 'pomodoro'),
      { participants: next, updatedAt: serverTimestamp() },
      { merge: true }
    );
  };

  const mm = Math.floor(displaySeconds / 60)
    .toString()
    .padStart(2, '0');
  const ss = (displaySeconds % 60).toString().padStart(2, '0');

  return (
    <div className="bg-white border-b border-[#E5E5DF] px-5 py-2.5 shrink-0">
      <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center border ${
              session.status === 'running'
                ? 'bg-[#EEF2FF] text-[#1D4ED8] border-[#C7D2FE]'
                : 'bg-[#F1F1EC] text-[#575752] border-[#E5E5DF]'
            }`}
          >
            <Timer size={14} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#141413] font-mono tabular-nums">
                {mm}:{ss}
              </span>
              <span className="text-[11px] font-semibold text-[#575752]">
                Shared {session.mode === 'study' ? 'Focus (25m)' : 'Break (5m)'}
              </span>
              {session.status === 'running' && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#15803D] text-[10px] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#15803D] animate-pulse" /> Live
                </span>
              )}
            </div>
            {participantNames.length > 0 && (
              <p className="text-[10px] text-[#8A8A83] truncate max-w-[240px] sm:max-w-sm">
                Studying together: {participantNames.join(', ')}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleRun}
            className="h-7 px-2.5 rounded-md bg-[#141413] hover:bg-[#272725] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            {session.status === 'running' ? <Pause size={11} /> : <Play size={11} />}
            {session.status === 'running' ? 'Pause' : 'Start'}
          </button>
          <button
            type="button"
            onClick={handleToggleJoin}
            className={`h-7 px-2.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
              isJoined
                ? 'bg-[#EEF2FF] text-[#1D4ED8] border-[#C7D2FE]'
                : 'bg-white text-[#575752] border-[#E5E5DF] hover:text-[#141413]'
            }`}
          >
            <Users size={11} />
            {isJoined ? 'Joined' : 'Join'}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-label="Toggle Pomodoro controls"
            className="h-7 w-7 rounded-md border border-[#E5E5DF] text-[#575752] hover:text-[#141413] flex items-center justify-center cursor-pointer"
          >
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="max-w-4xl mx-auto mt-2 pt-2 border-t border-[#E5E5DF] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleReset('study')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                session.mode === 'study' && session.durationSeconds === POMODORO_DURATIONS.study
                  ? 'bg-[#141413] text-white border-[#141413]'
                  : 'bg-[#FBFBF9] text-[#575752] border-[#E5E5DF]'
              }`}
            >
              25m Focus
            </button>
            <button
              type="button"
              onClick={() => handleReset('break')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                session.mode === 'break' && session.durationSeconds === POMODORO_DURATIONS.break
                  ? 'bg-[#141413] text-white border-[#141413]'
                  : 'bg-[#FBFBF9] text-[#575752] border-[#E5E5DF]'
              }`}
            >
              5m Break
            </button>
            <button
              type="button"
              onClick={() =>
                void updateSession({
                  status: 'idle',
                  mode: 'study',
                  durationSeconds: POMODORO_DURATIONS.sprint50,
                  endTimestampMs: null,
                  remainingSeconds: POMODORO_DURATIONS.sprint50,
                  startedByName: userName,
                })
              }
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                session.durationSeconds === POMODORO_DURATIONS.sprint50
                  ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                  : 'bg-[#EEF2FF] text-[#1D4ED8] border-[#C7D2FE]'
              }`}
            >
              50m PYQ Sprint
            </button>
            <button
              type="button"
              onClick={() =>
                void updateSession({
                  status: 'idle',
                  mode: 'break',
                  durationSeconds: POMODORO_DURATIONS.doubt10,
                  endTimestampMs: null,
                  remainingSeconds: POMODORO_DURATIONS.doubt10,
                  startedByName: userName,
                })
              }
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                session.durationSeconds === POMODORO_DURATIONS.doubt10
                  ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                  : 'bg-[#EEF2FF] text-[#1D4ED8] border-[#C7D2FE]'
              }`}
            >
              10m Doubt Poll
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checkingIn}
              onClick={() => void handleSprintCheckIn()}
              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              Completed Block ({sprintCount})
            </button>
            <button
              type="button"
              onClick={() => handleReset(session.mode)}
              className="px-2.5 py-1 rounded-md border border-[#E5E5DF] text-[11px] font-semibold text-[#575752] hover:text-[#141413] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw size={11} /> Reset Sync Timer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function CirclePinnedBar({
  pins,
  currentUserId,
  circleCreatorId,
  onUnpin,
  onOpenNewAnnouncement,
}: {
  pins: CirclePin[];
  currentUserId: string;
  circleCreatorId?: string;
  onUnpin: (pinId: string) => void;
  onOpenNewAnnouncement: () => void;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);

  if (pins.length === 0) return null;

  const visiblePins = expanded ? pins : [pins[0]];

  return (
    <div className="bg-[#FFFBEB]/80 border-b border-[#FDE68A] px-5 py-2 shrink-0">
      <div className="max-w-4xl mx-auto space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#92400E] inline-flex items-center gap-1.5">
            <Pin size={12} className="text-[#B45309]" />
            Pinned ({pins.length})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenNewAnnouncement}
              className="text-[11px] font-semibold text-[#B45309] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus size={11} /> Pin Announcement
            </button>
            {pins.length > 1 && (
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="text-[11px] font-semibold text-[#92400E] cursor-pointer"
              >
                {expanded ? 'Show less' : `View all (${pins.length})`}
              </button>
            )}
          </div>
        </div>

        {visiblePins.map((pin) => {
          const canUnpin =
            pin.pinnedBy === currentUserId || circleCreatorId === currentUserId;
          return (
            <div
              key={pin.id}
              className="bg-white/90 border border-[#FDE68A] rounded-lg px-3 py-2 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[#141413] truncate">
                  {pin.noteTitle ? `${pin.noteTitle} — ${pin.text}` : pin.text}
                </p>
                <span className="text-[10px] text-[#8A8A83]">
                  Pinned by {pin.pinnedByName}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {pin.noteId && (
                  <button
                    type="button"
                    onClick={() => router.push(`/dashboard/viewer?noteId=${pin.noteId}`)}
                    className="px-2 py-1 rounded bg-[#141413] text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    Open <ExternalLink size={10} />
                  </button>
                )}
                {canUnpin && (
                  <button
                    type="button"
                    onClick={() => onUnpin(pin.id)}
                    aria-label="Unpin item"
                    className="p-1 text-[#8A8A83] hover:text-[#BE123C] cursor-pointer"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CirclePollCard({
  circleId,
  poll,
  currentUserId,
  currentUserName,
}: {
  circleId: string;
  poll: CirclePoll;
  currentUserId: string;
  currentUserName: string;
}) {
  const [votes, setVotes] = useState<Array<{ userId: string; optionIndex: number }>>([]);

  useEffect(() => {
    const votesCol = collection(db, 'circles', circleId, 'polls', poll.id, 'votes');
    return onSnapshot(votesCol, (snap) => {
      setVotes(
        snap.docs.map((d) => ({
          userId: d.id,
          optionIndex: Number((d.data() as { optionIndex?: number }).optionIndex ?? -1),
        }))
      );
    });
  }, [circleId, poll.id]);

  const myVote = votes.find((v) => v.userId === currentUserId)?.optionIndex;
  const totalVotes = votes.length;

  const handleVote = async (optionIndex: number) => {
    try {
      await setDoc(doc(db, 'circles', circleId, 'polls', poll.id, 'votes', currentUserId), {
        userId: currentUserId,
        userName: currentUserName,
        optionIndex,
        votedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error('Vote failed:', err);
      toast.error('Could not record your vote.');
    }
  };

  return (
    <div className="bg-white border border-[#E5E5DF] rounded-xl p-4 space-y-3 max-w-md w-full shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EEF2FF] text-[#1D4ED8] text-[10px] font-semibold uppercase tracking-wider">
          <BarChart3 size={11} />
          {poll.kind === 'quiz' ? 'Mini-Quiz' : 'Topic Poll'}
        </span>
        <span className="text-[10px] text-[#8A8A83]">
          by {poll.creatorName} · {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
        </span>
      </div>

      <p className="text-sm font-bold text-[#141413]">{poll.question}</p>

      <div className="space-y-1.5">
        {poll.options.map((opt, idx) => {
          const count = votes.filter((v) => v.optionIndex === idx).length;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const isPicked = myVote === idx;
          const isQuizCorrect =
            poll.kind === 'quiz' &&
            myVote !== undefined &&
            typeof poll.correctIndex === 'number' &&
            poll.correctIndex === idx;

          return (
            <button
              key={idx}
              type="button"
              onClick={() => void handleVote(idx)}
              className={`w-full relative overflow-hidden rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                isQuizCorrect
                  ? 'border-[#15803D] bg-[#ECFDF5]/60'
                  : isPicked
                  ? 'border-[#1D4ED8] bg-[#EEF2FF]/50'
                  : 'border-[#E5E5DF] bg-[#FBFBF9] hover:border-[#C7D2FE]'
              }`}
            >
              {myVote !== undefined && (
                <span
                  className={`absolute inset-y-0 left-0 opacity-20 ${
                    isQuizCorrect ? 'bg-[#15803D]' : 'bg-[#1D4ED8]'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              )}
              <div className="relative flex items-center justify-between gap-2">
                <span className="font-medium text-[#141413] flex items-center gap-1.5">
                  {isPicked && <Check size={12} className="text-[#1D4ED8]" />}
                  {isQuizCorrect && <CheckCircle2 size={12} className="text-[#15803D]" />}
                  {opt}
                </span>
                {myVote !== undefined && (
                  <span className="font-mono text-[11px] text-[#575752]">
                    {pct}% ({count})
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CreatePollModal({
  isOpen,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    question: string;
    options: string[];
    kind: 'poll' | 'quiz';
    correctIndex: number | null;
  }) => Promise<void>;
}) {
  const [kind, setKind] = useState<'poll' | 'quiz'>('poll');
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [correctIndex, setCorrectIndex] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || cleanOpts.length < 2) {
      toast.warning('Enter a question and at least 2 options.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        question: question.trim(),
        options: cleanOpts,
        kind,
        correctIndex: kind === 'quiz' ? Math.min(correctIndex, cleanOpts.length - 1) : null,
      });
      setQuestion('');
      setOptions(['', '']);
      setCorrectIndex(0);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5E5DF] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#141413]">Post Poll or Mini-Quiz</h3>
          <button type="button" onClick={onClose} className="text-[#8A8A83] hover:text-[#141413] cursor-pointer">
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F1EC] rounded-lg border border-[#E5E5DF]">
          {(['poll', 'quiz'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                kind === k ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752]'
              }`}
            >
              {k === 'poll' ? 'Topic Poll' : 'Mini-Quiz'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            setKind('poll');
            setQuestion('Stuck on PYQ / Numerical — which approach works here?');
            setOptions(['Direct formula substitution', 'Derive from first principles', 'Let us discuss in break']);
          }}
          className="w-full py-1.5 px-3 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#E0E7FF] text-left cursor-pointer"
        >
          + Use &quot;Stuck on This Question?&quot; Doubt Poll Template
        </button>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            required
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={kind === 'quiz' ? 'Ask a quick concept check question...' : 'Ask the circle...'}
            className="w-full h-10 px-3 rounded-lg border border-[#E5E5DF] text-xs font-medium outline-none focus:border-[#1D4ED8]"
          />

          <div className="space-y-2">
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                {kind === 'quiz' && (
                  <input
                    type="radio"
                    name="correctIdx"
                    checked={correctIndex === idx}
                    onChange={() => setCorrectIndex(idx)}
                    title="Mark as correct answer"
                    className="accent-[#15803D] cursor-pointer"
                  />
                )}
                <input
                  value={opt}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                  placeholder={`Option ${idx + 1}`}
                  className="flex-1 h-9 px-3 rounded-lg border border-[#E5E5DF] text-xs outline-none focus:border-[#1D4ED8]"
                />
              </div>
            ))}
            {options.length < 4 && (
              <button
                type="button"
                onClick={() => setOptions((prev) => [...prev, ''])}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={12} /> Add Option
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-10 rounded-lg bg-[#141413] hover:bg-[#272725] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Posting...' : kind === 'quiz' ? 'Post Mini-Quiz' : 'Post Poll'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function CreateAnnouncementModal({
  isOpen,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    try {
      await onSubmit(text.trim());
      setText('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-[#E5E5DF] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#141413] flex items-center gap-2">
            <Megaphone size={16} className="text-[#B45309]" /> Pin Announcement
          </h3>
          <button type="button" onClick={onClose} className="text-[#8A8A83] hover:text-[#141413] cursor-pointer">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <textarea
            required
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Share an exam reminder, syllabus update, or key announcement..."
            className="w-full p-3 rounded-lg border border-[#E5E5DF] text-xs outline-none focus:border-[#1D4ED8] resize-none"
          />
          <button
            type="submit"
            disabled={saving || !text.trim()}
            className="w-full h-10 rounded-lg bg-[#141413] hover:bg-[#272725] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Pinning...' : 'Pin to Circle Top'}
          </button>
        </form>
      </div>
    </div>
  );
}
