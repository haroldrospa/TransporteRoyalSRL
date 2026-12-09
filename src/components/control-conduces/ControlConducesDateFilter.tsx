import { useState, useMemo, useEffect } from 'react';
import { DateRange } from 'react-day-picker';
import { format, subDays, startOfMonth, endOfMonth, isValid } from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar as CalendarIcon, X, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface AvailableDateItem {
  fecha: string; // YYYY-MM-DD
  count: number;
}

interface ControlConducesDateFilterProps {
  dateRange: DateRange | undefined;
  onDateRangeChange: (range: DateRange | undefined) => void;
  availableDates: AvailableDateItem[];
}

export const toLocalYMD = (date: Date | undefined): string => {
  if (!date || !(date instanceof Date) || !isValid(date)) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const parseLocalYMD = (ymd: string): Date | undefined => {
  if (!ymd || typeof ymd !== 'string') return undefined;
  const clean = ymd.trim().split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return undefined;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return undefined;
  }
  const d = new Date(year, month - 1, day);
  return isValid(d) ? d : undefined;
};

const safeFormatDate = (date: Date | undefined, pattern: string, fallback = ''): string => {
  if (!date || !(date instanceof Date) || !isValid(date)) return fallback;
  try {
    return format(date, pattern, { locale: es });
  } catch {
    return fallback;
  }
};

