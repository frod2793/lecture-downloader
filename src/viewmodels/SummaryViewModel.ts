import {
	LocalBackendMode,
	LocalSttMode,
	SummaryProvider,
	SummaryResultDTO,
	SummaryTargetFileDTO,
} from '../models/SummaryDTO';

export interface SummaryModelOption {
	value: string;
	label: string;
}

export const EMBEDDED_LOCAL_MODELS: SummaryModelOption[] = [
	{ value: 'qwen2.5-1.5b', label: 'Qwen2.5 1.5B (~1.0GB · 기본 권장)' },
	{ value: 'gemma-3-1b', label: 'Gemma 3 1B (~769MB · 초경량)' },
	{ value: 'qwen2.5-3b', label: 'Qwen2.5 3B (~2.0GB · 균형)' },
	{ value: 'gemma-3-4b', label: 'Gemma 3 4B (~2.4GB · 고품질)' },
	{ value: 'gemma-3-12b', label: 'Gemma 3 12B (~6.8GB · 최고품질)' },
];

export const EXTERNAL_LOCAL_MODELS: SummaryModelOption[] = [
	{ value: 'gemma3:4b', label: 'gemma3:4b (Gemma 3 · 권장)' },
	{ value: 'gemma3:12b', label: 'gemma3:12b (Gemma 3 고품질)' },
	{ value: 'gemma2:9b', label: 'gemma2:9b (Gemma 2)' },
	{ value: 'qwen2.5:7b', label: 'qwen2.5:7b (한국어 우수)' },
	{ value: 'llama3.1:8b', label: 'llama3.1:8b' },
];

