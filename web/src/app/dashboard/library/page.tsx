"use client";

import { useState, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { db } from '@/lib/firebase';
import { doc, getDoc, collection, query, where, onSnapshot, deleteDoc } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Loader2, 
  Plus, 
  TrendingUp, 
  FileText, 
  ExternalLink, 
  Trash2, 
  Folder, 
  Bookmark,
  Target, 
  Calendar, 
  Award,
  ChevronRight
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import UploadNoteModal from '@/components/UploadNoteModal';
import Sidebar from '@/components/Sidebar';
import { toggleBookmark } from '@/lib/engagement';
import { useMounted } from '@/hooks/useMounted';

interface LibraryUserData {
  branch?: string;
  semester?: string;
}

interface LibraryNote {
  id: string;
  title?: string;
  subject?: string;
  branch?: string;
  semester?: string;
  url?: string;
  bookmarkedAt?: { seconds?: number } | string;
}

export default function LibraryPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  // Core Page States
  const [userData, setUserData] = useState<LibraryUserData | null>(null);
  const [myNotes, setMyNotes] = useState<LibraryNote[]>([]);
  const [allNotes, setAllNotes] = useState<LibraryNote[]>([]);
  const [savedNotes, setSavedNotes] = useState<LibraryNote[]>([]);
  const [semesterFilter, setSemesterFilter] = useState<string>('all');
  
  // Tabs and Loaders
  const [activeSubTab, setActiveSubTab] = useState<'uploaded' | 'browse' | 'saved'>('uploaded');
  const [loadingUploaded, setLoadingUploaded] = useState(true);
  const [loadingAll, setLoadingAll] = useState(true);
  const [loadingSaved, setLoadingSaved] = useState(true);
  
  const mounted = useMounted();
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);

  // Mock Study Stats
  const studyStats = [
    { label: 'Courses Completed', value: 4, total: 6, icon: Award, color: 'bg-green-500' },
    { label: 'Weekly Study Goal', value: 12, total: 20, icon: Target, color: 'bg-blue-500' },
  ];

  const upcomingExams = [
    { subject: 'Data Structures', date: 'May 15', daysLeft: 20 },
    { subject: 'Engineering Maths', date: 'May 18', daysLeft: 23 },
  ];

  useEffect(() => {
    if (mounted && !loading && !user) {
      router.push('/auth');
    }
  }, [mounted, loading, user, router]);

  useEffect(() => {
    if (!user || !mounted) return;

    // Fetch user profile metadata
    const fetchUserData = async () => {
      const userDoc = await getDoc(doc(db, 'users', user.uid));
      if (userDoc.exists()) {
        setUserData(userDoc.data() as LibraryUserData);
      }
    };
    fetchUserData();

    // Ingest student's uploaded notes
    const uploadedQuery = query(
      collection(db, 'notes'),
      where('uploadedBy', '==', user.uid)
    );
    const unsubscribeUploaded = onSnapshot(uploadedQuery, (snapshot) => {
      const notes = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<LibraryNote, 'id'>) }));
      setMyNotes(notes);
      setLoadingUploaded(false);
    }, (err) => {
      console.error("Error loading uploaded notes:", err);
      setLoadingUploaded(false);
    });

    // Ingest all shared & semester-wise notes across cloud library
    const allQuery = collection(db, 'notes');
    const unsubscribeAll = onSnapshot(allQuery, (snapshot) => {
      const notes = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<LibraryNote, 'id'>) }));
      setAllNotes(notes);
      setLoadingAll(false);
    }, (err) => {
      console.error("Error loading all notes:", err);
      setLoadingAll(false);
    });

    // Ingest student's bookmarked saved notes
    const savedQuery = collection(db, 'users', user.uid, 'bookmarks');
    const unsubscribeSaved = onSnapshot(savedQuery, (snapshot) => {
      const notes = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...(docSnap.data() as Omit<LibraryNote, 'id'>) }));
      setSavedNotes(notes);
      setLoadingSaved(false);
    }, (err) => {
      console.error("Error loading saved bookmarks:", err);
      setLoadingSaved(false);
    });

    return () => {
      unsubscribeUploaded();
      unsubscribeAll();
      unsubscribeSaved();
    };
  }, [user, mounted]);

  const handleDelete = async (noteId: string) => {
    if (window.confirm('Are you sure you want to delete this note from the library? This will delete the raw file permanently.')) {
      try {
        await deleteDoc(doc(db, 'notes', noteId));
      } catch (error) {
        console.error('Error deleting note:', error);
      }
    }
  };

  const handleRemoveBookmark = async (noteId: string) => {
    if (user && window.confirm('Remove this note from your Saved Bookmarks?')) {
      try {
        await toggleBookmark(user.uid, noteId, {});
      } catch (error) {
        console.error('Error removing bookmark:', error);
      }
    }
  };

  // Smart Deck Active-Recall Time Parser
  const getRecallAlert = (bookmarkedAt: LibraryNote['bookmarkedAt']) => {
    if (!bookmarkedAt) return null;
    
    // Parse firebase timestamp or string safely
    const date = typeof bookmarkedAt === 'object' && bookmarkedAt.seconds
      ? new Date(bookmarkedAt.seconds * 1000)
      : new Date(bookmarkedAt as string);
    const diffTime = Math.abs(new Date().getTime() - date.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays >= 7) {
      return {
        text: `🧠 Active Recall Alert! Bookmarked ${diffDays} days ago. Time to test your long-term retention!`,
        color: 'bg-rose-50 border-rose-100 hover:bg-rose-100/30 text-rose-700 font-bold tracking-tight text-[11px] py-2 px-3 border rounded-xl flex items-center justify-between gap-2 shadow-sm animate-pulse cursor-pointer'
      };
    } else if (diffDays >= 3) {
      return {
        text: `⏰ You bookmarked this ${diffDays} days ago. Tap to take a quick 2-minute revision quiz!`,
        color: 'bg-amber-50 border-amber-100 hover:bg-amber-100/30 text-amber-700 font-bold tracking-tight text-[11px] py-2 px-3 border rounded-xl flex items-center justify-between gap-2 shadow-sm cursor-pointer'
      };
    }
    return {
      text: `✨ Smart recall queue scheduled. Next practice prompt activates in ${3 - diffDays > 0 ? 3 - diffDays : 1} days.`,
      color: 'bg-indigo-50/50 border-indigo-50 text-indigo-600 font-bold text-[10px] py-1.5 px-3 border rounded-xl w-fit'
    };
  };

  if (!mounted || loading || !user) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      <Sidebar />

      {/* Main Content */}
      <main className="flex-1 lg:ml-64 p-4 pt-16 lg:pt-10 lg:p-10 max-w-5xl mx-auto h-screen overflow-y-auto">
        
        {/* Header */}
        <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 lg:mb-10">
          <div>
            <h1 className="text-3xl font-black text-[#1E293B]">My Library</h1>
            <p className="text-[#64748B] font-medium mt-1">Manage uploaded course files and smart study bookmarks</p>
          </div>
          <Button 
            onClick={() => setIsUploadModalOpen(true)}
            className="bg-[#1E293B] text-white rounded-xl px-6 h-12 font-bold flex items-center gap-2 hover:bg-black shadow-lg transition-all cursor-pointer"
          >
            <Plus size={20} />
            Upload Note
          </Button>
        </header>

        {/* Study Progress Section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-10">
          <div className="lg:col-span-2 bg-white p-6 lg:p-8 rounded-3xl border border-[#F1F5F9] shadow-sm">
            <h2 className="text-sm font-black uppercase text-slate-400 tracking-widest mb-6 flex items-center gap-2">
              <TrendingUp size={16} className="text-blue-500" />
              Study Progress
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 lg:gap-8">
              {studyStats.map((stat) => (
                <div key={stat.label}>
                  <div className="flex justify-between mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">{stat.label}</span>
                    <span className="text-xs font-black text-slate-900">{stat.value}/{stat.total}</span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <motion.div 
                      initial={{ width: 0 }}
                      animate={{ width: `${(stat.value / stat.total) * 100}%` }}
                      className={`h-full ${stat.color} rounded-full`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#1E293B] p-6 lg:p-8 rounded-3xl shadow-xl text-white relative overflow-hidden flex flex-col justify-center">
            <div className="absolute -right-4 -top-4 w-24 h-24 bg-white/10 rounded-full blur-2xl" />
            <h2 className="text-xs font-black uppercase text-white/55 tracking-widest mb-6 flex items-center gap-2">
              <Calendar size={16} className="text-blue-400" />
              Exam Timeline
            </h2>
            <div className="space-y-3">
              {upcomingExams.map((exam) => (
                <div key={exam.subject} className="flex justify-between items-center bg-white/5 p-3 rounded-xl border border-white/5">
                  <div>
                    <p className="text-[10px] font-bold text-white/50 uppercase">{exam.date}</p>
                    <p className="font-bold text-xs">{exam.subject}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-black leading-none">{exam.daysLeft}</p>
                    <p className="text-[8px] font-black text-white/30 uppercase tracking-widest mt-0.5">Days</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Tab Selection panel */}
        <div className="flex gap-6 overflow-x-auto border-b border-slate-200 mb-6 shrink-0">
          <button
            onClick={() => setActiveSubTab('uploaded')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'uploaded' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            📂 Uploaded Library ({myNotes.length})
            {activeSubTab === 'uploaded' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('browse')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'browse' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            🌐 All Semester Notes ({allNotes.length})
            {activeSubTab === 'browse' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
          <button
            onClick={() => setActiveSubTab('saved')}
            className={`pb-3.5 text-xs font-black uppercase tracking-widest relative cursor-pointer transition-all whitespace-nowrap ${
              activeSubTab === 'saved' ? 'text-indigo-600' : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            🔖 Saved Bookmarks & Smart Recall ({savedNotes.length})
            {activeSubTab === 'saved' && (
              <motion.div layoutId="sub-tab-underline" className="absolute bottom-0 inset-x-0 h-0.5 bg-indigo-600" />
            )}
          </button>
        </div>

        {/* Dynamic Lists Display */}
        <div className="pb-16">
          <AnimatePresence mode="wait">
            
            {/* TAB 1: UPLOADED NOTES */}
            {activeSubTab === 'uploaded' && (
              <motion.div
                key="uploaded-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="space-y-4"
              >
                {loadingUploaded ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="animate-spin text-slate-300" size={32} />
                  </div>
                ) : myNotes.length > 0 ? (
                  myNotes.map((note) => (
                    <motion.div
                      layout
                      key={note.id}
                      className="bg-white p-4 lg:p-6 rounded-2xl border border-[#F1F5F9] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 group hover:border-indigo-300 hover:shadow-md transition-all"
                    >
                      <div className="flex items-center gap-5">
                        <div className="w-14 h-14 bg-slate-50 text-slate-400 rounded-2xl flex items-center justify-center group-hover:bg-indigo-50 group-hover:text-indigo-600 transition-all shadow-inner border border-slate-100">
                          <FileText size={24} />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-[#1E293B] group-hover:text-indigo-600 transition-colors">{note.title}</h3>
                          <div className="flex items-center gap-3 mt-1 text-[10px] font-bold text-[#94A3B8] uppercase tracking-wider">
                            <span>{note.subject}</span>
                            <span className="w-1 h-1 bg-slate-300 rounded-full" />
                            <span>Sem {note.semester}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button 
                          onClick={() => window.open(note.url, '_blank')}
                          className="p-3 bg-slate-50 text-slate-600 rounded-xl hover:bg-indigo-50 hover:text-indigo-600 transition-all border border-slate-100 cursor-pointer shadow-sm"
                          title="Open Note Resource"
                        >
                          <ExternalLink size={18} />
                        </button>
                        <button 
                          onClick={() => handleDelete(note.id)}
                          className="p-3 bg-slate-50 text-slate-600 rounded-xl hover:bg-rose-50 hover:text-rose-600 transition-all border border-slate-100 cursor-pointer shadow-sm"
                          title="Delete Note"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </motion.div>
                  ))
                ) : (
                  <div className="py-20 text-center flex flex-col items-center gap-4 border-2 border-dashed border-slate-200 rounded-3xl bg-white shadow-sm">
                    <div className="w-16 h-16 bg-slate-50 text-slate-300 rounded-full flex items-center justify-center">
                      <Folder size={32} />
                    </div>
                    <div>
                      <p className="text-slate-500 font-bold">No notes uploaded yet.</p>
                      <p className="text-xs text-slate-400 font-medium mt-1">Upload your syllabus or study files to begin AI processing.</p>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* TAB 2: ALL SEMESTER NOTES */}
            {activeSubTab === 'browse' && (
              <motion.div
                key="browse-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="space-y-4"
              >
                <div className="flex flex-wrap gap-1.5">
                  {['all', '1', '2', '3', '4', '5', '6', '7', '8'].map((sem) => (
                    <button
                      key={sem}
                      onClick={() => setSemesterFilter(sem)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                        semesterFilter === sem
                          ? 'bg-[#1E293B] text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {sem === 'all' ? 'All Semesters' : `Sem ${sem}`}
                    </button>
                  ))}
                </div>

                {loadingAll ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="animate-spin text-slate-300" size={32} />
                  </div>
                ) : allNotes.filter(n => semesterFilter === 'all' || n.semester?.toString() === semesterFilter).length > 0 ? (
                  allNotes
                    .filter(n => semesterFilter === 'all' || n.semester?.toString() === semesterFilter)
                    .map((note) => (
                      <div
                        key={note.id}
                        className="bg-white p-4 lg:p-6 rounded-2xl border border-[#F1F5F9] shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-indigo-300 transition-all"
                      >
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="w-12 h-12 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center shrink-0">
                            <FileText size={22} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-[#1E293B] truncate">{note.title}</h3>
                            <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] font-bold text-[#94A3B8] uppercase tracking-wider">
                              <span>{note.branch?.toUpperCase() || 'ALL'}</span>
                              <span className="w-1 h-1 bg-slate-300 rounded-full" />
                              <span>Sem {note.semester || '1'}</span>
                              <span className="w-1 h-1 bg-slate-300 rounded-full" />
                              <span>{note.subject || 'General'}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => router.push(`/dashboard/ai-tools/workspace?noteId=${note.id}`)}
                            className="h-10 px-3.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-xl text-xs font-bold cursor-pointer"
                          >
                            AI Study
                          </button>
                          <button
                            onClick={() => window.open(note.url, '_blank')}
                            className="h-10 px-4 bg-[#1E293B] hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <ExternalLink size={14} /> Open
                          </button>
                        </div>
                      </div>
                    ))
                ) : (
                  <div className="py-16 text-center border-2 border-dashed border-slate-200 rounded-3xl bg-white text-slate-400 text-sm font-bold">
                    No notes found for this semester yet.
                  </div>
                )}
              </motion.div>
            )}

            {/* TAB 3: SAVED BOOKMARKS WITH ACTIVE RECALL */}
            {activeSubTab === 'saved' && (
              <motion.div
                key="saved-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="space-y-4"
              >
                {loadingSaved ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="animate-spin text-slate-300" size={32} />
                  </div>
                ) : savedNotes.length > 0 ? (
                  savedNotes.map((note) => {
                    const alertData = getRecallAlert(note.bookmarkedAt);
                    const isTimeAlert = alertData && !alertData.color.includes('indigo');
                    return (
                      <motion.div
                        layout
                        key={note.id}
                        className="bg-white p-5 lg:p-6 rounded-2xl border border-[#F1F5F9] shadow-sm flex flex-col gap-4 group hover:border-violet-300 hover:shadow-md transition-all text-left"
                      >
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="flex items-center gap-5">
                            <div className="w-14 h-14 bg-violet-50 text-violet-500 rounded-2xl flex items-center justify-center border border-violet-100 shrink-0">
                              <Bookmark size={24} fill="currentColor" />
                            </div>
                            <div>
                              <h3 className="text-base font-bold text-[#1E293B] group-hover:text-violet-600 transition-colors">{note.title}</h3>
                              <div className="flex items-center gap-3 mt-1 text-[10px] font-bold text-[#94A3B8] uppercase tracking-wider">
                                <span>{note.subject || 'General'}</span>
                                {note.semester && (
                                  <>
                                    <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                    <span>Sem {note.semester}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-center">
                            <button 
                              onClick={() => window.open(note.url, '_blank')}
                              className="h-10 px-4 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                            >
                              <ExternalLink size={14} /> View Note
                            </button>
                            <button 
                              onClick={() => handleRemoveBookmark(note.id)}
                              className="p-2.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-all cursor-pointer"
                              title="Remove Bookmark"
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </div>

                        {/* RENDER SMART DECK ACTIVE RECALL NOTIFICATIONS */}
                        {alertData && (
                          <div className="pt-2 border-t border-slate-50 flex items-center">
                            {isTimeAlert ? (
                              <div 
                                onClick={() => router.push(`/dashboard/ai-tools/workspace?tab=quiz&noteId=${note.id}`)}
                                className={alertData.color}
                              >
                                <span>{alertData.text}</span>
                                <span className="flex items-center gap-0.5 bg-white/40 px-2 py-1 rounded-lg uppercase text-[8px] font-black tracking-widest shrink-0">
                                  Take Quiz <ChevronRight size={10} />
                                </span>
                              </div>
                            ) : (
                              <div className={alertData.color}>
                                {alertData.text}
                              </div>
                            )}
                          </div>
                        )}
                      </motion.div>
                    );
                  })
                ) : (
                  <div className="py-20 text-center flex flex-col items-center gap-4 border-2 border-dashed border-slate-200 rounded-3xl bg-white shadow-sm">
                    <div className="w-16 h-16 bg-slate-50 text-slate-300 rounded-full flex items-center justify-center">
                      <Bookmark size={32} />
                    </div>
                    <div>
                      <p className="text-slate-500 font-bold">No saved notes yet.</p>
                      <p className="text-xs text-slate-400 font-medium mt-1">Bookmark uploaded files from For You or study center to add them here.</p>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

          </AnimatePresence>
        </div>

      </main>

      <UploadNoteModal 
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        user={user}
        userData={userData}
        onUploadSuccess={() => {}}
      />
    </div>
  );
}
