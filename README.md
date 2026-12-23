# SketchDoc

글을 쓰고 고쳐서 **DOCX·PDF로 저장하는 무료 문서 편집기**. Sketch 시리즈 앱 중 하나입니다.

- **iOS 앱** (`mobile/`, Expo/React Native + WebView) — GitHub Actions가 빌드해서 TestFlight로 올립니다 (EAS 미사용)
- **Windows `.exe` / macOS `.pkg`** (`desktop/`, Electron) — GitHub Actions가 설치 파일을 만들어 Release에 붙입니다
- **SketchTools 묶음 다운로드용** `sketchtool.json` — 고정된 다운로드 주소를 담은 매니페스트

디자인: Claude 톤의 베이지 배경 + 흰색 카드 + 오렌지 포인트. 처음 써도 헷갈리지 않는 친화적인 UI가 최우선입니다
(SketchPDF 와 같은 하단 탭 홈·파일·검색·도구 구성, 첫 화면에서 템플릿을 고르면 바로 쓰기 시작, 도구마다 한글 이름표, 처음 한 번만 보이는 안내 카드).

## 전부 무료
유료 문서 앱에서 흔히 잠가 두는 기능을 모두 열어 뒀습니다.

| 기능 | SketchDoc |
|---|---|
| 글쓰기 | 제목 1·2·3 / 본문 / 인용 / 코드, 굵게·기울임·밑줄, 글머리표·번호 목록, 정렬, 표, 사진, 링크 |
| 템플릿 | 보고서 · 회의록 · 이력서 · 편지 · 빈 문서 — 전부 무료 |
| 자동 저장 · 버전 기록 | ✅ 쓰는 동안 자동 저장, 최대 60개 버전을 미리 보고 **되돌리기** (되돌리기 직전 상태도 남김) |
| 글자 수 · 단어 수 | ✅ 공백 제외 글자 수까지 실시간 표시 |
| 찾기 / 바꾸기 | ✅ 대소문자·단어 단위 옵션, 모두 바꾸기 |
| 목차 자동 생성 | ✅ 제목 스타일로 목차 패널 + 문서 안 목차 삽입(제목을 고치면 자동 갱신, PDF에는 쪽 번호 포함) |
| 이어서 쓰기 | 홈에 마지막에 고친 문서와 최근 문서 전체가 뜨고, 문서를 열면 보던 위치·커서로 돌아갑니다 |
| 불러오기 | 한글 HWP · HWPX · DOCX · TXT · Markdown · HTML (한글 TXT의 EUC-KR 인코딩도 인식) |
| 파일 변환 | ✅ 도구 탭에서 한글·Word·TXT 파일을 골라 바로 PDF·Word·Markdown·HTML·TXT 로 저장 |
| 내보내기 | DOCX · PDF · Markdown · HTML · TXT |
| 워터마크 · 광고 · 로그인 · 구독 | 없음 |
| 오프라인 · 개인정보 | 모든 처리는 기기 안에서만. 서버 전송·계정·분석 도구 없음 |

## 구조
```
shared/            원본 — 두 앱이 같은 코드를 씁니다
  editor/            웹 편집기 (contenteditable, 외부 라이브러리 없음) → iOS WebView·데스크톱 창에서 그대로 실행
  model.js           문서 모델 ↔ 편집기 HTML
  hwp.js · hwpx.js · hangul.js · cfb.js   한글 문서 읽기 (순수 JS)
  docx.js · pdf.js · markdown.js · htmlexport.js · text.js   형식 변환 (순수 JS)
  ttf.js · fonts/    PDF용 글꼴 부분 추출 + Pretendard (OFL)
  store.js · versions.js · host.js   저장소, 버전 기록 정책, 편집기 ↔ 앱 호스트 API
mobile/            iOS 앱 (Expo SDK 58, TypeScript): WebView + 호스트 브리지
desktop/           Windows·macOS 앱 (Electron) + 변환기 테스트
scripts/           sync-shared.sh — shared/ 를 mobile·desktop 으로 복사하고 편집기를 번들 (CI 가 동기화 여부를 검사)
docs/              TESTFLIGHT.md · SKETCHTOOLS.md
sketchtool.json    SketchTools 매니페스트
```

편집기(화면)는 어디서나 같고, 파일 열기·저장·사진 고르기·PDF 만들기 같은 일은 앱이 맡습니다.
편집기는 `window.SketchDocHost.call(method, payload)` 한 가지 통로로만 앱과 이야기합니다
(데스크톱: Electron IPC, iOS: WebView 메시지). 그래서 변환 코드는 한 벌이고 `desktop/` 테스트로 검증됩니다.

