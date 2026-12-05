import './index.css';
import { OnlineClassDTO } from './models/OnlineClassDTO';
import { LectureMetadataDTO } from './models/LectureMetadataDTO';
import {
	GoogleOAuthConfigDTO,
	GoogleOAuthStatusDTO,
	LocalModelListDTO,
	LocalSttMode,
	ModelDownloadProgressDTO,
	ModelDownloadResultDTO,
	SummaryProgressDTO,
	SummaryProvider,
	SummaryRequestOptions,
	SummaryResultDTO,
	SummaryTargetFileDTO,
	WhisperModelPreset,
} from './models/SummaryDTO';
import { LoginViewModel } from './viewmodels/LoginViewModel';
import { DownloadViewModel } from './viewmodels/DownloadViewModel';
import { LectureSelectorViewModel } from './viewmodels/LectureSelectorViewModel';
import {
	LocalSummaryConfig,
	SUMMARY_MODELS,
	SummaryViewModel,
} from './viewmodels/SummaryViewModel';
import { LogView } from './views/LogView';
import { ProgressView } from './views/ProgressView';
import { LectureListView } from './views/LectureListView';
import { SummaryView } from './views/SummaryView';

/**
 * 전역 브리지 인터페이스 정의
 */
declare global {
	interface Window {
		bridge: {
			getOnlineClassList: (id: string, pw: string) => Promise<OnlineClassDTO[]>;
			getLectureList: (
				id: string,
				pw: string,
				subjectName: string,
			) => Promise<LectureMetadataDTO[]>;
			selectDownloadDir: () => Promise<string | null>;
			downloadVideos: (
				lectures: LectureMetadataDTO[],
				downloadDir: string,
				options?: {
					shouldConvert?: boolean;
					id?: string;
					pw?: string;
					subjectName?: string;
				},
			) => Promise<string[]>;
			onDownloadProgress: (
				callback: (
					status: string,
					progress: number,
					individual?: {
						index: number;
						fileName: string;
						progress: number;
						eta?: number;
						totalEta?: number;
					},
				) => void,
			) => void;
			cancelDownload: () => Promise<void>;
			selectLectureFiles: () => Promise<string[]>;
			listDownloadedFiles: (baseDir: string) => Promise<SummaryTargetFileDTO[]>;
			summarizeLectures: (
				filePaths: string[],
				options: SummaryRequestOptions,
			) => Promise<SummaryResultDTO[]>;
			onSummaryProgress: (
				callback: (progress: SummaryProgressDTO) => void,
			) => void;
			cancelSummary: () => Promise<void>;
			readSummaryFile: (filePath: string) => Promise<string>;
			openPath: (targetPath: string) => Promise<string>;
			listLocalModels: (baseUrl: string) => Promise<LocalModelListDTO>;
			selectWhisperModel: () => Promise<string | null>;
			pullOllamaModel: (
				baseUrl: string,
				modelName: string,
			) => Promise<ModelDownloadResultDTO>;
			downloadWhisperModel: (
				preset: WhisperModelPreset,
			) => Promise<ModelDownloadResultDTO>;
			onModelDownloadProgress: (
				callback: (progress: ModelDownloadProgressDTO) => void,
			) => void;
			cancelModelDownload: () => Promise<void>;
			openExternal: (url: string) => Promise<void>;
			googleOAuthStatus: () => Promise<GoogleOAuthStatusDTO>;
			googleOAuthLogin: (
				config: GoogleOAuthConfigDTO,
			) => Promise<GoogleOAuthStatusDTO>;
			googleOAuthLogout: () => Promise<GoogleOAuthStatusDTO>;
			selectGoogleClientJson: () => Promise<GoogleOAuthConfigDTO | null>;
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
		convertMp3Checkbox: document.getElementById(
			'convert-mp3',
		) as HTMLInputElement,
		autoSummarizeCheckbox: document.getElementById(
			'auto-summarize',
		) as HTMLInputElement,
		classListContainer: document.getElementById(
			'class-list-container',
		) as HTMLElement,
		selectDirBtn: document.getElementById(
			'select-dir-btn',
		) as HTMLButtonElement,
		selectedDirPath: document.getElementById(
			'selected-dir-path',
		) as HTMLSpanElement,
		progressContainer: document.getElementById(
			'progress-container',
		) as HTMLDivElement,
		progressStatus: document.getElementById(
			'progress-status',
		) as HTMLSpanElement,
		progressPercent: document.getElementById(
			'progress-percent',
		) as HTMLSpanElement,
		downloadProgress: document.getElementById(
			'download-progress',
		) as HTMLProgressElement,
		stopBtn: document.getElementById('stop-btn') as HTMLButtonElement,
		debugLogView: document.getElementById('debug-log-view') as HTMLDivElement,
		copyLogsBtn: document.getElementById('copy-logs-btn') as HTMLButtonElement,
		clearLogsBtn: document.getElementById(
			'clear-logs-btn',
		) as HTMLButtonElement,
		individualProgressList: document.getElementById(
			'individual-progress-list',
		) as HTMLDivElement,
		summaryProvider: document.getElementById(
			'summary-provider',
		) as HTMLSelectElement,
		summaryModel: document.getElementById('summary-model') as HTMLSelectElement,
		refreshLocalModelsBtn: document.getElementById(
			'refresh-local-models-btn',
		) as HTMLButtonElement,
		googleOAuthSettings: document.getElementById(
			'google-oauth-settings',
		) as HTMLDivElement,
		oauthStatusBadge: document.getElementById(
			'oauth-status-badge',
		) as HTMLSpanElement,
		oauthStatusMessage: document.getElementById(
			'oauth-status-message',
		) as HTMLSpanElement,
		oauthClientId: document.getElementById(
			'oauth-client-id',
		) as HTMLInputElement,
		oauthClientSecret: document.getElementById(
			'oauth-client-secret',
		) as HTMLInputElement,
		oauthProjectId: document.getElementById(
			'oauth-project-id',
		) as HTMLInputElement,
		importOauthJsonBtn: document.getElementById(
			'import-oauth-json-btn',
		) as HTMLButtonElement,
		googleOauthLoginBtn: document.getElementById(
			'google-oauth-login-btn',
		) as HTMLButtonElement,
		googleOauthLogoutBtn: document.getElementById(
			'google-oauth-logout-btn',
		) as HTMLButtonElement,
		openGcpConsoleBtn: document.getElementById(
			'open-gcp-console-btn',
		) as HTMLButtonElement,
		localSummarySettings: document.getElementById(
			'local-summary-settings',
		) as HTMLDivElement,
		localLlmUrl: document.getElementById('local-llm-url') as HTMLInputElement,
		localCustomModel: document.getElementById(
			'local-custom-model',
		) as HTMLInputElement,
		pullOllamaModelBtn: document.getElementById(
			'pull-ollama-model-btn',
		) as HTMLButtonElement,
		openOllamaSiteBtn: document.getElementById(
			'open-ollama-site-btn',
		) as HTMLButtonElement,
		localSttMode: document.getElementById(
			'local-stt-mode',
		) as HTMLSelectElement,
		localWhisperModelGroup: document.getElementById(
			'local-whisper-model-group',
		) as HTMLDivElement,
		localWhisperModelPath: document.getElementById(
			'local-whisper-model-path',
		) as HTMLInputElement,
		selectWhisperModelBtn: document.getElementById(
			'select-whisper-model-btn',
		) as HTMLButtonElement,
		whisperDownloadPreset: document.getElementById(
			'whisper-download-preset',
		) as HTMLSelectElement,
		downloadWhisperModelBtn: document.getElementById(
			'download-whisper-model-btn',
		) as HTMLButtonElement,
		modelDownloadProgressContainer: document.getElementById(
			'model-download-progress-container',
		) as HTMLDivElement,
		modelDownloadStatus: document.getElementById(
			'model-download-status',
		) as HTMLSpanElement,
		modelDownloadPercent: document.getElementById(
			'model-download-percent',
		) as HTMLSpanElement,
		modelDownloadBar: document.getElementById(
			'model-download-bar',
		) as HTMLProgressElement,
		cancelModelDownloadBtn: document.getElementById(
			'cancel-model-download-btn',
		) as HTMLButtonElement,
		localSttUrlGroup: document.getElementById(
			'local-stt-url-group',
		) as HTMLDivElement,
		localSttUrl: document.getElementById('local-stt-url') as HTMLInputElement,
		summaryApiKeyGroup: document.getElementById(
			'summary-api-key-group',
		) as HTMLDivElement,
		summaryApiKeyLabel: document.getElementById(
			'summary-api-key-label',
		) as HTMLLabelElement,
		summaryApiKey: document.getElementById(
			'summary-api-key',
		) as HTMLInputElement,
		toggleApiKeyBtn: document.getElementById(
			'toggle-api-key-btn',
		) as HTMLButtonElement,
		saveApiKeyCheckbox: document.getElementById(
			'save-api-key',
		) as HTMLInputElement,
		selectSummaryFilesBtn: document.getElementById(
			'select-summary-files-btn',
		) as HTMLButtonElement,
		loadDownloadedFilesBtn: document.getElementById(
			'load-downloaded-files-btn',
		) as HTMLButtonElement,
		openSummaryDirBtn: document.getElementById(
			'open-summary-dir-btn',
		) as HTMLButtonElement,
		summaryFileList: document.getElementById(
			'summary-file-list',
		) as HTMLDivElement,
		startSummaryBtn: document.getElementById(
			'start-summary-btn',
		) as HTMLButtonElement,
		stopSummaryBtn: document.getElementById(
			'stop-summary-btn',
		) as HTMLButtonElement,
		summaryProgressContainer: document.getElementById(
			'summary-progress-container',
		) as HTMLDivElement,
		summaryProgressStatus: document.getElementById(
			'summary-progress-status',
		) as HTMLSpanElement,
		summaryProgressPercent: document.getElementById(
			'summary-progress-percent',
		) as HTMLSpanElement,
		summaryProgressBar: document.getElementById(
			'summary-progress-bar',
		) as HTMLProgressElement,
		summaryResultContainer: document.getElementById(
			'summary-result-container',
		) as HTMLDivElement,
		summaryResultTabs: document.getElementById(
			'summary-result-tabs',
		) as HTMLDivElement,
		summaryMarkdownView: document.getElementById(
			'summary-markdown-view',
		) as HTMLDivElement,
		copySummaryBtn: document.getElementById(
			'copy-summary-btn',
		) as HTMLButtonElement,
		openSummaryFileBtn: document.getElementById(
			'open-summary-file-btn',
		) as HTMLButtonElement,
	} as const;

	// ViewModels
	private loginVM = new LoginViewModel();
	private downloadVM = new DownloadViewModel();
	private lectureSelectorVM = new LectureSelectorViewModel();
	private summaryVM = new SummaryViewModel();

	// Views
	private logView = new LogView(this.elements.debugLogView);
	private progressView = new ProgressView(this.elements.individualProgressList);
	private listView = new LectureListView(this.elements.classListContainer);
	private summaryView = new SummaryView(
		this.elements.summaryFileList,
		this.elements.summaryResultContainer,
		this.elements.summaryResultTabs,
		this.elements.summaryMarkdownView,
		this.elements.summaryProgressContainer,
		this.elements.summaryProgressStatus,
		this.elements.summaryProgressPercent,
		this.elements.summaryProgressBar,
	);

	private lastOnlineClassList: OnlineClassDTO[] | null = null;

	constructor() {
		this.init();
	}

	private init() {
		this.logView.addLog('온라인 강의 다운로더 준비 완료', 'info');

		// 자격증명 관리
		const saved = this.loginVM.loadSavedCredentials();
		this.elements.idInput.value = saved.id;
		this.elements.pwInput.value = saved.pw;
		this.elements.saveLoginCheckbox.checked = saved.isChecked;

		// AI 요약 설정 초기화
		const summarySaved = this.summaryVM.loadSettings();
		this.elements.summaryProvider.value = summarySaved.provider;
		this.populateSummaryModels(summarySaved.provider, summarySaved.model);
		this.elements.summaryApiKey.value = summarySaved.apiKey;
		this.elements.saveApiKeyCheckbox.checked = summarySaved.saveApiKey;
		this.elements.localLlmUrl.value = summarySaved.local.localBaseUrl;
		this.elements.localCustomModel.value = summarySaved.local.localCustomModel;
		this.elements.localSttMode.value = summarySaved.local.localSttMode;
		this.elements.localWhisperModelPath.value =
			summarySaved.local.localWhisperModelPath;
		this.elements.localSttUrl.value = summarySaved.local.localSttUrl;
		this.updateSummaryProviderUI();

		this.bindEvents();
		this.setupBridgeListeners();
	}

	private populateSummaryModels(
		provider: SummaryProvider,
		selectedModel?: string,
		extraModels: string[] = [],
	) {
		this.elements.summaryModel.innerHTML = '';
		const seen = new Set<string>();

		for (const modelName of extraModels) {
			if (!modelName || seen.has(modelName)) continue;
			seen.add(modelName);
			const optionEl = document.createElement('option');
			optionEl.value = modelName;
			optionEl.textContent = `${modelName} (설치됨)`;
			this.elements.summaryModel.appendChild(optionEl);
		}

		SUMMARY_MODELS[provider].forEach((opt) => {
			if (seen.has(opt.value)) return;
			seen.add(opt.value);
			const optionEl = document.createElement('option');
			optionEl.value = opt.value;
			optionEl.textContent = opt.label;
			this.elements.summaryModel.appendChild(optionEl);
		});

		if (selectedModel) {
			if (!seen.has(selectedModel)) {
				const customOpt = document.createElement('option');
				customOpt.value = selectedModel;
				customOpt.textContent = selectedModel;
				this.elements.summaryModel.prepend(customOpt);
			}
			this.elements.summaryModel.value = selectedModel;
		}
	}

	private updateSummaryProviderUI() {
		const provider = this.elements.summaryProvider.value as SummaryProvider;
		const isLocal = provider === 'local';
		const isGoogleOAuth = provider === 'google-oauth';
		const sttMode = this.elements.localSttMode.value as LocalSttMode;

		this.elements.localSummarySettings.style.display = isLocal ? 'block' : 'none';
		this.elements.googleOAuthSettings.style.display = isGoogleOAuth
			? 'block'
			: 'none';
		this.elements.refreshLocalModelsBtn.style.display = isLocal
			? 'inline-flex'
			: 'none';

		if (isGoogleOAuth) {
			this.elements.summaryApiKeyGroup.style.display = 'none';
			this.elements.saveApiKeyCheckbox.parentElement!.style.display = 'none';
			this.refreshGoogleOAuthStatus();
			return;
		}

		if (isLocal) {
			this.elements.localWhisperModelGroup.style.display =
				sttMode === 'auto' || sttMode === 'whisper-cli' ? 'block' : 'none';
			this.elements.localSttUrlGroup.style.display =
				sttMode === 'whisper-server' ? 'block' : 'none';

			const needsOpenAiKey = sttMode === 'openai-whisper';
			this.elements.summaryApiKeyGroup.style.display = needsOpenAiKey
				? 'block'
				: 'none';
			this.elements.saveApiKeyCheckbox.parentElement!.style.display =
				needsOpenAiKey ? 'inline-flex' : 'none';
			this.elements.summaryApiKeyLabel.textContent =
				'OpenAI API 키 (Whisper 전사용)';
		} else {
			this.elements.summaryApiKeyGroup.style.display = 'block';
			this.elements.saveApiKeyCheckbox.parentElement!.style.display =
				'inline-flex';
			this.elements.summaryApiKeyLabel.textContent = 'API 키';
		}
	}

	private applyGoogleOAuthStatus(status: GoogleOAuthStatusDTO) {
		this.elements.oauthStatusBadge.textContent = status.connected
			? '인증됨'
			: '미인증';
		this.elements.oauthStatusBadge.classList.toggle(
			'connected',
			status.connected,
		);
		this.elements.oauthStatusMessage.textContent = status.message;
		if (status.clientId && !this.elements.oauthClientId.value.trim()) {
			this.elements.oauthClientId.value = status.clientId;
		}
		if (status.projectId && !this.elements.oauthProjectId.value.trim()) {
			this.elements.oauthProjectId.value = status.projectId;
		}
	}

	private async refreshGoogleOAuthStatus() {
		if (this.elements.summaryProvider.value !== 'google-oauth') return;
		try {
			const status = await window.bridge.googleOAuthStatus();
			this.applyGoogleOAuthStatus(status);
		} catch {
			// ignore initial status check error
		}
	}

	private getLocalSummaryConfig(): LocalSummaryConfig {
		return {
			localBaseUrl: this.elements.localLlmUrl.value,
			localCustomModel: this.elements.localCustomModel.value,
			localSttMode: this.elements.localSttMode.value as LocalSttMode,
			localWhisperModelPath: this.elements.localWhisperModelPath.value,
			localSttUrl: this.elements.localSttUrl.value,
		};
	}

	private bindEvents() {
		// 로그인 및 목록 조회
		this.elements.loginBtn.onclick = () => this.handleLogin();

		// 다운로드 폴더 설정
		this.elements.selectDirBtn.onclick = async () => {
			const dir = await this.downloadVM.selectDirectory();
			if (dir) {
				this.elements.selectedDirPath.textContent = dir;
				this.elements.selectedDirPath.style.color = 'var(--text-main)';
				this.logView.addLog(`다운로드 폴더 선택됨: ${dir}`, 'info');
				await this.loadDownloadedFilesForSummary(dir);
			}
		};

		// 다운로드 취소 요청
		this.elements.stopBtn.onclick = async () => {
			await this.downloadVM.cancelDownload();
			this.elements.progressStatus.textContent = '취소 완료 대기 중...';
			this.elements.stopBtn.disabled = true;
		};

		// 로그 제어
		this.elements.copyLogsBtn.onclick = () => this.logView.copyToClipboard();
		this.elements.clearLogsBtn.onclick = () => this.logView.clear();

		// AI 요약 엔진/키 제어
		this.elements.summaryProvider.onchange = () => {
			const provider = this.elements.summaryProvider.value as SummaryProvider;
			this.populateSummaryModels(
				provider,
				this.summaryVM.getSavedModel(provider),
			);
			if (this.elements.saveApiKeyCheckbox.checked) {
				const keyProvider = provider === 'gemini' ? 'gemini' : 'openai';
				this.elements.summaryApiKey.value =
					this.summaryVM.getSavedApiKey(keyProvider);
			}
			this.updateSummaryProviderUI();
		};

		this.elements.localSttMode.onchange = () => {
			this.updateSummaryProviderUI();
		};

		this.elements.refreshLocalModelsBtn.onclick = async () => {
			const baseUrl = this.elements.localLlmUrl.value;
			this.elements.refreshLocalModelsBtn.disabled = true;
			this.elements.refreshLocalModelsBtn.textContent = '조회 중...';
			try {
				const res = await window.bridge.listLocalModels(baseUrl);
				if (res.error) {
					this.logView.addLog(`[로컬 모델] ${res.error}`, 'error');
					alert(res.error);
					return;
				}
				this.populateSummaryModels('local', res.models[0], res.models);
				this.logView.addLog(
					`[로컬 모델] ${res.serverType}에서 모델 ${res.models.length}개 조회됨`,
					'info',
				);
			} finally {
				this.elements.refreshLocalModelsBtn.disabled = false;
				this.elements.refreshLocalModelsBtn.textContent = '모델 조회';
			}
		};

		this.elements.selectWhisperModelBtn.onclick = async () => {
			const modelPath = await window.bridge.selectWhisperModel();
			if (modelPath) {
				this.elements.localWhisperModelPath.value = modelPath;
				this.logView.addLog(`Whisper 모델 선택됨: ${modelPath}`, 'info');
			}
		};

		this.elements.openOllamaSiteBtn.onclick = async () => {
			await window.bridge.openExternal('https://ollama.com/download');
		};

		this.elements.pullOllamaModelBtn.onclick = async () => {
			const baseUrl = this.elements.localLlmUrl.value;
			const targetModel =
				this.elements.localCustomModel.value.trim() ||
				this.elements.summaryModel.value;
			if (!targetModel) {
				alert('다운로드할 Ollama 모델명을 선택하거나 입력해주세요.');
				return;
			}

			this.setModelDownloadBusy(true);
			this.updateModelDownloadProgress({
				kind: 'ollama',
				modelName: targetModel,
				status: `Ollama 모델 다운로드 준비 중: ${targetModel}`,
				progress: 0,
			});

			try {
				this.logView.addLog(`[모델 다운로드] Ollama pull 시작: ${targetModel}`, 'info');
				const res = await window.bridge.pullOllamaModel(baseUrl, targetModel);
				if (!res.success) {
					this.logView.addLog(`[모델 다운로드] ${res.error || '실패'}`, 'error');
					alert(res.error || 'Ollama 모델 다운로드에 실패했습니다.');
					return;
				}
				this.logView.addLog(`[모델 다운로드] 완료: ${res.modelName}`, 'info');
				const listed = await window.bridge.listLocalModels(baseUrl);
				if (!listed.error && listed.models.length > 0) {
					this.populateSummaryModels('local', res.modelName, listed.models);
				} else {
					this.populateSummaryModels('local', res.modelName);
				}
				this.elements.localCustomModel.value = '';
				alert(`로컬 모델 '${res.modelName}' 다운로드가 완료되었습니다.`);
			} finally {
				this.setModelDownloadBusy(false);
				this.elements.modelDownloadProgressContainer.style.display = 'none';
			}
		};

		this.elements.downloadWhisperModelBtn.onclick = async () => {
			const preset = this.elements.whisperDownloadPreset.value as WhisperModelPreset;
			this.setModelDownloadBusy(true);
			this.updateModelDownloadProgress({
				kind: 'whisper',
				modelName: `ggml-${preset}.bin`,
				status: `Whisper 모델 다운로드 준비 중: ggml-${preset}.bin`,
				progress: 0,
			});

			try {
				this.logView.addLog(
					`[모델 다운로드] Whisper 다운로드 시작: ggml-${preset}.bin`,
					'info',
				);
				const res = await window.bridge.downloadWhisperModel(preset);
				if (!res.success || !res.filePath) {
					this.logView.addLog(`[모델 다운로드] ${res.error || '실패'}`, 'error');
					alert(res.error || 'Whisper 모델 다운로드에 실패했습니다.');
					return;
				}
				this.elements.localWhisperModelPath.value = res.filePath;
				this.summaryVM.saveSettings(
					this.elements.summaryProvider.value as SummaryProvider,
					this.elements.summaryModel.value,
					this.elements.summaryApiKey.value,
					this.elements.saveApiKeyCheckbox.checked,
					this.getLocalSummaryConfig(),
				);
				this.logView.addLog(
					`[모델 다운로드] Whisper 저장 완료: ${res.filePath}`,
					'info',
				);
				alert(`Whisper 모델 '${res.modelName}' 다운로드가 완료되었습니다.`);
			} finally {
				this.setModelDownloadBusy(false);
				this.elements.modelDownloadProgressContainer.style.display = 'none';
			}
		};

		this.elements.cancelModelDownloadBtn.onclick = async () => {
			this.elements.cancelModelDownloadBtn.disabled = true;
			this.elements.modelDownloadStatus.textContent = '다운로드 취소 중...';
			await window.bridge.cancelModelDownload();
		};

		this.elements.importOauthJsonBtn.onclick = async () => {
			try {
				const cfg = await window.bridge.selectGoogleClientJson();
				if (!cfg) return;
				this.elements.oauthClientId.value = cfg.clientId;
				this.elements.oauthClientSecret.value = cfg.clientSecret || '';
				this.elements.oauthProjectId.value = cfg.projectId || '';
				this.logView.addLog(
					'[Google OAuth] client_secret.json 불러오기 완료',
					'info',
				);
			} catch (err) {
				const errMsg = err instanceof Error ? err.message : 'Unknown error';
				alert(`JSON 불러오기 실패: ${errMsg}`);
			}
		};

		this.elements.googleOauthLoginBtn.onclick = async () => {
			const clientId = this.elements.oauthClientId.value.trim();
			const clientSecret = this.elements.oauthClientSecret.value.trim();
			const projectId = this.elements.oauthProjectId.value.trim();
			if (!clientId) {
				alert('OAuth Client ID를 입력하거나 client_secret.json을 불러와주세요.');
				return;
			}

			this.elements.googleOauthLoginBtn.disabled = true;
			this.elements.oauthStatusMessage.textContent =
				'Chrome에서 Google OAuth 인증을 진행 중입니다...';
			try {
				this.logView.addLog('[Google OAuth] Chrome 인증 시작', 'info');
				const status = await window.bridge.googleOAuthLogin({
					clientId,
					clientSecret: clientSecret || undefined,
					projectId: projectId || undefined,
				});
				this.applyGoogleOAuthStatus(status);
				this.logView.addLog(`[Google OAuth] ${status.message}`, 'info');
			} catch (err) {
				const errMsg = err instanceof Error ? err.message : 'Unknown error';
				this.logView.addLog(`[Google OAuth 실패] ${errMsg}`, 'error');
				alert(`Google OAuth 인증 실패: ${errMsg}`);
			} finally {
				this.elements.googleOauthLoginBtn.disabled = false;
			}
		};

		this.elements.googleOauthLogoutBtn.onclick = async () => {
			const status = await window.bridge.googleOAuthLogout();
			this.applyGoogleOAuthStatus(status);
			this.logView.addLog('[Google OAuth] 로그아웃 완료', 'info');
		};

		this.elements.openGcpConsoleBtn.onclick = async () => {
			await window.bridge.openExternal(
				'https://console.cloud.google.com/apis/credentials',
			);
		};

		this.elements.toggleApiKeyBtn.onclick = () => {
			const isPassword = this.elements.summaryApiKey.type === 'password';
			this.elements.summaryApiKey.type = isPassword ? 'text' : 'password';
			this.elements.toggleApiKeyBtn.textContent = isPassword ? '숨김' : '표시';
		};

		// 요약 대상 파일 선택 / 불러오기
		this.elements.selectSummaryFilesBtn.onclick = async () => {
			const paths = await window.bridge.selectLectureFiles();
			if (paths.length > 0) {
				this.summaryVM.addFilePaths(paths);
				this.renderSummaryFileList();
				this.logView.addLog(
					`요약 대상 파일 ${paths.length}개 추가됨`,
					'info',
				);
			}
		};

		this.elements.loadDownloadedFilesBtn.onclick = async () => {
			let dir = this.downloadVM.selectedDownloadDir;
			if (!dir) {
				dir = await this.downloadVM.selectDirectory();
				if (dir) {
					this.elements.selectedDirPath.textContent = dir;
					this.elements.selectedDirPath.style.color = 'var(--text-main)';
				}
			}
			if (dir) {
				await this.loadDownloadedFilesForSummary(dir);
			}
		};

		this.elements.openSummaryDirBtn.onclick = async () => {
			const dir = this.downloadVM.selectedDownloadDir;
			if (!dir) {
				alert('먼저 다운로드 폴더를 선택해주세요.');
				return;
			}
			await window.bridge.openPath(dir);
		};

		this.elements.startSummaryBtn.onclick = () => {
			const selectedPaths = this.summaryVM.getSelectedFilePaths();
			this.runSummarySequence(selectedPaths);
		};

		this.elements.stopSummaryBtn.onclick = async () => {
			await this.summaryVM.cancel();
			this.elements.summaryProgressStatus.textContent = '요약 취소 중...';
			this.elements.stopSummaryBtn.disabled = true;
		};

		this.elements.copySummaryBtn.onclick = async () => {
			const active = this.summaryView.getActiveResult(this.summaryVM.results);
			if (!active) return;
			try {
				await navigator.clipboard.writeText(active.summaryMarkdown);
				alert('요약 내용이 클립보드에 복사되었습니다.');
			} catch {
				alert('요약 복사에 실패했습니다.');
			}
		};

		this.elements.openSummaryFileBtn.onclick = async () => {
			const active = this.summaryView.getActiveResult(this.summaryVM.results);
			if (!active) return;
			await window.bridge.openPath(active.summaryPath);
		};
	}

	private setupBridgeListeners() {
		let lastStatusMsg = '';
		window.bridge.onDownloadProgress((status, progress, individual) => {
			this.updateGlobalProgress(status, progress, individual?.totalEta);

			if (status !== lastStatusMsg && !status.includes('다운로드 중')) {
				this.logView.addLog(status, 'info');
				lastStatusMsg = status;
			}

			if (individual) {
				this.progressView.update(
					individual.index,
					individual.fileName,
					individual.progress,
					individual.eta,
				);
			}
		});

		let lastSummaryStatus = '';
		window.bridge.onSummaryProgress((progress) => {
			this.summaryView.showProgress(progress.status, progress.progress);
			if (progress.status !== lastSummaryStatus) {
				this.logView.addLog(`[AI 요약] ${progress.status}`, 'info');
				lastSummaryStatus = progress.status;
			}
		});

		window.bridge.onModelDownloadProgress((progress) => {
			this.updateModelDownloadProgress(progress);
		});
	}

	private setModelDownloadBusy(busy: boolean) {
		this.elements.pullOllamaModelBtn.disabled = busy;
		this.elements.downloadWhisperModelBtn.disabled = busy;
		this.elements.refreshLocalModelsBtn.disabled = busy;
		this.elements.cancelModelDownloadBtn.disabled = !busy;
		this.elements.modelDownloadProgressContainer.style.display = busy
			? 'block'
			: 'none';
	}

	private updateModelDownloadProgress(progress: ModelDownloadProgressDTO) {
		this.elements.modelDownloadProgressContainer.style.display = 'block';
		this.elements.modelDownloadStatus.textContent = progress.status;
		const clamped = Math.max(0, Math.min(100, Math.round(progress.progress)));
		const sizeSuffix =
			progress.downloadedMB !== undefined && progress.totalMB !== undefined
				? ` (${progress.downloadedMB}/${progress.totalMB} MB)`
				: progress.downloadedMB !== undefined
					? ` (${progress.downloadedMB} MB)`
					: '';
		this.elements.modelDownloadPercent.textContent = `${clamped}%${sizeSuffix}`;
		this.elements.modelDownloadBar.value = clamped;
	}

	private async loadDownloadedFilesForSummary(baseDir: string) {
		try {
			const files = await window.bridge.listDownloadedFiles(baseDir);
			this.summaryVM.setFiles(files);
			this.renderSummaryFileList();
			this.logView.addLog(
				`다운로드 폴더에서 요약 가능 파일 ${files.length}개 조회됨`,
				'info',
			);
		} catch (err) {
			const errMsg = err instanceof Error ? err.message : 'Unknown error';
			this.logView.addLog(`파일 목록 조회 실패: ${errMsg}`, 'error');
		}
	}

	private renderSummaryFileList() {
		this.summaryView.renderFileList(
			this.summaryVM.files,
			this.summaryVM,
			() => {
				const count = this.summaryVM.getSelectedFilePaths().length;
				this.elements.startSummaryBtn.textContent =
					count > 0 ? `선택한 강의 요약 시작 (${count}개)` : '선택한 강의 요약 시작';
			},
			async (file) => {
				if (!file.summaryPath) return;
				try {
					const markdown = await window.bridge.readSummaryFile(file.summaryPath);
					const provider = this.elements.summaryProvider.value as SummaryProvider;
					const result: SummaryResultDTO = {
						filePath: file.filePath,
						fileName: file.fileName,
						summaryPath: file.summaryPath,
						summaryMarkdown: markdown,
						provider,
						model: this.elements.summaryModel.value,
						success: true,
					};
					this.summaryVM.setResults([result]);
					this.summaryView.renderResults([result]);
				} catch (err) {
					const errMsg = err instanceof Error ? err.message : 'Unknown error';
					alert(`요약 파일 열기 실패: ${errMsg}`);
				}
			},
		);

		const count = this.summaryVM.getSelectedFilePaths().length;
		this.elements.startSummaryBtn.textContent =
			count > 0 ? `선택한 강의 요약 시작 (${count}개)` : '선택한 강의 요약 시작';
	}

	private async runSummarySequence(filePaths: string[]) {
		const provider = this.elements.summaryProvider.value as SummaryProvider;
		const localConfig = this.getLocalSummaryConfig();
		const model =
			provider === 'local' && localConfig.localCustomModel.trim()
				? localConfig.localCustomModel.trim()
				: this.elements.summaryModel.value;
		const apiKey = this.elements.summaryApiKey.value;
		const saveApiKey = this.elements.saveApiKeyCheckbox.checked;

		const validationErr = this.summaryVM.validate(
			provider,
			apiKey,
			filePaths,
			model,
			localConfig,
		);
		if (validationErr) {
			alert(validationErr);
			return;
		}

		this.summaryVM.saveSettings(
			provider,
			model,
			apiKey,
			saveApiKey,
			localConfig,
		);
		this.elements.startSummaryBtn.disabled = true;
		this.elements.stopSummaryBtn.style.display = 'inline-flex';
		this.elements.stopSummaryBtn.disabled = false;
		this.summaryView.showProgress('AI 요약 준비 중...', 0);

		try {
			this.logView.addLog(
				`AI 강의 요약 시작 (${provider} / ${model}, ${filePaths.length}개)`,
				'info',
			);
			const results = await this.summaryVM.summarize(
				filePaths,
				provider,
				apiKey,
				model,
				this.downloadVM.selectedDownloadDir || undefined,
				localConfig,
			);
			this.summaryView.renderResults(results);

			const okCount = results.filter((r) => r.success).length;
			const failCount = results.length - okCount;
			results
				.filter((r) => !r.success)
				.forEach((item) => {
					this.logView.addLog(
						`[AI 요약 오류] ${item.fileName}: ${item.error || '알 수 없는 오류'}`,
						'error',
					);
				});
			this.logView.addLog(
				`AI 강의 요약 완료 (성공 ${okCount}개 / 실패 ${failCount}개)`,
				failCount > 0 ? 'error' : 'info',
			);

			if (this.downloadVM.selectedDownloadDir) {
				await this.loadDownloadedFilesForSummary(
					this.downloadVM.selectedDownloadDir,
				);
			}
		} catch (err) {
			const errMsg = err instanceof Error ? err.message : 'Unknown error';
			this.logView.addLog(`AI 요약 오류: ${errMsg}`, 'error');
			alert(`AI 요약 오류: ${errMsg}`);
		} finally {
			this.summaryView.hideProgress();
			this.elements.startSummaryBtn.disabled = false;
			this.elements.stopSummaryBtn.style.display = 'none';
			this.elements.stopSummaryBtn.disabled = true;
		}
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
			this.lastOnlineClassList = await window.bridge.getOnlineClassList(
				id,
				pw,
			);
			this.logView.addLog('로그인 성공 및 과목 목록 수신 완료', 'info');
			this.renderClasses(id, pw);
		} catch (err) {
			const errMsg = err instanceof Error ? err.message : 'Unknown error';
			this.logView.addLog(`로그인 실패: ${errMsg}`, 'error');
			this.listView.showMessage(`로그인 실패: ${errMsg}`, 'error');
		}
	}

	private renderClasses(id: string, pw: string) {
		if (!this.lastOnlineClassList) return;

		this.listView.renderClassList(this.lastOnlineClassList, (subjectName) => {
			this.handleClassSelection(subjectName, id, pw);
		});
	}

	private async handleClassSelection(
		subjectName: string,
		id: string,
		pw: string,
	) {
		if (!this.downloadVM.selectedDownloadDir) {
			this.listView.showMessage('먼저 다운로드 폴더를 선택해주세요.', 'error');
			return;
		}

		this.logView.addLog(`과목 선택: ${subjectName}`, 'info');
		this.listView.showLoading();

		try {
			const lectures = await window.bridge.getLectureList(id, pw, subjectName);
			this.logView.addLog(
				`${subjectName}에서 ${lectures.length}개의 강의 발견`,
				'info',
			);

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

	private renderLectures(
		subjectName: string,
		lectures: LectureMetadataDTO[],
		id: string,
		pw: string,
	) {
		this.lectureSelectorVM.setLectures(lectures);

		this.listView.renderLectureList(
			subjectName,
			lectures,
			this.lectureSelectorVM,
			() => this.startDownloadSequence(id, pw, subjectName),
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

	private async startDownloadSequence(
		id: string,
		pw: string,
		subjectName: string,
	) {
		const selected = this.lectureSelectorVM.getSelectedLectures();
		if (selected.length === 0) return;

		let downloadedFiles: string[] = [];
		try {
			this.logView.addLog(
				`${subjectName} 다운로드 시작 (강의 ${selected.length}개)`,
				'info',
			);

			// UI 초기화
			this.elements.progressContainer.style.display = 'block';
			this.elements.stopBtn.disabled = false;
			this.progressView.reset();
			this.updateGlobalProgress('준비 중...', 0);

			downloadedFiles = await this.downloadVM.startDownload(
				selected,
				this.elements.convertMp3Checkbox.checked,
				id,
				pw,
				subjectName,
			);

			this.logView.addLog('모든 다운로드 및 변환 작업 완료', 'info');
			if (this.downloadVM.selectedDownloadDir) {
				await this.loadDownloadedFilesForSummary(
					this.downloadVM.selectedDownloadDir,
				);
			}

			if (
				this.elements.autoSummarizeCheckbox.checked &&
				downloadedFiles.length > 0
			) {
				await this.runSummarySequence(downloadedFiles);
			}

			alert('모든 작업이 완료되었습니다.');
		} catch (err) {
			const errMsg = err instanceof Error ? err.message : 'Unknown error';
			this.logView.addLog(`다운로드 오류: ${errMsg}`, 'error');
			if (!errMsg.includes('cancelled') && !errMsg.includes('Aborted')) {
				alert(`오류 발생: ${errMsg}`);
			}
		} finally {
			this.elements.progressContainer.style.display = 'none';
			this.elements.stopBtn.disabled = true;
		}
	}

	private updateGlobalProgress(
		status: string,
		progress: number,
		totalEta?: number,
	) {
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
