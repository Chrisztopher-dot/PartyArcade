import { Monitor, Smartphone, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n/LanguageContext';
import type { Language } from '../types';
import { getSavedProfile, saveProfile } from '../utils/storage';

const AVATARS = ['🎮', '🚀', '👾', '🦊', '🐼', '⚡', '🔥', '🎧', '🌟', '🐱'];

interface HostModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: {
    playerName: string;
    avatar: string;
    language: Language;
    hostIsPlayer: boolean;
  }) => Promise<void>;
  error: string | null;
  busy: boolean;
}

export function HostRoomModal({ open, onClose, onSubmit, error, busy }: HostModalProps) {
  const { t, language } = useI18n();
  const [name, setName] = useState(() => getSavedProfile().name);
  const [avatar, setAvatar] = useState(() => getSavedProfile().avatar || AVATARS[0]);
  const [hostIsPlayer, setHostIsPlayer] = useState(true);
  const [roomLang, setRoomLang] = useState<Language>(language);

  useEffect(() => {
    setRoomLang(language);
  }, [language, open]);

  useEffect(() => {
    if (!open) return;
    const saved = getSavedProfile();
    setName(saved.name);
    setAvatar(saved.avatar || AVATARS[0]);
    const prevFocus = document.activeElement as HTMLElement | null;
    return () => {
      if (prevFocus && prevFocus.isConnected) {
        prevFocus.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose, open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    const trimmed = cleaned || (hostIsPlayer ? t.party.hostBadge : t.app.tvScreenDefault);
    saveProfile({ name: cleaned || getSavedProfile().name, avatar });
    await onSubmit({
      playerName: trimmed,
      avatar,
      language: roomLang,
      hostIsPlayer,
    });
  };

  const errorMessage = error
    ? t.party.errors[error as keyof typeof t.party.errors] || t.party.errors.GENERIC
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#03050c]/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="host-modal-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="glass-panel relative max-h-[90dvh] w-full max-w-md overflow-y-auto p-5 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.9)] animate-popIn sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-arcade-blue/70 to-transparent" />
        <div className="mb-5 flex items-center justify-between">
          <h2 id="host-modal-title" className="font-display text-2xl font-bold text-white">
            {t.home.hostModal.title}
          </h2>
          <button type="button" onClick={onClose} className="btn-ghost p-2" aria-label={t.app.close}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <label htmlFor="host-player-name" className="mb-1.5 block text-sm font-semibold text-slate-200">
          {t.home.hostModal.nameLabel}
        </label>
        <input
          id="host-player-name"
          type="text"
          maxLength={18}
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.home.hostModal.namePlaceholder}
          className="mb-4 w-full rounded-xl border border-arcade-border bg-arcade-card px-4 py-3 text-white placeholder-slate-500 focus:border-arcade-blue"
        />

        <p className="mb-1.5 text-sm font-semibold text-slate-200">{t.home.hostModal.modeLabel}</p>
        <div className="mb-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            aria-pressed={hostIsPlayer}
            onClick={() => setHostIsPlayer(true)}
            className={`rounded-xl border p-3 text-left transition-all ${
              hostIsPlayer
                ? 'border-arcade-blue bg-arcade-blue/15 text-white'
                : 'border-arcade-border bg-arcade-card/60 text-slate-300'
            }`}
          >
            <Smartphone className="mb-1.5 h-5 w-5 text-arcade-blue" />
            <p className="text-sm font-bold">{t.home.hostModal.modePlayer}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">{t.home.hostModal.modePlayerDesc}</p>
          </button>
          <button
            type="button"
            aria-pressed={!hostIsPlayer}
            onClick={() => setHostIsPlayer(false)}
            className={`rounded-xl border p-3 text-left transition-all ${
              !hostIsPlayer
                ? 'border-arcade-coral bg-arcade-coral/15 text-white'
                : 'border-arcade-border bg-arcade-card/60 text-slate-300'
            }`}
          >
            <Monitor className="mb-1.5 h-5 w-5 text-arcade-coral" />
            <p className="text-sm font-bold">{t.home.hostModal.modeTv}</p>
            <p className="mt-0.5 text-[11px] text-slate-400">{t.home.hostModal.modeTvDesc}</p>
          </button>
        </div>

        <p className="mb-1.5 text-sm font-semibold text-slate-200">{t.home.hostModal.roomLangLabel}</p>
        <div className="mb-4 grid grid-cols-2 gap-2">
          {(['sv', 'en'] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              aria-pressed={roomLang === lang}
              onClick={() => setRoomLang(lang)}
              className={`rounded-xl border py-2 text-sm font-bold transition-all ${
                roomLang === lang
                  ? 'border-arcade-neon bg-arcade-neon/15 text-arcade-neon'
                  : 'border-arcade-border bg-arcade-card/60 text-slate-300'
              }`}
            >
              {lang === 'sv' ? '🇸🇪 Svenska' : '🇬🇧 English'}
            </button>
          ))}
        </div>

        <p className="mb-1.5 text-sm font-semibold text-slate-200">{t.home.hostModal.avatarLabel}</p>
        <div className="mb-5 flex flex-wrap gap-1.5">
          {AVATARS.map((em) => (
            <button
              key={em}
              type="button"
              aria-pressed={avatar === em}
              onClick={() => setAvatar(em)}
              className={`flex h-10 w-10 items-center justify-center rounded-xl border text-xl transition-all ${
                avatar === em
                  ? 'border-arcade-blue bg-arcade-blue/20 scale-105'
                  : 'border-arcade-border bg-arcade-card/60 hover:border-slate-500'
              }`}
              aria-label={em}
            >
              {em}
            </button>
          ))}
        </div>

        {errorMessage && (
          <p className="mb-3 rounded-xl border border-arcade-coral/40 bg-arcade-coral/10 px-3 py-2 text-sm text-arcade-coral">
            {errorMessage}
          </p>
        )}

        <button type="submit" disabled={busy} className="btn-primary w-full py-3.5 text-base">
          {busy ? t.app.loading : t.home.hostModal.createBtn}
        </button>
      </form>
    </div>
  );
}