`shared/` 를 고쳤다면 `scripts/sync-shared.sh` 를 실행해 사본과 편집기 번들(esbuild)을 갱신하세요. 빠뜨리면 CI 가 실패합니다
(편집기는 입력 해시로 검사하므로 CI 에서 esbuild 가 필요 없습니다).

## 개발
```bash
# 공유 로직 + 데스크톱
cd desktop && npm install && npm test && npm start

# shared/ 수정 후
scripts/sync-shared.sh

# iOS (macOS + Xcode 필요)
cd mobile && npm install && npm run typecheck && npm run ios
```

## 배포
| 대상 | 방법 | 문서 |
|---|---|---|
| iOS TestFlight | Actions → **TestFlight** → Run workflow (또는 `v*` 태그) | [docs/TESTFLIGHT.md](docs/TESTFLIGHT.md) |
| Windows `.exe` / macOS `.pkg` | Actions → **Desktop installers** (또는 `v*` 태그 → Release 에 자동 첨부) | [docs/SKETCHTOOLS.md](docs/SKETCHTOOLS.md) |

## 알려진 한계
- iOS 앱은 **실기기·시뮬레이터에서 아직 실행해 보지 못했습니다** (개발 환경이 Linux). 번들 생성·타입 검사·네이티브 프로젝트 생성까지는 확인했고,
  편집기와 iOS식 브리지는 Chromium에서 시험했습니다. 첫 TestFlight 빌드가 첫 실기기 테스트입니다. Electron 창도 이 환경에서는 띄워 보지 못했습니다 (호스트·저장소 로직은 테스트로 검증).
- iPhone 에서는 DOCX·PDF 변환이 JS 로 처리되어 긴 문서·사진이 많은 문서는 수 초 걸릴 수 있습니다. iPhone 의 EUC-KR 인코딩 TXT 는 글자가 깨질 수 있습니다 (UTF-8 은 정상).
- 찾기 강조 표시는 CSS Custom Highlight API(Chromium, iOS 17.2+)를 씁니다. 그보다 오래된 환경에서는 강조 없이 이동만 됩니다.
- 한글(HWP·HWPX)은 **불러오기만** 됩니다. 고친 문서는 DOCX·PDF 등으로 저장하며, 한글 형식으로 저장하는 기능은 없습니다.
  공개된 형식 설명을 바탕으로 직접 만든 읽기 코드이고 시험용으로 만든 파일로만 검증했습니다. **실제 한글 프로그램이 저장한 파일로는 아직 시험하지 못했습니다.**
  글자·굵게/기울임/밑줄/취소선·정렬·제목(개요 1~3)·목록·링크·표·PNG/JPEG 그림을 가져오고, 글꼴·크기·색·다단·머리말/꼬리말·각주·수식·BMP/WMF 그림은 가져오지 않습니다.
  암호·배포용·DRM 문서와 한글 97 이전 문서는 열 수 없습니다 (안내 문구 표시).
- 한글 문서의 자동 번호는 그대로 옮겨지지 않습니다. 목록 중간에 본문이 끼면 번호가 1부터 다시 시작하고, 제목 번호와 `제1조` 같은 번호 모양은 빠집니다. **계약서·공문은 번호를 꼭 확인해 주세요.**
- 최근 문서는 SketchDoc 안의 문서만 보여 줍니다. 다른 Sketch 앱의 파일은 함께 뜨지 않습니다.
- DOCX 불러오기: `.doc`·PDF 는 열 수 없습니다. 각주·메모·텍스트 상자·머리글/바닥글·GIF 이미지는 가져오지 않고, 변경 추적은 반영된 상태로 읽습니다. 복잡한 레이아웃은 단순화됩니다.
- 표 칸에는 글자(굵게·링크 등)만 넣을 수 있고, 칸 안에 목록·사진은 넣을 수 없습니다. 칸 합치기는 불러오기만 지원합니다.
- Markdown 내보내기에서 사진은 문서 끝의 참조 정의(`![alt][image-1]`)에 data URI 로 들어갑니다. 사진이 많으면 파일이 커집니다.
- PDF 는 A4 고정이고 글꼴은 Pretendard 한 가지입니다. 아주 큰 사진은 1600px 로 줄여 넣습니다.
- 데스크톱 설치 파일은 코드 서명이 되어 있지 않아 Windows SmartScreen / macOS Gatekeeper 경고가 뜹니다.
- 글꼴 라이선스: Pretendard (SIL OFL 1.1, `shared/fonts/OFL.txt`).
