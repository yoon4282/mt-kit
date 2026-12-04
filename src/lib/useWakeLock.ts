import { useEffect, useState } from 'react';

export type WakeLockState = 'unsupported' | 'idle' | 'active' | 'denied';

/**
 * 화면 꺼짐 방지 (Screen Wake Lock API).
 * active 동안 navigator.wakeLock.request('screen') 으로 폰 화면이 자동으로 잠기지 않게 한다.
 * 카톡 확인 등으로 탭을 벗어나면 브라우저가 자동으로 락을 풀기 때문에,
 * visibilitychange 로 다시 보이는 순간 재요청한다. (HTTPS·일부 구형 브라우저에서만 지원 — 미지원이면 조용히 무시)
 */
export function useWakeLock(active: boolean): WakeLockState {
  const [state, setState] = useState<WakeLockState>(() =>
    typeof navigator !== 'undefined' && 'wakeLock' in navigator ? 'idle' : 'unsupported',
  );

  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      // 이미 잡고 있거나, 탭이 보이지 않을 때는 요청할 수 없음 (요청하면 오류)
      if (cancelled || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
      try {
        const s = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void s.release();
          return;
        }
        sentinel = s;
        setState('active');
        // 브라우저가 (탭 전환·절전 등으로) 락을 풀면 상태를 되돌려 다음 visible 때 다시 요청
        s.addEventListener('release', () => {
          if (sentinel === s) sentinel = null;
          if (!cancelled) setState('idle');
        });
      } catch {
        // 절전 모드·권한 정책 등으로 거부됨 — 화면이 꺼질 수 있지만 게임은 계속 가능
        if (!cancelled) setState('denied');
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    // 일부 브라우저는 첫 요청이 사용자 터치 이후에만 허용됨 → 첫 터치 때 한 번 더 시도
    window.addEventListener('pointerdown', onVisible, { once: true });
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pointerdown', onVisible);
      void sentinel?.release();
      sentinel = null;
    };
  }, [active]);

  return active ? state : 'idle';
}
