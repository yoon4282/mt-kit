import type { McAction } from '../game/reducer';
import type { JoinFailCode } from '../game/join';
import type { McView, PublicView, TeamId } from '../types';

/**
 * PeerJS 통신 프로토콜 (단일 출처)
 *
 * 구조: 전광판(호스트)을 중심으로 한 스타형.
 *   참가자 폰 ─┐
 *   참가자 폰 ─┼─▶ 전광판(호스트, peerId = mtmckit-v1-{room}) ◀── MC 폰
 *   참가자 폰 ─┘
 *
 * 게임 상태는 전광판만 가진다. 폰은 명령/입력만 보내고, 스냅샷을 받아 화면에 그린다.
 */

export type Role = 'player' | 'mc';

/** connect() 시 metadata 로 전달 */
export interface ConnMeta {
  role: Role;
  /** 공개 ID (순위표 등에 노출) */
  clientId: string;
  /** 비밀 토큰 — 다른 사람이 같은 clientId 로 접속해 사칭하는 것을 막음 */
  secret: string;
  /** MC 전용 키 (MC QR 에만 포함) */
  key?: string;
}

export type ClientMsg =
  /** pin: 처음 입장할 때 정하는 4자리 숫자 — 다른 기기가 같은 닉네임으로 들어올 때 본인 확인용 */
  | { type: 'JOIN'; name: string; team: TeamId; pin?: string }
  /** 방 나가기: 전광판에서 이 참가자(점수 포함)를 삭제 */
  | { type: 'LEAVE' }
  | { type: 'BUZZ' }
  /** O/X: 'O'|'X', 4지선다: '0'~'3' */
  | { type: 'SUBMIT'; value: string }
  /** 대기 화면 팀 응원 버튼 (폰이 0.3초마다 누른 횟수를 모아서 보냄) */
  | { type: 'CHEER'; taps: number }
  | { type: 'MC_CMD'; action: McAction }
  | { type: 'PING' };

export type HostMsg =
  | { type: 'WELCOME'; role: Role }
  | { type: 'REJECT'; reason: string }
  /** JOIN 요청의 처리 결과 (실패하면 닉네임/PIN 문제 등 사유 포함) */
  | { type: 'JOIN_RESULT'; ok: boolean; code?: JoinFailCode; reason?: string }
  /** MC 가 추방함 */
  | { type: 'KICKED' }
  /**
   * you: 이 폰이 조종하는 참가자 ID (재입장으로 다른 참가자를 이어받았을 수 있음)
   * word: 몸으로 말해요 제시어 — 설명하는 참가자의 폰에만 담아 보냄 (PublicView 에는 없음)
   */
  | { type: 'STATE'; view: PublicView; you?: string; word?: string }
  | { type: 'MC_STATE'; view: McView }
  | { type: 'PONG' };

export const PING_INTERVAL_MS = 3000;
/** 이 시간 동안 PING/PONG 이 없으면 끊긴 것으로 판단 */
export const STALE_AFTER_MS = 10000;
