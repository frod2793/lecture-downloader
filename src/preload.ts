// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer } from 'electron';
import type { DownloadResultDTO } from './models/DownloadResultDTO';

contextBridge.exposeInMainWorld('bridge', {
	getOnlineClassList: (id: string, pw: string) =>
		ipcRenderer.invoke('get-online-class-list', id, pw),
	getClassContents: (id: string, pw: string, subjectName: string) =>
		ipcRenderer.invoke('get-class-contents', id, pw, subjectName),
	getLectureList: (id: string, pw: string, subjectName: string) =>
		ipcRenderer.invoke('get-lecture-list', id, pw, subjectName),
	selectDownloadDir: () => ipcRenderer.invoke('select-download-dir'),
	downloadVideos: (videoInfos: any[], downloadDir: string, options?: any): Promise<DownloadResultDTO> =>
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
});
