import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, Volume2, VolumeX, X } from 'lucide-react';
import { ChatMessage } from '../types/game';
import { soundManager } from '../utils/sound';

interface MobileChatModalProps {
  messages: ChatMessage[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (text: string, isReaction?: boolean) => void;
  quickReactions: readonly string[];
  hasOfflineBots: boolean;
  botsMuted: boolean;
  onToggleMuteBots: () => void;
  onClose: () => void;
}

export const MobileChatModal: React.FC<MobileChatModalProps> = ({
  messages,
  draft,
  onDraftChange,
  onSend,
  quickReactions,
  hasOfflineBots,
  botsMuted,
  onToggleMuteBots,
  onClose,
}) => {
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Track the exact visual viewport so the chat sheet stays pinned cleanly above the mobile keyboard
  const [viewport, setViewport] = useState<{ height: number; offsetTop: number } | null>(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return null;
    return {
      height: Math.round(window.visualViewport.height),
      offsetTop: Math.round(window.visualViewport.offsetTop),
    };
  });

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const syncViewport = () => {
      setViewport({
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
      });
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  // Scroll to newest message when messages arrive or when keyboard resizes viewport
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [messages.length, viewport?.height]);

  const isCompactKeyboard = viewport !== null && viewport.height < 360;

  const submitCurrentDraft = () => {
    const clean = draft.trim();
    if (!clean) return;
    onSend(clean, false);
    // Keep input focused cleanly so keyboard doesn't violently jump on mobile
    inputRef.current?.focus();
  };

  return (
    <div
      className="fixed inset-x-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={
        viewport
          ? { top: `${viewport.offsetTop}px`, height: `${viewport.height}px` }
          : { top: 0, bottom: 0 }
      }
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md flex flex-col overflow-hidden bg-[#201610] border-t sm:border border-[#c87d44]/40 sm:rounded-2xl rounded-t-2xl shadow-[0_24px_56px_rgba(0,0,0,0.75)]"
        style={{
          height: isCompactKeyboard ? '100%' : 'min(82%, 500px)',
          maxHeight: '100%',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`bg-[#18100b] border-b border-[#f5efe6]/10 px-3.5 flex items-center justify-between gap-2 shrink-0 ${
            isCompactKeyboard ? 'py-2' : 'py-2.5'
          }`}
        >
          <span className="font-display font-semibold text-sm text-[#faf4ea] flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.7} />
            Table chat
          </span>
          <div className="flex items-center gap-1.5">
            {hasOfflineBots && (
              <button
                type="button"
                onClick={() => {
                  soundManager.playUiTick();
                  onToggleMuteBots();
                }}
                title={botsMuted ? 'Unmute bot chatter' : 'Mute bot chatter'}
                aria-label={botsMuted ? 'Unmute bot chatter' : 'Mute bot chatter'}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                  botsMuted
                    ? 'bg-[#381d17] border-[#b8463e]/45 text-[#f2a69e]'
                    : 'bg-[#241912] border-[#f5efe6]/10 text-[#b8a999] hover:text-[#faf4ea]'
                }`}
              >
                {botsMuted ? (
                  <VolumeX className="w-3 h-3" strokeWidth={1.8} />
                ) : (
                  <Volume2 className="w-3 h-3" strokeWidth={1.8} />
                )}
                <span>{botsMuted ? 'Muted' : 'Mute bots'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer"
              aria-label="Close chat"
            >
              <X className="w-4.5 h-4.5" strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 min-h-0 overflow-y-auto thin-scroll px-3 py-2.5 space-y-2 overscroll-contain">
          {messages.length === 0 ? (
            <p className="text-xs text-[#7c6d5f] py-6 text-center">
              Send a quick reaction or message to the table
            </p>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className="px-3 py-2 rounded-lg bg-[#160f0a] border border-[#f5efe6]/8 text-xs space-y-0.5"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: m.senderColor }}
                  />
                  <span className="font-medium text-[#e8d9c8]">{m.senderName}</span>
                </div>
                <p
                  className={`break-words select-text ${
                    m.isReaction ? 'text-[#f2cfa0] font-medium' : 'text-[#cfc0b0]'
                  }`}
                >
                  {m.text}
                </p>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        {/* Composer pinned flush above keyboard */}
        <div
          className={`border-t border-[#f5efe6]/10 bg-[#18100b] shrink-0 ${
            isCompactKeyboard ? 'px-2.5 py-2' : 'p-3 space-y-2'
          }`}
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        >
          {/* Hide quick reactions on ultra-short landscape keyboard viewports to preserve typing space */}
          {!isCompactKeyboard && (
            <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll pb-0.5">
              {quickReactions.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => onSend(phrase, true)}
                  className="px-2.5 py-1 rounded-md bg-[#241912] hover:bg-[#312218] active:bg-[#3a281c] border border-[#f5efe6]/10 text-[11px] text-[#e6be8a] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {phrase}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitCurrentDraft();
            }}
            className="flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              inputMode="text"
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect="on"
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              maxLength={140}
              placeholder="Say something..."
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#120c08] border border-[#f5efe6]/15 text-[16px] sm:text-sm text-[#faf4ea] placeholder-[#7c6d5f] focus:outline-none focus:border-[#d98a4e] select-text"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => e.preventDefault()}
              className="w-10 h-10 rounded-xl bg-[#c47438] hover:bg-[#d48244] active:scale-95 disabled:opacity-35 text-[#170f0a] flex items-center justify-center cursor-pointer transition-all shrink-0 touch-manipulation"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" strokeWidth={2} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
