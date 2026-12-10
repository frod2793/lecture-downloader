import { app, BrowserWindow, ipcMain } from 'electron';
import started from 'electron-squirrel-startup';
import fs from 'node:fs';
import path from 'node:path';
import ffmpeg from 'fluent-ffmpeg';
import BridgeHandler from './bridge';

// Vite 전역 변수 선언
declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string;
declare const MAIN_WINDOW_VITE_NAME: string;


// ffmpeg 경로 설정
const getBinaryPath = (binaryName: string): string =>
{
    const isPackaged = app.isPackaged;
    const fileName = process.platform === 'win32' ? `${binaryName}.exe` : binaryName;

    if (isPackaged)
    {
        // 패키징된 환경: process.resourcesPath/bin/...
        return path.join(process.resourcesPath, 'bin', fileName);
    }
    else
    {
        // 개발 환경: 프로젝트 루트/bin/...
        return path.join(app.getAppPath(), 'bin', fileName);
    }
};

const ffmpegPath = getBinaryPath('ffmpeg');
const ffprobePath = getBinaryPath('ffprobe');

ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

console.log(`[FFmpeg Path]: ${ffmpegPath}`);
console.log(`[FFprobe Path]: ${ffprobePath}`);

// 앱 아이콘 경로 설정
const getAppIconPath = (): string | undefined =>
{
    const iconPath = app.isPackaged
        ? path.join(process.resourcesPath, 'icon.png')
        : path.join(app.getAppPath(), 'build', 'icon.png');
    return fs.existsSync(iconPath) ? iconPath : undefined;
};

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started)
{
    app.quit();
}

const createWindow = () =>
{
    const iconPath = getAppIconPath();

    // Create the browser window.
    const mainWindow = new BrowserWindow({
        width: 800,
        height: 600,
        ...(iconPath ? { icon: iconPath } : {}),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
        },
    });

    // 활성화된 창 업데이트
    BridgeHandler.setWindow(mainWindow);

    // and load the index.html of the app.
    if (MAIN_WINDOW_VITE_DEV_SERVER_URL)
    {
        mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    }
    else
    {
        mainWindow.loadFile(
            path.join(
                __dirname,
                `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`,
            ),
        );
    }
};


// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () =>
{
    if (process.platform !== 'darwin')
    {
        app.quit();
    }
});

app.on('before-quit', () =>
{
    BridgeHandler.cleanup();
});

// 이 메서드는 Electron이 초기화를 마치고 브라우저 창을 생성할 준비가 되었을 때 호출됩니다.

// 일부 API는 이 이벤트가 발생한 이후에만 사용할 수 있습니다.
app.whenReady().then(() =>
{
    // macOS 개발 모드 실행 시 Dock 아이콘 적용 (패키징 빌드는 번들 .icns 사용)
    if (!app.isPackaged && process.platform === 'darwin' && app.dock)
    {
        const iconPath = getAppIconPath();
        if (iconPath)
        {
            app.dock.setIcon(iconPath);
        }
    }

    // IPC 핸들러 초기화 (단 한 번만 수행)
    BridgeHandler.registerIpcHandlers(ipcMain);

    createWindow();

    // macOS에서는 독(dock) 아이콘이 클릭되고 열려 있는 창이 없을 때
    // 앱을 다시 활성화하는 것이 일반적입니다.
    app.on('activate', () =>
    {
        if (BrowserWindow.getAllWindows().length === 0)
        {
            createWindow();
        }
    });
});


// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
