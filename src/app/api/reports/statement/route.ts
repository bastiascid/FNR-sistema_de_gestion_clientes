import { NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('clientId');

    if (!clientId) {
      return NextResponse.json({ error: 'ID de cliente es requerido.' }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const supabase = await getSupabaseServer();

    // 1. Fetch client info
    const { data: client, error: clientError } = await supabase
      .from('clientes')
      .select('*')
      .eq('id', clientId)
      .single();

    if (clientError || !client) {
      return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404, headers: NO_STORE_HEADERS });
    }

    // 2. Fetch all movements chronologically (paginated beyond Supabase's 1000-row limit)
    const pageSize = 1000;
    const movements: any[] = [];
    let offset = 0;

    while (true) {
      const { data: batch, error: movementsError } = await supabase
        .from('movimientos')
        .select('*')
        .eq('id_cliente', clientId)
        .order('fecha', { ascending: true })
        .order('id', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (movementsError) {
        throw movementsError;
      }

      if (!batch || batch.length === 0) {
        break;
      }

      movements.push(...batch);

      if (batch.length < pageSize) {
        break;
      }
      offset += pageSize;
    }

    // 3. Compute running balance (saldo acumulado) step-by-step
    let runningBalance = 0;
    let totalDebe = 0;
    let totalHaber = 0;

    const movementsWithBalance = movements.map(m => {
      totalDebe += m.credito;
      totalHaber += m.abono;
      runningBalance = runningBalance + m.credito - m.abono;
      
      return {
        ...m,
        saldoAcumulado: runningBalance
      };
    });

    return NextResponse.json({
      client,
      movements: movementsWithBalance,
      summary: {
        totalDebe,
        totalHaber,
        finalSaldo: runningBalance
      }
    }, { headers: NO_STORE_HEADERS });
  } catch (error: any) {
    console.error('Error generating account statement:', error);
    return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
