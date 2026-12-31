import { Award, Gamepad2, Home, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import { soundManager } from '../utils/soundManager';

interface HeaderProps {
  onGoHome: () => void;
  onOpenBadges: () => void;
  showHomeButton: boolean;
  unlockedCount: number;
}

export function Header({ onGoHome, onOpenBadges, showHomeButton, unlockedCount }: HeaderProps) {
  const { language, setLanguage, t } = useI18n();
  const [muted, setMuted] = useState(soundManager.isMuted());
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const unsubMute = soundManager.subscribeMute(setMuted);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      unsubMute();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleToggleMute = () => {
    const next = soundManager.toggleMute();
    setMuted(next);
    if (!next) soundManager.click();
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#05070f]/75 backdrop-blur-xl shadow-[0_10px_40px_-24px_rgba(0,0,0,0.9)]">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <button
          onClick={() => {
            soundManager.click();
            onGoHome();
          }}
          className="flex shrink-0 items-center gap-2.5 text-left group cursor-pointer"
          aria-label={t.app.name}
        >
          <div className="relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-gradient-to-br from-arcade-blue via-arcade-purple to-arcade-coral p-[1.5px] shadow-[0_0_24px_-4px_rgba(56,189,248,0.55)] transition-transform duration-200 group-hover:scale-105">
            <div className="flex h-full w-full items-center justify-center rounded-[10.5px] bg-[#080c18]">
              <Gamepad2 className="h-5 w-5 text-arcade-blue transition-transform duration-200 group-hover:rotate-12" />
            </div>
          </div>
          <div className={`leading-tight ${showHomeButton ? 'hidden sm:block' : 'block'}`}>
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
              Party
              <span className="bg-gradient-to-r from-sky-300 via-arcade-blue to-violet-300 bg-clip-text text-transparent">
                Arcade
              </span>
            </span>
            <span className="hidden md:block text-[11px] font-medium text-slate-400/90">{t.app.tagline}</span>
          </div>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {showHomeButton && (
            <button
              onClick={() => {
                soundManager.click();
                onGoHome();
              }}
              className="btn-ghost px-2.5 py-2 text-xs sm:px-3 sm:text-sm"
              aria-label={t.app.backHome}
            >
              <Home className="h-4 w-4" />
              <span className="hidden sm:inline">{t.app.backHome}</span>
            </button>
          )}

          <div
            className={`hidden lg:flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-semibold tracking-wide backdrop-blur-md ${
              online
                ? 'border-arcade-neon/25 bg-arcade-neon/[0.08] text-arcade-neon'
                : 'border-arcade-coral/30 bg-arcade-coral/10 text-arcade-coral'
            }`}
          >
            <span className={`live-dot ${online ? 'text-arcade-neon' : 'text-arcade-coral'}`} aria-hidden="true" />
            {online ? <Wifi className="h-3.5 w-3.5 opacity-80" /> : <WifiOff className="h-3.5 w-3.5 opacity-80" />}
            <span>{online ? t.app.online : t.app.offline}</span>
          </div>

          <button
            onClick={() => {
              soundManager.click();
              onOpenBadges();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-2.5 py-2 text-xs font-bold text-amber-300 transition-all hover:border-amber-400/45 hover:bg-amber-400/12 active:scale-[0.97] cursor-pointer sm:px-3 sm:text-sm"
            aria-label={t.app.badges}
            title={t.app.badges}
          >
            <Award className="h-4 w-4 text-arcade-gold" />
            <span className="font-mono text-xs font-bold text-arcade-gold">{unlockedCount}</span>
          </button>

          <div
            className="flex items-center rounded-xl border border-white/[0.09] bg-[#0b1020]/90 p-0.5 shadow-inner"
            role="group"
            aria-label={t.app.languageLabel}
          >
            {(['sv', 'en'] as const).map((lang) => (
              <button
                key={lang}
                onClick={() => {
                  soundManager.click();
                  setLanguage(lang);
                }}
                className={`rounded-lg px-2 py-1.5 text-xs font-bold uppercase transition-all sm:px-2.5 cursor-pointer ${
                  language === lang
                    ? 'bg-gradient-to-b from-sky-300 to-arcade-blue text-slate-950 shadow-[0_2px_10px_-2px_rgba(56,189,248,0.65)]'
                    : 'text-slate-400 hover:text-white'
                }`}
                aria-pressed={language === lang}
              >
                {lang}
              </button>
            ))}
          </div>

          <button
            onClick={handleToggleMute}
            className="btn-ghost p-2 shrink-0"
            aria-label={muted ? t.app.unmute : t.app.mute}
            title={muted ? t.app.unmute : t.app.mute}
          >
            {muted ? <VolumeX className="h-4 w-4 text-arcade-coral" /> : <Volume2 className="h-4 w-4 text-arcade-neon" />}
          </button>
        </div>
      </div>
    </header>
  );
}
