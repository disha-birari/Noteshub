"use client";

import React from 'react';
import { motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarCheck,
  Check,
  FileSearch,
  Layers,
  Mic,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import BrandLogo from '@/components/BrandLogo';

export default function LandingPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  return (
    <div className="min-h-screen bg-[#F6F6F3] text-[#141413] antialiased overflow-x-hidden">
      {/* Top Navigation */}
      <nav className="sticky top-0 z-50 w-full bg-[#F6F6F3]/90 backdrop-blur-md border-b border-[#E5E5DF]">
        <div className="max-w-6xl mx-auto h-16 px-6 flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.push('/')}
            className="cursor-pointer"
          >
            <BrandLogo size="md" />
          </button>

          <div className="hidden md:flex items-center gap-8">
            <button
              type="button"
              onClick={() => router.push(user ? '/dashboard/library?tab=browse' : '/auth')}
              className="text-[13px] font-medium text-[#575752] hover:text-[#141413] transition-colors cursor-pointer"
            >
              Notes Library
            </button>
            <button
              type="button"
              onClick={() => router.push(user ? '/dashboard/ai-tools' : '/auth')}
              className="text-[13px] font-medium text-[#575752] hover:text-[#141413] transition-colors cursor-pointer"
            >
              AI Study Center
            </button>
            <button
              type="button"
              onClick={() => router.push(user ? '/dashboard/voice' : '/auth')}
              className="text-[13px] font-medium text-[#575752] hover:text-[#141413] transition-colors cursor-pointer"
            >
              Voice Assistant
            </button>
            <button
              type="button"
              onClick={() => router.push(user ? '/dashboard/circles' : '/auth')}
              className="text-[13px] font-medium text-[#575752] hover:text-[#141413] transition-colors cursor-pointer"
            >
              Study Circles
            </button>
          </div>

          <div className="flex items-center gap-3">
            {loading ? (
              <div className="w-5 h-5 border-2 border-[#141413] border-t-transparent rounded-full animate-spin" />
            ) : user ? (
              <Button
                className="bg-[#141413] text-white text-[13px] font-semibold h-9 px-4 rounded-lg hover:bg-[#272725] cursor-pointer"
                onClick={() => router.push('/dashboard')}
              >
                Open Workspace <ArrowRight size={14} className="ml-1.5" />
              </Button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => router.push('/auth')}
                  className="hidden sm:inline-flex text-[13px] font-semibold text-[#575752] hover:text-[#141413] px-3 py-1.5 cursor-pointer"
                >
                  Sign in
                </button>
                <Button
                  className="bg-[#141413] text-white text-[13px] font-semibold h-9 px-4 rounded-lg hover:bg-[#272725] cursor-pointer"
                  onClick={() => router.push('/signup')}
                >
                  Get Started
                </Button>
              </>
            )}
          </div>
        </div>
      </nav>

      <main className="max-w-6xl mx-auto px-6">
        {/* Editorial Hero */}
        <section className="py-14 md:py-24 grid lg:grid-cols-12 gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-6 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-[#E5E5DF] text-xs font-medium text-[#575752]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8]" />
              Built for engineering semesters, verified universities &amp; AI prep
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-[-0.03em] leading-[1.06] text-[#141413]">
              Academic notes,{' '}
              <span className="font-editorial italic font-normal text-[#1D4ED8]">
                structured
              </span>{' '}
              for deep exam mastery.
            </h1>

            <p className="text-base sm:text-[17px] text-[#575752] leading-relaxed max-w-xl">
              Organize semester notes without duplicate clutter, convert recorded lectures into vector-indexed summaries and deadlines, and test yourself inside a grounded AI workspace.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                className="h-11 px-6 bg-[#141413] text-white text-sm font-semibold rounded-lg hover:bg-[#272725] cursor-pointer"
                onClick={() => router.push(user ? '/dashboard' : '/signup')}
              >
                {user ? 'Open Dashboard' : 'Start Studying Free'}
                <ArrowRight size={15} className="ml-2" />
              </Button>
              <Button
                variant="outline"
                className="h-11 px-5 bg-white text-[#141413] text-sm font-semibold rounded-lg border border-[#E5E5DF] hover:bg-[#F1F1EC] cursor-pointer"
                onClick={() =>
                  document.getElementById('architecture-grid')?.scrollIntoView({ behavior: 'smooth' })
                }
              >
                Explore Platform
              </Button>
            </div>

            <div className="pt-4 border-t border-[#E5E5DF] grid grid-cols-3 gap-4 max-w-md">
              <div>
                <p className="text-lg font-bold text-[#141413] tabular-nums">5 Branches</p>
                <p className="text-xs text-[#8A8A83]">Semesters 1–8 mapped</p>
              </div>
              <div>
                <p className="text-lg font-bold text-[#141413] tabular-nums">4-Layer</p>
                <p className="text-xs text-[#8A8A83]">OCR &amp; dHash dedupe</p>
              </div>
              <div>
                <p className="text-lg font-bold text-[#141413] tabular-nums">Whisper + RAG</p>
                <p className="text-xs text-[#8A8A83]">Grounded AI tools</p>
              </div>
            </div>
          </motion.div>

          {/* Realistic Product Preview Frame */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="lg:col-span-6"
          >
            <div className="bg-white border border-[#E5E5DF] rounded-2xl shadow-[0_16px_40px_-16px_rgba(20,20,19,0.1)] overflow-hidden">
              {/* Window Top Chrome */}
              <div className="px-4 py-3 bg-[#FBFBF9] border-b border-[#E5E5DF] flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#E5E5DF]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#E5E5DF]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#E5E5DF]" />
                </div>
                <div className="px-3 py-1 rounded-md bg-white border border-[#E5E5DF] text-[11px] font-mono text-[#8A8A83] flex items-center gap-1.5">
                  <Search size={11} />
                  Binary Search Trees · Semester 3
                </div>
                <span className="text-[11px] font-mono text-[#15803D] bg-[#ECFDF5] border border-[#BBF7D0] px-2 py-0.5 rounded">
                  Verified
                </span>
              </div>

              {/* Preview Body */}
              <div className="p-5 space-y-4">
                <div className="p-4 rounded-xl bg-[#F6F6F3] border border-[#E5E5DF] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-medium text-[#1D4ED8] bg-[#EEF2FF] border border-[#C7D2FE] px-2 py-0.5 rounded">
                      Structured AI Overview
                    </span>
                    <span className="text-[11px] text-[#8A8A83] font-mono">O(log n) avg</span>
                  </div>
                  <p className="text-sm font-semibold text-[#141413]">
                    Red-Black Trees &amp; Amortized Balancing
                  </p>
                  <p className="text-xs text-[#575752] leading-relaxed">
                    Guarantees worst-case O(log n) search, insertion, and deletion using color invariants and at most 2 rotations per insert.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-white border border-[#E5E5DF] space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
                      <Mic size={14} className="text-[#1D4ED8]" />
                      Whisper ASR + ReAct
                    </div>
                    <p className="text-xs text-[#575752]">
                      &ldquo;Assignment 3 due Dec 10&rdquo; synced automatically to Study Planner.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white border border-[#E5E5DF] space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
                      <ShieldCheck size={14} className="text-[#15803D]" />
                      Private Storage Guard
                    </div>
                    <p className="text-xs text-[#575752]">
                      Pending uploads stay private with 300s Firebase-verified signed URLs.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Supported Curricula */}
        <section className="py-8 border-y border-[#E5E5DF] flex flex-wrap items-center justify-between gap-4">
          <span className="text-xs font-mono uppercase tracking-wider text-[#8A8A83]">
            Structured Engineering Curricula
          </span>
          <div className="flex flex-wrap items-center gap-6 text-xs font-mono font-semibold text-[#575752]">
            <span>CSE / IT</span>
            <span>ELECTRICAL (EE)</span>
            <span>MECHANICAL (ME)</span>
            <span>CIVIL</span>
            <span>CHEMICAL</span>
          </div>
        </section>

        {/* Architecture & Features Grid */}
        <section id="architecture-grid" className="py-16 md:py-24 space-y-10">
          <div className="max-w-2xl space-y-2">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Core Capabilities
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#141413]">
              Designed like a serious study instrument.
            </h2>
            <p className="text-sm sm:text-base text-[#575752]">
              Every workflow connects cleanly—from uploading handwritten pages to generating exam blueprints and tracking deadlines.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            {[
              {
                num: '01',
                icon: Layers,
                title: 'Semester & Subject Library',
                desc: 'Browse verified university notes neatly grouped by branch, semester, and subject with handwritten note support and 4-layer duplicate blocking.',
                cta: 'Open Library',
                href: user ? '/dashboard/library' : '/auth',
              },
              {
                num: '02',
                icon: Sparkles,
                title: 'Grounded AI Study Studio',
                desc: 'Turn any PDF or syllabus into structured Markdown summaries, 3D flashcards, timed mock exams, and PYQ weightage blueprints.',
                cta: 'Explore AI Center',
                href: user ? '/dashboard/ai-tools' : '/auth',
              },
              {
                num: '03',
                icon: CalendarCheck,
                title: 'Voice Lecture ReAct Agent',
                desc: 'Record lectures with Whisper ASR, vectorize notes for semantic search, enrich concepts from the web, and auto-schedule tasks.',
                cta: 'Try Voice Assistant',
                href: user ? '/dashboard/voice' : '/auth',
              },
            ].map((item) => (
              <div
                key={item.num}
                className="bg-white border border-[#E5E5DF] rounded-xl p-6 flex flex-col justify-between gap-6 hover:border-[#C7D2FE] transition-colors"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="w-9 h-9 rounded-lg bg-[#F1F1EC] border border-[#E5E5DF] flex items-center justify-center text-[#141413]">
                      <item.icon size={17} />
                    </div>
                    <span className="text-xs font-mono text-[#8A8A83]">{item.num}</span>
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-base font-bold text-[#141413]">{item.title}</h3>
                    <p className="text-sm text-[#575752] leading-relaxed">{item.desc}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => router.push(item.href)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer w-fit"
                >
                  {item.cta} <ArrowUpRight size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* OCR & Verification Highlight */}
        <section id="smart-scan" className="py-16 border-t border-[#E5E5DF] grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 grid sm:grid-cols-2 gap-4">
            <div className="bg-white border border-[#E5E5DF] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-mono text-[#8A8A83]">
                <span>INPUT</span>
                <span>IMAGE / PDF</span>
              </div>
              <div className="h-32 rounded-lg border border-dashed border-[#D6D6CE] bg-[#FBFBF9] flex flex-col items-center justify-center gap-2 text-[#8A8A83]">
                <FileSearch size={24} />
                <span className="text-xs font-medium">Handwritten Pages</span>
              </div>
              <p className="text-xs text-[#575752]">
                Local WASM Tesseract OCR &amp; PDF.js extract selectable text in-browser before upload.
              </p>
            </div>

            <div className="bg-white border border-[#C7D2FE] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-mono text-[#1D4ED8]">
                <span>VERIFIED</span>
                <span>PRIVATE CLOUD</span>
              </div>
              <div className="h-32 rounded-lg bg-[#EEF2FF]/60 border border-[#C7D2FE] p-3 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#141413]">Deduplication Gate Passed</div>
                  <div className="text-[11px] font-mono text-[#575752]">SHA-256 + Text + 64-bit dHash</div>
                </div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]">
                  <Check size={13} /> Approved &amp; Searchable
                </div>
              </div>
              <p className="text-xs text-[#575752]">
                Real universities validated via ROR v2 Registry; pending notes stay protected.
              </p>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-5">
            <span className="text-xs font-mono uppercase tracking-wider text-[#1D4ED8]">
              Document Intelligence
            </span>
            <h2 className="text-3xl font-bold tracking-tight text-[#141413]">
              Clean, verified repositories without duplicate PDFs.
            </h2>
            <p className="text-sm sm:text-base text-[#575752] leading-relaxed">
              Every uploaded file goes through client-side OCR, perceptual visual hashing, and moderation checks so students always find trustworthy course material.
            </p>
            <div className="space-y-2.5 pt-1">
              {[
                'Browser-local PDF & handwritten OCR indexing',
                '4-layer duplicate blocking across titles, bytes, text & page visuals',
                'Real-time Study Circles for collaborative revision',
              ].map((line) => (
                <div key={line} className="flex items-center gap-2.5 text-sm text-[#141413] font-medium">
                  <span className="w-5 h-5 rounded-full bg-[#EEF2FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                    <Check size={12} />
                  </span>
                  {line}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Bottom Architectural CTA */}
        <section className="py-14">
          <div className="bg-[#141413] text-white rounded-2xl p-8 sm:p-12 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="space-y-3 max-w-xl">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Ready to move your semester notes into one workspace?
              </h2>
              <p className="text-sm text-[#A1A1AA] leading-relaxed">
                Keep bookmarks, study plans, vector notes, and exam blueprints synchronized across desktop and mobile.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <Button
                className="h-11 px-6 bg-white text-[#141413] hover:bg-[#F1F1EC] text-sm font-semibold rounded-lg cursor-pointer"
                onClick={() => router.push(user ? '/dashboard' : '/signup')}
              >
                {user ? 'Open Dashboard' : 'Create Free Account'}
              </Button>
              <Button
                variant="outline"
                className="h-11 px-5 bg-transparent border border-white/20 text-white hover:bg-white/10 text-sm font-semibold rounded-lg cursor-pointer"
                onClick={() => router.push(user ? '/dashboard/circles' : '/auth')}
              >
                <Users size={15} className="mr-2" />
                Study Circles
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-[#FBFBF9] border-t border-[#E5E5DF] py-14 mt-6">
        <div className="max-w-6xl mx-auto px-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-8 pb-10 border-b border-[#E5E5DF]">
            <div className="col-span-2 lg:col-span-1 space-y-3">
              <BrandLogo size="sm" />
              <p className="text-xs text-[#575752] leading-relaxed max-w-xs">
                Structured academic workspace combining cloud note moderation, OCR indexing, grounded AI study tools, and Voice ReAct workflows.
              </p>
            </div>

            {[
              {
                title: 'Library',
                links: [
                  { label: 'For You Feed', href: user ? '/dashboard' : '/auth' },
                  { label: 'Browse Notes', href: user ? '/dashboard/library?tab=browse' : '/auth' },
                  { label: 'Saved Bookmarks', href: user ? '/dashboard/saved' : '/auth' },
                ],
              },
              {
                title: 'AI Tools',
                links: [
                  { label: 'AI Study Tutor', href: user ? '/dashboard/ai' : '/auth' },
                  { label: 'AI Study Center', href: user ? '/dashboard/ai-tools' : '/auth' },
                  { label: 'Voice Assistant', href: user ? '/dashboard/voice' : '/auth' },
                ],
              },
              {
                title: 'Productivity',
                links: [
                  { label: 'Study Planner', href: user ? '/dashboard/planner' : '/auth' },
                  { label: 'Focus Space', href: user ? '/dashboard/focus' : '/auth' },
                  { label: 'Study Circles', href: user ? '/dashboard/circles' : '/auth' },
                ],
              },
            ].map((group) => (
              <div key={group.title} className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#141413]">
                  {group.title}
                </h3>
                <div className="flex flex-col gap-2">
                  {group.links.map((link) => (
                    <button
                      key={link.label}
                      type="button"
                      onClick={() => router.push(link.href)}
                      className="text-xs text-[#575752] hover:text-[#141413] text-left cursor-pointer"
                    >
                      {link.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-6 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs text-[#8A8A83]">
            <span>© 2026 Noteshub. Built for engineering students.</span>
            <span className="inline-flex items-center gap-1.5 font-mono">
              <BookOpen size={12} /> Firebase + Private Supabase Storage
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
