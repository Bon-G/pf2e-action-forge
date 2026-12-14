# PF2e 행동 제작기 (Action Forge)

Foundry v14 / PF2e 시스템 8.x 용. 주문 제작기(pf2e-spell-forge)와 연동되지만 서로 필수는 아닙니다.

- 아이템 디렉터리 상단의 **행동 제작기** 버튼 → 활성화/사용 빈도/요구 사항/트리거/효과/이펙트를 선택해 액션 또는 소모품 생성
- 소모품: 사용 → 팝업에 장비 드래그 → 장비 설명에 추가, 장비를 착용하면 액션 탭에 액션 표시
- 전투 중 **액션 트래커**(하단 가로 / 좌·우 세로)와 **액션 리마인더**(토큰 옆 아이콘)
- JB2A + Sequencer 가 있으면 자동으로 이펙트 재생 (`dev/gen-vfx.mjs` 로 effects.js 재생성)

개발용 검사: `node dev/test-track.mjs`, `node dev/check-lang.mjs`, `node dev/test-load.mjs`
