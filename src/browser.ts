import ffmpeg from 'fluent-ffmpeg';
import fs from 'node:fs';
import path from 'node:path';
import { Page, launch } from 'puppeteer-core';

export interface VideoInfo
{
    videoUrl: string;
    refererUrl: string;
    cookies: string;
    headers?: Record<string, string>;
    debugLogPath?: string;
}

const appendDebugLog = (logPath: string | undefined, message: string) => {
    if (!logPath) return;
    try {
        const timeStr = new Date().toISOString();
        fs.appendFileSync(logPath, `[${timeStr}] ${message}\n`, 'utf-8');
        console.log(message);
    } catch (e) {
        // ignore
    }
};

/** 로그인 */
const loginAndNavigate = async (page: Page, id: string, pw: string) =>
{
    await page.goto('https://klas.kw.ac.kr');
    
    if (page.url().includes('/std/cmn/frame/Frame.do')) return;

    await page.type('#loginId', id);
    await page.type('#loginPwd', pw);

    await Promise.all([
        page.click('button[type="submit"]'),
        page.waitForFunction(
            () => location.pathname === '/std/cmn/frame/Frame.do',
            { timeout: 30000 },
        ),
    ]);
};

const searchYearHakgi = async (page: Page) =>
{
    return await page.evaluate(async () =>
    {
        const res = await fetch('StdHome.do', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json;charset=UTF-8' },
            body: JSON.stringify({ searchYearhakgi: null }),
            credentials: 'same-origin',
        });
        return res.json();
    });
};

const onlineContentList = async (
    page: Page,
    selectSubj: string,
    selectYearhakgi: string,
    selectChangeYn: string,
) =>
{
    return await page.evaluate(
        async (selectSubj, selectYearhakgi, selectChangeYn) =>
        {
            const res = await fetch(
                '/std/lis/evltn/SelectOnlineCntntsStdList.do',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json;charset=UTF-8',
                    },
                    body: JSON.stringify({
                        selectSubj: selectSubj,
                        selectYearhakgi: selectYearhakgi,
                        selectChangeYn: selectChangeYn,
                    }),
                    credentials: 'same-origin',
                },
            );
            return res.json();
        },
        selectSubj,
        selectYearhakgi,
        selectChangeYn,
    );
};

