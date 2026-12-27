/**
 * Pure persistence, tool-summary, and voice-status helpers extracted from
 * `AssistantPanel.tsx`.
 */

import type { VoiceMode, VoiceStatus } from "../../../lib/assistant/voice-session";

/** One rendered line in the conversation transcript. */
export interface Turn {
  /** Stable, monotonic id — used as the React key and to target updates. */
  id: number;
  role: "user" | "assistant" | "tool" | "error";
  text: string;
  /** Tool name for `role === "tool"`. */
  tool?: string;
  /** Whether the fast path routed this call instead of the model. */
  routed?: boolean;
  /** Whether a tool call errored. */
  failed?: boolean;
}

/** Read a persisted string setting, ignoring storage failures. */
export function loadStored(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Persist a string setting; ignore quota/privacy-mode failures. */
export function saveStored(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Best-effort persistence only.
  }
}


const MAX_PERSISTED_TURNS = 160;
const MAX_PERSISTED_TURN_TEXT_CHARS = 12_000;

/** Load the last Map assistant transcript, tolerating stale or edited storage. */
export function loadStoredTurns(key: string): Turn[] {
  const stored = loadStored(key);
  if (!stored) return [];
  try {
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) return [];
    return value.slice(-MAX_PERSISTED_TURNS).flatMap((item): Turn[] => {
      if (!item || typeof item !== "object") return [];
      const candidate = item as Record<string, unknown>;
      const roles: Turn["role"][] = ["user", "assistant", "tool", "error"];
      if (
        typeof candidate.id !== "number" || !Number.isFinite(candidate.id) || candidate.id < 1 ||
        typeof candidate.text !== "string" || !roles.includes(candidate.role as Turn["role"])
      ) return [];
      return [{
        id: Math.floor(candidate.id),
        role: candidate.role as Turn["role"],
        text: candidate.text.slice(0, MAX_PERSISTED_TURN_TEXT_CHARS),
        ...(typeof candidate.tool === "string" ? { tool: candidate.tool.slice(0, 128) } : {}),
        ...(typeof candidate.routed === "boolean" ? { routed: candidate.routed } : {}),
        ...(typeof candidate.failed === "boolean" ? { failed: candidate.failed } : {}),
      }];
    });
  } catch {
    return [];
  }
}

/** Keep a bounded transcript so closing the panel does not lose the Map chat. */
export function saveStoredTurns(key: string, turns: readonly Turn[]): void {
  const bounded = turns.slice(-MAX_PERSISTED_TURNS).map((turn) => ({
    ...turn,
    text: turn.text.length > MAX_PERSISTED_TURN_TEXT_CHARS
      ? turn.text.slice(0, MAX_PERSISTED_TURN_TEXT_CHARS) + "\n[transkrip dipotong]"
      : turn.text,
  }));
  saveStored(key, JSON.stringify(bounded));
}

/** Create an opaque session id accepted by the OpenClaw conversation endpoint. */
export function createAssistantConversationId(): string {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return "chat_" + hex;
}

/** Reuse one OpenClaw thread for this Map panel until the user clears it. */
export function getOrCreateAssistantConversationId(storageKey: string): string {
  const stored = loadStored(storageKey);
  if (stored && /^chat_[a-f0-9]{32}$/i.test(stored)) return stored.toLowerCase();
  const created = createAssistantConversationId();
  saveStored(storageKey, created);
  return created;
}

/** Short human-readable summary of a finished tool call. */
export function describeTool(name: string, input: unknown): string {
  if (name === "run_sql" && input && typeof input === "object") {
    const sql = (input as { sql?: string }).sql;
    if (sql) return sql;
  }
  if (input && typeof input === "object" && Object.keys(input).length > 0) {
    try {
      return JSON.stringify(input);
    } catch {
      return "";
    }
  }
  return "";
}

/**
 * The catalog key describing what voice mode is doing right now.
 */
export function voiceStatusKey(status: VoiceStatus, mode: VoiceMode | null) {
  if (status === "executing") return "assistant.voice.working" as const;
  if (status === "speaking") return "assistant.voice.speaking" as const;
  if (mode === "push-to-talk") return "assistant.voice.releaseToSend" as const;
  return "assistant.voice.listening" as const;
}
