import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Globe,
  Lock,
  Pencil,
  Play,
  Plus,
  Trash2,
  User,
} from 'lucide-react';
import { ZAMBIA_TOKENS } from '../data/zambiaBoard';
import { getInviteUrl } from '../online/useOnlineRoom';
import type { BotDifficulty } from '../types/game';
import type { ClientMessage, OnlineClientSnapshot } from '../types/online';
import { soundManager } from '../utils/sound';
import { TokenPiece } from './TokenPiece';

interface OnlineLobbyProps {
  room: OnlineClientSnapshot;
  connectionState: string;
  error: string | null;
  onChangeNickname: (name: string) => void;
  onSend: (msg: ClientMessage) => void;
  onLeave: () => void;
}

export const OnlineLobby: React.FC<OnlineLobbyProps> = ({
  room,
  connectionState,
  error,
  onChangeNickname,
  onSend,
  onLeave,
}) => {
  const [copied, setCopied] = useState(false);
  const [showTokenPicker, setShowTokenPicker] = useState(false);
  const [botDiffToAdd, setBotDiffToAdd] = useState<BotDifficulty>('medium');
  const mySeat = room.seats.find((s) => s.seatId === room.yourSeatId);
  const [nameDraft, setNameDraft] = useState<string>(() => mySeat?.name ?? '');
  const [editingName, setEditingName] = useState(false);

  useEffect(() => {
    if (!editingName && mySeat?.name) {
      setNameDraft(mySeat.name);
    }
  }, [mySeat?.name, editingName]);

  const commitName = () => {
    const clean = nameDraft.trim().slice(0, 18);
    setEditingName(false);
    if (!clean) {
      setNameDraft(mySeat?.name ?? '');
      return;
    }
    if (clean !== mySeat?.name) {
      soundManager.playUiTick();
      onChangeNickname(clean);
      onSend({ type: 'UPDATE_SEAT', name: clean });
    }
  };

  const copyInvite = async () => {
    soundManager.playUiTick();
    try {
      await navigator.clipboard.writeText(getInviteUrl(room.code));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="min-h-dvh mukwa-table-bg flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl rounded-2xl bg-[#1b130e] border border-[#f5efe6]/12 shadow-[0_24px_60px_rgba(0,0,0,0.65)] overflow-hidden animate-sheet-rise">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#f5efe6]/8 bg-[#150f0b] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                soundManager.playUiTick();
                onLeave();
              }}
              className="p-1.5 rounded-lg bg-[#231912] hover:bg-[#2f2118] border border-[#f5efe6]/10 text-[#d6c6b6] cursor-pointer transition-colors"
              aria-label="Leave room"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono-num text-base font-semibold tracking-wider text-[#faf4ea]">
                  {room.code}
                </span>
                <span className="text-[11px] text-[#8c7b6b]">
                  {connectionState === 'connected' ? 'Live' : 'Reconnecting'}
                </span>
              </div>
              <p className="text-xs text-[#9c8c7c]">
                {room.visibility === 'public' ? 'Public open table' : 'Private invite room'} ·{' '}
                <span className="font-mono-num">{room.seats.length}/6</span> seated
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {room.isHost && (
              <button
                type="button"
                onClick={() => {
                  soundManager.playUiTick();
                  onSend({
                    type: 'SET_VISIBILITY',
                    visibility: room.visibility === 'public' ? 'private' : 'public',
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#231912] hover:bg-[#2f2118] border border-[#f5efe6]/10 text-xs text-[#e8d9c8] cursor-pointer transition-colors"
              >
                {room.visibility === 'public' ? (
                  <Globe className="w-3.5 h-3.5 text-[#6ed198]" strokeWidth={1.6} />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.6} />
                )}
                <span>{room.visibility === 'public' ? 'Public' : 'Private'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={copyInvite}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2a1d14] hover:bg-[#362519] border border-[#c87d44]/45 text-xs font-medium text-[#f2cfa0] cursor-pointer transition-colors"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#6ed198]" strokeWidth={2} />
              ) : (
                <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
              )}
              <span>{copied ? 'Link copied' : 'Copy invite'}</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {/* Seated Players */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-xs font-medium text-[#c9b8a6]">Seated players</h2>

              {room.isHost && room.seats.length < 6 && (
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex rounded-lg bg-[#140e0a] border border-[#f5efe6]/8 p-0.5">
                    {(['easy', 'medium', 'hard'] as BotDifficulty[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setBotDiffToAdd(d)}
                        className={`px-2 py-0.5 text-[11px] rounded-md cursor-pointer transition-colors ${
                          botDiffToAdd === d
                            ? 'bg-[#c47438] text-[#170f0a] font-medium'
                            : 'text-[#8c7b6b] hover:text-[#e8d9c8]'
                        }`}
                      >
                        {d === 'easy' ? 'Easy' : d === 'hard' ? 'Hard' : 'Med'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      soundManager.playUiTick();
                      onSend({ type: 'ADD_BOT', difficulty: botDiffToAdd });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#231912] hover:bg-[#2f2118] border border-[#f5efe6]/10 text-xs text-[#f5efe6] cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.7} />
                    Add AI
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2">
              {room.seats.map((seat) => {
                const token = ZAMBIA_TOKENS.find((t) => t.id === seat.tokenId) ?? ZAMBIA_TOKENS[0];
                const isMe = seat.seatId === room.yourSeatId;
                const seatIsHost = seat.sessionId === room.hostSessionId;

                return (
                  <div
                    key={seat.seatId}
                    className={`rounded-xl bg-[#140e0a] border p-2.5 space-y-2 ${
                      isMe ? 'border-[#d98a4e]/60' : 'border-[#f5efe6]/8'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          disabled={!isMe}
                          onClick={() => {
                            if (!isMe) return;
                            soundManager.playUiTick();
                            setShowTokenPicker((s) => !s);
                          }}
                          className={`w-10 h-10 rounded-lg border bg-[#1f1610] flex items-center justify-center shrink-0 ${
                            isMe ? 'cursor-pointer hover:bg-[#2b1e16]' : 'cursor-default'
                          }`}
                          style={{ borderColor: `${token.color}99` }}
                          title={isMe ? 'Change your figurine' : token.name}
                        >
                          <TokenPiece tokenId={token.id} size="sm" ringColor={token.color} />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            {isMe && editingName ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  commitName();
                                }}
                                className="flex items-center gap-1.5 min-w-0"
                              >
                                <input
                                  type="text"
                                  value={nameDraft}
                                  onChange={(e) => setNameDraft(e.target.value)}
                                  onBlur={commitName}
                                  maxLength={18}
                                  autoFocus
                                  placeholder="Your nickname"
                                  className="w-36 sm:w-44 px-2 py-0.5 text-sm font-medium bg-[#1f1610] text-[#faf4ea] border border-[#d98a4e] rounded-md focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  onMouseDown={(e) => e.preventDefault()}
                                  className="p-1 rounded bg-[#c47438] text-[#170f0a] cursor-pointer"
                                  aria-label="Save nickname"
                                >
                                  <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                                </button>
                              </form>
                            ) : (
                              <>
                                <span className="text-sm font-medium text-[#faf4ea] truncate">
                                  {seat.name}
                                </span>
                                {isMe && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      soundManager.playUiTick();
                                      setNameDraft(seat.name);
                                      setEditingName(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#231912] hover:bg-[#312218] border border-[#f5efe6]/12 text-[10px] text-[#e6be8a] cursor-pointer transition-colors"
                                    title="Edit your nickname"
                                  >
                                    <Pencil className="w-2.5 h-2.5" strokeWidth={1.8} />
                                    <span>Rename</span>
                                  </button>
                                )}
                              </>
                            )}
                            {seatIsHost && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2a1d14] text-[#e6be8a]">
                                Host
                              </span>
                            )}
                            {isMe && !editingName && (
                              <span className="text-[10px] text-[#8c7b6b]">You</span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#8c7b6b] flex items-center gap-1.5 mt-0.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                seat.connected ? 'bg-[#4fb87d]' : 'bg-[#7c6d5f]'
                              }`}
                            />
                            {seat.isBot
                              ? `AI · ${seat.botDifficulty === 'hard' ? 'Hard' : seat.botDifficulty === 'easy' ? 'Easy' : 'Medium'}`
                              : seat.connected
                                ? 'Connected'
                                : 'Reconnecting'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[#8c7b6b]">
                          {seat.isBot ? (
                            <Bot className="w-4 h-4" strokeWidth={1.6} />
                          ) : (
                            <User className="w-4 h-4" strokeWidth={1.6} />
                          )}
                        </span>
                        {room.isHost && !seatIsHost && (
                          <button
                            type="button"
                            onClick={() => {
                              soundManager.playUiTick();
                              onSend({ type: 'REMOVE_SEAT', seatId: seat.seatId });
                            }}
                            className="p-1.5 text-[#7c6d5f] hover:text-[#e87c74] cursor-pointer transition-colors"
                            aria-label="Remove seat"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.6} />
                          </button>
                        )}
                      </div>
                    </div>

                    {isMe && showTokenPicker && (
                      <div className="grid grid-cols-6 gap-1.5 pt-2 border-t border-[#f5efe6]/8">
                        {ZAMBIA_TOKENS.map((t) => {
                          const takenByOther = room.seats.some(
                            (other) => other.seatId !== seat.seatId && other.tokenId === t.id,
                          );
                          return (
                            <button
                              key={t.id}
                              type="button"
                              disabled={takenByOther}
                              onClick={() => {
                                if (takenByOther) return;
                                soundManager.playUiTick();
                                onSend({ type: 'UPDATE_SEAT', tokenId: t.id });
                                setShowTokenPicker(false);
                              }}
                              title={takenByOther ? `${t.name} (taken)` : t.name}
                              className={`h-10 rounded-lg border flex items-center justify-center transition-colors ${
                                takenByOther
                                  ? 'bg-[#120c08] border-[#f5efe6]/5 opacity-30 cursor-not-allowed'
                                  : seat.tokenId === t.id
                                    ? 'bg-[#2a1d14] border-[#d98a4e] cursor-pointer'
                                    : 'bg-[#1b130e] border-[#f5efe6]/8 hover:border-[#f5efe6]/20 cursor-pointer'
                              }`}
                            >
                              <TokenPiece tokenId={t.id} size="xs" ringColor={t.color} />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Table Rules (editable by host, readable by guests) */}
          <div className="space-y-2 pt-3 border-t border-[#f5efe6]/8">
            <h2 className="text-xs font-medium text-[#c9b8a6]">Table rules</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { key: 'freeParkingJackpot' as const, label: 'Free Parking pot' },
                { key: 'exactGoBonus' as const, label: 'K4,000 exact GO' },
                { key: 'fastStart' as const, label: 'Fast start' },
              ].map((rule) => {
                const active = room.rules[rule.key];
                return (
                  <button
                    key={rule.key}
                    type="button"
                    disabled={!room.isHost}
                    onClick={() => {
                      soundManager.playUiTick();
                      onSend({ type: 'UPDATE_RULES', rules: { [rule.key]: !active } });
                    }}
                    className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 transition-colors ${
                      room.isHost ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      active
                        ? 'bg-[#261b13] border-[#d98a4e]/65 text-[#faf4ea]'
                        : 'bg-[#140e0a] border-[#f5efe6]/8 text-[#9c8c7c]'
                    }`}
                  >
                    <span>{rule.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={2.2} />}
                  </button>
                );
              })}
            </div>
          </div>

          {error && <p className="text-xs text-[#e8a49c]">{error}</p>}

          {room.isHost ? (
            <button
              type="button"
              disabled={room.seats.length < 2}
              onClick={() => {
                soundManager.unlock();
                soundManager.playUiTick();
                onSend({ type: 'START_GAME' });
              }}
              className="w-full py-3 rounded-xl bg-[#f2e8da] hover:bg-[#faf4ea] disabled:bg-[#2d221b] disabled:text-[#7c6d5f] text-[#170f0a] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              {room.seats.length < 2 ? 'Waiting for at least 2 players' : 'Start online match'}
            </button>
          ) : (
            <div className="py-3 px-4 rounded-xl bg-[#140e0a] border border-[#f5efe6]/8 text-center text-xs text-[#b8a999]">
              Waiting for the host to start the match
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
