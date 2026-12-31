import { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/LanguageContext';
import type { PublicC4State, PublicRoomState } from '../../types';
import { soundManager } from '../../utils/soundManager';
import { Leaderboard } from './Leaderboard';

interface ConnectFourPartyViewProps {
  room: PublicRoomState;
  game: PublicC4State;
  playerId: string;
  onMove: (col: number) => void;
  onReturnToLobby: () => void;
  onRematch: () => void;
  onRandomNext: () => void;
}

export function ConnectFourPartyView({
  room,
  game,
  playerId,
  onMove,
  onReturnToLobby,
  onRematch,
  onRandomNext,
}: ConnectFourPartyViewProps) {
  const { t } = useI18n();
  const isHost = room.hostPlayerId === playerId;
  const p1 = room.players.find((p) => p.id === game.player1Id);
  const p2 = room.players.find((p) => p.id === game.player2Id);
  const turnPlayer = game.turnPlayerId === game.player1Id ? p1 : p2;
  const winnerPlayer = game.winnerId ? room.players.find((p) => p.id === game.winnerId) : null;
  const isMyTurn = game.stage === 'playing' && game.turnPlayerId === playerId;
  const isCompetitor = playerId === game.player1Id || playerId === game.player2Id;
  const submittedTurnRef = useRef<string | null>(null);

  useEffect(() => {
    submittedTurnRef.current = null;
  }, [game.turnPlayerId, game.board]);

  const isWinCell = (r: number, c: number) => game.winLine.some(([wr, wc]) => wr === r && wc === c);

  if (game.stage === 'podium') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="glass-panel p-5 text-center" aria-live="polite">
          <p className="font-display text-3xl font-bold text-arcade-neon">
            {game.isDraw
              ? t.party.c4.draw
              : `${winnerPlayer?.avatar ?? ''} ${winnerPlayer?.name ?? ''} ${t.party.c4.blueWins}`}
          </p>
        </div>
        <Leaderboard
          players={room.players}
          isPodium
          isHost={isHost}
          onRematch={onRematch}
          onRandomNext={onRandomNext}
          onReturnToLobby={onReturnToLobby}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="glass-panel flex flex-wrap items-center justify-between gap-2 px-4 py-3" aria-live="polite">
        <div className="flex items-center gap-2 text-sm">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-arcade-blue text-[10px] font-bold text-slate-950">
            ●
          </span>
          <span className="font-bold text-white">
            {p1?.avatar} {p1?.name}
          </span>
          <span className="text-slate-500">vs</span>
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-arcade-coral text-[10px] font-bold text-slate-950">
            ◆
          </span>
          <span className="font-bold text-white">
            {p2?.avatar} {p2?.name}
          </span>
        </div>
        <span className={`text-xs font-bold ${isMyTurn ? 'text-arcade-neon' : 'text-slate-400'}`}>
          {!isCompetitor
            ? t.party.c4.spectating
            : isMyTurn
              ? t.party.c4.yourTurn
              : `${t.party.c4.waitingTurn} ${turnPlayer?.name ?? ''}...`}
        </span>
      </div>

      <div className="rounded-3xl border-2 border-arcade-blue/40 bg-slate-900/90 p-2.5 sm:p-4 shadow-2xl">
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {game.board.map((row, r) =>
            row.map((cell, c) => (
              <button
                key={`${r}-${c}`}
                type="button"
                disabled={!isMyTurn || game.board[0][c] !== 0}
                onClick={() => {
                  if (!isMyTurn || submittedTurnRef.current === `${game.turnPlayerId}:${game.board.flat().filter(Boolean).length}`) return;
                  submittedTurnRef.current = `${game.turnPlayerId}:${game.board.flat().filter(Boolean).length}`;
                  soundManager.pop();
                  onMove(c);
                }}
                aria-label={`${t.party.c4.columnAria} ${c + 1}, R${r + 1}${
                  cell === 1 ? ' (●)' : cell === 2 ? ' (◆)' : ''
                }`}
                className={`flex aspect-square items-center justify-center rounded-full border-2 transition-all ${
                  isWinCell(r, c)
                    ? 'border-white ring-2 ring-arcade-neon scale-105'
                    : 'border-slate-700/70'
                } ${
                  cell === 1
                    ? 'bg-arcade-blue text-slate-950 shadow-glowBlue'
                    : cell === 2
                      ? 'bg-arcade-coral text-slate-950 shadow-glowCoral'
                      : 'bg-arcade-bg hover:bg-slate-800'
                } disabled:cursor-default`}
              >
                {cell === 1 ? (
                  <span className="text-xs font-bold sm:text-sm" aria-hidden="true">
                    ●
                  </span>
                ) : cell === 2 ? (
                  <span className="text-xs font-bold sm:text-sm" aria-hidden="true">
                    ◆
                  </span>
                ) : null}
              </button>
            ))
          )}
        </div>
      </div>

      {isHost && (
        <div className="flex justify-center pt-1">
          <button type="button" onClick={onReturnToLobby} className="btn-ghost text-xs">
            {t.app.returnToLobby}
          </button>
        </div>
      )}
    </div>
  );
}
