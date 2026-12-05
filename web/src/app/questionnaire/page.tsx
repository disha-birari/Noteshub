"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { db } from '@/lib/firebase';
import { doc, setDoc } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronLeft,
  Cog,
  Cpu,
  FlaskConical,
  GraduationCap,
  Zap,
} from 'lucide-react';
import BookLoader from '@/components/BookLoader';
import BrandLogo from '@/components/BrandLogo';
import UniversitySelect from '@/components/UniversitySelect';
import { verifyRealUniversity } from '@/lib/universities';
import { toast } from 'sonner';

const BRANCHES = [
  { id: 'cse', title: 'Computer Science Engineering', subtitle: 'CSE, IT, Software Systems', code: 'CSE', Icon: Cpu },
  { id: 'civil', title: 'Civil Engineering', subtitle: 'Structural, Environmental, Geotech', code: 'CE', Icon: Building2 },
  { id: 'chemical', title: 'Chemical Engineering', subtitle: 'Bioprocess, Thermodynamics, Polymers', code: 'CHE', Icon: FlaskConical },
  { id: 'ee', title: 'Electrical Engineering', subtitle: 'Power, Electronics, Control Systems', code: 'EE', Icon: Zap },
  { id: 'me', title: 'Mechanical Engineering', subtitle: 'Thermal, CAD/CAM, Manufacturing', code: 'ME', Icon: Cog },
];

const SEMESTERS = [
  { id: '1', title: 'Semester 1', subtitle: 'Freshman Fall' },
  { id: '2', title: 'Semester 2', subtitle: 'Freshman Spring' },
  { id: '3', title: 'Semester 3', subtitle: 'Sophomore Fall' },
  { id: '4', title: 'Semester 4', subtitle: 'Sophomore Spring' },
  { id: '5', title: 'Semester 5', subtitle: 'Junior Fall' },
  { id: '6', title: 'Semester 6', subtitle: 'Junior Spring' },
  { id: '7', title: 'Semester 7', subtitle: 'Senior Fall' },
  { id: '8', title: 'Semester 8', subtitle: 'Senior Spring' },
];

const YEARS = [
  { id: '1', title: 'First Year', subtitle: 'Semesters 1 & 2', tag: 'YR 01' },
  { id: '2', title: 'Second Year', subtitle: 'Semesters 3 & 4', tag: 'YR 02' },
  { id: '3', title: 'Third Year', subtitle: 'Semesters 5 & 6', tag: 'YR 03' },
  { id: '4', title: 'Fourth Year', subtitle: 'Semesters 7 & 8', tag: 'YR 04' },
];

