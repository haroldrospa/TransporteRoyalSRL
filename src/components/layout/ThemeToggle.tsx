import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';

interface ThemeToggleProps {
  variant?: 'icon' | 'row';
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ variant = 'icon' }) => {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted && resolvedTheme === 'dark';

  const toggleTheme = () => {
    setTheme(isDark ? 'light' : 'dark');
  };

  if (variant === 'row') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/10 text-white transition-all mb-2.5"
        aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-royal-yellow/15 text-royal-yellow border border-royal-yellow/30">
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </div>
          <span className="text-xs font-semibold text-white">
            {isDark ? 'Modo claro' : 'Modo oscuro'}
          </span>
        </div>
        <span
          className={`inline-flex items-center h-5 w-9 rounded-full p-0.5 transition-colors ${
            isDark ? 'bg-royal-yellow justify-end' : 'bg-white/20 justify-start'
          }`}
        >
          <span
            className={`h-4 w-4 rounded-full shadow-xs transition-transform ${
              isDark ? 'bg-royal-blue' : 'bg-white'
            }`}
          />
        </span>
      </button>
    );
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      className="h-8 w-8 sm:h-9 sm:w-9 p-0 rounded-xl !bg-white/[0.08] hover:!bg-white/[0.15] border border-white/10 text-white/90 hover:text-white transition-all shrink-0"
      title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-royal-yellow" />
      ) : (
        <Moon className="h-4 w-4 text-white/90" />
      )}
    </Button>
  );
};
