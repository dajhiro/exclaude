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
 * 5. 접은 답변 목록은 chrome.storage.local에 대화(URL의 conv id)별로 저장해서
 *    새로고침·확장 업데이트 후에도 유지한다. 답변 턴을 식별할 안정적인 id가
 *    따로 없어서, claude.ai가 접근성용으로 붙여주는 aria-posinset("N개 메시지
 *    중 M번째")을 그대로 쓴다 — DOM 인덱스(data-rs-index)는 가상 스크롤 재활용
 *    슬롯 번호라 새로고침 시 값이 달라질 수 있어 못 쓴다.
 */

(function () {
  "use strict";

  const TURN_SELECTOR = '.group\\/message-row';
  // 턴이 "내 메시지"인지 판별하는 용도. 말풍선 텍스트를 감싸는 안쪽 컨테이너라
  // IGNORE_SELECTOR용으로 쓰기엔 좁다(아래 IGNORE_SELECTOR 주석 참고) — 존재
  // 여부만 확인하는 이 용도에는 문제없이 그대로 쓴다.
  const USER_MARK_SELECTOR = '[data-testid="user-message"]';
  // 말풍선 자체나 재시도/편집/복사 액션바는 이미 자기 자신의 클릭 동작이 있으므로
  // 행 전체를 덮는 접기 토글에서 제외한다.
  // 예전엔 [data-user-message-bubble]/[data-message-action-bar]였으나 claude.ai가
  // 마크업을 바꾸며 두 속성 다 사라졌다(2026-08 확인). 말풍선은 USER_MARK_SELECTOR
  // ([data-testid="user-message"])가 아니라 그보다 한 겹 바깥의 [data-cds="UserMessage"]
  // 로 잡는다 — USER_MARK_SELECTOR는 말풍선 안쪽 텍스트 영역만 감싸서, 말풍선의
  // 패딩(여백) 부분을 클릭하면 이 셀렉터에 걸리지 않아 접기가 잘못 동작했다
  // (실측 확인). 액션바(복사/재시도/편집)는 data-cds="MessageActions"로 잡는다.
  const IGNORE_SELECTOR = '[data-cds="UserMessage"], [data-cds="MessageActions"]';
  const PROCESSED_ATTR = "data-cce-processed";
  const STORAGE_PREFIX = "cce-collapsed:";

  function isUserTurn(turnEl) {
    return !!turnEl.querySelector(USER_MARK_SELECTOR);
  }

  // claude.ai가 사용자 메시지 턴 안에 TURN_SELECTOR와 같은 클래스를 가진 내부
  // 래퍼(data-cds="UserMessage")를 하나 더 두면서(2026-08 확인) TURN_SELECTOR가
  // 같은 메시지에 바깥/안쪽 두 번 매치되게 됐다. 그중 최상위(조상 중에 같은
  // 셀렉터에 매치되는 게 없는) 것만 "진짜" 턴으로 취급해서 중복 처리를 막는다.
  function isTopLevelTurn(turnEl) {
    return !turnEl.parentElement || !turnEl.parentElement.closest(TURN_SELECTOR);
  }

  function getAllTurns() {
    return Array.prototype.filter.call(document.querySelectorAll(TURN_SELECTOR), isTopLevelTurn);
  }

  // turnEl 바로 다음에 오는 턴 중, 사용자 턴이 아닌 것(=답변)을 찾는다.
  // 형제 관계로 보장되지 않으므로(중간에 래퍼가 끼어 깊이가 다를 수 있음)
  // 문서 순서를 그대로 반영하는 querySelectorAll 결과에서 인덱스로 다음 턴을 찾는다.
  function findAnswerTurn(turnEl) {
    const all = getAllTurns();
    const idx = all.indexOf(turnEl);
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
    root.querySelectorAll(TURN_SELECTOR).forEach((el) => {
      if (isTopLevelTurn(el)) processTurn(el);
    });
  }

  function init() {
    ensureConversationContext();
    scan(document);

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== 1) return;
          if (node.matches && node.matches(TURN_SELECTOR) && isTopLevelTurn(node)) {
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
