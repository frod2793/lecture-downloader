export type SummaryProvider = 'gemini' | 'openai' | 'google-oauth' | 'local';

export interface GoogleOAuthConfigDTO {
	clientId: string;
	clientSecret?: string;
	projectId?: string;
}

export interface GoogleOAuthStatusDTO {
	connected: boolean;
	email?: string;
	projectId?: string;
	clientId?: string;
	hasClientSecret?: boolean;
	message: string;
}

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
	googleOAuthStorePath?: string;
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
