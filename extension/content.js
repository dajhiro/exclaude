/**
 * Claude 메시지 접기 — content script
 *
 * 동작 방식:
 * 1. claude.ai의 각 대화 턴(메시지) 컨테이너를 찾는다.
 *    -> 기준 선택자: .group\/message-row (Tailwind 임의 group 이름 "message-row")
 *    -> 예전에는 [data-testid^="conversation-turn-"]였으나 claude.ai가 프론트엔드를
 *       업데이트하며 사라졌다. 이 선택자도 다시 깨질 수 있다.
 *       바뀐 것 같으면 README.md의 "선택자가 깨졌을 때" 항목을 참고할 것.
 * 2. 그중 "내가 보낸 메시지" 턴만 골라([data-testid="user-message"] 포함 여부로 판별)
 *    그 턴 전체(말풍선 좌우 여백까지 포함하는 컨테이너)를 버튼으로 만든다.
 *    hover 영역이 실제 turnEl 박스보다 넓어 보이는 건 DOM을 더 타고 올라가서가
 *    아니라 content.css의 ::before가 inset을 음수로 줘서 그 박스보다 크게
 *    그려지기 때문이다.
 *    아이콘은 따로 두지 않는다 — hover 시 배경이 살짝 어두워지는 것만으로 클릭 가능함을
 *    표시한다.
 * 3. 클릭하면 그 메시지 바로 다음에 오는 Claude의 답변 턴을 접는다(display:none).
 *    내가 보낸 메시지 자체는 항상 그대로 보인다 — 그게 "목록" 역할을 한다.
 * 4. MutationObserver로 새로 렌더링되는 메시지(스트리밍 응답, 스크롤 로딩 등)에도
 *    동일하게 적용한다.
 */

(function () {
  "use strict";

  const TURN_SELECTOR = '.group\\/message-row';
  const USER_MARK_SELECTOR = '[data-testid="user-message"]';
  // 말풍선 자체나 재시도/편집/복사 액션바는 이미 자기 자신의 클릭 동작이 있으므로
  // 행 전체를 덮는 접기 토글에서 제외한다.
  const IGNORE_SELECTOR = '[data-user-message-bubble], [data-message-action-bar]';
  const PROCESSED_ATTR = "data-cce-processed";

  function isUserTurn(turnEl) {
    return !!turnEl.querySelector(USER_MARK_SELECTOR);
  }

  // turnEl 바로 다음에 오는 턴 중, 사용자 턴이 아닌 것(=답변)을 찾는다.
  // 형제 관계로 보장되지 않으므로(중간에 래퍼가 끼어 깊이가 다를 수 있음)
  // 문서 순서를 그대로 반영하는 querySelectorAll 결과에서 인덱스로 다음 턴을 찾는다.
  function findAnswerTurn(turnEl) {
    const all = document.querySelectorAll(TURN_SELECTOR);
    const idx = Array.prototype.indexOf.call(all, turnEl);
    if (idx === -1) return null;
    const next = all[idx + 1];
    return next && !isUserTurn(next) ? next : null;
  }

  function toggleAnswer(turnEl) {
    const answer = findAnswerTurn(turnEl);
    if (!answer) return;
    answer.classList.toggle("cce-answer-collapsed");
  }

  function processTurn(turnEl) {
    if (turnEl.getAttribute(PROCESSED_ATTR) === "1") return;
    if (!isUserTurn(turnEl)) return;
    if (!turnEl.textContent || !turnEl.textContent.trim()) return; // 아직 스트리밍 중일 수 있음

    turnEl.classList.add("cce-turn");
    turnEl.setAttribute("role", "button");
    turnEl.setAttribute("tabindex", "0");
    turnEl.setAttribute("aria-label", "이 메시지에 대한 답변 접기/펼치기");

    turnEl.addEventListener("click", (e) => {
      if (e.target.closest(IGNORE_SELECTOR)) return;
      toggleAnswer(turnEl);
      // 클릭하면 tabindex="0" 때문에 turnEl이 포커스를 받는데, Claude의 액션바가
      // group-focus-within:opacity-100이라 포커스가 남아있는 동안 계속 떠 있다.
      // 마우스로 클릭한 뒤에는 바로 blur해서 원래처럼 hover가 끝나면 사라지게 한다.
      turnEl.blur();
    });
    turnEl.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target.closest(IGNORE_SELECTOR)) return;
      e.preventDefault();
      toggleAnswer(turnEl);
    });

    turnEl.setAttribute(PROCESSED_ATTR, "1");
  }

  function scan(root) {
    if (!root.querySelectorAll) return;
    root.querySelectorAll(TURN_SELECTOR).forEach(processTurn);
  }

  function init() {
    scan(document);

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node.matches && node.matches(TURN_SELECTOR)) {
            processTurn(node);
          }
          scan(node);
        });
      }
      // 스트리밍 중이던 턴이 완료되며 텍스트가 채워지는 경우 대비, 미처리 턴 재검사
      scan(document);
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
