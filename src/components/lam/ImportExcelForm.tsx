
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, FileSpreadsheet } from 'lucide-react';
import { ImportFormValues } from '@/types/importTypes';
import { format } from 'date-fns';
import { useAuth } from '@/contexts/AuthContext';
import { isAdministrator } from '@/utils/userPermissions';

const importFormSchema = z.object({
  fechaSalida: z.string().min(1, 'Debe ingresar una fecha de salida'),
  region: z.enum(['Norte', 'Sur', 'Este']),
  laboratorio: z.enum(['LAM', 'Fersuaz', 'Taapharmaceutica', 'Innovacion Quimica', 'Krishpar Care Dominicana', 'Krishpar care dominicana'], {
    required_error: 'Debe seleccionar un laboratorio'
  }),
  formatType: z.enum(['asignados', 'sin_asignar']).default('asignados')
});

interface ImportExcelFormProps {
  isUploading: boolean;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>, values: ImportFormValues) => Promise<void>;
}

const ImportExcelForm = ({ isUploading, onFileUpload }: ImportExcelFormProps) => {
  const { user } = useAuth();
  const isAdmin = isAdministrator(user);

  const defaultLab = (user?.laboratorio && ['LAM', 'Fersuaz', 'Taapharmaceutica', 'Innovacion Quimica', 'Krishpar Care Dominicana', 'Krishpar care dominicana'].includes(user.laboratorio))
    ? (user.laboratorio as any)
    : undefined;

  const form = useForm<ImportFormValues>({
    resolver: zodResolver(importFormSchema),
    defaultValues: {
      fechaSalida: format(new Date(), 'dd/MM/yyyy'),
      region: 'Norte',
      laboratorio: defaultLab,
      formatType: 'asignados'
    },
  });

  useEffect(() => {
    if (defaultLab && !form.getValues('laboratorio')) {
      form.setValue('laboratorio', defaultLab);
    }
  }, [defaultLab, form]);

  const onSubmit = (_values: ImportFormValues) => {
    document.getElementById('excelFileInput')?.click();
  };

  const formatType = form.watch('formatType');
  const selectedLab = form.watch('laboratorio');
  const isInnovacionQuimica = selectedLab === 'Innovacion Quimica';

  useEffect(() => {
    if (isInnovacionQuimica && form.getValues('formatType') !== 'asignados') {
      form.setValue('formatType', 'asignados');
    }
  }, [isInnovacionQuimica, form]);

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4">
        <FormField
          control={form.control}
          name="fechaSalida"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Fecha de salida</FormLabel>
              <FormControl>
                <Input 
                  type="date" 
                  value={field.value ? convertToISODateString(field.value) : ''} 
                  onChange={(e) => {
                    try {
                      if (e.target.value) {
                        const dateString = e.target.value + 'T12:00:00';
                        const selectedDate = new Date(dateString);
                        if (!isNaN(selectedDate.getTime())) {
                          const formattedDate = format(selectedDate, 'dd/MM/yyyy');
                          field.onChange(formattedDate);
                        }
                      }
                    } catch (error) {
                      console.error('Error al formatear la fecha:', error);
                    }
                  }}
                />
              </FormControl>
              <FormMessage />
              <p className="text-xs text-muted-foreground mt-1">La hora de salida siempre será a las 08:30 AM</p>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="laboratorio"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Laboratorio *</FormLabel>
              <Select onValueChange={field.onChange} value={field.value} disabled={!isAdmin}>
                <FormControl>
                  <SelectTrigger className={!isAdmin ? "opacity-80 cursor-not-allowed bg-muted" : ""}>
                    <SelectValue placeholder="Seleccionar laboratorio" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="LAM">LAM</SelectItem>
                  <SelectItem value="Fersuaz">Fersuaz</SelectItem>
                  <SelectItem value="Taapharmaceutica">Taapharmaceutica</SelectItem>
                  <SelectItem value="Innovacion Quimica">Innovacion Quimica</SelectItem>
                  <SelectItem value="Krishpar Care Dominicana">Krishpar Care Dominicana</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
              {!isAdmin && (
                <p className="text-[10px] text-muted-foreground italic mt-1">
                  * Solo el usuario administrador puede cambiar el laboratorio.
                </p>
              )}
            </FormItem>
          )}
        />

        {isInnovacionQuimica ? (
          <div className="rounded-lg border border-emerald-600/30 bg-emerald-50/70 dark:bg-emerald-950/25 p-3 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              <span>Formato Innovacion Quimica (.xlsx, .xls, .csv)</span>
            </div>
            <p className="text-[11px] text-emerald-900/80 dark:text-emerald-200/80 leading-snug">
              Extrae automáticamente todas las hojas y tablas (Fecha de carga, Factura / Conduce,
              Nombre Cliente, Bultos, Provincia, Dirección y Teléfono). Asocia clientes existentes y
              crea los nuevos a partir del código <strong>20500</strong> asignando su región según la provincia.
            </p>
          </div>
        ) : (
          <FormField
            control={form.control}
            name="formatType"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Formato del archivo *</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccionar formato" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="asignados">Asignado a clientes (formato estándar)</SelectItem>
                    <SelectItem value="sin_asignar">Sin asignar (Fecha | Conduce # | Cliente | Bultos | Destino)</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
                {formatType === 'sin_asignar' && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Los conduces se importarán sin número de cliente. Razón social y ciudad se llenarán con los datos del Excel.
                  </p>
                )}
              </FormItem>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="region"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                {isInnovacionQuimica ? 'Región por defecto (respaldo)' : 'Región *'}
              </FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar región" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="Norte">Norte</SelectItem>
                  <SelectItem value="Sur">Sur</SelectItem>
                  <SelectItem value="Este">Este</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
              {isInnovacionQuimica && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  La región de cada conduce se detecta automáticamente por su Provincia / Cliente; esta solo se usa si alguna fila no trae provincia.
                </p>
              )}
            </FormItem>
          )}
        />

        <div className="hidden">
          <input
            id="excelFileInput"
            type="file"
            accept={
              isInnovacionQuimica
                ? '.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv'
                : '.xlsx'
            }
            onChange={(e) => onFileUpload(e, form.getValues())}
          />
        </div>

        <Button type="submit" className="w-full" disabled={isUploading}>
          {isUploading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Procesando...
            </>
          ) : (
            'Seleccionar y Procesar Archivo'
          )}
        </Button>
      </form>
    </Form>
  );
};

const convertToISODateString = (dateStr: string): string => {
  try {
    if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) return dateStr;
    const parts = dateStr.split('/');
    if (parts.length === 3) {
      const day = parts[0].padStart(2, '0');
      const month = parts[1].padStart(2, '0');
      const year = parts[2];
      if (!isNaN(Number(day)) && !isNaN(Number(month)) && !isNaN(Number(year))) {
        return `${year}-${month}-${day}`;
      }
    }
    return '';
  } catch (error) {
    console.error('Error al convertir la fecha:', error);
    return '';
  }
};

export default ImportExcelForm;
