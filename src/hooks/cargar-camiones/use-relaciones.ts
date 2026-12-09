import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';

interface Relacion {
  id: string;
  nombre: string;
  descripcion?: string;
}

export const useRelaciones = () => {
  const [relaciones, setRelaciones] = useState<Relacion[]>([]);
  const [selectedRelacion, setSelectedRelacion] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadRelaciones();
  }, []);

  const loadRelaciones = async () => {
    try {
      const { data, error } = await supabase
        .from('relaciones_conduces')
        .select('id, nombre, descripcion')
        .order('nombre');

      if (error) throw error;

      setRelaciones(data || []);
    } catch (error) {
      console.error('Error loading relaciones:', error);
    } finally {
      setIsLoading(false);
    }
  };

  return {
    relaciones,
    selectedRelacion,
    setSelectedRelacion,
    isLoading,
    reloadRelaciones: loadRelaciones,
  };
};
