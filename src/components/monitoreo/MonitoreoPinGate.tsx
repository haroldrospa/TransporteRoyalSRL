import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch, setNativeMonitoreoToken } from '@/lib/apiClient';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Lock, ShieldCheck, Eye, EyeOff, AlertTriangle, LogIn, Loader2 } from 'lucide-react';

interface MonitoreoPinGateProps {
  onUnlocked: () => void;
  initialAuthExpired?: boolean;
}

export const MonitoreoPinGate: React.FC<MonitoreoPinGateProps> = ({
  onUnlocked,
  initialAuthExpired = false,
}) => {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    initialAuthExpired
      ? 'Tu sesión en el servidor expiró. Inicia sesión nuevamente para continuar.'
      : null
  );
  const [authExpired, setAuthExpired] = useState(initialAuthExpired);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pin.trim();
    if (!cleaned) {
      setError('Ingresa la clave de administrador.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await apiFetch('/api/monitoreo/unlock', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ pin: cleaned }),
      });

      const data = await res.json().catch(() => null);

      if (res.status === 401) {
        setAuthExpired(true);
        setError('Tu sesión expiró. Inicia sesión nuevamente para validar la clave.');
        return;
      }

      if (!res.ok || !data?.unlocked) {
        setError(data?.error || 'Clave de administrador incorrecta.');
        setPin('');
        return;
      }

      if (data?.monitoreoToken) {
        setNativeMonitoreoToken(data.monitoreoToken);
      }

      setPin('');
      onUnlocked();
    } catch {
      setError('No se pudo verificar la clave. Intenta nuevamente.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReLogin = () => {
    logout();
    navigate('/login', { replace: true, state: { from: { pathname: '/monitoreo' } } });
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center px-3 py-8">
      <Card className="w-full max-w-sm border border-slate-200/90 dark:border-slate-800 shadow-md rounded-2xl overflow-hidden bg-white dark:bg-slate-900">
        <div className="bg-royal-blue px-6 py-5 text-center text-white">
          <div className="mx-auto w-12 h-12 rounded-xl bg-white/10 border border-royal-yellow/40 flex items-center justify-center mb-3">
            <Lock className="h-6 w-6 text-royal-yellow" />
          </div>
          <CardTitle className="text-base font-bold text-white">
            Acceso Restringido · Monitoreo
          </CardTitle>
          <CardDescription className="text-xs text-white/75 mt-1">
            Ingresa la clave de administrador para ver la ubicación de la flota en tiempo real.
          </CardDescription>
        </div>

        <CardHeader className="p-0" />

        <CardContent className="p-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-3 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {authExpired ? (
            <Button
              type="button"
              onClick={handleReLogin}
              className="w-full h-10 bg-royal-blue hover:bg-royal-blue/90 text-white font-semibold rounded-xl"
            >
              <LogIn className="h-4 w-4 mr-2" />
              Iniciar sesión nuevamente
            </Button>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="monitoreo-admin-pin"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300 block"
                >
                  Clave de administrador
                </label>
                <div className="relative">
                  <Input
                    id="monitoreo-admin-pin"
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    autoFocus
                    maxLength={12}
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="••••"
                    className="h-11 text-center text-lg tracking-[0.35em] font-bold pr-10 rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60"
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 bg-transparent hover:bg-transparent p-1"
                    aria-label={showPin ? 'Ocultar clave' : 'Mostrar clave'}
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                disabled={submitting || !pin.trim()}
                className="w-full h-10 bg-royal-blue hover:bg-royal-blue/90 text-white font-semibold rounded-xl"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Verificando...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4 mr-2 text-royal-yellow" />
                    Desbloquear Monitoreo
                  </>
                )}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
