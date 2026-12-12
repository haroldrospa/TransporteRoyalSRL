import React, { useState } from 'react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { User } from '@/contexts/AuthContext';
import { Settings, Shield, Mail, Truck, Briefcase, FlaskConical } from 'lucide-react';
import { 
  getManualConduceEnabled, 
  getExcelUploadEnabled, 
  setManualConduceEnabled, 
  setExcelUploadEnabled 
} from '@/utils/userSettings';
import { toast } from '@/hooks/use-toast';

interface UserAvatarProps {
  user: User;
}

const UserAvatar = ({ user }: UserAvatarProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [manualEnabled, setManualEnabled] = useState(() => getManualConduceEnabled(user.id));
  const [excelEnabled, setExcelEnabled] = useState(() => getExcelUploadEnabled(user.id, user.laboratorio));

  const handleToggleManual = (checked: boolean) => {
    setManualEnabled(checked);
    setManualConduceEnabled(user.id, checked);
    toast({
      title: "Configuración de usuario",
      description: `Creación manual de conduces ${checked ? 'habilitada' : 'inhabilitada'}`,
    });
  };

  const handleToggleExcel = (checked: boolean) => {
    setExcelEnabled(checked);
    setExcelUploadEnabled(user.id, checked);
    toast({
      title: "Configuración de usuario",
      description: `Carga de archivo Excel ${checked ? 'habilitada' : 'inhabilitada'}`,
    });
  };

  // Determine if settings toggles should be shown
  const isLabUser = user.puesto === 'Laboratorio' || user.puesto === 'LAM' || user.nivel === 6;

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <div 
              onClick={() => setIsOpen(true)}
              className="flex items-center gap-2 cursor-pointer group transition-opacity"
            >
              <Avatar className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl shadow-sm ring-1 ring-royal-yellow/50 group-hover:ring-royal-yellow transition-all">
                <AvatarFallback className="rounded-xl text-xs font-extrabold text-royal-blue bg-gradient-to-br from-royal-yellow to-amber-500 leading-none">
                  {user.nombre[0] && user.apellido[0] ? `${user.nombre[0]}${user.apellido[0]}` : 'U'}
                </AvatarFallback>
              </Avatar>
              <div className="hidden md:block text-sm text-left leading-tight">
                <p className="font-semibold text-white text-xs">{`${user.nombre} ${user.apellido}`}</p>
                <p className="text-[11px] text-royal-yellow/85 font-medium">{user.puesto}</p>
              </div>
            </div>
          </TooltipTrigger>
          <TooltipContent>
            <p>Perfil y Configuración</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="w-[92vw] max-w-[400px] p-0 overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#141821] shadow-2xl focus:outline-none [&>button]:bg-transparent [&>button]:text-white/80 [&>button]:hover:text-white [&>button]:hover:bg-white/10 [&>button]:rounded-lg [&>button]:top-3.5 [&>button]:right-3.5">
          {/* Cabecera con identidad Azul Royal + Dorado */}
          <div className="bg-gradient-to-r from-[#081938] via-[#0A1F44] to-[#0E2754] px-5 pt-5 pb-4 border-b border-royal-yellow/25">
            <div className="flex items-center gap-3.5 pr-6">
              <Avatar className="h-14 w-14 rounded-2xl shrink-0 ring-2 ring-royal-yellow/45 shadow-md">
                <AvatarFallback className="rounded-2xl text-lg font-black text-royal-blue bg-gradient-to-br from-royal-yellow to-amber-500 leading-none">
                  {user.nombre?.[0] && user.apellido?.[0] ? `${user.nombre[0]}${user.apellido[0]}`.toUpperCase() : 'TR'}
                </AvatarFallback>
              </Avatar>
              <DialogHeader className="text-left space-y-1 min-w-0">
                <DialogTitle className="text-base font-bold text-white leading-tight truncate">
                  {user.nombre} {user.apellido}
                </DialogTitle>
                <DialogDescription className="text-xs text-white/70 truncate">
                  {user.email}
                </DialogDescription>
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-royal-yellow/15 text-royal-yellow border border-royal-yellow/35">
                    {user.puesto}
                  </span>
                  {user.camion && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-white border border-white/15">
                      <Truck className="h-2.5 w-2.5 text-royal-yellow" />
                      {user.camion}
                    </span>
                  )}
                </div>
              </DialogHeader>
            </div>
          </div>

          <div className="p-4 space-y-4">
            {/* Tarjeta de detalles de cuenta */}
            <div className="rounded-xl bg-slate-50 dark:bg-[#0D1017] border border-slate-200/80 dark:border-white/[0.07] divide-y divide-slate-200/70 dark:divide-white/[0.06] overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                <span className="flex items-center gap-2 text-slate-500 dark:text-zinc-400 shrink-0">
                  <Mail className="h-3.5 w-3.5 text-royal-blue dark:text-royal-yellow" />
                  Correo
                </span>
                <span className="font-semibold text-slate-900 dark:text-white truncate">
                  {user.email}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                <span className="flex items-center gap-2 text-slate-500 dark:text-zinc-400 shrink-0">
                  <Briefcase className="h-3.5 w-3.5 text-royal-blue dark:text-royal-yellow" />
                  Puesto / Rol
                </span>
                <span className="font-bold text-royal-blue dark:text-royal-yellow">
                  {user.puesto}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                <span className="flex items-center gap-2 text-slate-500 dark:text-zinc-400 shrink-0">
                  <Shield className="h-3.5 w-3.5 text-emerald-500" />
                  Nivel de acceso
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 font-bold text-[11px]">
                  Nivel {user.nivel}
                </span>
              </div>

              {user.camion && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <span className="flex items-center gap-2 text-slate-500 dark:text-zinc-400 shrink-0">
                    <Truck className="h-3.5 w-3.5 text-royal-blue dark:text-royal-yellow" />
                    Camión asignado
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-royal-blue text-white dark:border dark:border-royal-yellow/30 font-bold text-[11px]">
                    {user.camion}
                  </span>
                </div>
              )}

              {user.laboratorio && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <span className="flex items-center gap-2 text-slate-500 dark:text-zinc-400 shrink-0">
                    <FlaskConical className="h-3.5 w-3.5 text-royal-blue dark:text-royal-yellow" />
                    Laboratorio
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white truncate">
                    {user.laboratorio}
                  </span>
                </div>
              )}
            </div>

            {/* Interface settings (shown only for lab users) */}
            {isLabUser && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-white/10 pb-2">
                  <Settings className="h-3.5 w-3.5 text-muted-foreground" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Preferencias del Laboratorio
                  </h3>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-[#0D1017] border border-slate-200/80 dark:border-white/[0.07] p-3">
                    <div className="flex flex-col pr-2 text-left">
                      <span className="text-xs font-semibold text-foreground">Botón "Crear Conduces"</span>
                      <span className="text-[11px] text-muted-foreground mt-0.5">
                        Habilita la creación manual de conduces.
                      </span>
                    </div>
                    <Switch
                      checked={manualEnabled}
                      onCheckedChange={handleToggleManual}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-[#0D1017] border border-slate-200/80 dark:border-white/[0.07] p-3">
                    <div className="flex flex-col pr-2 text-left">
                      <span className="text-xs font-semibold text-foreground">Botón "Cargar Archivo" (Excel)</span>
                      <span className="text-[11px] text-muted-foreground mt-0.5">
                        Habilita la importación de archivos Excel.
                      </span>
                    </div>
                    <Switch
                      checked={excelEnabled}
                      onCheckedChange={handleToggleExcel}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default UserAvatar;
