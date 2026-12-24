# 저장소 정리와 방어 설정 점검

2026년 12월 24일 · [운영 안내](OPERATIONS.md) · [문서 색인](README.md)

## 이번에 달라진 것

| 영역 | 처리 | 확인 방법 |
| --- | --- | --- |
| 공개 자산 | 운영 HTML은 지도, 조종실, 에이전트 안내, 원가 계산기로 한정한다. 원본 모듈과 실험 이미지의 공개 경로를 닫고 정식 해시 파일과 고정 지도 이미지·아이콘만 제공한다. | [빌드](../scripts/build-assets.mjs) · [배포 시험](../tests/asset-release.test.js) |
| 실험 도구 | 관전 중계는 로컬 시험에만 주입한다. 현장 보고서, 사물·스캐빈저 시안, 입력 진단, 시각 비교 옵션은 운영 빌드에서 제외한다. 미채택 세 종류는 시안 모듈에서만 불러온다. | [기존 관전 시험](../tests/field-watch.test.js) · [로컬 시안](../tests/scavenger-browser.mjs) |
| 운영 권한 | 공개 URL의 스캐빈저 반복 출몰 옵션을 폐기했다. GM 인증 후 발급한 단기 입장권을 한 탭에서 한 번만 쓰며, 동시 미사용 입장권은 16개까지 보관한다. | [조종실](GM_BOT.md#반복-연습) · [서버 시험](../tests/scavengers.test.js) · [브라우저 시험](../tests/gm-scavenger.mjs) |
| 브라우저 권한 | 카메라와 마이크를 사용하지 않는다. 지리 위치는 같은 출처에서만 요청한다. 기존 콘텐츠 보안 정책과 브라우저 출처 검사를 유지한다. | [HTTP 서버](../server/index.js) · [출처 검사](../tests/browser-origin.test.js) |
| 재시작·정리 | 과거 일회성 DB 삭제 경로를 없앴다. 중단된 배포의 임시 파일은 24시간 뒤 다음 배포 시 정리한다. 해시 파일은 퇴역 뒤 7일간 보존한다. | [재시작](../tests/world-reset.test.js) · [자산 보존](../server/asset-release.js) |

## 검토 범위

- Git이 추적하는 현재 파일 전체에서 민감한 파일명과 일부 키 패턴을 검사했다. 서버·브라우저·공유 모듈 외에 운영 스크립트, 플러그인, 설정, SDK, 예제, 실험, 테스트, 관측 설정과 문서도 포함한다. 바이너리는 이름만 확인한다. [재실행 스크립트](../scripts/check-repository.mjs)는 일치한 값 자체를 출력하지 않는다.
- 잠금 파일의 패키지 출처와 무결성 표기를 확인했다. npm 권고와 대조해 운영용 ws 8.22.1 → 8.23.4, hono 4.13.16 → 4.13.28, 개발용 cross-spawn 7.0.6 → 7.1.2로 갱신했다. 변경 직후 npm audit의 경고는 3개에서 0개로 줄었다. 이 수치는 설치 버전에 대한 권고 수다.
- 공개 지도와 운영 도구의 구분은 [GM 인증](../server/gm-bot.js), [GM MCP](../server/gm-mcp.js), [참여 API](../server/agent-http.js), [테스트 러너](../server/live-playtest.js), [서비스 진입점](../server/index.js)을 기준으로 확인한다. 조종실 HTML은 로그인 진입점이다. 메뉴를 숨기는 것만으로 권한을 판단하지 않는다.
- 자동 정리는 회수 가능한 임시 파일과 기한이 지난 항목으로 제한한다. 세계 DB, 직접 입력한 글, 시험 원자료, 운영 백업과 Git 복구 기록은 별도로 보존한다. 공개 글의 수명은 [세계 규칙](WORLD_RULES.md)을 따른다.

## 다시 확인하기

저장소 루트에서 실행한다. 브라우저 시험은 로컬 임시 세계를 사용한다.

```sh
node scripts/check-repository.mjs
npm audit --ignore-scripts
npm run build
npm test
npm run test:plaintext
node tests/gm-scavenger.mjs
node tests/scavenger-map.mjs
```

현재 체크아웃의 방어 설정과 지정한 기능을 확인한 기록이다. 모든 코드 경로의 수동 검토, 과거 커밋의 기밀 조사, 운영자 단말·외부 계정 권한·배포 환경의 실제 비밀값 검사, 침투 시험은 포함하지 않는다. 이전에 배포된 바이너리나 이용자가 이미 내려받은 파일의 회수도 보장하지 않는다.
