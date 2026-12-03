import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { get, getToken, post, setToken, User } from './api';

export interface RegisterPayload {
  firstName: string;
  middleName?: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
  birthday: string;
  sex?: string;
  phone?: string;
  address?: string;
  allergies?: string;
  medicalHistory?: string;
  acceptedTerms: boolean;
  policyVersion: string;
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<{ message: string; requiresVerification?: boolean; email?: string }>;
  verifyRegistration: (email: string, code: string) => Promise<{ message: string }>;
  resendRegistrationOtp: (email: string) => Promise<{ message: string }>;
  logout: () => void;
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    get<User>('/auth/me')
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await post<{ token: string; user: User }>('/auth/login', { email, password });
    setToken(r.token);
    setUser(r.user);
    return r.user;
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    return post<{ message: string; requiresVerification?: boolean; email?: string }>('/auth/register', payload);
  }, []);

  const verifyRegistration = useCallback(async (email: string, code: string) => {
    return post<{ message: string }>('/auth/verify-registration', { email, code });
  }, []);

  const resendRegistrationOtp = useCallback(async (email: string) => {
    return post<{ message: string }>('/auth/resend-otp', { email });
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, login, register, verifyRegistration, resendRegistrationOtp, logout }}>
      {children}
    </Ctx.Provider>
  );
}

export const homeFor = (role: User['role']) =>
  role === 'patient' ? '/patient' : role === 'secretary' ? '/secretary' : '/dentist';
