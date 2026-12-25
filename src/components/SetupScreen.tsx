import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Globe,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  User,
} from 'lucide-react';
import { STARTING_CASH, ZAMBIA_TOKENS, formatKwacha } from '../data/zambiaBoard';
import { BotDifficulty, HouseRules, PlayerSetupConfig } from '../types/game';
import type { PublicRoomSummary, RoomVisibility } from '../types/online';
import { soundManager } from '../utils/sound';
import { TokenPiece } from './TokenPiece';

interface SetupScreenProps {
  hasSavedGame: boolean;
  onResumeGame: () => void;
  onStartGame: (players: PlayerSetupConfig[], rules: HouseRules) => void;
  onlineNickname: string;
  onChangeOnlineNickname: (name: string) => void;
  publicRooms: PublicRoomSummary[];
  loadingPublicRooms: boolean;
  onlineError: string | null;
  onRefreshPublicRooms: () => void;
  onCreateOnlineRoom: (visibility: RoomVisibility, rules: HouseRules) => void;
  onJoinOnlineRoom: (code: string) => void;
}

const DEFAULT_NAMES = ['Austin', 'Mwamba', 'Zewe', 'Dorcas', 'Michelle', 'Mubanga'];

interface MatchPreset {
  id: string;
  label: string;
  detail: string;
  players: PlayerSetupConfig[];
  rules?: Partial<HouseRules>;
}

const MATCH_PRESETS: MatchPreset[] = [
  {
    id: 'classic',
    label: 'Classic 4',
    detail: 'You + Easy, Med, Hard',
    players: [
      { name: 'Austin', isBot: false, tokenId: ZAMBIA_TOKENS[0].id },
      { name: 'Mwamba', isBot: true, botDifficulty: 'easy', tokenId: ZAMBIA_TOKENS[1].id },
      { name: 'Zewe', isBot: true, botDifficulty: 'medium', tokenId: ZAMBIA_TOKENS[2].id },
      { name: 'Dorcas', isBot: true, botDifficulty: 'hard', tokenId: ZAMBIA_TOKENS[3].id },
    ],
  },
  {
    id: 'duel',
    label: '1v1 Duel',
    detail: 'You vs Hard Tycoon',
    players: [
      { name: 'Austin', isBot: false, tokenId: ZAMBIA_TOKENS[0].id },
      { name: 'Mwamba', isBot: true, botDifficulty: 'hard', tokenId: ZAMBIA_TOKENS[1].id },
    ],
  },
  {
    id: 'tycoon',
    label: 'Tycoon Table',
    detail: 'You vs 3 Hard bots',
    players: [
      { name: 'Austin', isBot: false, tokenId: ZAMBIA_TOKENS[0].id },
      { name: 'Mwamba', isBot: true, botDifficulty: 'hard', tokenId: ZAMBIA_TOKENS[1].id },
      { name: 'Zewe', isBot: true, botDifficulty: 'hard', tokenId: ZAMBIA_TOKENS[2].id },
      { name: 'Dorcas', isBot: true, botDifficulty: 'hard', tokenId: ZAMBIA_TOKENS[4].id },
    ],
  },
  {
    id: 'passplay',
    label: 'Pass & Play',
    detail: '2 local players',
    players: [
      { name: 'Austin', isBot: false, tokenId: ZAMBIA_TOKENS[0].id },
      { name: 'Mwamba', isBot: false, tokenId: ZAMBIA_TOKENS[1].id },
    ],
  },
];

const DIFFICULTY_OPTIONS: Array<{ value: BotDifficulty; label: string }> = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Med' },
  { value: 'hard', label: 'Hard' },
];

