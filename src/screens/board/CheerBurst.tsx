import { useEffect, useState } from 'react';
import { TEAM_COLORS, type PublicView } from '../../types';

const PIECES = 36;
const SHOW_MS = 4200;

/** 응원 게이지가 100% 가 되면 전광판 전체에 터지는 축하 이펙트 (팀 색 꽃가루 + 팀 이름) */
export function CheerBurst({ view }: { view: PublicView }) {
  const last = view.cheer.last;
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    // 새로 가득 찬 경우에만 (새로고침 직후 예전 기록으로 다시 터지지 않도록 시각 확인)
    if (!last || Date.now() - last.at > SHOW_MS) return;
    setShown(last.seq);
    const t = window.setTimeout(() => setShown(null), SHOW_MS);
    return () => window.clearTimeout(t);
  }, [last?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!last || shown !== last.seq) return null;
  const team = view.teams.find((t) => t.teamId === last.teamId);
  const color = TEAM_COLORS[last.teamId];
  return (
    <div className="cheer-burst" style={{ ['--team' as string]: color }} aria-live="polite">
      <div className="confetti" aria-hidden>
        {Array.from({ length: PIECES }, (_, i) => (
          <i
            key={i}
            style={{
              left: `${(i * 97) % 100}%`,
              animationDelay: `${(i % 9) * 0.08}s`,
              animationDuration: `${2.2 + (i % 5) * 0.35}s`,
              background: i % 3 === 0 ? '#fff' : i % 3 === 1 ? color : '#ffe347',
            }}
          />
        ))}
      </div>
      <div className="cheer-burst-card">
        <div className="cb-emoji">📣🔥</div>
        <b>{team?.teamName ?? `${last.teamId}팀`} 응원 게이지 MAX!</b>
        <small>MC 님, 보너스 점수 부탁드려요 🙏</small>
      </div>
    </div>
  );
}
