# 인수인계 — MT·동아리 레크 MC 키트

> 마지막 정리: 2026-12-04 · 저장소: https://github.com/yoon4282/mt-kit (`main`) · 배포: GitHub Pages `https://yoon4282.github.io/mt-kit/`

## 1. 한눈에 보기

대학 수업 프로젝트. **백엔드·DB 없이** 정적 호스팅(GitHub Pages / Vercel)만으로 동작하는 레크리에이션 MC 도구입니다.
브라우저끼리 PeerJS(WebRTC)로 직접 통신하고, 외부 AI API는 쓰지 않습니다. (공용 PeerJS 시그널링 서버만 연결 중개에 사용)

| 화면 | 주소 | 역할 |
|---|---|---|
| 전광판(호스트) | `/` | 프로젝터. QR·문제·타이머·버저 순서·순위표 + 하단 접이식 MC 패널(폰 없이 혼자 시연 가능) |
| MC 리모컨 | `?role=mc&room=방ID&key=MC키` | MC 폰. 비밀 정답·배점·진행 컨트롤 |
| 참가자 | `?room=방ID` | 닉네임·팀(2~8팀, MC 설정) 선택 후 버저/답 제출 · 대기 중엔 팀 응원 |

- **점수 규칙:** 개인전 점수(`personalScore`)와 팀전 점수(`teamScore`)는 완전히 별개. 모드(개인전/팀전)에 따라 한쪽에만 누적됩니다.
- **MC 배점:** +10/+20/+30/+50/−10 프리셋 + 직접 입력.

## 2. 실행 · 검증 · 배포

```powershell
npm install
npm run dev        # http://localhost:5173 (폰 테스트는 같은 와이파이의 Network 주소로 전광판을 열 것)
npm run build      # tsc --noEmit && vite build → dist/
```

- 테스트 러너는 없습니다. 로직 검증은 임시 스크립트를 `esbuild`로 번들해 node로 실행하는 방식을 썼습니다(예: reducer 액션 시뮬레이션, 문제 데이터 개수·중복 검사). `npm run build`(타입 검사 포함)는 항상 통과해야 합니다.
- 개발 모드에서는 `window.__quizReport` 로 문제 데이터 검증 결과를 볼 수 있습니다(`src/data/quizzes/index.ts` `validateQuizzes`).
- **배포:** `.github/workflows/deploy.yml` 이 `main` push 시 빌드·배포합니다. 저장소 **Settings → Pages → Source 가 `GitHub Actions`** 여야 합니다(`Deploy from a branch` 이면 소스 index.html 이 그대로 서빙되어 흰 화면). Vercel 도 `vercel` import 만으로 동작(`base: './'`).
- 전광판을 `localhost` 로 열면 QR 이 localhost 주소가 되어 폰에서 접속 불가 → 배포 주소나 PC 의 LAN IP 로 열 것.

## 3. 아키텍처

- **전광판이 유일한 상태 권위자.** `src/game/reducer.ts` 의 `gameReducer` 가 모든 규칙을 처리하고, 상태 변경마다 `toPublicView`(참가자용) / `toMcView`(MC용, 비밀 정답 포함)를 만들어 PeerJS 로 브로드캐스트합니다 (`src/net/hostPeer.ts`).
- 호스트 Peer ID 는 방 코드 기반, MC 는 `key` 가 맞아야 `MC_CMD` 가 허용됩니다 (`isMcAction` 화이트리스트).
- 전광판 상태는 localStorage 에 저장돼 새로고침해도 복구됩니다. 참가자는 같은 기기/같은 닉네임이면 점수를 이어받습니다.
- **MC 콘솔 재사용:** `QuizControl` + `ControlPanel` + `SecretSheet` 를 전광판 하단 패널과 MC 폰(`McRemote`)이 같은 컴포넌트로 씁니다. 차이는 `send` 뿐(전광판=dispatch 직접, 폰=PeerJS).
- 시연용 가짜 참가자 봇: `src/game/bots.ts` (전광판 패널 → 🛠 도구). 실제 액션(`PLAYER_JOIN`/`BUZZ`/`SUBMIT`)을 reducer 에 직접 넣습니다.

