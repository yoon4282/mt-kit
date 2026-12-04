import { hashPin, isValidPin } from '../lib/pin';
import type { GameState, TeamId } from '../types';

/** 한 참가자를 조종하는 모든 기기 ID (원래 기기 + 재입장으로 이어받은 기기) */
export function devicesOf(s: GameState, playerId: string): string[] {
  return [playerId, ...Object.entries(s.aliases).filter(([, pid]) => pid === playerId).map(([c]) => c)];
}

export type JoinFailCode = 'kicked' | 'name-taken' | 'pin-needed' | 'pin-mismatch' | 'throttled' | 'invalid';

export type JoinDecision =
  | { ok: true; claimId?: string; pinHash?: string }
  | { ok: false; code: JoinFailCode; reason: string };

/** 닉네임별 PIN 틀린 횟수 (같은 닉네임을 노린 무작위 대입 방지) */
export type PinAttempts = Map<string, { fails: number; until: number }>;
export const MAX_PIN_FAILS = 5;
export const PIN_LOCK_MS = 60_000;

export const normName = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '');

/**
 * 입장 요청 판정 (호스트에서 실행). 반환값에 따라 PLAYER_JOIN 을 dispatch 하거나 폰에 실패 사유를 돌려줌.
 *
 *  - 이미 아는 기기(같은 clientId+secret): 닉네임/팀 수정·재접속 → PIN 없이 통과 (기기 자체가 인증됨)
 *  - 새 기기 + 새 닉네임: 4자리 PIN 필수 → 새 참가자 등록
 *  - 새 기기 + 이미 있는 닉네임:
 *      · PIN 이 있는 참가자 → PIN 이 맞아야 점수·팀을 이어받음 (틀리면 거부, 5회 틀리면 1분 잠금)
 *      · PIN 이 없는 참가자(MC 가 초기화했거나 예전 데이터) → 지금 쓰는 기기가 없을 때만, 새 PIN 을 정하며 이어받음
 *      · 봇 닉네임은 항상 거부
 */
export function decideJoin(
  s: GameState,
  clientId: string,
  name: string,
  _team: TeamId,
  pin: string | undefined,
  isActive: (clientId: string) => boolean,
  now: number,
  attempts: PinAttempts,
): JoinDecision {
  if (s.banned?.[clientId]) {
    return { ok: false, code: 'kicked', reason: 'MC 에 의해 퇴장 처리되었어요. 다시 입장하려면 MC 에게 말해 주세요.' };
  }
  const clean = name.trim();
  if (!clean) return { ok: false, code: 'invalid', reason: '닉네임을 입력해 주세요.' };

  const pid = s.aliases[clientId] ?? clientId;
  const self = s.players[pid];
  const norm = normName(clean);
  const other = Object.values(s.players).find((p) => p.id !== pid && normName(p.name) === norm);

  // ── 닉네임이 겹치지 않는 경우 ──
  if (!other) {
    if (self) {
      // 같은 기기의 재접속/수정. 보관 중인 PIN 이 없고(초기화됨) 올바른 PIN 이 오면 다시 설정
      const needsPin = !s.pins?.[self.id] && isValidPin(pin);
      return { ok: true, pinHash: needsPin ? hashPin(pin as string, self.id) : undefined };
    }
    if (!isValidPin(pin)) return { ok: false, code: 'pin-needed', reason: '4자리 숫자 PIN 을 입력해 주세요. (나중에 다시 들어올 때 필요해요)' };
    return { ok: true, pinHash: hashPin(pin, pid) };
  }

  // ── 이미 있는 닉네임 ──
  if (self) return { ok: false, code: 'name-taken', reason: '이미 다른 참가자가 쓰고 있는 닉네임이에요.' };
  if (other.isBot) return { ok: false, code: 'name-taken', reason: '이미 사용 중인 닉네임이에요. 다른 닉네임을 써 주세요.' };

  const lockKey = norm;
  const a = attempts.get(lockKey);
  if (a && a.until > now) {
    return { ok: false, code: 'throttled', reason: `PIN 을 여러 번 틀려 잠시 막혔어요. ${Math.ceil((a.until - now) / 1000)}초 뒤에 다시 시도하세요.` };
  }

  const stored = s.pins?.[other.id];
  if (stored) {
    if (!isValidPin(pin)) return { ok: false, code: 'pin-needed', reason: '이미 있는 닉네임이에요. 처음 정한 4자리 PIN 을 입력하면 점수를 이어받아요.' };
    if (hashPin(pin, other.id) !== stored) {
      const fails = (a?.fails ?? 0) + 1;
      attempts.set(lockKey, fails >= MAX_PIN_FAILS ? { fails: 0, until: now + PIN_LOCK_MS } : { fails, until: 0 });
      return { ok: false, code: 'pin-mismatch', reason: `PIN 이 맞지 않아요. (${Math.max(0, MAX_PIN_FAILS - fails)}번 더 틀리면 잠깐 막혀요)` };
    }
    attempts.delete(lockKey);
    return { ok: true, claimId: other.id };
  }

  // PIN 이 없는 기존 참가자: 지금 쓰는 기기가 있으면 동명이인으로 거부
  if (devicesOf(s, other.id).some((c) => isActive(c))) {
    return { ok: false, code: 'name-taken', reason: '지금 다른 기기에서 쓰고 있는 닉네임이에요. 다른 닉네임을 써 주세요.' };
  }
  if (!isValidPin(pin)) return { ok: false, code: 'pin-needed', reason: '이어받으려면 새로 사용할 4자리 숫자 PIN 을 입력해 주세요.' };
  return { ok: true, claimId: other.id, pinHash: hashPin(pin, other.id) };
}
