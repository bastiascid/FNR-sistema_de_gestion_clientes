import { NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

interface RawClient {
  id: number | string;
  nombre: string;
  rut?: string | null;
  telefono?: string | null;
  correo?: string | null;
  direccion?: string | null;
  observaciones?: string | null;
  created_at?: string;
}

interface RawMovement {
  id: number | string;
  id_cliente: number | string;
  fecha: string;
  detalle: string;
  banco?: string | null;
  boleta?: string | null;
  credito?: number | string | null;
  abono?: number | string | null;
  registrado?: boolean | number | null;
  pagado?: boolean | number | null;
  fecha_registrado?: string | null;
  fecha_pagado?: string | null;
  created_at?: string;
}

async function fetchAllIds(
  supabase: Awaited<ReturnType<typeof getSupabaseServer>>,
  table: 'clientes' | 'movimientos'
): Promise<number[]> {
  const pageSize = 1000;
  const ids: number[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select('id')
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;

    for (const row of data) {
      ids.push(Number(row.id));
    }
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return ids;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const mode: 'merge' | 'replace' = body?.mode === 'replace' ? 'replace' : 'merge';
    const backup = body?.backup;

    if (!backup || !Array.isArray(backup.clientes) || !Array.isArray(backup.movimientos)) {
      return NextResponse.json(
        { error: 'El archivo de respaldo no tiene el formato esperado (faltan clientes o movimientos).' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (backup.clientes.length === 0) {
      return NextResponse.json(
        { error: 'El respaldo no contiene clientes. Operación cancelada por seguridad.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // 1. Validate & sanitize clientes
    const clientIdSet = new Set<number>();
    const sanitizedClients = (backup.clientes as RawClient[]).map((c, idx) => {
      const id = Number(c.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new Error(`Cliente inválido en posición ${idx + 1}: ID faltante o no numérico.`);
      }
      if (!c.nombre || typeof c.nombre !== 'string' || !c.nombre.trim()) {
        throw new Error(`Cliente #${id} no tiene nombre válido.`);
      }
      clientIdSet.add(id);

      const record: Record<string, unknown> = {
        id,
        nombre: c.nombre.trim(),
        rut: c.rut ?? null,
        telefono: c.telefono ?? null,
        correo: c.correo ?? null,
        direccion: c.direccion ?? null,
        observaciones: c.observaciones ?? null,
      };
      if (c.created_at) {
        record.created_at = c.created_at;
      }
      return record;
    });

    // 2. Validate & sanitize movimientos
    const movementIdSet = new Set<number>();
    const sanitizedMovements = (backup.movimientos as RawMovement[]).map((m, idx) => {
      const id = Number(m.id);
      const idCliente = Number(m.id_cliente);
      if (!Number.isInteger(id) || id <= 0) {
        throw new Error(`Movimiento inválido en posición ${idx + 1}: ID faltante o no numérico.`);
      }
      if (!Number.isInteger(idCliente) || !clientIdSet.has(idCliente)) {
        throw new Error(`Movimiento #${id} referencia un cliente inexistente (#${m.id_cliente}) en el respaldo.`);
      }
      if (!m.fecha || typeof m.fecha !== 'string') {
        throw new Error(`Movimiento #${id} no tiene una fecha válida.`);
      }
      if (typeof m.detalle !== 'string') {
        throw new Error(`Movimiento #${id} no tiene detalle válido.`);
      }

      movementIdSet.add(id);

      const record: Record<string, unknown> = {
        id,
        id_cliente: idCliente,
        fecha: m.fecha.split('T')[0],
        detalle: m.detalle,
        banco: m.banco ?? null,
        boleta: m.boleta != null ? String(m.boleta) : null,
        credito: Number(m.credito || 0),
        abono: Number(m.abono || 0),
        registrado: Boolean(m.registrado),
        pagado: Boolean(m.pagado),
        fecha_registrado: m.fecha_registrado ? String(m.fecha_registrado).split('T')[0] : null,
        fecha_pagado: m.fecha_pagado ? String(m.fecha_pagado).split('T')[0] : null,
      };
      if (m.created_at) {
        record.created_at = m.created_at;
      }
      return record;
    });

    const supabase = await getSupabaseServer();

    // 3. Upsert clientes first (parent table)
    for (const batch of chunkArray(sanitizedClients, 200)) {
      const { error } = await supabase
        .from('clientes')
        .upsert(batch, { onConflict: 'id' });
      if (error) {
        throw new Error(`Error al restaurar clientes: ${error.message}`);
      }
    }

    // 4. Upsert movimientos (child table)
    for (const batch of chunkArray(sanitizedMovements, 300)) {
      const { error } = await supabase
        .from('movimientos')
        .upsert(batch, { onConflict: 'id' });
      if (error) {
        throw new Error(`Error al restaurar movimientos: ${error.message}`);
      }
    }

    // 5. If replace mode, remove records not present in the backup (after upserts succeeded)
    let movimientosEliminados = 0;
    let clientesEliminados = 0;

    if (mode === 'replace') {
      const existingMovementIds = await fetchAllIds(supabase, 'movimientos');
      const movsToDelete = existingMovementIds.filter((id) => !movementIdSet.has(id));
      for (const batch of chunkArray(movsToDelete, 200)) {
        const { error } = await supabase.from('movimientos').delete().in('id', batch);
        if (error) {
          throw new Error(`Error al limpiar movimientos sobrantes: ${error.message}`);
        }
        movimientosEliminados += batch.length;
      }

      const existingClientIds = await fetchAllIds(supabase, 'clientes');
      const clientsToDelete = existingClientIds.filter((id) => !clientIdSet.has(id));
      for (const batch of chunkArray(clientsToDelete, 200)) {
        const { error } = await supabase.from('clientes').delete().in('id', batch);
        if (error) {
          throw new Error(`Error al limpiar clientes sobrantes: ${error.message}`);
        }
        clientesEliminados += batch.length;
      }
    }

    return NextResponse.json(
      {
        ok: true,
        mode,
        clientesRestaurados: sanitizedClients.length,
        movimientosRestaurados: sanitizedMovements.length,
        movimientosEliminados,
        clientesEliminados,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: any) {
    console.error('Error restoring backup:', error);
    return NextResponse.json(
      { error: error?.message || 'Error inesperado al restaurar el respaldo.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
