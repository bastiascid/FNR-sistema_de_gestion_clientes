'use client';

import React, { useRef, useState } from 'react';
import {
  X,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  FileJson,
  RotateCcw,
} from 'lucide-react';
import { runLocalBackup } from '@/lib/local-backup';

interface RestoreBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ParsedBackup {
  fecha_respaldo?: string;
  sistema?: string;
  version?: string;
  clientes: unknown[];
  movimientos: unknown[];
}

interface RestoreSummary {
  mode: 'merge' | 'replace';
  clientesRestaurados: number;
  movimientosRestaurados: number;
  movimientosEliminados: number;
  clientesEliminados: number;
}

export default function RestoreBackupModal({ isOpen, onClose }: RestoreBackupModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState<string>('');
  const [parsedBackup, setParsedBackup] = useState<ParsedBackup | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [safetyBackup, setSafetyBackup] = useState<boolean>(true);
  const [confirmWord, setConfirmWord] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [summary, setSummary] = useState<RestoreSummary | null>(null);

  if (!isOpen) return null;

  const resetState = () => {
    setFileName('');
    setParsedBackup(null);
    setMode('merge');
    setSafetyBackup(true);
    setConfirmWord('');
    setLoading(false);
    setError('');
    setSummary(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (loading) return;
    const shouldReload = Boolean(summary);
    resetState();
    onClose();
    if (shouldReload) {
      window.location.reload();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    setSummary(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const json = JSON.parse(text);

      if (!json || !Array.isArray(json.clientes) || !Array.isArray(json.movimientos)) {
        throw new Error('El archivo seleccionado no es un respaldo válido de FNR (faltan clientes o movimientos).');
      }
      if (json.clientes.length === 0) {
        throw new Error('El archivo de respaldo no contiene clientes.');
      }

      setFileName(file.name);
      setParsedBackup(json as ParsedBackup);
    } catch (err: any) {
      setFileName('');
      setParsedBackup(null);
      setError(err?.message || 'No se pudo leer el archivo JSON.');
    }
  };

  const handleRestore = async () => {
    if (!parsedBackup || loading) return;
    if (mode === 'replace' && confirmWord.trim().toUpperCase() !== 'RESTAURAR') {
      setError('Para el modo Reemplazo Total debes escribir la palabra RESTAURAR.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (safetyBackup) {
        const preBackup = await runLocalBackup({ interactive: false });
        if (!preBackup.ok && !preBackup.cancelled) {
          throw new Error(
            `No se pudo crear el respaldo de seguridad previo (${preBackup.error || 'error de red'}). Restauración cancelada.`
          );
        }
      }

      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          backup: {
            clientes: parsedBackup.clientes,
            movimientos: parsedBackup.movimientos,
          },
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json() : null;

      if (!res.ok) {
        throw new Error(data?.error || `Error ${res.status} al restaurar el respaldo.`);
      }

      setSummary({
        mode: data.mode,
        clientesRestaurados: data.clientesRestaurados,
        movimientosRestaurados: data.movimientosRestaurados,
        movimientosEliminados: data.movimientosEliminados || 0,
        clientesEliminados: data.clientesEliminados || 0,
      });
    } catch (err: any) {
      setError(err?.message || 'Ocurrió un error inesperado al restaurar.');
    } finally {
      setLoading(false);
    }
  };

  const formatBackupDate = (iso?: string) => {
    if (!iso) return 'Fecha no especificada';
    try {
      return new Date(iso).toLocaleString('es-CL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={handleClose}
      />

      <div className="bg-white rounded-2xl shadow-xl border border-slate-100 max-w-lg w-full z-10 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-100 text-amber-700">
              <RotateCcw className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-800">Restaurar desde Respaldo</h3>
              <p className="text-xs text-slate-500">Carga un archivo JSON generado por FNR</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            className="text-slate-400 hover:text-slate-600 p-1.5 hover:bg-slate-100 rounded-lg transition-all cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {summary ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-sm text-emerald-900 space-y-1">
                  <p className="font-bold">Restauración completada correctamente</p>
                  <ul className="text-xs text-emerald-800 space-y-0.5 list-disc list-inside">
                    <li>Clientes restaurados/actualizados: <strong>{summary.clientesRestaurados}</strong></li>
                    <li>Movimientos restaurados/actualizados: <strong>{summary.movimientosRestaurados}</strong></li>
                    {summary.mode === 'replace' && (
                      <>
                        <li>Movimientos sobrantes eliminados: <strong>{summary.movimientosEliminados}</strong></li>
                        <li>Clientes sobrantes eliminados: <strong>{summary.clientesEliminados}</strong></li>
                      </>
                    )}
                  </ul>
                </div>
              </div>

              <button
                type="button"
                onClick={handleClose}
                className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Recargar sistema y ver datos restaurados
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* File Picker */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-2">
                  1. Selecciona el archivo de respaldo (.json)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loading}
                  className="w-full border-2 border-dashed border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/30 rounded-xl p-4 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {parsedBackup ? (
                    <>
                      <FileJson className="h-7 w-7 text-indigo-600" />
                      <span className="text-sm font-semibold text-slate-800">{fileName}</span>
                      <span className="text-xs text-indigo-600">Haz clic para elegir otro archivo</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-7 w-7 text-slate-400" />
                      <span className="text-sm font-semibold text-slate-700">Elegir archivo respaldo_fnr_local.json</span>
                      <span className="text-xs text-slate-400">Compatible con respaldos locales y de Supabase</span>
                    </>
                  )}
                </button>
              </div>

              {/* Preview Card */}
              {parsedBackup && (
                <>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1.5">
                    <div className="flex justify-between text-slate-600">
                      <span>Fecha del respaldo:</span>
                      <span className="font-semibold text-slate-800">{formatBackupDate(parsedBackup.fecha_respaldo)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Clientes en archivo:</span>
                      <span className="font-semibold text-slate-800">{parsedBackup.clientes.length}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Movimientos en archivo:</span>
                      <span className="font-semibold text-slate-800">{parsedBackup.movimientos.length}</span>
                    </div>
                  </div>

                  {/* Mode Selector */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider">
                      2. Modo de restauración
                    </label>

                    <label
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                        mode === 'merge'
                          ? 'border-indigo-500 bg-indigo-50/40'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="restoreMode"
                        value="merge"
                        checked={mode === 'merge'}
                        onChange={() => {
                          setMode('merge');
                          setError('');
                        }}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <div className="text-xs">
                        <p className="font-bold text-slate-800">Combinar y recuperar faltantes (Recomendado)</p>
                        <p className="text-slate-500 mt-0.5">
                          Restaura registros eliminados y actualiza los existentes según el respaldo, <strong>sin borrar</strong> movimientos ingresados después.
                        </p>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                        mode === 'replace'
                          ? 'border-rose-500 bg-rose-50/40'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="restoreMode"
                        value="replace"
                        checked={mode === 'replace'}
                        onChange={() => {
                          setMode('replace');
                          setError('');
                        }}
                        className="mt-0.5 accent-rose-600"
                      />
                      <div className="text-xs">
                        <p className="font-bold text-rose-700">Reemplazo total (Exacto al archivo)</p>
                        <p className="text-slate-500 mt-0.5">
                          Deja la base de datos idéntica al archivo y <strong>elimina</strong> cualquier movimiento o cliente posterior que no figure en el respaldo.
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* Safety backup toggle */}
                  <label className="flex items-center gap-2.5 text-xs text-slate-700 bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={safetyBackup}
                      onChange={(e) => setSafetyBackup(e.target.checked)}
                      className="accent-emerald-600 h-4 w-4"
                    />
                    <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Guardar un respaldo local del estado actual antes de restaurar</span>
                  </label>

                  {/* Destructive confirmation input */}
                  {mode === 'replace' && (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-rose-700">
                        Escribe <strong>RESTAURAR</strong> para confirmar el reemplazo total:
                      </label>
                      <input
                        type="text"
                        value={confirmWord}
                        onChange={(e) => setConfirmWord(e.target.value)}
                        placeholder="RESTAURAR"
                        className="w-full px-3 py-2 text-sm border border-rose-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                      />
                    </div>
                  )}
                </>
              )}

              {/* Footer Actions */}
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={loading}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleRestore}
                  disabled={
                    !parsedBackup ||
                    loading ||
                    (mode === 'replace' && confirmWord.trim().toUpperCase() !== 'RESTAURAR')
                  }
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white transition-colors disabled:opacity-50 cursor-pointer ${
                    mode === 'replace'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Restaurando...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-4 w-4" />
                      <span>{mode === 'replace' ? 'Reemplazar Base de Datos' : 'Restaurar Respaldo'}</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
