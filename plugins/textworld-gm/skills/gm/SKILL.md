---
name: gm
description: Literally 관리자가 상주 봇의 행동 빈도, 대사, 동작 시퀀스를 조정하거나 기존 행동을 실행할 때 사용한다.
---

먼저 gm_read로 현재 설정과 revision을 읽는다. 시간 단위는 밀리초다. states의 weight는 상태 선택 비중이고 events의 intervalMs는 사건 간격 범위다. 사용자가 요청한 변화에 해당하는 항목을 찾고, 수정할 섹션 안의 다른 항목은 복사해서 유지한다. 대사와 그림은 콘텐츠로 취급한다.

gm_validate에 기준 revision과 변경할 섹션을 보내 문맥과 실행 상한을 검사한다. 사용자가 적용을 요청하면 같은 인수로 gm_apply를 호출하고 새 버전과 달라진 행동을 알려준다. 409가 나오면 새 버전을 읽고 변경 의도를 다시 대조한다. 이전 버전으로 되돌리라는 요청에는 gm_rollback을 사용한다.

gm_preview는 공개 월드에서 한 번 실행하며 직접 조종 모드가 필요하다. 자동 활동 중에 미리보기를 요청받으면 기존 모드를 기억하고, 직접 조종으로 바꾸고, 한 번 실행한 뒤 실패한 경우에도 이전 모드로 복원한다. 시간이 초과되어 실행 여부가 모호하면 상태를 먼저 조회한다. 운영자 키는 Literally 연결 화면에서만 입력한다.

전체 행동 관찰은 gm_observe를 인수 없이 호출한다. 특정 행동 반복은 action, count, gapMs를 사용한다. 접수 뒤 gm_read의 observation으로 실제 완료·중단·제한을 확인한다. 도안 하나의 온전한 수명을 보려면 직접 조종에서 gm_preview의 design을 지정한다. gm_apply에서는 creatures 섹션 및 필요한 actions, events를 함께 검증한다.

한 도안의 trail에는 null, {text,every}, 또는 {characters,selection,every}를 쓸 수 있다. characters는 글자 묶음의 배열이며 selection은 random, sequence, pingpong 중 하나다. every에는 이동 횟수 하나 또는 [최소,최대]를 쓴다. 검증만 요청받았다면 gm_validate 후 끝낸다.
