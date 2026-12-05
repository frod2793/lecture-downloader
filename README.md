# 🎓 온라인 강의 다운로더 (online-class-downloader)

광운대학교 KLAS([https://klas.kw.ac.kr](https://klas.kw.ac.kr)) 온라인 강의를 선택하여 다운로드하고, 옵션에 따라 MP3 오디오 파일로 자동 변환하는 **16-bit 픽셀 아트 테마**의 Electron 기반 데스크톱 애플리케이션입니다. (`v1.1.0`)

- **저장소**: [https://github.com/frod2793/lecture-downloader](https://github.com/frod2793/lecture-downloader)
- **릴리스**: [GitHub Releases](https://github.com/frod2793/lecture-downloader/releases)
- **버그 제보 / 문의**: [tmdwhd0344@naver.com](mailto:tmdwhd0344@naver.com)

<p align="center">
  <img src="./assets/screenshots/01-login-setup.png" alt="KLAS Downloader 16-Bit Pixel Art UI" width="540" />
</p>

---

## ✨ 주요 기능

- **16-Bit 픽셀 아트 UI**: 레트로 윈도우 카드, 픽셀 아이콘/체크박스, 세그먼트 게이지 바, CRT 디버그 터미널을 적용한 데스크톱 인터페이스
- **KLAS 로그인 및 자격 증명 저장**: 학번/비밀번호 로그인 지원 및 `로그인 정보 저장` 옵션 제공 (`localStorage`에 비밀번호 Base64 인코딩 저장)
- **과목 및 개별 강의 선택**: 수강 중인 과목 목록을 조회한 뒤 과목별 강의 목록에서 `전체 선택`, `선택 해제`, 개별 체크박스로 원하는 강의만 선택 가능 (`← 과목 목록으로` 이동 지원)
- **병렬 다운로드 및 자동 재시도**: 최대 3개 강의를 동시에 다운로드하며, 파일 유효성 검증 실패 시 최대 3회 자동 재시도
- **실시간 진행률 및 제어**: 전체 진행률과 개별 강의 진행률, 남은 시간(ETA) 실시간 표시 및 `중지` 버튼으로 다운로드 취소 가능
- **MP3 자동 변환 옵션**: `MP3 변환 수행` 체크박스(기본 활성화)를 통해 다운로드된 MP4 동영상을 FFmpeg로 MP3 변환
- **자동 파일명 정리**: `[과목명]_강의명.mp4` 및 `[과목명]_강의명.mp3` 형식으로 파일명 자동 지정
- **내장 디버그 로그 뷰어**: 앱 하단에서 실시간 작업 로그 확인, 클립보드 복사(`복사`), 초기화(`초기화`) 지원

---

## 📝 사용 방법 (스크린샷 안내)

### 1단계: 로그인 정보 및 저장 폴더 설정

1. 프로그램을 실행하고 KLAS **학번(ID)** 과 **비밀번호(Password)** 를 입력합니다. (필요 시 `로그인 정보 저장` 체크)
2. `MP3 변환 수행` 옵션을 원하는 대로 설정합니다. (기본값: 활성화)
3. `폴더 선택` 버튼을 눌러 다운로드할 기준 폴더를 지정한 뒤, `로그인 및 강의 목록 가져오기` 버튼을 클릭합니다.

<p align="center">
  <img src="./assets/screenshots/01-login-setup.png" alt="1단계: 로그인 및 폴더 설정" width="520" />
</p>

### 2단계: 수강 과목 선택

로그인이 완료되면 수강 중인 과목 목록이 카드 형태로 표시됩니다. 강의를 내려받을 과목을 클릭합니다.

<p align="center">
  <img src="./assets/screenshots/02-subject-list.png" alt="2단계: 수강 과목 선택" width="520" />
</p>

### 3단계: 다운로드할 강의 선택

과목 내 온라인 강의 목록이 불러와집니다. `전체 선택`, `선택 해제` 또는 각 강의 체크박스로 원하는 강의를 고른 뒤 우측 상단의 `N개 다운로드` 버튼을 클릭합니다. (`← 과목 목록으로` 버튼으로 다른 과목으로 돌아갈 수 있습니다.)

<p align="center">
  <img src="./assets/screenshots/03-lecture-select.png" alt="3단계: 강의 선택" width="520" />
</p>

### 4단계: 실시간 진행률 확인 및 결과 저장

다운로드가 시작되면 전체 진행률, 개별 강의 진행률, 남은 시간(ETA)을 실시간으로 확인할 수 있으며, 필요 시 `중지` 버튼으로 작업을 취소할 수 있습니다. 하단 디버그 로그에서 진행 내역을 확인·복사할 수 있습니다.

<p align="center">
  <img src="./assets/screenshots/04-download-progress.png" alt="4단계: 실시간 다운로드 진행률" width="520" />
</p>

완료 후 파일은 지정한 폴더 아래에 정리되어 저장됩니다.
- **동영상**: `<선택한 폴더>/downloads/[과목명]_강의명.mp4`
- **오디오(변환 시)**: `<선택한 폴더>/converted_mp3s/[과목명]_강의명.mp3`

---

## 📦 설치 및 실행 (개발 / 빌드)

### 1. 사전 요구사항

- **Google Chrome 브라우저 (필수)**: `puppeteer-core`가 시스템의 Chrome(`channel: 'chrome'`)을 사용하므로 반드시 설치되어 있어야 합니다.
- **Node.js `v22.14.0`** (`.nvmrc` 기준)

### 2. 의존성 설치

```bash
npm ci
```

### 3. 개발 모드로 실행

```bash
npm start
```

### 4. 코드 검사 및 포맷

```bash
npm run lint
npm run format
```

### 5. 애플리케이션 패키징 및 빌드

```bash
# Electron Forge 패키징 / 메이커 빌드
npm run package
npm run make

# 플랫폼별 배포 빌드 (결과물은 dist/ 폴더에 생성)
npm run dist:mac     # macOS
npm run dist:win     # Windows
npm run dist         # 전체 플랫폼
```

#### macOS 실행 시 손상/보안 경고가 표시되는 경우

```bash
xattr -cr /Applications/online-class-downloader.app
```

---

## 🗂️ 프로젝트 구조

```text
lecture-downloader/
├── assets/
│   └── screenshots/            # README 사용 안내용 UI 캡처 이미지
├── bin/                        # 번들된 FFmpeg / FFprobe 바이너리
│   ├── ffmpeg
│   └── ffprobe
├── src/
│   ├── main.ts                 # Electron 메인 프로세스 (윈도우 생성, FFmpeg 경로, 자동 업데이트)
│   ├── bridge.ts               # IPC 핸들러 및 다운로드 취소(AbortController) 관리
│   ├── browser.ts              # Puppeteer 기반 KLAS 로그인, 강의 조회, 다운로드 및 MP3 변환
│   ├── preload.ts              # Renderer에 window.bridge API 노출
│   ├── renderer.ts             # UI 엔트리포인트 및 이벤트 바인딩
│   ├── index.css               # 16-bit 픽셀 아트 스타일시트
│   ├── models/                 # DTO 정의 (OnlineClassDTO, LectureMetadataDTO)
│   ├── viewmodels/             # MVVM 뷰모델 (Login, Download, LectureSelector)
│   └── views/                  # 뷰 컴포넌트 (LectureListView, ProgressView, LogView)
├── index.html                  # 메인 UI 마크업
├── forge.config.ts             # Electron Forge 설정
└── package.json                # 스크립트, 의존성 및 electron-builder 설정
```

---

## 🛠️ 기술 스택

- **Electron** (`39.2.4`) — 크로스 플랫폼 데스크톱 애플리케이션 프레임워크
- **Electron Forge** & **Electron Builder** — 패키징 및 플랫폼별 배포 빌드
- **Vite** & **TypeScript** — 번들링 및 정적 타입 지원
- **Puppeteer Core** — 설치된 Chrome을 활용한 KLAS 웹 자동화
- **fluent-ffmpeg** / **FFmpeg** — 스트림 다운로드 및 MP3 오디오 변환

---

## ⚠️ 주의사항

- ⚖️ 이 프로그램은 개인 학습 목적으로만 사용하세요.
- 📝 다운로드한 강의 자료의 저작권을 존중하세요.
- 🔴 **Google Chrome 브라우저**가 설치되어 있지 않으면 강의 조회 및 다운로드가 동작하지 않습니다.
- 🌐 안정적인 인터넷 연결과 충분한 저장 공간을 확보하세요.
- 🔒 `로그인 정보 저장`은 로컬 `localStorage`에 Base64 인코딩 형태로 저장하므로 공용 PC에서는 비활성화하는 것을 권장합니다.

---

## 📄 라이선스

MIT License