export default function QuestionnairePage() {
  const [step, setStep] = useState(1);
  const [branch, setBranch] = useState('');
  const [semester, setSemester] = useState('');
  const [year, setYear] = useState('');
  const [university, setUniversity] = useState('');
  const [loading, setLoading] = useState(false);
  const [showBookLoader, setShowBookLoader] = useState(false);

  const router = useRouter();
  const { user } = useAuth();

  const handleNext = () => {
    if (step === 1 && !branch) return;
    if (step === 2 && !year) return;
    if (step === 3 && (!semester || !university.trim())) return;

    if (step < 3) {
      setStep(step + 1);
    } else {
      void handleComplete();
    }
  };

  const handleBack = () => {
    if (step > 1) setStep(step - 1);
  };

  const handleComplete = async () => {
    if (!user) {
      router.push('/auth');
      return;
    }

    setLoading(true);
    try {
      let verifiedUniversity = university.trim();
      if (verifiedUniversity) {
        const check = await verifyRealUniversity(verifiedUniversity);
        if (!check.valid) {
          toast.error(check.message || 'Please select a valid university from the list.');
          setLoading(false);
          return;
        }
        verifiedUniversity = check.canonicalName || verifiedUniversity;
      }

      await setDoc(
        doc(db, 'users', user.uid),
        {
          branch,
          semester,
          year,
          ...(verifiedUniversity ? { university: verifiedUniversity } : {}),
          onboardingCompleted: true,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      setShowBookLoader(true);
      setTimeout(() => {
        router.push('/dashboard');
      }, 2200);
    } catch (error) {
      console.error('Error saving questionnaire data:', error);
      toast.error('Failed to save data. Please check your Firestore security rules.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F6F3] flex flex-col">
      <header className="w-full sticky top-0 z-40 bg-[#FBFBF9]/90 backdrop-blur-md border-b border-[#E5E5DF]">
        <div className="max-w-5xl mx-auto px-6 h-16 flex justify-between items-center">
          <BrandLogo size="md" />

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-1.5">
              {[1, 2, 3].map((s) => (
                <div key={s} className="flex items-center gap-1.5">
                  <div
                    className={`w-7 h-7 rounded-md flex items-center justify-center text-xs font-mono font-semibold transition-colors ${
                      step > s
                        ? 'bg-[#1D4ED8] text-white'
                        : step === s
                        ? 'bg-[#141413] text-white'
                        : 'bg-[#F1F1EC] text-[#8A8A83] border border-[#E5E5DF]'
                    }`}
                  >
                    {step > s ? <Check size={13} /> : `0${s}`}
                  </div>
                  {s < 3 && (
                    <div className={`w-6 h-px ${step > s ? 'bg-[#1D4ED8]' : 'bg-[#E5E5DF]'}`} />
                  )}
                </div>
              ))}
            </div>
            <span className="text-xs font-mono text-[#575752]">Step {step} of 3</span>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {showBookLoader && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-[#F6F6F3] flex items-center justify-center"
          >
            <BookLoader />
          </motion.div>
        )}
      </AnimatePresence>

      <main className="flex-1 w-full flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="bg-white rounded-2xl border border-[#E5E5DF] shadow-[0_1px_2px_rgba(20,20,19,0.04)] p-7 sm:p-10 flex flex-col gap-7"
          >
            {step === 1 && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
                    01 / Discipline
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
                    Select your engineering branch
                  </h1>
                  <p className="text-sm text-[#575752]">
                    Personalizes your curriculum subjects, study materials, and branch circles.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {BRANCHES.map((b) => {
                    const selected = branch === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBranch(b.id)}
                        className={`w-full p-4 rounded-xl border text-left transition-all flex items-center gap-4 cursor-pointer ${
                          selected
                            ? 'border-[#1D4ED8] bg-[#EEF2FF]/60'
                            : 'border-[#E5E5DF] bg-white hover:bg-[#FBFBF9]'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${
                            selected
                              ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                              : 'bg-[#F1F1EC] text-[#575752] border-[#E5E5DF]'
                          }`}
                        >
                          <b.Icon size={18} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-sm text-[#141413]">{b.title}</h3>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F1F1EC] text-[#575752]">
                              {b.code}
                            </span>
                          </div>
                          <p className="text-xs text-[#575752] mt-0.5">{b.subtitle}</p>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            selected ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white' : 'border-[#D6D6CE]'
                          }`}
                        >
                          {selected && <Check size={12} />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
                    02 / Academic Standing
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
                    Select your academic year
                  </h1>
                  <p className="text-sm text-[#575752]">
                    Aligns your progress dashboard with your current degree year.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {YEARS.map((y) => {
                    const selected = year === y.id;
                    return (
                      <button
                        key={y.id}
                        type="button"
                        onClick={() => setYear(y.id)}
                        className={`p-5 rounded-xl border text-left transition-all flex items-center justify-between gap-4 cursor-pointer ${
                          selected
                            ? 'bg-[#141413] border-[#141413] text-white'
                            : 'border-[#E5E5DF] bg-white hover:bg-[#FBFBF9] text-[#141413]'
                        }`}
                      >
                        <div className="space-y-1">
                          <span
                            className={`text-[11px] font-mono ${
                              selected ? 'text-[#93C5FD]' : 'text-[#8A8A83]'
                            }`}
                          >
                            {y.tag}
                          </span>
                          <h3 className="font-bold text-base">{y.title}</h3>
                          <p className={`text-xs ${selected ? 'text-[#A1A1AA]' : 'text-[#575752]'}`}>
                            {y.subtitle}
                          </p>
                        </div>
                        <GraduationCap
                          size={20}
                          className={selected ? 'text-[#93C5FD]' : 'text-[#8A8A83]'}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
                    03 / Active Term
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#141413] tracking-tight">
                    Select your current semester
                  </h1>
                  <p className="text-sm text-[#575752]">
                    Populates your syllabus tracker with matching subjects and shared notes.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {SEMESTERS.map((s) => {
                    const selected = semester === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSemester(s.id)}
                        className={`p-4 rounded-xl border text-left transition-all cursor-pointer space-y-2 ${
                          selected
                            ? 'bg-[#141413] border-[#141413] text-white'
                            : 'border-[#E5E5DF] bg-white hover:bg-[#FBFBF9] text-[#141413]'
                        }`}
                      >
                        <span
                          className={`text-xs font-mono block ${
                            selected ? 'text-[#93C5FD]' : 'text-[#8A8A83]'
                          }`}
                        >
                          SEM 0{s.id}
                        </span>
                        <h3 className="font-bold text-sm">{s.title}</h3>
                        <p className={`text-[11px] ${selected ? 'text-[#A1A1AA]' : 'text-[#575752]'}`}>
                          {s.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 space-y-1.5">
                  <label className="text-xs font-semibold text-[#141413] block">
                    University / Campus <span className="text-[#BE123C]">*</span>
                  </label>
                  <UniversitySelect
                    value={university}
                    onChange={setUniversity}
                    placeholder="Search or select your university..."
                  />
                </div>
              </div>
            )}

            <div className="pt-5 border-t border-[#E5E5DF] flex items-center justify-between">
              <button
                type="button"
                onClick={handleBack}
                disabled={step === 1}
                className="h-10 px-4 rounded-lg text-xs font-semibold border border-[#E5E5DF] bg-white text-[#141413] hover:bg-[#F1F1EC] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ChevronLeft size={15} /> Back
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={
                  loading ||
                  (step === 1 && !branch) ||
                  (step === 2 && !year) ||
                  (step === 3 && (!semester || !university.trim()))
                }
                className="h-10 px-6 rounded-lg text-xs font-semibold text-white bg-[#141413] hover:bg-[#272725] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer"
              >
                {loading ? 'Preparing Workspace...' : step === 3 ? 'Complete Setup' : 'Continue'}
                {!loading && <ArrowRight size={15} />}
              </button>
            </div>
          </motion.div>
        </div>
      </main>
    </div>
  );
}