const ControlConducesDateFilter = ({
  dateRange,
  onDateRangeChange,
  availableDates = [],
}: ControlConducesDateFilterProps) => {
  const [open, setOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<Date>(() =>
    dateRange?.from && isValid(dateRange.from) ? dateRange.from : new Date()
  );

  useEffect(() => {
    if (dateRange?.from && isValid(dateRange.from)) {
      setCalendarMonth(dateRange.from);
    }
  }, [dateRange?.from]);

  const hasFilter = Boolean(dateRange?.from && isValid(dateRange.from));

  // Filter out empty, invalid, or duplicate date keys so Radix SelectItem never crashes
  const safeAvailableDates = useMemo(() => {
    const seen = new Set<string>();
    const result: AvailableDateItem[] = [];
    for (const item of availableDates || []) {
      const fecha = typeof item?.fecha === 'string' ? item.fecha.trim() : '';
      if (!fecha || fecha === 'all' || seen.has(fecha)) continue;
      if (!parseLocalYMD(fecha)) continue;
      seen.add(fecha);
      result.push({ fecha, count: item.count || 0 });
    }
    return result;
  }, [availableDates]);

  const availableDateObjects = useMemo(() => {
    return safeAvailableDates
      .map((item) => parseLocalYMD(item.fecha))
      .filter((d): d is Date => Boolean(d));
  }, [safeAvailableDates]);

  const fromInputValue = dateRange?.from ? toLocalYMD(dateRange.from) : '';
  const toInputValue = dateRange?.to ? toLocalYMD(dateRange.to) : '';

  const isSingleSelectedAvailableDate = useMemo(() => {
    if (!dateRange?.from || !isValid(dateRange.from)) return '';
    const fromYmd = toLocalYMD(dateRange.from);
    const toYmd = dateRange.to && isValid(dateRange.to) ? toLocalYMD(dateRange.to) : fromYmd;
    if (fromYmd && fromYmd === toYmd && safeAvailableDates.some((d) => d.fecha === fromYmd)) {
      return fromYmd;
    }
    return '';
  }, [dateRange, safeAvailableDates]);

  const triggerLabel = useMemo(() => {
    if (!dateRange?.from || !isValid(dateRange.from)) return 'Filtrar por fecha';
    const fromStr = safeFormatDate(dateRange.from, 'dd MMM yyyy', toLocalYMD(dateRange.from));
    if (!dateRange.to || !isValid(dateRange.to) || toLocalYMD(dateRange.from) === toLocalYMD(dateRange.to)) {
      return fromStr || 'Filtrar por fecha';
    }
    const toStr = safeFormatDate(dateRange.to, 'dd MMM yyyy', toLocalYMD(dateRange.to));
    return `${fromStr} - ${toStr}`;
  }, [dateRange]);

  const handleFromInputChange = (value: string) => {
    if (!value) {
      if (dateRange?.to) {
        onDateRangeChange({ from: dateRange.to, to: undefined });
      } else {
        onDateRangeChange(undefined);
      }
      return;
    }
    const parsed = parseLocalYMD(value);
    if (!parsed) return;
    setCalendarMonth(parsed);
    if (dateRange?.to && parsed > dateRange.to) {
      onDateRangeChange({ from: parsed, to: parsed });
    } else {
      onDateRangeChange({ from: parsed, to: dateRange?.to });
    }
  };

  const handleToInputChange = (value: string) => {
    if (!value) {
      if (dateRange?.from) {
        onDateRangeChange({ from: dateRange.from, to: undefined });
      } else {
        onDateRangeChange(undefined);
      }
      return;
    }
    const parsed = parseLocalYMD(value);
    if (!parsed) return;
    if (!dateRange?.from) {
      setCalendarMonth(parsed);
      onDateRangeChange({ from: parsed, to: parsed });
      return;
    }
    if (parsed < dateRange.from) {
      onDateRangeChange({ from: parsed, to: dateRange.from });
    } else {
      onDateRangeChange({ from: dateRange.from, to: parsed });
    }
  };

  const applyPreset = (preset: 'today' | 'yesterday' | 'last7' | 'last30' | 'thisMonth') => {
    const today = new Date();
    const todayLocal = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    let next: DateRange;
    switch (preset) {
      case 'today':
        next = { from: todayLocal, to: todayLocal };
        break;
      case 'yesterday': {
        const yesterday = subDays(todayLocal, 1);
        next = { from: yesterday, to: yesterday };
        break;
      }
      case 'last7':
        next = { from: subDays(todayLocal, 6), to: todayLocal };
        break;
      case 'last30':
        next = { from: subDays(todayLocal, 29), to: todayLocal };
        break;
      case 'thisMonth':
        next = { from: startOfMonth(todayLocal), to: endOfMonth(todayLocal) };
        break;
    }

    onDateRangeChange(next);
    if (next.from) setCalendarMonth(next.from);
  };

  const handleSelectAvailableDate = (fecha: string) => {
    if (fecha === 'all') {
      onDateRangeChange(undefined);
      return;
    }
    const parsed = parseLocalYMD(fecha);
    if (!parsed) return;
    onDateRangeChange({ from: parsed, to: parsed });
    setCalendarMonth(parsed);
  };

  const handleClear = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    onDateRangeChange(undefined);
  };

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant={hasFilter ? 'default' : 'outline'}
            size="sm"
            className={cn(
              'h-9 gap-2 rounded-xl font-medium transition-all',
              !hasFilter && 'bg-background border-border/60 text-foreground hover:bg-muted/60'
            )}
          >
            <CalendarIcon className="h-4 w-4 shrink-0" />
            <span className="truncate max-w-[220px] capitalize">{triggerLabel}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <div className="p-3 space-y-3 max-w-[340px]">
            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                <Filter className="h-4 w-4" />
                <span>Filtrar por fecha de carga</span>
              </div>
              {hasFilter && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleClear()}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                >
                  Limpiar
                </Button>
              )}
            </div>

            {/* Quick presets */}
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset('today')}
              >
                Hoy
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset('yesterday')}
              >
                Ayer
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset('last7')}
              >
                Últimos 7 días
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset('thisMonth')}
              >
                Este mes
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset('last30')}
              >
                Últimos 30 días
              </Button>
            </div>

            {/* Quick select from existing dates */}
            {safeAvailableDates.length > 0 && (
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">
                  Fechas con relaciones ({safeAvailableDates.length})
                </Label>
                <Select
                  value={isSingleSelectedAvailableDate || 'all'}
                  onValueChange={handleSelectAvailableDate}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Seleccionar una fecha..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    <SelectItem value="all" className="text-xs">
                      Todas las fechas
                    </SelectItem>
                    {safeAvailableDates.map((item) => {
                      const d = parseLocalYMD(item.fecha);
                      const formatted = safeFormatDate(d, "EEE, dd MMM yyyy", item.fecha);
                      return (
                        <SelectItem key={item.fecha} value={item.fecha} className="text-xs capitalize">
                          {formatted} ({item.count})
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Manual Desde / Hasta date inputs */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="filter-date-from" className="text-xs text-muted-foreground">
                  Desde
                </Label>
                <Input
                  id="filter-date-from"
                  type="date"
                  value={fromInputValue}
                  onChange={(e) => handleFromInputChange(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="filter-date-to" className="text-xs text-muted-foreground">
                  Hasta
                </Label>
                <Input
                  id="filter-date-to"
                  type="date"
                  value={toInputValue}
                  onChange={(e) => handleToInputChange(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {/* Calendar range picker */}
            <div className="border rounded-md flex justify-center">
              <Calendar
                mode="range"
                selected={dateRange}
                onSelect={onDateRangeChange}
                month={calendarMonth}
                onMonthChange={setCalendarMonth}
                locale={es}
                modifiers={{ hasData: availableDateObjects }}
                modifiersClassNames={{
                  hasData:
                    'font-bold underline decoration-primary decoration-2 underline-offset-4',
                }}
              />
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-muted-foreground">
                1 clic = fecha única · 2 clics = rango
              </span>
              <Button
                type="button"
                size="sm"
                className="h-7 px-3 text-xs"
                onClick={() => setOpen(false)}
              >
                Listo
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {hasFilter && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => handleClear()}
          title="Limpiar filtro de fecha"
          className="h-9 w-9 rounded-xl border-border/60 text-muted-foreground hover:text-destructive"
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
};

export default ControlConducesDateFilter;
