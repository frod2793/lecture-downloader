export type SummaryProvider = 'gemini' | 'openai' | 'local';

export type LocalBackendMode = 'embedded' | 'external';

export type EmbeddedLlmModelId =
	| 'qwen2.5-1.5b'
	| 'gemma-3-1b'
	| 'qwen2.5-3b'
	| 'gemma-3-4b'
	| 'gemma-3-12b';

export interface EmbeddedLlmPresetInfo {
	id: EmbeddedLlmModelId;
	label: string;
	fileName: string;
	sizeMB: number;
	isDefault?: boolean;
}

export interface LocalRuntimeStatusDTO {
	hasBundledLlama: boolean;
	hasBundledWhisper: boolean;
	defaultLlmId: EmbeddedLlmModelId;
	defaultWhisperPreset: WhisperModelPreset;
	installedLlmIds: EmbeddedLlmModelId[];
	installedWhisperPresets: WhisperModelPreset[];
	defaultReady: boolean;
	modelsDir: string;
	whisperDir: string;
}

export type LocalSttMode =
	| 'auto'
	| 'whisper-cli'
	| 'whisper-server'
	| 'openai-whisper';

export type WhisperModelPreset = 'tiny' | 'base' | 'small' | 'medium';

export interface ModelDownloadProgressDTO {
	kind: 'embedded-llm' | 'ollama' | 'whisper' | 'default-bundle';
	modelName: string;
	status: string;
	progress: number;
	downloadedMB?: number;
	totalMB?: number;
}

export interface ModelDownloadResultDTO {
	success: boolean;
	kind: 'embedded-llm' | 'ollama' | 'whisper' | 'default-bundle';
	modelName: string;
	filePath?: string;
	error?: string;
}

export interface SummaryTargetFileDTO {
	filePath: string;
	fileName: string;
	sizeMB: number;
	hasSummary: boolean;
	summaryPath?: string;
}

export interface SummaryRequestOptions {
	provider: SummaryProvider;
	apiKey?: string;
	model?: string;
	outputDir?: string;
	localBackend?: LocalBackendMode;
	localBaseUrl?: string;
	localSttMode?: LocalSttMode;
	localWhisperModelPath?: string;
	localSttUrl?: string;
	extraWhisperDirs?: string[];
	bundledBinDir?: string;
	bundledWhisperCliPath?: string;
	userDataDir?: string;
}

export interface LocalModelListDTO {
	models: string[];
	serverType: 'ollama' | 'openai-compat' | 'unknown';
	error?: string;
}

export interface SummaryProgressDTO {
	status: string;
	progress: number;
	currentIndex: number;
	totalCount: number;
	fileName?: string;
}

export interface SummaryResultDTO {
	filePath: string;
	fileName: string;
	summaryPath: string;
	summaryMarkdown: string;
	provider: SummaryProvider;
	model: string;
	success: boolean;
	error?: string;
}
