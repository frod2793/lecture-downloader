import { BrowserWindow, IpcMain, dialog } from 'electron';
import {
	downloadVideos,
	getClassContents,
	getOnlineClassList,
    getLectureList,
} from './browser';


export default class BridgeHandler
{
    private static activeWindow: BrowserWindow | null = null;
    private static abortController: AbortController | null = null;
    private static isDownloading = false;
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
            'cancel-download'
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
                if (this.isDownloading)
                {
                    throw new Error('이미 다운로드 작업이 진행 중입니다.');
                }

                this.isDownloading = true;
                this.abortController = new AbortController();
                try
                {
                    return await downloadVideos(
                        videoInfos,
                        downloadDir,
                        (status, progress, individual) =>
                        {
                            if (this.activeWindow != null && !this.activeWindow.isDestroyed())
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
                    }
                    throw error;
                }
                finally
                {
                    this.isDownloading = false;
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


        this.isHandlersRegistered = true;
        console.log('[BridgeHandler] IPC Handlers registered successfully.');
    }
}


