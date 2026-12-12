
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, LogOut, ChevronRight, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { User } from '@/contexts/AuthContext';
import Logo from './Logo';
import { ThemeToggle } from './ThemeToggle';

interface NavLinkItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface MobileMenuProps {
  user: User;
  navLinks: NavLinkItem[];
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  onLogout: () => void;
}

const MobileMenu = ({
  user,
  navLinks,
  isOpen,
  setIsOpen,
  onLogout
}: MobileMenuProps) => {
  const location = useLocation();

  const initials = `${user.nombre?.[0] || ''}${user.apellido?.[0] || ''}`.toUpperCase() || 'TR';

  const dashboardLinks = navLinks.filter(link => link.to === '/');
  const labLinks = navLinks.filter(link =>
    ['/lam', '/fersuaz', '/taapharmaceutica', '/innovacion-quimica', '/krishpar', '/demo-laboratorio'].includes(link.to)
  );
  const opLinks = navLinks.filter(link =>
    ['/entregas', '/control-bultos', '/cargar-camiones', '/control-conduces', '/monitoreo'].includes(link.to)
  );
  const adminLinks = navLinks.filter(link =>
    ['/clientes', '/usuarios', '/choferes-dashboard', '/admin-config'].includes(link.to)
  );

  const renderSection = (title: string | null, items: NavLinkItem[]) => {
    if (items.length === 0) return null;

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {title && (
          <div className="flex items-center gap-2 px-2.5 mb-0.5">
            <span className="text-[10px] font-bold text-royal-yellow/80 uppercase tracking-[0.14em]">
              {title}
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>
        )}
        {items.map(link => {
          const Icon = link.icon;
          const isActive = location.pathname === link.to;

          return (
            <Link
              key={link.to}
              to={link.to}
              onClick={() => setIsOpen(false)}
              className={`group flex items-center justify-between gap-3 px-2.5 py-2.5 rounded-xl transition-all duration-150 w-full text-left ${
                isActive
                  ? 'bg-white/[0.14] text-white font-bold border border-white/15 shadow-sm'
                  : 'text-white/75 hover:bg-white/[0.07] hover:text-white font-medium border border-transparent'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`flex items-center justify-center w-8 h-8 rounded-lg shrink-0 transition-colors ${
                    isActive
                      ? 'bg-royal-yellow text-royal-blue shadow-xs'
                      : 'bg-white/[0.08] text-white/80 group-hover:bg-white/[0.14] group-hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <span className="text-sm truncate">{link.label}</span>
              </div>
              <ChevronRight
                className={`h-4 w-4 shrink-0 transition-transform ${
                  isActive
                    ? 'text-royal-yellow translate-x-0.5'
                    : 'text-white/25 group-hover:text-white/60 group-hover:translate-x-0.5'
                }`}
              />
            </Link>
          );
        })}
      </div>
    );
  };

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden h-8 w-8 sm:h-9 sm:w-9 p-0 rounded-xl !bg-white/[0.08] hover:!bg-white/[0.15] border border-white/10 text-white transition-all shrink-0"
          aria-label="Abrir menú"
        >
          <Menu className="h-4 w-4" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="w-[82%] max-w-[320px] p-0 border-r border-white/10 bg-gradient-to-b from-[#0A1F44] via-[#0D2754] to-[#07152F] text-white rounded-r-2xl overflow-hidden [&>button]:text-white/70 [&>button]:hover:text-white [&>button]:hover:bg-white/10 [&>button]:rounded-lg [&>button]:top-4 [&>button]:right-3.5"
      >
        <div className="flex flex-col h-[100dvh]">
          {/* Cabecera con Logo y acento dorado */}
          <div className="pt-[max(1rem,env(safe-area-inset-top))] px-4 pb-3.5 border-b border-white/10 bg-black/10">
            <div className="flex items-center pr-7">
              <div className="[&_img]:h-9">
                <Logo />
              </div>
            </div>
          </div>

          {/* Tarjeta de perfil del usuario */}
          <div className="px-3.5 pt-3.5">
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/[0.07] border border-white/10 shadow-inner">
              <Avatar className="h-11 w-11 shrink-0 ring-2 ring-royal-yellow/40 shadow-sm">
                <AvatarFallback className="bg-gradient-to-br from-royal-yellow to-amber-500 text-royal-blue font-extrabold text-sm">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-sm text-white leading-tight truncate">
                  {`${user.nombre} ${user.apellido}`}
                </p>
                <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-royal-yellow/15 text-royal-yellow border border-royal-yellow/30">
                    {user.puesto}
                  </span>
                  {user.camion && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-white/90 border border-white/10">
                      <Truck className="h-2.5 w-2.5 text-royal-yellow" />
                      {user.camion}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Navegación */}
          <div className="flex-1 overflow-y-auto min-h-0 px-3.5 py-4">
            <nav className="flex flex-col gap-5">
              {renderSection(null, dashboardLinks)}
              {renderSection(labLinks.length > 1 ? 'Laboratorios' : null, labLinks)}
              {renderSection('Operaciones', opLinks)}
              {renderSection('Administración', adminLinks)}
            </nav>
          </div>

          {/* Footer / Tema y Cerrar sesión */}
          <div className="px-3.5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-black/20">
            <ThemeToggle variant="row" />
            <Button
              variant="default"
              onClick={onLogout}
              className="w-full h-11 rounded-xl bg-royal-yellow hover:bg-amber-400 text-royal-blue font-bold text-sm shadow-md shadow-black/25 transition-all"
            >
              <LogOut className="h-4 w-4 mr-2" />
              Cerrar sesión
            </Button>
            <p className="text-[10px] text-white/35 text-center mt-2.5 tracking-wide">
              Transporte Royal • Gestión Logística
            </p>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default MobileMenu;
