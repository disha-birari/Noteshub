"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { auth, db, googleProvider } from '@/lib/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Eye, EyeOff, Lock, Mail, User, ShieldCheck, Sparkles, Mic } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';

interface AuthContentProps {
  initialMode?: 'login' | 'signup';
}

function formatAuthError(err: unknown): { code?: string; message: string } {
  const authErr = err as { code?: string; message?: string };
  const code = authErr.code;

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        message:
          "Incorrect email or password, or no password-based account exists for this email. Switch to Sign Up or use 'Sign in with Google' below.",
      };
    case 'auth/email-already-in-use':
      return { code, message: 'An account with this email already exists. Please switch to Sign In.' };
    case 'auth/weak-password':
      return { code, message: 'Password must be at least 6 characters long.' };
    case 'auth/invalid-email':
      return { code, message: 'Please enter a valid email address.' };
    case 'auth/too-many-requests':
      return { code, message: 'Too many failed attempts. Wait a moment or use Forgot password.' };
    case 'auth/popup-closed-by-user':
      return { code, message: 'Google Sign-In was cancelled before completion.' };
    case 'auth/account-exists-with-different-credential':
      return { code, message: 'This email is linked to another sign-in method. Try signing in with Google.' };
    case 'auth/invalid-api-key':
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Firebase configuration or network error. Please verify your connection.',
      };
    default:
      return { code, message: authErr.message || 'Authentication failed. Please try again.' };
  }
}

