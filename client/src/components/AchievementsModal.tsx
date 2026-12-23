import { X } from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';
import type { AchievementId } from '../types';
import { ALL_ACHIEVEMENTS } from '../utils/achievements';

interface AchievementsModalProps {
  open: boolean;
  onClose: () => void;
  unlocked: AchievementId[];
}

export function AchievementsModal({ open, onClose, unlocked }: AchievementsModalProps) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="badges-title"
      onClick={onClose}
    >
      <div
        className="glass-panel max-h-[90dvh] w-full max-w-lg overflow-y-auto p-5 shadow-2xl animate-popIn sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 id="badges-title" className="font-display text-2xl font-bold text-white">
              {t.achievements.title}
            </h2>
            <p className="mt-1 text-sm text-slate-400">{t.achievements.subtitle}</p>
          </div>
          <button
            onClick={onClose}
            className="btn-ghost p-2"
            aria-label={t.app.close}
          >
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
      </div>
    </div>
  );
}
