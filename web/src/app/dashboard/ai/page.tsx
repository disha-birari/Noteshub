"use client";

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Send, Sparkles, User, Bot, Loader2, Trash2, BookOpen, ExternalLink, RefreshCw } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import StructuredAIResponse from '@/components/StructuredAIResponse';
import { useAuth } from '@/hooks/useAuth';
import { generateAIStream } from '@/lib/aiClient';
import {
  searchUserNoteVectors,
  syncLibraryNotesToVectors,
  VectorSearchMatch,
} from '@/lib/voiceAndVector';
import { db } from '@/lib/firebase';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { toast } from 'sonner';

interface ChatMessage {
  role: string;
  parts: string;
  citations?: VectorSearchMatch[];
}

const MAX_PERSISTED_MESSAGES = 60;

export default function AIPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [askLibrary, setAskLibrary] = useState(true);
  const [syncingLibrary, setSyncingLibrary] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const cacheKey = `ai_tutor_chat_${user.uid}`;

    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as ChatMessage[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMessages(parsed);
          }
        }
      } catch {
        // Ignore invalid cache
      }
    });

    getDoc(doc(db, 'users', user.uid, 'aiChats', 'default'))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data() as { messages?: ChatMessage[] };
        if (Array.isArray(data.messages)) {
          setMessages(data.messages);
          try {
            localStorage.setItem(cacheKey, JSON.stringify(data.messages));
          } catch {
            // Ignore storage quota errors
          }
        }
      })
      .catch((err) => console.warn('Could not load saved AI chat history:', err));

    return () => {
      active = false;
    };
  }, [user]);

  const persistMessages = async (nextMessages: ChatMessage[]) => {
    if (!user) return;
    const trimmed = nextMessages.slice(-MAX_PERSISTED_MESSAGES);
    try {
      localStorage.setItem(`ai_tutor_chat_${user.uid}`, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
    try {
      await setDoc(
        doc(db, 'users', user.uid, 'aiChats', 'default'),
        {
          messages: trimmed,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('Could not persist AI chat history:', err);
    }
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleClearChat = async () => {
    setMessages([]);
    if (!user) return;
    try {
      localStorage.removeItem(`ai_tutor_chat_${user.uid}`);
      await setDoc(
        doc(db, 'users', user.uid, 'aiChats', 'default'),
        { messages: [], updatedAt: serverTimestamp() },
        { merge: true }
      );
    } catch (err) {
      console.warn('Failed to clear persisted AI chat:', err);
    }
  };

  const handleSyncLibrary = async () => {
    if (!user || syncingLibrary) return;
    setSyncingLibrary(true);
    try {
      const res = await syncLibraryNotesToVectors(user.uid);
      toast.success(
        res.notesIndexed > 0
          ? `Indexed ${res.notesIndexed} library note(s) for RAG chat.`
          : 'All library notes are already indexed for RAG search.'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Library indexing failed.');
    } finally {
      setSyncingLibrary(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const promptText = input.trim();
    if (!promptText || loading) return;

    const userMessage: ChatMessage = { role: 'user', parts: promptText };
    const updatedWithUser = [...messages, userMessage];
    setMessages(updatedWithUser);
    setInput('');
    setLoading(true);
    void persistMessages(updatedWithUser);

    try {
      let citations: VectorSearchMatch[] = [];
      let systemInstruction: string | undefined;

      if (askLibrary && user) {
        citations = await searchUserNoteVectors(user.uid, promptText, 4);
        if (citations.length > 0) {
          const contextBlocks = citations
            .map(
              (c, idx) =>
                `[Source ${idx + 1}: ${c.title} (${c.subject})]\n${c.text.slice(0, 1200)}`
            )
            .join('\n\n');
          systemInstruction = `The student toggled "Ask My Library". Ground your answer primarily in these retrieved excerpts from their uploaded notes and lecture transcripts, and mention which source title supports key facts:\n\n${contextBlocks}`;
        }
      }

      // Seed placeholder streaming message
      setMessages([
        ...updatedWithUser,
        {
          role: 'model',
          parts: '',
          ...(citations.length > 0 ? { citations } : {}),
        },
      ]);

      const result = await generateAIStream(
        {
          type: 'chat',
          message: promptText,
          history: messages.map((m) => ({ role: m.role, text: m.parts })),
          ...(systemInstruction ? { systemInstruction } : {}),
        },
        (accumulated) => {
          setMessages([
            ...updatedWithUser,
            {
              role: 'model',
              parts: accumulated,
              ...(citations.length > 0 ? { citations } : {}),
            },
          ]);
        }
      );

      const updatedWithModel = [
        ...updatedWithUser,
        {
          role: 'model',
          parts: String(result),
          ...(citations.length > 0 ? { citations } : {}),
        },
      ];
      setMessages(updatedWithModel);
      void persistMessages(updatedWithModel);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to reach AI provider.';
      const updatedWithErr = [
        ...updatedWithUser,
        { role: 'model', parts: `I'm sorry, I encountered an error: ${message}` },
      ];
      setMessages(updatedWithErr);
      void persistMessages(updatedWithErr);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      
      <main className="flex-1 lg:ml-64 flex flex-col h-screen pt-14 lg:pt-0 overflow-hidden">
        {/* Clean Minimal Header */}
        <header className="px-6 py-4 bg-[#FBFBF9] border-b border-[#E5E5DF] flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center">
              <Sparkles size={17} />
            </div>
            <div>
              <h1 className="text-base font-bold text-[#141413]">AI Study Tutor</h1>
              <p className="text-xs text-[#575752]">Structured explanations · Overview, comparison tables &amp; exam takeaways</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAskLibrary((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                askLibrary
                  ? 'bg-[#EEF2FF] text-[#1D4ED8] border-[#C7D2FE]'
                  : 'bg-white text-[#575752] border-[#E5E5DF] hover:text-[#141413]'
              }`}
              title="Ground AI answers in your uploaded PDFs and lecture transcripts"
            >
              <BookOpen size={13} />
              Ask My Library: {askLibrary ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              disabled={syncingLibrary}
              onClick={() => void handleSyncLibrary()}
              className="px-2.5 py-1.5 rounded-lg border border-[#E5E5DF] bg-white text-xs font-medium text-[#575752] hover:text-[#141413] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              title="Index all uploaded library notes into vector search"
            >
              <RefreshCw size={13} className={syncingLibrary ? 'animate-spin' : ''} />
              {syncingLibrary ? 'Indexing...' : 'Sync Notes'}
            </button>
            <button
              type="button"
              onClick={() => void handleClearChat()}
              className="px-3 py-1.5 rounded-lg border border-[#E5E5DF] bg-white text-xs font-medium text-[#575752] hover:text-[#BE123C] hover:border-[#FECDD3] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Clear conversation"
            >
              <Trash2 size={14} /> Clear
            </button>
          </div>
        </header>

        {/* Centered Editorial Conversation Column */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-4 py-6 sm:px-8"
        >
          <div className="max-w-3xl mx-auto space-y-5 h-full">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-6 py-12">
                <div className="w-12 h-12 bg-white border border-[#E5E5DF] text-[#1D4ED8] rounded-xl flex items-center justify-center shadow-xs">
                  <Bot size={22} />
                </div>
                <div className="space-y-2">
                  <h2 className="text-2xl font-bold text-[#141413] tracking-tight">
                    What are we studying today, {user?.displayName?.split(' ')[0] || 'Student'}?
                  </h2>
                  <p className="text-sm text-[#575752] leading-relaxed">
                    Ask any concept, derivation, algorithm, or exam question. Responses follow a structured academic layout with tables, code, and key takeaways.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2.5 w-full">
                  {[
                    "Explain Binary Search algorithm",
                    "What is the difference between SQL and NoSQL?",
                    "Explain Quantum Physics simply"
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setInput(prompt)}
                      className="px-4 py-3 bg-white border border-[#E5E5DF] rounded-xl text-xs font-semibold text-[#141413] hover:border-[#1D4ED8] hover:bg-[#FBFBF9] transition-colors text-left cursor-pointer flex items-center justify-between"
                    >
                      <span>{prompt}</span>
                      <Send size={13} className="text-[#8A8A83]" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, i) => (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  key={i}
                  className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                      msg.role === 'user'
                        ? 'bg-[#141413] border-[#141413] text-white'
                        : 'bg-white border-[#E5E5DF] text-[#1D4ED8]'
                    }`}
                  >
                    {msg.role === 'user' ? <User size={15} /> : <Bot size={15} />}
                  </div>
                  <div
                    className={
                      msg.role === 'user'
                        ? 'max-w-[82%] px-4 py-3 rounded-xl text-sm font-medium leading-relaxed bg-[#141413] text-white whitespace-pre-wrap'
                        : 'flex-1 p-5 sm:p-6 rounded-xl bg-white text-[#141413] border border-[#E5E5DF] shadow-[0_1px_2px_rgba(20,20,19,0.03)]'
                    }
                  >
                    {msg.role === 'user' ? (
                      msg.parts
                    ) : (
                      <div className="space-y-3">
                        <StructuredAIResponse content={msg.parts} showCopyButton />
                        {Array.isArray(msg.citations) && msg.citations.length > 0 && (
                          <div className="pt-3 border-t border-[#E5E5DF] space-y-1.5">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-[#8A8A83] block">
                              Cited Library Sources
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.citations.map((cit, cIdx) => (
                                <button
                                  key={cIdx}
                                  type="button"
                                  onClick={() => {
                                    if (cit.sourceType === 'transcript' || !cit.noteId) {
                                      router.push('/dashboard/voice');
                                    } else {
                                      router.push(`/dashboard/viewer?noteId=${cit.noteId}`);
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-md bg-[#EEF2FF] hover:bg-[#E0E7FF] border border-[#C7D2FE] text-[11px] font-semibold text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer"
                                  title={cit.text.slice(0, 140)}
                                >
                                  <BookOpen size={11} />
                                  <span className="truncate max-w-[180px]">{cit.title}</span>
                                  <span className="text-[10px] opacity-75">
                                    ({Math.round(cit.similarity * 100)}%)
                                  </span>
                                  <ExternalLink size={10} />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              ))
            )}
            {loading && (
              <div className="flex gap-3">
                <div className="w-8 h-8 bg-white text-[#1D4ED8] border border-[#E5E5DF] rounded-lg flex items-center justify-center shrink-0">
                  <Bot size={15} />
                </div>
                <div className="bg-white px-4 py-3 rounded-xl border border-[#E5E5DF] flex items-center gap-2">
                  <Loader2 className="animate-spin text-[#1D4ED8]" size={15} />
                  <span className="text-xs font-medium text-[#575752]">Drafting structured response...</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Input Bar */}
        <div className="p-4 sm:px-8 bg-[#FBFBF9] border-t border-[#E5E5DF] shrink-0">
          <form onSubmit={handleSend} className="max-w-3xl mx-auto relative">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask study-related questions (notes, syllabus, algorithms, formulas)..."
              className="w-full h-12 pl-4 pr-14 bg-white border border-[#E5E5DF] rounded-xl outline-none focus:border-[#1D4ED8] transition-colors text-sm font-medium text-[#141413] placeholder-[#8A8A83]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="absolute right-1.5 top-1.5 bottom-1.5 px-3.5 bg-[#141413] text-white rounded-lg font-semibold flex items-center justify-center hover:bg-[#272725] transition-colors disabled:opacity-40 cursor-pointer"
            >
              <Send size={15} />
            </button>
          </form>
          <p className="text-center text-[11px] text-[#8A8A83] mt-2">
            Strict academic tutor · Always verify formulas and citations against your syllabus.
          </p>
        </div>
      </main>
    </div>
  );
}
