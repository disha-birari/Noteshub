"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import Sidebar from '@/components/Sidebar';
import { db } from '@/lib/firebase';
import { confirmAction } from '@/components/ConfirmDialogProvider';
import { toast } from 'sonner';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { cacheUserProfile, resetCurriculumProgress } from '@/lib/curriculumData';
import { Settings, Save, RotateCcw, Check, Loader2, User } from 'lucide-react';
import UniversitySelect from '@/components/UniversitySelect';
import { verifyRealUniversity } from '@/lib/universities';

const BRANCH_OPTIONS = [
  { id: 'cse', label: 'Computer Science Engineering (CSE)' },
  { id: 'ee', label: 'Electrical Engineering (EE)' },
  { id: 'me', label: 'Mechanical Engineering (ME)' },
  { id: 'civil', label: 'Civil Engineering' },
  { id: 'chemical', label: 'Chemical Engineering' },
];

export default function SettingsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [branch, setBranch] = useState('cse');
  const [year, setYear] = useState('1');
  const [semester, setSemester] = useState('1');
  const [university, setUniversity] = useState('');
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!loading && !user) {
      router.push('/auth');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const b = data.branch || 'cse';
          const y = data.year?.toString() || '1';
          const s = data.semester?.toString() || '1';
          const u = data.university || '';
          setBranch(b);
          setYear(y);
          setSemester(s);
          setUniversity(u);
          cacheUserProfile(user.uid, b, s);
        }
        setLoadingProfile(false);
      },
      (err) => {
        console.error('Error listening to user settings:', err);
        setLoadingProfile(false);
      }
    );
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setSaving(true);
    setSavedMessage('');
    setErrorMessage('');
    try {
      let cleanUniversity = university.trim();
      if (cleanUniversity) {
        const univCheck = await verifyRealUniversity(cleanUniversity);
        if (!univCheck.valid) {
          setErrorMessage(
            univCheck.message || 'Please select a verified existing university from the dropdown.'
          );
          setSaving(false);
          return;
        }
        cleanUniversity = univCheck.canonicalName || cleanUniversity;
        setUniversity(cleanUniversity);
      }

      await setDoc(
        doc(db, 'users', user.uid),
        {
          branch,
          year,
          semester,
          ...(cleanUniversity ? { university: cleanUniversity } : {}),
          onboardingCompleted: true,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      cacheUserProfile(user.uid, branch, semester);
      setSavedMessage('Academic profile updated successfully.');
    } catch (err) {
      console.error('Failed to save settings:', err);
      setErrorMessage('Could not update profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetProgress = async () => {
    if (!user) return;
    const ok = await confirmAction({
      title: 'Reset Curriculum Progress?',
      description: 'Reset all curriculum confidence meters for your current semester?',
      confirmLabel: 'Reset Progress',
      destructive: true,
    });
    if (ok) {
      await resetCurriculumProgress(user.uid, branch, semester);
      setSavedMessage('Curriculum progress reset for current semester.');
      toast.success('Curriculum progress reset for current semester.');
    }
  };

  if (loading || !user || loadingProfile) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#1E293B]" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex">
      <Sidebar />
      <main className="flex-1 lg:ml-64 p-5 pt-20 lg:pt-8 lg:p-10 max-w-3xl mx-auto w-full flex flex-col gap-6">
        <header className="pb-5 border-b border-[#E5E5DF]">
          <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
            Preferences
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight flex items-center gap-2.5 mt-0.5">
            <Settings size={22} className="text-[#1D4ED8]" />
            Account &amp; Curriculum Settings
          </h1>
          <p className="text-sm text-[#575752] mt-0.5">
            Manage your academic specialization, semester, verified university, and tracker settings.
          </p>
        </header>

        <section className="bg-white rounded-xl border border-[#E5E5DF] p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <User size={20} />
          </div>
          <div className="min-w-0">
            <h2 className="font-semibold text-sm text-[#141413] truncate">
              {user.displayName || 'Student'}
            </h2>
            <p className="text-xs text-[#575752] truncate">{user.email}</p>
          </div>
        </section>

        <form
          onSubmit={handleSave}
          className="bg-white rounded-xl border border-[#E5E5DF] p-6 space-y-5"
        >
          <div className="space-y-2">
            <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
              Engineering Branch
            </label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 font-semibold text-sm"
            >
              {BRANCH_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                Academic Year
              </label>
              <select
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 font-semibold text-sm"
              >
                {['1', '2', '3', '4'].map((y) => (
                  <option key={y} value={y}>
                    Year {y}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
                Current Semester
              </label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 font-semibold text-sm"
              >
                {['1', '2', '3', '4', '5', '6', '7', '8'].map((s) => (
                  <option key={s} value={s}>
                    Semester {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-black text-slate-500 uppercase tracking-wider block">
              University / Institution (Real Existing Registry)
            </label>
            <UniversitySelect
              value={university}
              onChange={setUniversity}
              placeholder="Search your real university (e.g. Savitribai Phule Pune University, IIT Bombay)..."
            />
          </div>

          {savedMessage && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <Check size={16} />
              {savedMessage}
            </div>
          )}

          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-xl text-xs font-bold">
              {errorMessage}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 h-12 bg-[#1E293B] hover:bg-black text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>

            <button
              type="button"
              onClick={handleResetProgress}
              className="h-12 px-5 border border-rose-200 text-rose-600 hover:bg-rose-50 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RotateCcw size={16} />
              Reset Progress
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
