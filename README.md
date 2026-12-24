# Literally

공개 서비스 이름은 **Literally**이며, 개발 코드네임은 **텍스트월드(Textworld)**입니다.

**함께 쓰는 지도.** 하나의 글자 지도 위에서 다른 사람의 커서를 보며 함께 씁니다. 글은 끼워 넣지 않고 덮어쓰며, 남긴 글은 한동안 그 자리에 머물러 나중에 온 누군가가 읽어 주기도 합니다. 휴대폰이나 태블릿에서 [공개 실험 지도](https://textworld-production-987c.up.railway.app)를 열면 가입 없이 바로 들어갑니다. 의견은 [Discussions](https://github.com/neocjmix/textworld/discussions)에 남겨 주세요.

<img src="public/images/gate-map.png" alt="휴대폰에서 네 사람이 함께 글을 쓴 지도" width="280">

[공개 지도](https://textworld-production-987c.up.railway.app/) · [이동과 글쓰기](docs/INTERACTION_DESIGN.md) · [에이전트 API](docs/AGENT_API.md) · [MCP 연결](docs/MCP.md) · [Railway 배포](docs/DEPLOYMENT.md)

## 문서 안내

> 사람들은 하나의 살아 있는 문자 세계에 함께 존재한다.
>
> 각자가 남긴 글은 장소의 일부가 되고, 다른 사람의 행동과 만나 예상하지 못한 의미를 만들어낸다.

| 궁금한 것 | 기준 문서 | 다루는 내용 |
| --- | --- | --- |
| 세계가 지켜야 할 원칙은 무엇인가 | [제품 헌법](docs/PRODUCT_CONSTITUTION.md) | 전문과 18개 조항, 개정 권한 |
| 어떤 조건에서 무슨 일이 일어나는가 | [세계 규칙](docs/WORLD_RULES.md) | 장소, 성장과 수축, 이어쓰기, 하트, 풍화, 스캐빈저 |
| 손을 움직이면 화면은 어떻게 반응하는가 | [상호작용 설계](docs/INTERACTION_DESIGN.md) | 이동과 조망, 입력, 실수 교정, 발견과 안내 |
| 구현이 무엇을 보장하고 어떻게 시험하는가 | [기술 원칙](docs/ENGINEERING.md) | 무결성, 동시 변경, 재접속, 검증과 알려진 한계 |
| 서비스를 어떻게 운영하는가 | [운영](docs/OPERATIONS.md) | 배포, 운영자 호출, 봇과 테스트, 계측 |
| 왜 이렇게 정했는가 | [결정 기록](docs/DECISIONS.md) | 채택한 선택, 기각한 대안, 실험 결과와 변경 이력 |

원칙은 헌법을 따릅니다. 동작을 바꿀 때는 해당 기준 문서를 갱신하고 중요한 이유를 결정 기록에 남깁니다. 과거 실험의 수치나 제안은 당시 맥락에서 읽어 주세요. [전체 문서 색인](docs/README.md) · [작업 계약](AGENTS.md)

## 로컬 실행

Node.js 24 이상에서 실행합니다.

```sh
npm ci
npm start
```

휴대폰·태블릿 또는 브라우저의 모바일 기기 에뮬레이션으로 `http://localhost:3000`을 엽니다. 데스크톱 화면에는 모바일 접속 안내가 표시됩니다. 같은 서버의 참여자가 글과 커서를 공유합니다. 한 DB에는 서버 프로세스 하나만 연결하세요.

[실행 환경과 저장소](docs/OPERATIONS.md#로컬-실행) · [로컬 검증 명령](docs/ENGINEERING.md#로컬-검증) · [UI 명칭 사전](docs/UI_GLOSSARY.md)

## 라이선스

코드는 [MIT](LICENSE)입니다. 글꼴(`public/fonts/`)은 SIL Open Font License 1.1, Unicode 폭 데이터는 Unicode License를 따릅니다.
