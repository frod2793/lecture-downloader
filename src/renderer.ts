import './index.css';
import type { OnlineClassDTO } from './models/OnlineClassDTO';
import type { LectureMetadataDTO } from './models/LectureMetadataDTO';
import type { DownloadResultDTO } from './models/DownloadResultDTO';
import { LoginViewModel } from './viewmodels/LoginViewModel';
import { DownloadViewModel } from './viewmodels/DownloadViewModel';
import { LectureSelectorViewModel } from './viewmodels/LectureSelectorViewModel';
import { LogView } from './views/LogView';
import { ProgressView } from './views/ProgressView';
import { LectureListView } from './views/LectureListView';
import { handleDownloadResult } from './downloadResultHandler';

/**
 * 전역 브리지 인터페이스 정의
 */
declare global {
    interface Window {
        bridge: {
            getOnlineClassList: (id: string, pw: string) => Promise<OnlineClassDTO[]>;
            getLectureList: (id: string, pw: string, subjectName: string) => Promise<LectureMetadataDTO[]>;
            selectDownloadDir: () => Promise<string | null>;
            downloadVideos: (
                lectures: LectureMetadataDTO[],
                downloadDir: string,
                options?: { shouldConvert?: boolean; id?: string; pw?: string; subjectName?: string }
            ) => Promise<DownloadResultDTO>;
            onDownloadProgress: (
                callback: (status: string, progress: number, individual?: { index: number; fileName: string; progress: number, eta?: number, totalEta?: number }) => void,
            ) => void;
            cancelDownload: () => Promise<void>;
        };
    }
}

/**
 * 메인 애플리케이션 엔트리포인트 (Senior Dev Rule: Decoupling)
 */
class App {
    private elements = {
        idInput: document.getElementById('username') as HTMLInputElement,
        pwInput: document.getElementById('password') as HTMLInputElement,
        loginBtn: document.getElementById('login-btn') as HTMLButtonElement,
        saveLoginCheckbox: document.getElementById('save-login') as HTMLInputElement,
        showPasswordCheckbox: document.getElementById('show-password') as HTMLInputElement,
        convertMp3Checkbox: document.getElementById('convert-mp3') as HTMLInputElement,
        classListContainer: document.getElementById('class-list-container') as HTMLElement,
        selectDirBtn: document.getElementById('select-dir-btn') as HTMLButtonElement,
        selectedDirPath: document.getElementById('selected-dir-path') as HTMLSpanElement,
        progressContainer: document.getElementById('progress-container') as HTMLDivElement,
        progressStatus: document.getElementById('progress-status') as HTMLSpanElement,
        progressPercent: document.getElementById('progress-percent') as HTMLSpanElement,
        downloadProgress: document.getElementById('download-progress') as HTMLProgressElement,
        stopBtn: document.getElementById('stop-btn') as HTMLButtonElement,
        debugLogView: document.getElementById('debug-log-view') as HTMLDivElement,
        copyLogsBtn: document.getElementById('copy-logs-btn') as HTMLButtonElement,
        clearLogsBtn: document.getElementById('clear-logs-btn') as HTMLButtonElement,
        individualProgressList: document.getElementById('individual-progress-list') as HTMLDivElement,
    } as const;

    // ViewModels
    private loginVM = new LoginViewModel();
    private downloadVM = new DownloadViewModel();
    private lectureSelectorVM = new LectureSelectorViewModel();

    // Views
    private logView = new LogView(this.elements.debugLogView);
    private progressView = new ProgressView(this.elements.individualProgressList);
    private listView = new LectureListView(this.elements.classListContainer);

    private lastOnlineClassList: OnlineClassDTO[] | null = null;

    constructor() {
        this.init();
    }

