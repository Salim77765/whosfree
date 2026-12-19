"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_CHAT_LEN, timeAgo, type PublicMessage } from "@/lib/vibes";

const POLL_MS = 8000;

export default function VibeThread({
  vibeId,
  showToast,
}: {
  vibeId: string;
  showToast: (msg: string) => void;
}) {
  const [messages, setMessages] = useState<PublicMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/vibes/${vibeId}/messages`);
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages);
    } catch {
      // keep stale messages
    }
  }, [vibeId]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  // autoscroll to newest on new messages
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/vibes/${vibeId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error ?? "Couldn't send — try again");
        return;
      }
      setDraft("");
      load();
    } catch {
      showToast("Couldn't send — try again");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-4 border-t border-white/5 pt-3">
      <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-white/40">
        Responses{messages.length > 0 ? ` · ${messages.length}` : ""}
      </p>

      {messages.length > 0 && (
        <div
          ref={listRef}
          className="mb-3 max-h-36 space-y-2 overflow-y-auto pr-1"
        >
          {messages.map((m) => (
            <div key={m.id} className={m.mine ? "text-right" : ""}>
              <p
                className={`inline-block max-w-[85%] rounded-2xl px-3 py-1.5 text-left text-sm leading-snug ${
                  m.mine ? "bg-white/15 text-white" : "bg-white/5 text-white/85"
                }`}
              >
                {m.body}
              </p>
              <p className="mt-0.5 px-1 text-[10px] text-white/35">
                {m.displayName ?? "anon"} · {timeAgo(m.ageMin)}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, MAX_CHAT_LEN))}
          onKeyDown={(e) => {
            if (e.key === "Enter") send();
          }}
          placeholder="Say something…"
          className="min-w-0 flex-1 rounded-full bg-white/5 px-4 py-2 text-sm outline-none placeholder:text-white/30 focus:bg-white/10"
        />
        <button
          onClick={send}
          disabled={!draft.trim() || sending}
          className="shrink-0 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-white/90 disabled:opacity-40"
        >
          Send
        </button>
      </div>
    </div>
  );
}
