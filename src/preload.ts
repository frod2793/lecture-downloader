// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer } from 'electron';
import {
	EmbeddedLlmModelId,
	ModelDownloadProgressDTO,
	SummaryProgressDTO,
	SummaryRequestOptions,
	WhisperModelPreset,
} from './models/SummaryDTO';
import { AppUpdateProgressDTO } from './models/UpdateDTO';

contextBridge.exposeInMainWorld('bridge', {
	getOnlineClassList: (id: string, pw: string) =>
		ipcRenderer.invoke('get-online-class-list', id, pw),
	getClassContents: (id: string, pw: string, subjectName: string) =>
		ipcRenderer.invoke('get-class-contents', id, pw, subjectName),
	getLectureList: (id: string, pw: string, subjectName: string) =>
		ipcRenderer.invoke('get-lecture-list', id, pw, subjectName),
	selectDownloadDir: () => ipcRenderer.invoke('select-download-dir'),
	downloadVideos: (videoInfos: any[], downloadDir: string, options?: any) =>
		ipcRenderer.invoke('download-videos', videoInfos, downloadDir, options),
	onDownloadProgress: (
		callback: (status: string, progress: number, individual?: any) => void,
	) =>
	{
		const listener = (_event: any, status: string, progress: number, individual?: any) =>
			callback(status, progress, individual);
		ipcRenderer.on('download-progress', listener);
		return () => ipcRenderer.removeListener('download-progress', listener);
	},
	cancelDownload: () => ipcRenderer.invoke('cancel-download'),
	selectLectureFiles: () => ipcRenderer.invoke('select-lecture-files'),
	listDownloadedFiles: (baseDir: string) =>
		ipcRenderer.invoke('list-downloaded-files', baseDir),
	summarizeLectures: (filePaths: string[], options: SummaryRequestOptions) =>
		ipcRenderer.invoke('summarize-lectures', filePaths, options),
	onSummaryProgress: (callback: (progress: SummaryProgressDTO) => void) =>
	{
		const listener = (_event: any, progress: SummaryProgressDTO) =>
			callback(progress);
		ipcRenderer.on('summary-progress', listener);
		return () => ipcRenderer.removeListener('summary-progress', listener);
	},
	cancelSummary: () => ipcRenderer.invoke('cancel-summary'),
	readSummaryFile: (filePath: string) =>
		ipcRenderer.invoke('read-summary-file', filePath),
	openPath: (targetPath: string) => ipcRenderer.invoke('open-path', targetPath),
	listLocalModels: (baseUrl: string) =>
		ipcRenderer.invoke('list-local-models', baseUrl),
	listGeminiModels: (apiKey: string) =>
		ipcRenderer.invoke('list-gemini-models', apiKey),
	getLocalRuntimeStatus: () =>
		ipcRenderer.invoke('get-local-runtime-status'),
	ensureDefaultLocalModels: () =>
		ipcRenderer.invoke('ensure-default-local-models'),
	downloadEmbeddedLlm: (modelId: EmbeddedLlmModelId) =>
		ipcRenderer.invoke('download-embedded-llm', modelId),
	selectWhisperModel: () => ipcRenderer.invoke('select-whisper-model'),
	pullOllamaModel: (baseUrl: string, modelName: string) =>
		ipcRenderer.invoke('pull-ollama-model', baseUrl, modelName),
	downloadWhisperModel: (preset: WhisperModelPreset) =>
		ipcRenderer.invoke('download-whisper-model', preset),
	onModelDownloadProgress: (
		callback: (progress: ModelDownloadProgressDTO) => void,
	) =>
	{
		const listener = (_event: any, progress: ModelDownloadProgressDTO) =>
			callback(progress);
		ipcRenderer.on('model-download-progress', listener);
		return () => ipcRenderer.removeListener('model-download-progress', listener);
	},
	cancelModelDownload: () => ipcRenderer.invoke('cancel-model-download'),
	openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
	getAppVersion: () => ipcRenderer.invoke('get-app-version'),
	checkAppUpdate: () => ipcRenderer.invoke('check-app-update'),
	downloadAppUpdate: (assetUrl: string, assetName: string) =>
		ipcRenderer.invoke('download-app-update', assetUrl, assetName),
	cancelAppUpdate: () => ipcRenderer.invoke('cancel-app-update'),
	installAppUpdate: (filePath?: string) =>
		ipcRenderer.invoke('install-app-update', filePath),
	onAppUpdateProgress: (
		callback: (progress: AppUpdateProgressDTO) => void,
	) =>
	{
		const listener = (_event: any, progress: AppUpdateProgressDTO) =>
			callback(progress);
		ipcRenderer.on('app-update-progress', listener);
		return () => ipcRenderer.removeListener('app-update-progress', listener);
	},
});
