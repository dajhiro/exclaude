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
 *    말풍선 왼쪽에 쉐브론 버튼을 삽입한다.
 * 3. 쉐브론을 클릭하면 메시지 내용을 접고, 대신 한 줄짜리 미리보기 텍스트를 보여준다
 *    (완전히 숨기지 않고 "목록"처럼 자리를 남겨 어디에 무슨 메시지가 있었는지 알 수 있게 함).
 * 4. MutationObserver로 새로 렌더링되는 메시지(스트리밍 응답, 스크롤 로딩 등)에도
 *    동일하게 적용한다.
 */

(function () {
  "use strict";

  const TURN_SELECTOR = '.group\\/message-row';
  const USER_MARK_SELECTOR = '[data-testid="user-message"]';
  const PROCESSED_ATTR = "data-cce-processed";
  const PREVIEW_LENGTH = 60;

  function isUserTurn(turnEl) {
    return !!turnEl.querySelector(USER_MARK_SELECTOR);
  }

  // claude.ai 자체 라이트/다크 테마 설정에 맞춰 아이콘 색을 고른다.
  // (OS의 prefers-color-scheme와 별개로 앱 내 테마 토글이 있을 수 있어, 실제 렌더된
  // 배경색의 밝기를 직접 계산한다.)
  function isDarkBackground() {
    const bg = getComputedStyle(document.body).backgroundColor;
    const m = bg.match(/\d+/g);
    if (!m) return true;
    const [r, g, b] = m.map(Number);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5;
  }

  function extractPreview(text) {
    const clean = (text || "").replace(/\s+/g, " ").trim();
    if (!clean) return "(내용 없음)";
    return clean.length > PREVIEW_LENGTH ? clean.slice(0, PREVIEW_LENGTH) + "…" : clean;
  }

  function makeChevronButton(themeClass) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cce-chevron-btn " + themeClass;
    btn.setAttribute("aria-label", "메시지 접기/펼치기");
    btn.innerHTML =
      '<svg class="cce-chevron-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">' +
      '<polyline points="9 6 15 12 9 18"></polyline></svg>';
    return btn;
  }

  function processTurn(turnEl) {
    if (turnEl.getAttribute(PROCESSED_ATTR) === "1") return;
    if (!isUserTurn(turnEl)) return;
    if (!turnEl.textContent || !turnEl.textContent.trim()) return; // 아직 스트리밍 중일 수 있음

    const originalText = turnEl.textContent;

    // 턴의 기존 내용을 래퍼로 감싼다.
    const contentWrapper = document.createElement("div");
    contentWrapper.className = "cce-content";
    while (turnEl.firstChild) {
      contentWrapper.appendChild(turnEl.firstChild);
    }

    const themeClass = isDarkBackground() ? "cce-theme-dark" : "cce-theme-light";
    const chevron = makeChevronButton(themeClass);
    const icon = chevron.querySelector(".cce-chevron-icon");

    let placeholder = null;

    chevron.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const collapsed = turnEl.classList.toggle("cce-collapsed");
      icon.style.transform = collapsed ? "rotate(0deg)" : "";

      if (collapsed) {
        placeholder = document.createElement("div");
        placeholder.className = "cce-placeholder " + themeClass;
        placeholder.textContent = extractPreview(originalText);
        placeholder.addEventListener("click", () => chevron.click());
        turnEl.appendChild(placeholder);
      } else if (placeholder) {
        placeholder.remove();
        placeholder = null;
      }
    });

    turnEl.appendChild(chevron);
    turnEl.appendChild(contentWrapper);
    turnEl.classList.add("cce-turn");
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
