import { Calendar, Delete, Flame, RotateCcw, Trophy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ShareButton } from '../../components/ShareButton';
import { KEYBOARD_ROWS, WORDLE_WORDS } from '../../data/wordleWords';
import { useI18n } from '../../i18n/LanguageContext';
import type { Language } from '../../types';
import { unlockAchievement } from '../../utils/achievements';
import {
  evaluateWordGuess,
  mergeKeyboardStatuses,
  type LetterStatus,
} from '../../utils/arcadeLogic';
import { getTodayKey, pickDailyIndex } from '../../utils/dailySeed';
import { buildWordleShareText } from '../../utils/shareText';
import { soundManager } from '../../utils/soundManager';
import {
  getStreak,
  isDailyCompletedToday,
  readJson,
  recordDailyCompletion,
  writeJson,
} from '../../utils/storage';

const MAX_GUESSES = 6;
const WORD_LENGTH = 5;

interface WordleStats {
  played: number;
  wins: number;
}

function statsKey(lang: Language) {
  return `partyarcade:wordle:stats:${lang}`;
}
function streakKey(lang: Language) {
  return `partyarcade:wordle:streak:${lang}`;
}
function dailyDoneWordKey(lang: Language, dateKey: string = getTodayKey()) {
  return `partyarcade:wordle:daily:${lang}:${dateKey}`;
}

function seenKey(lang: Language) {
  return `partyarcade:wordle:seen:${lang}`;
}

function pickUnseenWord(lang: Language): string {
  const list = WORDLE_WORDS[lang];
  const seen = readJson<string[]>(seenKey(lang), []);
  const seenSet = new Set(seen);
  let unseen = list.filter((w) => !seenSet.has(w));
  let nextSeen = seen;

  if (unseen.length === 0) {
    // Entire dictionary completed — reset cycle while avoiding immediate repeat
    const last = seen[seen.length - 1];
    unseen = list.filter((w) => w !== last);
    if (unseen.length === 0) unseen = list;
    nextSeen = [];
  }

  const chosen = unseen[Math.floor(Math.random() * unseen.length)];
  writeJson(seenKey(lang), [...nextSeen, chosen].slice(-200));
  return chosen;
}

function pickDailyWord(lang: Language, dateKey?: string): string {
  const list = WORDLE_WORDS[lang];
  return list[pickDailyIndex(list.length, `wordle:${lang}`, dateKey ? new Date(`${dateKey}T12:00:00Z`) : new Date())];
}

function statusTileClass(status?: LetterStatus): string {
  if (status === 'correct') return 'bg-arcade-lime border-arcade-neon text-slate-950';
  if (status === 'present') return 'bg-arcade-gold border-yellow-300 text-slate-950';
  if (status === 'absent') return 'bg-slate-800 border-slate-700 text-slate-400';
  return 'bg-arcade-card border-arcade-border text-white';
}

