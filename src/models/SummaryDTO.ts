export type SummaryProvider = 'gemini' | 'openai' | 'local';

export type LocalSttMode =
	| 'auto'
	| 'whisper-cli'
	| 'whisper-server'
	| 'openai-whisper';

export type WhisperModelPreset = 'tiny' | 'base' | 'small' | 'medium';

export interface ModelDownloadProgressDTO {
	kind: 'ollama' | 'whisper';
	modelName: string;
	status: string;
	progress: number;
	downloadedMB?: number;
	totalMB?: number;
}

export interface ModelDownloadResultDTO {
	success: boolean;
	kind: 'ollama' | 'whisper';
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
	localBaseUrl?: string;
	localSttMode?: LocalSttMode;
	localWhisperModelPath?: string;
	localSttUrl?: string;
	extraWhisperDirs?: string[];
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
