import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase.js';

export const isJudgePreviewEnabled =
  (import.meta as any).env?.VITE_ENABLE_JUDGE_PREVIEW !== 'false';

// Kept as alias for backward compatibility across existing imports.
export const isDemoLoginEnabled = isJudgePreviewEnabled;

export type UserRole = 'citizen' | 'worker' | 'municipal' | 'healthcare' | 'disaster_management';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'disabled';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  approval_status: ApprovalStatus;
  onboarding_completed: boolean;
  organization?: string;
  department?: string;
  city?: string;
}

export interface InstitutionalRequestPayload {
  full_name: string;
  email: string;
  requested_role: 'municipal' | 'healthcare' | 'disaster_management';
  organization: string;
  department: string;
  city_district: string;
  contact_phone?: string;
  official_id_reference?: string;
  justification?: string;
}

export interface OnboardingPayload {
  city?: string;
  state?: string;
  country?: string;
  area_type?: string;
  work_environment?: string;
  occupation?: string;
  outdoor_exposure?: string;
  age_group?: string;
  cooling_access?: string;
  organization?: string;
  department?: string;
  operational_area?: string;
  facility_type?: string;
  facility_capacity?: string;
  responsibilities?: string;
  monitoring_preferences?: string[];
  alert_preferences?: string[];
  work_hours?: string;
  water_access?: string;
  rest_area_access?: string;
  physical_demand?: string;
  peak_sun_exposure?: string;
  clinical_catchment?: string;
  eoc_location?: string;
  early_warning_lead?: string;
}

interface AuthContextType {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isJudgePreview: boolean;
  isLoading: boolean;
  isInitializing: boolean;
  isPasswordRecovery: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  loginWithOtp: (email: string) => Promise<{ success: boolean; error?: string }>;
  verifyOtp: (email: string, token: string) => Promise<{ success: boolean; error?: string }>;
  loginWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ success: boolean; error?: string }>;
  updatePassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  clearPasswordRecovery: () => void;
  register: (
    email: string,
    password: string,
    fullName: string,
    role: 'citizen' | 'worker'
  ) => Promise<{ success: boolean; error?: string; requiresEmailConfirmation?: boolean; alreadyExists?: boolean }>;
  submitInstitutionalRequest: (
    payload: InstitutionalRequestPayload
  ) => Promise<{ success: boolean; error?: string; data?: any }>;
  completeOnboarding: (payload: OnboardingPayload) => Promise<{ success: boolean; error?: string }>;
  demoLogin: (role: UserRole) => Promise<boolean>;
  logout: () => Promise<void>;
  clearError: () => void;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_STORAGE_KEY = 'thermashield_session';
const JUDGE_PREVIEW_STORAGE_KEY = 'thermashield_judge_preview';

