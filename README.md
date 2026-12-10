# 🎓 온라인 강의 다운로더 (online-class-downloader)

광운대학교 KLAS([https://klas.kw.ac.kr](https://klas.kw.ac.kr)) 온라인 강의를 선택하여 다운로드하고, MP3 변환 및 **AI 강의 내용 요약(기본 내장 로컬 모델 · Gemini · OpenAI)** 과 **인앱 자동 업데이트**까지 한 번에 처리하는 **16-bit 픽셀 아트 테마**의 Electron 데스크톱 애플리케이션입니다. (`v1.6.3`)

- **저장소**: [https://github.com/frod2793/lecture-downloader](https://github.com/frod2793/lecture-downloader)
- **릴리스 다운로드**: [GitHub Releases](https://github.com/frod2793/lecture-downloader/releases)
- **버그 제보 / 문의**: [tmdwhd0344@naver.com](mailto:tmdwhd0344@naver.com)
- **개발자 후원**: `KB국민은행` `46190101163601`

<p align="center">
  <img src="./assets/screenshots/01-login-setup.png" alt="KLAS Downloader 16-Bit Pixel Art UI" width="540" />
</p>

---

## 📦 다운로드 및 설치 (macOS / Windows)

[GitHub Releases](https://github.com/frod2793/lecture-downloader/releases)에서 운영체제에 맞는 설치 파일을 다운로드하세요.

- **macOS (Apple Silicon)**: `.dmg` 또는 `.zip` 다운로드
  - 실행 시 보안/손상 경고가 표시되면 터미널에서 아래 명령을 실행하세요:
    ```bash
    xattr -cr /Applications/online-class-downloader.app
    ```
- **Windows (x64)**: `Setup.exe` 설치 파일 또는 포터블 `.zip` 다운로드
- **필수 사전 요구사항**: 시스템에 **Google Chrome 브라우저**가 설치되어 있어야 KLAS 로그인 및 강의 조회가 정상 동작합니다.

---

## 📝 제품 사용법 (이미지 가이드)

### 1단계: 로그인 정보 · 옵션 · 저장 폴더 설정

1. `KLAS_LOGIN.EXE` 카드에서 KLAS **학번(ID)** 과 **비밀번호(Password)** 를 입력합니다.
2. 필요에 따라 옵션을 체크합니다.
   - `로그인 정보 저장`: 다음 실행 시 학번/비밀번호 자동 입력
   - `MP3 변환 수행`: 다운로드된 MP4 동영상을 MP3 오디오로 자동 변환 (기본 활성화)
   - `다운로드 후 AI 요약`: 다운로드 완료 직후 하단 `AI_SUMMARY.EXE` 설정으로 자동 요약 실행
3. `폴더 선택` 버튼으로 저장할 기준 폴더를 지정한 뒤 `로그인 및 강의 목록 가져오기`를 클릭합니다. (하단 `디버그 로그`에서 실시간 상태 확인 및 `복사`/`초기화` 가능)

<p align="center">
  <img src="./assets/screenshots/01-login-setup.png" alt="1단계: 로그인 정보, 옵션 및 저장 폴더 설정" width="520" />
</p>

---

### 2단계: 수강 과목 선택

로그인이 완료되면 수강 중인 과목 목록이 카드 형태로 표시됩니다. 강의를 내려받을 과목을 클릭합니다.

<p align="center">
  <img src="./assets/screenshots/02-subject-list.png" alt="2단계: 수강 과목 선택" width="520" />
</p>

---

### 3단계: 다운로드할 강의 선택

선택한 과목의 온라인 강의 목록이 불러와집니다. `전체 선택`, `선택 해제` 또는 개별 체크박스로 원하는 강의를 선택한 뒤 우측 상단의 `N개 다운로드` 버튼을 클릭합니다. (`← 과목 목록으로` 버튼으로 다른 과목으로 이동할 수 있습니다.)

<p align="center">
  <img src="./assets/screenshots/03-lecture-select.png" alt="3단계: 강의 선택 및 다운로드 시작" width="520" />
</p>

---

### 4단계: 실시간 진행률 · 중지 · 저장 결과 확인

다운로드가 시작되면 `DOWNLOAD_TASK.EXE` 창에서 전체 진행률, 개별 강의 진행률, 남은 시간(ETA)을 실시간으로 확인할 수 있습니다. 필요 시 `중지` 버튼으로 즉시 취소할 수 있으며, 최대 3개 병렬 다운로드 및 손상 파일 자동 재시도(최대 3회)를 지원합니다.

<p align="center">
  <img src="./assets/screenshots/04-download-progress.png" alt="4단계: 실시간 다운로드 진행률 및 디버그 로그" width="520" />
</p>

작업 완료 후 파일은 지정한 폴더 아래에 자동 정리되어 저장됩니다.
- **동영상**: `<선택한 폴더>/downloads/[과목명]_강의명.mp4`
- **오디오(변환 시)**: `<선택한 폴더>/converted_mp3s/[과목명]_강의명.mp3`
- **AI 요약 노트**: `<선택한 폴더>/summaries/[과목명]_강의명_요약.md`

---

### 5단계-A: AI 강의 내용 요약 (클라우드: Google Gemini / OpenAI)

`AI 강의 요약` 탭(`AI_SUMMARY.EXE`)에서 클라우드 AI로 강의를 빠르게 요약할 수 있습니다.

1. **AI 엔진**(`Google Gemini (무료 API 키)` 또는 `OpenAI (Whisper + GPT)`)과 **요약 모델**(`gemini-3.5-flash` 등)을 선택하고 **API 키**를 입력합니다. (`무료 API 키 발급 열기`로 Google AI Studio에서 바로 발급 가능, Gemini 선택 시 **`조회`** 버튼으로 내 키가 지원하는 모델 목록 실시간 조회 가능)
2. `다운로드 폴더 불러오기` 또는 `파일 선택`으로 요약할 강의를 고른 뒤 `선택한 강의 요약 시작`을 클릭합니다.
3. 실시간 진행률과 함께 한국어 Markdown 학습 노트가 생성되며, 필요 시 `요약 중지`로 중단할 수 있습니다.

<p align="center">
  <img src="./assets/screenshots/06-ai-summary-cloud.png" alt="5단계-A: 클라우드 AI 강의 요약 진행 화면" width="520" />
</p>

---

### 5단계-B: AI 강의 내용 요약 (기본 내장 로컬 모델 · Ollama/LM Studio)

**API 키나 Ollama 별도 설치 없이** 앱에 내장된 로컬 AI 엔진(`llama.cpp` + `whisper.cpp`)으로 무료·오프라인 요약을 바로 사용할 수 있습니다.

1. 앱 첫 실행 시 기본 로컬 모델(**Qwen2.5 1.5B + Whisper base**, 약 1.2GB)이 자동으로 다운로드 및 설치됩니다.
2. **AI 엔진** 기본값인 `로컬 모델 (기본 내장 · Qwen / Gemma)` 상태에서 강의를 고르고 **`선택한 강의 요약 시작`** 을 누르면 즉시 전사 및 요약이 진행됩니다. (`요약 모델`에서 `Qwen2.5 1.5B/3B` 또는 `Gemma 3 1B/4B/12B` 선택 가능)
3. 필요 시 `고급 설정`을 펼쳐 외부 로컬 서버(Ollama · LM Studio), 추가 Whisper 모델(`tiny` / `base` / `small` / `medium`), STT 방식을 변경할 수 있습니다. (`.txt`/`.srt`/`.vtt` 자막 파일은 음성인식 없이 바로 요약됩니다.)
4. 요약이 완료되면 하단 **강의 요약 노트** 영역에서 탭으로 이동하며 바로 읽고, `요약 복사` 또는 `파일 열기`로 활용할 수 있습니다. (이미 요약된 파일은 `요약 보기` 버튼으로 즉시 열 수 있습니다.)

<p align="center">
  <img src="./assets/screenshots/05-ai-summary.png" alt="5단계-B: 기본 내장 로컬 모델 AI 요약 및 노트 뷰어" width="520" />
</p>

### AI 요약 엔진 비교

| AI 엔진 | 대표 모델 | API 키 | 처리 방식 | 추천 용도 |
| :--- | :--- | :---: | :--- | :--- |
| **로컬 모델 (기본 내장)** | `Qwen2.5 1.5B/3B`, `Gemma 3 1B/4B/12B` | 불필요 | 앱 내장 `llama.cpp` + `whisper.cpp` (첫 실행 자동 설치) | 별도 설정 없는 완전 무료·오프라인 요약 (권장) |
| **Google Gemini** | `gemini-3.5-flash`, `gemini-3.5-pro`, `gemini-3.8-flash` | 필요 (무료 발급) | 앱 내 Gemini Files API 호출 (`조회`로 실시간 모델 확인) | 구글 로그인만으로 무료 키 발급·대용량 고속 요약 |
| **OpenAI** | `whisper-1` + `gpt-4o-mini` / `gpt-4o` | 필요 | 20MB 단위 분할 전사 후 GPT 요약 | 안정적인 클라우드 음성 전사 + 정밀 요약 |
| **외부 로컬 서버** | Ollama (`gemma3:4b` 등) · LM Studio | 불필요* | 외부 로컬 서버 HTTP 연동 (`고급 설정`) | 이미 Ollama 등을 운영 중인 고급 사용자 |

> \* `OpenAI Whisper + 로컬 모델 요약` 하이브리드 STT 모드 선택 시에만 OpenAI API 키가 필요합니다.

---

### 6단계: 인앱 자동 업데이트 (macOS / Windows)

앱 실행 시 자동으로 최신 GitHub Release를 확인하며, 상단 헤더의 **`업데이트 확인`** 버튼으로 언제든 수동 확인할 수 있습니다.

1. 새 버전이 감지되면 상단에 업데이트 배너가 표시되며 **`변경 사항 보기`** 로 릴리스 노트를 확인할 수 있습니다.
2. **`지금 업데이트`** 를 누르면 운영체제에 맞는 설치 파일(`arm64-mac.zip` / `Setup.exe`)을 앱 내에서 바로 다운로드합니다.
3. 다운로드가 끝나면 **`재시작하여 적용`** 을 눌러 macOS에서는 `.app` 자동 교체·재시작, Windows에서는 설치 프로그램 자동 실행으로 즉시 업데이트됩니다.

<p align="center">
  <img src="./assets/screenshots/07-in-app-update.png" alt="6단계: 인앱 자동 업데이트 배너 및 진행률" width="520" />
</p>

---

## 🛠️ 개발 환경 실행 및 빌드

### 1. 사전 요구사항

- **Google Chrome 브라우저** (Puppeteer 자동화용 필수)
- **Node.js `v22.14.0`** (`.nvmrc` 기준)

### 2. 의존성 설치 및 실행

```bash
npm ci
npm start
```

### 3. 코드 검사 및 배포 빌드

```bash
npm run lint
npm run format

# 플랫폼별 배포 빌드 (dist/ 폴더에 생성)
npm run dist:mac     # macOS
npm run dist:win     # Windows
npm run dist         # 전체 플랫폼
```

---

## 🗂️ 프로젝트 구조

```text
lecture-downloader/
├── assets/
│   └── screenshots/            # README 사용 가이드용 UI 캡처 이미지
├── bin/                        # 번들된 FFmpeg / FFprobe 바이너리
│   ├── ffmpeg
│   └── ffprobe
├── src/
│   ├── main.ts                 # Electron 메인 프로세스 (윈도우 생성, FFmpeg 경로, 자동 업데이트)
│   ├── bridge.ts               # IPC 핸들러 및 다운로드/요약 취소(AbortController) 관리
│   ├── browser.ts              # Puppeteer 기반 KLAS 로그인, 강의 조회, 다운로드 및 MP3 변환
│   ├── summarizer.ts           # Gemini / OpenAI / 로컬(내장·Ollama) 강의 요약 및 STT 엔진
│   ├── localRuntime.ts         # 내장 llama.cpp / whisper.cpp 런타임 및 기본 모델 자동 설치기
│   ├── updater.ts              # GitHub Releases 기반 인앱 업데이트 확인·다운로드·적용(macOS/Windows)
│   ├── preload.ts              # Renderer에 window.bridge API 노출
│   ├── renderer.ts             # UI 엔트리포인트 및 이벤트 바인딩
│   ├── index.css               # 16-bit 픽셀 아트 스타일시트
│   ├── models/                 # DTO 정의 (OnlineClassDTO, LectureMetadataDTO, SummaryDTO)
│   ├── viewmodels/             # MVVM 뷰모델 (Login, Download, LectureSelector, Summary)
│   └── views/                  # 뷰 컴포넌트 (LectureListView, ProgressView, LogView, SummaryView)
├── index.html                  # 메인 UI 마크업
├── forge.config.ts             # Electron Forge 설정
└── package.json                # 스크립트, 의존성 및 electron-builder 설정
```

---

## ⚠️ 주의사항

- ⚖️ 이 프로그램은 개인 학습 목적으로만 사용하세요.
- 📝 다운로드한 강의 자료의 저작권을 존중하세요.
- 🔴 **Google Chrome 브라우저**가 설치되어 있지 않으면 강의 조회 및 다운로드가 동작하지 않습니다.
- 🔒 `로그인 정보 저장` / `API 키 저장`은 로컬 `localStorage`에 Base64 인코딩 형태로 저장하므로 공용 PC에서는 비활성화하는 것을 권장합니다.

---

## ☕ 후원하기

이 프로젝트가 도움이 되셨다면 커피 한 잔으로 개발을 응원해 주세요!

- **후원 계좌**: `KB국민은행` **`46190101163601`**

---

## 📄 라이선스

MIT License
