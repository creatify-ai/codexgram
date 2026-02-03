import * as fs from 'node:fs';
import { config } from './config.js';

export interface ChatState {
  workingDirectory?: string;
  sessionIds: string[];
  currentSessionId?: string;
  forceNew?: boolean;
}

interface StateFile {
  chats: Record<string, ChatState>;
}

const DEFAULT_STATE: StateFile = { chats: {} };

function loadState(): StateFile {
  if (!fs.existsSync(config.STATE_PATH)) return { ...DEFAULT_STATE };
  try {
    const raw = fs.readFileSync(config.STATE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as StateFile;
    if (!parsed || typeof parsed !== 'object' || !parsed.chats) return { ...DEFAULT_STATE };
    return parsed;
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function saveState(state: StateFile): void {
  fs.writeFileSync(config.STATE_PATH, JSON.stringify(state, null, 2));
}

export function getChatState(chatId: number): ChatState {
  const state = loadState();
  const key = String(chatId);
  if (!state.chats[key]) {
    state.chats[key] = { sessionIds: [] };
    saveState(state);
  }
  return state.chats[key];
}

export function updateChatState(chatId: number, patch: Partial<ChatState>): ChatState {
  const state = loadState();
  const key = String(chatId);
  const current = state.chats[key] ?? { sessionIds: [] };
  const next: ChatState = {
    sessionIds: patch.sessionIds ?? current.sessionIds,
    workingDirectory: patch.workingDirectory ?? current.workingDirectory,
    currentSessionId: patch.currentSessionId ?? current.currentSessionId,
    forceNew: patch.forceNew ?? current.forceNew
  };
  state.chats[key] = next;
  saveState(state);
  return next;
}

export function appendSessionId(chatId: number, sessionId: string): ChatState {
  const state = loadState();
  const key = String(chatId);
  const current = state.chats[key] ?? { sessionIds: [] };
  const nextSessions = current.sessionIds.filter((id) => id !== sessionId);
  nextSessions.unshift(sessionId);
  if (nextSessions.length > 20) nextSessions.length = 20;
  const next: ChatState = {
    ...current,
    sessionIds: nextSessions,
    currentSessionId: sessionId
  };
  state.chats[key] = next;
  saveState(state);
  return next;
}

export function clearChatState(chatId: number): ChatState {
  const state = loadState();
  const key = String(chatId);
  const next: ChatState = { sessionIds: [] };
  state.chats[key] = next;
  saveState(state);
  return next;
}