function readStoredJudgePreview(): UserProfile | null {
  if (!isJudgePreviewEnabled) return null;
  try {
    const raw = sessionStorage.getItem(JUDGE_PREVIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.id === 'string' &&
      parsed.id.startsWith('judge_') &&
      typeof parsed.role === 'string'
    ) {
      return parsed as UserProfile;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Never trust unverified localStorage profile before getSession() confirms a real session.
  const [user, setUser] = useState<UserProfile | null>(null);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);
  const clearPasswordRecovery = useCallback(() => setIsPasswordRecovery(false), []);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    if (!supabase) return null;
    try {
      const { data } = await supabase.auth.getSession();
      return data?.session?.access_token || null;
    } catch {
      return null;
    }
  }, []);

  // Sync profile from backend or direct Supabase profiles table
  const fetchProfileForUser = useCallback(async (userId: string, email: string, meta?: any): Promise<UserProfile> => {
    const token = await getAuthToken();

    if (token) {
      try {
        const res = await fetch('/api/auth/profile', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.id) {
            const profile: UserProfile = {
              id: data.id,
              email: data.email || email,
              name: data.full_name || 'User',
              role: data.role || 'citizen',
              approval_status: data.approval_status || 'approved',
              onboarding_completed: Boolean(data.onboarding_completed),
              organization: data.organization,
              department: data.department,
              city: data.city,
            };
            return profile;
          }
        }
      } catch (err) {
        console.warn('[AuthContext] Backend profile fetch warning:', err);
      }
    }

    // Try direct Supabase query
    if (supabase) {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle();

        if (data) {
          return {
            id: data.id,
            email: data.email || email,
            name: data.full_name || 'User',
            role: data.role || 'citizen',
            approval_status: data.approval_status || 'approved',
            onboarding_completed: Boolean(data.onboarding_completed),
            organization: data.organization,
            department: data.department,
            city: data.city,
          };
        }
      } catch {
        // ignore
      }
    }

    // Safe default profile: only 'worker' if requested during public registration, otherwise 'citizen'.
    // Under no circumstances will email substring assign privileged institutional roles.
    const defaultRole: UserRole = meta?.role === 'worker' ? 'worker' : 'citizen';
    const defaultApproval: ApprovalStatus = 'approved';
    const displayName = (meta?.full_name || meta?.name || email.split('@')[0] || 'User').trim();

    const newProfile: UserProfile = {
      id: userId,
      email: email.trim().toLowerCase(),
      name: displayName,
      role: defaultRole,
      approval_status: defaultApproval,
      onboarding_completed: false,
    };

    // Post to backend to save if token is present
    if (token) {
      try {
        const postRes = await fetch('/api/auth/profile', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            full_name: newProfile.name,
            role: newProfile.role,
            onboarding_completed: newProfile.onboarding_completed,
          }),
        });
        if (postRes.ok) {
          const savedData = await postRes.json();
          if (savedData && savedData.id) {
            return {
              id: savedData.id,
              email: savedData.email || newProfile.email,
              name: savedData.full_name || newProfile.name,
              role: savedData.role || newProfile.role,
              approval_status: savedData.approval_status || newProfile.approval_status,
              onboarding_completed: Boolean(savedData.onboarding_completed),
              organization: savedData.organization,
              department: savedData.department,
              city: savedData.city,
            };
          }
        }
      } catch {
        // ignore
      }
    }

    return newProfile;
  }, [getAuthToken]);

  const saveLocalUser = useCallback((profile: UserProfile | null) => {
    setUser(profile);
    try {
      if (profile) {
        sessionStorage.removeItem(JUDGE_PREVIEW_STORAGE_KEY);
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(profile));
      } else {
        localStorage.removeItem(AUTH_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  // Listen to Supabase auth state change on mount
  useEffect(() => {
    let mounted = true;

    async function initAuth() {
      setIsLoading(true);

      if (!isSupabaseConfigured || !supabase) {
        if (mounted) {
          const storedPreview = readStoredJudgePreview();
          if (storedPreview) {
            setUser(storedPreview);
          } else {
            saveLocalUser(null);
            setError('Authentication service is not configured. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
          }
          setIsLoading(false);
          setIsInitializing(false);
        }
        return;
      }

      // 1. Check for OAuth callback error parameters in URL query or hash
      try {
        const searchParams = new URLSearchParams(window.location.search);
        let hashRaw = window.location.hash.replace(/^#\/?/, '');
        const hashParams = new URLSearchParams(hashRaw.includes('?') ? hashRaw.split('?')[1] : hashRaw);

        const rawError =
          searchParams.get('error_description') ||
          searchParams.get('error') ||
          hashParams.get('error_description') ||
          hashParams.get('error');

        if (rawError) {
          const friendlyMsg = decodeURIComponent(rawError).replace(/\+/g, ' ');
          console.warn('[AuthContext] OAuth error received from provider:', friendlyMsg);
          setError(`Authentication Notice: ${friendlyMsg}`);
          if (window.history?.replaceState) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }

        // 2. Check for PKCE authorization code in URL
        const authCode = searchParams.get('code');
        if (authCode) {
          const { data: exchangeData, error: exchangeErr } = await supabase.auth.exchangeCodeForSession(authCode);
          if (exchangeErr) {
            console.warn('[AuthContext] Exchange code notice:', exchangeErr.message);
            if (mounted) {
              setError(
                'Verification link could not be completed on this device/browser. Open the email link in the same browser where you requested it, or sign in with password/Google.'
              );
            }
            if (window.history?.replaceState) {
              window.history.replaceState({}, document.title, window.location.pathname + '#login');
            }
          } else if (exchangeData?.session?.user && mounted) {
            const profile = await fetchProfileForUser(
              exchangeData.session.user.id,
              exchangeData.session.user.email || '',
              exchangeData.session.user.user_metadata
            );
            if (mounted) {
              saveLocalUser(profile);
              setIsLoading(false);
              setIsInitializing(false);
              if (window.history?.replaceState) {
                window.history.replaceState({}, document.title, window.location.pathname);
              }
              return;
            }
          }
        }
      } catch (paramErr) {
        console.warn('[AuthContext] URL param parse notice:', paramErr);
      }

      // 3. Check existing Supabase session
      try {
        const { data, error: sessionErr } = await supabase.auth.getSession();
        if (sessionErr) {
          console.warn('[AuthContext] Session init error:', sessionErr.message);
        }

        if (data?.session?.user && mounted) {
          try {
            sessionStorage.removeItem(JUDGE_PREVIEW_STORAGE_KEY);
          } catch {
            // ignore
          }
          const authUser = data.session.user;
          const profile = await fetchProfileForUser(
            authUser.id,
            authUser.email || '',
            authUser.user_metadata
          );
          if (mounted) {
            saveLocalUser(profile);
          }
        } else if (mounted) {
          // Restore same-tab Judge Preview ONLY if no real Supabase session exists
          const storedPreview = readStoredJudgePreview();
          if (storedPreview) {
            try {
              localStorage.removeItem(AUTH_STORAGE_KEY);
            } catch {
              // ignore
            }
            setUser(storedPreview);
          } else {
            // If no active Supabase session exists, clear any stale cached session
            saveLocalUser(null);
          }
        }
      } catch (err: any) {
        console.warn('[AuthContext] init error:', err);
        if (mounted) {
          saveLocalUser(null);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
          setIsInitializing(false);
        }
      }
    }

    initAuth();

    const authListener = supabase
      ? supabase.auth.onAuthStateChange(async (event, session) => {
          if (!mounted) return;

          if (event === 'PASSWORD_RECOVERY') {
            setIsPasswordRecovery(true);
            setIsLoading(false);
            return;
          }

          if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session?.user) {
            setIsLoading(true);
            const profile = await fetchProfileForUser(
              session.user.id,
              session.user.email || '',
              session.user.user_metadata
            );
            if (mounted) {
              saveLocalUser(profile);
              setIsLoading(false);
            }
          } else if (event === 'SIGNED_OUT') {
            if (mounted && !readStoredJudgePreview()) {
              saveLocalUser(null);
              setIsLoading(false);
            }
          }
        })
      : null;

    return () => {
      mounted = false;
      authListener?.data?.subscription?.unsubscribe();
    };
  }, [fetchProfileForUser, saveLocalUser]);

  const refreshProfile = useCallback(async () => {
    if (!user || user.id.startsWith('judge_')) return;
    try {
      const updated = await fetchProfileForUser(user.id, user.email);
      saveLocalUser(updated);
    } catch (err) {
      console.warn('[AuthContext] refreshProfile error:', err);
    }
  }, [user, fetchProfileForUser, saveLocalUser]);

  // Login with Email + Password via Supabase Auth
  const login = useCallback(
    async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
      setError(null);
      setIsLoading(true);

      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        const msg = 'Please enter both your email address and password.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }

      if (!supabase) {
        const msg = 'Authentication service is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }

      try {
        const { data, error: sbError } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (sbError) {
          // If Supabase credentials fail, check if this is a known demo account or provide clear message
          console.warn('[AuthContext] Supabase sign in error:', sbError.message);
          const msg = sbError.message || 'Invalid email or password.';
          setError(msg);
          setIsLoading(false);
          return { success: false, error: msg };
        }

        if (data?.user) {
          const profile = await fetchProfileForUser(
            data.user.id,
            data.user.email || trimmedEmail,
            data.user.user_metadata
          );
          saveLocalUser(profile);
          setIsLoading(false);
          return { success: true };
        }

        setIsLoading(false);
        return { success: false, error: 'Authentication failed. Please try again.' };
      } catch (err: any) {
        const msg = err?.message || 'Authentication network error.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }
    },
    [fetchProfileForUser, saveLocalUser]
  );

  // Magic Link / OTP Email request
  const loginWithOtp = useCallback(async (email: string): Promise<{ success: boolean; error?: string }> => {
    setError(null);
    setIsLoading(true);

    if (!supabase) {
      const msg = 'Authentication service is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }

    try {
      const { error: sbError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: window.location.origin,
        },
      });

      if (sbError) {
        setError(sbError.message);
        setIsLoading(false);
        return { success: false, error: sbError.message };
      }

      setIsLoading(false);
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Failed to dispatch verification code.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }
  }, []);

  // Verify OTP code
  const verifyOtp = useCallback(
    async (email: string, token: string): Promise<{ success: boolean; error?: string }> => {
      setError(null);
      setIsLoading(true);

      if (!supabase) {
        const msg = 'Authentication service is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }

      try {
        const { data, error: sbError } = await supabase.auth.verifyOtp({
          email: email.trim(),
          token: token.trim(),
          type: 'email',
        });

        if (sbError) {
          setError(sbError.message);
          setIsLoading(false);
          return { success: false, error: sbError.message };
        }

        if (data?.user) {
          const profile = await fetchProfileForUser(
            data.user.id,
            data.user.email || email,
            data.user.user_metadata
          );
          saveLocalUser(profile);
          setIsLoading(false);
          return { success: true };
        }

        setIsLoading(false);
        return { success: false, error: 'Verification failed.' };
      } catch (err: any) {
        const msg = err?.message || 'Verification error.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }
    },
    [fetchProfileForUser, saveLocalUser]
  );

  // Google OAuth via Supabase Auth
  const loginWithGoogle = useCallback(async () => {
    setError(null);
    setIsLoading(true);

    if (!supabase) {
      setError('Authentication service is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.');
      setIsLoading(false);
      return;
    }

    try {
      const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
      const redirectUrl = window.location.origin;

      const { data, error: sbError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          skipBrowserRedirect: isInIframe,
        },
      });

      if (sbError) {
        setError(sbError.message);
        setIsLoading(false);
        return;
      }

      // If running inside an iframe (such as AI Studio or preview sandbox),
      // accounts.google.com blocks iframe rendering via X-Frame-Options: SAMEORIGIN.
      // Opening data.url in a top-level tab bypasses this restriction cleanly.
      if (isInIframe && data?.url) {
        window.open(data.url, '_blank', 'noopener,noreferrer');
        setIsLoading(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to launch Google Sign-In.');
      setIsLoading(false);
    }
  }, []);

  // Send Password Reset email via Supabase Auth
  const resetPassword = useCallback(async (email: string): Promise<{ success: boolean; error?: string }> => {
    setError(null);
    setIsLoading(true);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      const msg = 'Please enter your email address.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }

    if (!supabase) {
      const msg = 'Authentication service is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }

    try {
      const { error: sbError } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: window.location.origin,
      });

      if (sbError) {
        setError(sbError.message);
        setIsLoading(false);
        return { success: false, error: sbError.message };
      }

      setIsLoading(false);
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Failed to send password reset email.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }
  }, []);

  // Update Password after clicking Supabase recovery link
  const updatePassword = useCallback(async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
    setError(null);
    setIsLoading(true);

    if (!newPassword || newPassword.length < 6) {
      const msg = 'Password must be at least 6 characters long.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }

    if (!supabase) {
      const msg = 'Authentication service is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }

    try {
      const { error: sbError } = await supabase.auth.updateUser({ password: newPassword });
      if (sbError) {
        setError(sbError.message);
        setIsLoading(false);
        return { success: false, error: sbError.message };
      }

      setIsPasswordRecovery(false);
      setIsLoading(false);
      return { success: true };
    } catch (err: any) {
      const msg = err?.message || 'Failed to update password.';
      setError(msg);
      setIsLoading(false);
      return { success: false, error: msg };
    }
  }, []);

  // Citizen & Outdoor Worker Registration via Supabase Auth
  const register = useCallback(
    async (
      email: string,
      password: string,
      fullName: string,
      role: 'citizen' | 'worker' = 'citizen'
    ): Promise<{ success: boolean; error?: string; requiresEmailConfirmation?: boolean; alreadyExists?: boolean }> => {
      setError(null);
      setIsLoading(true);

      const trimmedEmail = email.trim();
      const trimmedName = fullName.trim();

      if (!trimmedEmail || !password || !trimmedName) {
        const msg = 'Please fill in all required fields (Name, Email, Password).';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }

      if (!supabase) {
        const msg = 'Authentication service is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }

      try {
        const { data, error: sbError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: trimmedName,
              role,
            },
            emailRedirectTo: window.location.origin,
          },
        });

        if (sbError) {
          const lower = (sbError.message || '').toLowerCase();
          const isExisting =
            lower.includes('already registered') ||
            lower.includes('already exists') ||
            lower.includes('user_already_exists');
          const msg = isExisting
            ? 'Account already exists for this email. Please sign in using Continue with Google, Forgot Password, or Email OTP instead.'
            : sbError.message;
          setError(msg);
          setIsLoading(false);
          return { success: false, error: msg, alreadyExists: isExisting };
        }

        if (data?.user) {
          // Anti-enumeration check: Supabase returns an obfuscated user with identities: []
          // and sends NO email when registering an email already linked to another account (e.g. Google OAuth).
          if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            const msg =
              'Account already exists for this email (for example, via Google Sign-In). Please sign in using Continue with Google, Forgot Password, or Email OTP instead.';
            setError(msg);
            setIsLoading(false);
            return { success: false, error: msg, alreadyExists: true };
          }

          // If session is immediately available (email confirmation disabled or auto-confirmed)
          if (data.session) {
            const profile = await fetchProfileForUser(
              data.user.id,
              trimmedEmail,
              { full_name: trimmedName, role }
            );
            saveLocalUser(profile);
            setIsLoading(false);
            return { success: true, requiresEmailConfirmation: false };
          }

          // Email confirmation is required by Supabase Auth
          setIsLoading(false);
          return { success: true, requiresEmailConfirmation: true };
        }

        setIsLoading(false);
        return { success: false, error: 'Registration failed. Please try again.' };
      } catch (err: any) {
        const msg = err?.message || 'Registration network error.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }
    },
    [fetchProfileForUser, saveLocalUser]
  );

  // Submit Institutional Request (Municipal, Healthcare, Disaster Management)
  const submitInstitutionalRequest = useCallback(
    async (payload: InstitutionalRequestPayload): Promise<{ success: boolean; error?: string; data?: any }> => {
      setError(null);
      setIsLoading(true);

      try {
        const res = await fetch('/api/institutional/request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok) {
          const msg = data?.error || 'Failed to submit institutional request.';
          setError(msg);
          setIsLoading(false);
          return { success: false, error: msg };
        }

        setIsLoading(false);
        return { success: true, data };
      } catch (err: any) {
        const msg = err?.message || 'Network error submitting request.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }
    },
    []
  );

  // Complete Onboarding and save to user_onboarding table in Supabase
  const completeOnboarding = useCallback(
    async (payload: OnboardingPayload): Promise<{ success: boolean; error?: string }> => {
      if (!user) {
        return { success: false, error: 'No authenticated user session found.' };
      }

      if (user.id.startsWith('judge_')) {
        return {
          success: false,
          error: 'Judge Preview is read-only — sign in with an approved institutional account to save changes.',
        };
      }

      setError(null);
      setIsLoading(true);

      const token = await getAuthToken();
      if (!token) {
        const msg = 'Your session token is unavailable. Please sign in again to complete onboarding.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }

      try {
        const res = await fetch('/api/auth/onboarding', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            ...payload,
            city: payload.city || user.city || 'Pune',
            organization: payload.organization || user.organization,
            department: payload.department || user.department,
          }),
        });

        if (!res.ok) {
          const data = await res.json().catch(() => null);
          const msg = data?.error || `Failed to save onboarding data (HTTP ${res.status}).`;
          setError(msg);
          setIsLoading(false);
          return { success: false, error: msg };
        }

        // Update local user state only after backend confirms persistence
        const updatedUser: UserProfile = {
          ...user,
          onboarding_completed: true,
          city: payload.city || user.city,
          organization: payload.organization || user.organization,
          department: payload.department || user.department,
        };

        saveLocalUser(updatedUser);
        setIsLoading(false);
        return { success: true };
      } catch (err: any) {
        const msg = err?.message || 'Error saving onboarding data.';
        setError(msg);
        setIsLoading(false);
        return { success: false, error: msg };
      }
    },
    [user, getAuthToken, saveLocalUser]
  );

  // Read-only Judge Preview switcher (enabled unless VITE_ENABLE_JUDGE_PREVIEW=false)
  const demoLogin = useCallback(
    async (role: UserRole): Promise<boolean> => {
      if (!isJudgePreviewEnabled) {
        setError('Judge Preview is disabled in this environment.');
        return false;
      }

      setIsLoading(true);
      setError(null);

      let label = 'Citizen';
      switch (role) {
        case 'citizen':
          label = 'Citizen';
          break;
        case 'worker':
          label = 'Outdoor Worker';
          break;
        case 'municipal':
          label = 'Municipal';
          break;
        case 'healthcare':
          label = 'Healthcare';
          break;
        case 'disaster_management':
          label = 'Disaster EOC';
          break;
      }

      const previewUser: UserProfile = {
        id: 'judge_' + role + '_' + Date.now().toString(36),
        name: 'Judge Preview (' + label + ')',
        email: 'preview-' + role + '@thermashield360.local',
        role,
        approval_status: 'approved',
        onboarding_completed: true,
        organization: 'Read-Only Live Data Preview',
        department: 'Evaluation Sandbox',
        city: 'Pune',
      };

      try {
        localStorage.removeItem(AUTH_STORAGE_KEY);
        sessionStorage.setItem(JUDGE_PREVIEW_STORAGE_KEY, JSON.stringify(previewUser));
      } catch {
        // ignore storage errors
      }

      setUser(previewUser);
      setIsLoading(false);
      return true;
    },
    []
  );

  const logout = useCallback(async () => {
    setIsLoading(true);
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore
      }
    }
    saveLocalUser(null);
    setIsPasswordRecovery(false);
    setError(null);
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem('thermashield_workspace');
      sessionStorage.removeItem(JUDGE_PREVIEW_STORAGE_KEY);
      sessionStorage.removeItem('thermashield_booted');
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState(null, '', '#login');
      }
    } catch {
      // ignore
    }
    setIsLoading(false);
  }, [saveLocalUser]);

  const isJudgePreview = Boolean(user?.id?.startsWith('judge_'));

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isJudgePreview,
        isLoading,
        isInitializing,
        isPasswordRecovery,
        error,
        login,
        loginWithOtp,
        verifyOtp,
        loginWithGoogle,
        resetPassword,
        updatePassword,
        clearPasswordRecovery,
        register,
        submitInstitutionalRequest,
        completeOnboarding,
        demoLogin,
        logout,
        clearError,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
