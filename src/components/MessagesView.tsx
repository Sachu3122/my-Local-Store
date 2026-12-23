import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  ShieldCheck,
  IndianRupee,
  ArrowLeft,
  Volume2,
} from 'lucide-react';
import type { ChatMessage, Conversation, User } from '../types';
import { apiRequest } from '../lib/api';
import { formatINR, timeAgo } from '../lib/themes';
import type { TranslationDict } from '../lib/i18n';

interface MessagesViewProps {
  user: User;
  initialConversationId?: string | null;
  liveMessage: ChatMessage | null;
  t: TranslationDict;
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  user,
  initialConversationId,
  liveMessage,
  t,
}) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [offerMode, setOfferMode] = useState(false);
  const [offerAmount, setOfferAmount] = useState('');
  const [sending, setSending] = useState(false);
  const [showListOnMobile, setShowListOnMobile] = useState(!initialConversationId);

  // Secure In-App Call State
  const [callActive, setCallActive] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const loadConversations = React.useCallback(async () => {
    try {
      const res = await apiRequest<{ conversations: Conversation[] }>('/api/conversations');
      setConversations(res.conversations);
      if (!activeId && !initialConversationId && res.conversations.length > 0 && window.innerWidth >= 768) {
        setActiveId(res.conversations[0].id);
      }
    } catch {
      setConversations([]);
    }
  }, [activeId, initialConversationId]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (initialConversationId) {
      setActiveId(initialConversationId);
      setShowListOnMobile(false);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!activeId) return;
    apiRequest<{ messages: ChatMessage[] }>(`/api/conversations/${activeId}/messages`)
      .then((res) => setMessages(res.messages))
      .catch(() => setMessages([]));
  }, [activeId]);

  useEffect(() => {
    if (!liveMessage) return;
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === liveMessage.conversationId);
      if (!exists) {
        loadConversations();
        return prev;
      }
      return prev
        .map((c) =>
          c.id === liveMessage.conversationId
            ? { ...c, lastMessage: liveMessage.text, lastMessageAt: liveMessage.createdAt }
            : c
        )
        .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
    });
    if (liveMessage.conversationId === activeId) {
      setMessages((prev) =>
        prev.some((m) => m.id === liveMessage.id) ? prev : [...prev, liveMessage]
      );
    }
  }, [liveMessage, activeId, loadConversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!callActive) return;
    const timer = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [callActive]);

  const activeConv = conversations.find((c) => c.id === activeId) || null;
  const counterpartName = activeConv
    ? user.role === 'buyer'
      ? activeConv.businessName
      : activeConv.buyerName
    : '';
  const counterpartPhone = activeConv
    ? user.role === 'buyer'
      ? activeConv.supplierPhone
      : activeConv.buyerPhone
    : undefined;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId || !text.trim()) return;
    setSending(true);
    try {
      const isOffer = offerMode && Number(offerAmount) > 0;
      const payload = {
        text: isOffer ? `Negotiation offer: ${formatINR(Number(offerAmount))} — ${text.trim()}` : text.trim(),
        type: isOffer ? 'offer' : 'text',
        ...(isOffer ? { offerAmount: Number(offerAmount) } : {}),
      };
      const res = await apiRequest<{ message: ChatMessage }>(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setText('');
      setOfferAmount('');
      setOfferMode(false);
    } finally {
      setSending(false);
    }
  };

  const handleShareContact = async () => {
    if (!activeId) return;
    const res = await apiRequest<{ conversation: Conversation; message: ChatMessage }>(
      `/api/conversations/${activeId}/share-contact`,
      { method: 'POST' }
    );
    setConversations((prev) => prev.map((c) => (c.id === activeId ? { ...c, contactShared: true } : c)));
    setMessages((prev) => [...prev, res.message]);
  };

  const handleEndCall = async () => {
    const mins = Math.floor(callSeconds / 60);
    const secs = callSeconds % 60;
    const label = `${mins}:${String(secs).padStart(2, '0')}`;
    setCallActive(false);
    setCallSeconds(0);
    if (activeId) {
      const res = await apiRequest<{ message: ChatMessage }>(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          text: `Completed secure in-app voice call (${label}).`,
          type: 'call_log',
        }),
      });
      setMessages((prev) => [...prev, res.message]);
    }
  };

  const formatTimer = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="surface-card rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[560px] h-[calc(100dvh-190px)] max-h-[760px]">
      {/* Thread List */}
      <aside
        className={`md:col-span-4 border-r flex flex-col ${showListOnMobile ? 'flex' : 'hidden md:flex'}`}
        style={{ borderColor: 'var(--border-color)' }}
      >
        <div className="px-4 py-3.5 border-b font-semibold text-sm" style={{ borderColor: 'var(--border-color)' }}>
          {t.navMessages} ({conversations.length})
        </div>
        <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-color)' }}>
          {conversations.length === 0 ? (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No conversations yet. Open any product request or bid to start chatting.
            </div>
          ) : (
            conversations.map((c) => {
              const title = user.role === 'buyer' ? c.businessName : c.buyerName;
              const selected = c.id === activeId;
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    setActiveId(c.id);
                    setShowListOnMobile(false);
                  }}
                  className="w-full text-left px-4 py-3.5 transition min-h-[64px]"
                  style={{
                    backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{title}</span>
                    <span className="text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {timeAgo(c.lastMessageAt)}
                    </span>
                  </div>
                  <div className="text-xs truncate mt-0.5" style={{ color: 'var(--accent-text)' }}>
                    {c.requestTitle}
                  </div>
                  <div className="text-xs truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {c.lastMessage}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Chat Panel */}
      <section className={`md:col-span-8 flex flex-col min-h-0 ${!showListOnMobile ? 'flex' : 'hidden md:flex'}`}>
        {!activeConv ? (
          <div className="flex-1 flex items-center justify-center p-8 text-sm" style={{ color: 'var(--text-muted)' }}>
            {t.emptyMessages}
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div
              className="px-4 py-3 border-b flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--border-color)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  onClick={() => setShowListOnMobile(true)}
                  className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{counterpartName}</div>
                  <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                    {activeConv.requestTitle}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeConv.contactShared && counterpartPhone ? (
                  <a
                    href={`tel:${counterpartPhone.replace(/\s+/g, '')}`}
                    className="min-h-[38px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5"
                    style={{ borderColor: 'var(--border-color)', color: 'var(--accent-text)' }}
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline font-mono-num">{counterpartPhone}</span>
                  </a>
                ) : (
                  <button
                    onClick={handleShareContact}
                    className="min-h-[38px] px-3 rounded-lg border text-xs font-medium"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    {t.sharePhone}
                  </button>
                )}

                <button
                  onClick={() => { setCallSeconds(0); setCallActive(true); }}
                  className="btn-primary min-h-[38px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.callInApp}</span>
                </button>
              </div>
            </div>

            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => {
                const mine = m.senderId === user.id;
                if (m.type === 'call_log' || m.type === 'contact_share') {
                  return (
                    <div key={m.id} className="text-center">
                      <span className="inline-block text-xs px-3 py-1 rounded-lg surface-subtle" style={{ color: 'var(--text-secondary)' }}>
                        {m.text} · {timeAgo(m.createdAt)}
                      </span>
                    </div>
                  );
                }
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className="max-w-[82%] rounded-2xl px-4 py-2.5 text-sm space-y-1"
                      style={{
                        backgroundColor: mine ? 'var(--accent)' : 'var(--bg-subtle)',
                        color: mine ? 'var(--accent-fg)' : 'var(--text-primary)',
                      }}
                    >
                      {m.type === 'offer' && m.offerAmount && (
                        <div className="text-xs font-mono-num font-semibold opacity-90">
                          Negotiation Offer · {formatINR(m.offerAmount)}
                        </div>
                      )}
                      <div className="leading-relaxed">{m.text}</div>
                      <div className="text-[10px] opacity-70 text-right">{timeAgo(m.createdAt)}</div>
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="p-3 border-t space-y-2"
              style={{ borderColor: 'var(--border-color)' }}
            >
              {offerMode && (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={offerAmount}
                    onChange={(e) => setOfferAmount(e.target.value)}
                    placeholder="Enter counter-offer amount (₹)"
                    className="input-field flex-1 rounded-lg px-3 py-2 text-sm font-mono-num min-h-[40px]"
                  />
                  <button
                    type="button"
                    onClick={() => setOfferMode(false)}
                    className="text-xs px-2.5 py-2"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Cancel
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOfferMode((v) => !v)}
                  title={t.counterOffer}
                  className="min-h-[42px] min-w-[42px] rounded-xl border flex items-center justify-center shrink-0 transition"
                  style={{
                    borderColor: offerMode ? 'var(--accent)' : 'var(--border-color)',
                    backgroundColor: offerMode ? 'var(--accent-soft)' : 'transparent',
                    color: offerMode ? 'var(--accent-text)' : 'var(--text-secondary)',
                  }}
                >
                  <IndianRupee className="w-4 h-4" />
                </button>
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={offerMode ? 'Add terms for your counter-offer...' : 'Write a message or negotiate delivery...'}
                  className="input-field flex-1 rounded-xl px-4 py-2.5 text-sm min-h-[42px]"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="btn-primary min-h-[42px] px-4 rounded-xl text-sm font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">{t.sendMessage}</span>
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* In-App Secure Masked Call Overlay */}
      {callActive && activeConv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-modal="true">
          <div className="surface-card w-full max-w-xs rounded-3xl p-7 text-center space-y-6 shadow-2xl">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--success)' }}>
                <ShieldCheck className="w-4 h-4" />
                Secure Masked Call
              </div>
              <h3 className="text-xl font-bold">{counterpartName}</h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Phone numbers protected inside Vocal for Local Mart
              </p>
              <div className="font-mono-num text-2xl font-semibold pt-2">
                {formatTimer(callSeconds)}
              </div>
            </div>

            <div className="flex items-center justify-center gap-4">
              <button
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="w-12 h-12 rounded-full border flex items-center justify-center"
                style={{
                  borderColor: muted ? 'var(--accent)' : 'var(--border-color)',
                  backgroundColor: muted ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                }}
              >
                {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <button
                onClick={handleEndCall}
                aria-label="End call"
                className="w-14 h-14 rounded-full bg-red-600 text-white flex items-center justify-center hover:bg-red-700 transition"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
              <button
                onClick={() => setSpeaker((s) => !s)}
                aria-label="Toggle speaker"
                className="w-12 h-12 rounded-full border flex items-center justify-center"
                style={{
                  borderColor: speaker ? 'var(--accent)' : 'var(--border-color)',
                  backgroundColor: speaker ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                }}
              >
                <Volume2 className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
