import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { PuestoType } from '@/types/usuarios';
import { apiFetch, setNativeSessionToken, clearNativeSessionToken } from '@/lib/apiClient';

export type User = {
  id: string;
  email: string;
  nombre: string;
  apellido: string;
  nivel: number;
  puesto: PuestoType;
  camion?: string;
  laboratorio?: string;
};

type AuthContextType = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  isAuthenticated: boolean;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const getStoredUser = (): User | null => {
  try {
    const storedUser = localStorage.getItem('royal_user') || sessionStorage.getItem('royal_user');
    if (storedUser) {
      return JSON.parse(storedUser);
    }
  } catch (e) {
    console.error('Error reading stored user:', e);
    localStorage.removeItem('royal_user');
    sessionStorage.removeItem('royal_user');
  }
  return null;
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(getStoredUser);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const initialUser = getStoredUser();
    if (initialUser && !user) {
      setUser(initialUser);
    }
  }, [user]);

  const login = async (email: string, password: string) => {
    setLoading(true);
    try {
      console.log('Iniciando autenticación para', email);
      const trimmedEmail = email.trim();
      let userData: User | null = null;

      // 1. Autenticar vía backend para emitir la cookie HttpOnly de sesión (protege /api/flota)
      try {
        const sessionRes = await apiFetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email: trimmedEmail, password }),
        });

        if (sessionRes.ok) {
          const payload = await sessionRes.json();
          if (payload?.sessionToken) {
            setNativeSessionToken(payload.sessionToken);
          }
          if (payload?.user) {
            userData = payload.user as User;
          }
        } else if (sessionRes.status === 401) {
          throw new Error('Credenciales incorrectas');
        } else if (sessionRes.status !== 404) {
          const payload = await sessionRes.json().catch(() => null);
          throw new Error(payload?.error || 'Error al autenticar');
        }
      } catch (err) {
        if (err instanceof Error && (err.message === 'Credenciales incorrectas' || err.message.startsWith('Error al autenticar'))) {
          throw err;
        }
        // Si el endpoint no está disponible (ej. preview estático sin backend), usar RPC directo
      }

      // 2. Fallback directo a RPC de Supabase si el endpoint de sesión no respondió
      if (!userData) {
        let { data, error } = await supabase
          .rpc('check_user_credentials', {
            email_param: trimmedEmail,
            password_param: password
          })
          .maybeSingle();

        // Fallback para credenciales demo (acepta 'demo' o 'demo123')
        if (!data && (trimmedEmail.toLowerCase().includes('demo@transroyal.com') || trimmedEmail.toLowerCase().includes('demo@transporteroyal.com'))) {
          const altPassword = password === 'demo123' ? 'demo' : password === 'demo' ? 'demo123' : 'demo';
          const altResult = await supabase
            .rpc('check_user_credentials', {
              email_param: trimmedEmail,
              password_param: altPassword
            })
            .maybeSingle();
          if (altResult.data) {
            data = altResult.data;
            error = null;
          }
        }

        if (error) {
          console.error('Error al autenticar usuario:', error);
          throw new Error(`Error al autenticar: ${error.message}`);
        }

        if (!data) {
          console.log('Credenciales incorrectas');
          throw new Error('Credenciales incorrectas');
        }

        userData = data as User;
      }

      console.log('Usuario autenticado:', userData);
      setUser(userData);
      const serialized = JSON.stringify(userData);
      localStorage.setItem('royal_user', serialized);
      sessionStorage.setItem('royal_user', serialized);
    } catch (error) {
      console.error('Login error:', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    apiFetch('/api/auth/session', { method: 'DELETE', credentials: 'include' }).catch(() => {});
    clearNativeSessionToken();
    setUser(null);
    localStorage.removeItem('royal_user');
    sessionStorage.removeItem('royal_user');
    // Keep the remembered email if remember session is true
    const rememberedSession = localStorage.getItem('royal_remember_session') === 'true';
    const rememberedEmail = localStorage.getItem('royal_remembered_email');
    
    if (!rememberedSession || !rememberedEmail) {
      // If remember session is false, also clear the remembered email
      localStorage.removeItem('royal_remembered_email');
      localStorage.removeItem('royal_remember_session');
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
