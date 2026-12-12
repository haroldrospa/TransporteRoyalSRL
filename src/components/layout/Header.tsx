import React, { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { User } from '@/contexts/AuthContext';
import MobileMenu from './MobileMenu';
import Logo from './Logo';
import UserAvatar from './UserAvatar';
import NavigationLinks, { getNavLinks } from './NavigationLinks';
import { ThemeToggle } from './ThemeToggle';
import { useIsMobile } from '@/hooks/use-mobile';

interface HeaderProps {
  user: User;
  onLogout: () => void;
}
const Header = ({
  user,
  onLogout
}: HeaderProps) => {
  const isMobile = useIsMobile();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const navLinks = getNavLinks(user);
  return (
    <header className="bg-gradient-to-r from-[#081938] via-[#0A1F44] to-[#0E2754] text-white shadow-lg shadow-black/15 border-b border-royal-yellow/25 sticky top-0 z-50 pb-0 pt-[env(safe-area-inset-top)]">
      <div className="container mx-auto flex justify-between items-center py-2.5 sm:py-3 px-3 sm:px-5">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {isMobile && (
            <MobileMenu
              user={user}
              navLinks={navLinks}
              isOpen={isMenuOpen}
              setIsOpen={setIsMenuOpen}
              onLogout={onLogout}
            />
          )}
          <Logo />
        </div>

        <NavigationLinks links={navLinks} />

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <ThemeToggle variant="icon" />
          <UserAvatar user={user} />
          <Button
            variant="ghost"
            size="icon"
            onClick={onLogout}
            className="h-8 w-8 sm:h-9 sm:w-9 p-0 rounded-xl !bg-white/[0.08] hover:!bg-rose-500/25 border border-white/10 hover:border-rose-400/35 text-white/85 hover:text-rose-100 transition-all shrink-0"
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
};
export default Header;