# Claude 메시지 접기 (확장프로그램)

claude.ai 대화에서 메시지 하나하나를 클릭 한 번으로 접고 펼칠 수 있게 해주는
크롬(Chromium 계열: Chrome, Edge, Brave 등) 확장프로그램입니다.

## 설치 방법 (개발자 모드로 로드)

1. 이 폴더(`claude-collapse-extension`)를 컴퓨터에 저장합니다.
2. Chrome에서 주소창에 `chrome://extensions` 를 입력합니다.
3. 오른쪽 위 **개발자 모드** 토글을 켭니다.
4. **압축해제된 확장 프로그램을 로드합니다** 버튼을 클릭합니다.
5. 이 폴더(`claude-collapse-extension`)를 선택합니다.
6. [claude.ai](https://claude.ai) 탭을 새로고침합니다.

Edge는 `edge://extensions`, Brave는 `brave://extensions` 에서 동일하게 진행하면 됩니다.

## 사용법

- 각 메시지에 마우스를 올리면 위쪽에 접기 바(▾ 나/Claude)가 나타납니다. 클릭하면 접힙니다.
- 접힌 메시지는 첫 90자 정도의 미리보기만 남습니다. 다시 클릭하면 펼쳐집니다.
- 화면 오른쪽 아래 **모두 접기 / 모두 펼치기** 버튼으로 현재 보이는 메시지를 한 번에 정리할 수 있습니다.
- 새 메시지가 스트리밍되어 나타나도 자동으로 접기 기능이 적용됩니다.

## 알려진 제한

- 새로고침하면 접힌 상태는 초기화됩니다 (세션 간 상태 저장은 하지 않음).
- 매우 긴 대화에서 스크롤로 새 메시지가 로드될 때 약간의 지연이 있을 수 있습니다.

## 선택자가 깨졌을 때 (claude.ai 업데이트로 동작하지 않을 때)

이 확장은 claude.ai의 비공식 DOM 구조(`data-testid="conversation-turn-…"`)를 기준으로
동작합니다. Anthropic이 프론트엔드를 업데이트하면 이 구조가 바뀌어 접기 바가 더 이상
나타나지 않을 수 있습니다. 이런 경우:

1. claude.ai 페이지에서 메시지 영역을 마우스 오른쪽 클릭 → **검사(Inspect)** 를 엽니다.
2. 메시지 하나를 감싸는 가장 바깥 `<div>`를 찾아 어떤 속성(`data-testid`, `class` 등)이
   붙어 있는지 확인합니다.
3. `content.js` 상단의 `TURN_SELECTOR` 값을 새로 찾은 선택자로 바꿉니다.
4. `chrome://extensions` 에서 이 확장의 **새로고침(⟳)** 버튼을 누르고, claude.ai 탭도
   새로고침합니다.

## 파일 구성

- `manifest.json` — 확장프로그램 설정 (Manifest V3)
- `content.js` — 메시지를 찾아 접기 UI를 삽입하는 로직
- `content.css` — 접기 바 및 플로팅 버튼 스타일
