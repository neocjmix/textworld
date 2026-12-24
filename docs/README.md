# Literally 문서 색인

[프로젝트 홈](../README.md) · [공개 지도](https://textworld-production-987c.up.railway.app/)

## 여섯 기준 문서

| 문서 | 어떤 변경을 기록하는가 |
| --- | --- |
| [제품 헌법](PRODUCT_CONSTITUTION.md) | 소유자가 승인한 원칙과 개정 범위 |
| [세계 규칙](WORLD_RULES.md) | 글이 남거나 사라지는 조건, 장소와 참여자의 관계, 세계의 반응 |
| [상호작용 설계](INTERACTION_DESIGN.md) | 사용자의 조작, 그 결과를 전달하는 화면과 피드백 |
| [기술 원칙](ENGINEERING.md) | 구현이 보장할 조건, 실패와 복구, 검증 방법 |
| [운영](OPERATIONS.md) | 공개 서비스와 로컬 시험의 차이, 배포와 운영자 절차 |
| [결정 기록](DECISIONS.md) | 날짜와 근거가 있는 결정, 검토한 대안, 실패와 후속 과제 |

예를 들어 하트가 어느 대상에 적용되는지는 세계 규칙에, 어디서 날아가고 버튼이 어떻게 반응하는지는 상호작용 설계에 적는다. 수치나 조건은 담당 문서에 한 번 적고 관련 문서에서는 링크한다. 과거 기록과 실제 동작이 다르면 코드와 시험을 대조한다. 헌법과의 차이는 숨기지 않고 별도 과제로 남긴다.

## 주제별 상세 문서

| 찾는 주제 | 문서 |
| --- | --- |
| 장소와 입력 | [지역별 팽창·수축과 투영](REGIONAL_CHART.md) · [UI 명칭 사전](UI_GLOSSARY.md) · [입력 모델](INPUT_DESIGN.md) · [크기 변경 중 입력 연속성](CURSOR_CONTINUITY.md) |
| 구현과 안전성 | [저장소 방어 점검](REPOSITORY_REVIEW.md) · [텍스트 처리](TEXT_SECURITY.md) · [전송 형식](WIRE_ENCODING.md) · [클라이언트 갱신과 복제 설계](HA_REPLICA_AND_CLIENT_UPDATE.md) |
| 운영과 측정 | [배포](DEPLOYMENT.md) · [CDN](CDN.md) · [계측](MEASUREMENTS.md) · [이용 패턴](USAGE_PATTERNS.md) · [원가 모델](OPERATING_COST_MODEL.md) |
| 자동 참여 | [상주 봇과 스캐빈저 호출](GM_BOT.md) · [ChatGPT 운영](GM_CHATGPT.md) · [Claude Code 운영](GM_CLAUDE_CODE.md) · [체험 실행](PLAYTEST_RUNNER.md) |
| 참여 인터페이스 | [에이전트 API](AGENT_API.md) · [MCP 연결](MCP.md) |

## 실험과 제안

아래 자료에는 채택하지 않은 대안과 현재 구현의 이전 단계가 포함된다. 날짜가 있는 자료에서 ‘현재’는 그 기록을 작성한 시점이다.

- 제품과 공간의 가설은 [열린 과제](DESIGN_SPACE.md), [제품 방향 제안](PRODUCT_DIRECTION_2026_12.md), [공간 모델 비교](EXPERIMENTS.md), [초기 전역 밀도 실험](DENSITY_CONTROL.md)에 있다.
- 확장의 선택지는 [로드맵](SCALING_ROADMAP.md), [구조 제안](FINAL_ARCHITECTURE_PROPOSAL.md), [분산 세계](DISTRIBUTED_WORLD_DESIGN.md), [Railway 확장](RAILWAY_SCALE_OUT.md), [복제 묶음](REPLICATION_BATCHING.md), [최적화 대안](OPTIMIZATION_OPTIONS.md)에 있다.
- 문자 입력 연구는 [표준과 브라우저](research/IME_STANDARDS.md), [한중일 개발 사례](research/IME_LOCAL_PRACTICE.md), [글꼴 실측](research/CJK_FONT.md)에 있다.

## 과거 검증과 측정 원자료

- [누적 검증](VERIFICATION.md) · [초기 공개판](INITIAL_RELEASE.md) · [첫 방문](FIRST_VISIT_RELEASE.md) · [단일 서버 1단계](STAGE1_VERIFICATION.md)
- [초기 용량](CAPACITY_2026_11_16.md) · [부하 시험](SCALING_VALIDATION.md) · [1,000명 시험](SINGLE_SERVER_1000.md) · [12월 11일 구조 검토](ARCHITECTURE_REVIEW_2026_12_11.md) · [12월 22일 벤치마크](BENCHMARK_2026_12_22.md)
- [측정 기준](measurements/BASELINE.md) · [측정 파일 모음](measurements/)