/** 진짜 비디오 URL 추출 (DOM 해킹 및 자동 재생 유도) */
const fetchRealVideoUrl = async (
    page: Page,
    contentPageUrl: string,
    debugLogPath?: string
): Promise<{ videoUrl: string; cookies: string; headers: Record<string, string> } | null> =>
{
    let discoveredUrl: string | null = null;
    let discoveredHeaders: Record<string, string> = {};

    await page.setRequestInterception(true);
    const requestHandler = (request: any) =>
    {
        const url = request.url();
        if ((url.includes('.m3u8') || url.includes('.mp4')) && !url.startsWith('blob:'))
        {
            if (!url.includes('blank') && !url.includes('dummy') && !url.includes('intro') && !url.includes('track') && !url.includes('preloader.mp4'))
            {
                discoveredUrl = url;
                discoveredHeaders = request.headers();
            }
        }
        request.continue();
    };
    page.on('request', requestHandler);

    try
    {
        await page.goto(contentPageUrl, { waitUntil: 'networkidle2', timeout: 30000 });
        appendDebugLog(debugLogPath, `\n=== [미디어 추출 시도] ${contentPageUrl} ===`);

        // 1. 페이지 내부에 iframe이 있다면 iframe 안으로 포커스 전환 시도
        const frames = page.frames();
        let targetFrame = frames.find(f => f.url().includes('kwcommons'));
        if (!targetFrame) targetFrame = page.mainFrame();

        // 2. 재생 버튼(오버레이)이 존재하면 강제 클릭하여 스트림 로딩 유발
        try {
            await targetFrame.evaluate(() => {
                const playBtn = document.querySelector('.vjs-big-play-button') as HTMLElement 
                             || document.querySelector('.vc-front-screen-play-btn') as HTMLElement;
                if (playBtn) playBtn.click();
                
                // 만약 html5 비디오 태그가 있다면 강제 재생 시도
                const videoTag = document.querySelector('video') as HTMLVideoElement;
                if (videoTag && videoTag.paused) {
                    videoTag.play().catch(e => console.log('Auto-play prevented'));
                }
            });
            appendDebugLog(debugLogPath, `[액션] 플레이어 강제 재생 이벤트 트리거됨`);
        } catch (e) {
            appendDebugLog(debugLogPath, `[액션 실패] 재생 버튼 클릭 실패: ${e.message}`);
        }

        // 3. 네트워크 요청이 발생할 때까지 대기
        let retry = 0;
        while (!discoveredUrl && retry < 20) // 10초 대기
        {
            await new Promise(res => setTimeout(res, 500));
            retry++;
        }

        // 4. 여전히 네트워크에서 잡히지 않는다면 JS 변수에서 직접 URL 파싱 시도 (최후의 수단)
        if (!discoveredUrl) {
            appendDebugLog(debugLogPath, `[경고] 네트워크 스니핑 실패. DOM 내부 변수 파싱 시도...`);
            const urlFromDOM = await targetFrame.evaluate(() => {
                // Commons 시스템에 자주 쓰이는 전역 객체 확인
                if ((window as any).Viewer?.videoInfo?.mediaUrl) return (window as any).Viewer.videoInfo.mediaUrl;
                if ((window as any).PlayerConfig?.mediaUrl) return (window as any).PlayerConfig.mediaUrl;
                
                // 페이지 내의 소스코드(스크립트 내용)를 뒤져서 mp4/m3u8 추출
                const scripts = Array.from(document.querySelectorAll('script'));
                for (const script of scripts) {
                    const content = script.innerText;
                    const match = content.match(/https?:\/\/[^"']+(?:\.mp4|\.m3u8)[^"']*/);
                    if (match && !match[0].includes('preloader')) return match[0];
                }
                return null;
            });

            if (urlFromDOM) {
                discoveredUrl = urlFromDOM;
                appendDebugLog(debugLogPath, `[성공] DOM 내부에서 주소 발견: ${discoveredUrl}`);
            }
        }

        if (!discoveredUrl) {
            appendDebugLog(debugLogPath, `[완전 실패] 미디어 URL을 찾을 수 없습니다.`);
            return null;
        }

        appendDebugLog(debugLogPath, `[최종 스트림 URL] ${discoveredUrl}`);

        const rawCookies = await page.cookies();
        const cookies = rawCookies.map((c) => `${c.name}=${c.value}`).join('; ');

        return { 
            videoUrl: discoveredUrl, 
            cookies,
            headers: discoveredHeaders || {} // DOM 추출 시 헤더가 없을 수 있음
        };
    }
    catch (error)
    {
        appendDebugLog(debugLogPath, `[추출 에러] ${contentPageUrl} : ${error.message}`);
        return null;
    }
    finally
    {
        page.off('request', requestHandler);
        await page.setRequestInterception(false);
    }
};

// 1단계: 동영상 다운로드 함수
const downloadVideo = async (
    videoInfo: VideoInfo,
    index: number,
    downloadDir: string,
    signal?: AbortSignal,
    onProgress?: (percent: number, debugMsg?: string) => void,
) =>
{
    const fileName = `video_${index + 1}.mp4`;
    const outputPath = path.join(downloadDir, fileName);
    let ffmpegLog = ''; 

    return new Promise((resolve, reject) =>
    {
        if (signal?.aborted) return reject(new Error('Aborted'));

        const mergedHeaders = {
            'Cookie': videoInfo.cookies,
            'Referer': videoInfo.refererUrl,
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        };

        const headerString = Object.entries(mergedHeaders)
            .map(([key, value]) => `${key}: ${value}`)
            .join('\r\n') + '\r\n';

        appendDebugLog(videoInfo.debugLogPath, `[FFmpeg 다운로드 시도] ${fileName}`);
        
        if (onProgress) onProgress(0, `다운로드 시도: ${fileName}`);

        const command = ffmpeg(videoInfo.videoUrl)
            .inputOptions([
                '-headers', headerString,
                '-reconnect', '1',
                '-reconnect_streamed', '1',
                '-reconnect_delay_max', '10',
                '-loglevel', 'debug'
            ])
            .outputOptions([
                '-c', 'copy',
                '-bsf:a', 'aac_adtstoasc'
            ])
            .on('start', (cmdLine) => appendDebugLog(videoInfo.debugLogPath, `[FFmpeg Command] ${cmdLine}`))
            .on('stderr', (stderrLine) => 
            {
                ffmpegLog += stderrLine + '\n';
                if (stderrLine.includes('HTTP error') || stderrLine.includes('Forbidden')) {
                    appendDebugLog(videoInfo.debugLogPath, `[FFmpeg 통신 에러] ${stderrLine}`);
                }
            })
            .on('progress', (progress) =>
            {
                if (onProgress && progress.percent) onProgress(progress.percent);
            })
            .on('end', () =>
            {
                try {
                    const stats = fs.statSync(outputPath);
                    const fileSizeInMB = stats.size / (1024 * 1024);
                    
                    if (fileSizeInMB < 5.0) { 
                        appendDebugLog(videoInfo.debugLogPath, `[검증 실패] ${fileName} 파일이 너무 작음 (${fileSizeInMB.toFixed(2)}MB).`);
                        if (onProgress) onProgress(0, `오류: 비정상 파일(${fileSizeInMB.toFixed(2)}MB)`);
                        resolve({ success: false, file: fileName });
                    } else {
                        appendDebugLog(videoInfo.debugLogPath, `[성공] ${fileName} (${fileSizeInMB.toFixed(2)}MB)`);
                        resolve({ success: true, path: outputPath, file: fileName });
                    }
                } catch (e) {
                    resolve({ success: false, file: fileName });
                }
            })
            .on('error', (err) =>
            {
                appendDebugLog(videoInfo.debugLogPath, `[다운로드 에러] ${fileName}: ${err.message}`);
                if (onProgress) onProgress(0, `오류: ${fileName} - ${err.message}`);
                resolve({ success: false, file: fileName });
            });

        if (signal) signal.addEventListener('abort', () => command.kill('SIGKILL'));

        command.save(outputPath);
    });
};

// 2단계: MP3 변환 함수
const convertToMp3 = (
    filePath: string,
    convertedDir: string,
    signal?: AbortSignal,
    onProgress?: (percent: number) => void,
) =>
{
    return new Promise((resolve, reject) =>
    {
        if (signal?.aborted) return reject(new Error('Aborted'));

        const inputFileName = path.basename(filePath);
        const outputFileName = `${path.parse(inputFileName).name}.mp3`;
        const outputPath = path.join(convertedDir, outputFileName);

        const command = ffmpeg(filePath)
            .toFormat('mp3')
            .on('progress', (progress) =>
            {
                if (onProgress) onProgress(progress.percent);
            })
            .on('end', () => resolve({ success: true, file: outputFileName }))
            .on('error', (err) =>
            {
                if (err.message.includes('SIGKILL')) reject(new Error('Aborted'));
                else reject(err);
            });

        if (signal) signal.addEventListener('abort', () => command.kill('SIGKILL'));

        command.save(outputPath);
    });
};

const limitConcurrency = async <T>(tasks: (() => Promise<T>)[], limit: number) =>
{
    const results: T[] = [];
    const executing: Promise<void>[] = [];

    for (const task of tasks)
    {
        const promise = task().then((result) =>
        {
            results.push(result);
            executing.splice(executing.indexOf(promise), 1);
        });
        executing.push(promise);
        if (executing.length >= limit) await Promise.race(executing);
    }
    await Promise.all(executing);
    return results;
};

export const downloadVideos = async (
    videoUrlList: VideoInfo[],
    baseDir: string,
    onProgress?: (
        status: string,
        progress: number,
        individual?: { index: number; fileName: string; progress: number }
    ) => void,
    signal?: AbortSignal,
    options?: { shouldConvert?: boolean }
) =>
{
    const downloadsDir = path.join(baseDir, 'downloads');
    const convertedDir = path.join(baseDir, 'converted_mp3s');

    if (fs.existsSync(downloadsDir) == false) fs.mkdirSync(downloadsDir, { recursive: true });

    const progressMap = new Map<number, number>();
    let completedCount = 0;
    const concurrencyLimit = Math.min(3, videoUrlList.length);

    const downloadTasks = videoUrlList.map((info, index) =>
    {
        const fileName = `video_${index + 1}.mp4`;
        return async () =>
        {
            if (signal?.aborted) return { success: false, file: fileName };
            progressMap.set(index, 0);

            const result = await downloadVideo(
                info,
                index,
                downloadsDir,
                signal,
                (percent, debugMsg) =>
                {
                    progressMap.set(index, percent);
                    if (onProgress)
                    {
                        const totalProgress = (Array.from(progressMap.values()).reduce((sum, p) => sum + p, 0) / videoUrlList.length);
                        onProgress(
                            debugMsg || `동영상 다운로드 중 (${completedCount}/${videoUrlList.length})`,
                            Math.min(totalProgress, 100), // 이미 0~100 범위임
                            { index, fileName, progress: percent }
                        );
                    }
                },
            );

            if (result.success) completedCount++;
            progressMap.set(index, 100);
            return result;
        };
    });

    const downloadResults = await limitConcurrency(downloadTasks, concurrencyLimit);
    const successfulDownloads = downloadResults.filter(
        (res): res is { success: true; path: string; file: string } => res.success === true && 'path' in res
    );

    if (onProgress) onProgress(`다운로드 완료: ${successfulDownloads.length}/${videoUrlList.length} 성공`, 100);

    // MP3 변환 옵션이 꺼져있으면 여기서 종료
    if (!options?.shouldConvert || successfulDownloads.length === 0) return;

    if (fs.existsSync(convertedDir) == false) fs.mkdirSync(convertedDir, { recursive: true });

    const conversionProgressMap = new Map<number, number>();
    let conversionCompletedCount = 0;

    const conversionTasks = successfulDownloads.map((download, index) =>
    {
        const fileName = download.file;
        return async () =>
        {
            if (signal?.aborted) return { success: false };
            conversionProgressMap.set(index, 0);

            try
            {
                await convertToMp3(
                    download.path,
                    convertedDir,
                    signal,
                    (percent) =>
                    {
                        conversionProgressMap.set(index, percent);
                        if (onProgress)
                        {
                            const totalProgress = (Array.from(conversionProgressMap.values()).reduce((sum, p) => sum + p, 0) / successfulDownloads.length);
                            onProgress(
                                `MP3 변환 중 (${conversionCompletedCount}/${successfulDownloads.length})`,
                                Math.min(totalProgress, 100),
                                { index, fileName: `변환: ${fileName}`, progress: percent }
                            );
                        }
                    },
                );
                conversionProgressMap.set(index, 100);
                conversionCompletedCount++;
                return { success: true };
            }
            catch (e) { return { success: false }; }
        };
    });

    await limitConcurrency(conversionTasks, Math.min(3, successfulDownloads.length));
};

export const getOnlineClassList = async (id: string, pw: string) =>
{
    const browser = await launch({ headless: true, channel: 'chrome', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await loginAndNavigate(page, id, pw);
    const subjects = await searchYearHakgi(page);
    await browser.close();
    return subjects.atnlcSbjectList;
};

export const getClassContents = async (id: string, pw: string, subjectName: string) =>
{
    const browser = await launch({ headless: true, channel: 'chrome', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    await loginAndNavigate(page, id, pw);
    const subjects = await searchYearHakgi(page);

    const selectedSubj = subjects.atnlcSbjectList.find((sbj) => sbj.subjNm === subjectName);
    const onlineContents = await onlineContentList(page, selectedSubj.subj, selectedSubj.yearhakgi, 'Y');

    const videoUrlList: VideoInfo[] = [];
    const debugLogPath = path.join(process.cwd(), 'lecture-downloader-debug.txt');
    appendDebugLog(debugLogPath, '\n\n==========================================\n[새로운 추출 세션 시작]');

    for (const content of onlineContents)
    {
        if (content.starting)
        {
            const fullUrl = content.starting.startsWith('http') ? content.starting : `https://klas.kw.ac.kr${content.starting}`;
            const extractResult = await fetchRealVideoUrl(page, fullUrl, debugLogPath);
            if (extractResult)
            {
                videoUrlList.push({
                    videoUrl: extractResult.videoUrl,
                    refererUrl: fullUrl,
                    cookies: extractResult.cookies,
                    headers: extractResult.headers,
                    debugLogPath: debugLogPath
                });
            }
        }
    }

    await browser.close();
    return videoUrlList;
};

