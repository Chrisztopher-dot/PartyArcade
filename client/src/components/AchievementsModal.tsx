import { Download, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import type { AchievementId } from '../types';
import { ALL_ACHIEVEMENTS } from '../utils/achievements';
import { exportProgressBackup, importProgressBackup } from '../utils/storage';

interface AchievementsModalProps {
  open: boolean;
  onClose: () => void;
  unlocked: AchievementId[];
  onProgressImported?: () => void;
}

export function AchievementsModal({ open, onClose, unlocked, onProgressImported }: AchievementsModalProps) {
  const { t } = useI18n();
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    return () => {
      if (prevFocus && prevFocus.isConnected) {
        prevFocus.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  const handleExport = () => {
    const json = exportProgressBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `partyarcade-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMsg({ text: t.achievements.exportDone });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const ok = importProgressBackup(text);
      if (ok) {
        setStatusMsg({ text: t.achievements.importDone });
        onProgressImported?.();
      } else {
        setStatusMsg({ text: t.achievements.importError, isError: true });
      }
    } catch {
      setStatusMsg({ text: t.achievements.importError, isError: true });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#03050c]/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="badges-title"
      onClick={onClose}
    >
      <div
        className="glass-panel relative max-h-[90dvh] w-full max-w-lg overflow-y-auto p-5 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.9)] animate-popIn sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-arcade-gold/70 to-transparent" />
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 id="badges-title" className="font-display text-2xl font-bold text-white">
              {t.achievements.title}
            </h2>
            <p className="mt-1 text-sm text-slate-400">{t.achievements.subtitle}</p>
          </div>
          <button ref={closeBtnRef} onClick={onClose} className="btn-ghost p-2" aria-label={t.app.close}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {ALL_ACHIEVEMENTS.map(({ id, icon }) => {
            const isUnlocked = unlocked.includes(id);
            const info = t.achievements.items[id];
            return (
              <div
                key={id}
                className={`flex items-center gap-3 rounded-xl border p-3 transition-all ${
                  isUnlocked
                    ? 'border-arcade-gold/50 bg-arcade-gold/10'
                    : 'border-arcade-border bg-arcade-card/50 opacity-60'
                }`}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-arcade-bg text-xl">
                  {icon}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-white">{info.name}</p>
                  </div>
                  <p className="text-xs text-slate-300 leading-snug">{info.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-arcade-border pt-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleExport} className="btn-ghost py-1.5 text-xs">
              <Download className="h-3.5 w-3.5 text-arcade-blue" />
              {t.achievements.exportBtn}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-ghost py-1.5 text-xs"
            >
              <Upload className="h-3.5 w-3.5 text-arcade-neon" />
              {t.achievements.importBtn}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleImportFile(e)}
            />
          </div>
          {statusMsg && (
            <p
              className={`text-xs font-semibold ${statusMsg.isError ? 'text-arcade-coral' : 'text-arcade-neon'}`}
              aria-live="polite"
            >
              {statusMsg.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
