"use client";

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';
import { generateAI } from '@/lib/aiClient';
import { 
  Send, 
  Users, 
  ArrowLeft, 
  MoreVertical, 
  FileText, 
  Loader2,
  MessageSquare,
  Sparkles,
  Paperclip,
  X,
  ChevronRight,
  Check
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
  memberCount?: number;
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

    return () => {
      unsubscribe();
      unsubscribeTyping();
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
      const q = query(
        collection(db, 'notes'),
        where('uploadedBy', '==', user.uid)
      );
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
        noteUrl: note.url
      });
    } catch (err) {
      console.error("Error sharing note:", err);
    }
  };

  // AI Catch Up Chat Summarizer
  const handleCatchUpSummary = async () => {
    if (messages.length === 0) {
      alert("No messages to summarize yet!");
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

  // Safe view shared note URL wrapper (prevents DOM XSS injection)
  const handleOpenNoteUrl = (url: string) => {
    if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
      window.open(url, '_blank');
    } else {
      alert("Security alert: Attempted to open an invalid or insecure URL protocol.");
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
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 flex flex-col h-screen overflow-hidden">
        
        {/* Chat Header */}
        <header className="p-4 lg:p-6 bg-white border-b border-[#E2E8F0] flex justify-between items-center z-10 shadow-sm shrink-0">
          <div className="flex items-center gap-3 lg:gap-4">
            <button 
              onClick={() => router.push('/dashboard/circles')}
              className="p-2 hover:bg-slate-50 rounded-xl transition-colors text-slate-400 hover:text-slate-900 cursor-pointer"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="w-10 h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center font-black">
              {circle.name.charAt(0)}
            </div>
            <div>
              <h2 className="font-bold text-[#1E293B] leading-tight">{circle.name}</h2>
              <div className="flex items-center gap-2 text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">
                <Users size={12} /> {circle.memberCount || 1} Members Online
              </div>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Catch Up AI summary button */}
            <button
              onClick={handleCatchUpSummary}
              className="h-10 px-4 bg-indigo-50 hover:bg-indigo-100/80 text-indigo-600 border border-indigo-100 rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              title="Get AI Chat Catch Up Summary"
            >
              <Sparkles size={14} className="animate-pulse" />
              Catch Up
            </button>
            <button className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:bg-slate-50 transition-all cursor-pointer">
              <MoreVertical size={20} />
            </button>
          </div>
        </header>

        {/* Message Area */}
        <div 
          ref={scrollRef}
          className="flex-1 overflow-y-auto p-4 lg:p-8 space-y-4 lg:space-y-6 bg-slate-50/50"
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
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-40">
              <div className="w-16 h-16 bg-slate-200 rounded-3xl flex items-center justify-center mb-4">
                <MessageSquare size={32} />
              </div>
              <p className="font-bold">No messages yet. Be the first to start the discussion!</p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMe = msg.senderId === user?.uid;
              return (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  key={msg.id}
                  className={`flex gap-3 ${isMe ? 'flex-row-reverse' : ''}`}
                >
                  <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0 mt-1 shadow-sm border border-white">
                    <img src={msg.senderPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${msg.senderId}`} alt="Avatar" />
                  </div>
                  <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[80%] sm:max-w-[60%]`}>
                    {!isMe && <span className="text-[10px] font-black text-slate-400 ml-1 mb-1 uppercase tracking-wider">{msg.senderName}</span>}
                    
                    <div className={`p-4 rounded-2xl text-sm font-semibold shadow-sm leading-relaxed ${
                      isMe ? 'bg-indigo-600 text-white rounded-tr-none' : 'bg-white text-slate-700 rounded-tl-none border border-white'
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
                            onClick={() => handleOpenNoteUrl(msg.noteUrl || '')}
                            className="w-full h-10 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1 cursor-pointer transition-all"
                          >
                            View Note <ChevronRight size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                    
                    <span className="text-[9px] font-bold text-slate-400 mt-1 mx-1">
                      {msg.createdAt ? formatDistanceToNow(new Date(msg.createdAt.seconds * 1000)) + ' ago' : 'Sending...'}
                    </span>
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
                  <div className="prose max-w-none text-slate-700 font-semibold text-xs leading-relaxed space-y-4 whitespace-pre-line text-left">
                    {summaryText}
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
