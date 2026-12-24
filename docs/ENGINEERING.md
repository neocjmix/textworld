# 기술 원칙과 검증

[문서 안내](../README.md#문서-안내) · [헌법](PRODUCT_CONSTITUTION.md) · [세계 규칙](WORLD_RULES.md) · [상호작용](INTERACTION_DESIGN.md) · [기술](ENGINEERING.md) · [운영](OPERATIONS.md) · [결정 기록](DECISIONS.md)

[헌법](PRODUCT_CONSTITUTION.md)은 지켜야 할 경험을 정한다. 여기에 적은 구현 방식은 교체할 수 있다. 바꿀 때는 사용자에게 보이는 결과와 실패 시 복구 방법을 함께 검증한다.

## 변경 원칙

- 먼저 동작하는 작은 실험으로 가설을 확인한다. 되돌릴 수 있는 지역적 선택은 자율적으로 판단한다. 영향이 큰 설계는 구조가 다른 대안과 비교한다.
- 제품 원칙, 검증 전 가설, 확정한 구현을 구별한다. 불확실한 선택은 [열린 설계 과제](DESIGN_SPACE.md)에 두고 채택·기각의 근거와 실패는 [결정 기록](DECISIONS.md)에 남긴다.
- 다른 세계에 필요한 정책을 미리 구축하지 않는다. 덮어쓰기와 버전 검증은 문자 엔진에, 풍화와 섭식 판정은 독립된 정책에 둔다.
- GPS 원본은 기기에서 처리한다. 수집을 최소화하고 권한 거부 경로도 시험한다. 투영한 커서 좌표가 노출하는 위치도 검토한다.
- 측정한 조건과 확인하지 못한 범위를 함께 보고한다. 브라우저 에뮬레이션으로 실제 기기의 키보드와 성능 검증을 대신하지 않는다.

## 불변 조건을 검증하는 곳

| 관심사 | 지켜야 할 결과 | 구현과 시험 |
| --- | --- | --- |
| 덮어쓰기와 조합 | 재변환·삭제가 주변 글을 밀지 않는다. 한글 조합과 두 칸 글자의 양쪽을 다룬다. | [문자 엔진](../server/world.js) · [커서 입력](../tests/cursor-input.test.js) · [원문 안전성](TEXT_SECURITY.md) |
| 동시 변경 | 다른 사람이 갱신한 글을 과거 작업으로 지우지 않는다. 복원한 원문의 색과 남은 수명을 보존한다. | [풍화](../tests/weathering-runtime.test.js) · [스캐빈저](../tests/scavengers.test.js) |
| 장소의 연속성 | 경계에서 이어지고 크기 변경 중 좌표와 작성 문맥이 일치한다. | [지역 지도](REGIONAL_CHART.md) · [지역 재배치](../tests/regional-resize.test.js) · [입력 연속성](CURSOR_CONTINUITY.md) |
| 존재와 이동 | 일반 이동은 커서와 결합되고 조망은 위치를 보존한다. | [존재](../tests/presence.test.js) · [카메라](../tests/camera-motion.test.js) · [조망](../public/overview.js) |
| 동기화 | 같은 작업을 재접속으로 두 번 반영하지 않는다. | [전송 형식](WIRE_ENCODING.md) · [재접속](../tests/session-resume.test.js) · [공유 구역](../tests/regions.test.js) |

## 세션 복구

연결을 잃으면 입력을 막고 서버의 최신 상태를 다시 받는다. 같은 세션으로 돌아오면 서버가 처리한 마지막 순번을 확인하고 남은 입력을 재전송한다. 서버 재시작으로 새 세션이 되면 재시작 때 받은 처리 순번과 복구 가능한 입력 의도를 기준으로 다시 적용한다. 안전하게 복구할 근거가 없는 입력은 포기하고 알린다. [클라이언트 복구 경로](../public/app.js) · [재시작과 버전 전환](HA_REPLICA_AND_CLIENT_UPDATE.md)

**남은 문제 · 헌법 제6조.** 비정상 종료 시 기본 20초 동안 세션을 보존한다. 이때 일반 지도에는 끊긴 참여자의 커서가 남을 수 있다. 조망용 인원 집계에서는 이미 제외한다. 세션 복구와 커서 표시를 분리하는 것이 후속 과제다. 이 문서의 개정으로 동작이 바뀌지는 않았다.

## 저장과 무결성

서버는 메모리에 확정한 변경을 SQLite에 묶어서 쓴다. 정상 종료 때 남은 변경을 기록한다. 갑작스러운 프로세스 종료는 아직 기록하지 않은 변경을 잃을 수 있다. 기본 기록 예약 간격은 50ms이며 유실 시간의 보장 상한은 아니다. 이는 제18조에 따라 관리할 내구성 위험이다. 제9조의 자연 소멸에 포함하지 않는다. [저장 시험](../tests/memory-world.test.js)

공개 세계는 최근 약 5분의 변경 이력·처리 결과·삭제 표식을 보관한다. 남아 있는 글자의 원래 입력 묶음과 시간 표식은 정리가 늦어져도 보존한다. 크기 변경 진단 기록은 최근 64건을 유지한다. 커서 입력은 세션 순번으로 중복 실행을 막는다. 이전 좌표 방식의 접속은 확정된 요청 ID를 최대 4,096개 기억하며, 결과가 만료된 요청은 거부한다. 이 한도에 도달하면 새 접속에서 계속할 수 있다.

## 입력 구현과 한계

입력 모델 비교와 동작 규칙은 [입력 설계](INPUT_DESIGN.md)에 기록했다. 최신 브라우저의 `contenteditable=true` 호스트와 `beforeinput`·`input`·composition 이벤트 한 경로를 사용한다. 브라우저의 UTF-16 편집 범위를 로컬 문맥의 grapheme·셀 주소에 연결하므로 알려진 문맥의 단어 삭제·재변환·중간 치환도 처리하며, 바뀌지 않은 뒷글의 좌표는 밀지 않는다. 키 코드로 문자를 조립하거나 문자열 차이로 교체 위치를 추측하는 경로는 없다.

Chromium·Firefox·WebKit에서 기본 입력과 전체/부분 그리기를 검증했다. 실제 휴대폰의 OS 키보드와 Safari 앱 자체의 조합·카메라 전환 검증은 남아 있다. 여러 행 재변환이 공간상의 빈틈·비연속 주소를 가로지르면 native 초안의 화면 배치가 확정 글자의 배치와 다를 수 있다. 확정 주소 계산과 이 표시 제한은 구분한다. 글자·커서가 많은 지도에서 부분 그리기를 측정했으며, 실물 저사양 모바일의 성능은 후속 관찰 대상이다.

폭 규칙 도입 전에 저장한 글은 기존 좌표를 지키기 위해 한 칸 배치를 유지하고, 넓은 글자는 작게 그린다. 다시 입력한 글부터 새 폭을 적용한다. 현재 지역별 재배치는 충돌 시 변경 폭을 줄이거나 재배치를 보류한다. [지역별 크기 조절](REGIONAL_CHART.md)

조사 근거는 [입력 표준·벤더](research/IME_STANDARDS.md), [한국어·일본어·중국어 개발 사례](research/IME_LOCAL_PRACTICE.md), [CJK 글꼴 비교·실측](research/CJK_FONT.md)에 있다. Sarasa Fixed K 1.0.43을 문자 범위별 파일로 나눠 제공하며 [OFL 라이선스·출처·재생성 방법](../public/fonts/README.md)을 함께 제공한다. 첫 연결은 기본 글꼴만 받은 뒤 시작하고, 화면에 필요한 문자 범위는 브라우저가 추가로 로드한다. 한글 자모·완성형은 같은 파일에 유지하고 모든 원본 문자·폭·윤곽·변형 선택자를 검증한다. 파일 이름에는 내용 해시를 넣어 장기 캐시한다. 모든 Unicode 문자·이모지를 글꼴에 포함한다는 의미는 아니다. [첫 방문 성능과 세 브라우저 검증](FIRST_VISIT_RELEASE.md)을 참고한다.

신선도는 글자 투명도로 표시하며, 변경 번호와 공유 시간 표식을 이용해 글자별 시각 저장을 피한다. `npm run test:freshness`는 실제 Chromium의 표시와 입력 문맥을 검사한다.

## 로컬 검증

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

일부 브라우저 테스트는 `/usr/bin/chromium`을 사용한다. 다른 환경에서는 Chromium을 설치하고 `CHROMIUM_PATH`를 설정한다. 스크린샷은 `artifacts/`에 생성된다. 실제 휴대폰의 OS 키보드를 사용한 검증과 모바일 에뮬레이션은 다르다. 상세한 실행 증거와 미검증 항목은 [검증 기록](VERIFICATION.md)에 있다.

이어쓰기와 퇴치는 `node tests/reply-dot-browser.mjs`, `node tests/scavenger-map.mjs`로 로컬에서 재현한다. 두 시험 모두 WebKit을 설치한 뒤 `ENGINE=webkit`으로 실행할 수 있다. 공개 테스트 참여자는 [별도 운영 절차](OPERATIONS.md)를 따른다.

## 규모와 구조에 관한 자료

단일 서버에서 측정한 결과와 다음 구조에 대한 제안을 구분한다. 문서 속 시점과 시험 조건을 먼저 확인한다.

- 실측과 재현은 [첫 방문](FIRST_VISIT_RELEASE.md), [1,000명 시험](SINGLE_SERVER_1000.md), [구조 재검토](ARCHITECTURE_REVIEW_2026_12_11.md), [12월 22일 벤치마크](BENCHMARK_2026_12_22.md)에 있다.
- 확장 검토는 [로드맵](SCALING_ROADMAP.md), [구조 제안](FINAL_ARCHITECTURE_PROPOSAL.md), [분산 설계](DISTRIBUTED_WORLD_DESIGN.md), [Railway 확장](RAILWAY_SCALE_OUT.md), [복제 묶음](REPLICATION_BATCHING.md), [검증 계획](SCALING_VALIDATION.md), [최적화 대안](OPTIMIZATION_OPTIONS.md)을 함께 읽는다.