### 폴더 지도

```
src/
  types.ts                 도메인·네트워크 타입 (GameState, PublicView, McView, RoundState …)
  config.ts                카카오 공유 JS 키 (공개용 키)
  game/reducer.ts          게임 상태 머신·점수 규칙 (McAction 목록 = MC 가 보낼 수 있는 명령)
  game/selectors.ts        PublicView/McView 생성 (여기서 정답·가사·원본 그림을 MC 뷰에만 넣음)
  game/bots.ts             시연용 봇
  net/                     PeerJS 호스트/클라이언트/프로토콜
  data/quiz.ts             문제 스키마 + 작성 도우미(cho, buzz, ox, choice, song, zoomQ, lyricQ)
  data/quizzes/*.ts        종류별 문제 (index.ts 에 QUIZ_TYPES 등록·검증)
  data/zoomArt*.ts         줌인 SVG 대체 그림(사진 로딩 실패 시 사용)
  data/zoomPhotos.ts       줌인 실제 사진 100장 URL·출처·확대 초점 (withPhoto)
  audio/                   Web Audio 효과음(sfx.ts), 유튜브 숨김 재생(youtube.ts)
  components/              QuizControl, ControlPanel, SecretSheet, ZoomFrame, Leaderboard …
  screens/board|mc|player  3개 화면 (board 에는 MusicPlayer, TtsSpeaker, Stage, Podium)
CREDITS.md                 줌인 사진 출처 목록(저작자·라이선스·링크)
```

## 4. 퀴즈 종류 (10종 · 810문제)

| 종류 | kind | 입력 | 내용 |
|---|---|---|---|
| 초성 | `chosung` | 버저 | 4개 카테고리 × 20 (예능 스타일, 해설·MC 드립·인정 답안 포함) |
| OX | `ox` | O/X | 4 × 20 |
| 4지선다 | `choice` | 1~4 | 4 × 20, 정답 공개 시 스피드 자동 채점 |
| 이모지 | `emoji` | 버저 | 4 × 20 |
| 스피드 버저 | `speed` | 버저 | 4 × 20 (넌센스·아재개그·줄임말·숫자 상식 / 속담·사자성어는 이어말하기로 이동) |
| 이어말하기 | `relay` | 버저 | 4 × 20 (`relay(앞, 뒤)` 도우미, 힌트 자동) |
| 몸으로 말해요 | `body` | 설명자 폰 + 타이머 | 4 × 20 (`bodyQ(제시어, 연기 팁)`) |
| 1초 음악 | `music` | 버저 | K-POP 100곡, 유튜브 숨김 재생(구간 1/3/5초), 3단계 힌트 |
| **줌인** | `zoom` | 버저 | **5개 주제 × 20 = 100문제** (브랜드 로고·음식·동물·생활 사물·연예인 얼굴) |
| **가사 낭독** | `tts` | 버저 | K-POP 50곡 (카테고리 1개) |

### 줌인 (최근 작업)
- 전광판에 사진을 **400% → 200% → 100%** 로 보여 줌. MC 폰: [↔ 범위 넓히기], [🖼 전체 공개], [↺ 400%로], 권장 배점(+30/+20/+10) 강조. 원본 사진·정답은 MC 정답지에만.
- 이미지는 **위키미디어 커먼즈 외부 URL**(사용자 선택). 로딩 실패 시 직접 그린 SVG, SVG 도 없으면 "사진을 불러오지 못했어요" 안내 카드(`PLACEHOLDER_ART`)가 나옵니다. 정답 공개 화면·MC 정답지에 출처 표기.
- 문제 추가: `src/data/zoomPhotos.ts` 의 `PHOTOS` 에 `{ src, fit('cover'|'contain'), credit, page, fx, fy }` 추가 → `zoom.ts` 에서 `zoomQ(answer, withPhoto('키', PLACEHOLDER_ART), 해설, [인정 답], 힌트)`. `fx/fy`(0~100%)는 400% 때 보일 중심 — 정사각형 프레임(cover/contain 적용 후) 기준이라 확대된 모습을 직접 보고 정하세요.
- 새 사진을 찾을 때는 Commons API(`action=query`, `iiurlwidth=960`)로 라이선스(PD/CC0/CC BY/CC BY-SA)를 확인했습니다. **요청이 잦으면 429** 가 나오니 천천히(요청 간 1.5초+) 호출하세요.