export const SetupScreen: React.FC<SetupScreenProps> = ({
  hasSavedGame,
  onResumeGame,
  onStartGame,
  onlineNickname,
  onChangeOnlineNickname,
  publicRooms,
  loadingPublicRooms,
  onlineError,
  onRefreshPublicRooms,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
}) => {
  const [mode, setMode] = useState<'local' | 'online'>('local');
  const [joinCode, setJoinCode] = useState('');
  const [roomVisibility, setRoomVisibility] = useState<RoomVisibility>('private');
  const [players, setPlayers] = useState<PlayerSetupConfig[]>(MATCH_PRESETS[0].players);
  const [activePresetId, setActivePresetId] = useState<string | null>('classic');
  const [openTokenPickerIdx, setOpenTokenPickerIdx] = useState<number | null>(null);
  const [previewTokenId, setPreviewTokenId] = useState<string>(ZAMBIA_TOKENS[0].id);
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);

  const [rules, setRules] = useState<HouseRules>({
    freeParkingJackpot: true,
    exactGoBonus: false,
    fastStart: false,
  });

  useEffect(() => {
    if (mode === 'online') {
      onRefreshPublicRooms();
    }
  }, [mode, onRefreshPublicRooms]);

  const applyPreset = (preset: MatchPreset) => {
    soundManager.playUiTick();
    setPlayers(preset.players.map((p) => ({ ...p })));
    setActivePresetId(preset.id);
    setOpenTokenPickerIdx(null);
    if (preset.rules) {
      setRules((cur) => ({ ...cur, ...preset.rules }));
    }
  };

  const addPlayer = () => {
    if (players.length >= 6) return;
    soundManager.playUiTick();
    const usedTokens = new Set(players.map((p) => p.tokenId));
    const nextToken = ZAMBIA_TOKENS.find((t) => !usedTokens.has(t.id)) ?? ZAMBIA_TOKENS[0];
    const idx = players.length;
    const usedNames = new Set(players.map((p) => p.name.trim().toLowerCase()));
    const nextName =
      DEFAULT_NAMES.find((n) => !usedNames.has(n.toLowerCase())) ?? `Player ${idx + 1}`;
    setPlayers([
      ...players,
      {
        name: nextName,
        isBot: true,
        botDifficulty: 'medium',
        tokenId: nextToken.id,
      },
    ]);
    setActivePresetId(null);
  };

  const removePlayer = (index: number) => {
    if (players.length <= 2) return;
    soundManager.playUiTick();
    setPlayers(players.filter((_, i) => i !== index));
    if (openTokenPickerIdx === index) setOpenTokenPickerIdx(null);
    setActivePresetId(null);
  };

  const updatePlayer = (index: number, patch: Partial<PlayerSetupConfig>) => {
    setPlayers(players.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    setActivePresetId(null);
  };

  const previewToken = ZAMBIA_TOKENS.find((t) => t.id === previewTokenId) ?? ZAMBIA_TOKENS[0];

  return (
    <div className="min-h-dvh mukwa-table-bg flex items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-[1fr_1.18fr] gap-5 lg:gap-6 lg:items-stretch lg:h-[620px] animate-sheet-rise">
        {/* ================= LEFT SHOWCASE COLUMN ================= */}
        <div className="flex flex-col justify-between gap-4 min-h-0">
          {/* Embossed Linen & Mukwa Crest Card */}
          <div className="rounded-2xl overflow-hidden border border-[#f5efe6]/12 bg-[#1b130e] shadow-[0_20px_48px_rgba(0,0,0,0.55)]">
            <div className="linen-center px-6 py-6 sm:py-7 text-center relative border-b border-[#3a2b20]">
              <div className="absolute inset-2.5 border border-[#8c6b48]/25 pointer-events-none rounded-lg" />
              <p className="text-[11px] font-medium text-[#5e4733] mb-2">
                Ten Provinces · Kwacha Edition
              </p>
              <div className="inline-block bg-[#942622] border border-[#4a1210] px-6 py-1.5 shadow-[0_6px_16px_rgba(35,18,10,0.28)] rounded-[3px]">
                <div className="border border-[#e6be8a]/50 px-2.5 py-0.5">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[0.04em] text-[#faf4ea]">
                    Zambia Monopoly
                  </h1>
                </div>
              </div>
              <p className="mt-3 text-xs text-[#4a392a]">
                Trade towns, control provinces, and outsmart tiered AI rivals
              </p>
            </div>

            {/* Quiet Fact Strip */}
            <div className="grid grid-cols-3 divide-x divide-[#f5efe6]/8 border-b border-[#f5efe6]/8 text-center py-3">
              <div>
                <p className="font-mono-num text-sm font-medium text-[#faf4ea]">40</p>
                <p className="text-[11px] text-[#8c7b6b]">Spaces</p>
              </div>
              <div>
                <p className="font-mono-num text-sm font-medium text-[#faf4ea]">10</p>
                <p className="text-[11px] text-[#8c7b6b]">Provinces</p>
              </div>
              <div>
                <p className="font-mono-num text-sm font-medium text-[#faf4ea]">
                  {formatKwacha(STARTING_CASH)}
                </p>
                <p className="text-[11px] text-[#8c7b6b]">Starting cash</p>
              </div>
            </div>

            {/* Cast Pewter & Copper Figurine Showcase */}
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#9c8c7c]">Tabletop figurines</span>
                <span className="text-[#e6d5c3] font-medium">{previewToken.name}</span>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {ZAMBIA_TOKENS.map((t) => {
                  const active = t.id === previewTokenId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        soundManager.playUiTick();
                        setPreviewTokenId(t.id);
                      }}
                      title={t.name}
                      className={`h-11 rounded-xl border flex items-center justify-center cursor-pointer transition-[background-color,border-color] duration-150 ${
                        active
                          ? 'bg-[#2a1d14] border-[#d98a4e]'
                          : 'bg-[#140e0a] border-[#f5efe6]/8 hover:border-[#f5efe6]/20'
                      }`}
                    >
                      <TokenPiece tokenId={t.id} size="sm" ringColor={t.color} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Resume Saved Match */}
          {hasSavedGame && (
            <div className="rounded-2xl bg-[#16241b] border border-[#3d7052]/50 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#eaf5ee]">Saved match</p>
                <p className="text-xs text-[#9cbda8] mt-0.5">
                  Pick up your last table right where you left off
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundManager.unlock();
                  soundManager.playUiTick();
                  onResumeGame();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#236b44] hover:bg-[#2a7d50] text-[#faf4ea] text-xs font-semibold shrink-0 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.7} />
                Resume
              </button>
            </div>
          )}

          {/* Quick Presets */}
          <div className="rounded-2xl bg-[#1b130e] border border-[#f5efe6]/10 p-4 space-y-2.5">
            <p className="text-xs font-medium text-[#c9b8a6]">Quick presets</p>
            <div className="grid grid-cols-2 gap-2">
              {MATCH_PRESETS.map((preset) => {
                const selected = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`text-left px-3 py-2.5 rounded-xl border cursor-pointer transition-[background-color,border-color] duration-150 ${
                      selected
                        ? 'bg-[#2a1d14] border-[#d98a4e]'
                        : 'bg-[#140e0a] border-[#f5efe6]/8 hover:border-[#f5efe6]/20'
                    }`}
                  >
                    <p className="text-xs font-medium text-[#faf4ea] leading-tight">
                      {preset.label}
                    </p>
                    <p className="text-[11px] text-[#8c7b6b] mt-0.5 leading-tight">
                      {preset.detail}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ================= RIGHT TABLE SETUP COLUMN ================= */}
        <div className="rounded-2xl bg-[#1b130e] border border-[#f5efe6]/12 shadow-[0_20px_48px_rgba(0,0,0,0.55)] p-4 sm:p-5 flex flex-col justify-between gap-4 min-h-0">
          {/* Local vs Online Mode Switcher */}
          <div className="grid grid-cols-2 rounded-xl bg-[#140e0a] border border-[#f5efe6]/8 p-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundManager.playUiTick();
                setMode('local');
              }}
              className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                mode === 'local'
                  ? 'bg-[#2a1d14] text-[#faf4ea] border border-[#d98a4e]/45'
                  : 'text-[#8c7b6b] hover:text-[#e8d9c8] border border-transparent'
              }`}
            >
              Local table
            </button>
            <button
              type="button"
              onClick={() => {
                soundManager.playUiTick();
                setMode('online');
              }}
              className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'online'
                  ? 'bg-[#2a1d14] text-[#faf4ea] border border-[#d98a4e]/45'
                  : 'text-[#8c7b6b] hover:text-[#e8d9c8] border border-transparent'
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.6} />
              Online room
            </button>
          </div>

          {mode === 'online' ? (
            <div className="flex flex-col flex-1 min-h-0 justify-between gap-4">
              {/* Nickname + Create / Join */}
              <div className="space-y-3 shrink-0">
                <div className="space-y-1">
                  <label className="text-xs text-[#9c8c7c]" htmlFor="online-nickname">
                    Your display name
                  </label>
                  <input
                    id="online-nickname"
                    type="text"
                    value={onlineNickname}
                    onChange={(e) => onChangeOnlineNickname(e.target.value)}
                    maxLength={18}
                    placeholder="Enter name"
                    className="w-full px-3 py-2 text-sm font-medium bg-[#140e0a] text-[#faf4ea] placeholder-[#7c6d5f] border border-[#f5efe6]/10 rounded-xl focus:outline-none focus:border-[#d98a4e]"
                  />
                </div>

                {/* Create Room Box */}
                <div className="rounded-xl bg-[#140e0a] border border-[#f5efe6]/8 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#e8d9c8]">Create a new table</span>
                    <div className="inline-flex rounded-lg bg-[#1c140f] border border-[#f5efe6]/8 p-0.5">
                      <button
                        type="button"
                        onClick={() => setRoomVisibility('private')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] cursor-pointer transition-colors ${
                          roomVisibility === 'private'
                            ? 'bg-[#2e2017] text-[#faf4ea]'
                            : 'text-[#8c7b6b]'
                        }`}
                      >
                        <Lock className="w-3 h-3" strokeWidth={1.6} /> Private
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomVisibility('public')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] cursor-pointer transition-colors ${
                          roomVisibility === 'public'
                            ? 'bg-[#1b3325] text-[#d9f0e2]'
                            : 'text-[#8c7b6b]'
                        }`}
                      >
                        <Globe className="w-3 h-3" strokeWidth={1.6} /> Public
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      soundManager.unlock();
                      soundManager.playUiTick();
                      onCreateOnlineRoom(roomVisibility, rules);
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#f2e8da] hover:bg-[#faf4ea] text-[#170f0a] font-semibold text-xs cursor-pointer transition-colors"
                  >
                    Create {roomVisibility === 'public' ? 'open table' : 'private room'}
                  </button>
                </div>

                {/* Join by Code */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                    placeholder="Room code (e.g. ZM4821)"
                    className="flex-1 px-3 py-2 text-xs font-mono-num tracking-wider bg-[#140e0a] text-[#faf4ea] placeholder-[#7c6d5f] border border-[#f5efe6]/10 rounded-xl focus:outline-none focus:border-[#d98a4e]"
                  />
                  <button
                    type="button"
                    disabled={joinCode.trim().length < 4}
                    onClick={() => {
                      soundManager.unlock();
                      soundManager.playUiTick();
                      onJoinOnlineRoom(joinCode);
                    }}
                    className="px-4 py-2 rounded-xl bg-[#c47438] hover:bg-[#d48244] disabled:bg-[#2a1f18] disabled:text-[#7c6d5f] text-[#170f0a] font-semibold text-xs cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    Join
                  </button>
                </div>

                {onlineError && <p className="text-xs text-[#e8a49c]">{onlineError}</p>}
              </div>

              {/* Public Open Tables List */}
              <div className="flex flex-col flex-1 min-h-0 gap-2 pt-2 border-t border-[#f5efe6]/8">
                <div className="flex items-center justify-between shrink-0">
                  <span className="text-xs font-medium text-[#c9b8a6]">Open tables</span>
                  <button
                    type="button"
                    onClick={() => {
                      soundManager.playUiTick();
                      onRefreshPublicRooms();
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-[#9c8c7c] hover:text-[#faf4ea] cursor-pointer transition-colors"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${loadingPublicRooms ? 'animate-spin' : ''}`}
                      strokeWidth={1.7}
                    />
                    Refresh
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto thin-scroll pr-1 space-y-1.5">
                  {publicRooms.length === 0 ? (
                    <p className="text-xs text-[#7c6d5f] py-8 text-center">
                      No public open tables waiting right now
                    </p>
                  ) : (
                    publicRooms.map((r) => (
                      <div
                        key={r.code}
                        className="px-3 py-2.5 rounded-xl bg-[#140e0a] border border-[#f5efe6]/8 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num text-xs font-semibold text-[#faf4ea]">
                              {r.code}
                            </span>
                            <span className="text-xs text-[#b8a999] truncate">
                              {r.hostName}&apos;s table
                            </span>
                          </div>
                          <p className="text-[11px] text-[#8c7b6b] font-mono-num mt-0.5">
                            {r.playerCount}/{r.maxPlayers} players
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundManager.unlock();
                            soundManager.playUiTick();
                            onJoinOnlineRoom(r.code);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#236b44] hover:bg-[#2a7d50] text-[#faf4ea] text-xs font-medium cursor-pointer transition-colors shrink-0"
                        >
                          Join
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
          {/* Players Roster (fixed-height scroll region on desktop so layout never shifts) */}
          <div className="flex flex-col flex-1 min-h-0 gap-3">
            <div className="flex items-center justify-between shrink-0">
              <div className="flex items-baseline gap-2">
                <h2 className="font-display text-base font-medium text-[#faf4ea]">Players</h2>
                <span className="font-mono-num text-xs text-[#8c7b6b]">{players.length}/6</span>
              </div>
              {players.length < 6 && (
                <button
                  type="button"
                  onClick={addPlayer}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 bg-[#241912] hover:bg-[#2f2118] text-[#f5efe6] border border-[#f5efe6]/10 rounded-lg cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#d98a4e]" strokeWidth={1.7} />
                  Add player
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto thin-scroll pr-1 space-y-2">
              {players.map((p, idx) => {
                const token = ZAMBIA_TOKENS.find((t) => t.id === p.tokenId) ?? ZAMBIA_TOKENS[0];
                const pickerOpen = openTokenPickerIdx === idx;
                const diff: BotDifficulty = p.botDifficulty ?? 'medium';

                return (
                  <div
                    key={idx}
                    className="rounded-xl bg-[#140e0a] border border-[#f5efe6]/8 p-2 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      {/* Direct Figurine Picker Trigger */}
                      <button
                        type="button"
                        onClick={() => {
                          soundManager.playUiTick();
                          setOpenTokenPickerIdx(pickerOpen ? null : idx);
                        }}
                        title={`Choose figurine (${token.name})`}
                        className={`w-10 h-10 shrink-0 rounded-lg border bg-[#1f1610] hover:bg-[#2a1e16] flex items-center justify-center p-1 cursor-pointer transition-colors ${
                          pickerOpen ? 'border-[#d98a4e]' : ''
                        }`}
                        style={!pickerOpen ? { borderColor: `${token.color}99` } : undefined}
                      >
                        <TokenPiece tokenId={token.id} size="sm" ringColor={token.color} />
                      </button>

                      {/* Player Name Input */}
                      <input
                        type="text"
                        value={p.name}
                        onChange={(e) => updatePlayer(idx, { name: e.target.value })}
                        maxLength={18}
                        className="flex-1 min-w-0 px-2.5 py-2 text-xs sm:text-sm font-medium bg-[#1d140f] text-[#faf4ea] placeholder-[#7c6d5f] border border-[#f5efe6]/8 rounded-lg focus:outline-none focus:border-[#d98a4e]"
                        placeholder={`Player ${idx + 1}`}
                      />

                      {/* Human / AI Toggle */}
                      <button
                        type="button"
                        onClick={() => {
                          soundManager.playUiTick();
                          updatePlayer(idx, {
                            isBot: !p.isBot,
                            botDifficulty: !p.isBot ? (p.botDifficulty ?? 'medium') : undefined,
                          });
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer shrink-0 transition-colors ${
                          p.isBot
                            ? 'bg-[#261b12] border-[#c87d44]/40 text-[#e8be8c]'
                            : 'bg-[#17281e] border-[#3d7052]/50 text-[#9be0b7]'
                        }`}
                      >
                        {p.isBot ? (
                          <Bot className="w-3.5 h-3.5" strokeWidth={1.6} />
                        ) : (
                          <User className="w-3.5 h-3.5" strokeWidth={1.6} />
                        )}
                        <span>{p.isBot ? 'AI' : 'Human'}</span>
                      </button>

                      {/* Remove Player */}
                      <button
                        type="button"
                        onClick={() => removePlayer(idx)}
                        disabled={players.length <= 2}
                        className="p-1.5 text-[#7c6d5f] hover:text-[#e87c74] disabled:opacity-25 cursor-pointer transition-colors shrink-0"
                        aria-label="Remove player"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.6} />
                      </button>
                    </div>

                    {/* Per-Bot Difficulty Segmented Control */}
                    {p.isBot && (
                      <div className="flex items-center justify-between gap-2 pl-12 pr-1">
                        <span className="text-[11px] text-[#8c7b6b]">
                          {diff === 'hard'
                            ? 'Tycoon · EV engine, bridge trades & 3-house rushes'
                            : diff === 'easy'
                              ? 'Casual · relaxed & forgiving'
                              : 'Balanced · fair trades & bids'}
                        </span>
                        <div className="inline-flex rounded-lg bg-[#1c140f] border border-[#f5efe6]/8 p-0.5 shrink-0">
                          {DIFFICULTY_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                soundManager.playUiTick();
                                updatePlayer(idx, { botDifficulty: opt.value });
                              }}
                              className={`px-2 py-0.5 text-[11px] font-medium rounded-md cursor-pointer transition-colors ${
                                diff === opt.value
                                  ? opt.value === 'hard'
                                    ? 'bg-[#942622] text-[#faf4ea]'
                                    : opt.value === 'medium'
                                      ? 'bg-[#c47438] text-[#170f0a]'
                                      : 'bg-[#2a3b31] text-[#d9f0e2]'
                                  : 'text-[#8c7b6b] hover:text-[#e8d9c8]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Inline 6-Figurine Picker Strip */}
                    {pickerOpen && (
                      <div className="grid grid-cols-6 gap-1.5 pt-1.5 border-t border-[#f5efe6]/8">
                        {ZAMBIA_TOKENS.map((t) => {
                          const isSelected = p.tokenId === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                soundManager.playUiTick();
                                updatePlayer(idx, { tokenId: t.id });
                                setPreviewTokenId(t.id);
                                setOpenTokenPickerIdx(null);
                              }}
                              title={t.name}
                              className={`h-10 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#2a1d14] border-[#d98a4e]'
                                  : 'bg-[#1b130e] border-[#f5efe6]/8 hover:border-[#f5efe6]/20'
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

          {/* Compact Table Rules & Primary Start Button pinned cleanly at bottom */}
          <div className="space-y-4 shrink-0">
            <div className="space-y-2.5 pt-3 border-t border-[#f5efe6]/8">
              <h2 className="text-xs font-medium text-[#c9b8a6]">Table rules</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  {
                    key: 'freeParkingJackpot' as const,
                    title: 'Free Parking pot',
                    desc: 'Taxes collect in center',
                  },
                  {
                    key: 'exactGoBonus' as const,
                    title: 'K4,000 exact GO',
                    desc: 'Double salary on GO',
                  },
                  {
                    key: 'fastStart' as const,
                    title: 'Fast start',
                    desc: 'Start with 2 towns',
                  },
                ].map((rule) => {
                  const checked = rules[rule.key];
                  return (
                    <button
                      key={rule.key}
                      type="button"
                      onClick={() => {
                        soundManager.playUiTick();
                        setRules((cur) => ({ ...cur, [rule.key]: !cur[rule.key] }));
                      }}
                      className={`text-left px-3 py-2.5 rounded-xl border cursor-pointer transition-[background-color,border-color] duration-150 ${
                        checked
                          ? 'bg-[#261b13] border-[#d98a4e]/70'
                          : 'bg-[#140e0a] border-[#f5efe6]/8 hover:border-[#f5efe6]/18'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#f5efe6]">{rule.title}</span>
                        <span
                          className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-[#c47438] border-[#c47438] text-[#170f0a]'
                              : 'border-[#f5efe6]/20'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" strokeWidth={2.4} />}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#8c7b6b] mt-0.5">{rule.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary Start Button */}
            <button
              type="button"
              onClick={() => {
                soundManager.unlock();
                soundManager.playUiTick();
                if (hasSavedGame) {
                  setConfirmOverwriteOpen(true);
                  return;
                }
                onStartGame(players, rules);
              }}
              className="w-full py-3 bg-[#f2e8da] hover:bg-[#faf4ea] active:scale-[0.99] text-[#170f0a] font-semibold text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-[background-color,transform] duration-150"
            >
              <Play className="w-4 h-4 fill-current" />
              {hasSavedGame ? 'Start new match' : 'Start match'}
            </button>
          </div>
            </>
          )}
        </div>
      </div>

      {/* ================= OVERWRITE SAVED MATCH GUARDRAIL MODAL ================= */}
      {confirmOverwriteOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setConfirmOverwriteOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#241912] border border-[#c87d44]/50 shadow-[0_24px_56px_rgba(0,0,0,0.75)] overflow-hidden animate-sheet-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#381d17] border-b border-[#b8463e]/35 px-4 py-3 flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#f2b579] shrink-0" strokeWidth={1.8} />
              <h3 className="font-display text-sm font-semibold text-[#faf4ea]">
                Ongoing match saved
              </h3>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-[#d9cab8] leading-relaxed">
                You have an unfinished match in progress. Starting a new match will permanently erase your saved game.
              </p>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    soundManager.unlock();
                    soundManager.playUiTick();
                    setConfirmOverwriteOpen(false);
                    onResumeGame();
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#236b44] hover:bg-[#2a7d50] text-[#faf4ea] font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.8} />
                  Resume saved match
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundManager.unlock();
                    soundManager.playUiTick();
                    setConfirmOverwriteOpen(false);
                    onStartGame(players, rules);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#471e19] hover:bg-[#5c251f] border border-[#b8463e]/45 text-[#f7c5bf] font-semibold text-xs sm:text-sm cursor-pointer transition-colors"
                >
                  Erase saved &amp; start new match
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundManager.playUiTick();
                    setConfirmOverwriteOpen(false);
                  }}
                  className="w-full py-2 px-4 rounded-xl bg-transparent hover:bg-[#f5efe6]/8 text-[#a69584] hover:text-[#faf4ea] font-medium text-xs cursor-pointer transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
