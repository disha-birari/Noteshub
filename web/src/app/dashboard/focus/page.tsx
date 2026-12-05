"use client";

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useAuth } from '@/hooks/useAuth';
import { useMounted } from '@/hooks/useMounted';
import { db } from '@/lib/firebase';
import { collection, addDoc, serverTimestamp, onSnapshot, query, where } from 'firebase/firestore';
import { updateActivityStats } from '@/lib/curriculumData';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import {
  AmbientChannel,
  playSynthChime,
  setSynthVolume,
  startSynthAmbient,
  stopAllSynthAmbient,
  stopSynthAmbient,
} from '@/lib/ambientAudio';
import { 
  Play, 
  Pause, 
  RotateCcw, 
  Volume2, 
  VolumeX, 
  Flame,
  Music,
  CloudRain,
  Coffee,
  Loader2,
  Moon,
  Sun
} from 'lucide-react';
import { motion } from 'framer-motion';

const FOCUS_DURATIONS = {
  study: 25 * 60,
  short: 5 * 60,
  long: 15 * 60
} as const;

export default function FocusPage() {
  const { user, loading } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const mounted = useMounted();

  // Timer Configuration
  const [mode, setMode] = useState<'study' | 'short' | 'long'>('study');
  const [timeLeft, setTimeLeft] = useState<number>(FOCUS_DURATIONS.study);
  const [isActive, setIsActive] = useState(false);
  const [completedSessions, setCompletedSessions] = useState(0);

  // Audio Mixer States
  const [audioStates, setAudioStates] = useState({
    lofi: false,
    rain: false,
    cafe: false
  });

  const [audioVolumes, setAudioVolumes] = useState({
    lofi: 0.5,
    rain: 0.5,
    cafe: 0.5
  });

  // Audio Ref instances & target end timestamp (prevents background tab drift)
  const lofiRef = useRef<HTMLAudioElement | null>(null);
  const rainRef = useRef<HTMLAudioElement | null>(null);
  const cafeRef = useRef<HTMLAudioElement | null>(null);
  const synthActiveRef = useRef<Record<AmbientChannel, boolean>>({
    lofi: false,
    rain: false,
    cafe: false,
  });
  const endTimestampRef = useRef<number | null>(null);
  const completedCycleRef = useRef(false);

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user) return;
    const focusQuery = query(
      collection(db, 'users', user.uid, 'activity'),
      where('type', '==', 'focus_session')
    );
    return onSnapshot(
      focusQuery,
      (snapshot) => {
        const studyCount = snapshot.docs.filter(
          (d) => (d.data()?.mode || 'study') === 'study'
        ).length;
        setCompletedSessions(studyCount);
      },
      (err) => {
        console.error('Error subscribing to focus sessions:', err);
      }
    );
  }, [user]);

  useEffect(() => {
    // Initialize audio elements
    lofiRef.current = new Audio('https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3');
    lofiRef.current.loop = true;
    
    rainRef.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2433/2433-84.wav');
    rainRef.current.loop = true;

    cafeRef.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2568/2568-84.wav');
    cafeRef.current.loop = true;

    return () => {
      // Pause all audio & synthesized ambient channels on unmount
      lofiRef.current?.pause();
      rainRef.current?.pause();
      cafeRef.current?.pause();
      stopAllSynthAmbient();
    };
  }, []);

  // Sync mode times
  const changeMode = useCallback((newMode: 'study' | 'short' | 'long') => {
    endTimestampRef.current = null;
    completedCycleRef.current = false;
    setIsActive(false);
    setMode(newMode);
    setTimeLeft(FOCUS_DURATIONS[newMode]);
  }, []);

  const handleSessionComplete = useCallback(async () => {
    endTimestampRef.current = null;
    setIsActive(false);
    if (!user) {
      setCompletedSessions(prev => prev + 1);
    }

    // Play completion chime (external with offline Web Audio fallback)
    try {
      const chime = new Audio('https://assets.mixkit.co/active_storage/sfx/2019/2019-84.wav');
      chime.volume = 0.6;
      await chime.play();
    } catch {
      playSynthChime();
    }

    // Save Focus Session Activity log to Firestore
    if (user) {
      try {
        await addDoc(collection(db, 'users', user.uid, 'activity'), {
          type: 'focus_session',
          mode: mode,
          durationMinutes: FOCUS_DURATIONS[mode] / 60,
          timestamp: serverTimestamp()
        });
        await updateActivityStats(user.uid, 'focus');
      } catch (err) {
        console.error("Error saving focus session:", err);
      }
    }

    // Auto-transition study to short break with non-blocking toast
    if (mode === 'study') {
      toast.success('Focus session complete! Time for a short break.');
      changeMode('short');
    } else {
      toast.success('Break complete! Ready to get back to studying.');
      changeMode('study');
    }
  }, [user, mode, changeMode]);

  // Drift-free Timer Countdown Logic (wall-clock endTimestamp + visibilitychange resync)
  const onCompleteRef = useRef(handleSessionComplete);
  useEffect(() => {
    onCompleteRef.current = handleSessionComplete;
  }, [handleSessionComplete]);

  useEffect(() => {
    if (!isActive) return;

    const syncRemaining = () => {
      if (!endTimestampRef.current) return;
      const remaining = Math.max(0, Math.ceil((endTimestampRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0 && !completedCycleRef.current) {
        completedCycleRef.current = true;
        endTimestampRef.current = null;
        void onCompleteRef.current();
      }
    };

    syncRemaining();
    const interval = setInterval(syncRemaining, 500);
    document.addEventListener('visibilitychange', syncRemaining);
    window.addEventListener('focus', syncRemaining);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', syncRemaining);
      window.removeEventListener('focus', syncRemaining);
    };
  }, [isActive]);

  const toggleTimer = () => {
    if (isActive) {
      const remaining = endTimestampRef.current
        ? Math.max(0, Math.ceil((endTimestampRef.current - Date.now()) / 1000))
        : timeLeft;
      endTimestampRef.current = null;
      setTimeLeft(remaining);
      setIsActive(false);
    } else {
      const baseSeconds = timeLeft > 0 ? timeLeft : FOCUS_DURATIONS[mode];
      endTimestampRef.current = Date.now() + baseSeconds * 1000;
      completedCycleRef.current = false;
      setIsActive(true);
    }
  };

  const resetTimer = () => {
    endTimestampRef.current = null;
    completedCycleRef.current = false;
    setIsActive(false);
    setTimeLeft(FOCUS_DURATIONS[mode]);
  };

  // Audio Toggles (with offline Web Audio fallback and toast notification)
  const toggleAudio = async (type: AmbientChannel) => {
    const audioObj = type === 'lofi' ? lofiRef.current : type === 'rain' ? rainRef.current : cafeRef.current;
    const currentlyOn = audioStates[type];

    if (currentlyOn) {
      audioObj?.pause();
      if (synthActiveRef.current[type]) {
        stopSynthAmbient(type);
        synthActiveRef.current[type] = false;
      }
      setAudioStates(prev => ({ ...prev, [type]: false }));
      return;
    }

    const vol = audioVolumes[type];
    let started = false;

    if (audioObj && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        audioObj.volume = vol;
        await audioObj.play();
        started = true;
      } catch {
        // Fall through to offline Web Audio synthesizer
      }
    }

    if (!started) {
      try {
        startSynthAmbient(type, vol);
        synthActiveRef.current[type] = true;
        started = true;
        toast.info(`External ${type} stream unavailable — using built-in offline ambient audio.`);
      } catch {
        toast.error(`Unable to start ${type} audio. Check browser audio permissions.`);
      }
    }

    if (started) {
      setAudioStates(prev => ({ ...prev, [type]: true }));
    }
  };

  // Volume Handlers
  const handleVolumeChange = (type: AmbientChannel, vol: number) => {
    const audioObj = type === 'lofi' ? lofiRef.current : type === 'rain' ? rainRef.current : cafeRef.current;
    if (audioObj) {
      audioObj.volume = vol;
    }
    if (synthActiveRef.current[type]) {
      setSynthVolume(type, vol);
    }
    setAudioVolumes(prev => ({ ...prev, [type]: vol }));
  };

  // Format Helper: 00:00
  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // SVG Progress Ring calculations
  const totalDuration = FOCUS_DURATIONS[mode];
  const radius = 120;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (timeLeft / totalDuration) * circumference;

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />

      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-5xl mx-auto w-full flex flex-col gap-6">
        
        {/* Header */}
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Deep Work Timer
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">Focus Space</h1>
            <p className="text-sm text-[#575752]">Distraction-free Pomodoro intervals and ambient sound mixer.</p>
          </div>
          
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              className="px-3 py-2 bg-white border border-[#E5E5DF] text-[#141413] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              title="Toggle night mode"
            >
              {resolvedTheme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              {resolvedTheme === 'dark' ? 'Day' : 'Night'}
            </button>
            <div className="px-3.5 py-2 bg-white border border-[#E5E5DF] text-[#141413] text-xs font-mono font-medium rounded-lg inline-flex items-center gap-2">
              <Flame size={14} className="text-[#B45309]" />
              Sessions Completed: {completedSessions}
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
          
          {/* Left panel: Circular Timer */}
          <div className="lg:col-span-3 bg-white border border-[#E5E5DF] rounded-xl p-7 sm:p-8 flex flex-col items-center gap-7">
            
            {/* Mode Selector tabs */}
            <div className="flex gap-1 p-1 bg-[#F1F1EC] border border-[#E5E5DF] rounded-lg w-full max-w-xs justify-center shrink-0">
              {(['study', 'short', 'long'] as const).map(m => (
                <button
                  key={m}
                  onClick={() => changeMode(m)}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${mode === m ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752] hover:text-[#141413]'}`}
                >
                  {m === 'study' ? 'Focus' : m === 'short' ? 'Short' : 'Long'}
                </button>
              ))}
            </div>

            {/* Circular Timer Ring */}
            <div className="relative w-[280px] h-[280px] flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90">
                {/* Background Ring */}
                <circle
                  cx="140"
                  cy="140"
                  r={radius}
                  className="stroke-[#F1F1EC]"
                  strokeWidth="8"
                  fill="transparent"
                />
                {/* Colored Ring */}
                <motion.circle
                  cx="140"
                  cy="140"
                  r={radius}
                  className={mode === 'study' ? 'stroke-[#1D4ED8]' : mode === 'short' ? 'stroke-[#15803D]' : 'stroke-[#141413]'}
                  strokeWidth="8"
                  fill="transparent"
                  strokeDasharray={circumference}
                  animate={{ strokeDashoffset }}
                  transition={{ ease: 'linear', duration: 0.3 }}
                />
              </svg>

              {/* Digital Countdown */}
              <div className="absolute flex flex-col items-center justify-center gap-1">
                <span className="text-4xl md:text-5xl font-black text-slate-800 tracking-tight">
                  {formatTime(timeLeft)}
                </span>
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  {mode === 'study' ? 'STUDY SESSION' : 'BREAK TIME'}
                </span>
              </div>
            </div>

            {/* Timer Controllers */}
            <div className="flex items-center gap-4">
              <button
                onClick={resetTimer}
                className="w-12 h-12 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-800 hover:shadow-md transition-all cursor-pointer"
                title="Reset Session"
              >
                <RotateCcw size={18} />
              </button>

              <button
                onClick={toggleTimer}
                className={`w-16 h-16 rounded-2xl flex items-center justify-center text-white shadow-lg transition-all transform hover:scale-105 cursor-pointer ${
                  isActive 
                    ? 'bg-slate-800 hover:bg-slate-700 shadow-slate-200' 
                    : mode === 'study' 
                      ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-100' 
                      : 'bg-green-500 hover:bg-green-600 shadow-green-100'
                }`}
              >
                {isActive ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" className="ml-1" />}
              </button>

              <div className="w-12 h-12 flex items-center justify-center text-slate-300" />
            </div>

          </div>

          {/* Right panel: Ambient Sounds Mixer */}
          <div className="lg:col-span-2 bg-white border border-slate-100 rounded-3xl p-6 lg:p-8 shadow-sm flex flex-col gap-6">
            <div>
              <h2 className="text-xl font-bold text-[#1E293B]">Ambient Mixer</h2>
              <p className="text-xs text-[#64748B] font-medium mt-1">Blend customizable background sounds</p>
            </div>

            <div className="flex flex-col gap-5">
              
              {/* Lo-Fi Music Card */}
              <div className="p-4 bg-[#F8FAFC] border border-slate-100 rounded-2xl flex items-center justify-between gap-4">
                <button
                  onClick={() => toggleAudio('lofi')}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                    audioStates.lofi ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  <Music size={18} />
                </button>
                <div className="flex-1 flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-slate-800">Lo-Fi Study Beats</span>
                  <div className="flex items-center gap-2">
                    <VolumeX size={12} className="text-slate-400" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={audioVolumes.lofi}
                      onChange={(e) => handleVolumeChange('lofi', parseFloat(e.target.value))}
                      disabled={!audioStates.lofi}
                      className="flex-1 h-1 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600 disabled:opacity-30"
                    />
                    <Volume2 size={12} className="text-slate-400" />
                  </div>
                </div>
              </div>

              {/* Rain Sound Card */}
              <div className="p-4 bg-[#F8FAFC] border border-slate-100 rounded-2xl flex items-center justify-between gap-4">
                <button
                  onClick={() => toggleAudio('rain')}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                    audioStates.rain ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  <CloudRain size={18} />
                </button>
                <div className="flex-1 flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-slate-800">Rainfall Ambient</span>
                  <div className="flex items-center gap-2">
                    <VolumeX size={12} className="text-slate-400" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={audioVolumes.rain}
                      onChange={(e) => handleVolumeChange('rain', parseFloat(e.target.value))}
                      disabled={!audioStates.rain}
                      className="flex-1 h-1 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600 disabled:opacity-30"
                    />
                    <Volume2 size={12} className="text-slate-400" />
                  </div>
                </div>
              </div>

              {/* Cafe Ambience Card */}
              <div className="p-4 bg-[#F8FAFC] border border-slate-100 rounded-2xl flex items-center justify-between gap-4">
                <button
                  onClick={() => toggleAudio('cafe')}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                    audioStates.cafe ? 'bg-indigo-600 text-white shadow-md' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  <Coffee size={18} />
                </button>
                <div className="flex-1 flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-slate-800">Cozy Coffee Shop</span>
                  <div className="flex items-center gap-2">
                    <VolumeX size={12} className="text-slate-400" />
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={audioVolumes.cafe}
                      onChange={(e) => handleVolumeChange('cafe', parseFloat(e.target.value))}
                      disabled={!audioStates.cafe}
                      className="flex-1 h-1 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600 disabled:opacity-30"
                    />
                    <Volume2 size={12} className="text-slate-400" />
                  </div>
                </div>
              </div>

            </div>
          </div>

        </div>

      </main>
    </div>
  );
}