### 가사 낭독 (TTS)
- MC: [가사 낭독 재생] [다시 듣기] [느리게 0.8배속] [빠르게 1.3배속]. 전광판 스피커에서 `speechSynthesis` 가 낮은 억양으로 읽고, 화면에는 **음파 애니메이션만**(가사 텍스트 비표시).
- 이후 개선(원격 PR #2·#4): [문제 공개 + 시작] 1초 뒤 **자동 낭독**, 1초 음악처럼 **낭독이 끝나면(`TTS_ENDED`) 버저가 열림**(재생 중엔 닫힘), 3단계 힌트(없음 +30 → 가수·연도 +20 → 제목 초성/글자 수 +10, [💡 힌트 공개]/[↺ 힌트 숨기기])가 줌인·음악 퀴즈에도 같은 방식으로 있습니다.
- 한국어 음성이 없는 기기(일부 윈도우)에서는 경고가 뜹니다. 전광판의 [소리 켜기] 클릭이 먼저 필요합니다.

### 참가자 세션 · PIN · 팀 잠금 (안정화 기능)
- 입장 판정은 호스트의 `src/game/join.ts` `decideJoin`: 같은 기기(clientId+secret)는 PIN 없이 재접속, 새 기기 + 이미 있는 닉네임은 **4자리 PIN 해시 일치** 시에만 `claimId` 로 이어받음(팀·점수 유지). PIN 해시는 `GameState.pins`(전광판만 보유, PublicView/McView 로 전송 안 함 — MC 에는 `pinSet` 만).
- 폰 세션: `src/lib/session.ts` (`mtkit.session`: 방 코드·닉네임·팀·PIN·playerId, 24h 만료·다른 방이면 폐기). `PlayerRemote` 가 WELCOME 때 자동 JOIN, `JOIN_RESULT` 로 성공/실패 사유 처리. 나가기=`LEAVE` 메시지(참가자 삭제) + 세션·신원 삭제.
- MC: `RESET_PIN`, `KICK_PLAYER`(삭제 + `banned` 기기 차단), `UNBAN`, `SET_TEAM_LOCK` (ControlPanel 의 스위치·참가자 관리). 팀 잠금은 reducer 의 `PLAYER_JOIN` 에서도 강제(클라이언트 UI 우회 불가).
- Wake Lock: `src/lib/useWakeLock.ts` (visibilitychange 재요청).
- 검증: 헤드리스 크롬 2~3개 브라우저 컨텍스트(저장소 분리)로 실제 PeerJS 흐름을 돌려 25개 항목 통과(입장·새로고침 복구·PIN 도용 차단·팀 잠금·추방).

### 폰 화면 · 패널티 (가독성·진행 명확성)
- 오답 패널티: `GameState.penalties[퀴즈종류|'free']` (`PenaltyConfig`, `src/game/penalty.ts`), `SET_PENALTY` 액션(증감은 `pointsDelta`/`lockSecDelta`), `BUZZ_WRONG` 에서 감점(ScoreEvent, 되돌리기 가능) 또는 `buzzer.locks[playerId]`(잠금 해제 시각)를 설정하고 `BUZZ` 에서 잠금 중이면 거부. PublicView 로는 잠금이 '남은 ms' 로 변환돼 나가고 폰이 자기 시계로 카운트다운.
- 한 줄 규칙: `QUIZ_RULES`(`src/data/quiz.ts`) → `RoundView.rule` → 폰 대기 화면·전광판 대기 화면.
- 폰: `MiniBoard`(등수·점수 차), `BuzzBanner`(1번 선점자), 텍스트 문제 표시(줌인·음악·가사는 숨김).
- 검증: 헤드리스 크롬 3개 컨텍스트(전광판+폰2)로 31개 항목 + 이전 기능 회귀(PIN 25, 피드백 20) 모두 통과.

### TURN (WebRTC 중계)
- `src/net/ice.ts` 의 `PEER_CONFIG`(STUN + Metered TURN `standard.relay.metered.ca`)를 호스트·클라이언트 `new Peer(...)` 에 넘김. **`global.relay.metered.ca` 는 이 계정에서 allocate 오류**라 `standard` 호스트를 씀(헤드리스 크롬 RTCPeerConnection relay 테스트로 확인, 틀린 비밀번호는 거부됨).
- TURN 아이디·비밀번호는 코드에 직접 들어 있어 공개 저장소에 노출됩니다(사용자 결정). 무료 한도 소진·악용이 걱정되면 Metered 에서 키 재발급 후 `ice.ts` 수정.
- 점검: `?relay=1`(폰은 `&relay=1`)로 열면 `iceTransportPolicy: 'relay'` 로 TURN 경유만 허용 — 강제 relay 로 전체 흐름 20개 시나리오 통과 확인.

### 몸으로 말해요 (제시어 비공개 전송)
- 문제는 `perform: true` 인 버저 문제(`prompt` 는 공용 문구, 제시어는 `answer` 에만). `RoundState.performer`(MC `SET_PERFORMER`), `START` 에서 버저를 열지 않고 타이머를 돌림, 같은 카테고리 안에서는 MC 가 바꾼 제한 시간 유지.
- 제시어는 PublicView 에 넣지 않고 `Board` 가 `HostNet.broadcast(..., privateWords)` 로 **설명자 폰의 STATE 메시지에만** `word` 로 실어 보냄 (live·closed 단계만). 팀전 점수는 설명자에게 기여(credit) 기록.

### 팀 수 · 응원 · 특별상 · 다크 테마
- 팀: `TEAM_IDS` 는 1~8, `GameState.teams` 에는 항상 8팀이 있고 `teamCount`(2~8, 기본 4)개만 사용. `toPublicView` 가 앞의 `teamCount` 팀만 내보내므로 화면은 `view.teams` 만 쓰면 됨. `SET_TEAM_COUNT`(줄이면 참가자 자동 이동·없어지는 팀 점수 0), `PLAYER_JOIN` 은 쓰지 않는 팀이면 인원이 적은 팀으로 배정. 예전 저장 상태는 `normalizeState` 로 보정(`Board.restoreSession`).
- 응원: 폰 `CheerPanel` 이 0.3초마다 `CHEER {taps}` 전송 → `HostNet` 이 속도 제한(0.15초·10회) → 전광판이 0.4초마다 모아서 `CHEER` 액션 1번(브로드캐스트 폭주 방지). MC 가 `SET_CHEER` 로 `cheer.enabled` 를 켰을 때(기본 꺼짐)만, 대기 화면(`round.kind === null` && !podium)에서 반영. 100% → `cheer.last.seq` 증가(전광판 `CheerBurst`, 폰 진동·꽃가루) + `cheer.pending`(MC `CHEER_BONUS`). 목표 횟수 `cheerGoal` = 접속 인원 × 25 (40~250).
- 특별상: `GameState.stats`(버저·1등·오답·O/X·4지선다 제출/정답·응원) + `ScoreEvent.credit`/`buzzWin`(누가 그 점수를 벌었나) → `selectors.computeAwards`. history 에서 계산하므로 UNDO 가 자동 반영. `RESET_SCORES` 시 통계도 초기화.
- 테마: `styles.css` 상단 토큰(`--bg` 등) + 파일 끝 "고대비 네온 다크 보강" 블록.
- 음성 인식(Web Speech Recognition) 라운드는 아직 없음(가사 낭독은 음성 '합성'만 사용).

## 5. 알려진 한계 · 주의

1. **실제 폰 두 대로 PeerJS 연결/참가자 흐름은 이 개발 환경에서 검증하지 못했습니다.** 같은 브라우저 내 탭 간 연결과 봇으로만 확인. 배포 후 폰으로 꼭 리허설하세요.
2. **가사·발매 연도는 기억에 의존**해 적었고, 저작권 때문에 곡마다 짧은 후렴 한 구절만 넣었습니다(`src/data/quizzes/tts.ts`). 영어/제목형 후렴은 정답이 곧바로 읽히는 곡도 있어요. 시연 전에 들어 보고 고치세요.
3. 음악 퀴즈 유튜브 ID·시작 초는 시연 전 [1초 듣기]로 확인(삭제/임베드 차단 시 재생 실패).
4. 줌인 사진은 **외부 URL** 이라 인터넷이 끊기거나 위키미디어가 요청을 제한하면 대체 그림/안내 카드로 바뀝니다. 연예인 사진의 **신원은 위키미디어 파일 제목·설명**을 따랐을 뿐 얼굴로 확인하지 않았습니다. 인물·상표권은 촬영자 라이선스와 별개 → 수업·비상업 시연용으로만.
5. 정답 데이터가 정적 번들에 들어 있어 개발자 도구로는 볼 수 있습니다(화면·네트워크 전송 단계에서만 비공개).
6. 카카오톡 공유는 카카오 개발자 앱의 **Web 플랫폼 도메인에 `https://yoon4282.github.io` 등록**이 필요합니다. 없으면 기기 공유창/링크 복사로 대체됩니다.
7. 사용법·콘텐츠 표는 `README.md` 가 최신입니다(원격 PR #1 에서 갱신됨). 이 문서는 구조·작업 맥락 위주입니다.

## 6. 작업 방식 · 환경 메모

- **코드가 바뀌면 커밋 후 `origin/main` 에 바로 push** 하기로 사용자가 승인했습니다(빌드가 통과한 상태에서). 커밋 메시지 끝에 `Co-Authored-By: Claude <noreply@anthropic.com>`.
- 이 PC 에서 git 은 소유권 오류가 나므로 `git -c "safe.directory=$PWD" …` 형식으로 실행했습니다(전역 설정은 건드리지 않음). 저장소 로컬 작성자: `yoon4282`.
- 히스토리: `e86cab5`~`c16803c` 는 처음 만든 JS 버전, `db8f1ef` 에서 `mt-mc-kit`(TypeScript) 코드로 교체했고 그 위에 랜덤 출제·줌인·가사 낭독 퀴즈를 쌓았습니다. 옛 JS 버전은 git 기록에 남아 있습니다.
- 환경 특이사항: 프로젝트 폴더의 `.claude/` 접근이 `Permission denied`(Claude 미리보기 서버 설정 불가) → 화면 검증은 `vite preview` + 헤드리스 크롬(CDP)으로 했습니다. Python 은 설치돼 있지 않습니다(스크립트는 node 사용). Windows 경로에 한글/공백이 있어 `$PWD` 변수는 따옴표로 감쌀 것.
- **원격에서 병합된 변경(#1~#5):** 다른 Claude Code 세션이 GitHub 에서 PR 로 README 갱신, 가사 낭독 힌트·자동 재생, 음악 힌트 자동 생성, 그리고 **초성·OX·4지선다·이모지·스피드 400문제를 예능 스타일로 전면 교체**했습니다. 작업 전에 항상 `git pull --rebase origin main` 으로 최신을 받으세요(이번에도 push 가 거부돼 rebase 했습니다).
- 랜덤 출제: 종류별/카테고리별 [🎲 랜덤 출제] 버튼(안 낸 문제 중 무작위, `RANDOM_QUESTION`).

## 7. 다음에 하면 좋은 것

- 배포 주소에서 폰 2~3대로 전체 흐름 리허설(입장 → 버저 → 배점 → 줌인/가사 낭독).
- 줌인 사진 중 마음에 안 드는 것 교체, 가사 검수, 새 400문제(예능 스타일) 내용 검수.
- 줌인 사진 오프라인 대비가 필요하면 이미지를 `public/zoom/` 에 내려받아 로컬 경로로 바꾸기(용량 증가·라이선스 표기 유지 필요).
- 카테고리 확장(가사 퀴즈를 가수·시대별로 분할 등).
