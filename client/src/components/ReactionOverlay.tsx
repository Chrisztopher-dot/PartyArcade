import { useI18n } from '../i18n/LanguageContext';
import type { FloatingReaction } from '../types';
import { soundManager } from '../utils/soundManager';

const EMOJIS = ['🎉', '🔥', '😂', '👏', '😱', '❤️', '🤔', '🚀'];

export function ReactionOverlay({ reactions }: { reactions: FloatingReaction[] }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-hidden="true">
      {reactions.map((r) => (
        <div
          key={r.id}
          className="absolute bottom-20 -translate-x-1/2 flex flex-col items-center animate-floatUp"
          style={{ left: `${r.x}%` }}
        >
          <span className="text-4xl drop-shadow-lg sm:text-5xl">{r.emoji}</span>
          <span className="mt-1 rounded-full bg-slate-950/80 px-2 py-0.5 text-[11px] font-semibold text-white">
            {r.playerName}
            {r.isSpectator ? ' 👀' : ''}
          </span>
        </div>
      ))}
    </div>
  );
}

export function ReactionBar({ onReact }: { onReact: (emoji: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-arcade-border bg-arcade-surface/90 p-2 sm:flex-row sm:gap-2">
      <span className="px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        {t.party.sendReaction}
      </span>
      <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-center">
        {EMOJIS.map((emoji) => (
          <button
            key={emoji}
            onClick={() => {
              soundManager.pop();
              onReact(emoji);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-arcade-card text-xl transition-transform hover:scale-110 hover:bg-arcade-border active:scale-95"
            aria-label={`${t.party.sendReaction} ${emoji}`}
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
