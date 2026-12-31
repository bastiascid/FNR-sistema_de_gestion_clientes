import { NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search');

    const supabase = await getSupabaseServer();
    const pageSize = 1000;
    const allClients: any[] = [];
    let offset = 0;

    while (true) {
      let query = supabase.from('clientes_resumen').select('*');

      if (search) {
        query = query.or(`nombre.ilike.%${search}%,rut.ilike.%${search}%`);
      }

      const { data: batch, error } = await query
        .order('nombre', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error) {
        throw error;
      }

      if (!batch || batch.length === 0) {
        break;
      }

      allClients.push(...batch);

      if (batch.length < pageSize) {
        break;
      }
      offset += pageSize;
    }

    return NextResponse.json(allClients, { headers: NO_STORE_HEADERS });
  } catch (error: any) {
    console.error('Error fetching clients:', error);
    return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { nombre, rut, telefono, correo, direccion, observaciones } = body;

    if (!nombre) {
      return NextResponse.json({ error: 'El nombre es obligatorio' }, { status: 400 });
    }

    const supabase = await getSupabaseServer();
    const { data: newClient, error } = await supabase
      .from('clientes')
      .insert({
        nombre,
        rut: rut || null,
        telefono: telefono || null,
        correo: correo || null,
        direccion: direccion || null,
        observaciones: observaciones || null
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    return NextResponse.json(newClient, { status: 201 });
  } catch (error: any) {
    console.error('Error creating client:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