export function WordleGame() {
  const { language, t } = useI18n();
  const [dictLang, setDictLang] = useState<Language>(language);
  const [dailyMode, setDailyMode] = useState(true);
  const [dailyDateKey, setDailyDateKey] = useState<string>(() => getTodayKey());
  const [target, setTarget] = useState<string>(() => pickDailyWord(language));
  const [guesses, setGuesses] = useState<string[]>([]);
  const [currentGuess, setCurrentGuess] = useState('');
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [shake, setShake] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [stats, setStats] = useState<WordleStats>(() => readJson(statsKey(language), { played: 0, wins: 0 }));
  const [streak, setStreak] = useState(() => getStreak(streakKey(language)));
  const [keyStatuses, setKeyStatuses] = useState<Record<string, LetterStatus>>({});
  const toastTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const hasProgressRef = useRef(false);
  const initializedRef = useRef(false);
  const dailyModeRef = useRef(dailyMode);
  const dailyDateKeyRef = useRef(dailyDateKey);
  hasProgressRef.current = guesses.length > 0 || currentGuess.length > 0;
  dailyModeRef.current = dailyMode;
  dailyDateKeyRef.current = dailyDateKey;

  const clearUiTimers = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearUiTimers(), [clearUiTimers]);

  const resetGame = useCallback(
    (lang: Language, isDaily: boolean) => {
      clearUiTimers();
      setDictLang(lang);
      setDailyMode(isDaily);
      setStats(readJson(statsKey(lang), { played: 0, wins: 0 }));
      setStreak(getStreak(streakKey(lang)));
      setToast(null);
      setShake(false);
      setCurrentGuess('');
      setKeyStatuses({});

      if (isDaily) {
        const dateKey = getTodayKey();
        dailyDateKeyRef.current = dateKey;
        setDailyDateKey(dateKey);
        const word = pickDailyWord(lang, dateKey);
        setTarget(word);
        const saved = readJson<{ guesses: string[]; status: 'playing' | 'won' | 'lost' } | null>(
          dailyDoneWordKey(lang, dateKey),
          null
        );
        if (saved) {
          setGuesses(saved.guesses);
          setStatus(saved.status);
          let kb: Record<string, LetterStatus> = {};
          for (const g of saved.guesses) {
            kb = mergeKeyboardStatuses(kb, g, evaluateWordGuess(g, word));
          }
          setKeyStatuses(kb);
          return;
        }
      } else {
        setTarget(pickUnseenWord(lang));
      }

      setGuesses([]);
      setStatus('playing');
    },
    [clearUiTimers]
  );

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      resetGame(language, true);
      return;
    }
    // Avoid wiping an in-progress board when the user only switches UI language
    if (!hasProgressRef.current) {
      resetGame(language, dailyModeRef.current);
    }
  }, [language, resetGame]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 1600);
  }, []);

  const submitGuess = useCallback(() => {
    if (status !== 'playing') return;
    if (currentGuess.length !== WORD_LENGTH) {
      setShake(true);
      soundManager.wrong();
      showToast(t.arcade.wordle.notEnoughLetters);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = window.setTimeout(() => {
        shakeTimerRef.current = null;
        setShake(false);
      }, 380);
      return;
    }

    const upper = currentGuess.toUpperCase();
    const evalStatuses = evaluateWordGuess(upper, target);
    const nextGuesses = [...guesses, upper];
    const nextKb = mergeKeyboardStatuses(keyStatuses, upper, evalStatuses);
    setGuesses(nextGuesses);
    setKeyStatuses(nextKb);
    setCurrentGuess('');

    const won = upper === target;
    const lost = !won && nextGuesses.length >= MAX_GUESSES;
    const nextStatus = won ? 'won' : lost ? 'lost' : 'playing';

    if (dailyMode) {
      writeJson(dailyDoneWordKey(dictLang, dailyDateKeyRef.current), {
        guesses: nextGuesses,
        status: nextStatus,
      });
    }

    if (won) {
      setStatus('won');
      soundManager.fanfare();
      unlockAchievement('word_wizard');
      const nextStats = { played: stats.played + 1, wins: stats.wins + 1 };
      setStats(nextStats);
      writeJson(statsKey(dictLang), nextStats);
      if (dailyMode) {
        const nextStreak = recordDailyCompletion(
          streakKey(dictLang),
          new Date(`${dailyDateKeyRef.current}T12:00:00Z`)
        );
        setStreak(nextStreak);
        unlockAchievement('daily_streaker');
      }
    } else if (lost) {
      setStatus('lost');
      soundManager.wrong();
      const nextStats = { played: stats.played + 1, wins: stats.wins };
      setStats(nextStats);
      writeJson(statsKey(dictLang), nextStats);
    } else {
      soundManager.pop();
    }
  }, [currentGuess, dailyMode, dictLang, guesses, keyStatuses, showToast, stats, status, t.arcade.wordle.notEnoughLetters, target]);

  const handleKey = useCallback(
    (key: string) => {
      if (status !== 'playing') return;
      if (key === 'ENTER') {
        submitGuess();
        return;
      }
      if (key === 'BACK') {
        setCurrentGuess((g) => g.slice(0, -1));
        soundManager.click();
        return;
      }
      const allowedRegex = dictLang === 'sv' ? /^[A-ZÅÄÖ]$/ : /^[A-Z]$/;
      if (allowedRegex.test(key)) {
        setCurrentGuess((g) => (g.length < WORD_LENGTH ? g + key : g));
        soundManager.click();
      }
    },
    [dictLang, status, submitGuess]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Enter' && (tag === 'BUTTON' || tag === 'A')) return;
      if (e.key === 'Enter') {
        if (e.repeat) return;
        e.preventDefault();
        handleKey('ENTER');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleKey('BACK');
      } else if (e.key.length === 1) {
        const upper = e.key.toUpperCase();
        const allowed = dictLang === 'sv' ? /^[A-ZÅÄÖ]$/ : /^[A-Z]$/;
        if (allowed.test(upper)) {
          e.preventDefault();
          handleKey(upper);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dictLang, handleKey]);

  const winRate = stats.played > 0 ? Math.round((stats.wins / stats.played) * 100) : 0;
  const dailyDone =
    dailyMode && isDailyCompletedToday(streakKey(dictLang), new Date(`${dailyDateKey}T12:00:00Z`));

  return (
    <div className="mx-auto max-w-lg">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">{t.arcade.wordle.title}</h1>
          <p className="text-sm text-slate-400">{t.arcade.wordle.hint}</p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <div className="flex items-center rounded-xl border border-arcade-border bg-arcade-card p-1">
            {(['sv', 'en'] as const).map((lang) => (
              <button
                key={lang}
                aria-pressed={dictLang === lang}
                onClick={() => resetGame(lang, dailyMode)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold uppercase ${
                  dictLang === lang ? 'bg-arcade-purple text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>
          <div className="flex items-center rounded-xl border border-arcade-border bg-arcade-card p-1">
            <button
              aria-pressed={dailyMode}
              onClick={() => resetGame(dictLang, true)}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                dailyMode ? 'bg-arcade-neon text-slate-950' : 'text-slate-300'
              }`}
            >
              <Calendar className="h-3 w-3" />
              {t.arcade.dailyMode}
            </button>
            <button
              aria-pressed={!dailyMode}
              onClick={() => resetGame(dictLang, false)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                !dailyMode ? 'bg-arcade-blue text-slate-950' : 'text-slate-300'
              }`}
            >
              {t.arcade.freePlay}
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="mb-4 grid grid-cols-3 gap-2">
        <div className="glass-panel py-2 text-center">
          <p className="text-[11px] font-semibold uppercase text-slate-400">{t.arcade.wordle.played}</p>
          <p className="font-mono text-lg font-bold text-white">{stats.played}</p>
        </div>
        <div className="glass-panel py-2 text-center">
          <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase text-slate-400">
            <Trophy className="h-3 w-3 text-arcade-gold" />
            {t.arcade.wordle.winRate}
          </p>
          <p className="font-mono text-lg font-bold text-arcade-gold">{winRate}%</p>
        </div>
        <div className="glass-panel py-2 text-center">
          <p className="flex items-center justify-center gap-1 text-[11px] font-semibold uppercase text-slate-400">
            <Flame className="h-3 w-3 text-arcade-coral" />
            {t.app.streak}
          </p>
          <p className="font-mono text-lg font-bold text-arcade-coral">{streak.current}</p>
        </div>
      </div>

      {toast && (
        <div className="mb-2 text-center">
          <span className="inline-block rounded-full bg-arcade-coral px-4 py-1 text-xs font-bold text-slate-950">
            {toast}
          </span>
        </div>
      )}

      {/* Board */}
      <div className="mx-auto mb-4 grid max-w-[295px] gap-1.5 sm:mb-5 sm:max-w-[330px] sm:gap-2" role="grid" aria-label={t.arcade.wordle.gridAria}>
        {Array.from({ length: MAX_GUESSES }).map((_, rowIdx) => {
          const isCurrent = rowIdx === guesses.length && status === 'playing';
          const word = rowIdx < guesses.length ? guesses[rowIdx] : isCurrent ? currentGuess : '';
          const statuses = rowIdx < guesses.length ? evaluateWordGuess(word, target) : null;
          return (
            <div
              key={rowIdx}
              role="row"
              className={`grid grid-cols-5 gap-1.5 sm:gap-2 ${isCurrent && shake ? 'animate-shake' : ''}`}
            >
              {Array.from({ length: WORD_LENGTH }).map((_, colIdx) => {
                const letter = word[colIdx] || '';
                const st = statuses ? statuses[colIdx] : undefined;
                return (
                  <div
                    key={colIdx}
                    role="gridcell"
                    className={`flex aspect-square items-center justify-center rounded-xl border-2 font-display text-2xl font-bold uppercase transition-all ${statusTileClass(st)} ${
                      letter && !st ? 'border-arcade-blue/70 scale-[1.03]' : ''
                    }`}
                  >
                    {letter}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {status !== 'playing' && (
        <div
          className={`mb-4 rounded-2xl border p-4 text-center animate-popIn ${
            status === 'won'
              ? 'border-arcade-neon/50 bg-arcade-neon/10'
              : 'border-arcade-coral/50 bg-arcade-coral/10'
          }`}
        >
          <p className="font-display text-lg font-bold text-white">
            {status === 'won' ? t.arcade.wordle.win : `${t.arcade.wordle.lose} ${target}`}
          </p>
          {dailyDone && <p className="mt-1 text-xs text-slate-300">{t.arcade.wordle.dailyDone}</p>}
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <ShareButton
              getText={() =>
                buildWordleShareText({
                  guesses,
                  target,
                  won: status === 'won',
                  lang: dictLang,
                  uiLang: language,
                  isDaily: dailyMode,
                  dateKey: dailyDateKey,
                })
              }
            />
            <button
              onClick={() => resetGame(dictLang, false)}
              className="btn-primary py-2 text-sm"
            >
              <RotateCcw className="h-4 w-4" />
              {t.arcade.freePlay}
            </button>
          </div>
        </div>
      )}

      {/* Custom On-Screen Keyboard (with Å Ä Ö for Swedish) */}
      <div className="space-y-1.5" role="group" aria-label={t.arcade.wordle.keyboardAria}>
        {KEYBOARD_ROWS[dictLang].map((row, rIdx) => (
          <div key={rIdx} className="flex justify-center gap-1 sm:gap-1.5">
            {row.map((key) => {
              const isAction = key === 'ENTER' || key === 'BACK';
              const st = !isAction ? keyStatuses[key] : undefined;
              const style =
                st === 'correct'
                  ? 'bg-arcade-lime text-slate-950 border-arcade-neon'
                  : st === 'present'
                    ? 'bg-arcade-gold text-slate-950 border-yellow-300'
                    : st === 'absent'
                      ? 'bg-slate-900 text-slate-500 border-slate-800'
                      : 'bg-arcade-card text-slate-100 border-arcade-border hover:border-arcade-blue/60';
              return (
                <button
                  key={key}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handleKey(key);
                  }}
                  aria-label={
                    key === 'BACK'
                      ? t.arcade.wordle.backspace
                      : key === 'ENTER'
                        ? t.arcade.wordle.enter
                        : key
                  }
                  className={`flex h-10 sm:h-11 items-center justify-center rounded-lg border font-bold text-xs sm:text-sm transition-colors active:scale-95 touch-manipulation ${style} ${
                    isAction ? 'px-2 sm:px-3.5 text-[10px] sm:text-xs' : 'flex-1 min-w-0 max-w-[40px]'
                  }`}
                >
                  {key === 'BACK' ? <Delete className="h-4 w-4" /> : key === 'ENTER' ? t.arcade.wordle.enter : key}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
