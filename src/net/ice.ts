/**
 * WebRTC 연결용 ICE 서버 설정 (PeerJS config).
 *
 * - STUN: 같은 와이파이/일반 공유기 환경에서 서로의 공인 주소를 알아내 직접(P2P) 연결
 * - TURN: 통신사 LTE/5G(대칭 NAT)·학교/회사 방화벽처럼 직접 연결이 막힌 폰도 접속되게 하는 중계 서버
 *   (Metered TURN. 직접 연결이 되면 TURN 은 쓰이지 않고, 막힌 경우에만 자동으로 중계됨)
 *
 * 이 값들은 브라우저가 서버에 접속할 때 필수로 쓰는 값이라 배포된 JS 에도 그대로 들어갑니다.
 * 무료 한도를 다 쓰거나 남이 쓰는 게 걱정되면 Metered 대시보드에서 키를 재발급하고 아래 값만 바꾸세요.
 */
export const TURN_USERNAME = 'f478569cd9428111ba52c0b3';
export const TURN_CREDENTIAL = 'rF5skYJT9eBBNk0+';

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  {
    urls: [
      'turn:standard.relay.metered.ca:80',
      'turn:standard.relay.metered.ca:80?transport=tcp',
      'turn:standard.relay.metered.ca:443',
      'turns:standard.relay.metered.ca:443?transport=tcp',
    ],
    username: TURN_USERNAME,
    credential: TURN_CREDENTIAL,
  },
];

export const PEER_CONFIG: RTCConfiguration = { iceServers: ICE_SERVERS };

/**
 * 점검용: 주소에 ?relay=1 을 붙여 열면 직접 연결을 막고 TURN 중계로만 통신합니다.
 * (폰이 LTE 등에서 접속 못 할 때 TURN 경로가 정상인지 확인하는 용도)
 */
if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('relay') === '1') {
  PEER_CONFIG.iceTransportPolicy = 'relay';
}
