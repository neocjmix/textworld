# Literally

공개 서비스 이름은 **Literally**이며, 개발 코드네임은 **텍스트월드(Textworld)**입니다.

**함께 쓰는 지도.** 하나의 글자 지도 위에서 다른 사람의 커서를 보며 함께 씁니다. 글은 끼워 넣지 않고 덮어쓰며, 남긴 글은 한동안 그 자리에 머물러 나중에 온 누군가가 읽어 주기도 합니다. 휴대폰이나 태블릿에서 [공개 실험 지도](https://textworld-production-987c.up.railway.app)를 열면 가입 없이 바로 들어갑니다. 의견은 [Discussions](https://github.com/neocjmix/textworld/discussions)에 남겨 주세요.

<img src="public/images/gate-map.png" alt="휴대폰에서 네 사람이 함께 글을 쓴 지도" width="280">

공개 실험: **https://textworld-production-987c.up.railway.app** · [Railway 운영 안내](docs/DEPLOYMENT.md) · [UI 명칭 사전](docs/UI_GLOSSARY.md) · [에이전트 API](docs/AGENT_API.md) · [MCP 연결](docs/MCP.md)

구현 순서: [트래픽 수준별 단계](docs/SCALING_ROADMAP.md) — 지금은 단일 서버를 유지하고, 측정된 병목에 따라 접속 처리·세계 처리를 분리합니다.

성장 이후 구조: [한국어 최종 설계 제안과 대안 비교](docs/FINAL_ARCHITECTURE_PROPOSAL.md) — 현재 운영 구현과 구분한 설계 문서입니다.

A shared, spatial, real-time text world. People inhabit a 2D character grid as visible cursors, move, read, and overwrite cells together.

## Principles
- Public world uses toroidal topology and density-responsive expansion/contraction.
- Writing overwrites cells, never inserts or shifts neighboring content.
- Each user is represented by a visible, single-cell cursor. The map settles with your cursor at slightly above the visible screen center; smooth movement can temporarily place it off-center. Scrolling moves your presence and input position.
- Zoom is bounded; plain visits resume the last map cell in this browser, with GPS for first arrival and manual return.
- Public text is ephemeral. Characters automatically expire when their freshness reaches the lower bound.
- Future private worlds may choose different topology, persistence and deterministic growth.
- The public browser map is available on phones and tablets.

See [AGENTS.md](AGENTS.md) for agent operating instructions. The product principles are binding; implementation details remain open for autonomous exploration.

## 실행 — 사람과 같은 공간에 참여하는 테스트 에이전트

Node.js **24 이상**이 필요합니다. Node 내장 SQLite, `ws`, 공식 MCP SDK와 Zod를 서버 런타임에 사용합니다.

```sh
npm ci
npm start
```

공개 지도는 휴대폰과 태블릿에서 열립니다. 데스크톱에는 모바일 접속 안내가 표시됩니다. 로컬에서 체험하려면 개발자 도구의 모바일 기기 에뮬레이션을 켜고 `http://localhost:3000`을 여세요. 서버는 기본적으로 `0.0.0.0:3000`에서 수신합니다. 같은 서버에 접속하면 글자와 커서를 공유합니다. `이곳 공유`를 누르면 현재 칸의 링크를 보낼 수 있는 기기 공유 메뉴가 열립니다. 공유 메뉴를 사용할 수 없으면 링크를 복사합니다. 다른 기기에서 GPS·공유·클립보드를 쓰려면 HTTPS가 필요합니다. localhost에서는 브라우저가 이를 허용합니다.

- 지도가 브라우저 화면 전체를 채우며 내 커서는 이동이 끝나면 보이는 지도 화면의 중심보다 조금 위에 놓입니다. 이동 중에는 부드러운 화면 전환을 위해 잠깐 중심에서 벗어날 수 있으며, 커서는 실제 입력할 셀을 계속 가리킵니다. 별도 입력 패널은 없습니다.
- 드래그·가로/세로 스크롤로 지도를 움직여 중심에 입력할 칸을 가져오세요. 드래그를 빠르게 놓으면 관성으로 이동하다 감속하며, 입력하거나 지도를 다시 잡으면 멈춥니다. 트랙패드는 OS가 보낸 이동량을 부드럽게 전달하며 관성을 중복해서 더하지 않습니다. 지도 이동 자체가 내 커서의 세계 좌표를 바꾸며 다른 사용자에게도 전달됩니다.
- 우상단의 원형 프로필 버튼에서 표시 이름과 커서·글씨 색을 고를 수 있습니다. 색은 선택 즉시 커서와 새 글에 적용되고 이 브라우저에 저장됩니다. 표시 이름은 수정할 때만 나타나는 ‘이름 저장’으로 적용합니다.
- 좌하단의 점프 버튼은 입력 위치를 바꾸지 않고 커서를 잠깐 뛰게 합니다. 드래그 중에도 사용할 수 있으며, 다른 참여자에게도 보입니다.
- 일반 종이를 누르면 현재 커서에서 키보드가 열립니다. 남이 쓴 글 아래 작은 점선 원이 있는 빈 줄을 짚으면 그 줄의 첫 칸에 커서를 놓고 입력할 수 있습니다. 원을 짚고 끌면 평소와 같은 이동입니다. 모바일에서는 OS 키보드가 열립니다. 한글·일본어·중국어의 조합과 후보 선택은 OS와 브라우저가 처리하고, 앱은 브라우저가 제공한 정확한 편집 범위와 실제 결과를 세계에 반영합니다. 확장·축소가 일어나도 조합과 입력을 이어가며, 서버가 보정한 현재 커서와 입력 범위를 사용합니다. 글은 재배치 중 나뉘거나 사라질 수 있습니다. [설계와 한계](docs/CURSOR_CONTINUITY.md).
- 조합 중에는 실제 네이티브 입력 요소의 해당 범위를 지도 위에 보여줍니다. 입력·삭제를 보내면 서버 응답을 기다리지 않고 내 화면에 먼저 반영하며, 최종 공유 상태는 서버가 확정한 순서를 따릅니다. 조합 초안은 다른 사용자에게 보내지 않습니다.
- 영문·숫자 등 반각 문자는 1칸, 한글·한자·전각 문자와 이모지 표시 묶음은 2칸을 사용합니다. 바이트 수가 아닌 Unicode 표시 폭 규칙입니다. 자체 제공하는 Sarasa Fixed K 글꼴을 18px로 그리며 기본 간격은 반각 9px·전각 18px, 행 높이 26px입니다. 이전보다 가로 간격을 양쪽 모두 25% 줄였습니다.
- 입력·붙여넣기는 덮어쓰기입니다. 입력하면 글자 폭만큼 진행하며 지도가 부드럽게 따라옵니다. 오른쪽 끝에서 같은 행의 왼쪽으로 이어집니다.
- Enter·Shift+Enter는 이번 글쓰기를 시작한 열의 다음 행으로 갑니다. 모바일 줄바꿈과 여러 줄 붙여넣기도 같은 기준을 씁니다.
- 지도 드래그·스크롤·GPS·좌표 링크는 새 글쓰기 기준을 잡습니다. 글을 쓰는 중 방향키로 오타를 고쳐도 기준 열은 유지됩니다. Home은 현재 행의 작성 기준 열로 돌아갑니다.
- 방금 덮어쓴 글자를 같은 자리에서 Backspace로 되짚으면 원래 글자와 색, 남은 수명이 돌아옵니다. 다른 사람이 그사이 바꾼 글은 건드리지 않습니다. 직접 자리를 옮기거나 Delete를 누르면 복원 기록이 끝납니다.
- Backspace는 방금 쓴 글자를 지우며, 직접 만든 줄바꿈 직후에는 글자를 지우지 않고 이전 줄 끝으로 돌아갑니다. 위치를 따로 옮겨 작성 경로를 벗어난 경우에는 왼쪽 칸의 글자를 지웁니다. 두 칸 문자는 시작 칸으로 돌아가 두 칸을 함께 지웁니다. Delete는 현재 칸이 속한 글자를 지우고 커서 위치를 유지합니다. 주변 글은 밀리거나 합쳐지지 않습니다.
- 핀치 또는 Ctrl/⌘+휠로 60~200% 확대·축소합니다. 브라우저가 키보드 위 공간에 맞춰 지도 레이아웃을 줄이면 일반 입력은 아래에 두 줄이 더 들어가도록 둡니다(기본 크기 72px). 점선 원을 눌러 답하는 동안에는 다섯 줄 높이까지 여백을 둡니다. 남은 화면이 낮으면 가운데까지만 올립니다. 레이아웃이 키보드를 따라가지 못하는 환경에서는 읽던 칸이 보이면 그대로 두고 가려질 때만 올립니다. 키보드를 닫으면 원래 읽기 위치로 돌아갑니다. [키보드 움직임과 실기기 기록](docs/UI_GLOSSARY.md#키보드-움직임-기록)
- 공유 링크는 지정된 곳으로 한 번 이동합니다. 일반 접속은 이 브라우저에 저장한 마지막 지도 칸에서 이어집니다. 저장한 칸이 없으면 GPS 위치 근처에서, 위치를 얻지 못하면 공동 출발점에서 시작합니다. GPS 버튼은 현재 위치로 돌아갑니다. 원래 위도·경도는 저장하거나 전송하지 않습니다.
- 연결이 끊기면 입력을 비활성화하고 다시 연결합니다. 미확정 입력을 자동 재전송하지 않습니다. 재접속은 이전 위치의 새 작성 문맥에서 시작하며 과거 Backspace 경로는 복구하지 않습니다.

`npm start`는 먼저 `npm run build`로 브라우저 JS·CSS의 내용 해시와 HTML을 생성합니다. Railway도 빌드 후 서버를 시작합니다. `PORT`와 `TEXTWORLD_DB`로 포트·DB 경로를 설정할 수 있습니다. 기본 DB는 `data/world.sqlite`이며 git에서 제외합니다. 재시작하면 셀·출처·현재 크기가 복구됩니다. 한 DB에 서버 **한 프로세스만** 실행하세요. [CDN 캐시와 배포 자동 무효화](docs/CDN.md)

상주 봇의 행동과 대사는 운영자가 [ChatGPT GM 플러그인](docs/GM_CHATGPT.md) 또는 [Claude Code 커넥터](docs/GM_CLAUDE_CODE.md)에서 조정할 수 있습니다.

[스캐빈저 호출](https://textworld-production-987c.up.railway.app/gm.html#scavenger)에서 운영자가 먹실·와작·아른을 공개 지도에 한 마리씩 부를 수 있습니다. 기본은 글을 지우지 않는 산책입니다. [운영 방법](docs/GM_BOT.md#스캐빈저-호출)

## 봇·에이전트 참여

초기 공개 기간에 자동 참여는 운영자가 승인한 테스트와 상주 GM으로 제한합니다. 테스트 참가자는 전용 키로 MCP 또는 HTTP 세션을 열고, 일반 참여자와 같은 시야·입력 예산을 사용합니다. GM 조종은 별도의 운영자 OAuth 승인이 필요합니다. [테스트 MCP](docs/MCP.md) · [HTTP API와 SDK](docs/AGENT_API.md) · [GM 플러그인](docs/GM_CHATGPT.md) · [Claude Code 커넥터](docs/GM_CLAUDE_CODE.md)

## 검증

휴대폰이나 태블릿에서 공개 지도에 들어간 뒤 운영자에게 “테스트 시작”이라고 요청하세요. 봇이 같은 지도에 들어왔다 떠나는 동안 직접 입력할 수 있습니다. 체험 주소를 다시 열면 현재 글쓴이 봇 근처로 이동합니다. [프로덕션 체험 위치](https://textworld-production-987c.up.railway.app/playtest) · [체험 방법과 실행 예산](docs/PLAYTEST_RUNNER.md)

```sh
npm test                    # 엔진 + 실제 WebSocket/HTTP 통합 테스트
npm run test:browser         # 실제 Chromium, 독립 브라우저/모바일 에뮬레이션
npm run test:plaintext       # Chromium 원문 보존, 붙여넣기·드롭·조합·Canvas·GM 및 CSP
npm run test:input           # native 범위·조합 취소·자동 resize 회귀
npm run test:writing         # Enter·작성 기준·Backspace·native 입력 의도
npm run test:ime             # native contenteditable 범위·조합 수명·미지원 입력
npm run test:motion          # 관성·중단·원격 위치·터치·reduced-motion
npm run test:cjk             # 한·일·중 실제 범위 입력·두 사용자·Sarasa 표시
npm run test:typing          # 서버 응답 지연·로컬 표시·경쟁 쓰기·렌더 계측
npm run test:viewport        # 키보드 높이·화면 전환·드래그 중단·중심 재정착
npm run experiment          # 공간 모델의 결정적 반례 비교
```

브라우저 테스트는 `/usr/bin/chromium`을 사용합니다. 다른 환경에서는 Chromium을 설치하고 `CHROMIUM_PATH`를 설정하세요. 스크린샷은 `artifacts/`에 생성됩니다. 실제 휴대폰의 OS 키보드를 사용한 검증과 모바일 에뮬레이션은 다릅니다. 상세한 실행 증거와 미검증 항목은 [검증 기록](docs/VERIFICATION.md)에 있습니다.

## 신선도와 자동 삭제

같은 동네에 새 글이 쌓이면 앞서 쓴 글이 흐려지다가 사라집니다. 하트는 주변 글이 이 방식으로 낡는 속도를 늦춥니다. 조용한 곳의 글도 쓴 시각부터 기본 **12시간**을 넘기면 정리됩니다. 하트나 재접속으로 이 시한이 연장되지는 않습니다. 글을 고쳐 쓰면 새로 쓴 칸만 다시 시작합니다.

기본 설정에서 9시간 30분부터 30분마다 글씨 농도가 86%, 72%, 58%, 44%, 30%로 내려갑니다. 동네 활동으로 이미 더 흐려진 글은 그대로 유지됩니다. 서버의 `TEXTWORLD_WEATHERING_MAX_AGE_HOURS`를 바꾸면 새 한도에 맞춰 마지막 다섯 단계가 이동합니다. 한도가 5시간보다 짧으면 각 단계는 전체 수명의 10%입니다.

상주 봇과 전환 이전의 글은 약 15분 뒤 사라집니다. 사람이 봇의 세로 첫 글자 셋에 실제로 말을 이어 쓴 경우에는 답이 있는 동안 첫 글자와 봇 표시가 남습니다. 서로 다른 두 접속의 글을 잇는 봇의 짧은 질문도 양쪽 문장이 남아 있는 동안 유지될 수 있습니다. 첫 글과 같은 칸에서 시작해 15분 안에 아래에 이어 쓴 짧은 답만 해당됩니다. 이 경우에도 원래 색은 흐려지며 12시간 상한을 적용합니다.

글마다 공유하는 시각에 최대 5초 오차가 있어 만료 전에 5초를 더 기다립니다. 서버는 5초마다 만료를 확인하고 최대 64글자씩 정리합니다. 적체가 있으면 입력을 처리할 기회를 준 뒤 다음 묶음을 이어서 처리합니다. 삭제 직전에 글자 버전과 세계 세대를 대조하며 그 사이 덮어쓴 글은 남깁니다. 두 칸 문자는 함께 사라집니다.

색은 최초 익명 접속에서 배정되며 프로필에서 팔레트 색을 선택할 수 있습니다. 선택한 색은 이 브라우저에 저장되어 재접속에 사용되며, 다른 참여자도 같은 색을 고를 수 있습니다. 색 변경 이후의 글부터 새 색을 적용합니다. 이전에 작성된 색상 정보 없는 글은 중립색으로 표시합니다. 공개 세계는 최근 약 5분의 변경 이력·처리 결과·삭제 표식을 보관합니다. 남아 있는 글자의 원래 입력 묶음과 시간 표식은 정리가 늦어져도 보존합니다. 크기 변경 진단 기록은 최근 64건을 유지합니다. 커서 입력은 세션 순번으로 중복 실행을 막습니다. 이전 좌표 방식의 접속은 확정된 요청 ID를 최대 4,096개 기억하며, 결과가 만료된 요청은 거부합니다. 이 한도에 도달하면 새 접속에서 계속할 수 있습니다.

## 현재 범위

Railway에서 공개 실험 중인 초기 프로토타입입니다. 익명 참여, 단일 서버, 커서 주변의 제한된 시야·변경 전파, 유한한 실험 크기(4096×2048~16384×8192)를 사용합니다. 기본 시야는 80×24칸이며 최대 320열·128행·면적 24,576칸으로 제한합니다. 브라우저는 화면 크기에 맞춰 이 한도 안의 시야를 요청합니다. 수신을 기다리는 영역도 같은 망점으로 이어지며 점 주위에 옅은 그림자가 보입니다. 세계가 화면보다 작으면 그 세계 전체가 한 화면에 들어올 수 있습니다.

공개 지도에서는 브라우저로 쓴 글자의 실제 너비를 기준으로 지역과 세계의 밀도를 15초마다 따로 계산합니다. 64×64 기준 구역마다 두 세션 이상이 6.5%를 넘기거나 한 세션이 13%를 넘겨 3분 이상 지속되면 4%를 향해 넓어집니다. 전 세계 점유율이 6.5%를 넘는 상황에는 기본 지도도 별도로 늘어납니다. 둘 다 2% 미만이 하루 이상 이어질 때만 추가분을 줄이며, 남은 추가분의 반감기는 72시간입니다. 기본 차트와 다른 구역에 배정된 칸을 회수하지 않습니다. 글이 잘리거나 충돌하면 폭을 줄이거나 변경을 미룹니다. 화면과 한글 조합, 글 주변의 커서를 가능한 한 함께 옮깁니다. 같은 장소를 가리키는 링크와 GPS는 바뀐 지도로 투영됩니다. 풍화·덮어쓰기와 긴 글을 통째로 옮길 때의 반올림 때문에 같은 글자를 항상 가리키지는 않습니다. 넓이 계산, 역변환과 수축은 [지역 지도](docs/REGIONAL_CHART.md)에 정리했습니다. 자세한 변경 과정과 동시 쓰기 실험은 [결정 기록](docs/DECISIONS.md)에 있습니다.

참여자별·접속 주소별 입력 속도와 관측 범위 제한은 구현했지만 여러 네트워크에 분산한 익명 봇의 동일인 판별은 해결하지 않았습니다. 같은 NAT의 정상 사용자는 접속 주소 예산과 동시 8세션 한도를 공유합니다. 비공개 세계, 분산 권위, 계정 인증, 콘텐츠 moderation은 구현하지 않았습니다.

입력 모델 비교와 동작 규칙은 [입력 설계](docs/INPUT_DESIGN.md)에 기록했습니다. 최신 브라우저의 `contenteditable=true` 호스트와 `beforeinput`·`input`·composition 이벤트 한 경로를 사용합니다. 브라우저의 UTF-16 편집 범위를 로컬 문맥의 grapheme·셀 주소에 연결하므로 알려진 문맥의 단어 삭제·재변환·중간 치환도 처리하며, 바뀌지 않은 뒷글의 좌표는 밀지 않습니다. 키 코드로 문자를 조립하거나 문자열 차이로 교체 위치를 추측하는 경로는 없습니다.

세계의 임의 범위 선택·복사·잘라내기·실행 취소는 아직 지원하지 않습니다. 편집 범위가 없거나 이전 덮어쓰기로 문맥의 주소가 모호해진 요청도 안내하고 거부합니다. 그 경우 지도를 움직여 새 입력 문맥을 시작할 수 있습니다. 공개 참여자의 단일 확정 입력·치환은 최대 64 grapheme·4096 UTF-16 단위, 함께 지울 주소는 최대 128개이며 직접 쓴 최근 문맥이어야 합니다. 이 제한은 정상적인 IME 후보 확정을 한 묶음으로 보존하면서 순간적인 대량 쓰기를 막는 초기 운영값입니다. 봇은 최대 256 grapheme을 예약할 수 있지만 서버가 시간에 따라 실행합니다. Tab은 UI 포커스를 옮기고, 붙여넣은 탭은 공백 4칸으로 처리합니다.

Chromium·Firefox·WebKit에서 기본 입력과 전체/부분 그리기를 검증했습니다. 실제 휴대폰의 OS 키보드와 Safari 앱 자체의 조합·카메라 전환 검증은 남아 있습니다. 여러 행 재변환이 공간상의 빈틈·비연속 주소를 가로지르면 native 초안의 화면 배치가 확정 글자의 배치와 다를 수 있습니다. 확정 주소 계산과 이 표시 제한은 구분합니다. 글자·커서가 많은 지도에서 부분 그리기를 측정했으며, 실물 저사양 모바일의 성능은 후속 관찰 대상입니다.

폭 규칙 도입 전 저장된 글은 기존 좌표와 이웃 내용을 보존하기 위해 1칸 배치를 유지하고, 넓은 글자는 작은 글꼴 크기로 그려 겹침을 막습니다. 다시 입력한 글부터 새 폭을 적용합니다. 크기 변경 때 두 칸 문자는 가능한 경우 한 쌍으로 옮기고, 충돌하거나 일부가 삭제되면 통째로 제거합니다. 반쪽 문자로 성장을 막지는 않습니다.

조사 근거는 [입력 표준·벤더](docs/research/IME_STANDARDS.md), [한국어·일본어·중국어 개발 사례](docs/research/IME_LOCAL_PRACTICE.md), [CJK 글꼴 비교·실측](docs/research/CJK_FONT.md)에 있습니다. Sarasa Fixed K 1.0.43을 문자 범위별 파일로 나눠 제공하며 [OFL 라이선스·출처·재생성 방법](public/fonts/README.md)을 함께 제공합니다. 첫 연결은 기본 글꼴만 받은 뒤 시작하고, 화면에 필요한 문자 범위는 브라우저가 추가로 로드합니다. 한글 자모·완성형은 같은 파일에 유지하고 모든 원본 문자·폭·윤곽·변형 선택자를 검증합니다. 파일 이름에는 내용 해시를 넣어 장기 캐시합니다. 모든 Unicode 문자·이모지를 글꼴에 포함한다는 의미는 아닙니다. [첫 방문 성능과 세 브라우저 검증](docs/FIRST_VISIT_RELEASE.md)을 참고하세요.

중요한 선택은 [결정 기록](docs/DECISIONS.md), 대안 비교와 다음 실험은 [공간 모델 실험](docs/EXPERIMENTS.md)을 참고하세요. 제품 헌법은 변경하지 않았습니다.

신선도는 글자 투명도로 표시하며, 변경 번호와 공유 시간 표식을 이용해 글자별 시각 저장을 피합니다. `npm run test:freshness`는 실제 Chromium의 표시와 입력 문맥을 검사합니다.

운영 규모·비용 측정은 기본 활성화되어 별도 `.metrics.sqlite`에 분·시간 집계와 주요 지표의 일 집계를 누적합니다. 운영자는 `npm run metrics:usage`로 종료 세션의 첫 글 작성률, 이동·편집 비중, 시야 혼잡도와 같은 시간대의 지연·원가 지표를 조회합니다. [운영 Grafana](https://grafana-production-7d77bc6c.up.railway.app/d/textworld-usage) · [공개 이용 패턴 분석과 로그인 안내](docs/USAGE_PATTERNS.md). [수집 항목·보존·내보내기·비용 가정](docs/MEASUREMENTS.md), `npm run bench:scale`, `npm run metrics:export`, `npm run metrics:report`를 제공합니다. 계측은 글 내용·좌표·IP를 기록하지 않으며 관리 토큰으로만 조회합니다.

단일 서버의 공개 접속 상한은 **2,000명**입니다. 기억 우선 월드와 공유 구역 프레임으로 구조를 바꾼 뒤, 로컬 시험에서 3,000명이 한 광장에 모인 고강도 활동(10% 작성·10% 이동)을 거절 0건, ACK p95 144ms로 처리했습니다. 자세한 내용은 [구조 재검토](docs/ARCHITECTURE_REVIEW_2026_12_11.md)에 있습니다. 이전 판정: [1,000명 검증 보고서와 실패 원자료](docs/SINGLE_SERVER_1000.md)에 측정 범위와 판정 근거를 남겼습니다. 공개 계산기는 새 1,000명 실측과 이전 300명 실측, 장기 가설을 구분합니다. [공개 원가 계산기](https://textworld-production-987c.up.railway.app/cost.html) · [계산식과 가정](docs/OPERATING_COST_MODEL.md)

## 라이선스

코드는 [MIT](LICENSE)입니다. 글꼴(`public/fonts/`)은 SIL Open Font License 1.1, Unicode 폭 데이터는 Unicode License를 따릅니다.
