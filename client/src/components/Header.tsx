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
    <header className="sticky top-0 z-40 border-b border-arcade-border/80 bg-arcade-bg/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-3">
        <button
          onClick={() => {
            soundManager.click();
            onGoHome();
          }}
          className="flex shrink-0 items-center gap-2 text-left group"
          aria-label={t.app.name}
        >
          <div className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-gradient-to-br from-arcade-blue via-arcade-purple to-arcade-coral p-[2px] shadow-glowBlue">
            <div className="flex h-full w-full items-center justify-center rounded-[10px] bg-arcade-bg">
              <Gamepad2 className="h-5 w-5 text-arcade-blue transition-transform group-hover:rotate-12" />
            </div>
          </div>
          <div className={`leading-tight ${showHomeButton ? 'hidden sm:block' : 'block'}`}>
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
              Party<span className="text-arcade-blue">Arcade</span>
            </span>
            <span className="hidden md:block text-[11px] font-medium text-slate-400">{t.app.tagline}</span>
          </div>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2.5">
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
            className={`hidden lg:flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              online
                ? 'border-arcade-lime/40 bg-arcade-lime/10 text-arcade-neon'
                : 'border-arcade-coral/40 bg-arcade-coral/10 text-arcade-coral'
            }`}
          >
            {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span>{online ? t.app.online : t.app.offline}</span>
          </div>

          <button
            onClick={() => {
              soundManager.click();
              onOpenBadges();
            }}
            className="btn-ghost px-2 py-2 text-xs sm:px-3 sm:text-sm"
            aria-label={t.app.badges}
            title={t.app.badges}
          >
            <Award className="h-4 w-4 text-arcade-gold" />
            <span className="font-mono text-xs font-bold text-arcade-gold">{unlockedCount}</span>
          </button>

          <div
            className="flex items-center rounded-xl border border-arcade-border bg-arcade-card p-0.5"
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
                className={`rounded-lg px-2 py-1.5 text-xs font-bold uppercase transition-colors sm:px-2.5 ${
                  language === lang
                    ? 'bg-arcade-blue text-slate-950'
                    : 'text-slate-300 hover:text-white'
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
