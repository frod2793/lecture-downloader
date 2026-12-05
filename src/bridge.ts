import { BrowserWindow, IpcMain, app, dialog, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
	downloadVideos,
	getClassContents,
	getOnlineClassList,
	getLectureList,
} from './browser';
import {
	GoogleOAuthConfigDTO,
	SummaryRequestOptions,
	WhisperModelPreset,
} from './models/SummaryDTO';
import {
	getGoogleOAuthStatus,
	logoutGoogleOAuth,
	parseGoogleClientSecretFile,
	startGoogleOAuthLogin,
} from './googleOAuth';
import {
	downloadWhisperModel,
	listDownloadedFiles,
	listLocalModels,
	pullOllamaModel,
	summarizeLectures,
} from './summarizer';

export default class BridgeHandler
{
    private static activeWindow: BrowserWindow | null = null;
    private static abortController: AbortController | null = null;
    private static summaryAbortController: AbortController | null = null;
    private static modelDownloadAbortController: AbortController | null = null;
    private static isHandlersRegistered = false;

    /**
     * BridgeHandler 초기화 (창이 생성될 때마다 호출)
     */
    public static setWindow(window: BrowserWindow)
    {
        this.activeWindow = window;
    }

    /**
     * IPC 핸들러 등록 (앱 생명주기 동안 단 한 번만 호출됨)
     */
    public static registerIpcHandlers(ipcMain: IpcMain)
    {
        if (this.isHandlersRegistered)
        {
            return;
        }

        // 방어적 프로그래밍: 이미 존재하는 핸들러를 제거하여 충돌 방지
        const channels = [
            'get-online-class-list',
            'get-class-contents',
            'get-lecture-list',
            'select-download-dir',
            'download-videos',
            'cancel-download',
            'select-lecture-files',
            'list-downloaded-files',
            'summarize-lectures',
            'cancel-summary',
            'read-summary-file',
            'open-path',
            'list-local-models',
            'select-whisper-model',
            'pull-ollama-model',
            'download-whisper-model',
            'cancel-model-download',
            'open-external',
            'google-oauth-status',
            'google-oauth-login',
            'google-oauth-logout',
            'select-google-client-json',
        ];
        
        for (const channel of channels)
        {
            ipcMain.removeHandler(channel);
        }

        ipcMain.handle(
            'get-online-class-list',
            (_, id: string, pw: string) => getOnlineClassList(id, pw),
        );

        ipcMain.handle(
            'get-class-contents',
            (_, id: string, pw: string, subjectName: string) =>
                getClassContents(id, pw, subjectName),
        );

        ipcMain.handle(
            'get-lecture-list',
            (_, id: string, pw: string, subjectName: string) =>
            {
                console.log(`[Bridge] Invoking getLectureList for: ${subjectName}`);
                return getLectureList(id, pw, subjectName);
            }
        );

        ipcMain.handle('select-download-dir', async () =>
        {
            if (this.activeWindow == null)
            {
                return null;
            }

            const result = await dialog.showOpenDialog(this.activeWindow, {
                properties: ['openDirectory'],
            });

            if (result.canceled)
            {
                return null;
            }
            else
            {
                return result.filePaths[0];
            }
        });

        ipcMain.handle(
            'download-videos',
            async (_, videoInfos: any[], downloadDir: string, options?: { shouldConvert?: boolean; id?: string; pw?: string; subjectName?: string }) =>
            {
                this.abortController = new AbortController();
                try
                {
                    return await downloadVideos(
                        videoInfos,
                        downloadDir,
                        (status, progress, individual) =>
                        {
                            if (this.activeWindow != null)
                            {
                                this.activeWindow.webContents.send(
                                    'download-progress',
                                    status,
                                    progress,
                                    individual
                                );
                            }
                        },
                        this.abortController.signal,
                        options
                    );
                }
                catch (error)
                {
                    if (this.abortController?.signal.aborted)
                    {
                        console.log('Download cancelled');
                        return [];
                    }
                    else
                    {
                        throw error;
                    }
                }
                finally
                {
                    this.abortController = null;
                }
            },
        );

        ipcMain.handle('cancel-download', () =>
        {
            if (this.abortController)
            {
                this.abortController.abort();
            }
        });

        ipcMain.handle('select-lecture-files', async () =>
        {
            if (this.activeWindow == null)
            {
                return [];
            }

            const result = await dialog.showOpenDialog(this.activeWindow, {
                properties: ['openFile', 'multiSelections'],
                filters: [
                    {
                        name: '강의 미디어 및 자막 파일',
                        extensions: ['mp4', 'mp3', 'm4a', 'wav', 'txt', 'srt', 'vtt'],
                    },
                ],
            });

            if (result.canceled)
            {
                return [];
            }
            return result.filePaths;
        });

        ipcMain.handle('list-downloaded-files', (_, baseDir: string) =>
        {
            return listDownloadedFiles(baseDir);
        });

        ipcMain.handle(
            'summarize-lectures',
            async (_, filePaths: string[], options: SummaryRequestOptions) =>
            {
                this.summaryAbortController = new AbortController();
                try
                {
                    const whisperModelsDir = path.join(app.getPath('userData'), 'whisper-models');
                    const googleOAuthStorePath = path.join(app.getPath('userData'), 'google-oauth.json');
                    const mergedOptions: SummaryRequestOptions = {
                        ...options,
                        extraWhisperDirs: [whisperModelsDir],
                        googleOAuthStorePath,
                    };
                    return await summarizeLectures(
                        filePaths,
                        mergedOptions,
                        (progress) =>
                        {
                            if (this.activeWindow != null)
                            {
                                this.activeWindow.webContents.send(
                                    'summary-progress',
                                    progress
                                );
                            }
                        },
                        this.summaryAbortController.signal
                    );
                }
                finally
                {
                    this.summaryAbortController = null;
                }
            }
        );

        ipcMain.handle('cancel-summary', () =>
        {
            if (this.summaryAbortController)
            {
                this.summaryAbortController.abort();
            }
        });

        ipcMain.handle('read-summary-file', (_, filePath: string) =>
        {
            if (!filePath || path.extname(filePath).toLowerCase() !== '.md')
            {
                throw new Error('유효한 Markdown(.md) 요약 파일이 아닙니다.');
            }
            if (!fs.existsSync(filePath))
            {
                throw new Error('요약 파일을 찾을 수 없습니다.');
            }
            return fs.readFileSync(filePath, 'utf-8');
        });

        ipcMain.handle('open-path', async (_, targetPath: string) =>
        {
            if (!targetPath)
            {
                return '경로가 비어 있습니다.';
            }
            return shell.openPath(targetPath);
        });

        ipcMain.handle('list-local-models', (_, baseUrl: string) =>
        {
            return listLocalModels(baseUrl);
        });

        ipcMain.handle('select-whisper-model', async () =>
        {
            if (this.activeWindow == null)
            {
                return null;
            }

            const result = await dialog.showOpenDialog(this.activeWindow, {
                properties: ['openFile'],
                filters: [
                    {
                        name: 'Whisper GGML 모델',
                        extensions: ['bin'],
                    },
                ],
            });

            if (result.canceled || result.filePaths.length === 0)
            {
                return null;
            }
            return result.filePaths[0];
        });

        ipcMain.handle(
            'pull-ollama-model',
            async (_, baseUrl: string, modelName: string) =>
            {
                this.modelDownloadAbortController = new AbortController();
                try
                {
                    return await pullOllamaModel(
                        baseUrl,
                        modelName,
                        (progress) =>
                        {
                            if (this.activeWindow != null)
                            {
                                this.activeWindow.webContents.send(
                                    'model-download-progress',
                                    progress
                                );
                            }
                        },
                        this.modelDownloadAbortController.signal
                    );
                }
                finally
                {
                    this.modelDownloadAbortController = null;
                }
            }
        );

        ipcMain.handle(
            'download-whisper-model',
            async (_, preset: WhisperModelPreset) =>
            {
                this.modelDownloadAbortController = new AbortController();
                try
                {
                    const targetDir = path.join(app.getPath('userData'), 'whisper-models');
                    return await downloadWhisperModel(
                        preset,
                        targetDir,
                        (progress) =>
                        {
                            if (this.activeWindow != null)
                            {
                                this.activeWindow.webContents.send(
                                    'model-download-progress',
                                    progress
                                );
                            }
                        },
                        this.modelDownloadAbortController.signal
                    );
                }
                finally
                {
                    this.modelDownloadAbortController = null;
                }
            }
        );

        ipcMain.handle('cancel-model-download', () =>
        {
            if (this.modelDownloadAbortController)
            {
                this.modelDownloadAbortController.abort();
            }
        });

        ipcMain.handle('open-external', async (_, url: string) =>
        {
            if (!url || !url.startsWith('https://'))
            {
                return;
            }
            await shell.openExternal(url);
        });

        ipcMain.handle('google-oauth-status', () =>
        {
            const storePath = path.join(app.getPath('userData'), 'google-oauth.json');
            return getGoogleOAuthStatus(storePath);
        });

        ipcMain.handle('google-oauth-login', (_, config: GoogleOAuthConfigDTO) =>
        {
            const storePath = path.join(app.getPath('userData'), 'google-oauth.json');
            return startGoogleOAuthLogin(config, storePath);
        });

        ipcMain.handle('google-oauth-logout', () =>
        {
            const storePath = path.join(app.getPath('userData'), 'google-oauth.json');
            return logoutGoogleOAuth(storePath);
        });

        ipcMain.handle('select-google-client-json', async () =>
        {
            if (this.activeWindow == null)
            {
                return null;
            }
            const result = await dialog.showOpenDialog(this.activeWindow, {
                properties: ['openFile'],
                filters: [
                    {
                        name: 'Google OAuth Client JSON',
                        extensions: ['json'],
                    },
                ],
            });
            if (result.canceled || result.filePaths.length === 0)
            {
                return null;
            }
            return parseGoogleClientSecretFile(result.filePaths[0]);
        });

        this.isHandlersRegistered = true;
        console.log('[BridgeHandler] IPC Handlers registered successfully.');
    }
}