    private init() {
        this.logView.addLog('온라인 강의 다운로더 준비 완료', 'info');
        
        // 브레드크럼 및 자격증명 관리
        const saved = this.loginVM.loadSavedCredentials();
        this.elements.idInput.value = saved.id;
        this.elements.pwInput.value = saved.pw;
        this.elements.saveLoginCheckbox.checked = saved.isChecked;

        this.bindEvents();
        this.setupBridgeListeners();
    }

    private bindEvents() {
        // 로그인 및 목록 조회
        this.elements.loginBtn.onclick = () => this.handleLogin();
        this.elements.showPasswordCheckbox.onchange = () => {
            this.elements.pwInput.type = this.loginVM.getPasswordInputType(
                this.elements.showPasswordCheckbox.checked
            );
        };

        // 다운로드 설정
        this.elements.selectDirBtn.onclick = async () => {
            const dir = await this.downloadVM.selectDirectory();
            if (dir) {
                this.elements.selectedDirPath.textContent = dir;
                this.elements.selectedDirPath.style.color = 'var(--text-main)';
                this.logView.addLog(`다운로드 폴더 선택됨: ${dir}`, 'info');
            }
        };

        // 취소 요청
        this.elements.stopBtn.onclick = async () => {
            await this.downloadVM.cancelDownload();
            this.elements.progressStatus.textContent = '취소 완료 대기 중...';
            this.elements.stopBtn.disabled = true;
        };

        // 로그 제어
        this.elements.copyLogsBtn.onclick = () => this.logView.copyToClipboard();
        this.elements.clearLogsBtn.onclick = () => this.logView.clear();
    }

    private setupBridgeListeners() {
        let lastStatusMsg = '';
        window.bridge.onDownloadProgress((status, progress, individual) => {
            this.updateGlobalProgress(status, progress, individual?.totalEta);
            
            // 상태 변경 로그
            if (status !== lastStatusMsg && !status.includes('다운로드 중')) {
                this.logView.addLog(status, 'info');
                lastStatusMsg = status;
            }

            // 개별 진행률 업데이트
            if (individual) {
                this.progressView.update(individual.index, individual.fileName, individual.progress, individual.eta);
            }
        });
    }

    private async handleLogin() {
        const id = this.elements.idInput.value;
        const pw = this.elements.pwInput.value;
        const isSaveChecked = this.elements.saveLoginCheckbox.checked;

        const error = this.loginVM.validate(id, pw);
        if (error) {
            this.listView.showMessage(error, 'error');
            return;
        }

        this.loginVM.saveCredentials(id, pw, isSaveChecked);
        this.listView.showLoading();

        try {
            this.logView.addLog(`로그인 시도 중... (ID: ${id})`, 'info');
            this.lastOnlineClassList = await window.bridge.getOnlineClassList(id, pw);
            this.logView.addLog('로그인 성공 및 과목 목록 수신 완료', 'info');
            this.renderClasses(id, pw);
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : 'Unknown error';
            const userMessage = this.loginVM.getLoginFailureMessage(err);
            this.logView.addLog(`로그인 실패: ${errMsg}`, 'error');
            this.listView.showMessage(userMessage, 'error');
            alert(userMessage);
        }
    }

    private renderClasses(id: string, pw: string) {
        if (!this.lastOnlineClassList) return;
        
        this.listView.renderClassList(this.lastOnlineClassList, (subjectName) => {
            this.handleClassSelection(subjectName, id, pw);
        });
    }

    private async handleClassSelection(subjectName: string, id: string, pw: string) {
        if (!this.downloadVM.selectedDownloadDir) {
            this.listView.showMessage('먼저 다운로드 폴더를 선택해주세요.', 'error');
            return;
        }

        this.logView.addLog(`과목 선택: ${subjectName}`, 'info');
        this.listView.showLoading();

        try {
            const lectures = await window.bridge.getLectureList(id, pw, subjectName);
            this.logView.addLog(`${subjectName}에서 ${lectures.length}개의 강의 발견`, 'info');
            
            if (lectures.length === 0) {
                this.listView.showMessage('조회된 강의가 없습니다.', 'info');
                return;
            }

            this.renderLectures(subjectName, lectures, id, pw);
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : 'Unknown error';
            this.logView.addLog(`강의 조회 실패: ${errMsg}`, 'error');
            this.listView.showMessage(`강의 조회 실패: ${errMsg}`, 'error');
        }
    }

