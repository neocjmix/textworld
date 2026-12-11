# Claude Code에서 GM 행동 바꾸기

ChatGPT 플러그인과 같은 서버, 같은 도구, 같은 운영자 승인을 사용한다. 달라지는 것은 OAuth 콜백뿐이다. Claude Code는 자기 컴퓨터의 루프백 주소(`http://localhost:<포트>/callback`)로 승인 코드를 받는다. 도구 목록과 편집 규칙은 [ChatGPT 안내](GM_CHATGPT.md)와 같다.

## 설치

플러그인으로 설치하면 MCP 연결과 GM 스킬을 함께 받는다.

```text
/plugin marketplace add neocjmix/textworld
/plugin install textworld-gm@literally
```

MCP 서버만 추가하려면 다음 명령을 쓴다.

```sh
claude mcp add --transport http literally-gm https://textworld-production-987c.up.railway.app/gm/mcp
```

## 승인

1. Claude Code에서 `/mcp`를 열고 `literally-gm`(플러그인은 `plugin:textworld-gm:literally-gm`)을 선택해 인증한다. 터미널에서는 `claude mcp login literally-gm`을 실행한다.
2. 브라우저에 **Claude Code에 GM 연결** 화면이 뜬다. 주소가 Literally 운영 도메인인지 확인한다.
3. **Literally 운영자 키**(Railway의 `TEXTWORLD_GM_TOKEN`)를 입력한다.
4. 브라우저가 `localhost`로 돌아가면 연결이 끝난다.

SSH처럼 브라우저가 없는 환경에서는 `claude mcp login --no-browser literally-gm`을 실행한다. 출력된 주소를 다른 기기에서 열어 승인한 뒤, 이동한 `http://localhost:…/callback?…` 주소를 터미널에 붙여 넣는다.

> bot-0001의 현재 혼잣말 간격을 알려줘.
>
> 혼잣말은 4~6분마다 하고, 다른 행동은 그대로 둬. 검증한 뒤 적용해.

## 서버가 받는 연결

| 클라이언트 | 등록하는 콜백 | 클라이언트 인증 |
| --- | --- | --- |
| ChatGPT | `https://chatgpt.com/connector_platform_oauth_redirect`, `https://chatgpt.com/connector/oauth/…` | 비밀값(basic/post) 또는 none |
| Claude 웹·데스크톱 커넥터 | `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback` | 같음 |
| Claude Code | `http://localhost:<포트>/callback`, `127.0.0.1`, `[::1]` | none + PKCE |

- 루프백 콜백은 등록한 호스트와 경로가 같아야 한다. 포트는 실행마다 달라져도 된다(RFC 8252 §7.3).
- 승인 코드는 승인 요청에 쓴 콜백에서만 교환된다.
- 승인 화면의 `form-action`은 해당 요청의 콜백 출처만 허용한다.
- 토큰 수명과 갱신 규칙은 ChatGPT와 같다. 접근 토큰은 1시간, 갱신 토큰은 승인부터 최대 7일이다.

## 검증

- `tests/gm-claude-code.test.js`는 MCP SDK의 OAuth 클라이언트로 다음을 확인한다. 등록, 승인, 도구 호출, 포트를 바꾼 재승인, 허용하지 않는 콜백 거부.
- 실제 Claude Code 2.1.345로 로컬 서버에 `claude mcp add` → `claude mcp login --no-browser` → 운영자 승인을 실행했다. 상태가 "Needs authentication"에서 "Connected"로 바뀌는 것을 확인했다.
