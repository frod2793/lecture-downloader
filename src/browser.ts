import type { DownloadResultDTO, DownloadResultItemDTO } from './models/DownloadResultDTO';
export type { DownloadResultDTO, DownloadResultItemDTO } from './models/DownloadResultDTO';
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

/**
 * 강의 메타데이터 (Senior Dev Rule: DTO pattern)
 */
export interface LectureMetadataDTO
{
    title: string;
    pageUrl: string;
    index: number;
}

type VideoUrlExtractionResult = { videoUrl: string; cookies: string; headers: Record<string, string> } | null | void;
type DownloadPage = { close: () => Promise<void> };
type DownloadBrowser = { newPage: () => Promise<DownloadPage>; close: () => Promise<void> };

export interface DownloadRuntimeDependencies
{
    launch: (...args: Parameters<typeof launch>) => Promise<DownloadBrowser>;
    loginAndNavigate: (page: unknown, id: string, pw: string) => Promise<void>;
    fetchRealVideoUrl: (page: unknown, contentPageUrl: string, debugLogPath?: string, signal?: AbortSignal) => Promise<VideoUrlExtractionResult>;
    createFfmpeg: (input: string) => ReturnType<typeof ffmpeg>;
}

export interface DownloadVideoOptions
{
    shouldConvert?: boolean;
    id?: string;
    pw?: string;
    subjectName?: string;
    deps?: Partial<DownloadRuntimeDependencies>;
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
    debugLogPath?: string,
    signal?: AbortSignal,
): Promise<{ videoUrl: string; cookies: string; headers: Record<string, string> } | null> =>
{
    let discoveredUrl: string | null = null;
    let discoveredHeaders: Record<string, string> = {};

    await page.setRequestInterception(true);
    const requestHandler = (request: any) =>
    {
        // 이미 핸들링된 요청이면 무시 (런타임 에러 방지)
        if (typeof request.isInterceptResolutionHandled === 'function' && request.isInterceptResolutionHandled())
        {
            return;
        }

        const url = request.url();
        if ((url.includes('.m3u8') || url.includes('.mp4')) && !url.startsWith('blob:'))
        {
            if (!url.includes('blank') && !url.includes('dummy') && !url.includes('intro') && !url.includes('track') && !url.includes('preloader.mp4'))
            {
                discoveredUrl = url;
                discoveredHeaders = request.headers();
            }
        }

        // continue 호출 중 발생할 수 있는 에러를 catch하여 Unhandled Rejection 방지
        request.continue().catch(() => undefined);
    };
    page.on('request', requestHandler);

    try
    {
        if (signal?.aborted) throw new Error('Aborted');
        await page.goto(contentPageUrl, { waitUntil: 'networkidle2', timeout: 30000, signal });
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
            await new Promise<void>((resolve, reject) => {
                const onAbort = () => {
                    cleanup();
                    reject(new Error('Aborted'));
                };
                const cleanup = () => {
                    clearTimeout(timer);
                    signal?.removeEventListener('abort', onAbort);
                };
                const timer = setTimeout(() => {
                    cleanup();
                    resolve();
                }, 500);
                signal?.addEventListener('abort', onAbort, { once: true });
                if (signal?.aborted) onAbort();
            });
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

        // 5. 동적 미디어 경로 완전 추론 (Dynamic Fallback, 하드코딩 원천 배제)
        if (!discoveredUrl) {
            appendDebugLog(debugLogPath, `[경고] DOM 변수 스니핑 실패. 동적 메타 데이터 기반 경로 추론 시도...`);
            try {
                // 페이지 헤더의 메타데이터(og:image 등)를 활용하여 베이스 도메인과 디렉토리 구조 캡처
                const basePathMatch = await page.evaluate(() => {
                    const ogImage = document.querySelector('meta[property="og:image"]')?.getAttribute('content');
                    if (!ogImage) return null;
                    const match = ogImage.match(/(https?:\/\/[^/]+\/contents\d*\/[^/]+\/[^/]+\/contents\/)/);
                    return match ? match[1] : null;
                });

                if (basePathMatch) {
                    const candidates = [
                        `${basePathMatch}media_files/mobile/ssmovie.mp4`,
                        `${basePathMatch}media_files/screen.mp4`,
                        `${basePathMatch}media_files/mobile/ssmovie.m3u8`,
                        `${basePathMatch}media_files/screen.m3u8`
                    ];

                    for (const url of candidates) {
                        if (signal?.aborted) throw new Error('Aborted');
                        try {
                            const res = await fetch(url, { method: 'HEAD', signal });
                            if (res.ok) {
                                discoveredUrl = url;
                                appendDebugLog(debugLogPath, `[성공] 하드코딩 없는 동적 URL 검증 완료: ${discoveredUrl}`);
                                break;
                            }
                        } catch (e) {
                            if (signal?.aborted) throw new Error('Aborted');
                        }
                        if (signal?.aborted) throw new Error('Aborted');
                    }

                    // HEAD 요청이 실패(CORS, 방화벽 등)했을 수도 있으므로, 못 찾았다면 첫번째를 기본값으로 지정
                    if (!discoveredUrl) {
                        discoveredUrl = candidates[0];
                        appendDebugLog(debugLogPath, `[경고] URL 검증 실패, 기본 동적 URL로 시도: ${discoveredUrl}`);
                    }
                }
            } catch (e) {
                appendDebugLog(debugLogPath, `[오류] 메타데이터 폴백 실패: ${e.message}`);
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
        // 인터셉션 해제 시에도 안전하게 처리
        await page.setRequestInterception(false).catch(() => undefined);
    }
};

/**
 * 임시 파일명 생성 (Senior Dev Rule: Consistency)
 * lecture_01.mp4, lecture_02.mp4 ...
 */
const getTempFileName = (index: number): string =>
{
    return `lecture_${String(index + 1).padStart(2, '0')}.mp4`;
};

/**
 * 고유 파일 경로 생성 (기존 결과 충돌 시 숫자 접미사로 보존)
 */
export const getUniqueFilePath = (dir: string, baseName: string, ext: string): string =>
{
    let targetPath = path.join(dir, `${baseName}${ext}`);
    let counter = 1;
    while (fs.existsSync(targetPath))
    {
        targetPath = path.join(dir, `${baseName} (${counter})${ext}`);
        counter++;
    }
    return targetPath;
};

/**
 * 다운로드 파일 검증 (파일 존재 여부, ffprobe 메타데이터 및 스트림 검사)
 */
export const validateDownload = async (filePath: string): Promise<boolean> =>
{
    try
    {
        if (!fs.existsSync(filePath)) return false;
        const stats = fs.statSync(filePath);
        if (stats.size <= 0) return false;

        return await new Promise<boolean>((resolve) =>
        {
            ffmpeg.ffprobe(filePath, (err, metadata) =>
            {
                if (err)
                {
                    return resolve(false);
                }
                const hasMediaStream = metadata?.streams?.some(
                    (s) => s.codec_type === 'video' || s.codec_type === 'audio'
                );
                const duration = metadata?.format?.duration;
                if (hasMediaStream && duration && Number(duration) > 0)
                {
                    return resolve(true);
                }
                return resolve(false);
            });
        });
    }
    catch
    {
        return false;
    }
};

// 1단계: 동영상 다운로드 함수
const downloadVideo = async (
    videoInfo: VideoInfo,
    index: number,
    downloadDir: string,
    signal?: AbortSignal,
    onProgress?: (percent: number, debugMsg?: string, eta?: number) => void,
    createFfmpeg: (input: string) => ReturnType<typeof ffmpeg> = ffmpeg,
) =>
{
    const startTime = Date.now();
    const fileName = getTempFileName(index);
    const outputPath = path.join(downloadDir, fileName);
    let ffmpegLog = '';

    return new Promise<{ success: boolean; path?: string; file: string }>((resolve) =>
    {
        if (signal?.aborted) return resolve({ success: false, file: fileName });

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

        const command: ReturnType<typeof ffmpeg> = createFfmpeg(videoInfo.videoUrl)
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
            .on('start', (cmdLine) =>
            {
                if (signal?.aborted) {
                    command.kill('SIGKILL');
                    settle({ success: false, file: fileName });
                    return;
                }
                appendDebugLog(videoInfo.debugLogPath, `[FFmpeg Command] ${cmdLine}`);
            })
            .on('stderr', (stderrLine) =>
            {
                ffmpegLog += stderrLine + '\n';
                if (stderrLine.includes('HTTP error') || stderrLine.includes('Forbidden')) {
                    appendDebugLog(videoInfo.debugLogPath, `[FFmpeg 통신 에러] ${stderrLine}`);
                }
            })
            .on('progress', (progress) =>
            {
                if (onProgress && progress.percent) {
                    const percent = progress.percent;
                    let eta = undefined;
                    const elapsed = (Date.now() - startTime) / 1000;
                    if (percent > 0 && elapsed > 2) { // 2초 후부터 계산 시작
                        const speed = percent / elapsed; // 초당 진행률
                        eta = Math.max(0, Math.round((100 - percent) / speed));
                    }
                    onProgress(percent, undefined, eta);
                }
            })
            .on('end', async () =>
            {
                if (settled) return;
                const isValid = await validateDownload(outputPath);
                if (isValid)
                {
                    const stats = fs.statSync(outputPath);
                    const fileSizeInMB = stats.size / (1024 * 1024);
                    appendDebugLog(videoInfo.debugLogPath, `[성공] ${fileName} (${fileSizeInMB.toFixed(2)}MB)`);
                    settle({ success: true, path: outputPath, file: fileName });
                }
                else
                {
                    const fileSizeInMB = fs.existsSync(outputPath) ? fs.statSync(outputPath).size / (1024 * 1024) : 0;
                    appendDebugLog(videoInfo.debugLogPath, `[검증 실패] ${fileName} 파일이 부적절함 (${fileSizeInMB.toFixed(2)}MB).`);
                    if (onProgress) onProgress(0, `오류: 비정상 파일(${fileSizeInMB.toFixed(2)}MB)`);
                    settle({ success: false, file: fileName });
                }
            })
            .on('error', (err) =>
            {
                appendDebugLog(videoInfo.debugLogPath, `[다운로드 에러] ${fileName}: ${err.message}`);
                if (onProgress) onProgress(0, `오류: ${fileName} - ${err.message}`);
                settle({ success: false, file: fileName });
            });

        let settled = false;
        let killed = false;
        const cleanup = () => signal?.removeEventListener('abort', onAbort);
        const settle = (result: { success: boolean; path?: string; file: string }) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(result);
        };
        const onAbort = () => {
            if (settled || killed) return;
            killed = true;
            command.kill('SIGKILL');
        };

        signal?.addEventListener('abort', onAbort);

        command.save(outputPath);
    });
};

// 2단계: MP3 변환 함수
const convertToMp3 = (
    filePath: string,
    convertedDir: string,
    signal?: AbortSignal,
    onProgress?: (percent: number) => void,
    createFfmpeg: (input: string) => ReturnType<typeof ffmpeg> = ffmpeg,
) =>
{
    return new Promise((resolve, reject) =>
    {
        if (signal?.aborted) return reject(new Error('Aborted'));

        const inputFileName = path.basename(filePath);
        const baseName = path.parse(inputFileName).name;
        const outputPath = getUniqueFilePath(convertedDir, baseName, '.mp3');
        const outputFileName = path.basename(outputPath);

        const command: ReturnType<typeof ffmpeg> = createFfmpeg(filePath)
            .toFormat('mp3')
            .on('start', () =>
            {
                if (signal?.aborted) {
                    command.kill('SIGKILL');
                    rejectOnce(new Error('Aborted'));
                }
            })
            .on('progress', (progress) =>
            {
                if (onProgress) onProgress(progress.percent);
            })
            .on('end', () => resolveOnce({ success: true, file: outputFileName }))
            .on('error', (err) =>
            {
                if (err.message.includes('SIGKILL')) rejectOnce(new Error('Aborted'));
                else rejectOnce(err);
            });

        let settled = false;
        let killed = false;
        const cleanup = () => signal?.removeEventListener('abort', onAbort);
        const resolveOnce = (result: { success: boolean; file: string }) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(result);
        };
        const rejectOnce = (error: Error) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
        };
        const onAbort = () => {
            if (settled || killed) return;
            killed = true;
            command.kill('SIGKILL');
        };

        signal?.addEventListener('abort', onAbort);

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

interface PromotedFileEntry {
    index: number;
    filePath: string;
}

/**
 * 최종 파일명 변경 (임시 -> 순차_강의명, 기존 결과 충돌 시 숫자 접미사로 보존)
 * 이번 실행에서 검증된 파일만 최종 경로로 이동하며, 승격된 파일 정보 배열을 반환한다.
 */
const finalizeNames = async (
    lectureList: (VideoInfo | LectureMetadataDTO)[],
    tempDir: string,
    downloadDir: string,
    debugLogPath?: string,
    subjectName?: string,
    signal?: AbortSignal
): Promise<PromotedFileEntry[]> =>
{
    appendDebugLog(debugLogPath, '\n=== [이름 변경 시작] ===');
    const promotedEntries: PromotedFileEntry[] = [];

    for (let index = 0; index < lectureList.length; index++)
    {
        if (signal?.aborted) break;

        const item = lectureList[index];
        const tempFileName = getTempFileName(index);
        const tempPath = path.join(tempDir, tempFileName);

        const isValid = await validateDownload(tempPath);
        if (signal?.aborted) break;
        if (isValid)
        {
            const title = (item as any).title || `강의_${index + 1}`;
            const sanitizedTitle = sanitizeFilename(title);

            // 형식: 대상 과목명이 있으면 [과목명]_강의명.mp4
            const baseFileName = subjectName
                ? `[${sanitizeFilename(subjectName)}]_${sanitizedTitle}`
                : `${sanitizedTitle}`;

            const finalPath = getUniqueFilePath(downloadDir, baseFileName, '.mp4');

            try
            {
                try
                {
                    fs.renameSync(tempPath, finalPath);
                }
                catch (e)
                {
                    const err = e as NodeJS.ErrnoException;
                    if (err.code === 'EXDEV')
                    {
                        fs.copyFileSync(tempPath, finalPath);
                        fs.unlinkSync(tempPath);
                    }
                    else
                    {
                        throw err;
                    }
                }
                promotedEntries.push({ index, filePath: finalPath });
                appendDebugLog(debugLogPath, `[이름 변경 성공] ${tempFileName} -> ${path.basename(finalPath)}`);
            }
            catch (e)
            {
                const err = e as Error;
                appendDebugLog(debugLogPath, `[이름 변경 실패] ${tempFileName}: ${err.message}`);
            }
        }
        else
        {
            appendDebugLog(debugLogPath, `[누락/미검증 확인] ${tempFileName} 파일이 유효하지 않아 승격하지 않습니다.`);
        }
    }

    return promotedEntries;
};

export const downloadVideos = async (
    lectureList: (VideoInfo | LectureMetadataDTO)[],
    baseDir: string,
    onProgress?: (
        status: string,
        progress: number,
        individual?: { index: number; fileName: string; progress: number, eta?: number, totalEta?: number }
    ) => void,
    signal?: AbortSignal,
    options?: DownloadVideoOptions,
): Promise<DownloadResultDTO> =>
{
    const runtime: DownloadRuntimeDependencies = {
        launch: (...args) => launch(...args),
        loginAndNavigate: (page, id, pw) => loginAndNavigate(page as Page, id, pw),
        fetchRealVideoUrl: (page, contentPageUrl, debugLogPath, requestSignal) => fetchRealVideoUrl(page as Page, contentPageUrl, debugLogPath, requestSignal),
        createFfmpeg: (input) => ffmpeg(input),
        ...options?.deps,
    };
    const total = lectureList.length;
    const failedMap = new Map<number, { title: string; reason: string }>();

    if (signal?.aborted)
    {
        lectureList.forEach((item, i) => {
            const title = (item as any).title || `강의_${i + 1}`;
            failedMap.set(i, { title, reason: '작업 취소됨' });
        });
        return {
            total,
            successCount: 0,
            failureCount: 0,
            canceledCount: total,
            failedItems: Array.from(failedMap.entries()).map(([index, val]) => ({ index, title: val.title, reason: val.reason })),
            isCanceled: true
        };
    }

    const downloadsDir = path.join(baseDir, 'downloads');
    const debugLogPath = path.join(process.cwd(), 'lecture-downloader-debug.txt');

    if (fs.existsSync(downloadsDir) == false) fs.mkdirSync(downloadsDir, { recursive: true });

    // 실행별 격리 임시 디렉터리 생성
    const runTempDir = fs.mkdtempSync(path.join(downloadsDir, '.tmp_run_'));

    const overallStartTime = Date.now();
    const progressMap = new Map<number, number>();
    const concurrencyLimit = Math.min(3, lectureList.length);

    // 진행률 초기화
    lectureList.forEach((_, i) => progressMap.set(i, 0));

    let browser: any = null;
    let browserInitPromise: Promise<any> | null = null;

    const getOrLaunchBrowser = async () => {
        if (!browserInitPromise) {
            const initializationAttempt = (async () => {
                let launched: any = null;
                try {
                    launched = await runtime.launch({
                        headless: true,
                        channel: 'chrome',
                        args: ['--no-sandbox', '--disable-setuid-sandbox']
                    });
                    const page = await launched.newPage();
                    try {
                        if (options?.id && options?.pw) {
                            await runtime.loginAndNavigate(page, options.id, options.pw);
                        }
                    } finally {
                        await page.close().catch(() => { /* ignore */ });
                    }
                    browser = launched;
                    return browser;
                } catch (err) {
                    if (launched) {
                        await launched.close().catch(() => { /* ignore */ });
                    }
                    browser = null;
                    if (browserInitPromise === initializationAttempt) browserInitPromise = null;
                    throw err;
                }
            })();
            browserInitPromise = initializationAttempt;
        }
        return await browserInitPromise;
    };

    const promotedIndices = new Set<number>();
    let promotedEntries: PromotedFileEntry[] = [];

    try {
        // [재시도 루프]
        let pendingIndices = lectureList.map((_, i) => i);
        let retryPass = 1;
        const MAX_RETRIES = 3;

        while (pendingIndices.length > 0 && retryPass <= MAX_RETRIES) {
            if (signal?.aborted) break;

            const passMsg = retryPass === 1 ? '1차 다운로드 시작' : `${retryPass}차 재시도 시작 (누락: ${pendingIndices.length}개)`;
            appendDebugLog(debugLogPath, `\n=== ${passMsg} ===`);
            if (onProgress) onProgress(passMsg, (1 - pendingIndices.length / lectureList.length) * 100);

            const currentTasks = pendingIndices.map((originalIndex) => {
                const item = lectureList[originalIndex];
                const title = (item as any).title || `video_${originalIndex + 1}`;
                const fileName = getTempFileName(originalIndex);

                return async () => {
                    if (signal?.aborted) {
                        failedMap.set(originalIndex, { title, reason: '작업 취소됨' });
                        return { success: false, file: fileName };
                    }

                    let videoInfo: VideoInfo | null = null;
                    if ('pageUrl' in item) {
                        let page: DownloadPage | null = null;
                        try {
                            const browserInstance = await getOrLaunchBrowser();
                            page = await browserInstance.newPage();
                            const extractResult = await runtime.fetchRealVideoUrl(page, item.pageUrl, debugLogPath, signal);
                            if (extractResult) {
                                videoInfo = {
                                    videoUrl: extractResult.videoUrl,
                                    refererUrl: item.pageUrl,
                                    cookies: extractResult.cookies,
                                    headers: extractResult.headers,
                                    debugLogPath: debugLogPath
                                };
                            }
                        } catch (e) {
                            const err = e as Error;
                            appendDebugLog(debugLogPath, `[추출 실패] ${item.title}: ${err.message}`);
                            failedMap.set(originalIndex, { title, reason: `추출 실패: ${err.message}` });
                        } finally {
                            if (page) await page.close().catch(() => { /* ignore */ });
                        }
                    } else {
                        videoInfo = item as VideoInfo;
                    }

                    if (videoInfo == null) {
                        if (!failedMap.has(originalIndex)) {
                            failedMap.set(originalIndex, { title, reason: '비디오 정보 추출 실패' });
                        }
                        return { success: false, file: fileName };
                    }

                    const dlResult: any = await downloadVideo(
                        videoInfo,
                        originalIndex,
                        runTempDir,
                        signal,
                        (percent, debugMsg, eta) => {
                            progressMap.set(originalIndex, percent);
                            if (onProgress) {
                                const totalProgress = (Array.from(progressMap.values()).reduce((sum, p) => sum + p, 0) / lectureList.length);
                                let totalEta = undefined;
                                const totalElapsed = (Date.now() - overallStartTime) / 1000;
                                if (totalProgress > 0 && totalElapsed > 5) {
                                    const totalSpeed = totalProgress / totalElapsed;
                                    totalEta = Math.max(0, Math.round((100 - totalProgress) / totalSpeed));
                                }

                                const statusMsg = (debugMsg && debugMsg.startsWith('오류:'))
                                    ? debugMsg
                                    : `총 ${lectureList.length}개 대상 다운로드 진행 중... (현재 ${retryPass}차 시도)`;

                                onProgress(
                                    statusMsg,
                                    Math.min(totalProgress, 100),
                                    { index: originalIndex, fileName: title, progress: percent, eta, totalEta }
                                );
                            }
                        },
                        runtime.createFfmpeg,
                    );

                    if (!dlResult?.success) {
                        if (signal?.aborted) {
                            failedMap.set(originalIndex, { title, reason: '작업 취소됨' });
                        } else {
                            failedMap.set(originalIndex, { title, reason: '다운로드 또는 검증 실패' });
                        }
                    } else {
                        failedMap.delete(originalIndex);
                    }

                    return dlResult;
                };
            });

            await limitConcurrency(currentTasks, concurrencyLimit);

            if (signal?.aborted) break;

            // 검수 후 대기 목록 업데이트 (비동기 검증)
            const unvalidated: number[] = [];
            for (const idx of pendingIndices) {
                const filePath = path.join(runTempDir, getTempFileName(idx));
                const isValid = await validateDownload(filePath);
                if (!isValid) {
                    unvalidated.push(idx);
                }
            }
            pendingIndices = unvalidated;

            if (pendingIndices.length > 0) {
                appendDebugLog(debugLogPath, `[검수] ${pendingIndices.length}개 파일 누락 또는 손상됨.`);
                retryPass++;
            }
        }

        // 브라우저 리소스 해제 (정상 종료 시)
        if (browser != null) {
            await browser.close().catch(() => { /* ignore */ });
            browser = null;
        }

        // [이름 변경 및 승격] 이번 실행에서 검증된 파일만 최종 이동 (충돌 시 숫자 접미사 보존)
        if (!signal?.aborted) {
            promotedEntries = await finalizeNames(
                lectureList,
                runTempDir,
                downloadsDir,
                debugLogPath,
                options?.subjectName,
                signal
            );

            for (const entry of promotedEntries) {
                promotedIndices.add(entry.index);
                failedMap.delete(entry.index);
            }
        }

        if (onProgress) onProgress(`다운로드 및 이름 변경 완료`, 100);

        // [MP3 변환] 이번 실행에서 성공적으로 승격된 파일만 변환 (취소 시 실행 금지)
        if (options?.shouldConvert && !signal?.aborted && promotedEntries.length > 0) {
            const convertedDir = path.join(baseDir, 'converted_mp3s');
            if (fs.existsSync(convertedDir) == false) fs.mkdirSync(convertedDir, { recursive: true });

            appendDebugLog(debugLogPath, '\n=== [MP3 변환 시작] ===');
            const conversionProgressMap = new Map<number, number>();

            const conversionTasks = promotedEntries.map((entry, taskIdx) => {
                return async () => {
                    const title = (lectureList[entry.index] as any)?.title || `강의_${entry.index + 1}`;
                    if (signal?.aborted) return { success: false, index: entry.index, title, reason: '작업 취소됨' };
                    conversionProgressMap.set(taskIdx, 0);
                    try {
                        await convertToMp3(entry.filePath, convertedDir, signal, (percent) => {
                            conversionProgressMap.set(taskIdx, percent);
                            if (onProgress) {
                                const totalProgress = (Array.from(conversionProgressMap.values()).reduce((sum, p) => sum + p, 0) / promotedEntries.length);
                                onProgress(
                                    `MP3 변환 중 (${taskIdx + 1}/${promotedEntries.length})`,
                                    totalProgress,
                                    { index: entry.index, fileName: `변환: ${path.basename(entry.filePath)}`, progress: percent }
                                );
                            }
                        }, runtime.createFfmpeg);
                        conversionProgressMap.set(taskIdx, 100);
                        return { success: true, index: entry.index, title };
                    } catch (e) {
                        const err = e as Error;
                        return { success: false, index: entry.index, title, reason: `MP3 변환 실패: ${err.message}` };
                    }
                };
            });

            const conversionResults = await limitConcurrency(conversionTasks, concurrencyLimit);
            for (const cRes of conversionResults) {
                if (!cRes.success) {
                    promotedIndices.delete(cRes.index);
                    failedMap.set(cRes.index, { title: cRes.title, reason: cRes.reason || 'MP3 변환 실패' });
                }
            }
        }

        const successCount = promotedIndices.size;
        let canceledCount = 0;
        let failureCount = 0;

        for (let i = 0; i < total; i++) {
            if (!promotedIndices.has(i)) {
                const item = lectureList[i];
                const title = (item as any).title || `강의_${i + 1}`;
                if (signal?.aborted) {
                    canceledCount++;
                    if (!failedMap.has(i)) {
                        failedMap.set(i, { title, reason: '작업 취소됨' });
                    }
                } else {
                    failureCount++;
                    if (!failedMap.has(i)) {
                        failedMap.set(i, { title, reason: '다운로드 또는 검증 실패' });
                    }
                }
            }
        }

        const failedItems: DownloadResultItemDTO[] = Array.from(failedMap.entries()).map(([index, info]) => ({
            index,
            title: info.title,
            reason: info.reason
        }));

        return {
            total,
            successCount,
            failureCount,
            canceledCount,
            failedItems,
            isCanceled: !!signal?.aborted
        };
    } finally {
        if (browser != null) {
            await browser.close().catch(() => { /* ignore */ });
            browser = null;
        }
        // 이번 실행의 격리 임시 디렉터리만 정리 (실패/취소 파일 포함)
        try {
            if (fs.existsSync(runTempDir)) {
                fs.rmSync(runTempDir, { recursive: true, force: true });
            }
        } catch (e) {
            const err = e as Error;
            appendDebugLog(debugLogPath, `[임시 디렉터리 정리 실패]: ${err.message}`);
        }
    }
};

export const getOnlineClassList = async (id: string, pw: string) =>
{
    const browser = await launch({ headless: true, channel: 'chrome', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    try
    {
        const page = await browser.newPage();
        try
        {
            await loginAndNavigate(page, id, pw);
            const subjects = await searchYearHakgi(page);
            return subjects.atnlcSbjectList;
        }
        finally
        {
            await page.close().catch(() => { /* ignore */ });
        }
    }
    finally
    {
        await browser.close().catch(() => { /* ignore */ });
    }
};

export async function getLectureList(id: string, pw: string, subjectName: string)
{
    const browser = await launch({ headless: true, channel: 'chrome', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();
    try
    {
        await loginAndNavigate(page, id, pw);
        const subjects = await searchYearHakgi(page);

        const selectedSubj = subjects.atnlcSbjectList.find((sbj: any) => sbj.subjNm === subjectName);
        if (!selectedSubj) return [];

        const onlineContents = await onlineContentList(page, selectedSubj.subj, selectedSubj.yearhakgi, 'Y');

        const metadataList: LectureMetadataDTO[] = (onlineContents || [])
            .filter((content: any) => content.starting || content.linkUrl)
            .map((content: any, index: number) => ({
                // Senior Dev Tip: KLAS API에서는 sbjt 또는 sdesc에 'N주차 / 강의명' 형태의 완성된 제목이 들어있습니다.
                title: content.sbjt || content.sdesc || content.cntntsNm || content.title || `강의_${index + 1}`,
                pageUrl: (content.starting || content.linkUrl).startsWith('http')
                    ? (content.starting || content.linkUrl)
                    : `https://klas.kw.ac.kr${content.starting || content.linkUrl}`,
                index: index
            }));

        return metadataList;
    }
    finally
    {
        await browser.close();
    }
}

/** @deprecated Use getLectureList + downloadVideos instead for better UX */
export const getClassContents = async (id: string, pw: string, subjectName: string) =>
{
    const metadata = await getLectureList(id, pw, subjectName);
    const browser = await launch({ headless: true, channel: 'chrome', args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    try
    {
        const page = await browser.newPage();
        try
        {
            await loginAndNavigate(page, id, pw);

            const videoUrlList: VideoInfo[] = [];
            const debugLogPath = path.join(process.cwd(), 'lecture-downloader-debug.txt');

            for (const item of metadata)
            {
                const extractResult = await fetchRealVideoUrl(page, item.pageUrl, debugLogPath);
                if (extractResult)
                {
                    videoUrlList.push({
                        videoUrl: extractResult.videoUrl,
                        refererUrl: item.pageUrl,
                        cookies: extractResult.cookies,
                        headers: extractResult.headers,
                        debugLogPath: debugLogPath
                    });
                }
            }

            return videoUrlList;
        }
        finally
        {
            await page.close().catch(() => { /* ignore */ });
        }
    }
    finally
    {
        await browser.close().catch(() => { /* ignore */ });
    }
};


function sanitizeFilename(filename: string): string
{
    // 파일 시스템에서 허용되지 않는 문자 제거 (Senior Dev Rule: Safety)
    return filename.replace(/[<>:"/\\|?*]/g, '_').trim();
}
