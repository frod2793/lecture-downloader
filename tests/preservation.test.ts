import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import ffmpeg from 'fluent-ffmpeg';
import { downloadVideos, validateDownload, getUniqueFilePath } from '../src/browser.ts';

const projectRoot = path.resolve(import.meta.dirname, '..');
const ffmpegBinary = path.join(projectRoot, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const ffprobeBinary = path.join(projectRoot, 'bin', process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');

if (fs.existsSync(ffmpegBinary)) {
    ffmpeg.setFfmpegPath(ffmpegBinary);
}
if (fs.existsSync(ffprobeBinary)) {
    ffmpeg.setFfprobePath(ffprobeBinary);
}

describe('P0-1 Download Preservation & Isolation Tests', () => {
    let testTmpDir: string;
    let server: http.Server;
    let serverUrl: string;
    let sampleVideoPath: string;

    before(async () => {
        // Create a temporary workspace for tests
        testTmpDir = fs.mkdtempSync(path.join(projectRoot, 'tests', '.tmp_test_'));
        sampleVideoPath = path.join(testTmpDir, 'sample_valid.mp4');

        // Generate a real 1-second tiny valid mp4 using bin/ffmpeg (~5KB)
        execSync(`"${ffmpegBinary}" -y -f lavfi -i testsrc=duration=1:size=160x120:rate=1 -f lavfi -i anullsrc=duration=1:channel_layout=stereo:sample_rate=44100 -c:v libx264 -c:a aac "${sampleVideoPath}"`, {
            stdio: 'ignore'
        });

        // Start a local HTTP server to serve the video
        await new Promise<void>((resolve) => {
            server = http.createServer((req, res) => {
                if (req.url === '/video.mp4') {
                    res.writeHead(200, { 'Content-Type': 'video/mp4' });
                    fs.createReadStream(sampleVideoPath).pipe(res);
                } else if (req.url === '/corrupt.mp4') {
                    res.writeHead(200, { 'Content-Type': 'video/mp4' });
                    res.end(Buffer.from('corrupt non-video payload'));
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
        });
    });

    after(() => {
        if (server) server.close();
        if (fs.existsSync(testTmpDir)) {
            fs.rmSync(testTmpDir, { recursive: true, force: true });
        }
    });

    it('1. validateDownload should accept valid videos smaller than 5MB and reject corrupt files', async () => {
        const stats = fs.statSync(sampleVideoPath);
        assert.ok(stats.size < 5 * 1024 * 1024, 'Sample video is smaller than 5MB');

        const isValid = await validateDownload(sampleVideoPath);
        assert.strictEqual(isValid, true, 'Valid <5MB video must pass validation');

        const corruptPath = path.join(testTmpDir, 'corrupt.mp4');
        fs.writeFileSync(corruptPath, 'corrupted data content');
        const isCorruptValid = await validateDownload(corruptPath);
        assert.strictEqual(isCorruptValid, false, 'Corrupt file must fail validation');
    });

    it('2. getUniqueFilePath should generate numeric suffix (1), (2) without overwriting existing files', () => {
        const dir = path.join(testTmpDir, 'unique_test');
        fs.mkdirSync(dir, { recursive: true });

        const firstPath = getUniqueFilePath(dir, 'test_file', '.mp4');
        assert.strictEqual(firstPath, path.join(dir, 'test_file.mp4'));
        fs.writeFileSync(firstPath, 'first');

        const secondPath = getUniqueFilePath(dir, 'test_file', '.mp4');
        assert.strictEqual(secondPath, path.join(dir, 'test_file (1).mp4'));
        fs.writeFileSync(secondPath, 'second');

        const thirdPath = getUniqueFilePath(dir, 'test_file', '.mp4');
        assert.strictEqual(thirdPath, path.join(dir, 'test_file (2).mp4'));
        fs.writeFileSync(thirdPath, 'third');

        // Verify existing contents are untouched
        assert.strictEqual(fs.readFileSync(firstPath, 'utf8'), 'first');
        assert.strictEqual(fs.readFileSync(secondPath, 'utf8'), 'second');
        assert.strictEqual(fs.readFileSync(thirdPath, 'utf8'), 'third');
    });

    it('3. downloadVideos should preserve existing files on collision with numeric suffix and retain original hash', async () => {
        const baseDir = path.join(testTmpDir, 'run_collision');
        const downloadsDir = path.join(baseDir, 'downloads');
        fs.mkdirSync(downloadsDir, { recursive: true });

        // Pre-create an existing file that would have the exact same final name
        // Final name for subject "운영체제" and title "1강" is "[운영체제]_1강.mp4"
        const existingFilePath = path.join(downloadsDir, '[운영체제]_1강.mp4');
        const originalContent = 'PRE_EXISTING_IMPORTANT_LECTURE_CONTENT';
        fs.writeFileSync(existingFilePath, originalContent, 'utf8');
        const originalHash = crypto.createHash('sha256').update(fs.readFileSync(existingFilePath)).digest('hex');

        const lectureList = [
            {
                title: '1강',
                videoUrl: `${serverUrl}/video.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        await downloadVideos(lectureList as unknown as (import('../src/browser.ts').VideoInfo)[], baseDir, undefined, undefined, {
            subjectName: '운영체제',
            shouldConvert: false
        });

        // 1) Verify existing file content and hash are identical (preserved!)
        assert.ok(fs.existsSync(existingFilePath), 'Original file must still exist');
        const currentHash = crypto.createHash('sha256').update(fs.readFileSync(existingFilePath)).digest('hex');
        assert.strictEqual(currentHash, originalHash, 'Original file hash must be preserved unchanged');

        // 2) Verify new file was saved with numeric suffix
        const suffixedFilePath = path.join(downloadsDir, '[운영체제]_1강 (1).mp4');
        assert.ok(fs.existsSync(suffixedFilePath), 'New file must be saved with numeric suffix [운영체제]_1강 (1).mp4');
        assert.notStrictEqual(fs.readFileSync(suffixedFilePath, 'utf8'), originalContent);
    });

    it('4. downloadVideos should use a run-specific temp directory and clean it up, not polluting downloads', async () => {
        const baseDir = path.join(testTmpDir, 'run_temp_check');
        const downloadsDir = path.join(baseDir, 'downloads');

        const lectureList = [
            {
                title: '2강',
                videoUrl: `${serverUrl}/video.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        await downloadVideos(lectureList as unknown as (import('../src/browser.ts').VideoInfo)[], baseDir, undefined, undefined, {
            subjectName: '네트워크',
            shouldConvert: false
        });

        // The final promoted file should exist
        assert.ok(fs.existsSync(path.join(downloadsDir, '[네트워크]_2강.mp4')));

        // No leftover generic temporary files like "lecture_01.mp4" or temp directories in downloads
        const filesInDownloads = fs.readdirSync(downloadsDir);
        assert.ok(!filesInDownloads.includes('lecture_01.mp4'), 'lecture_01.mp4 must not remain in downloadsDir');
        assert.ok(!filesInDownloads.some(f => f.startsWith('.tmp_run_')), 'run-specific temp dir must be cleaned up');
    });

    it('5. downloadVideos should only convert verified files from THIS run to MP3, not unrelated pre-existing MP4s', async () => {
        const baseDir = path.join(testTmpDir, 'run_selective_convert');
        const downloadsDir = path.join(baseDir, 'downloads');
        fs.mkdirSync(downloadsDir, { recursive: true });

        // Pre-existing unrelated MP4 in downloads directory
        const unrelatedMp4 = path.join(downloadsDir, 'unrelated_old_video.mp4');
        fs.copyFileSync(sampleVideoPath, unrelatedMp4);

        const lectureList = [
            {
                title: '3강',
                videoUrl: `${serverUrl}/video.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        await downloadVideos(lectureList as unknown as (import('../src/browser.ts').VideoInfo)[], baseDir, undefined, undefined, {
            subjectName: '자료구조',
            shouldConvert: true
        });

        const convertedDir = path.join(baseDir, 'converted_mp3s');
        assert.ok(fs.existsSync(convertedDir), 'converted_mp3s dir must exist');

        // Only the downloaded video from this run should be converted
        assert.ok(fs.existsSync(path.join(convertedDir, '[자료구조]_3강.mp3')), 'Promoted lecture from this run must be converted to MP3');

        // Unrelated pre-existing MP4 must NOT be converted
        assert.ok(!fs.existsSync(path.join(convertedDir, 'unrelated_old_video.mp3')), 'Unrelated pre-existing MP4 must NOT be converted to MP3');
    });

    it('6. Failed or canceled downloads must NOT be promoted to final destination', async () => {
        const baseDir = path.join(testTmpDir, 'run_fail_not_promoted');
        const downloadsDir = path.join(baseDir, 'downloads');

        const lectureList = [
            {
                title: '실패강의',
                videoUrl: `${serverUrl}/corrupt.mp4`, // returns corrupt data that fails validation
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        await downloadVideos(lectureList as unknown as (import('../src/browser.ts').VideoInfo)[], baseDir, undefined, undefined, {
            subjectName: '테스트과목',
            shouldConvert: true
        });

        // The corrupt file should NEVER be promoted to downloadsDir
        if (fs.existsSync(downloadsDir)) {
            const files = fs.readdirSync(downloadsDir);
            assert.ok(!files.some(f => f.includes('실패강의')), 'Failed download must NOT be promoted to downloadsDir');
        }

        // converted_mp3s should either not exist or have no converted file
        const convertedDir = path.join(baseDir, 'converted_mp3s');
        if (fs.existsSync(convertedDir)) {
            const mp3Files = fs.readdirSync(convertedDir);
            assert.ok(!mp3Files.some(f => f.includes('실패강의')), 'Failed download must NOT be converted to MP3');
        }
    });

    it('7. Canceled download with AbortSignal should not promote files and clean up temp dir', async () => {
        const baseDir = path.join(testTmpDir, 'run_abort_test');
        const downloadsDir = path.join(baseDir, 'downloads');

        const controller = new AbortController();
        controller.abort();

        const lectureList = [
            {
                title: '취소강의',
                videoUrl: `${serverUrl}/video.mp4`,
                refererUrl: 'https://klas.kw.ac.kr',
                cookies: ''
            }
        ];

        await downloadVideos(lectureList as unknown as (import('../src/browser.ts').VideoInfo)[], baseDir, undefined, controller.signal, {
            subjectName: '취소과목',
            shouldConvert: true
        });

        if (fs.existsSync(downloadsDir)) {
            const files = fs.readdirSync(downloadsDir);
            assert.ok(!files.some(f => f.includes('취소강의')), 'Aborted download must not promote any file');
            assert.ok(!files.some(f => f.startsWith('.tmp_run_')), 'Aborted download must clean up temp dir');
        }
    });

    it('8. validateDownload should return false whenever ffprobe encounters an error or fails', async () => {
        // 1. Missing ffprobe ("Cannot find ffprobe") must return false, never fallback to size > 0
        ffmpeg.setFfprobePath('');
        try {
            const missingResult = await validateDownload(sampleVideoPath);
            assert.strictEqual(missingResult, false, 'Missing ffprobe must return false even if size > 0');
        } finally {
            ffmpeg.setFfprobePath(ffprobeBinary);
        }

        // 2. Corrupted video that causes ffprobe parsing error must return false
        const brokenPath = path.join(testTmpDir, 'broken_nonvideo.mp4');
        fs.writeFileSync(brokenPath, Buffer.alloc(1024 * 1024, 0x7f)); // 1MB non-video payload
        const brokenResult = await validateDownload(brokenPath);
        assert.strictEqual(brokenResult, false, 'Broken media causing ffprobe error must return false');
    });
});
