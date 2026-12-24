# 운영과 배포

[문서 안내](../README.md#문서-안내) · [헌법](PRODUCT_CONSTITUTION.md) · [세계 규칙](WORLD_RULES.md) · [상호작용](INTERACTION_DESIGN.md) · [기술](ENGINEERING.md) · [운영](OPERATIONS.md) · [결정 기록](DECISIONS.md)

## 공개 지도

[공개 지도](https://textworld-production-987c.up.railway.app/)는 Railway의 기존 `production/textworld` 서비스 하나로 운영한다. 출시 전 체험과 승인된 공개 시험도 같은 세계에서 진행한다. 공개 지도에 입력한 글은 다른 사람에게 보인다.

Railway에서 공개 실험 중인 초기 프로토타입이다. 익명 참여, 단일 서버, 커서 주변의 제한된 시야·변경 전파, 유한한 실험 크기(4096×2048~16384×8192)를 사용한다. 기본 시야는 80×24칸이며 최대 320열·128행·면적 24,576칸으로 제한한다. 브라우저는 화면 크기에 맞춰 이 한도 안의 시야를 요청한다. 수신을 기다리는 영역도 같은 망점으로 이어지며 점 주위에 옅은 그림자가 보인다. 세계가 화면보다 작으면 그 세계 전체가 한 화면에 들어올 수 있다.

참여자별·접속 주소별 입력 속도와 관측 범위 제한은 구현했지만 여러 네트워크에 분산한 익명 봇의 동일인 판별은 해결하지 않았다. 같은 NAT의 정상 사용자는 접속 주소 예산과 동시 8세션 한도를 공유한다. 비공개 세계, 분산 권위, 계정 인증, 콘텐츠 관리 기능은 구현하지 않았다.

## 배포와 복구 확인

1. [작업 계약](../AGENTS.md)에 따라 준비된 변경을 원격 main에 반영하고 즉시 `npm run deploy:production`으로 접수 여부를 확인한다. 빌드 중에 회귀 시험을 진행한다.
2. 명령이 실패하면 기존 서비스에 같은 커밋이 접수됐는지 먼저 확인한다. 예를 들어 Railway CLI에 `cdn` 명령이 없으면 사전 검사에서 중단될 수 있다. 미접수일 때만 같은 서비스에 해당 커밋을 지정해 배포한다.
3. Railway의 성공 상태, [공개 상태](https://textworld-production-987c.up.railway.app/health)의 revision, 지도 HTML의 자산 식별자, 실제 브라우저의 WebSocket 연결과 수신을 각각 확인한다.
4. 배포 중 예상된 순단은 별도로 기록한다. 전환 후에도 연결이 복구되지 않거나 자산과 서버 버전이 엇갈리면 조사한다. [세션 복구와 내구성](ENGINEERING.md#세션-복구)을 참고한다.

[배포 상세와 볼륨](DEPLOYMENT.md) · [CDN과 이전 자산](CDN.md) · [버전 전환](HA_REPLICA_AND_CLIENT_UPDATE.md)

## 로컬 실행

Node.js **24 이상**이 필요한다. Node 내장 SQLite, `ws`, 공식 MCP SDK와 Zod를 서버 런타임에 사용한다.

```sh
npm ci
npm start
```

`npm start`는 먼저 `npm run build`로 브라우저 JS·CSS의 내용 해시와 HTML을 생성한다. Railway도 빌드 후 서버를 시작한다. `PORT`와 `TEXTWORLD_DB`로 포트·DB 경로를 설정할 수 있다. 기본 DB는 `data/world.sqlite`이며 git에서 제외한다. 재시작하면 셀·출처·현재 크기가 복구된다. 한 DB에 서버 **한 프로세스만** 실행한다. [CDN 캐시와 배포 자동 무효화](CDN.md)

다른 기기에서 GPS·공유·클립보드를 사용할 때는 HTTPS로 접속한다. 기기 자체의 localhost는 예외다.

입력과 삭제를 반복하는 재현 시험은 임시 로컬 DB를 사용한다. 공개 서비스의 기존 데이터와 운영자 키를 시험용 파일에 복제하지 않는다. [검증 명령](ENGINEERING.md#로컬-검증)

## 상주 봇과 스캐빈저

상주 봇의 행동과 대사는 운영자가 [ChatGPT GM 플러그인](GM_CHATGPT.md) 또는 [Claude Code 커넥터](GM_CLAUDE_CODE.md)에서 조정할 수 있다.

[스캐빈저 호출](https://textworld-production-987c.up.railway.app/gm.html#scavenger)에서 운영자가 먹실·와작·아른을 공개 지도에 한 마리씩 부를 수 있다. 기본은 글을 지우지 않는 산책이다. [운영 방법](GM_BOT.md#스캐빈저-호출)

| 방식 | 실제 글자에 미치는 영향 |
| --- | --- |
| 자연 출몰 | 목격과 먹이 조건을 만족하면 실제로 지운다. |
| 운영자 산책 | 실제 글자를 먹지 않는다. |
| 운영자 식사 허용 | 자연 출몰의 동네 휴식 시간은 건너뛸 수 있다. 목격·새 글 보호·섭식 한도는 유지한다. 조건이 부족하면 산책만 할 수 있다. |
| 연습 모드 | 연습 섭식은 글자를 일시적으로 가린다. **직접 입력하거나 덮어쓴 글은 실제 공개 지도에 반영된다.** |

연습 모드는 일반 지도 주소로 다시 들어오면 종료된다. 연습용 옵션은 운영자 권한을 부여하지 않는다. 운영자 키와 세션 토큰은 공유 주소나 문서에 넣지 않는다. [출현과 식사 규칙](WORLD_RULES.md#스캐빈저와-조우)

## 봇과 관전 시험

초기 공개 기간에 자동 참여는 운영자가 승인한 테스트와 상주 GM으로 제한한다. 테스트 참가자는 전용 키로 MCP 또는 HTTP 세션을 열고, 일반 참여자와 같은 시야·입력 예산을 사용한다. GM 조종은 별도의 운영자 OAuth 승인이 필요한다. [테스트 MCP](MCP.md) · [HTTP API와 SDK](AGENT_API.md) · [GM 플러그인](GM_CHATGPT.md) · [Claude Code 커넥터](GM_CLAUDE_CODE.md)

공개 참여자나 부하 도구는 사용자가 명시적으로 요청한 경우에만 실행한다. 방문·배포·재시작은 실행 신호가 아니다. 위치, 종료 조건, 시간과 요청 예산을 정하고 종료 결과를 남긴다. 블라인드 조사에서는 참여자별 맥락을 분리하고 AI 페르소나의 관찰을 실제 사용자 조사 결과와 구별한다.

휴대폰이나 태블릿에서 공개 지도에 들어간 뒤 운영자에게 “테스트 시작”이라고 요청한다. 봇이 같은 지도에 들어왔다 떠나는 동안 직접 입력할 수 있다. 체험 주소를 다시 열면 현재 글쓴이 봇 근처로 이동한다. [프로덕션 체험 위치](https://textworld-production-987c.up.railway.app/playtest) · [체험 방법과 실행 예산](PLAYTEST_RUNNER.md)

## 지표와 용량

운영 규모·비용 측정은 기본 활성화되어 별도 `.metrics.sqlite`에 분·시간 집계와 주요 지표의 일 집계를 누적한다. 운영자는 `npm run metrics:usage`로 종료 세션의 첫 글 작성률, 이동·편집 비중, 시야 혼잡도와 같은 시간대의 지연·원가 지표를 조회한다. [운영 Grafana](https://grafana-production-7d77bc6c.up.railway.app/d/textworld-usage) · [공개 이용 패턴 분석과 로그인 안내](USAGE_PATTERNS.md). [수집 항목·보존·내보내기·비용 가정](MEASUREMENTS.md), `npm run bench:scale`, `npm run metrics:export`, `npm run metrics:report`를 제공한다. 계측은 글 내용·좌표·IP를 기록하지 않으며 관리 토큰으로만 조회한다.

단일 서버의 공개 접속 상한은 **2,000명**이다. 메모리 우선 저장 방식와 공유 구역 프레임으로 구조를 바꾼 뒤, 로컬 시험에서 3,000명이 한 광장에 모인 고강도 활동(10% 작성·10% 이동)을 거절 0건, ACK p95 144ms로 처리했다. 자세한 내용은 [구조 재검토](ARCHITECTURE_REVIEW_2026_12_11.md)에 있다. 이전 판정은 [1,000명 검증 보고서와 실패 원자료](SINGLE_SERVER_1000.md)에 측정 범위와 판정 근거를 남겼다. 공개 계산기는 새 1,000명 실측과 이전 300명 실측, 장기 가설을 구분한다. [공개 원가 계산기](https://textworld-production-987c.up.railway.app/cost.html) · [계산식과 가정](OPERATING_COST_MODEL.md)
