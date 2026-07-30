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
 *    아이콘은 따로 두지 않는다 — hover 시 배경이 살짝 어두워지는 것만으로 클릭 가능함을
 *    표시한다.
 * 3. 클릭하면 그 메시지 바로 다음에 오는 Claude의 답변 턴을 접는다(display:none).
 *    내가 보낸 메시지 자체는 항상 그대로 보인다 — 그게 "목록" 역할을 한다.
 * 4. MutationObserver로 새로 렌더링되는 메시지(스트리밍 응답, 스크롤 로딩 등)에도
 *    동일하게 적용한다.
 * 5. 접은 답변 목록은 chrome.storage.local에 대화(URL의 conv id)별로 저장해서
 *    새로고침·확장 업데이트 후에도 유지한다. 답변 턴을 식별할 안정적인 id가
 *    따로 없어서, claude.ai가 접근성용으로 붙여주는 aria-posinset("N개 메시지
 *    중 M번째")을 그대로 쓴다 — DOM 인덱스(data-rs-index)는 가상 스크롤 재활용
 *    슬롯 번호라 새로고침 시 값이 달라질 수 있어 못 쓴다.
 * 6. 헤더의 "공유" 버튼 왼쪽에 "모두 접기/모두 펼치기" 버튼을 끼워 넣는다.
 *    공유 버튼을 그대로 복제해서 스타일을 맞추고, 현재 렌더된 답변이 전부
 *    접혀 있는지에 따라 라벨이 바뀐다.
 */

(function () {
  "use strict";

  const TURN_SELECTOR = '.group\\/message-row';
  const USER_MARK_SELECTOR = '[data-testid="user-message"]';
  // 말풍선 자체나 재시도/편집/복사 액션바는 이미 자기 자신의 클릭 동작이 있으므로
  // 행 전체를 덮는 접기 토글에서 제외한다.
  const IGNORE_SELECTOR = '[data-user-message-bubble], [data-message-action-bar]';
  const PROCESSED_ATTR = "data-cce-processed";
  const STORAGE_PREFIX = "cce-collapsed:";
  const TOGGLE_ALL_ID = "cce-toggle-all";
  // 헤더의 "공유" 버튼. 언어 설정에 따라 텍스트가 바뀌므로 텍스트가 아닌 이
  // data-testid로 찾는다. 우리 버튼을 그 바로 왼쪽에, 같은 클래스로 복제해
  // 끼워 넣어서 같은 스타일(hover/포커스 등)을 그대로 물려받는다.
  const SHARE_BUTTON_SELECTOR = '[data-testid="wiggle-controls-actions-share"]';
  const LABEL_COLLAPSE = "모두 접기";
  const LABEL_EXPAND = "모두 펼치기";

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

  function getConversationId() {
    const m = location.pathname.match(/\/chat\/([^/]+)/);
    return m ? m[1] : location.pathname;
  }

  function getPosInset(turnEl) {
    const article = turnEl.closest("[aria-posinset]");
    return article ? article.getAttribute("aria-posinset") : null;
  }

  // 현재 대화의 접힌 답변 posinset 목록. 대화가 바뀌면 다시 불러온다.
  let currentConvId = null;
  let collapsedSet = new Set();
  let storageLoaded = false;

  function loadCollapsedSet(convId) {
    storageLoaded = false;
    chrome.storage.local.get([STORAGE_PREFIX + convId], (result) => {
      const arr = result[STORAGE_PREFIX + convId] || [];
      collapsedSet = new Set(arr);
      storageLoaded = true;
      // 이미 그려진 답변 중 저장된 것과 맞는 게 있으면 지금 바로 접는다.
      scan(document);
    });
  }

  function saveCollapsedSet() {
    chrome.storage.local.set({ [STORAGE_PREFIX + currentConvId]: Array.from(collapsedSet) });
  }

  // location.pathname이 바뀌었으면(SPA 내 대화 전환) 새 대화의 저장 목록을 불러온다.
  function ensureConversationContext() {
    const convId = getConversationId();
    if (convId === currentConvId) return;
    currentConvId = convId;
    loadCollapsedSet(convId);
  }

  function applyCollapsedState(answer) {
    const posinset = getPosInset(answer);
    if (!posinset) return;
    answer.classList.toggle("cce-answer-collapsed", collapsedSet.has(posinset));
  }

  function toggleAnswer(turnEl) {
    const answer = findAnswerTurn(turnEl);
    if (!answer) return;
    const collapsed = answer.classList.toggle("cce-answer-collapsed");
    const posinset = getPosInset(answer);
    if (posinset) {
      if (collapsed) collapsedSet.add(posinset);
      else collapsedSet.delete(posinset);
      saveCollapsedSet();
    }
    updateToggleAllButton();
  }

  // 현재까지 렌더링된 답변 턴 전체(가상 스크롤로 아직 그려지지 않은 것은 제외).
  function getAllAnswerTurns() {
    const answers = [];
    document.querySelectorAll(TURN_SELECTOR).forEach((el) => {
      if (!isUserTurn(el)) answers.push(el);
    });
    return answers;
  }

  function setAnswerCollapsed(answer, collapsed) {
    answer.classList.toggle("cce-answer-collapsed", collapsed);
    const posinset = getPosInset(answer);
    if (!posinset) return;
    if (collapsed) collapsedSet.add(posinset);
    else collapsedSet.delete(posinset);
  }

  function areAllCollapsed(answers) {
    return answers.length > 0 && answers.every((a) => a.classList.contains("cce-answer-collapsed"));
  }

  function toggleAllAnswers() {
    const answers = getAllAnswerTurns();
    if (answers.length === 0) return;
    const collapse = !areAllCollapsed(answers);
    answers.forEach((a) => setAnswerCollapsed(a, collapse));
    saveCollapsedSet();
    updateToggleAllButton();
  }

  function updateToggleAllButton() {
    const btn = document.getElementById(TOGGLE_ALL_ID);
    if (!btn) return;
    const answers = getAllAnswerTurns();
    if (answers.length === 0) {
      btn.hidden = true;
      return;
    }
    btn.hidden = false;
    btn.lastElementChild.textContent = areAllCollapsed(answers) ? LABEL_EXPAND : LABEL_COLLAPSE;
  }

  // 공유 버튼을 그대로 복제해 만들기 때문에 클래스·마크업이 바뀌어도 항상 같은
  // 스타일을 유지한다. 두 라벨 중 더 긴 쪽("모두 펼치기")으로 렌더한 뒤 그
  // 너비를 고정해서, 라벨이 바뀔 때 버튼 폭이 흔들리지 않게 한다.
  function ensureToggleAllButton() {
    if (document.getElementById(TOGGLE_ALL_ID)) return;
    const shareBtn = document.querySelector(SHARE_BUTTON_SELECTOR);
    if (!shareBtn) return;

    const btn = shareBtn.cloneNode(true);
    btn.removeAttribute("data-testid");
    btn.id = TOGGLE_ALL_ID;
    btn.type = "button";
    btn.lastElementChild.textContent = LABEL_EXPAND;

    // 폭을 재려면 실제로 레이아웃에 붙어 있어야 하므로, hidden은 폭을 잰
    // 다음에(같은 동기 실행 안에서, 화면에 그려지기 전에) 적용한다.
    shareBtn.insertAdjacentElement("beforebegin", btn);
    btn.style.width = btn.getBoundingClientRect().width + "px";
    btn.hidden = true;

    btn.addEventListener("click", toggleAllAnswers);
  }

  function processTurn(turnEl) {
    if (turnEl.getAttribute(PROCESSED_ATTR) !== "1") {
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

    // 저장된 접힘 상태 복원 시도(아직 로딩 전이면 loadCollapsedSet의 재스캔에서 처리됨).
    if (storageLoaded) {
      const answer = findAnswerTurn(turnEl);
      if (answer) applyCollapsedState(answer);
    }
  }

  function scan(root) {
    if (!root.querySelectorAll) return;
    ensureConversationContext();
    root.querySelectorAll(TURN_SELECTOR).forEach(processTurn);
    // 대화 전환 등으로 헤더가 통째로 다시 그려지면 복제해둔 버튼도 함께
    // 사라지므로, 스캔할 때마다 없으면 다시 만든다(ensureToggleAllButton은
    // 이미 있으면 아무 것도 안 함).
    ensureToggleAllButton();
    updateToggleAllButton();
  }

  function init() {
    ensureConversationContext();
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
