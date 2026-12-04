import { useEffect, useRef, useState } from 'react';
import type { Player, PublicView, ScoreEvent } from '../../types';

export interface ScoreToast {
  id: string;
  /** "+20점!" 같은 큰 문구 */
  text: string;
  /** "개인 점수" / "우리 팀 점수" */
  sub: string;
  minus: boolean;
}

/** 이 점수 기록이 나(또는 우리 팀)에게 준 점수. 해당 없으면 null */
function pointsFor(ev: ScoreEvent, me: Player): { pts: number; team: boolean } | null {
  if (ev.mode === 'individual') {
    if (!ev.targetIds.includes(me.id)) return null;
    return { pts: ev.perTarget?.[me.id] ?? ev.points, team: false };
  }
  const key = String(me.team);
  if (!ev.targetIds.includes(key)) return null;
  return { pts: ev.perTarget?.[key] ?? ev.points, team: true };
}

/**
 * MC 가 나(개인전) 또는 우리 팀(팀전)에게 점수를 주면 폰 상단에 "+20점!" 토스트를 띄우고 진동.
 *  - 첫 스냅샷에 들어 있는 예전 점수 기록은 알리지 않음 (재접속·새로고침 때 중복 알림 방지)
 *  - [되돌리기]로 예전 기록이 다시 '마지막 기록'이 돼도 이미 본 id 라서 알리지 않음
 */
export function useScoreToast(view: PublicView | null, me: Player | undefined, enabled = true): ScoreToast | null {
  const seen = useRef<Set<string> | null>(null);
  const [toast, setToast] = useState<ScoreToast | null>(null);
  const meRef = useRef(me);
  meRef.current = me;

  const evId = view?.lastAward?.id ?? null;
  // 첫 스냅샷이 도착한 순간에도 효과가 다시 돌아야 '이전 기록'을 기준으로 삼을 수 있음
  const ready = !!view;
  useEffect(() => {
    if (!view) return;
    const ev = view.lastAward;
    if (seen.current === null) {
      seen.current = new Set(ev ? [ev.id] : []);
      return;
    }
    if (!ev || seen.current.has(ev.id)) return;
    seen.current.add(ev.id);
    const who = meRef.current;
    if (!who) return;
    const hit = pointsFor(ev, who);
    if (!hit || hit.pts === 0) return;
    const minus = hit.pts < 0;
    setToast({ id: ev.id, text: `${minus ? '' : '+'}${hit.pts}점${minus ? '' : '!'}`, sub: hit.team ? '우리 팀 점수' : '내 점수', minus });
    if (enabled) navigator.vibrate?.(minus ? 200 : [100, 50, 100]);
  }, [evId, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2.6초 뒤 사라짐
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  return toast;
}