export default function AuthContent({ initialMode = 'login' }: AuthContentProps) {
  const [isLogin, setIsLogin] = useState(initialMode === 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const redirectAfterAuth = async (uid: string) => {
    try {
      const userSnap = await getDoc(doc(db, 'users', uid));
      if (userSnap.exists() && userSnap.data()?.onboardingCompleted) {
        router.push('/dashboard');
        return;
      }
    } catch (err) {
      console.warn('Could not check onboarding state, routing to questionnaire:', err);
    }
    router.push('/questionnaire');
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setErrorCode(undefined);
    setSuccess('');

    const cleanEmail = email.trim();

    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );

      let uid = '';
      if (isLogin) {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        uid = cred.user.uid;
      } else {
        const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        if (name.trim()) {
          await updateProfile(userCredential.user, { displayName: name.trim() });
        }
        uid = userCredential.user.uid;
      }
      await redirectAfterAuth(uid);
    } catch (err: unknown) {
      console.error('Auth Error:', err);
      const formatted = formatAuthError(err);
      setError(formatted.message);
      setErrorCode(formatted.code);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Please enter your email address first.');
      setErrorCode(undefined);
      return;
    }
    setLoading(true);
    setError('');
    setErrorCode(undefined);
    setSuccess('');
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setSuccess('Password reset email sent. Check your inbox and spam folder.');
    } catch (err: unknown) {
      const formatted = formatAuthError(err);
      setError(formatted.message);
      setErrorCode(formatted.code);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError('');
    setErrorCode(undefined);
    try {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const cred = await signInWithPopup(auth, googleProvider);
      await redirectAfterAuth(cred.user.uid);
    } catch (err: unknown) {
      const formatted = formatAuthError(err);
      setError(formatted.message);
      setErrorCode(formatted.code);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F6F3] grid lg:grid-cols-12">
      {/* Left Architectural Product Showcase */}
      <aside className="hidden lg:flex lg:col-span-5 bg-[#141413] text-white p-12 flex-col justify-between">
        <button type="button" onClick={() => router.push('/')} className="cursor-pointer w-fit">
          <BrandLogo variant="light" size="md" showTag />
        </button>

        <div className="space-y-8 max-w-md">
          <h1 className="text-4xl font-bold tracking-tight leading-[1.12]">
            Your semester notes and AI study prep,{' '}
            <span className="font-editorial italic font-normal text-[#93C5FD]">
              calmly organized.
            </span>
          </h1>

          <div className="space-y-4">
            {[
              {
                icon: ShieldCheck,
                title: 'Verified University Library',
                desc: 'Private pending moderation, signed URLs, and 4-layer duplicate blocking.',
              },
              {
                icon: Sparkles,
                title: 'Grounded AI Workspace',
                desc: 'Generate structured summaries, 3D flashcards, mock exams, and PYQ blueprints.',
              },
              {
                icon: Mic,
                title: 'Voice Lecture ReAct Agent',
                desc: 'Transcribe lectures with Whisper, vectorize notes, and sync homework deadlines.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="p-4 rounded-xl bg-white/[0.04] border border-white/10 flex items-start gap-3.5"
              >
                <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-[#93C5FD]">
                  <item.icon size={16} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                  <p className="text-xs text-[#A1A1AA] mt-0.5 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs font-mono text-[#71717A]">
          Noteshub • Firebase Auth &amp; Cloud Firestore
        </p>
      </aside>

      {/* Right Auth Form Surface */}
      <main className="lg:col-span-7 flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[420px] space-y-6">
          <div className="lg:hidden flex justify-center">
            <button type="button" onClick={() => router.push('/')} className="cursor-pointer">
              <BrandLogo size="md" />
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E5DF] p-7 sm:p-9 shadow-[0_1px_2px_rgba(20,20,19,0.04)]">
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F1EC] rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setIsLogin(true);
                  setError('');
                  setErrorCode(undefined);
                  setSuccess('');
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                  isLogin ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752] hover:text-[#141413]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLogin(false);
                  setError('');
                  setErrorCode(undefined);
                  setSuccess('');
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                  !isLogin ? 'bg-white text-[#141413] shadow-xs' : 'text-[#575752] hover:text-[#141413]'
                }`}
              >
                Create Account
              </button>
            </div>

            <div className="mb-6">
              <h2 className="text-2xl font-bold text-[#141413] tracking-tight">
                {isLogin ? 'Welcome back' : 'Create your account'}
              </h2>
              <p className="text-sm text-[#575752] mt-1">
                {isLogin
                  ? 'Sign in to access your synced notes and study workspace.'
                  : 'Set up your profile to match notes with your semester syllabus.'}
              </p>
            </div>

            <form onSubmit={handleAuth} className="space-y-4">
              {error && (
                <div className="p-3 bg-[#FFF1F2] text-[#BE123C] text-xs font-medium rounded-lg border border-[#FECDD3] space-y-1.5">
                  <p className="leading-relaxed">{error}</p>
                  {isLogin && errorCode === 'auth/invalid-credential' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsLogin(false);
                        setError('');
                        setErrorCode(undefined);
                      }}
                      className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer block"
                    >
                      Create a new account with this email →
                    </button>
                  )}
                </div>
              )}

              {success && (
                <div className="p-3 bg-[#ECFDF5] text-[#15803D] text-xs font-medium rounded-lg border border-[#BBF7D0]">
                  {success}
                </div>
              )}

              <AnimatePresence mode="wait">
                {!isLogin && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="space-y-1.5 overflow-hidden"
                  >
                    <label className="text-xs font-semibold text-[#575752] block">Full Name</label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A8A83]" size={16} />
                      <input
                        type="text"
                        placeholder="Aarav Sharma"
                        required={!isLogin}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full h-11 pl-10 pr-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-sm text-[#141413] placeholder-[#8A8A83] outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors"
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#575752] block">Email Address</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A8A83]" size={16} />
                  <input
                    type="email"
                    placeholder="name@university.edu"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-11 pl-10 pr-3.5 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-sm text-[#141413] placeholder-[#8A8A83] outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#575752] block">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A8A83]" size={16} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 pl-10 pr-10 bg-[#FBFBF9] border border-[#E5E5DF] rounded-lg text-sm text-[#141413] placeholder-[#8A8A83] outline-none focus:border-[#1D4ED8] focus:bg-white transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8A8A83] hover:text-[#141413] cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setRememberMe(!rememberMe)}
                  className="flex items-center gap-2 cursor-pointer text-xs text-[#575752]"
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                      rememberMe ? 'bg-[#141413] border-[#141413] text-white' : 'border-[#D6D6CE] bg-white'
                    }`}
                  >
                    {rememberMe && <Check size={11} />}
                  </span>
                  Remember for 30 days
                </button>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="w-full h-11 bg-[#141413] hover:bg-[#272725] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'Signing in...' : isLogin ? 'Sign In' : 'Create Account'}
              </Button>

              <div className="flex items-center py-1">
                <div className="flex-1 h-px bg-[#E5E5DF]" />
                <span className="px-3 text-[11px] font-medium text-[#8A8A83]">or continue with</span>
                <div className="flex-1 h-px bg-[#E5E5DF]" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="w-full h-11 bg-white border border-[#E5E5DF] rounded-lg flex items-center justify-center gap-2.5 hover:bg-[#F6F6F3] transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                </svg>
                <span className="text-sm font-semibold text-[#141413]">Continue with Google</span>
              </button>
            </form>
          </div>

          <p className="text-center text-xs text-[#575752]">
            {isLogin ? "Don't have an account? " : 'Already have an account? '}
            <button
              type="button"
              onClick={() => {
                setIsLogin(!isLogin);
                setError('');
                setErrorCode(undefined);
                setSuccess('');
              }}
              className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
            >
              {isLogin ? 'Create account' : 'Sign in'}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
