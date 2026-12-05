export type SummaryProvider = 'gemini' | 'openai' | 'local';

export type LocalSttMode =
	| 'auto'
	| 'whisper-cli'
	| 'whisper-server'
	| 'openai-whisper';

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
