import { NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const pageSize = 1000;
  const all: T[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await fetchPage(offset, offset + pageSize - 1);
    if (error) {
      throw new Error(error.message);
    }
    if (!data || data.length === 0) {
      break;
    }
    all.push(...data);
    if (data.length < pageSize) {
      break;
    }
    offset += pageSize;
  }

  return all;
}

export async function GET() {
  try {
    const supabase = await getSupabaseServer();

    const [clientes, movimientos] = await Promise.all([
      fetchAllRows((from, to) =>
        supabase.from('clientes').select('*').order('id', { ascending: true }).range(from, to)
      ),
      fetchAllRows((from, to) =>
        supabase.from('movimientos').select('*').order('id', { ascending: true }).range(from, to)
      ),
    ]);

    const backupPayload = {
      sistema: 'FNR Administrativo',
      version: '2.1',
      fecha_respaldo: new Date().toISOString(),
      totales: {
        clientes: clientes.length,
        movimientos: movimientos.length,
      },
      clientes,
      movimientos,
    };

    return new NextResponse(JSON.stringify(backupPayload, null, 2), {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="respaldo_fnr_local.json"',
      },
    });
  } catch (error: any) {
    console.error('Error generating backup:', error);
    return NextResponse.json(
      { error: error.message || 'No se pudo generar el respaldo.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
