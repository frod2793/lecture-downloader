import './index.css';
import { OnlineClassDTO } from './models/OnlineClassDTO';
import { LectureMetadataDTO } from './models/LectureMetadataDTO';
import {
	EmbeddedLlmModelId,
	LocalBackendMode,
	LocalModelListDTO,
	LocalRuntimeStatusDTO,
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
import {
	AppUpdateDownloadResultDTO,
	AppUpdateInfoDTO,
	AppUpdateInstallResultDTO,
	AppUpdateProgressDTO,
} from './models/UpdateDTO';
import { LoginViewModel } from './viewmodels/LoginViewModel';
import { DownloadViewModel } from './viewmodels/DownloadViewModel';
import { LectureSelectorViewModel } from './viewmodels/LectureSelectorViewModel';
import {
	EMBEDDED_LOCAL_MODELS,
	EXTERNAL_LOCAL_MODELS,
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
			listGeminiModels: (
				apiKey: string,
			) => Promise<{ models: string[]; error?: string }>;
			getLocalRuntimeStatus: () => Promise<LocalRuntimeStatusDTO>;
			ensureDefaultLocalModels: () => Promise<ModelDownloadResultDTO>;
			downloadEmbeddedLlm: (
				modelId: EmbeddedLlmModelId,
			) => Promise<ModelDownloadResultDTO>;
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
			getAppVersion: () => Promise<string>;
			checkAppUpdate: () => Promise<AppUpdateInfoDTO>;
			downloadAppUpdate: (
				assetUrl: string,
				assetName: string,
			) => Promise<AppUpdateDownloadResultDTO>;
			cancelAppUpdate: () => Promise<void>;
			installAppUpdate: (
				filePath?: string,
			) => Promise<AppUpdateInstallResultDTO>;
			onAppUpdateProgress: (
				callback: (progress: AppUpdateProgressDTO) => void,
			) => () => void;
		};
	}
}

/**
 * 메인 애플리케이션 엔트리포인트 (Senior Dev Rule: Decoupling)
 */