interface JoinModalProps {
  open: boolean;
  initialCode?: string;
  onClose: () => void;
  onSubmit: (data: { roomCode: string; playerName: string; avatar: string }) => Promise<void>;
  error: string | null;
  busy: boolean;
}

export function JoinRoomModal({ open, initialCode = '', onClose, onSubmit, error, busy }: JoinModalProps) {
  const { t } = useI18n();
  const [roomCode, setRoomCode] = useState(initialCode);
  const [name, setName] = useState(() => getSavedProfile().name);
  const [avatar, setAvatar] = useState(() => getSavedProfile().avatar || AVATARS[2]);

  useEffect(() => {
    if (!open) return;
    setRoomCode(initialCode ? initialCode.toUpperCase().slice(0, 4) : '');
  }, [initialCode, open]);

  useEffect(() => {
    if (!open) return;
    const saved = getSavedProfile();
    setName(saved.name);
    setAvatar(saved.avatar || AVATARS[2]);
    const prevFocus = document.activeElement as HTMLElement | null;
    return () => {
      if (prevFocus && prevFocus.isConnected) {
        prevFocus.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose, open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roomCode.trim().length !== 4 || !name.trim()) return;
    saveProfile({ name: name.trim(), avatar });
    await onSubmit({
      roomCode: roomCode.trim().toUpperCase(),
      playerName: name.trim(),
      avatar,
    });
  };

  const errorMessage = error
    ? t.party.errors[error as keyof typeof t.party.errors] || t.party.errors.GENERIC
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#03050c]/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-modal-title"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="glass-panel relative max-h-[90dvh] w-full max-w-md overflow-y-auto p-5 shadow-[0_32px_90px_-20px_rgba(0,0,0,0.9)] animate-popIn sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-arcade-coral/70 to-transparent" />
        <div className="mb-5 flex items-center justify-between">
          <h2 id="join-modal-title" className="font-display text-2xl font-bold text-white">
            {t.home.joinModal.title}
          </h2>
          <button type="button" onClick={onClose} className="btn-ghost p-2" aria-label={t.app.close}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <label htmlFor="join-room-code" className="mb-1.5 block text-sm font-semibold text-slate-200">
          {t.home.joinModal.roomCodeLabel}
        </label>
        <input
          id="join-room-code"
          type="text"
          maxLength={4}
          required
          autoFocus={!initialCode}
          value={roomCode}
          onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          placeholder={t.home.joinModal.roomCodePlaceholder}
          className="mb-4 w-full rounded-xl border border-arcade-border bg-arcade-card px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.35em] text-arcade-blue placeholder-slate-600 focus:border-arcade-blue"
        />

        <label htmlFor="join-player-name" className="mb-1.5 block text-sm font-semibold text-slate-200">
          {t.home.joinModal.nameLabel}
        </label>
        <input
          id="join-player-name"
          type="text"
          maxLength={18}
          required
          autoFocus={Boolean(initialCode)}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.home.joinModal.namePlaceholder}
          className="mb-4 w-full rounded-xl border border-arcade-border bg-arcade-card px-4 py-3 text-white placeholder-slate-500 focus:border-arcade-blue"
        />

        <p className="mb-1.5 text-sm font-semibold text-slate-200">{t.home.joinModal.avatarLabel}</p>
        <div className="mb-4 flex flex-wrap gap-1.5">
          {AVATARS.map((em) => (
            <button
              key={em}
              type="button"
              aria-pressed={avatar === em}
              onClick={() => setAvatar(em)}
              className={`flex h-10 w-10 items-center justify-center rounded-xl border text-xl transition-all ${
                avatar === em
                  ? 'border-arcade-coral bg-arcade-coral/20 scale-105'
                  : 'border-arcade-border bg-arcade-card/60 hover:border-slate-500'
              }`}
              aria-label={em}
            >
              {em}
            </button>
          ))}
        </div>

        <p className="mb-4 text-xs text-slate-400">{t.home.joinModal.spectatorNote}</p>

        {errorMessage && (
          <p className="mb-3 rounded-xl border border-arcade-coral/40 bg-arcade-coral/10 px-3 py-2 text-sm text-arcade-coral">
            {errorMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || roomCode.length !== 4 || !name.trim()}
          className="btn-coral w-full py-3.5 text-base"
        >
          {busy ? t.app.loading : t.home.joinModal.joinBtn}
        </button>
      </form>
    </div>
  );
}