export const SUMMARY_MODELS: Record<SummaryProvider, SummaryModelOption[]> = {
	gemini: [
		{ value: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (권장 · 신규 키)' },
		{ value: 'gemini-3.5-flash', label: 'gemini-3.5-flash (최신 Flash)' },
		{ value: 'gemini-3.8-flash', label: 'gemini-3.8-flash (고성능 Flash)' },
		{ value: 'gemini-3.5-pro', label: 'gemini-3.5-pro (고품질)' },
		{ value: 'gemini-2.5-flash', label: 'gemini-2.5-flash (구형 · 기존 키)' },
		{ value: 'gemini-2.5-pro', label: 'gemini-2.5-pro (구형 · 기존 키)' },
	],
	openai: [
		{ value: 'gpt-4o-mini', label: 'whisper-1 + gpt-4o-mini (권장)' },
		{ value: 'gpt-4o', label: 'whisper-1 + gpt-4o (고품질)' },
	],
	local: EMBEDDED_LOCAL_MODELS,
};

export interface LocalSummaryConfig {
	localBackend: LocalBackendMode;
	localBaseUrl: string;
	localCustomModel: string;
	localSttMode: LocalSttMode;
	localWhisperModelPath: string;
	localSttUrl: string;
}

export class SummaryViewModel {
	private static readonly STORAGE_KEYS = {
		PROVIDER: 'summary-provider',
		MODEL_GEMINI: 'summary-model-gemini',
		MODEL_OPENAI: 'summary-model-openai',
		MODEL_LOCAL: 'summary-model-local',
		MODEL_LOCAL_EXTERNAL: 'summary-model-local-external',
		SAVE_KEY: 'summary-save-api-key',
		KEY_GEMINI: 'summary-api-key-gemini',
		KEY_OPENAI: 'summary-api-key-openai',
		LOCAL_BACKEND: 'summary-local-backend',
		LOCAL_URL: 'summary-local-base-url',
		LOCAL_CUSTOM_MODEL: 'summary-local-custom-model',
		LOCAL_STT_MODE: 'summary-local-stt-mode',
		LOCAL_WHISPER_MODEL: 'summary-local-whisper-model',
		LOCAL_STT_URL: 'summary-local-stt-url',
	};

	private m_files: SummaryTargetFileDTO[] = [];
	private m_selectedPaths = new Set<string>();
	private m_results: SummaryResultDTO[] = [];
	private m_isSummarizing = false;

	public get files(): SummaryTargetFileDTO[] {
		return this.m_files;
	}

	public get results(): SummaryResultDTO[] {
		return this.m_results;
	}

	public get isSummarizing(): boolean {
		return this.m_isSummarizing;
	}

	public loadSettings(): {
		provider: SummaryProvider;
		model: string;
		apiKey: string;
		saveApiKey: boolean;
		local: LocalSummaryConfig;
	} {
		const rawProvider = localStorage.getItem(
			SummaryViewModel.STORAGE_KEYS.PROVIDER,
		);
		const provider: SummaryProvider =
			rawProvider === 'gemini'
				? 'gemini'
				: rawProvider === 'openai'
					? 'openai'
					: 'local';
		const rawBackend = localStorage.getItem(
			SummaryViewModel.STORAGE_KEYS.LOCAL_BACKEND,
		);
		const localBackend: LocalBackendMode =
			rawBackend === 'external' ? 'external' : 'embedded';
		const saveApiKey =
			localStorage.getItem(SummaryViewModel.STORAGE_KEYS.SAVE_KEY) === 'true';
		const model = this.getSavedModel(provider, localBackend);
		const keyProvider = provider === 'gemini' ? 'gemini' : 'openai';
		const apiKey =
			(provider === 'gemini' || provider === 'openai' || provider === 'local') &&
			saveApiKey
				? this.getSavedApiKey(keyProvider)
				: '';

		const rawSttMode = localStorage.getItem(
			SummaryViewModel.STORAGE_KEYS.LOCAL_STT_MODE,
		);
		const localSttMode: LocalSttMode =
			rawSttMode === 'whisper-cli' ||
			rawSttMode === 'whisper-server' ||
			rawSttMode === 'openai-whisper'
				? rawSttMode
				: 'auto';

		return {
			provider,
			model,
			apiKey,
			saveApiKey,
			local: {
				localBackend,
				localBaseUrl:
					localStorage.getItem(SummaryViewModel.STORAGE_KEYS.LOCAL_URL) ||
					'http://localhost:11434',
				localCustomModel:
					localStorage.getItem(
						SummaryViewModel.STORAGE_KEYS.LOCAL_CUSTOM_MODEL,
					) || '',
				localSttMode,
				localWhisperModelPath:
					localStorage.getItem(
						SummaryViewModel.STORAGE_KEYS.LOCAL_WHISPER_MODEL,
					) || '',
				localSttUrl:
					localStorage.getItem(SummaryViewModel.STORAGE_KEYS.LOCAL_STT_URL) ||
					'http://localhost:8000/v1/audio/transcriptions',
			},
		};
	}

	public getSavedModel(
		provider: SummaryProvider,
		localBackend: LocalBackendMode = 'embedded',
	): string {
		if (provider === 'local') {
			if (localBackend === 'external') {
				return (
					localStorage.getItem(
						SummaryViewModel.STORAGE_KEYS.MODEL_LOCAL_EXTERNAL,
					) || EXTERNAL_LOCAL_MODELS[0].value
				);
			}
			const saved = localStorage.getItem(
				SummaryViewModel.STORAGE_KEYS.MODEL_LOCAL,
			);
			const valid = EMBEDDED_LOCAL_MODELS.some((m) => m.value === saved);
			return valid && saved ? saved : EMBEDDED_LOCAL_MODELS[0].value;
		}
		if (provider === 'gemini') {
			const saved = localStorage.getItem(
				SummaryViewModel.STORAGE_KEYS.MODEL_GEMINI,
			);
			if (!saved || saved === 'gemini-2.5-flash' || saved === 'gemini-2.5-pro') {
				return SUMMARY_MODELS.gemini[0].value;
			}
			return saved;
		}
		return (
			localStorage.getItem(SummaryViewModel.STORAGE_KEYS.MODEL_OPENAI) ||
			SUMMARY_MODELS.openai[0].value
		);
	}

	public getSavedApiKey(provider: 'gemini' | 'openai'): string {
		const key =
			provider === 'gemini'
				? SummaryViewModel.STORAGE_KEYS.KEY_GEMINI
				: SummaryViewModel.STORAGE_KEYS.KEY_OPENAI;
		const encoded = localStorage.getItem(key) || '';
		if (!encoded) return '';
		try {
			return window.atob(encoded);
		} catch {
			return '';
		}
	}

	public saveSettings(
		provider: SummaryProvider,
		model: string,
		apiKey: string,
		saveApiKey: boolean,
		local?: LocalSummaryConfig,
	): void {
		localStorage.setItem(SummaryViewModel.STORAGE_KEYS.PROVIDER, provider);
		const modelKey =
			provider === 'gemini'
				? SummaryViewModel.STORAGE_KEYS.MODEL_GEMINI
				: provider === 'openai'
					? SummaryViewModel.STORAGE_KEYS.MODEL_OPENAI
					: local?.localBackend === 'external'
						? SummaryViewModel.STORAGE_KEYS.MODEL_LOCAL_EXTERNAL
						: SummaryViewModel.STORAGE_KEYS.MODEL_LOCAL;
		localStorage.setItem(modelKey, model);
		localStorage.setItem(
			SummaryViewModel.STORAGE_KEYS.SAVE_KEY,
			saveApiKey ? 'true' : 'false',
		);

		if (local) {
			localStorage.setItem(
				SummaryViewModel.STORAGE_KEYS.LOCAL_BACKEND,
				local.localBackend,
			);
			localStorage.setItem(
				SummaryViewModel.STORAGE_KEYS.LOCAL_URL,
				local.localBaseUrl.trim() || 'http://localhost:11434',
			);
			localStorage.setItem(
				SummaryViewModel.STORAGE_KEYS.LOCAL_CUSTOM_MODEL,
				local.localCustomModel.trim(),
			);
			localStorage.setItem(
				SummaryViewModel.STORAGE_KEYS.LOCAL_STT_MODE,
				local.localSttMode,
			);
			localStorage.setItem(
				SummaryViewModel.STORAGE_KEYS.LOCAL_WHISPER_MODEL,
				local.localWhisperModelPath.trim(),
			);
			localStorage.setItem(
				SummaryViewModel.STORAGE_KEYS.LOCAL_STT_URL,
				local.localSttUrl.trim() ||
					'http://localhost:8000/v1/audio/transcriptions',
			);
		}

		const keyTarget: 'gemini' | 'openai' =
			provider === 'gemini' ? 'gemini' : 'openai';
		const keyStorage =
			keyTarget === 'gemini'
				? SummaryViewModel.STORAGE_KEYS.KEY_GEMINI
				: SummaryViewModel.STORAGE_KEYS.KEY_OPENAI;

		if (saveApiKey && apiKey.trim()) {
			localStorage.setItem(keyStorage, window.btoa(apiKey.trim()));
		} else if (!saveApiKey) {
			localStorage.removeItem(SummaryViewModel.STORAGE_KEYS.KEY_GEMINI);
			localStorage.removeItem(SummaryViewModel.STORAGE_KEYS.KEY_OPENAI);
		}
	}

	public setFiles(files: SummaryTargetFileDTO[]): void {
		this.m_files = files;
		this.m_selectedPaths = new Set(files.map((f) => f.filePath));
	}

	public addFilePaths(paths: string[]): void {
		const existing = new Map(this.m_files.map((f) => [f.filePath, f]));
		for (const filePath of paths) {
			if (existing.has(filePath)) {
				this.m_selectedPaths.add(filePath);
				continue;
			}
			const parts = filePath.split(/[/\\]/);
			const fileName = parts[parts.length - 1] || filePath;
			const item: SummaryTargetFileDTO = {
				filePath,
				fileName,
				sizeMB: 0,
				hasSummary: false,
			};
			existing.set(filePath, item);
			this.m_selectedPaths.add(filePath);
		}
		this.m_files = Array.from(existing.values());
	}

	public toggleFile(filePath: string): void {
		if (this.m_selectedPaths.has(filePath)) {
			this.m_selectedPaths.delete(filePath);
		} else {
			this.m_selectedPaths.add(filePath);
		}
	}

	public isSelected(filePath: string): boolean {
		return this.m_selectedPaths.has(filePath);
	}

	public getSelectedFilePaths(): string[] {
		return this.m_files
			.filter((f) => this.m_selectedPaths.has(f.filePath))
			.map((f) => f.filePath);
	}

	public setResults(results: SummaryResultDTO[]): void {
		this.m_results = results;
	}

	public validate(
		provider: SummaryProvider,
		apiKey: string,
		filePaths: string[],
		model: string,
		local?: LocalSummaryConfig,
	): string | null {
		if (filePaths.length === 0) {
			return '요약할 강의 파일(MP4/MP3/TXT/SRT/VTT)을 1개 이상 선택해주세요.';
		}
		if (provider === 'local') {
			const backend = local?.localBackend || 'embedded';
			if (backend === 'external' && !local?.localBaseUrl.trim()) {
				return '로컬 LLM 서버 URL(예: http://localhost:11434)을 입력해주세요.';
			}
			if (!model.trim()) {
				return '사용할 로컬 모델명을 선택하거나 입력해주세요.';
			}
			if (local?.localSttMode === 'openai-whisper' && !apiKey.trim()) {
				return 'OpenAI Whisper 하이브리드 모드에는 OpenAI API 키가 필요합니다.';
			}
			return null;
		}
		if (!apiKey.trim()) {
			return '요약을 위해 API 키를 입력해주세요.';
		}
		return null;
	}

	public async summarize(
		filePaths: string[],
		provider: SummaryProvider,
		apiKey: string,
		model: string,
		outputDir?: string,
		local?: LocalSummaryConfig,
	): Promise<SummaryResultDTO[]> {
		this.m_isSummarizing = true;
		try {
			const results = await window.bridge.summarizeLectures(filePaths, {
				provider,
				apiKey: apiKey.trim(),
				model: model.trim(),
				outputDir,
				localBackend: local?.localBackend || 'embedded',
				localBaseUrl: local?.localBaseUrl,
				localSttMode: local?.localSttMode,
				localWhisperModelPath: local?.localWhisperModelPath,
				localSttUrl: local?.localSttUrl,
			});
			this.m_results = results;
			return results;
		} finally {
			this.m_isSummarizing = false;
		}
	}

	public async cancel(): Promise<void> {
		await window.bridge.cancelSummary();
	}
}
