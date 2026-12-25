import { evaluateWordGuess } from './arcadeLogic';
import type { Language, Player } from '../types';

export function buildWordleShareText(params: {
  guesses: string[];
  target: string;
  won: boolean;
  lang: Language;
  uiLang?: Language;
  isDaily: boolean;
  dateKey?: string;
}): string {
  const { guesses, target, won, lang, uiLang = 'en', isDaily, dateKey } = params;
  const isSv = uiLang === 'sv';
  const score = won ? `${guesses.length}/6` : 'X/6';
  const mode = isDaily ? `${isSv ? 'Daglig' : 'Daily'} ${dateKey ?? ''}`.trim() : isSv ? 'Fritt spel' : 'Free Play';
  const title = isSv ? 'PartyArcade Ordpussel' : 'PartyArcade Word Puzzle';
  const rows = guesses.map((g) =>
    evaluateWordGuess(g, target)
      .map((s) => (s === 'correct' ? '🟩' : s === 'present' ? '🟨' : '⬛'))
      .join('')
  );
  return [`${title} (${lang.toUpperCase()}) · ${mode} · ${score}`, ...rows].join('\n');
}

export function build2048ShareText(params: {
  score: number;
  maxTile: number;
  moves: number;
  isDaily: boolean;
  uiLang?: Language;
}): string {
  const isSv = params.uiLang === 'sv';
  const label = params.isDaily
    ? isSv
      ? 'Dagens utmaning'
      : 'Daily Challenge'
    : isSv
      ? 'Fritt spel'
      : 'Free Play';
  return isSv
    ? `🧩 PartyArcade 2048 (${label})\nPoäng: ${params.score} · Högsta bricka: ${params.maxTile} · Drag: ${params.moves}`
    : `🧩 PartyArcade 2048 (${label})\nScore: ${params.score} · Max Tile: ${params.maxTile} · Moves: ${params.moves}`;
}

export function buildPodiumShareText(players: Player[], title: string, uiLang: Language = 'en'): string {
  const ptsUnit = uiLang === 'sv' ? 'p' : 'pts';
  const sorted = [...players].filter((p) => !p.isSpectator).sort((a, b) => b.score - a.score).slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const lines = sorted.map((p, idx) => `${medals[idx] ?? '🏅'} ${p.name} — ${p.score} ${ptsUnit}`);
  return [`🏆 PartyArcade · ${title}`, ...lines].join('\n');
}

export function buildMemoryShareText(params: {
  moves: number;
  seconds: number;
  isDaily: boolean;
  uiLang?: Language;
}): string {
  const isSv = params.uiLang === 'sv';
  const label = params.isDaily
    ? isSv
      ? 'Dagens utmaning'
      : 'Daily Challenge'
    : isSv
      ? 'Fritt spel'
      : 'Free Play';
  return isSv
    ? `🃏 PartyArcade Memory (${label})\nKlarad på ${params.moves} drag · ${params.seconds}s`
    : `🃏 PartyArcade Memory (${label})\nCleared in ${params.moves} moves · ${params.seconds}s`;
}
