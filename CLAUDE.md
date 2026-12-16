# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 프로젝트

식단 룰렛은 돌림판을 돌려 오늘 먹을 메뉴를 골라 주는 정적 웹 페이지다. 앱 전체가 `index.html` 한 파일에 들어 있다(인라인 CSS와 인라인 `<script>` 하나). 프레임워크, 번들러, 서버는 없고 브라우저로 파일을 바로 열면 된다. 화면 문구, 코드 주석, 테스트 이름은 모두 한국어다. git 저장소이고 원격은 `origin` = https://github.com/idten/new_project (기본 브랜치 `main`)이다.

## 명령

```bash
npm run verify    # lint → build → test 전부. 작업을 마치거나 커밋하기 전에 이것으로 확인한다
npm run lint      # ESLint(인라인 스크립트와 .mjs 파일) + html-validate(index.html)
npm run build     # scripts/build.mjs: 검사를 통과하면 dist/index.html로 복사
npm test          # node:test + jsdom (tests/*.test.mjs)
node --test --test-name-pattern="메뉴를 추가" tests/app.test.mjs   # 이름 일부로 테스트 하나만 실행
node .claude/hooks/verify.mjs    # 훅과 같은 검사를 직접 실행
```

## index.html 스크립트 구조

스크립트 전체가 `{ ... }` 블록 안에 있어서 전역에 아무것도 노출하지 않는다. 그래서 테스트는 함수를 import할 수 없고, DOM을 클릭하고 입력해서 동작을 확인한다.

- **상태와 저장**: 상태는 `menus`, `recent`, `prefs` 세 변수가 전부다. localStorage 키는 `K`에 모여 있고 `mealRoulette.menus.v1`처럼 버전이 붙어 있다. 저장 형식을 바꾸면 키 버전도 올린다. 읽을 때 `load()`가 파싱 실패를 기본값으로 바꾸고, `clean()`과 필터가 항목 하나하나를 검증한다. `save()`는 저장 오류를 일부러 무시한다.
- **렌더링**: 상태를 바꾼 뒤 `renderAll()`을 부른다. 이 함수는 `drawWheel`, `renderControls`, `renderResult`, `renderManage`를 차례로 불러 각 영역의 `innerHTML`을 통째로 다시 만든다. 사용자가 입력한 문자열(메뉴 이름, 설명, id)은 템플릿에 넣기 전에 반드시 `esc()`를 거친다.
- **이벤트**: 버튼마다 리스너를 달지 않는다. 컨테이너(`#cats`, `#excl`, `#recent`, `#result`, `#groups`, `#mstatus`, `#rconf`)에 이벤트를 위임하고 `data-cat`, `data-n`, `data-rm`, `data-del` 속성으로 대상을 찾는다. 내부가 innerHTML로 매번 다시 그려지기 때문에, 버튼에 직접 단 리스너는 다음 렌더링 때 사라진다. 모든 핸들러는 맨 앞의 `if(spinning)return`으로 돌림판이 도는 동안 조작을 막는다.
- **후보**: `candidates()`는 켜진 카테고리의 메뉴에서 최근에 확정한 메뉴 `prefs.excludeN`개를 뺀 목록이다. `drawWheel()`은 이 목록을 `wheelItems`에 고정하고 SVG 조각을 그린다.
- **돌리기**: `spin()`은 당첨 인덱스를 `rand()`(crypto 사용)로 먼저 정하고, 그 조각이 포인터 아래 멈추도록 최종 각도를 계산한다. 애니메이션은 requestAnimationFrame으로 4.6초 동안 돈다. `prefers-reduced-motion`이 켜져 있으면 애니메이션 없이 `done()`을 바로 부른다. 멈춘 각도가 가리키는 조각(`indexAt()`)이 당첨과 다르면 console.warn을 남기므로, 각도 계산을 바꾼 뒤에는 둘이 여전히 일치하는지 확인한다.
- **테마**: CSS 변수와 `light-dark()`로 라이트와 다크를 함께 정의한다. `:root[data-theme]`로 한쪽을 강제할 수 있다.

## 검사 도구가 기대하는 것

- `scripts/build.mjs`는 인라인 스크립트가 컴파일되는지 확인한다. 또 스크립트 안의 `$('#아이디')`(작은따옴표 형태)마다 같은 `id="..."`가 파일 어딘가(템플릿 문자열 포함)에 있는지 확인한다. 요소를 찾을 때 이 형태를 쓰면 id 오타가 빌드에서 걸린다.
- `tests/app.test.mjs`의 `openPage(storage)`는 jsdom에서 페이지 스크립트를 실행한다. 이때 `matchMedia`를 모션 줄이기가 켜진 것처럼 바꿔 두므로 돌리기가 그 자리에서 끝난다. `storage` 인자로 localStorage를 미리 채울 수 있다. 테스트는 기본 메뉴 개수(전체 42개, 중식 7개 등)를 그대로 단언하므로, `RAW` 기본 메뉴를 바꾸면 테스트도 함께 고쳐야 한다.
- ESLint는 `eslint-plugin-html`로 인라인 스크립트를 `sourceType: script`와 브라우저 전역 기준으로 검사한다. 기존 `catch(e){}` 패턴 때문에 `caughtErrors: 'none'`과 `allowEmptyCatch`를 켜 두었다. html-validate에서는 `no-inline-style`과 `no-implicit-input-type`을 꺼 두었다.

## Claude Code 설정 (.claude/)

- **훅**: `.claude/settings.json`에 등록되어 있고 `.claude/hooks/verify.mjs`를 실행한다.
  - Stop 훅은 마지막 검사 이후 프로젝트 파일이 바뀌었으면 lint → build → test를 돌린다. 실패하면 exit 2를 돌려주고 실패 출력을 Claude에게 보여 주어 계속 고치게 한다. 연속 3번까지만 이렇게 붙잡는다.
  - PreToolUse(Bash) 훅은 `git commit` 명령일 때 같은 검사를 하고, 실패하면 커밋을 막는다.
  - 검사 결과는 파일 해시와 함께 `.claude/hooks/.verify-state.json`에 캐시된다. 해시를 계산할 때 `node_modules`, `dist`, `.git`, 상태 파일, `settings.local.json`은 뺀다.
- **코드 리뷰**: `review-code` 스킬(`.claude/skills/review-code/`)이 리뷰 절차와 한국어 보고 형식을 정한다. `code-review-agent` 서브에이전트는 이 스킬을 미리 불러와 읽기 전용으로 리뷰한다. 웹 코드용 체크리스트는 `references/web-checklist.md`에 있다.
