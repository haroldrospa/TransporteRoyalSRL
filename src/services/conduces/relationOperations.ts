import { supabase } from '@/integrations/supabase/client';
import { clearControlConducesCache } from '@/hooks/useControlConduces';

function getLocalTodayYMD(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeFechaCargaYMD(fecha?: string): string {
  if (!fecha || typeof fecha !== 'string') return getLocalTodayYMD();
  const trimmed = fecha.trim();
  if (!trimmed) return getLocalTodayYMD();
  if (trimmed.includes('/')) {
    const parts = trimmed.split('/');
    if (parts.length === 3) {
      const [day, month, year] = parts;
      return `${year.trim()}-${month.trim().padStart(2, '0')}-${day.trim().padStart(2, '0')}`;
    }
  }
  return trimmed.split('T')[0];
}

export async function ensureRelacionExists(
  relacionNombre: string,
  laboratorio?: string
): Promise<{ id: string; nombre: string }> {
  const nombre = relacionNombre.trim();
  const lab = laboratorio?.trim() || '';
  if (!nombre) {
    throw new Error('Nombre de relación inválido');
  }

  const { data: existing, error: selectError } = await supabase
    .from('relaciones_conduces')
    .select('id, nombre')
    .eq('nombre', nombre)
    .maybeSingle();

  if (selectError) {
    console.error('Error buscando relación:', selectError);
  }

  if (existing) {
    return existing;
  }

  const { data: created, error: createError } = await supabase
    .from('relaciones_conduces')
    .insert({
      nombre,
      descripcion: lab ? `${lab} · Relación ${nombre}` : `Relación ${nombre}`,
    })
    .select('id, nombre')
    .single();

  if (!createError && created) {
    return created;
  }

  // Handle race condition when two scans create the same relation concurrently
  if (createError?.code === '23505') {
    const { data: retried, error: retryError } = await supabase
      .from('relaciones_conduces')
      .select('id, nombre')
      .eq('nombre', nombre)
      .single();

    if (!retryError && retried) {
      return retried;
    }
  }

  throw createError || new Error('No se pudo crear la relación');
}

export async function updateConduceRelation(
  conduceNumber: string,
  selectedRelacion: string,
  laboratorio?: string
) {
  const nombre = selectedRelacion.trim();
  const lab = laboratorio?.trim() || '';
  if (!nombre) return;

  // Ensure the relation exists in relaciones_conduces so Control de Conduces picks it up immediately
  await ensureRelacionExists(nombre, lab);

  const { error: updateError } = await supabase
    .from('conduces')
    .update({ relacion: nombre })
    .eq('numero_conduce', conduceNumber);

  if (updateError) {
    console.error('Error updating conduce relation:', updateError);
    throw new Error('Error al actualizar la relación del conduce');
  }

  // Populate laboratorio only if the conduce did not have one assigned yet
  if (lab) {
    await supabase
      .from('conduces')
      .update({ laboratorio: lab })
      .eq('numero_conduce', conduceNumber)
      .or('laboratorio.is.null,laboratorio.eq.');
  }

  // Invalidate Control de Conduces cache so the new assignment appears immediately
  clearControlConducesCache();
}

export async function saveConduceRelation(
  conduceNumber: string,
  relacionNombre: string,
  userId: string,
  options?: { fechaCarga?: string; expectedTotal?: number; laboratorio?: string }
) {
  try {
    const nombre = relacionNombre.trim();
    if (!nombre) return;

    const relacion = await ensureRelacionExists(nombre, options?.laboratorio);

    const today = getLocalTodayYMD();
    const fechaCargaYMD = normalizeFechaCargaYMD(options?.fechaCarga);

    // Check if there's already a relation record for this fecha_carga (or fecha_relacion)
    let { data: existingRelacionFecha, error: fechaError } = await supabase
      .from('relacion_conduces_fechas')
      .select('*')
      .eq('relacion_id', relacion.id)
      .eq('fecha_carga', fechaCargaYMD)
      .maybeSingle();

    if (!existingRelacionFecha && !fechaError) {
      const fallback = await supabase
        .from('relacion_conduces_fechas')
        .select('*')
        .eq('relacion_id', relacion.id)
        .eq('fecha_relacion', today)
        .maybeSingle();
      existingRelacionFecha = fallback.data;
      fechaError = fallback.error;
    }

    if (fechaError) {
      throw fechaError;
    }

    if (existingRelacionFecha) {
      const currentList: string[] = Array.isArray(existingRelacionFecha.lista_conduces)
        ? existingRelacionFecha.lista_conduces
        : [];
      const updatedConduces = currentList.includes(conduceNumber)
        ? currentList
        : [...currentList, conduceNumber];
      const totalConduces = Math.max(
        options?.expectedTotal || 0,
        existingRelacionFecha.total_conduces || 0,
        updatedConduces.length
      );

      const { error: updateError } = await supabase
        .from('relacion_conduces_fechas')
        .update({
          fecha_carga: existingRelacionFecha.fecha_carga || fechaCargaYMD,
          total_conduces: totalConduces,
          conduces_pendientes: Math.max(0, totalConduces - (existingRelacionFecha.conduces_entregados || 0)),
          lista_conduces: updatedConduces,
        })
        .eq('id', existingRelacionFecha.id);

      if (updateError) {
        throw updateError;
      }
    } else {
      const totalConduces = Math.max(options?.expectedTotal || 0, 1);
      const { error: createFechaError } = await supabase
        .from('relacion_conduces_fechas')
        .insert({
          relacion_id: relacion.id,
          fecha_relacion: today,
          fecha_carga: fechaCargaYMD,
          total_conduces: totalConduces,
          conduces_pendientes: totalConduces,
          lista_conduces: [conduceNumber],
        });

      if (createFechaError) {
        throw createFechaError;
      }
    }

    // Handle control_conduces - Update existing or insert new
    const { data: existingControl, error: controlSelectError } = await supabase
      .from('control_conduces')
      .select('id')
      .eq('conduce_number', conduceNumber)
      .maybeSingle();

    if (controlSelectError) {
      console.warn('Warning checking existing control_conduces:', controlSelectError);
    }

    if (existingControl) {
      const { error: controlUpdateError } = await supabase
        .from('control_conduces')
        .update({
          relacion_id: relacion.id,
          fecha_entrega: new Date().toISOString(),
          estado: 'registrado',
          notas: `Actualizado vía escaneo en relación ${nombre}`,
        })
        .eq('id', existingControl.id);

      if (controlUpdateError) {
        console.warn('Warning updating control_conduces:', controlUpdateError);
      }
    } else {
      const { error: controlError } = await supabase
        .from('control_conduces')
        .insert({
          conduce_number: conduceNumber,
          relacion_id: relacion.id,
          fecha_entrega: new Date().toISOString(),
          estado: 'registrado',
          notas: `Registrado vía escaneo en relación ${nombre}`,
        });

      if (controlError && controlError.code !== '23505') {
        console.warn('Warning inserting into control_conduces:', controlError);
      }
    }

    // Ensure Control de Conduces reloads fresh data on next visit
    clearControlConducesCache();
  } catch (error) {
    console.error('Error saving conduce relation:', error);
    throw error;
  }
}

export async function markRelacionIncompleta(params: {
  relacionNombre: string;
  laboratorio?: string;
  expectedTotal: number;
  scannedConduces: string[];
  missingConduces: string[];
  fechaCarga?: string;
  nota?: string;
  userId?: string;
}) {
  const nombre = params.relacionNombre.trim();
  const lab = params.laboratorio?.trim() || '';
  if (!nombre) throw new Error('Número de relación requerido');

  const relacion = await ensureRelacionExists(nombre, lab);
  const today = getLocalTodayYMD();
  const fechaCargaYMD = normalizeFechaCargaYMD(params.fechaCarga);
  const cleanMissing = Array.from(
    new Set(params.missingConduces.map((c) => c.trim()).filter(Boolean))
  );
  const scannedCount = params.scannedConduces.length;
  const missingCount = Math.max(
    cleanMissing.length,
    Math.max(0, params.expectedTotal - scannedCount)
  );

  // 1. Update or insert relacion_conduces_fechas with expected total
  let { data: existingRelacionFecha } = await supabase
    .from('relacion_conduces_fechas')
    .select('*')
    .eq('relacion_id', relacion.id)
    .eq('fecha_carga', fechaCargaYMD)
    .maybeSingle();

  if (!existingRelacionFecha) {
    const fallback = await supabase
      .from('relacion_conduces_fechas')
      .select('*')
      .eq('relacion_id', relacion.id)
      .eq('fecha_relacion', today)
      .maybeSingle();
    existingRelacionFecha = fallback.data;
  }

  const combinedList = Array.from(
    new Set([
      ...(Array.isArray(existingRelacionFecha?.lista_conduces) ? existingRelacionFecha.lista_conduces : []),
      ...params.scannedConduces,
    ])
  );
  const totalConduces = Math.max(params.expectedTotal, combinedList.length);

  if (existingRelacionFecha) {
    await supabase
      .from('relacion_conduces_fechas')
      .update({
        fecha_carga: existingRelacionFecha.fecha_carga || fechaCargaYMD,
        total_conduces: totalConduces,
        conduces_pendientes: Math.max(0, totalConduces - (existingRelacionFecha.conduces_entregados || 0)),
        lista_conduces: combinedList,
      })
      .eq('id', existingRelacionFecha.id);
  } else {
    await supabase.from('relacion_conduces_fechas').insert({
      relacion_id: relacion.id,
      fecha_relacion: today,
      fecha_carga: fechaCargaYMD,
      total_conduces: totalConduces,
      conduces_pendientes: totalConduces,
      lista_conduces: combinedList,
    });
  }

  const metadata = JSON.stringify({
    tipo: 'incompleta',
    laboratorio: lab || undefined,
    fecha_carga: fechaCargaYMD,
    esperados: params.expectedTotal,
    escaneados: scannedCount,
    faltantes: missingCount,
    nota: params.nota?.trim() || '',
  });

  // 2. Record each missing conduce in control_conduces (and link it to this relation in conduces if it exists)
  if (cleanMissing.length > 0) {
    await Promise.all(
      cleanMissing.map(async (conduceNumber) => {
        // Assign the missing conduce to this relation if it exists in conduces table
        await supabase
          .from('conduces')
          .update({ relacion: nombre })
          .eq('numero_conduce', conduceNumber);

        const { data: existingCtrl } = await supabase
          .from('control_conduces')
          .select('id')
          .eq('conduce_number', conduceNumber)
          .eq('relacion_id', relacion.id)
          .maybeSingle();

        if (existingCtrl) {
          await supabase
            .from('control_conduces')
            .update({
              estado: 'faltante_relacion',
              notas: metadata,
              fecha_entrega: new Date().toISOString(),
            })
            .eq('id', existingCtrl.id);
        } else {
          await supabase.from('control_conduces').insert({
            conduce_number: conduceNumber,
            relacion_id: relacion.id,
            estado: 'faltante_relacion',
            notas: metadata,
            fecha_entrega: new Date().toISOString(),
          });
        }
      })
    );
  } else {
    // No specific conduce number entered — save a relation-level incomplete marker
    const sentinel = `__INCOMPLETA__${fechaCargaYMD}`;
    const { data: existingMarker } = await supabase
      .from('control_conduces')
      .select('id')
      .eq('conduce_number', sentinel)
      .eq('relacion_id', relacion.id)
      .maybeSingle();

    if (existingMarker) {
      await supabase
        .from('control_conduces')
        .update({
          estado: 'relacion_incompleta',
          notas: metadata,
          fecha_entrega: new Date().toISOString(),
        })
        .eq('id', existingMarker.id);
    } else {
      await supabase.from('control_conduces').insert({
        conduce_number: sentinel,
        relacion_id: relacion.id,
        estado: 'relacion_incompleta',
        notas: metadata,
        fecha_entrega: new Date().toISOString(),
      });
    }
  }

  clearControlConducesCache();
}

export async function resolveMissingConduceInRelacion(conduceNumber: string, relacionId: string) {
  const { error } = await supabase
    .from('control_conduces')
    .update({
      estado: 'registrado',
      notas: 'Resuelto en Control de Conduces',
    })
    .eq('conduce_number', conduceNumber)
    .eq('relacion_id', relacionId);

  if (error) throw error;
  clearControlConducesCache();
}
