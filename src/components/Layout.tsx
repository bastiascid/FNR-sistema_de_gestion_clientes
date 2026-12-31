'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  ArrowLeftRight,
  FileSpreadsheet,
  Layers,
  HardDriveDownload,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FolderCog,
  RotateCcw,
} from 'lucide-react';
import { getSupabaseBrowser } from '@/lib/supabase-browser';
import {
  BackupMetadata,
  getBackupMetadata,
  runLocalBackup,
} from '@/lib/local-backup';
import RestoreBackupModal from '@/components/RestoreBackupModal';

interface LayoutProps {
  children: React.ReactNode;
  title: string;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return 'Sin respaldos aún';
  try {
    const d = new Date(iso);
    return d.toLocaleString('es-CL', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Reciente';
  }
}

export default function Layout({ children, title }: LayoutProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [backupMeta, setBackupMeta] = useState<BackupMetadata>({
    lastBackupAt: null,
    fileName: null,
    counts: null,
    supportsDirectOverwrite: false,
  });
  const [backingUp, setBackingUp] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    getBackupMetadata().then((meta) => {
      if (active) setBackupMeta(meta);
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshMetadata = async () => {
    const meta = await getBackupMetadata();
    setBackupMeta(meta);
  };

  const handleManualBackup = async (chooseNewFile = false) => {
    if (backingUp || loggingOut) return;
    setBackingUp(true);
    setBackupStatus(null);

    const result = await runLocalBackup({ chooseNewFile, interactive: true });
    setBackingUp(false);

    if (result.cancelled) {
      return;
    }

    if (result.ok) {
      await refreshMetadata();
      const modeText =
        result.mode === 'overwrite'
          ? `Sobrescrito en ${result.fileName}`
          : `Descargado (${result.fileName})`;
      setBackupStatus({
        type: 'success',
        message: `${modeText}${result.totales ? ` · ${result.totales.movimientos} mov.` : ''}`,
      });
      setTimeout(() => setBackupStatus(null), 5000);
    } else {
      setBackupStatus({
        type: 'error',
        message: result.error || 'Error al respaldar',
      });
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setBackupStatus(null);

    // Automatically save/overwrite local backup before closing session
    const backupResult = await runLocalBackup({ interactive: false });

    if (!backupResult.ok && !backupResult.cancelled) {
      const proceed = confirm(
        `No se pudo guardar el respaldo local automático (${backupResult.error || 'error de conexión'}).\n\n¿Deseas cerrar sesión de todas formas?`
      );
      if (!proceed) {
        setLoggingOut(false);
        return;
      }
    } else if (backupResult.ok) {
      await refreshMetadata();
      if (backupResult.mode === 'download') {
        // Give browser a moment to initiate the download before navigating away
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }

    try {
      const supabase = getSupabaseBrowser();
      await supabase.auth.signOut();
    } catch (err) {
      console.error('Error signing out:', err);
    } finally {
      setLoggingOut(false);
      router.push('/login');
      router.refresh();
    }
  };

  const navigation = [
    { name: 'Portal Principal', href: '/', icon: LayoutDashboard },
    { name: 'Clientes', href: '/clientes', icon: Users },
    { name: 'Bitácora de Movimientos', href: '/movimientos', icon: ArrowLeftRight },
    { name: 'Integración SII', href: '/sii', icon: FileSpreadsheet },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 text-slate-900 font-sans">
      {/* Sidebar: hidden on print */}
      <aside className="no-print w-full md:w-64 bg-slate-900 text-slate-100 flex flex-col border-r border-slate-800 flex-shrink-0 md:fixed md:top-0 md:bottom-0 md:left-0 z-30">
        {/* Sidebar Header */}
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="p-2 bg-indigo-600 rounded-lg text-white">
            <Layers className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-bold text-lg leading-tight tracking-wider">FNR 2026</h1>
            <p className="text-xs text-slate-400">Control Administrativo</p>
          </div>
        </div>

        {/* Sidebar Links */}
        <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto">
          {navigation.map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-all duration-200 group ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'}`} />
                {item.name}
              </Link>
            );
          })}
        </nav>

        {/* Local Backup & Logout Controls */}
        <div className="px-4 py-3 border-t border-slate-800 space-y-2 bg-slate-900/80">
          <div className="rounded-lg bg-slate-800/70 border border-slate-700/70 p-2.5 space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleManualBackup(false)}
                disabled={backingUp || loggingOut}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
                title={
                  backupMeta.fileName
                    ? `Sobrescribir archivo local: ${backupMeta.fileName}`
                    : 'Guardar o vincular archivo de respaldo local'
                }
              >
                {backingUp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <HardDriveDownload className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{backingUp ? 'Guardando' : 'Respaldar'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsRestoreModalOpen(true)}
                disabled={backingUp || loggingOut}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md bg-slate-700 hover:bg-amber-600 disabled:opacity-60 text-slate-100 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                title="Restaurar datos desde un archivo de respaldo JSON"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>Restaurar</span>
              </button>
            </div>

            <div className="text-[10px] text-slate-400 leading-snug space-y-0.5">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate">
                  {backupMeta.fileName
                    ? `Archivo: ${backupMeta.fileName}`
                    : backupMeta.supportsDirectOverwrite
                      ? 'Auto-sobrescritura al vincular'
                      : 'Descarga automática al salir'}
                </span>
                {backupMeta.supportsDirectOverwrite && backupMeta.fileName && (
                  <button
                    type="button"
                    onClick={() => handleManualBackup(true)}
                    disabled={backingUp || loggingOut}
                    className="text-indigo-400 hover:text-indigo-300 flex items-center gap-0.5 shrink-0 cursor-pointer"
                    title="Elegir otro archivo local para sobrescribir"
                  >
                    <FolderCog className="h-3 w-3" />
                    <span>Cambiar</span>
                  </button>
                )}
              </div>
              <div className="text-slate-500 truncate">
                Último: {formatShortDate(backupMeta.lastBackupAt)}
                {backupMeta.counts ? ` (${backupMeta.counts.movimientos} mov.)` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut || backingUp}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-rose-600/90 text-slate-300 hover:text-white disabled:opacity-60 text-xs font-semibold transition-colors border border-slate-700/80 cursor-pointer"
            title="Guarda un respaldo local automáticamente y cierra la sesión"
          >
            {loggingOut ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            {loggingOut ? 'Respaldando y saliendo...' : 'Cerrar Sesión (con respaldo)'}
          </button>
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/40 text-center text-xs text-slate-500">
          <p>© 2026 FNR Contable</p>
          <p className="text-[10px] mt-0.5">Versión 2.1 (Supabase Cloud)</p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col md:pl-64 min-h-screen">
        {/* Top Navigation: hidden on print */}
        <header className="no-print h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 md:px-8 z-10 sticky top-0 gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-semibold text-lg text-slate-800 truncate">{title}</h2>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {backupStatus && (
              <div
                className={`hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  backupStatus.type === 'success'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {backupStatus.type === 'success' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{backupStatus.message}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => handleManualBackup(false)}
              disabled={backingUp || loggingOut}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              title="Descargar o sobrescribir respaldo local ahora"
            >
              {backingUp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <HardDriveDownload className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">{backingUp ? 'Respaldando...' : 'Respaldar'}</span>
            </button>

            <div className="hidden sm:flex flex-col text-right">
              <span className="text-sm font-semibold text-slate-700">Administrador FNR</span>
              <span className="text-[10px] text-slate-400">Acceso Completo</span>
            </div>
            <div className="h-9 w-9 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-sm">
              <span className="w-full text-center">AD</span>
            </div>
          </div>
        </header>

        {/* Mobile/tablet backup status banner */}
        {backupStatus && (
          <div
            className={`no-print lg:hidden px-6 py-2 text-xs font-medium flex items-center gap-2 border-b ${
              backupStatus.type === 'success'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {backupStatus.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{backupStatus.message}</span>
          </div>
        )}

        {/* Page Content */}
        <main className="flex-1 p-6 md:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Restore Backup Modal */}
      <RestoreBackupModal
        isOpen={isRestoreModalOpen}
        onClose={() => setIsRestoreModalOpen(false)}
      />
    </div>
  );
}
