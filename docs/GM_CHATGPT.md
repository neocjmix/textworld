# ChatGPT에서 GM 행동 바꾸기

[ChatGPT 플러그인](https://chatgpt.com/plugins)에서 **+ → Add custom MCP server**를 선택한다. 이름은 **Literally GM**, 주소는 아래와 같다.

```text
https://textworld-production-987c.up.railway.app/gm/mcp
```

인증은 **OAuth**, 클라이언트 등록은 **자동 등록(DCR)** 을 선택한다. Client ID와 Client Secret 입력란은 비운다. **Create as a plugin**을 누르고 연결 화면의 주소가 Literally 운영 도메인인지 확인한다. **Literally 운영자 키**에 기존 GM 조종실의 키(Railway의 `TEXTWORLD_GM_TOKEN`)를 입력해 승인한다. 등록 메뉴는 계정과 워크스페이스의 개발자 설정에 따라 다를 수 있다. 새 대화에서 플러그인을 선택한다.

> bot-0001의 현재 혼잣말 간격을 알려줘.
>
> 혼잣말은 4~6분마다 하고, 다른 행동은 그대로 둬. 검증한 뒤 적용해.
>
> hop_walk를 한 번 보여주고 자동 모드로 돌아가.

[설치용 플러그인 패키지](../plugins/textworld-gm)는 ChatGPT와 [Claude Code](GM_CLAUDE_CODE.md)가 함께 쓴다. 이 패키지는 같은 주소와 OAuth 등록 방식, 행동 편집용 스킬을 포함한다. [OpenAI 플러그인 연결 절차](https://developers.openai.com/plugins/deploy/connect-chatgpt/)에서 현재 ChatGPT 메뉴를 확인할 수 있다.

| 도구 | 동작 |
| --- | --- |
| gm_read | 행동 설정, 현재 모드와 버전, 복원 가능한 버전 및 스캐빈저 호출 상태 조회 |
| gm_summon · gm_dismiss | 일반 지도에 스캐빈저 한 마리 호출, 해당 호출만 취소하거나 귀환 |
| gm_validate | 변경할 섹션을 기존 설정에 합쳐 검증 |
| gm_apply | 검증과 버전 확인을 거쳐 새 버전을 저장 |
| gm_rollback | 지정한 버전의 설정을 새 버전으로 복원 |
| gm_mode · gm_preview · gm_cancel | 자동/직접 조종 전환, 등록된 행동을 공개 월드에서 한 번 실행, 진행 중 행동 중단 |
| gm_observe | 전체 행동을 순서대로 시연하거나 선택한 한 행동을 지정한 횟수만큼 반복 |

편집 단위는 rhythm, states, events, actions, phrases, pictures, creatures 중 한 개 이상의 섹션이다. 포함한 섹션 전체를 교체한다. 상태 가중치 하나를 바꾸려면 현재 states를 읽고 해당 값만 고친 배열을 보낸다. 조종실에서 먼저 저장해 기준 버전이 달라지면 요청이 거절된다.

Literally가 운영자 승인을 확인한 뒤 이 MCP 전용 접근 토큰(1시간)과 갱신 토큰(승인부터 최대 7일)을 발급한다. 갱신할 때 두 토큰 모두 교체한다. 운영 키를 변경하고 재배포하면 기존 연결도 만료된다. 만료된 연결에는 다시 승인이 필요하다. 참여자용 `/mcp`는 별도의 테스트 키를 요구한다.

## 스캐빈저 한 번 부르기

“서울 시청에 아른을 한 번 불러 줘”는 `gm_summon({kind:"lens",place:"seoul"})`로 실행한다. 상주 GM의 모드를 유지한다. 명시적으로 실제 식사를 요청한 경우만 `feed:true`를 넣는다. `gm_read`의 `scavenger`로 목격 여부를 확인하고, `map`이 있으면 Literally 운영 도메인을 앞에 붙여 지도를 연다. 취소할 때는 `gm_dismiss({id:scavenger.id})`를 쓴다. [호출 위치와 식사 규칙](GM_BOT.md#스캐빈저-호출)

## 집중 관찰과 도안 편집

기존 연결에 새 도구가 보이지 않으면 연결 설정에서 도구 목록을 새로고침한 뒤 새 대화에서 확인한다. 서버는 `gm_summon`과 `gm_dismiss`를 포함해 도구 10개를 제공한다.

트레일 확장은 도구 수를 바꾸지 않는다. `gm_read`로 읽은 creatures 섹션의 대상 도안에 예를 들어 `"trail":{"characters":["·","˚","⋆"],"selection":"pingpong","every":[1,3]}`을 넣고 `gm_validate`로 검사한다. 적용 요청을 받은 경우만 `gm_apply`로 저장한다. 서버 배포 후에도 ChatGPT가 characters 또는 범위형 every를 거절하면 플러그인 설정에서 도구를 새로고침하고 새 대화에서 다시 연다. 서버의 `tools/list`에서 gm_validate와 gm_apply의 입력 스키마를 확인할 수 있다.

`gm_observe({})`는 현재 공개 월드에서 모든 등록 행동을 순서대로 시연한다. `gm_observe({action:"small_jump",count:5,gapMs:800})`는 선택 행동만 반복한다. 시작 응답은 접수 상태이며 이후의 진행과 오류는 gm_read의 observation에 표시한다. gm_cancel로 중단할 수 있다. 직접 조종에서 `gm_preview({design:"glider"})`를 호출하면 선택 도안을 원래 수명으로 볼 수 있다. gm_validate와 gm_apply의 creatures 섹션으로 도안을 관리한다. [시간·예산·편집 규칙](GM_BOT.md)
