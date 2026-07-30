# CI/CD 프로세스 (필독 — Claude Code 포함 모든 기여자)

이 repo는 로컬에서 `.crx`를 브라우저에 직접 업로드할 수 없는 환경(사내 파일
반출 차단) 때문에, **GitHub push → Actions 자동 빌드 → GitHub Pages 배포 →
Edge가 네트워크로 자동 설치/업데이트**하는 구조로 되어 있습니다.

이 Windows PC에서는 `chrome://extensions`/`edge://extensions`에서 unpacked
확장을 리로드하는 것도 막혀 있습니다. 즉 로컬에서 코드를 고친 뒤 "확장
리로드 버튼 → 탭 새로고침"으로 즉시 검증하는 일반적인 개발 루프 자체가 이
PC에서는 불가능합니다. 그래서:

- 코드만 보고 로직이 맞는지 확인하거나, TESTING.md의 방식대로 `javascript_tool`로
  변경사항을 페이지에 직접 주입해 검증하는 것까지만 로컬에서 할 수 있습니다
  (단, 페이지에 이미 떠 있는 예전 버전 확장과 상태/옵저버가 충돌할 수 있으니
  결과를 100% 신뢰하지 말 것).
- **실제 신뢰할 수 있는 동작 확인은 아래 배포 절차를 거쳐 Edge에 설치된
  진짜 확장으로만 가능합니다.** 버전을 올리고 push한 뒤 사용자가 직접
  `edge://extensions`에서 업데이트하여 테스트합니다.

## 아키텍처

```
push (extension/** 변경)
   │
   ▼
GitHub Actions (.github/workflows/deploy-extension.yml)
   │  - EXTENSION_PEM_KEY_B64 secret으로 key.pem 복원
   │  - extension/ 폴더를 통째로 .crx로 서명·패키징
   │  - manifest.json의 version을 읽어 update.xml 생성
   ▼
gh-pages 브랜치 → GitHub Pages
   │  https://<owner>.github.io/exclaude/extension.crx
   │  https://<owner>.github.io/exclaude/update.xml
   ▼
Edge (ExtensionInstallForcelist 정책으로 이 update.xml을 폴링)
   │  자동 설치됨. 업데이트는 폴링 주기(수 시간) 또는
   │  edge://extensions 수동 새로고침 버튼으로 반영
   ▼
설치된 확장
```

## 절대 규칙

1. **`extension/manifest.json`의 `version`을 커밋마다 올릴 것.**
   버전이 그대로면 워크플로우는 성공해도 Edge는 업데이트로 인식하지 않고
   조용히 무시합니다. semver 증가 필수 (`1.0.0` → `1.0.1`).

2. **`key.pem`은 이 repo에 절대 커밋하지 않음.**
   `.gitignore`에 포함되어 있어야 함. 이 repo는 Public이라 유출되면 동일한
   Extension ID로 악성 확장을 위장 배포할 수 있게 됩니다. 서명은 GitHub
   Secret(`EXTENSION_PEM_KEY_B64`)을 통해 CI에서만 이뤄집니다.

3. **`extension/` 폴더 바깥은 패키징에 포함되지 않음.**
   워크플로우 트리거도 `paths: extension/**` 로 한정되어 있음. 확장 소스가
   아닌 파일(테스트 스크립트, 문서 등)은 `extension/` 밖에 둘 것.

4. **Extension ID는 고정값이며 코드로 바꿀 수 없음.**
   `key.pem`의 공개키에서 계산되는 값이라, 키를 재생성하지 않는 한 항상
   동일합니다. 로컬 레지스트리(`ExtensionInstallForcelist`)에 이미 이 ID로
   정책이 등록되어 있으므로, 키를 임의로 바꾸면 기존 설치가 전부 깨집니다.

5. **`manifest.json`에서 `update_url` 필드를 절대 제거하지 말 것.**
   `ExtensionInstallForcelist` 정책의 URL은 최초 설치에만 쓰입니다. 설치
   이후 업데이트 확인은 (ExtensionSettings의 `override_update_url`을 쓰지
   않는 한) `manifest.json`의 `update_url`을 따르므로, 이 필드가 없으면
   1.0.0 설치 이후 버전을 아무리 올려도 자동 업데이트가 조용히 멈춥니다.

## 개발 루프

```bash
# 1. extension/ 안에서 코드 수정
# 2. manifest.json version 증가
# 3. 커밋 & push
git add extension/
git commit -m "..."
git push
```

push 후:
- GitHub Actions 탭에서 `Build & Deploy Edge Extension` 워크플로우 완료 확인 (1~2분)
- 테스트 PC의 Edge에서 `edge://extensions` → 우측 상단 "업데이트" 버튼 클릭
  → 즉시 반영 (수동 클릭 없이는 자동 폴링 주기까지 대기해야 함)

## 로컬 검증 (선택)

CI 없이 로컬에서 Extension ID나 manifest 유효성만 빠르게 확인하고 싶을 때:

```bash
python3 scripts/get_ext_id.py key.pem   # ID가 registry에 등록된 값과 같은지 확인
```

`key.pem`이 로컬에 없다면 이 단계는 생략 가능 — CI 로그의 Summary에서도
Extension ID/버전을 확인할 수 있습니다 (Actions → 해당 실행 → Summary 탭).

## 새 PC / 새 개발 환경 세팅 시

```bash
git clone https://github.com/dajhiro/exclaude.git
```

이것만으로 개발·push·CI 배포 루프는 전부 동작합니다 (`key.pem` 불필요 — CI가
Secret으로 서명하므로). 다만 그 PC에서 **로컬 Edge에 실제 설치 테스트**를
하려면 `scripts/register_policy.reg`를 관리자 권한으로 실행해 정책을
등록해야 합니다 (ID/URL은 고정값이라 그대로 재사용).

## 트러블슈팅

| 증상 | 원인 |
|---|---|
| Edge가 새 버전을 안 받아옴 | `manifest.json`의 version 미변경 (가장 흔함) |
| Actions 실패, `EXTENSION_PEM_KEY_B64` 관련 에러 | Secret 미등록 또는 base64 인코딩 오류 |
| `edge://policy`에 정책이 안 보임 | 레지스트리 값 오타, 또는 정책 리로드 필요 |
| Pages 404 | `gh-pages` 브랜치/Pages 소스 설정 확인 |
| 확장 ID가 예상과 다름 | 다른 `key.pem`으로 서명됨 (Secret이 재등록됐는지 확인) |

## 파일 맵

```
extension/                  ← 확장 소스 (여기만 수정하면 됨)
├── manifest.json
├── content.js
└── content.css
.github/workflows/
└── deploy-extension.yml    ← CI 파이프라인 정의 (수정 시 신중히)
scripts/
├── get_ext_id.py            ← 로컬 ID 계산용
├── make_update_xml.py       ← CI 내부에서 update.xml 생성용
└── register_policy.reg      ← 새 PC 세팅용 레지스트리 템플릿
```