class App {
	private elements = {
		appVersionBadge: document.getElementById(
			'app-version-badge',
		) as HTMLSpanElement,
		checkUpdateBtn: document.getElementById(
			'check-update-btn',
		) as HTMLButtonElement,
		appUpdateBanner: document.getElementById(
			'app-update-banner',
		) as HTMLElement,
		appUpdateTitle: document.getElementById(
			'app-update-title',
		) as HTMLSpanElement,
		startAppUpdateBtn: document.getElementById(
			'start-app-update-btn',
		) as HTMLButtonElement,
		installAppUpdateBtn: document.getElementById(
			'install-app-update-btn',
		) as HTMLButtonElement,
		openReleasePageBtn: document.getElementById(
			'open-release-page-btn',
		) as HTMLButtonElement,
		dismissAppUpdateBtn: document.getElementById(
			'dismiss-app-update-btn',
		) as HTMLButtonElement,
		appUpdateNotesDetails: document.getElementById(
			'app-update-notes-details',
		) as HTMLDetailsElement,
		appUpdateNotes: document.getElementById(
			'app-update-notes',
		) as HTMLPreElement,
		appUpdateProgressRow: document.getElementById(
			'app-update-progress-row',
		) as HTMLDivElement,
		appUpdateProgressStatus: document.getElementById(
			'app-update-progress-status',
		) as HTMLSpanElement,
		appUpdateProgressPercent: document.getElementById(
			'app-update-progress-percent',
		) as HTMLSpanElement,
		appUpdateProgressBar: document.getElementById(
			'app-update-progress-bar',
		) as HTMLProgressElement,
		cancelAppUpdateBtn: document.getElementById(
			'cancel-app-update-btn',
		) as HTMLButtonElement,
		tabDownloadBtn: document.getElementById(
			'tab-download-btn',
		) as HTMLButtonElement,
		tabSummaryBtn: document.getElementById(
			'tab-summary-btn',
		) as HTMLButtonElement,
		tabPanelDownload: document.getElementById(
			'tab-panel-download',
		) as HTMLDivElement,
		tabPanelSummary: document.getElementById(
			'tab-panel-summary',
		) as HTMLDivElement,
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
		debugLogLatest: document.getElementById(
			'debug-log-latest',
		) as HTMLSpanElement,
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
		localSummarySettings: document.getElementById(
			'local-summary-settings',
		) as HTMLDivElement,
		localDefaultStatusBox: document.getElementById(
			'local-default-status-box',
		) as HTMLDivElement,
		localDefaultStatusText: document.getElementById(
			'local-default-status-text',
		) as HTMLSpanElement,
		installDefaultLocalBtn: document.getElementById(
			'install-default-local-btn',
		) as HTMLButtonElement,
		localBackendMode: document.getElementById(
			'local-backend-mode',
		) as HTMLSelectElement,
		externalOllamaControls: document.getElementById(
			'external-ollama-controls',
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
		summaryApiKeyHint: document.getElementById(
			'summary-api-key-hint',
		) as HTMLParagraphElement,
		summaryApiKey: document.getElementById(
			'summary-api-key',
		) as HTMLInputElement,
		toggleApiKeyBtn: document.getElementById(
			'toggle-api-key-btn',
		) as HTMLButtonElement,
		saveApiKeyCheckbox: document.getElementById(
			'save-api-key',
		) as HTMLInputElement,
		openApiKeyPageBtn: document.getElementById(
			'open-api-key-page-btn',
		) as HTMLButtonElement,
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
	private logView = new LogView(
		this.elements.debugLogView,
		this.elements.debugLogLatest,
	);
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
	private localRuntimeStatus: LocalRuntimeStatusDTO | null = null;
	private isDefaultInstallActive = false;
	private pendingUpdateInfo: AppUpdateInfoDTO | null = null;
	private downloadedUpdateFilePath: string | null = null;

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
		this.elements.localBackendMode.value = summarySaved.local.localBackend;
		this.populateSummaryModels(
			summarySaved.provider,
			summarySaved.model,
			[],
			summarySaved.local.localBackend,
		);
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
		void this.checkAndAutoInstallDefaultLocalModels();
		void this.initAppUpdater();
	}

	private populateSummaryModels(
		provider: SummaryProvider,
		selectedModel?: string,
		extraModels: string[] = [],
		localBackend: LocalBackendMode = (this.elements.localBackendMode?.value as LocalBackendMode) ||
			'embedded',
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

		const baseList =
			provider === 'local'
				? localBackend === 'external'
					? EXTERNAL_LOCAL_MODELS
					: EMBEDDED_LOCAL_MODELS
				: SUMMARY_MODELS[provider];

		const installedEmbedded = new Set<string>(
			this.localRuntimeStatus?.installedLlmIds || [],
		);

		baseList.forEach((opt) => {
			if (seen.has(opt.value)) return;
			seen.add(opt.value);
			const optionEl = document.createElement('option');
			optionEl.value = opt.value;
			const isInstalledEmbedded =
				provider === 'local' &&
				localBackend === 'embedded' &&
				installedEmbedded.has(opt.value);
			optionEl.textContent = isInstalledEmbedded
				? `${opt.label} · 설치됨`
				: opt.label;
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
		const backend =
			(this.elements.localBackendMode.value as LocalBackendMode) || 'embedded';
		const isExternalLocal = isLocal && backend === 'external';
		const sttMode = this.elements.localSttMode.value as LocalSttMode;

		this.elements.localSummarySettings.style.display = isLocal ? 'block' : 'none';
		this.elements.refreshLocalModelsBtn.style.display =
			isExternalLocal || provider === 'gemini' ? 'inline-flex' : 'none';
		this.elements.externalOllamaControls.style.display = isExternalLocal
			? 'block'
			: 'none';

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
			this.elements.openApiKeyPageBtn.style.display = needsOpenAiKey
				? 'inline-flex'
				: 'none';
			this.elements.openApiKeyPageBtn.textContent = 'OpenAI API 키 발급 열기';
			this.elements.summaryApiKeyLabel.textContent =
				'OpenAI API 키 (Whisper 전사용)';
			this.elements.summaryApiKeyHint.textContent =
				'※ OpenAI Platform에서 Whisper 음성인식용 API 키를 발급받을 수 있습니다.';
			this.updateLocalStatusBanner();
		} else {
			this.elements.summaryApiKeyGroup.style.display = 'block';
			this.elements.saveApiKeyCheckbox.parentElement!.style.display =
				'inline-flex';
			this.elements.openApiKeyPageBtn.style.display = 'inline-flex';
			this.elements.summaryApiKeyLabel.textContent = 'API 키';

			if (provider === 'gemini') {
				this.elements.openApiKeyPageBtn.textContent = '무료 API 키 발급 열기';
				this.elements.summaryApiKeyHint.textContent =
					'※ Google AI Studio에서 구글 로그인만으로 무료 Gemini API 키를 바로 발급받을 수 있습니다.';
			} else {
				this.elements.openApiKeyPageBtn.textContent = 'OpenAI API 키 발급 열기';
				this.elements.summaryApiKeyHint.textContent =
					'※ OpenAI Platform에서 API 키를 발급받아 입력해주세요.';
			}
		}
	}

	private getLocalSummaryConfig(): LocalSummaryConfig {
		return {
			localBackend:
				(this.elements.localBackendMode.value as LocalBackendMode) || 'embedded',
			localBaseUrl: this.elements.localLlmUrl.value,
			localCustomModel: this.elements.localCustomModel.value,
			localSttMode: this.elements.localSttMode.value as LocalSttMode,
			localWhisperModelPath: this.elements.localWhisperModelPath.value,
			localSttUrl: this.elements.localSttUrl.value,
		};
	}

	private switchTab(tab: 'download' | 'summary') {
		const isDownload = tab === 'download';
		this.elements.tabDownloadBtn.classList.toggle('active', isDownload);
		this.elements.tabSummaryBtn.classList.toggle('active', !isDownload);
		this.elements.tabDownloadBtn.setAttribute(
			'aria-selected',
			isDownload ? 'true' : 'false',
		);
		this.elements.tabSummaryBtn.setAttribute(
			'aria-selected',
			!isDownload ? 'true' : 'false',
		);
		this.elements.tabPanelDownload.style.display = isDownload
			? 'block'
			: 'none';
		this.elements.tabPanelSummary.style.display = !isDownload
			? 'block'
			: 'none';
	}

	private bindEvents() {
		// 인앱 업데이트 제어
		this.elements.checkUpdateBtn.onclick = () =>
			void this.handleCheckAppUpdate(false);
		this.elements.startAppUpdateBtn.onclick = () =>
			void this.handleDownloadAppUpdate();
		this.elements.installAppUpdateBtn.onclick = () =>
			void this.handleInstallAppUpdate();
		this.elements.cancelAppUpdateBtn.onclick = async () => {
			this.elements.cancelAppUpdateBtn.disabled = true;
			this.elements.appUpdateProgressStatus.textContent = '다운로드 취소 중...';
			await window.bridge.cancelAppUpdate();
		};
		this.elements.openReleasePageBtn.onclick = async () => {
			const url =
				this.pendingUpdateInfo?.releaseUrl ||
				'https://github.com/frod2793/lecture-downloader/releases/latest';
			await window.bridge.openExternal(url);
		};
		this.elements.dismissAppUpdateBtn.onclick = () => {
			this.elements.appUpdateBanner.style.display = 'none';
		};

		// 탭 전환
		this.elements.tabDownloadBtn.onclick = () => this.switchTab('download');
		this.elements.tabSummaryBtn.onclick = () => this.switchTab('summary');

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
		this.elements.copyLogsBtn.onclick = (e) => {
			e.preventDefault();
			e.stopPropagation();
			this.logView.copyToClipboard();
		};
		this.elements.clearLogsBtn.onclick = (e) => {
			e.preventDefault();
			e.stopPropagation();
			this.logView.clear();
		};

		// AI 요약 엔진/키 제어
		this.elements.summaryProvider.onchange = () => {
			const provider = this.elements.summaryProvider.value as SummaryProvider;
			const backend =
				(this.elements.localBackendMode.value as LocalBackendMode) || 'embedded';
			this.populateSummaryModels(
				provider,
				this.summaryVM.getSavedModel(provider, backend),
				[],
				backend,
			);
			if (this.elements.saveApiKeyCheckbox.checked) {
				const keyProvider = provider === 'gemini' ? 'gemini' : 'openai';
				this.elements.summaryApiKey.value =
					this.summaryVM.getSavedApiKey(keyProvider);
			}
			this.updateSummaryProviderUI();
		};

		this.elements.localBackendMode.onchange = () => {
			const backend =
				(this.elements.localBackendMode.value as LocalBackendMode) || 'embedded';
			this.populateSummaryModels(
				'local',
				this.summaryVM.getSavedModel('local', backend),
				[],
				backend,
			);
			this.updateSummaryProviderUI();
		};

		this.elements.summaryModel.onchange = () => {
			this.updateLocalStatusBanner();
		};

		this.elements.installDefaultLocalBtn.onclick = async () => {
			localStorage.removeItem('local-auto-install-dismissed');
			const backend =
				(this.elements.localBackendMode.value as LocalBackendMode) || 'embedded';
			const selectedId = this.elements.summaryModel.value as EmbeddedLlmModelId;
			if (backend === 'embedded' && selectedId !== 'qwen2.5-1.5b') {
				if (
					this.localRuntimeStatus &&
					this.localRuntimeStatus.installedWhisperPresets.length === 0
				) {
					this.setModelDownloadBusy(true);
					try {
						const wRes = await window.bridge.downloadWhisperModel('base');
						if (!wRes.success) {
							alert(wRes.error || 'Whisper 기본 모델 다운로드 실패');
							return;
						}
					} finally {
						this.setModelDownloadBusy(false);
					}
				}
				await this.runEmbeddedLlmInstall(selectedId);
				return;
			}
			await this.runDefaultLocalModelInstall(false);
		};

		this.elements.localSttMode.onchange = () => {
			this.updateSummaryProviderUI();
		};

		this.elements.refreshLocalModelsBtn.onclick = async () => {
			const provider = this.elements.summaryProvider.value as SummaryProvider;
			this.elements.refreshLocalModelsBtn.disabled = true;
			this.elements.refreshLocalModelsBtn.textContent = '조회 중...';
			try {
				if (provider === 'gemini') {
					const apiKey = this.elements.summaryApiKey.value.trim();
					if (!apiKey) {
						alert('지원 모델을 조회하려면 먼저 Gemini API 키를 입력해주세요.');
						return;
					}
					const res = await window.bridge.listGeminiModels(apiKey);
					if (res.error) {
						this.logView.addLog(`[Gemini] ${res.error}`, 'error');
						alert(res.error);
						return;
					}
					const preferred = res.models.includes('gemini-3.5-flash-lite')
						? 'gemini-3.5-flash-lite'
						: res.models.includes('gemini-3.5-flash')
							? 'gemini-3.5-flash'
							: res.models[0];
					this.populateSummaryModels('gemini', preferred, res.models);
					this.logView.addLog(
						`[Gemini] 사용 가능 모델 ${res.models.length}개 조회됨`,
						'info',
					);
					return;
				}

				const baseUrl = this.elements.localLlmUrl.value;
				const res = await window.bridge.listLocalModels(baseUrl);
				if (res.error) {
					this.logView.addLog(`[로컬 모델] ${res.error}`, 'error');
					alert(res.error);
					return;
				}
				this.populateSummaryModels('local', res.models[0], res.models, 'external');
				this.logView.addLog(
					`[로컬 모델] ${res.serverType}에서 모델 ${res.models.length}개 조회됨`,
					'info',
				);
			} finally {
				this.elements.refreshLocalModelsBtn.disabled = false;
				this.elements.refreshLocalModelsBtn.textContent = '조회';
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
			if (this.isDefaultInstallActive) {
				localStorage.setItem('local-auto-install-dismissed', 'true');
			}
			await window.bridge.cancelModelDownload();
		};

		this.elements.openApiKeyPageBtn.onclick = async () => {
			const provider = this.elements.summaryProvider.value as SummaryProvider;
			const url =
				provider === 'gemini'
					? 'https://aistudio.google.com/apikey'
					: 'https://platform.openai.com/api-keys';
			await window.bridge.openExternal(url);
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

		window.bridge.onAppUpdateProgress((progress) => {
			this.updateAppUpdateProgress(progress);
		});
	}

	private async initAppUpdater() {
		try {
			const version = await window.bridge.getAppVersion();
			if (version) {
				this.elements.appVersionBadge.textContent = `v${version}`;
			}
		} catch {
			// ignore version read error
		}

		setTimeout(() => {
			void this.handleCheckAppUpdate(true);
		}, 2500);
	}

	private updateAppUpdateProgress(progress: AppUpdateProgressDTO) {
		this.elements.appUpdateProgressRow.style.display = 'block';
		this.elements.appUpdateProgressStatus.textContent = progress.status;
		const clamped = Math.max(0, Math.min(100, Math.round(progress.progress)));
		const sizeSuffix =
			progress.downloadedMB !== undefined && progress.totalMB !== undefined
				? ` (${progress.downloadedMB}/${progress.totalMB} MB)`
				: progress.downloadedMB !== undefined
					? ` (${progress.downloadedMB} MB)`
					: '';
		this.elements.appUpdateProgressPercent.textContent = `${clamped}%${sizeSuffix}`;
		this.elements.appUpdateProgressBar.value = clamped;
	}

	private async handleCheckAppUpdate(silent: boolean) {
		this.elements.checkUpdateBtn.disabled = true;
		if (!silent) {
			this.elements.checkUpdateBtn.textContent = '확인 중...';
		}

		try {
			const info = await window.bridge.checkAppUpdate();
			if (info.error) {
				this.logView.addLog(`[업데이트] ${info.error}`, silent ? 'info' : 'error');
				if (!silent) {
					alert(info.error);
				}
				return;
			}

			if (!info.hasUpdate) {
				this.logView.addLog(
					`[업데이트] 최신 버전(v${info.currentVersion})을 사용 중입니다.`,
					'info',
				);
				if (!silent) {
					alert(`현재 최신 버전(v${info.currentVersion})을 사용 중입니다.`);
				}
				return;
			}

			this.pendingUpdateInfo = info;
			this.downloadedUpdateFilePath = null;
			const sizeText = info.assetSizeMB ? ` (${info.assetSizeMB} MB)` : '';
			this.elements.appUpdateTitle.textContent = `새 버전 v${info.latestVersion} 업데이트 가능${sizeText}`;
			this.elements.appUpdateNotes.textContent =
				info.releaseNotes || '릴리스 노트가 없습니다.';
			this.elements.appUpdateNotesDetails.style.display = info.releaseNotes
				? 'block'
				: 'none';
			this.elements.startAppUpdateBtn.style.display = info.assetUrl
				? 'inline-flex'
				: 'none';
			this.elements.startAppUpdateBtn.disabled = false;
			this.elements.installAppUpdateBtn.style.display = 'none';
			this.elements.appUpdateProgressRow.style.display = 'none';
			this.elements.appUpdateBanner.style.display = 'block';
			this.logView.addLog(
				`[업데이트] 새 버전 발견: v${info.latestVersion} (현재 v${info.currentVersion})`,
				'info',
			);
		} finally {
			this.elements.checkUpdateBtn.disabled = false;
			this.elements.checkUpdateBtn.textContent = '업데이트 확인';
		}
	}

	private async handleDownloadAppUpdate() {
		const info = this.pendingUpdateInfo;
		if (!info?.assetUrl || !info.assetName) {
			alert('다운로드할 업데이트 파일이 없습니다. 릴리스 페이지에서 직접 받아주세요.');
			return;
		}

		this.elements.startAppUpdateBtn.disabled = true;
		this.elements.cancelAppUpdateBtn.disabled = false;
		this.updateAppUpdateProgress({
			status: `업데이트 다운로드 준비 중: ${info.assetName}`,
			progress: 0,
		});
		this.logView.addLog(`[업데이트] 다운로드 시작: ${info.assetName}`, 'info');

		try {
			const res = await window.bridge.downloadAppUpdate(
				info.assetUrl,
				info.assetName,
			);
			if (!res.success || !res.filePath) {
				this.logView.addLog(
					`[업데이트] ${res.error || '다운로드 실패'}`,
					'error',
				);
				alert(res.error || '업데이트 다운로드에 실패했습니다.');
				this.elements.appUpdateProgressRow.style.display = 'none';
				this.elements.startAppUpdateBtn.disabled = false;
				return;
			}

			this.downloadedUpdateFilePath = res.filePath;
			this.elements.startAppUpdateBtn.style.display = 'none';
			this.elements.installAppUpdateBtn.style.display = 'inline-flex';
			this.elements.installAppUpdateBtn.disabled = false;
			this.elements.appUpdateTitle.textContent = `다운로드 완료! 재시작하여 v${info.latestVersion} 적용`;
			this.elements.appUpdateProgressRow.style.display = 'none';
			this.logView.addLog(`[업데이트] 다운로드 완료: ${res.filePath}`, 'info');
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			this.logView.addLog(`[업데이트] 오류: ${msg}`, 'error');
			alert(`업데이트 다운로드 오류: ${msg}`);
			this.elements.appUpdateProgressRow.style.display = 'none';
			this.elements.startAppUpdateBtn.disabled = false;
		}
	}

	private async handleInstallAppUpdate() {
		if (!this.downloadedUpdateFilePath) {
			alert('먼저 업데이트 파일을 다운로드해주세요.');
			return;
		}
		this.elements.installAppUpdateBtn.disabled = true;
		this.elements.installAppUpdateBtn.textContent = '적용 중...';

		try {
			const res = await window.bridge.installAppUpdate(
				this.downloadedUpdateFilePath,
			);
			if (!res.success) {
				this.logView.addLog(
					`[업데이트] ${res.error || '설치 준비 실패'}`,
					res.fallbackOpened ? 'info' : 'error',
				);
				if (res.error) {
					alert(res.error);
				}
				this.elements.installAppUpdateBtn.disabled = false;
				this.elements.installAppUpdateBtn.textContent = '재시작하여 적용';
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			alert(`업데이트 적용 오류: ${msg}`);
			this.elements.installAppUpdateBtn.disabled = false;
			this.elements.installAppUpdateBtn.textContent = '재시작하여 적용';
		}
	}

	private setModelDownloadBusy(busy: boolean) {
		this.elements.installDefaultLocalBtn.disabled = busy;
		this.elements.pullOllamaModelBtn.disabled = busy;
		this.elements.downloadWhisperModelBtn.disabled = busy;
		this.elements.refreshLocalModelsBtn.disabled = busy;
		this.elements.cancelModelDownloadBtn.disabled = !busy;
		this.elements.modelDownloadProgressContainer.style.display = busy
			? 'block'
			: 'none';
		if (!busy) {
			this.elements.tabSummaryBtn.textContent = 'AI 강의 요약';
		}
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
		if (progress.kind === 'default-bundle' || progress.kind === 'embedded-llm') {
			this.elements.tabSummaryBtn.textContent = `AI 강의 요약 · 설치 ${clamped}%`;
		}
	}

	private updateLocalStatusBanner() {
		const box = this.elements.localDefaultStatusBox;
		const textEl = this.elements.localDefaultStatusText;
		const btn = this.elements.installDefaultLocalBtn;
		const backend =
			(this.elements.localBackendMode.value as LocalBackendMode) || 'embedded';

		if (backend === 'external') {
			box.className = 'local-status-banner ready';
			textEl.textContent = '외부 로컬 서버 모드 (Ollama · LM Studio 연동)';
			btn.style.display = 'none';
			return;
		}

		const status = this.localRuntimeStatus;
		if (!status) {
			box.className = 'local-status-banner pending';
			textEl.textContent = '기본 로컬 모델 상태 확인 중...';
			btn.style.display = 'inline-flex';
			btn.textContent = '기본 모델 설치';
			return;
		}

		if (this.isDefaultInstallActive) {
			box.className = 'local-status-banner installing';
			textEl.textContent = '기본 로컬 모델(Qwen2.5 1.5B + Whisper base) 자동 설치 중...';
			btn.style.display = 'none';
			return;
		}

		const selectedModel = this.elements.summaryModel.value as EmbeddedLlmModelId;
		const isSelectedInstalled = status.installedLlmIds.includes(selectedModel);
		const hasWhisper = status.installedWhisperPresets.length > 0;

		if (isSelectedInstalled && hasWhisper) {
			const selectedOpt = EMBEDDED_LOCAL_MODELS.find(
				(m) => m.value === selectedModel,
			);
			const shortName = selectedOpt
				? selectedOpt.label.split(' (')[0]
				: selectedModel;
			box.className = 'local-status-banner ready';
			textEl.textContent = `로컬 모델 준비 완료 (${shortName} + Whisper)`;
			btn.style.display = 'none';
			return;
		}

		if (selectedModel !== 'qwen2.5-1.5b') {
			box.className = 'local-status-banner pending';
			textEl.textContent = `선택한 모델(${selectedModel}) 다운로드가 필요합니다.`;
			btn.style.display = 'inline-flex';
			btn.textContent = '선택 모델 받기';
			return;
		}

		box.className = 'local-status-banner pending';
		textEl.textContent =
			'기본 로컬 모델 설치 필요 (Qwen2.5 1.5B + Whisper base · 약 1.2GB)';
		btn.style.display = 'inline-flex';
		btn.textContent = '기본 모델 설치';
	}

	private async refreshLocalRuntimeStatus() {
		try {
			this.localRuntimeStatus = await window.bridge.getLocalRuntimeStatus();
			if (this.elements.summaryProvider.value === 'local') {
				const backend =
					(this.elements.localBackendMode.value as LocalBackendMode) || 'embedded';
				this.populateSummaryModels(
					'local',
					this.elements.summaryModel.value,
					[],
					backend,
				);
			}
			this.updateLocalStatusBanner();
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			this.logView.addLog(`[로컬 런타임] 상태 확인 실패: ${msg}`, 'error');
		}
	}

	private async checkAndAutoInstallDefaultLocalModels() {
		await this.refreshLocalRuntimeStatus();
		if (
			this.localRuntimeStatus &&
			!this.localRuntimeStatus.defaultReady &&
			localStorage.getItem('local-auto-install-dismissed') !== 'true'
		) {
			await this.runDefaultLocalModelInstall(true);
		}
	}

	private async runDefaultLocalModelInstall(isAuto: boolean) {
		if (this.isDefaultInstallActive) return;
		this.isDefaultInstallActive = true;
		this.setModelDownloadBusy(true);
		this.updateLocalStatusBanner();
		this.updateModelDownloadProgress({
			kind: 'default-bundle',
			modelName: 'qwen2.5-1.5b',
			status: '기본 로컬 모델(Qwen2.5 1.5B + Whisper base) 설치 준비 중...',
			progress: 0,
		});

		try {
			this.logView.addLog(
				isAuto
					? '[로컬 모델] 첫 실행 기본 모델(Qwen2.5 1.5B + Whisper base) 자동 설치 시작'
					: '[로컬 모델] 기본 모델(Qwen2.5 1.5B + Whisper base) 설치 시작',
				'info',
			);
			const res = await window.bridge.ensureDefaultLocalModels();
			if (!res.success) {
				this.logView.addLog(
					`[로컬 모델] 기본 모델 설치 중단/실패: ${res.error || '알 수 없는 오류'}`,
					'error',
				);
				if (!isAuto) {
					alert(res.error || '기본 로컬 모델 설치에 실패했습니다.');
				}
				return;
			}
			localStorage.removeItem('local-auto-install-dismissed');
			this.logView.addLog(
				'[로컬 모델] 기본 로컬 모델(Qwen2.5 1.5B + Whisper base) 설치 완료',
				'info',
			);
		} finally {
			this.isDefaultInstallActive = false;
			this.setModelDownloadBusy(false);
			this.elements.modelDownloadProgressContainer.style.display = 'none';
			await this.refreshLocalRuntimeStatus();
		}
	}

	private async runEmbeddedLlmInstall(modelId: EmbeddedLlmModelId) {
		this.setModelDownloadBusy(true);
		this.updateModelDownloadProgress({
			kind: 'embedded-llm',
			modelName: modelId,
			status: `내장 모델 다운로드 준비 중: ${modelId}`,
			progress: 0,
		});

		try {
			this.logView.addLog(`[로컬 모델] 내장 모델 다운로드 시작: ${modelId}`, 'info');
			const res = await window.bridge.downloadEmbeddedLlm(modelId);
			if (!res.success) {
				this.logView.addLog(`[로컬 모델] ${res.error || '실패'}`, 'error');
				alert(res.error || '모델 다운로드에 실패했습니다.');
				return;
			}
			this.logView.addLog(`[로컬 모델] 다운로드 완료: ${res.modelName}`, 'info');
		} finally {
			this.setModelDownloadBusy(false);
			this.elements.modelDownloadProgressContainer.style.display = 'none';
			await this.refreshLocalRuntimeStatus();
		}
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
			provider === 'local' &&
			localConfig.localBackend === 'external' &&
			localConfig.localCustomModel.trim()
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
				this.switchTab('summary');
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
