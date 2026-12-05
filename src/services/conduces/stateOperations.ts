import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { Region } from '@/types/conduces';
import { getRegionByTruck } from '@/utils/trucksByRegion';
import { clearUltraCache } from './ultraFastFetchConduces';
import { clearControlBultosCache } from '@/services/controlBultos/fastControlBultosService';

export async function asignarEncomendado(
  conduceIds: string[],
  encomendado: string,
  prioridad?: boolean
): Promise<void> {
  try {
    const cleanEnc = (encomendado || '').trim();
    const targetRegion = cleanEnc ? getRegionByTruck(cleanEnc) : null;
    const updates: { encomendado: string | null; prioridad?: boolean; region?: Region } = {
      encomendado: cleanEnc || null,
    };
    if (prioridad !== undefined) {
      updates.prioridad = prioridad;
    }
    if (targetRegion) {
      updates.region = targetRegion;
    }

    const { error } = await supabase
      .from('conduces')
      .update(updates)
      .in('id', conduceIds);
    
    if (error) throw error;

    // Invalidate caches so delivery and Control Bultos views get fresh data
    clearUltraCache();
    clearControlBultosCache();
  } catch (error) {
    console.error('Error asignando encomendado:', error);
    toast({
      title: "Error",
      description: "No se pudo asignar el encomendado",
      variant: "destructive"
    });
    throw error;
  }
}

export async function entregarConduce(
  id: string, 
  firma: string, 
  nota?: string, 
  imagen?: string,
  encomendado?: string,
  horaEntregaExacta?: string,
  tiempoEntrega?: string
): Promise<void> {
  try {
    const now = new Date();
    const fecha_entrega = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    
    const updates: any = {
      estado: 'Entregado',
      firma,
      nota,
      imagen,
      fecha_entrega,
      hora_entrega_exacta: horaEntregaExacta || now.toISOString(),
      tiempo_entrega: tiempoEntrega
    };
    
    if (encomendado) {
      updates.encomendado = encomendado;
    }
    
    const { error } = await supabase
      .from('conduces')
      .update(updates)
      .eq('id', id);
    
    if (error) throw error;
  } catch (error) {
    console.error('Error entregando conduce:', error);
    toast({
      title: "Error",
      description: "No se pudo entregar el conduce",
      variant: "destructive"
    });
    throw error;
  }
}

export async function devolverConduce(id: string, nota: string): Promise<void> {
  try {
    const { error } = await supabase
      .from('conduces')
      .update({ 
        estado: 'Devuelto', 
        nota,
        motivo_excepcion: nota // Guardar el motivo de devolución
      })
      .eq('id', id);
    
    if (error) throw error;
  } catch (error) {
    console.error('Error devolviendo conduce:', error);
    toast({
      title: "Error",
      description: "No se pudo devolver el conduce",
      variant: "destructive"
    });
    throw error;
  }
}

export async function cambiarRegionConduces(conduceIds: string[], region: Region): Promise<void> {
  try {
    const { error } = await supabase
      .from('conduces')
      .update({ region })
      .in('id', conduceIds);
    
    if (error) throw error;

    clearUltraCache();
  } catch (error) {
    console.error('Error cambiando region de conduces:', error);
    toast({
      title: "Error",
      description: "No se pudo cambiar la región de los conduces",
      variant: "destructive"
    });
    throw error;
  }
}