    private renderLectures(subjectName: string, lectures: LectureMetadataDTO[], id: string, pw: string) {
        this.lectureSelectorVM.setLectures(lectures);
        
        this.listView.renderLectureList(
            subjectName, 
            lectures, 
            this.lectureSelectorVM, 
            () => this.startDownloadSequence(id, pw, subjectName)
        );

        // 뒤로가기 버튼 수동 추가 (UI 개선)
        const backContainer = document.createElement('div');
        backContainer.style.marginBottom = '1rem';
        const backBtn = document.createElement('button');
        backBtn.className = 'btn btn-secondary small';
        backBtn.textContent = '← 과목 목록으로';
        backBtn.onclick = () => this.renderClasses(id, pw);
        backContainer.appendChild(backBtn);
        this.elements.classListContainer.prepend(backContainer);
    }

    private async startDownloadSequence(id: string, pw: string, subjectName: string) {
        if (this.downloadVM.isDownloading) {
            this.logView.addLog('이미 다운로드가 진행 중입니다.', 'warning');
            return;
        }

        const selected = this.lectureSelectorVM.getSelectedLectures();
        if (selected.length === 0) return;

        const downloadBtn = document.querySelector('#start-download-btn') as HTMLButtonElement | null;
        if (downloadBtn) downloadBtn.disabled = true;

        try {
            this.logView.addLog(`${subjectName} 다운로드 시작 (강의 ${selected.length}개)`, 'info');
            
            // UI 초기화
            this.elements.progressContainer.style.display = 'block';
            this.elements.stopBtn.disabled = false;
            this.progressView.reset();
            this.updateGlobalProgress('준비 중...', 0);

            const result = await this.downloadVM.startDownload(
                selected,
                this.elements.convertMp3Checkbox.checked,
                id,
                pw,
                subjectName
            );

            handleDownloadResult(result, {
                onLog: (msg, type) => this.logView.addLog(msg, type),
                onProgressUpdate: (status, progress) => this.updateGlobalProgress(status, progress),
                onAlert: (msg) => alert(msg),
                onContainerVisibility: (visible) => {
                    this.elements.progressContainer.style.display = visible ? 'block' : 'none';
                },
            });
        } catch (err) {
            const errMsg = err instanceof Error ? err.message : 'Unknown error';
            this.logView.addLog(`다운로드 오류: ${errMsg}`, 'error');
            if (!errMsg.includes('cancelled') && !errMsg.includes('Aborted')) {
                alert(`오류 발생: ${errMsg}`);
            }
        } finally {
            this.elements.stopBtn.disabled = true;
            if (downloadBtn) {
                downloadBtn.disabled = this.lectureSelectorVM.getSelectionCount() === 0;
            }
        }
    }

    private updateGlobalProgress(status: string, progress: number, totalEta?: number) {
        this.elements.progressStatus.textContent = status;
        this.elements.progressPercent.textContent = `${Math.round(progress)}% ${totalEta !== undefined ? '(' + this.formatTime(totalEta) + ')' : ''}`;
        this.elements.downloadProgress.value = progress;
    }

    private formatTime(seconds: number): string {
        if (seconds === Infinity || isNaN(seconds)) return '계산 중...';
        if (seconds <= 0) return '완료';
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        const mDisplay = m < 10 && h > 0 ? `0${m}` : `${m}`;
        const sDisplay = s < 10 ? `0${s}` : `${s}`;
        return `남은 시간: ${h > 0 ? h + ':' : ''}${mDisplay}:${sDisplay}`;
    }
}

// 앱 시작
new App();
