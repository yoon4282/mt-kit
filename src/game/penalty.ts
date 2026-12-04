import type { QuizKind } from '../data/quiz';
import type { GameState, PenaltyConfig } from '../types';

export const DEFAULT_PENALTY: PenaltyConfig = { on: false, type: 'lock', points: 10, lockSec: 5 };

/** 패널티 설정은 퀴즈 종류별로 따로 보관 (퀴즈 없이 쓰는 자유 버저는 'free') */
export const penaltyKey = (kind: QuizKind | null) => kind ?? 'free';

/** 지금 진행 중인 라운드(퀴즈 종류)의 오답 패널티 설정 */
export function penaltyFor(s: GameState): PenaltyConfig {
  return { ...DEFAULT_PENALTY, ...(s.penalties?.[penaltyKey(s.round.kind)] ?? {}) };
}

export const penaltyText = (p: PenaltyConfig) => (p.type === 'points' ? `오답이면 -${p.points}점` : `오답이면 ${p.lockSec}초 동안 버저 잠금`);
