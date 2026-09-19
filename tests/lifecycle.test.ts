import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import type net from 'node:net';
import { execSync } from 'node:child_process';
import { getEventListeners } from 'node:events';
import ffmpeg from 'fluent-ffmpeg';
import { downloadVideos } from '../src/browser.ts';
import BridgeHandler from '../src/bridge.ts';
import { DownloadViewModel } from '../src/viewmodels/DownloadViewModel.ts';
import { handleDownloadResult } from '../src/downloadResultHandler.ts';
import type { DownloadResultDTO } from '../src/models/DownloadResultDTO.ts';

const projectRoot = path.resolve(import.meta.dirname, '..');
const ffmpegBinary = path.join(projectRoot, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const ffprobeBinary = path.join(projectRoot, 'bin', process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');

if (fs.existsSync(ffmpegBinary)) {
    ffmpeg.setFfmpegPath(ffmpegBinary);
}
if (fs.existsSync(ffprobeBinary)) {
    ffmpeg.setFfprobePath(ffprobeBinary);
}

describe('P0-2 Lifecycle, IPC Bridge, Concurrency & Result Delivery Tests', () => {
    let testTmpDir: string;
    let server: http.Server;
    let serverUrl: string;
    let sampleVideoPath: string;
    let videoWithoutAudioPath: string;
    const serverSockets = new Set<net.Socket>();
    const slowStreams = new Set<fs.ReadStream>();
    const slowSockets = new Set<net.Socket>();
    let resolveSlowRequest!: () => void;
    const slowRequest = new Promise<void>((resolve) => { resolveSlowRequest = resolve; });

    before(async () => {
        testTmpDir = fs.mkdtempSync(path.join(projectRoot, 'tests', '.tmp_lifecycle_'));
        sampleVideoPath = path.join(testTmpDir, 'sample_valid.mp4');
        videoWithoutAudioPath = path.join(testTmpDir, 'no_audio.mp4');

        // Create 1-second valid video with video and audio streams
        execSync(`"${ffmpegBinary}" -y -f lavfi -i testsrc=duration=30:size=160x120:rate=1 -f lavfi -i anullsrc=duration=30:channel_layout=stereo:sample_rate=44100 -c:v libx264 -c:a aac -movflags +faststart "${sampleVideoPath}"`, {
            stdio: 'ignore'
        });

        // Create video without audio (which passes download validation but fails mp3 conversion)
        execSync(`"${ffmpegBinary}" -y -f lavfi -i testsrc=duration=1:size=160x120:rate=1 -c:v libx264 "${videoWithoutAudioPath}"`, {
            stdio: 'ignore'
        });

        await new Promise<void>((resolve) => {
            server = http.createServer((req, res) => {
                if (req.url === '/video.mp4') {
                    res.writeHead(200, { 'Content-Type': 'video/mp4' });
                    fs.createReadStream(sampleVideoPath).pipe(res);
                } else if (req.url === '/corrupt.mp4') {
                    res.writeHead(200, { 'Content-Type': 'video/mp4' });
                    res.end(Buffer.from('not a real video'));
                } else if (req.url === '/no_audio.mp4') {
                    res.writeHead(200, { 'Content-Type': 'video/mp4' });
                    fs.createReadStream(videoWithoutAudioPath).pipe(res);
                } else if (req.url === '/slow_download.mp4') {
                    slowSockets.add(req.socket);
                    req.socket.once('close', () => slowSockets.delete(req.socket));
                    resolveSlowRequest();
                    const size = fs.statSync(sampleVideoPath).size;
                    const metadataChunkSize = Math.min(size, 64 * 1024);
                    res.writeHead(200, {
                        'Content-Type': 'video/mp4',
                        'Content-Length': size
                    });
                    res.write(fs.readFileSync(sampleVideoPath).subarray(0, metadataChunkSize));

                    const slowStream = fs.createReadStream(sampleVideoPath, { start: metadataChunkSize });
                    slowStreams.add(slowStream);
                    slowStream.on('data', (chunk) => {
                        slowStream.pause();
                        res.write(chunk);
                        setTimeout(() => slowStream.resume(), 25);
                    });
                    slowStream.on('end', () => res.end());
                    slowStream.on('close', () => slowStreams.delete(slowStream));
                    res.on('close', () => slowStream.destroy());
                } else {
                    res.writeHead(404);
                    res.end();
                }
            });
            server.listen(0, '127.0.0.1', () => {
                const port = (server.address() as { port: number }).port;
                serverUrl = `http://127.0.0.1:${port}`;
                resolve();
            });
            server.on('connection', (socket) => {
                serverSockets.add(socket);
                socket.on('close', () => serverSockets.delete(socket));
            });
        });
    });

    after(async () => {
        for (const stream of slowStreams) stream.destroy();
        for (const socket of serverSockets) socket.destroy();
        if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
        if (fs.existsSync(testTmpDir)) {
            fs.rmSync(testTmpDir, { recursive: true, force: true });
        }
    });

    it('1. downloadVideos must return DownloadResultDTO with success/failure/cancel counts and failed items', async () => {
        const baseDir = path.join(testTmpDir, 'res_test');
        const lectureList = [
            {
                title: '성공_1강',
                videoUrl: `${serverUrl}/video.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            },
            {
                title: '실패_2강',
                videoUrl: `${serverUrl}/corrupt.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        const result: DownloadResultDTO = await downloadVideos(lectureList as unknown as import('../src/browser.ts').VideoInfo[], baseDir, undefined, undefined, {
            subjectName: '테스트과목',
            shouldConvert: false
        });

        assert.ok(result, 'downloadVideos must return a result object');
        assert.strictEqual(result.total, 2, 'Total must be 2');
        assert.strictEqual(result.successCount, 1, 'successCount must be 1');
        assert.strictEqual(result.failureCount, 1, 'failureCount must be 1');
        assert.strictEqual(result.canceledCount, 0, 'canceledCount must be 0');
        assert.strictEqual(result.isCanceled, false, 'isCanceled must be false');
        assert.strictEqual(result.failedItems.length, 1, 'failedItems length must be 1');
        assert.strictEqual(result.failedItems[0].title, '실패_2강', 'Failed item title must match');
    });

    it('2. downloadVideos must return isCanceled: true and correct canceledCount upon AbortSignal', async () => {
        const baseDir = path.join(testTmpDir, 'cancel_res_test');
        const controller = new AbortController();
        controller.abort();

        const lectureList = [
            {
                title: '취소_강의',
                videoUrl: `${serverUrl}/video.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        const result: DownloadResultDTO = await downloadVideos(lectureList as unknown as import('../src/browser.ts').VideoInfo[], baseDir, undefined, controller.signal, {
            subjectName: '취소과목',
            shouldConvert: false
        });

        assert.ok(result, 'Result must exist on abort');
        assert.strictEqual(result.isCanceled, true, 'isCanceled must be true');
        assert.strictEqual(result.successCount, 0, 'successCount must be 0');
        assert.strictEqual(result.canceledCount, 1, 'canceledCount must be 1');
    });

    it('3. BridgeHandler must reject second concurrent download request and deliver DownloadResultDTO', async () => {
        const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
        const mockIpcMain = {
            removeHandler: (channel: string) => handlers.delete(channel),
            handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) => {
                handlers.set(channel, handler);
            }
        };

        BridgeHandler.registerIpcHandlers(mockIpcMain as unknown as import('electron').IpcMain);
        const downloadHandler = handlers.get('download-videos');
        assert.ok(downloadHandler, 'download-videos handler must be registered');

        const baseDir = path.join(testTmpDir, 'bridge_test');
        const lectureList = [
            {
                title: '브릿지_강의',
                videoUrl: `${serverUrl}/video.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        // Start first download
        const firstCall = downloadHandler({} as unknown as import('electron').IpcMainInvokeEvent, lectureList, baseDir, { shouldConvert: false });

        // Immediately start second download -> must be rejected
        await assert.rejects(
            async () => {
                await downloadHandler({} as unknown as import('electron').IpcMainInvokeEvent, lectureList, baseDir, { shouldConvert: false });
            },
            /이미 다운로드 작업이 진행 중입니다/
        );

        const firstResult = (await firstCall) as DownloadResultDTO;
        assert.ok(firstResult, 'First download must return DownloadResultDTO');
        assert.strictEqual(firstResult.successCount, 1);
        assert.strictEqual(firstResult.failureCount, 0);

        // After completion, another download can be started
        const subsequentCall = await downloadHandler({} as unknown as import('electron').IpcMainInvokeEvent, lectureList, baseDir, { shouldConvert: false });
        assert.ok(subsequentCall, 'Subsequent download must succeed');
    });

    it('4. DownloadViewModel must lock while downloading, reject concurrent calls, and return DownloadResultDTO', async () => {
        const vm = new DownloadViewModel();
        vm.selectedDownloadDir = path.join(testTmpDir, 'vm_test');

        let isBridgeCalled = false;
        const mockResult: DownloadResultDTO = {
            total: 1,
            successCount: 1,
            failureCount: 0,
            canceledCount: 0,
            failedItems: [],
            isCanceled: false
        };

        (globalThis as Record<string, unknown>).window = {
            bridge: {
                downloadVideos: async () => {
                    isBridgeCalled = true;
                    assert.strictEqual(vm.isDownloading, true, 'isDownloading must be true during execution');
                    await new Promise(r => setTimeout(r, 50));
                    return mockResult;
                }
            }
        };

        assert.strictEqual(vm.isDownloading, false, 'isDownloading starts false');
        const startPromise = vm.startDownload(
            [{ title: '강의1', pageUrl: 'http://foo', index: 0 }],
            false,
            'id',
            'pw',
            '과목'
        );

        // Attempt second concurrent download
        await assert.rejects(
            async () => {
                await vm.startDownload(
                    [{ title: '강의2', pageUrl: 'http://foo2', index: 1 }],
                    false,
                    'id',
                    'pw',
                    '과목'
                );
            },
            /이미 다운로드 작업이 진행 중입니다/
        );

        const result = await startPromise;
        assert.strictEqual(isBridgeCalled, true);
        assert.deepStrictEqual(result, mockResult);
        assert.strictEqual(vm.isDownloading, false, 'isDownloading resets to false after completion');
    });

    it('5. Actual handleDownloadResult in renderer: full success triggers alert, partial failure/cancel does NOT trigger alert', () => {
        let alertMsg: string | null = null;
        let progressVisible: boolean | null = null;
        const logs: { msg: string; type: string }[] = [];

        const resetSpies = () => {
            alertMsg = null;
            progressVisible = null;
            logs.length = 0;
        };

        const callbacks = {
            onAlert: (msg: string) => { alertMsg = msg; },
            onLog: (msg: string, type: 'info' | 'error' | 'warning') => { logs.push({ msg, type }); },
            onProgressUpdate: () => { /* noop */ },
            onContainerVisibility: (visible: boolean) => { progressVisible = visible; }
        };

        // Case A: Full success -> alert called, container hidden
        resetSpies();
        handleDownloadResult(
            { total: 2, successCount: 2, failureCount: 0, canceledCount: 0, failedItems: [], isCanceled: false },
            callbacks
        );
        assert.strictEqual(alertMsg, '모든 작업이 완료되었습니다.', 'Full success must trigger alert');
        assert.strictEqual(progressVisible, false, 'Full success hides progress container');

        // Case B: Partial failure -> alert NOT called, container kept visible
        resetSpies();
        handleDownloadResult(
            { total: 2, successCount: 1, failureCount: 1, canceledCount: 0, failedItems: [{ index: 1, title: '2강' }], isCanceled: false },
            callbacks
        );
        assert.strictEqual(alertMsg, null, 'Partial failure must NEVER trigger completion alert');
        assert.strictEqual(progressVisible, true, 'Partial failure keeps progress container visible');
        assert.ok(logs.some(l => l.type === 'warning' && l.msg.includes('부분 완료')));

        // Case C: Canceled -> alert NOT called, container kept visible
        resetSpies();
        handleDownloadResult(
            { total: 2, successCount: 1, failureCount: 0, canceledCount: 1, failedItems: [{ index: 1, title: '2강' }], isCanceled: true },
            callbacks
        );
        assert.strictEqual(alertMsg, null, 'Cancellation must NEVER trigger completion alert');
        assert.strictEqual(progressVisible, true, 'Cancellation keeps progress container visible');
        assert.ok(logs.some(l => l.type === 'warning' && l.msg.includes('취소됨')));
    });

    it('6. MP3 conversion failure must be reflected in failureCount and failedItems', async () => {
        const baseDir = path.join(testTmpDir, 'mp3_fail_test');
        const lectureList = [
            {
                title: '오디오없는강의',
                videoUrl: `${serverUrl}/no_audio.mp4`, // passes video validation, fails mp3 conversion
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        const result = await downloadVideos(
            lectureList as unknown as import('../src/browser.ts').VideoInfo[],
            baseDir,
            undefined,
            undefined,
            { subjectName: 'MP3테스트', shouldConvert: true }
        );

        assert.strictEqual(result.total, 1);
        assert.strictEqual(result.successCount, 0, 'successCount must be 0 when MP3 conversion fails');
        assert.strictEqual(result.failureCount, 1, 'failureCount must be 1 on MP3 conversion failure');
        assert.ok(result.failedItems.some(f => f.title === '오디오없는강의' && (f.reason?.includes('MP3 변환') || f.reason?.includes('fail'))));
    });

    it('7. Prefix collision (1강 vs 10강) must be accurately mapped without false success', async () => {
        const baseDir = path.join(testTmpDir, 'prefix_collision_test');
        const lectureList = [
            {
                title: '1강',
                videoUrl: `${serverUrl}/corrupt.mp4`, // fails
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            },
            {
                title: '10강',
                videoUrl: `${serverUrl}/video.mp4`, // succeeds
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        const result = await downloadVideos(
            lectureList as unknown as import('../src/browser.ts').VideoInfo[],
            baseDir,
            undefined,
            undefined,
            { subjectName: '수학', shouldConvert: false }
        );

        assert.strictEqual(result.total, 2);
        assert.strictEqual(result.successCount, 1, 'Only 10강 should succeed');
        assert.strictEqual(result.failureCount, 1, '1강 should fail');
        assert.strictEqual(result.failedItems.length, 1);
        assert.strictEqual(result.failedItems[0].title, '1강', '1강 must be marked as failed, not 10강');
        assert.strictEqual(result.failedItems[0].index, 0);
    });

    it('8. FFmpeg 시작 뒤 취소하면 정확히 한 번 종료하고, 재시도ㆍMP3 변환 없이 임시 폴더와 abort listener를 정리한다', async () => {
        const baseDir = path.join(testTmpDir, 'ffmpeg_abort_test');
        const controller = new AbortController();
        let retryCount = 0;
        let killCount = 0;
        let resolveFfmpegStarted!: () => void;
        const ffmpegStarted = new Promise<void>((resolve) => { resolveFfmpegStarted = resolve; });
        const abortListenerCountBefore = getEventListeners(controller.signal, 'abort').length;
        const originalSave = ffmpeg.prototype.save;
        const originalKill = ffmpeg.prototype.kill;
        ffmpeg.prototype.save = function(output: string) {
            this.once('start', resolveFfmpegStarted);
            return originalSave.call(this, output);
        };
        ffmpeg.prototype.kill = function(signal?: string) {
            killCount++;
            return originalKill.call(this, signal);
        };

        try {
            const downloadPromise = downloadVideos(
                [
                    {
                        title: 'FFmpeg취소테스트',
                        videoUrl: `${serverUrl}/slow_download.mp4`,
                        refererUrl: 'https://klas.kw.ac.kr',
                        cookies: ''
                    }
                ] as unknown as import('../src/browser.ts').VideoInfo[],
                baseDir,
                (status) => {
                    if (status.includes('재시도')) retryCount++;
                },
                controller.signal,
                { subjectName: '취소과목', shouldConvert: true }
            );

            await ffmpegStarted;
            await slowRequest;
            controller.abort();

            const result = await downloadPromise;

            await new Promise<void>((resolve, reject) => {
                const resources = [...slowStreams, ...slowSockets];
                const timeout = setTimeout(() => {
                    cleanup();
                    reject(new Error('FFmpeg abort 뒤 slow HTTP 연결이 닫히지 않았습니다.'));
                }, 1000);
                const cleanup = () => {
                    clearTimeout(timeout);
                    for (const stream of slowStreams) stream.off('close', onClose);
                    for (const socket of slowSockets) socket.off('close', onClose);
                };
                const onClose = () => {
                    if (slowStreams.size === 0 && slowSockets.size === 0) {
                        cleanup();
                        resolve();
                    }
                };
                for (const resource of resources) resource.once('close', onClose);
                onClose();
            });
            assert.strictEqual(slowStreams.size, 0, 'Slow response stream must close after abort');
            assert.strictEqual(slowSockets.size, 0, 'Slow request socket must close after abort');

            assert.strictEqual(result.isCanceled, true, 'Result must be canceled');
            assert.strictEqual(result.canceledCount, 1, 'canceledCount must be 1');
            assert.strictEqual(result.successCount, 0, 'successCount must be 0');
            assert.strictEqual(result.failureCount, 0, 'failureCount must be 0');
            assert.strictEqual(retryCount, 0, 'No retries should be initiated after cancellation');
            assert.strictEqual(killCount, 1, 'Abort must kill the active FFmpeg command exactly once');

            const convertedDir = path.join(baseDir, 'converted_mp3s');
            const mp3Count = fs.existsSync(convertedDir) ? fs.readdirSync(convertedDir).length : 0;
            assert.strictEqual(mp3Count, 0, 'MP3 conversion must NOT be executed on canceled downloads');
            assert.strictEqual(fs.readdirSync(path.join(baseDir, 'downloads')).some((name) => name.startsWith('.tmp_run_')), false, 'Run temp directory must be removed');
            assert.strictEqual(getEventListeners(controller.signal, 'abort').length, abortListenerCountBefore, 'Abort listener must be removed after completion');
            assert.strictEqual(slowStreams.size, 0, 'Abort must close every slow response stream before suite cleanup');
            assert.strictEqual(slowSockets.size, 0, 'Abort must close every slow response socket before suite cleanup');
        } finally {
            ffmpeg.prototype.save = originalSave;
            ffmpeg.prototype.kill = originalKill;
        }
    });

    it('9. 승격 직전 검증 중 취소되면 최종 파일로 이동하지 않고 성공으로 집계하지 않는다', async () => {
        const baseDir = path.join(testTmpDir, 'finalize_validation_abort_test');
        const controller = new AbortController();
        const originalFfprobe = ffmpeg.ffprobe;
        let validationCount = 0;
        const createFfmpeg = () => {
            const handlers = new Map<string, (...args: unknown[]) => void>();
            const command = {
                inputOptions: () => command,
                outputOptions: () => command,
                on: (event: string, handler: (...args: unknown[]) => void) => {
                    handlers.set(event, handler);
                    return command;
                },
                save: (outputPath: string) => {
                    fs.copyFileSync(sampleVideoPath, outputPath);
                    queueMicrotask(() => {
                        handlers.get('start')?.('fake ffmpeg');
                        handlers.get('end')?.();
                    });
                    return command;
                },
                kill: () => command
            };
            return command as unknown as ReturnType<typeof ffmpeg>;
        };

        ffmpeg.ffprobe = function(filePath: string, callback: Parameters<typeof ffmpeg.ffprobe>[1]) {
            validationCount++;
            if (validationCount === 3) controller.abort();
            return originalFfprobe.call(this, filePath, callback);
        } as typeof ffmpeg.ffprobe;

        try {
            const result = await downloadVideos(
                [{ title: '승격직전취소', videoUrl: 'fake://video', refererUrl: '', cookies: '' }],
                baseDir,
                undefined,
                controller.signal,
                { subjectName: '취소과목', shouldConvert: false, deps: { createFfmpeg } }
            );

            assert.strictEqual(validationCount, 3, '승격 직전 검증에서 취소를 발생시켜야 한다');
            assert.strictEqual(result.isCanceled, true);
            assert.strictEqual(result.successCount, 0, '취소된 항목은 성공으로 집계하면 안 된다');
            assert.strictEqual(result.canceledCount, 1);
            assert.strictEqual(fs.existsSync(path.join(baseDir, 'downloads', '[취소과목]_승격직전취소.mp4')), false, '취소 후 최종 파일을 만들면 안 된다');
        } finally {
            ffmpeg.ffprobe = originalFfprobe;
        }
    });

    it('10. FFmpeg 프로세스 생성 전 취소는 start에서 종료되어 후속 작업을 막는다', async () => {
        const baseDir = path.join(testTmpDir, 'pre_start_abort_test');
        const controller = new AbortController();
        let started = false;
        let killAfterStartCount = 0;
        const createFfmpeg = () => {
            const handlers = new Map<string, (...args: unknown[]) => void>();
            const command = {
                inputOptions: () => command,
                outputOptions: () => command,
                on: (event: string, handler: (...args: unknown[]) => void) => {
                    handlers.set(event, handler);
                    return command;
                },
                save: () => {
                    queueMicrotask(() => {
                        started = true;
                        handlers.get('start')?.('fake ffmpeg');
                    });
                    return command;
                },
                kill: () => {
                    if (started) {
                        killAfterStartCount++;
                        handlers.get('error')?.(new Error('SIGKILL'));
                    }
                    return command;
                }
            };
            return command as unknown as ReturnType<typeof ffmpeg>;
        };

        const downloadPromise = downloadVideos(
            [{ title: '시작전취소', videoUrl: 'fake://video', refererUrl: '', cookies: '' }],
            baseDir,
            undefined,
            controller.signal,
            { subjectName: '취소과목', shouldConvert: false, deps: { createFfmpeg } }
        );
        controller.abort();
        const result = await Promise.race([
            downloadPromise,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('start 전 취소 뒤 다운로드가 종료되지 않았습니다.')), 200))
        ]);

        assert.strictEqual(killAfterStartCount, 1, 'start 뒤 생성된 FFmpeg 프로세스를 종료해야 한다');
        assert.strictEqual(result.isCanceled, true);
        assert.strictEqual(result.successCount, 0);
        assert.strictEqual(result.canceledCount, 1);
        assert.strictEqual(fs.existsSync(path.join(baseDir, 'downloads', '[취소과목]_시작전취소.mp4')), false, '후속 승격을 시작하면 안 된다');
    });

    it('11. pageUrl 추출의 pending goto와 HEAD는 취소되고 page를 각각 한 번 닫으며 하위 FFmpeg를 시작하지 않는다', async () => {
        const headBaseDir = path.join(testTmpDir, 'extract_head_abort_test');
        const headController = new AbortController();
        let headInitPageClosedCount = 0;
        let headExtractionPageClosedCount = 0;
        let headRequestListenerRemoved = false;
        let headFfmpegCreateCount = 0;
        let headRequestListener: ((request: unknown) => void) | undefined;
        let resolveHeadRequested!: () => void;
        const headRequested = new Promise<void>((resolve) => { resolveHeadRequested = resolve; });
        const originalFetch = globalThis.fetch;

        const headMockFrame = {
            url: () => 'http://test/frame',
            evaluate: async () => null
        };
        const headInitPage = {
            close: async () => { headInitPageClosedCount++; }
        };
        const headExtractionPage = {
            setRequestInterception: async () => undefined,
            on: (event: string, listener: (request: unknown) => void) => {
                if (event === 'request') headRequestListener = listener;
            },
            off: (event: string, listener: (request: unknown) => void) => {
                if (event === 'request' && listener === headRequestListener) headRequestListenerRemoved = true;
            },
            goto: async (_url: string, options: { signal?: AbortSignal }) => {
                assert.strictEqual(options.signal, headController.signal, 'page.goto must receive the caller AbortSignal');
                return null;
            },
            frames: () => [],
            mainFrame: () => headMockFrame,
            evaluate: async () => 'https://media.example/contents1/course/lesson/contents/',
            cookies: async () => [],
            close: async () => { headExtractionPageClosedCount++; }
        };
        const headMockBrowser = {
            newPage: async () => headInitPageClosedCount === 0 ? headInitPage : headExtractionPage,
            close: async () => { /* ignore */ }
        };

        globalThis.fetch = async (_input, init) => {
            assert.strictEqual(init?.method, 'HEAD', 'DOM fallback must reach its HEAD validation request');
            assert.strictEqual(init?.signal, headController.signal, 'HEAD validation must receive the caller AbortSignal');
            resolveHeadRequested();
            return await new Promise<Response>((_, reject) => {
                init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
            });
        };

        try {
            const headDownloadPromise = downloadVideos(
                [
                    {
                        title: '추출취소강의',
                        pageUrl: 'http://test/extract',
                        index: 0
                    }
                ],
                headBaseDir,
                undefined,
                headController.signal,
                {
                    deps: {
                        launch: async () => headMockBrowser,
                        createFfmpeg: (input: string) => {
                            headFfmpegCreateCount++;
                            return ffmpeg(input);
                        }
                    }
                }
            );

            await headRequested;
            headController.abort();
            const headResult = await Promise.race([
                headDownloadPromise,
                new Promise<never>((_, reject) => setTimeout(() => reject(new Error('취소 결과 대기 시간 초과')), 1000))
            ]);

            assert.strictEqual(headResult.isCanceled, true, 'HEAD 취소 결과는 canceled여야 한다');
            assert.strictEqual(headResult.canceledCount, 1, 'HEAD 취소 항목은 하나여야 한다');
            assert.strictEqual(headResult.successCount, 0, 'HEAD 취소는 성공이 아니어야 한다');
            assert.strictEqual(headInitPageClosedCount, 1, 'HEAD 사례의 초기화 page는 한 번만 닫혀야 한다');
            assert.strictEqual(headExtractionPageClosedCount, 1, 'HEAD 사례의 추출 page는 한 번만 닫혀야 한다');
            assert.strictEqual(headRequestListenerRemoved, true, 'HEAD 사례의 request listener는 finally에서 제거되어야 한다');
            assert.strictEqual(headFfmpegCreateCount, 0, 'HEAD 취소 뒤 하위 다운로드를 시작하면 안 된다');
        } finally {
            globalThis.fetch = originalFetch;
        }

        const gotoBaseDir = path.join(testTmpDir, 'extract_goto_abort_test');
        const gotoController = new AbortController();
        let gotoInitPageClosedCount = 0;
        let gotoExtractionPageClosedCount = 0;
        let gotoFetchCount = 0;
        let gotoFfmpegCreateCount = 0;
        let resolveGotoStarted!: () => void;
        const gotoStarted = new Promise<void>((resolve) => { resolveGotoStarted = resolve; });
        const gotoInitPage = {
            close: async () => { gotoInitPageClosedCount++; }
        };
        const gotoExtractionPage = {
            setRequestInterception: async () => undefined,
            on: () => undefined,
            off: () => undefined,
            goto: async (_url: string, options: { signal?: AbortSignal }) => {
                assert.strictEqual(options.signal, gotoController.signal, 'pending page.goto must receive the caller AbortSignal');
                resolveGotoStarted();
                return await new Promise<never>((_, reject) => {
                    options.signal?.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
                });
            },
            frames: () => [],
            mainFrame: () => ({ evaluate: async () => null }),
            evaluate: async () => null,
            cookies: async () => [],
            close: async () => { gotoExtractionPageClosedCount++; }
        };
        const gotoMockBrowser = {
            newPage: async () => gotoInitPageClosedCount === 0 ? gotoInitPage : gotoExtractionPage,
            close: async () => { /* ignore */ }
        };
        const gotoOriginalFetch = globalThis.fetch;
        globalThis.fetch = async () => {
            gotoFetchCount++;
            throw new Error('goto 취소 뒤 fetch가 호출되면 안 된다');
        };

        try {
            const gotoDownloadPromise = downloadVideos(
                [{ title: 'goto취소강의', pageUrl: 'http://test/goto-abort', index: 0 }],
                gotoBaseDir,
                undefined,
                gotoController.signal,
                {
                    deps: {
                        launch: async () => gotoMockBrowser,
                        createFfmpeg: (input: string) => {
                            gotoFfmpegCreateCount++;
                            return ffmpeg(input);
                        }
                    }
                }
            );

            await gotoStarted;
            gotoController.abort();
            const gotoResult = await Promise.race([
                gotoDownloadPromise,
                new Promise<never>((_, reject) => setTimeout(() => reject(new Error('goto 취소 결과 대기 시간 초과')), 1000))
            ]);

            assert.strictEqual(gotoResult.isCanceled, true, 'goto 취소 결과는 canceled여야 한다');
            assert.strictEqual(gotoResult.canceledCount, 1, 'goto 취소 항목은 하나여야 한다');
            assert.strictEqual(gotoResult.successCount, 0, 'goto 취소는 성공이 아니어야 한다');
            assert.strictEqual(gotoInitPageClosedCount, 1, 'goto 사례의 초기화 page는 한 번만 닫혀야 한다');
            assert.strictEqual(gotoExtractionPageClosedCount, 1, 'goto 사례의 추출 page는 한 번만 닫혀야 한다');
            assert.strictEqual(gotoFetchCount, 0, 'goto 취소 뒤 HEAD fallback을 시작하면 안 된다');
            assert.strictEqual(gotoFfmpegCreateCount, 0, 'goto 취소 뒤 하위 다운로드를 시작하면 안 된다');
        } finally {
            globalThis.fetch = gotoOriginalFetch;
        }
    });

    it('12. 동시 항목은 각 초기화 attempt를 공유하고, login 실패와 launch 실패에서 자원을 각각 정확히 닫는다', async () => {
        const baseDir = path.join(testTmpDir, 'init_fail_test');
        let launchCount = 0;
        let loginCount = 0;
        let pageClosedCount = 0;
        let browserClosedCount = 0;
        let markFirstLaunchStarted!: () => void;
        let allowFirstLaunch!: () => void;
        const firstLaunchStarted = new Promise<void>((resolve) => { markFirstLaunchStarted = resolve; });
        const firstLaunchMayResolve = new Promise<void>((resolve) => { allowFirstLaunch = resolve; });

        const mockPage = {
            close: async () => { pageClosedCount++; }
        };
        const mockBrowser = {
            newPage: async () => mockPage,
            close: async () => { browserClosedCount++; }
        };

        const mockLaunch = async () => {
            launchCount++;
            if (launchCount === 1) {
                markFirstLaunchStarted();
                await firstLaunchMayResolve;
            }
            return mockBrowser;
        };

        const mockLogin = async () => {
            loginCount++;
            throw new Error('로그인 인증 실패');
        };

        const downloadPromise = downloadVideos(
            [
                { title: '강의A', pageUrl: 'http://test/a', index: 0 },
                { title: '강의B', pageUrl: 'http://test/b', index: 1 }
            ],
            baseDir,
            undefined,
            undefined,
            {
                id: 'bad-id',
                pw: 'bad-pw',
                deps: {
                    launch: mockLaunch,
                    loginAndNavigate: mockLogin
                }
            }
        );

        await firstLaunchStarted;
        assert.strictEqual(launchCount, 1, 'Concurrent items must wait for the first pending launch attempt');
        allowFirstLaunch();
        const result = await downloadPromise;

        assert.strictEqual(loginCount, launchCount, 'Each retry attempt must share its one login attempt across concurrent items');
        assert.strictEqual(pageClosedCount, launchCount, 'Resolved launch followed by login failure must close its page');
        assert.strictEqual(browserClosedCount, launchCount, 'Resolved launch followed by login failure must close its browser');
        assert.strictEqual(result.failureCount, 2, 'Both items must fail due to initialization error');
        assert.strictEqual(result.successCount, 0, 'No item should succeed');
        assert.ok(result.failedItems.every(f => f.reason?.includes('로그인 인증 실패')));

        const pageCloseCountBeforeRejectedLaunch = pageClosedCount;
        const browserCloseCountBeforeRejectedLaunch = browserClosedCount;
        const launchRejected = await downloadVideos(
            [{ title: '강의C', pageUrl: 'http://test/c', index: 2 }],
            path.join(testTmpDir, 'launch_reject_test'),
            undefined,
            undefined,
            {
                deps: {
                    launch: async () => { throw new Error('브라우저 실행 실패'); },
                    loginAndNavigate: mockLogin
                }
            }
        );
        assert.strictEqual(pageClosedCount, pageCloseCountBeforeRejectedLaunch, 'Launch rejection must close zero pages');
        assert.strictEqual(browserClosedCount, browserCloseCountBeforeRejectedLaunch, 'Launch rejection must close zero browsers');
        assert.strictEqual(launchRejected.failureCount, 1, 'Launch rejection must fail its item');
    });
});
