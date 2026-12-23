import { evaluateWordGuess } from './arcadeLogic';
import type { Language, Player } from '../types';

export function buildWordleShareText(params: {
  guesses: string[];
  target: string;
  won: boolean;
  lang: Language;
  isDaily: boolean;
  dateKey?: string;
}): string {
  const { guesses, target, won, lang, isDaily, dateKey } = params;
  const score = won ? `${guesses.length}/6` : 'X/6';
  const mode = isDaily ? `Daily ${dateKey ?? ''}`.trim() : 'Free Play';
  const rows = guesses.map((g) =>
    evaluateWordGuess(g, target)
      .map((s) => (s === 'correct' ? '🟩' : s === 'present' ? '🟨' : '⬛'))
      .join('')
  );
  return [`PartyArcade Word Puzzle (${lang.toUpperCase()}) · ${mode} · ${score}`, ...rows].join('\n');
}

export function build2048ShareText(params: {
  score: number;
  maxTile: number;
  moves: number;
  isDaily: boolean;
}): string {
  const label = params.isDaily ? 'Daily Challenge' : 'Free Play';
  return `🧩 PartyArcade 2048 (${label})\nScore: ${params.score} · Max Tile: ${params.maxTile} · Moves: ${params.moves}`;
}

export function buildPodiumShareText(players: Player[], title: string): string {
  const sorted = [...players].filter((p) => !p.isSpectator).sort((a, b) => b.score - a.score).slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const lines = sorted.map((p, idx) => `${medals[idx] ?? '🏅'} ${p.name} — ${p.score} pts`);
  return [`🏆 PartyArcade · ${title}`, ...lines].join('\n');
}

export function buildMemoryShareText(params: {
  moves: number;
  seconds: number;
  isDaily: boolean;
}): string {
  const label = params.isDaily ? 'Daily Challenge' : 'Free Play';
  return `🃏 PartyArcade Memory (${label})\nCleared in ${params.moves} moves · ${params.seconds}s`;
}
