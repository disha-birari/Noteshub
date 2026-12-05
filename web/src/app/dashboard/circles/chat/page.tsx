"use client";

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import { generateAI } from '@/lib/aiClient';
import { openProtectedNote } from '@/lib/storage';
import {
  CirclePin,
  CirclePinnedBar,
  CirclePoll,
  CirclePollCard,
  CirclePomodoroBar,
  CreateAnnouncementModal,
  CreatePollModal,
} from '@/components/CircleStudyWidgets';
import { toast } from 'sonner';
import { 
  Send, 
  Users, 
  ArrowLeft, 
  MoreVertical, 
  Copy,
  FileText, 
  Loader2,
  MessageSquare,
  Sparkles,
  Paperclip,
  X,
  ChevronRight,
  Check,
  BarChart3,
  Megaphone,
  Pin
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { db } from '@/lib/firebase';
import { 
  doc, 
  getDoc, 
  getDocs,
  collection, 
  addDoc, 
  setDoc,
  deleteDoc,
  query, 
  where,
  orderBy, 
  limit,
  onSnapshot, 
  serverTimestamp 
} from 'firebase/firestore';
import { formatDistanceToNow } from 'date-fns';

interface CircleDetail {
  id: string;
  name: string;
  branch?: string;
  semester?: string;
  memberCount?: number;
  createdBy?: string;
}

interface CircleMessage {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string | null;
  createdAt?: { seconds: number };
  noteId?: string;
  noteTitle?: string;
  noteSubject?: string;
  noteUrl?: string;
}

interface ShareableNote {
  id: string;
  title: string;
  subject?: string;
  url: string;
}

function CircleChatContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  
  const [circle, setCircle] = useState<CircleDetail | null>(null);
  const [messages, setMessages] = useState<CircleMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [messageLimit, setMessageLimit] = useState(40);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  // Live Typing States
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [isUserTyping, setIsUserTyping] = useState(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Note Sharing States
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [myNotes, setMyNotes] = useState<ShareableNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);

  // AI Summarizer States
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryText, setSummaryText] = useState('');
  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);

  // Real-Time Presence, Pinned Announcements, & Topic Polls / Mini-Quizzes
  const [onlineMembers, setOnlineMembers] = useState<Array<{ uid: string; userName: string }>>([]);
  const [pins, setPins] = useState<CirclePin[]>([]);
  const [polls, setPolls] = useState<CirclePoll[]>([]);
  const [isPollModalOpen, setIsPollModalOpen] = useState(false);
  const [isAnnouncementModalOpen, setIsAnnouncementModalOpen] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/auth');
    } else if (!authLoading && user && !id) {
      router.push('/dashboard/circles');
    }
  }, [authLoading, user, id, router]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    if (!id || !user) return;

    // Fetch Circle Info
    const fetchCircle = async () => {
      const docRef = doc(db, 'circles', id);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        setCircle({ id: docSnap.id, ...(docSnap.data() as Omit<CircleDetail, 'id'>) });
      } else {
        router.push('/dashboard/circles');
      }
    };
    fetchCircle();

    // Listen for messages (paginated descending, reversed on load)
    const q = query(
      collection(db, 'circles', id, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(messageLimit)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<CircleMessage, 'id'>) })).reverse();
      setMessages(docs);
      setLoading(false);
    });

    // Listen for typing users
    const typingQuery = collection(db, 'circles', id as string, 'typing');
    const unsubscribeTyping = onSnapshot(typingQuery, (snapshot) => {
      const typing: string[] = [];
      snapshot.docs.forEach(doc => {
        const data = doc.data();
        if (doc.id !== user.uid && data.typing === true) {
          typing.push(data.userName || 'Anonymous');
        }
      });
      setTypingUsers(typing);
    });

    // Real-time presence heartbeat & active-member subscription
    const presenceRef = doc(db, 'circles', id, 'presence', user.uid);
    const displayName = user.displayName?.split(' ')[0] || 'Student';
    const sendHeartbeat = () => {
      setDoc(
        presenceRef,
        {
          userId: user.uid,
          userName: displayName,
          online: true,
          lastSeenMs: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    };
    sendHeartbeat();
    const heartbeatTimer = setInterval(sendHeartbeat, 25000);
    const handleUnload = () => {
      void deleteDoc(presenceRef).catch(() => {});
    };
    window.addEventListener('beforeunload', handleUnload);

    const unsubscribePresence = onSnapshot(collection(db, 'circles', id, 'presence'), (snap) => {
      const now = Date.now();
      const activeList: Array<{ uid: string; userName: string }> = [];
      snap.docs.forEach((d) => {
        const data = d.data() as { online?: boolean; lastSeenMs?: number; userName?: string };
        if (data.online !== false && now - Number(data.lastSeenMs || 0) < 75000) {
          activeList.push({ uid: d.id, userName: data.userName || 'Student' });
        }
      });
      setOnlineMembers(activeList);
    });

    // Pinned announcements & shared notes
    const pinsQ = query(collection(db, 'circles', id, 'pins'), orderBy('createdAt', 'desc'), limit(15));
    const unsubscribePins = onSnapshot(pinsQ, (snap) => {
      setPins(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CirclePin, 'id'>) })));
    });

    // Topic polls & mini-quizzes
    const pollsQ = query(collection(db, 'circles', id, 'polls'), orderBy('createdAt', 'desc'), limit(20));
    const unsubscribePolls = onSnapshot(pollsQ, (snap) => {
      setPolls(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CirclePoll, 'id'>) })).reverse());
    });

    return () => {
      clearInterval(heartbeatTimer);
      window.removeEventListener('beforeunload', handleUnload);
      void deleteDoc(presenceRef).catch(() => {});
      unsubscribe();
      unsubscribeTyping();
      unsubscribePresence();
      unsubscribePins();
      unsubscribePolls();
    };
  }, [id, user, router, messageLimit]);

  // Typing state emitter
  const handleInputChange = (val: string) => {
    setInput(val);
    if (!user || !id) return;

    if (!isUserTyping) {
      setIsUserTyping(true);
      setDoc(doc(db, 'circles', id, 'typing', user.uid), {
        typing: true,
        userName: user.displayName?.split(' ')[0] || 'Anonymous',
        updatedAt: serverTimestamp()
      }, { merge: true }).catch(e => console.log(e));
    }

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    
    typingTimeoutRef.current = setTimeout(() => {
      setIsUserTyping(false);
      setDoc(doc(db, 'circles', id, 'typing', user.uid), {
        typing: false
      }, { merge: true }).catch(e => console.log(e));
    }, 2000);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !user || !circle) return;

    const text = input;
    setInput('');
    setIsUserTyping(false);
    
    // Clear typing in db
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    setDoc(doc(db, 'circles', circle.id, 'typing', user.uid), {
      typing: false
    }, { merge: true }).catch(e => console.log(e));

    try {
      await addDoc(collection(db, 'circles', circle.id, 'messages'), {
        text: text,
        senderId: user.uid,
        senderName: user.displayName || 'Anonymous',
        senderPhoto: user.photoURL,
        createdAt: serverTimestamp()
      });
    } catch (error) {
      console.error('Error sending message:', error);
    }
  };

  // Open note selector modal
  const handleOpenNoteModal = async () => {
    if (!user) return;
    setIsNoteModalOpen(true);
    setLoadingNotes(true);
    try {
      const q = query(collection(db, 'notes'), where('status', '==', 'published'));
      const snapshot = await getDocs(q);
      const notes = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<ShareableNote, 'id'>) }));
      setMyNotes(notes);
    } catch (err) {
      console.error("Error loading notes:", err);
    } finally {
      setLoadingNotes(false);
    }
  };

  // Share Note action
  const handleShareNote = async (note: ShareableNote) => {
    if (!user || !circle) return;
    setIsNoteModalOpen(false);

    try {
      await addDoc(collection(db, 'circles', circle.id, 'messages'), {
        text: `Check out my shared note: ${note.title}`,
        senderId: user.uid,
        senderName: user.displayName || 'Anonymous',
        senderPhoto: user.photoURL,
        createdAt: serverTimestamp(),
        noteId: note.id,
        noteTitle: note.title,
        noteSubject: note.subject || 'General',
        ...(note.url ? { noteUrl: note.url } : {})
      });
    } catch (err) {
      console.error("Error sharing note:", err);
    }
  };

  // Pin a chat message or shared note
  const handlePinMessage = async (msg: CircleMessage) => {
    if (!user || !circle) return;
    try {
      await addDoc(collection(db, 'circles', circle.id, 'pins'), {
        text: msg.text.slice(0, 1000),
        pinnedBy: user.uid,
        pinnedByName: user.displayName?.split(' ')[0] || 'Student',
        ...(msg.noteId
          ? {
              noteId: msg.noteId,
              noteTitle: msg.noteTitle || 'Shared Note',
              noteSubject: msg.noteSubject || 'General',
              ...(msg.noteUrl ? { noteUrl: msg.noteUrl } : {}),
            }
          : {}),
        createdAt: serverTimestamp(),
      });
      toast.success('Pinned to circle top.');
    } catch (err) {
      console.error('Failed to pin message:', err);
      toast.error('Could not pin message.');
    }
  };

  const handleCreateAnnouncement = async (text: string) => {
    if (!user || !circle) return;
    await addDoc(collection(db, 'circles', circle.id, 'pins'), {
      text: text.slice(0, 1000),
      pinnedBy: user.uid,
      pinnedByName: user.displayName?.split(' ')[0] || 'Student',
      createdAt: serverTimestamp(),
    });
    toast.success('Announcement pinned to circle.');
  };

  const handleUnpin = async (pinId: string) => {
    if (!circle) return;
    try {
      await deleteDoc(doc(db, 'circles', circle.id, 'pins', pinId));
      toast.success('Removed pin.');
    } catch {
      toast.error('Only the author or circle creator can unpin this.');
    }
  };

  const handleCreatePoll = async (payload: {
    question: string;
    options: string[];
    kind: 'poll' | 'quiz';
    correctIndex: number | null;
  }) => {
    if (!user || !circle) return;
    await addDoc(collection(db, 'circles', circle.id, 'polls'), {
      ...payload,
      createdBy: user.uid,
      creatorName: user.displayName?.split(' ')[0] || 'Student',
      createdAt: serverTimestamp(),
    });
    toast.success(payload.kind === 'quiz' ? 'Mini-quiz posted!' : 'Poll posted!');
  };

  // AI Catch Up Chat Summarizer
  const handleCatchUpSummary = async () => {
    if (messages.length === 0) {
      toast.warning('No messages to summarize yet!');
      return;
    }

    setIsSummarizing(true);
    setSummaryText('');
    setIsSummaryModalOpen(true);

    try {
      // Compile recent study logs (last 20 messages)
      const logs = messages
        .slice(-20)
        .map(m => `${m.senderName}: ${m.text}`)
        .join('\n');

      const summary = await generateAI({
        type: 'catch-up',
        text: logs
      });
      setSummaryText(String(summary));
    } catch (err: unknown) {
      console.error("AI Summary failed:", err);
      setSummaryText(err instanceof Error ? err.message : "Failed to generate study summary. Please try again.");
    } finally {
      setIsSummarizing(false);
    }
  };

  if (loading || !circle) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 flex flex-col h-screen pt-14 lg:pt-0 overflow-hidden">
        
        {/* Chat Header */}
        <header className="px-5 py-3.5 bg-[#FBFBF9] border-b border-[#E5E5DF] flex justify-between items-center z-10 shrink-0">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => router.push('/dashboard/circles')}
              className="p-2 hover:bg-[#F1F1EC] rounded-lg transition-colors text-[#575752] hover:text-[#141413] cursor-pointer"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-9 h-9 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center font-bold text-sm">
              {circle.name.charAt(0)}
            </div>
            <div>
              <h2 className="font-semibold text-sm text-[#141413] leading-tight">{circle.name}</h2>
              <div
                className="flex items-center gap-2 text-[11px] font-mono text-[#8A8A83] mt-0.5"
                title={onlineMembers.map((m) => m.userName).join(', ') || 'No other members online'}
              >
                <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#15803D] animate-pulse" />
                  {Math.max(1, onlineMembers.length)} Online
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Users size={11} /> {circle.memberCount || 1} Joined
                </span>
              </div>
            </div>
          </div>
          
          <div className="flex items-center gap-2 relative">
            {/* Catch Up AI summary button */}
            <button
              onClick={handleCatchUpSummary}
              className="h-9 px-3.5 bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Get AI Chat Catch Up Summary"
            >
              <Sparkles size={13} />
              Catch Up
            </button>
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-label="Circle options"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[#8A8A83] hover:bg-[#F1F1EC] hover:text-[#141413] transition-colors cursor-pointer"
            >
              <MoreVertical size={17} />
            </button>

            {isMenuOpen && (
              <div className="absolute right-0 top-11 w-52 bg-white border border-[#E5E5DF] rounded-xl shadow-lg py-1.5 z-30">
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsAnnouncementModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#141413] hover:bg-[#F6F6F3] flex items-center gap-2 cursor-pointer"
                >
                  <Megaphone size={14} className="text-[#B45309]" />
                  Pin Announcement
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsPollModalOpen(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#141413] hover:bg-[#F6F6F3] flex items-center gap-2 cursor-pointer"
                >
                  <BarChart3 size={14} className="text-[#1D4ED8]" />
                  New Poll / Mini-Quiz
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    void handleCatchUpSummary();
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#141413] hover:bg-[#F6F6F3] flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles size={14} className="text-[#1D4ED8]" />
                  AI Catch-Up Summary
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    const info = `${circle.name} (${circle.branch?.toUpperCase() || 'ALL'} · Sem ${circle.semester || '1'})`;
                    void navigator.clipboard.writeText(info);
                    toast.success('Circle info copied to clipboard.');
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#141413] hover:bg-[#F6F6F3] flex items-center gap-2 cursor-pointer"
                >
                  <Copy size={14} className="text-[#575752]" />
                  Copy Circle Info
                </button>
                <div className="my-1 border-t border-[#E5E5DF]" />
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    router.push('/dashboard/circles');
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#575752] hover:bg-[#F6F6F3] flex items-center gap-2 cursor-pointer"
                >
                  <ArrowLeft size={14} />
                  Back to All Circles
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Shared Synchronized Circle Pomodoro */}
        {user && (
          <CirclePomodoroBar
            circleId={circle.id}
            userId={user.uid}
            userName={user.displayName?.split(' ')[0] || 'Student'}
          />
        )}

        {/* Pinned Announcements & Shared Notes */}
        {user && (
          <CirclePinnedBar
            pins={pins}
            currentUserId={user.uid}
            circleCreatorId={circle.createdBy}
            onUnpin={(pinId) => void handleUnpin(pinId)}
            onOpenNewAnnouncement={() => setIsAnnouncementModalOpen(true)}
          />
        )}

        {/* Message Area */}
        <div 
          ref={scrollRef}
          className="flex-1 overflow-y-auto p-4 lg:p-6 space-y-4 bg-[#F6F6F3]"
        >
          {messages.length >= messageLimit && (
            <div className="flex justify-center pb-4">
              <button 
                type="button"
                onClick={() => setMessageLimit(prev => prev + 40)}
                className="px-4 py-2 bg-white hover:bg-slate-50 border border-[#E2E8F0] rounded-xl text-[10px] font-black text-slate-500 uppercase tracking-widest cursor-pointer shadow-sm transition-all"
              >
                Load older messages
              </button>
            </div>
          )}
          {messages.length === 0 && polls.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-40">
              <div className="w-16 h-16 bg-slate-200 rounded-3xl flex items-center justify-center mb-4">
                <MessageSquare size={32} />
              </div>
              <p className="font-bold">No messages yet. Be the first to start the discussion!</p>
            </div>
          ) : (
            [
              ...messages.map((m) => ({
                kind: 'message' as const,
                id: `msg_${m.id}`,
                createdMs: m.createdAt?.seconds ? m.createdAt.seconds * 1000 : Number.MAX_SAFE_INTEGER,
                msg: m,
              })),
              ...polls.map((p) => ({
                kind: 'poll' as const,
                id: `poll_${p.id}`,
                createdMs: p.createdAt?.seconds ? p.createdAt.seconds * 1000 : Number.MAX_SAFE_INTEGER,
                poll: p,
              })),
            ]
              .sort((a, b) => a.createdMs - b.createdMs)
              .map((entry) => {
                if (entry.kind === 'poll' && user) {
                  return (
                    <div key={entry.id} className="flex justify-center py-1">
                      <CirclePollCard
                        circleId={circle.id}
                        poll={entry.poll}
                        currentUserId={user.uid}
                        currentUserName={user.displayName?.split(' ')[0] || 'Student'}
                      />
                    </div>
                  );
                }
                if (entry.kind !== 'message') return null;
                const msg = entry.msg;
                const isMe = msg.senderId === user?.uid;
                return (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  key={entry.id}
                  className={`flex gap-3 group ${isMe ? 'flex-row-reverse' : ''}`}
                >
                  <div className={`w-8 h-8 rounded-lg shrink-0 mt-1 border flex items-center justify-center text-xs font-semibold ${
                    isMe ? 'bg-[#141413] border-[#141413] text-white' : 'bg-white border-[#E5E5DF] text-[#141413]'
                  }`}>
                    {(msg.senderName || 'S').charAt(0).toUpperCase()}
                  </div>
                  <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[80%] sm:max-w-[65%]`}>
                    {!isMe && <span className="text-[11px] font-medium text-[#575752] ml-0.5 mb-1">{msg.senderName}</span>}
                    
                    <div className={`px-4 py-3 rounded-xl text-sm leading-relaxed ${
                      isMe ? 'bg-[#141413] text-white' : 'bg-white text-[#141413] border border-[#E5E5DF]'
                    }`}>
                      {msg.text}

                      {/* Render Shared Note Cards */}
                      {msg.noteId && (
                        <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 flex flex-col gap-3 mt-3 shadow-inner text-[#1E293B]">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center shrink-0">
                              <FileText size={20} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest block">Shared note file</span>
                              <h4 className="font-bold text-sm truncate">{msg.noteTitle}</h4>
                              <span className="text-[10px] text-slate-400 font-bold uppercase block">{msg.noteSubject}</span>
                            </div>
                          </div>
                          <button
                            onClick={() => void openProtectedNote(msg.noteId, msg.noteUrl)}
                            className="w-full h-10 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1 cursor-pointer transition-all"
                          >
                            View Note <ChevronRight size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                    
                    <div className="flex items-center gap-2 mt-1 mx-1">
                      <span className="text-[9px] font-bold text-slate-400">
                        {msg.createdAt ? formatDistanceToNow(new Date(msg.createdAt.seconds * 1000)) + ' ago' : 'Sending...'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handlePinMessage(msg)}
                        title="Pin to circle"
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-[10px] font-semibold text-[#8A8A83] hover:text-[#B45309] inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <Pin size={10} /> Pin
                      </button>
                    </div>
                  </div>
                </motion.div>
                );
              })
          )}
        </div>

        {/* Live Typing Indicators Bar */}
        <AnimatePresence>
          {typingUsers.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="px-6 py-2 bg-slate-50 border-t border-[#E2E8F0] text-xs font-bold text-slate-400 flex items-center gap-2 shrink-0"
            >
              <div className="flex gap-1">
                <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <span className="w-1.5 h-1.5 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
              <span>
                {typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing...
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Chat Input */}
        <div className="p-3 lg:p-6 bg-white border-t border-[#E2E8F0] shrink-0">
          <form onSubmit={handleSend} className="max-w-4xl mx-auto flex gap-3">
            <button 
              type="button"
              onClick={handleOpenNoteModal}
              className="w-12 h-12 flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all border border-slate-100 cursor-pointer"
              title="Share Study Notes"
            >
              <Paperclip size={20} />
            </button>
            <button
              type="button"
              onClick={() => setIsPollModalOpen(true)}
              className="w-12 h-12 flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all border border-slate-100 cursor-pointer"
              title="Post Topic Poll or Mini-Quiz"
            >
              <BarChart3 size={20} />
            </button>
            <div className="flex-1 relative">
              <input 
                value={input}
                onChange={e => handleInputChange(e.target.value)}
                placeholder="Type your message..."
                className="w-full h-12 pl-5 pr-14 bg-slate-50 border border-slate-100 rounded-xl outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all font-semibold text-sm"
              />
              <button 
                type="submit"
                disabled={!input.trim()}
                className="absolute right-1 top-1 bottom-1 px-4 bg-indigo-600 text-white rounded-lg flex items-center justify-center hover:bg-indigo-700 transition-all disabled:opacity-50 shadow-md cursor-pointer"
              >
                <Send size={18} />
              </button>
            </div>
          </form>
        </div>
      </main>

      {/* Note Selector Modal */}
      <AnimatePresence>
        {isNoteModalOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setIsNoteModalOpen(false)}
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100]"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md bg-white rounded-3xl shadow-2xl z-[101] overflow-hidden p-6 flex flex-col gap-6"
            >
              <div className="flex justify-between items-center">
                <h3 className="text-xl font-bold text-[#1E293B]">Share Study Notes</h3>
                <button onClick={() => setIsNoteModalOpen(false)} className="text-slate-400 hover:text-slate-900 cursor-pointer">
                  <X size={20} />
                </button>
              </div>

              {loadingNotes ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="animate-spin text-indigo-600" size={32} />
                </div>
              ) : myNotes.length > 0 ? (
                <div className="flex flex-col gap-3 max-h-[300px] overflow-y-auto pr-1">
                  {myNotes.map(note => (
                    <button
                      key={note.id}
                      onClick={() => handleShareNote(note)}
                      className="w-full p-4 border border-slate-100 hover:border-indigo-300 rounded-2xl text-left bg-slate-50/50 hover:bg-indigo-50/10 cursor-pointer transition-all flex items-center justify-between group"
                    >
                      <div className="truncate pr-4">
                        <h4 className="font-bold text-sm text-[#1E293B] truncate">{note.title}</h4>
                        <span className="text-[10px] text-slate-400 font-bold block uppercase mt-0.5">{note.subject}</span>
                      </div>
                      <ChevronRight size={16} className="text-slate-400 group-hover:translate-x-1 transition-transform" />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
                  <FileText className="mx-auto text-slate-300 mb-2" size={32} />
                  <p className="text-xs font-bold text-slate-400">No notes found in your library.</p>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* AI Chat Summarizer (Catch Up) Modal */}
      <AnimatePresence>
        {isSummaryModalOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setIsSummaryModalOpen(false)}
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100]"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-3xl shadow-2xl z-[101] overflow-hidden p-6 md:p-8 flex flex-col gap-6"
            >
              <div className="flex justify-between items-center border-b border-slate-50 pb-4">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center shrink-0">
                    <Sparkles size={16} className="animate-pulse" />
                  </div>
                  <h3 className="text-lg font-bold text-[#1E293B]">AI Catch Up Summary</h3>
                </div>
                <button onClick={() => setIsSummaryModalOpen(false)} className="text-slate-400 hover:text-slate-900 cursor-pointer">
                  <X size={20} />
                </button>
              </div>

              <div className="min-h-[200px] flex flex-col items-center justify-center">
                {isSummarizing ? (
                  <div className="flex flex-col items-center gap-3 text-center py-10">
                    <Loader2 className="animate-spin text-indigo-600" size={36} />
                    <p className="text-xs font-bold text-slate-400">AI is analyzing recent study circle messages...</p>
                  </div>
                ) : (
                  <div className="w-full max-h-[340px] overflow-y-auto bg-slate-50/70 p-4 rounded-2xl border border-slate-100 text-left">
                    <StructuredAIResponse content={summaryText} compact showCopyButton />
                  </div>
                )}
              </div>

              <div className="border-t border-slate-50 pt-4 flex justify-end">
                <button
                  onClick={() => setIsSummaryModalOpen(false)}
                  className="px-6 h-12 bg-slate-900 hover:bg-black text-white font-bold rounded-xl text-xs cursor-pointer flex items-center gap-1.5 shadow-md"
                >
                  <Check size={14} /> Got It
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <CreatePollModal
        isOpen={isPollModalOpen}
        onClose={() => setIsPollModalOpen(false)}
        onSubmit={handleCreatePoll}
      />

      <CreateAnnouncementModal
        isOpen={isAnnouncementModalOpen}
        onClose={() => setIsAnnouncementModalOpen(false)}
        onSubmit={handleCreateAnnouncement}
      />
    </div>
  );
}

export default function CircleChatPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={40} />
      </div>
    }>
      <CircleChatContent />
    </Suspense>
  );
}
