# Literally · 세계법칙 3.1 실험과 인계

**[Codex 실행 지시](START-HERE-CODEX.md) · [실험 결과와 결정](BALANCE.md) · [세계법칙 2안](laws-v2.md) · [최종 검증 데이터](data/verify.json)**

제품의 기준 커밋은 [74c464a](https://github.com/neocjmix/textworld/commit/74c464a211b0e2eaa2045e1821c1897073d2244b)다. 이 브랜치에는 독립 실험과 제품 구현을 이어받을 문서가 들어 있다. 공개 서비스는 기준 시험에 쓰지 않는다. 실험 입력은 모두 합성 자료다.

## Codex에서 바로 시작

> neocjmix/textworld의 codex/world-laws-v3.1 브랜치에서 experiments/world-laws-v3.1 폴더만 임시로 추출해. 그 안의 START-HERE-CODEX.md를 내 작업 지시로 읽고, 먼저 기준 시험을 재현한 뒤 최신 제품 소스에서 P0부터 P6까지 진행해. 사용자 변경을 보존하고 참조 모형과 실제 엔진을 독립적으로 검증해. 공개 지도에 합성 부하·체험 봇을 실행하지 마. 구현, 검증 및 배포 상태를 나눠 보고해.

현재 저장소 루트에서 실행하면 이 브랜치를 체크아웃하지 않고도 자료를 꺼낼 수 있다.

```sh
set -eu
repo="$(git rev-parse --show-toplevel)"
git -C "$repo" fetch --no-tags origin refs/heads/codex/world-laws-v3.1
ref="$(git -C "$repo" rev-parse 'FETCH_HEAD^{commit}')"
kit="$(mktemp -d)"
git -C "$repo" archive --format=tar --output="$kit/ref.tar" "$ref:experiments/world-laws-v3.1"
tar -xf "$kit/ref.tar" -C "$kit"
node "$kit/lab/preflight.mjs" "$repo"
```

기준 시험은 현재 제품 저장소를 읽기 전용으로 사용한다. 기준 시점과 다른 엔진 파일은 로컬 Git 객체에서 읽고, 해시를 확인한 뒤 임시 폴더에서만 실행한다. 이미 이 자료 브랜치를 체크아웃했다면 저장소 루트에서 `node experiments/world-laws-v3.1/lab/preflight.mjs .`만 실행해도 된다. `--quick`은 긴 수치 재현만 생략하고 `--all`은 개발 중 버린 대안까지 실행한다.

[비교 화면](literally-lab.html)은 브라우저에서 로컬 파일로 열면 동작한다. 실행 지시와 시뮬레이션은 화면 없이도 사용할 수 있다.

## 재현 명령

아래 개별 명령은 이 폴더에서 Node.js 24 이상으로 실행한다. 추가 의존성은 없다. 실험 당시 Node 24.24.0을 사용했다.

```sh
node --test lab/rules.test.mjs
node lab/vectors.mjs --check
node lab/replay.mjs
node lab/reader-check.mjs
```

- 앞의 두 명령은 17개 규칙 시험과 5개 시나리오의 사건별 예상값 578개를 확인한다.
- `node lab/replay.mjs`는 채택안의 주요 결과 4개를 다시 만들어 저장본과 비교한다. `--all`을 붙이면 개발 과정의 11개 결과까지 포함한다. `--output <비어있는-별도-폴더>`를 붙이면 비교 없이 새 파일을 출력한다. 기존 결과를 덮어쓰지 않는다.
- `node lab/build-reader.mjs`로 기존 결과와 실행 지시에서 HTML을 다시 만들 수 있다. `reader-check.mjs`는 모의 DOM에서 43개 데이터 선택과 복사 두 경로를 확인한다. 실제 브라우저와 실기기 화면 시험은 남아 있다.
- 실제 엔진 대조에는 신뢰할 수 있는 TextWorld 저장소가 필요하다. `node lab/engine-check.mjs /absolute/path/to/textworld`로 실행한다. 저장소는 기본 밀도 환경을 쓴다. 기준 14개 파일의 Git blob 해시가 다르면 중단한다. 최신 소스를 점검하고 기준판과 구별해 비교하려면 `--current`를 추가할 수 있다. 별도 메모리 DB와 테스트용 임시 SQLite만 사용한다. 공개 서비스에 접속하지 않는다.

## 결과 지도

| 파일 | 의미 |
|---|---|
| `data/verify.json` | 최종 비교와 7개 가설 판정. v2가 기존 설계, v30이 중간안, v31이 채택안이다. |
| `data/verify-ecosystem.json` | 하트·입질·방문 간격·GM 기회별 비교 |
| `data/irregular.json`, `data/courtesy.json` | 정해진 칸 배정을 제거한 실험과 자리 추천 대조 |
| `data/engine.json`, `data/test.txt` | 실제 고정 버전과의 대조 및 Node 단위 시험 결과 |
| `data/vectors.json` | 제품 엔진 대조용 합성 입력, 예상 출력, 살아 있는 상태의 해시 |
| `data/screen.json`, `fragment.json`, `refine.json`, `holdout.json` | 기본 구절 수, 안내, 문맥 조정과 독립 시드 검증 |
| `data/elastic.json`, `confirm.json`, `pressure.json`, `pressure-confirm.json` | 빈 공간을 반영하는 기억량과 앞 구절 보호 배수의 대안 |
| `data/final.json`, `ecosystem.json`, `reserve.json` | 3.0의 실패 사례와 보정 실험. 과거 이름 final은 최종 채택을 의미하지 않는다. |

## 제품 구현과 비교하는 계약

`data/vectors.json`의 각 case는 새 세계에서 시작한다. world 값은 0부터 시작하는 좌표계와 epoch, profile은 기준 계수다. case.options가 우선한다. event는 첫 요소가 명령이고 나머지는 `lab/ecology.mjs`에 넘기는 인자다. `commit`은 정규화된 최종 변경 셀만 받는다. 버전 미지정 시 직전 승인 번호에 1을 더한다. 명령이 중복 또는 차단되면 버전을 올리지 않는다. 모형에서는 파생 삭제에 별도 버전을 만들지 않는다.

`expected.liveHash`는 남아 있는 모든 머리 글자를 y, x 오름차순으로 정렬하고 `[x,y,width,text,author,version,source,R,H,D,K]` 배열의 배열을 JSON.stringify로 직렬화한 UTF-8 바이트의 SHA-256이다. `deleted`는 파생 소멸로 지운 [x,y,version] 목록이다. 원래 입력으로 직접 덮인 글은 따로 기록하지 않는다. 희소 자료구조와 시퀀스가 달라도 이 의미로 정규화하면 비교할 수 있다. `lab/vectors.mjs` 자체를 실행하는 것은 키트의 재현 시험이다. 실제 제품의 결과는 별도의 브리지에서 받아 비교해야 한다.

## 검증 범위

실제 입력 수락과 반각·전각·삭제·지도 변환은 기준 엔진에 직접 넣어 대조했다. 실험의 자리 선택, 스캐빈저, 감정표현, 장소 자국, GM 행동은 독립 규칙 모델 또는 합성 fixture다. 일반 글에 닿는 편집·하트 자국은 모형에 포함했고 실제 지형의 모든 변화에서 자국이 파생되는 경로는 제품 구현 단계다. 실시간 소켓, 자동화 경로 전체, 편집 중 기기 간 경합, 장시간 장애 복원과 실제 사용자의 반응은 검증 전이다.

