"use client";

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { 
  Users, 
  Plus, 
  ArrowRight, 
  Loader2,
  Search,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { db } from '@/lib/firebase';
import { collection, query, where, onSnapshot, addDoc, serverTimestamp, doc, getDoc, setDoc, updateDoc, increment } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { useMounted } from '@/hooks/useMounted';
import { matchesTokenInText } from '@/lib/noteUtils';

interface CircleUserData {
  branch?: string;
  semester?: string;
}

interface CircleItem {
  id: string;
  name: string;
  description?: string;
  creatorName?: string;
  memberCount?: number;
  subject?: string;
  examDate?: string;
  sprintBlocksCompleted?: number;
}

export default function CirclesPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [userData, setUserData] = useState<CircleUserData | null>(null);
  const [circles, setCircles] = useState<CircleItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingData, setLoadingData] = useState(true);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const mounted = useMounted();

  // New Circle Form
  const [newCircleName, setNewCircleName] = useState('');
  const [newCircleDesc, setNewCircleDesc] = useState('');
  const [newCircleSubject, setNewCircleSubject] = useState('');
  const [newCircleExamDate, setNewCircleExamDate] = useState('');

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;

    let unsubCircles: (() => void) | undefined;
    let activeBranch = '';

    const subscribeForBranch = (branchName: string) => {
      const norm = branchName || 'cse';
      if (norm === activeBranch && unsubCircles) return;
      activeBranch = norm;
      if (unsubCircles) unsubCircles();
      const q = query(collection(db, 'circles'), where('branch', '==', norm));
      unsubCircles = onSnapshot(q, (snapshot) => {
        const docs = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<CircleItem, 'id'>),
        }));
        setCircles(docs);
        setLoadingData(false);
      });
    };

    subscribeForBranch('cse');

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (userDoc) => {
        if (userDoc.exists()) {
          const data = userDoc.data() as CircleUserData;
          setUserData(data);
          subscribeForBranch(data.branch || 'cse');
        }
      },
      (err) => {
        console.error('Error listening to user profile on circles page:', err);
      }
    );

    return () => {
      unsubUser();
      if (unsubCircles) unsubCircles();
    };
  }, [user, mounted]);

  const handleCreateCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCircleName || !user) return;

    try {
      const circleDoc = await addDoc(collection(db, 'circles'), {
        name: newCircleName,
        description: newCircleDesc,
        branch: userData?.branch || 'cse',
        semester: userData?.semester || '1',
        ...(newCircleSubject.trim() ? { subject: newCircleSubject.trim().slice(0, 120) } : {}),
        ...(newCircleExamDate ? { examDate: newCircleExamDate } : {}),
        sprintBlocksCompleted: 0,
        createdBy: user.uid,
        creatorName: user.displayName || user.email?.split('@')[0] || 'Student',
        memberCount: 1,
        createdAt: serverTimestamp()
      });
      await setDoc(doc(db, 'users', user.uid, 'joinedCircles', circleDoc.id), {
        joinedAt: serverTimestamp(),
      });
      setNewCircleName('');
      setNewCircleDesc('');
      setNewCircleSubject('');
      setNewCircleExamDate('');
      setIsCreateModalOpen(false);
    } catch (error) {
      console.error('Error creating circle:', error);
    }
  };

  const handleOpenCircle = async (circleId: string) => {
    if (user) {
      try {
        const joinedRef = doc(db, 'users', user.uid, 'joinedCircles', circleId);
        const joinedSnap = await getDoc(joinedRef);
        if (!joinedSnap.exists()) {
          await setDoc(joinedRef, { joinedAt: serverTimestamp() });
          await updateDoc(doc(db, 'circles', circleId), { memberCount: increment(1) });
        }
      } catch (err) {
        console.error('Error recording circle membership:', err);
      }
    }
    router.push(`/dashboard/circles/chat?id=${circleId}`);
  };

  if (!mounted || loading || !user) return null;

  const filteredCircles = circles.filter((circle) => {
    if (!searchQuery.trim()) return true;
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return tokens.every(
      (tok) =>
        matchesTokenInText(circle.name, tok) ||
        matchesTokenInText(circle.description, tok) ||
        matchesTokenInText(circle.creatorName, tok)
    );
  });

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-6xl mx-auto w-full space-y-6">
        <header className="pb-5 border-b border-[#E5E5DF] flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
          <div className="space-y-1">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Peer Collaboration · {userData?.branch?.toUpperCase() || 'CSE'}
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">Study Circles</h1>
            <p className="text-sm text-[#575752]">Collaborate in real time with peers in your branch and share notes.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8A8A83]" size={15} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search study circles..."
                className="w-full pl-9 pr-8 h-10 bg-white border border-[#E5E5DF] rounded-lg text-xs font-medium outline-none focus:border-[#1D4ED8]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8A83] hover:text-[#141413] cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <Button
              onClick={() => setIsCreateModalOpen(true)}
              className="bg-[#141413] text-white rounded-lg px-4 h-10 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#272725] cursor-pointer"
            >
              <Plus size={15} />
              Create Circle
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {loadingData ? (
            <div className="col-span-2 flex justify-center py-20">
              <Loader2 className="animate-spin text-[#8A8A83]" size={28} />
            </div>
          ) : filteredCircles.length > 0 ? (
            filteredCircles.map((circle) => (
              <div
                key={circle.id}
                className="bg-white p-6 rounded-xl border border-[#E5E5DF] hover:border-[#1D4ED8] transition-colors cursor-pointer group flex flex-col justify-between gap-5"
                onClick={() => void handleOpenCircle(circle.id)}
              >
                <div className="space-y-4">
                  <div className="flex justify-between items-start">
                    <div className="w-10 h-10 bg-[#EEF2FF] text-[#1D4ED8] border border-[#C7D2FE] rounded-lg flex items-center justify-center group-hover:bg-[#1D4ED8] group-hover:text-white transition-colors">
                      <Users size={18} />
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#ECFDF5] border border-[#BBF7D0] text-[#15803D] rounded text-[11px] font-mono">
                      <span className="w-1.5 h-1.5 bg-[#15803D] rounded-full" />
                      ACTIVE ROOM
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-[#141413]">{circle.name}</h3>
                    {(circle.subject || circle.examDate) && (
                      <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#EEF2FF] border border-[#C7D2FE] text-[10px] font-semibold text-[#1D4ED8]">
                        Same-Paper{circle.subject ? `: ${circle.subject}` : ''}
                        {circle.examDate ? ` · ${circle.examDate}` : ''}
                      </div>
                    )}
                    <p className="text-xs text-[#575752] mt-1 line-clamp-2 leading-relaxed">
                      {circle.description || 'Discuss topics, share resources, and study together for exams.'}
                    </p>
                  </div>
                </div>

                <div className="pt-4 border-t border-[#F1F1EC] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-md bg-[#F1F1EC] border border-[#E5E5DF] text-[#141413] font-semibold text-xs flex items-center justify-center">
                      {(circle.creatorName || 'S').charAt(0).toUpperCase()}
                    </div>
                    <span className="text-xs font-medium text-[#575752]">
                      {circle.memberCount || 1} {circle.memberCount === 1 ? 'Member' : 'Members'}
                    </span>
                  </div>
                  <div className="text-[#1D4ED8] font-semibold text-xs inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    Open Room <ArrowRight size={14} />
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="col-span-2 py-16 text-center flex flex-col items-center gap-3 border border-dashed border-[#D6D6CE] rounded-xl bg-white">
              <div className="w-12 h-12 bg-[#F1F1EC] text-[#8A8A83] rounded-lg flex items-center justify-center">
                <Users size={22} />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#141413]">No circles in your branch yet</h3>
                <p className="text-xs text-[#575752] max-w-xs mx-auto mt-1">Start a study circle and invite classmates from your branch.</p>
              </div>
              <Button 
                onClick={() => setIsCreateModalOpen(true)}
                className="mt-2 bg-[#141413] hover:bg-[#272725] text-white rounded-lg px-5 h-9 text-xs font-semibold cursor-pointer"
              >
                Start a Circle
              </Button>
            </div>
          )}
        </div>
      </main>

      {/* Create Modal */}
      <AnimatePresence>
        {isCreateModalOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setIsCreateModalOpen(false)}
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100]"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[92%] max-w-md bg-white rounded-2xl border border-[#E5E5DF] shadow-2xl z-[101] overflow-hidden p-6 sm:p-7"
            >
              <h2 className="text-lg font-bold text-[#141413] mb-5">Start Study Circle</h2>
              <form onSubmit={handleCreateCircle} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#575752] block">Circle Name</label>
                  <input 
                    required value={newCircleName} onChange={e => setNewCircleName(e.target.value)}
                    placeholder="e.g. Midterm Prep - Operating Systems"
                    className="w-full px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors text-xs font-medium"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#575752] block">Description</label>
                  <textarea 
                    value={newCircleDesc} onChange={e => setNewCircleDesc(e.target.value)}
                    placeholder="Topics, syllabus chapters, or exam prep focus..."
                    className="w-full p-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors text-xs font-medium h-24 resize-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#575752] block">Paper Subject (Optional)</label>
                    <input
                      value={newCircleSubject}
                      onChange={e => setNewCircleSubject(e.target.value)}
                      placeholder="e.g. Operating Systems"
                      className="w-full px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors text-xs font-medium"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#575752] block">Exam Date (Optional)</label>
                    <input
                      type="date"
                      value={newCircleExamDate}
                      onChange={e => setNewCircleExamDate(e.target.value)}
                      className="w-full px-3.5 h-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors text-xs font-medium"
                    />
                  </div>
                </div>
                <Button 
                  type="submit"
                  className="w-full h-10 bg-[#141413] hover:bg-[#272725] text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Create Study Circle
                </Button>
              </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
