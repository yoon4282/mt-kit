import { load, remove, save } from './storage';
import { TEAM_IDS, type TeamId } from '../types';

/**
 * 참가자 폰의 입장 정보 (localStorage). 새로고침·카톡 갔다 오기·브라우저 재시작 후에도 자동으로 다시 입장하게 함.
 * 방 코드 · 닉네임 · 팀 · PIN · 참가자 ID 를 저장한다. (PIN 은 사용자가 요청한 대로 이 기기에 저장 — 자동 복구용)
 */
export interface PlayerSession {
  room: string;
  name: string;
  team: TeamId;
  /** 처음 입장할 때 정한 4자리 PIN. 예전 데이터(PIN 도입 전)는 없을 수 있음 */
  pin?: string;
  /** 전광판이 알려 준 내 참가자 ID */
  playerId?: string;
  savedAt: number;
  lastActive: number;
}

const KEY = 'mtkit.session';
/** 행사가 끝난 지 오래된 세션은 버림 */
const TTL_MS = 24 * 60 * 60 * 1000;

/** 이 방의 저장된 세션 (없거나 다른 방·만료·손상된 데이터면 지우고 null) */
export function loadSession(room: string): PlayerSession | null {
  const s = load<PlayerSession>(KEY);
  if (s) {
    const valid =
      s.room === room &&
      typeof s.name === 'string' &&
      s.name.trim().length > 0 &&
      TEAM_IDS.includes(s.team) &&
      (s.pin === undefined || /^\d{4}$/.test(s.pin)) &&
      Date.now() - (s.lastActive ?? s.savedAt ?? 0) < TTL_MS;
    if (valid) return s;
    clearSession();
  }
  // 예전 버전(프로필만 저장)에서 이어받기
  const legacy = load<{ name: string; team: TeamId }>(`mtkit.profile.${room}`);
  if (legacy?.name && TEAM_IDS.includes(legacy.team)) {
    const now = Date.now();
    return { room, name: legacy.name, team: legacy.team, savedAt: now, lastActive: now };
  }
  return null;
}

export function saveSession(s: Omit<PlayerSession, 'savedAt' | 'lastActive'> & Partial<Pick<PlayerSession, 'savedAt' | 'lastActive'>>) {
  const now = Date.now();
  save(KEY, { ...s, savedAt: s.savedAt ?? now, lastActive: now } satisfies PlayerSession);
}

/** 마지막으로 쓴 시각 갱신 (만료 판단용) */
export function touchSession(room: string) {
  const s = load<PlayerSession>(KEY);
  if (s && s.room === room) save(KEY, { ...s, lastActive: Date.now() });
}

export function clearSession(room?: string) {
  remove(KEY);
  if (room) remove(`mtkit.profile.${room}`);
}
