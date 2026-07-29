/**
 * Claude 메시지 접기 — content script
 *
 * 동작 방식:
 * 1. claude.ai의 각 대화 턴(메시지) 컨테이너를 찾는다.
 *    -> 기준 선택자: .group\/message-row (Tailwind 임의 group 이름 "message-row")
 *    -> 예전에는 [data-testid^="conversation-turn-"]였으나 claude.ai가 프론트엔드를
 *       업데이트하며 사라졌다. 이 선택자도 다시 깨질 수 있다.
 *       바뀐 것 같으면 README.md의 "선택자가 깨졌을 때" 항목을 참고할 것.
 * 2. 각 턴 위에 접기/펼치기 바를 삽입한다.
 * 3. MutationObserver로 새로 렌더링되는 메시지(스트리밍 응답, 스크롤 로딩 등)에도
 *    동일하게 적용한다.
 * 4. 우측 하단에 "모두 접기 / 모두 펼치기" 플로팅 버튼을 추가한다.
 */

(function () {
  "use strict";

  const TURN_SELECTOR = '.group\\/message-row';
  const USER_MARK_SELECTOR = '[data-testid="user-message"]';
  const PROCESSED_ATTR = "data-cce-processed";
  const PREVIEW_LENGTH = 90;

  function extractPreview(node) {
    const text = (node.textContent || "").replace(/\s+/g, " ").trim();
    if (!text) return "(내용 없음)";
    return text.length > PREVIEW_LENGTH ? text.slice(0, PREVIEW_LENGTH) + "…" : text;
  }

  function isUserTurn(turnEl) {
    return !!turnEl.querySelector(USER_MARK_SELECTOR);
  }

  function makeBar(turnEl, contentWrapper) {
    const bar = document.createElement("button");
    bar.className = "cce-toggle-bar";
    bar.type = "button";

    const chevron = document.createElement("span");
    chevron.className = "cce-chevron";
    chevron.textContent = "▾";

    const roleLabel = document.createElement("span");
    roleLabel.className = "cce-role";
    roleLabel.textContent = isUserTurn(turnEl) ? "나" : "Claude";

    const preview = document.createElement("span");
    preview.className = "cce-preview";
    preview.textContent = "";

    bar.appendChild(chevron);
    bar.appendChild(roleLabel);
    bar.appendChild(preview);

    bar.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const collapsed = turnEl.classList.toggle("cce-collapsed");
      chevron.textContent = collapsed ? "▸" : "▾";
      preview.textContent = collapsed ? extractPreview(contentWrapper) : "";
    });

    return bar;
  }

  function processTurn(turnEl) {
    if (turnEl.getAttribute(PROCESSED_ATTR) === "1") return;
    if (!turnEl.textContent || !turnEl.textContent.trim()) return; // 아직 스트리밍 중일 수 있음

    // 턴의 기존 내용을 래퍼로 감싼다.
    const contentWrapper = document.createElement("div");
    contentWrapper.className = "cce-content";
    while (turnEl.firstChild) {
      contentWrapper.appendChild(turnEl.firstChild);
    }

    const bar = makeBar(turnEl, contentWrapper);

    turnEl.appendChild(bar);
    turnEl.appendChild(contentWrapper);
    turnEl.classList.add("cce-turn");
    turnEl.setAttribute(PROCESSED_ATTR, "1");
  }

  function scan(root) {
    const turns = root.querySelectorAll
      ? root.querySelectorAll(TURN_SELECTOR)
      : [];
    turns.forEach(processTurn);
  }

  function setAllCollapsed(collapsed) {
    document.querySelectorAll(`.cce-turn`).forEach((turnEl) => {
      const already = turnEl.classList.contains("cce-collapsed");
      if (already === collapsed) return;
      const bar = turnEl.querySelector(".cce-toggle-bar");
      if (bar) bar.click();
    });
  }

  function addFloatingControls() {
    if (document.querySelector(".cce-float-controls")) return;

    const wrap = document.createElement("div");
    wrap.className = "cce-float-controls";

    const collapseAllBtn = document.createElement("button");
    collapseAllBtn.type = "button";
    collapseAllBtn.className = "cce-float-btn";
    collapseAllBtn.textContent = "모두 접기";
    collapseAllBtn.addEventListener("click", () => setAllCollapsed(true));

    const expandAllBtn = document.createElement("button");
    expandAllBtn.type = "button";
    expandAllBtn.className = "cce-float-btn";
    expandAllBtn.textContent = "모두 펼치기";
    expandAllBtn.addEventListener("click", () => setAllCollapsed(false));

    wrap.appendChild(collapseAllBtn);
    wrap.appendChild(expandAllBtn);
    document.body.appendChild(wrap);
  }

  function init() {
    scan(document);
    addFloatingControls();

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
