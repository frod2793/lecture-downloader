import ffmpeg from 'fluent-ffmpeg';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	DEFAULT_EMBEDDED_LLM_ID,
	DEFAULT_WHISPER_PRESET,
	downloadEmbeddedLlmModel,
	downloadWhisperModel,
	embeddedLlamaManager,
	getEmbeddedLlmPath,
	getWhisperModelsDir,
	isEmbeddedLlmModelId,
	resolveBundledBinary,
} from './localRuntime';
import {
	LocalModelListDTO,
	LocalSttMode,
	ModelDownloadProgressDTO,
	ModelDownloadResultDTO,
	SummaryProgressDTO,
	SummaryRequestOptions,
	SummaryResultDTO,
	SummaryTargetFileDTO,
} from './models/SummaryDTO';

export { downloadWhisperModel };

const SUPPORTED_MEDIA_EXTENSIONS = new Set(['.mp4', '.mp3', '.m4a', '.wav']);
const SUPPORTED_TEXT_EXTENSIONS = new Set(['.txt', '.srt', '.vtt']);
const WHISPER_MAX_BYTES = 20 * 1024 * 1024;
const WHISPER_SEGMENT_SECONDS = 900;
const LOCAL_TRANSCRIPT_CHUNK_CHARS = 15000;

interface GeminiFileResource {
	name?: string;
	uri?: string;
	state?: string;
	mimeType?: string;
	error?: { message?: string };
}

interface GeminiGenerateResponse {
	candidates?: Array<{
		content?: {
			parts?: Array<{ text?: string; thought?: boolean }>;
		};
	}>;
	error?: { message?: string };
}

interface GeminiModelsResponse {
	models?: Array<{
		name?: string;
		supportedGenerationMethods?: string[];
	}>;
	error?: { message?: string };
}

interface OpenAIChatResponse {
	choices?: Array<{
		message?: { content?: string };
	}>;
	error?: { message?: string };
}

interface OllamaTagsResponse {
	models?: Array<{ name?: string; model?: string }>;
}

interface OllamaChatResponse {
	message?: { content?: string };
	error?: string;
}

interface OpenAIModelsResponse {
	data?: Array<{ id?: string }>;
}

function sanitizeSummaryFilename(name: string): string {
	return name.replace(/[<>:"/\\|?*]/g, '_').trim();
}

function normalizeBaseUrl(rawUrl: string | undefined, fallback: string): string {
	return (rawUrl?.trim() || fallback).replace(/\/+$/, '');
}

function getSummaryOutputPath(filePath: string, outputDir?: string): string {
	const baseName = sanitizeSummaryFilename(path.parse(filePath).name);
	const summariesDir = outputDir
		? path.join(outputDir, 'summaries')
		: path.join(path.dirname(filePath), 'summaries');
	return path.join(summariesDir, `${baseName}_요약.md`);
}

function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		throw new Error('Aborted');
	}
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('Aborted'));
			return;
		}
		const timer = setTimeout(() => {
			if (signal) signal.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		const onAbort = () => {
			clearTimeout(timer);
			reject(new Error('Aborted'));
		};
		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}
	});
}

function readTranscriptFile(filePath: string): string {
	const raw = fs.readFileSync(filePath, 'utf-8');
	const ext = path.extname(filePath).toLowerCase();
	if (ext === '.txt') {
		return raw.trim();
	}
	return raw
		.replace(/\r\n/g, '\n')
		.split('\n')
		.filter((line) => {
			const trimmed = line.trim();
			if (!trimmed || trimmed === 'WEBVTT') return false;
			if (/^\d+$/.test(trimmed)) return false;
			if (/\d{2}:\d{2}[:.]\d{2}/.test(trimmed) && trimmed.includes('-->')) {
				return false;
			}
			return true;
		})
		.join('\n')
		.trim();
}

const LOCAL_SUMMARY_SYSTEM_PROMPT = [
	'당신은 대학 강의 내용을 한국어 Markdown 학습 노트로 작성하는 엔진입니다.',
	'규칙:',
	'1. 오직 강의에서 실제로 다룬 내용과 개념만 사실에 기반해 정리하세요.',
	'2. 칭찬, 평가, 인사말, 조언, 서론/결론 메타 코멘트("정리 정말 훌륭합니다" 등)를 절대 쓰지 마세요.',
	'3. 중국어(한자)나 일본어를 섞지 말고 자연스러운 한국어와 필요한 영어 원어만 사용하세요.',
].join('\n');

function buildSummaryPrompt(lectureTitle: string, transcript?: string): string {
	const header = [
		`다음은 대학 온라인 강의 "${lectureTitle}"의 내용입니다.`,
		'학생이 복습과 시험 대비에 바로 활용할 수 있도록 한국어 Markdown 형식으로 핵심 내용을 체계적으로 정리하세요.',
		'평가, 칭찬, 인사말, 서론 없이 오직 한국어 Markdown 학습 노트 본문만 작성하세요. 중국어(한자)는 사용하지 말고, 반드시 `# ${lectureTitle}`로 시작하세요.',
		'',
		'반드시 아래 섹션 구조를 따라 작성하세요:',
		`# ${lectureTitle}`,
		'## 1. 한눈에 보는 핵심 요약',
		'(강의의 주제와 핵심 결론을 3~5줄로 요약)',
		'## 2. 주요 개념 및 상세 정리',
		'(주제별 소제목 또는 불릿 포인트로 개념, 원리, 예시를 빠짐없이 정리)',
		'## 3. 중요 키워드 및 용어 정리',
		'(핵심 용어와 정의를 알기 쉽게 정리)',
		'## 4. 시험/복습 체크포인트',
		'(복습 시 꼭 확인해야 할 질문 또는 포인트 3~5개)',
	];

	if (transcript) {
		header.push(
			'',
			'---',
			'[강의 내용 / 전사 텍스트]',
			transcript,
			'---',
			`주의: 위 텍스트를 평가하거나 칭찬하지 말고, 반드시 "# ${lectureTitle}"로 시작하는 한국어 Markdown 학습 노트만 출력하세요.`,
		);
	} else {
		header.push('', '첨부된 강의 오디오 전체를 듣고 빠짐없이 정리해주세요.');
	}

	return header.join('\n');
}

function buildChunkExtractPrompt(
	lectureTitle: string,
	chunkIndex: number,
	totalChunks: number,
	chunkText: string,
): string {
	return [
		`강의 "${lectureTitle}"의 ${chunkIndex + 1}/${totalChunks}번째 구간 전사 텍스트입니다.`,
		'이 구간에서 실제로 설명된 핵심 개념, 원리, 용어, 예시만 한국어 불릿 포인트(`- ...`) 6~12개로 사실 위주로 추출하세요.',
		'인사말, 칭찬, 평가, 복습 팁, 전사에 없는 추측은 절대 작성하지 마세요. 중국어(한자)를 쓰지 마세요.',
		'',
		'[전사 텍스트]',
		chunkText,
	].join('\n');
}

function buildCondensePartialsPrompt(
	lectureTitle: string,
	batchText: string,
): string {
	return [
		`다음은 강의 "${lectureTitle}"의 여러 구간에서 추출한 핵심 메모입니다.`,
		'중복된 내용은 합치고 서로 다른 핵심 개념·용어·예시는 빠뜨리지 말고 한국어 불릿 포인트(`- ...`)로 간결하게 통합하세요.',
		'메모를 평가하거나 칭찬하지 말고, 오직 정리된 불릿 포인트 목록만 출력하세요.',
		'',
		batchText,
	].join('\n');
}

function buildMergeSummaryPrompt(
	lectureTitle: string,
	notesText: string,
): string {
	return [
		`아래 자료는 강의 "${lectureTitle}"의 전체 구간에서 추출한 핵심 메모 모음입니다.`,
		'이 메모들은 학생이 작성한 답안이 아니므로 절대 평가·칭찬·피드백("정리 정말 훌륭합니다" 등)을 하지 마세요.',
		`아래 메모들을 하나의 완성된 한국어 Markdown 학습 노트로 통합하세요. 반드시 "# ${lectureTitle}"로 시작하고, 다음 4개 섹션을 모두 작성하세요.`,
		'',
		`# ${lectureTitle}`,
		'## 1. 한눈에 보는 핵심 요약',
		'(강의 전체의 주제와 핵심 결론을 3~5줄로 요약)',
		'## 2. 주요 개념 및 상세 정리',
		'(주제별 소제목 `### ...`과 불릿 포인트로 개념, 원리, 예시를 빠짐없이 정리)',
		'## 3. 중요 키워드 및 용어 정리',
		'(핵심 용어와 정의를 `- **용어**: 설명` 형식으로 정리)',
		'## 4. 시험/복습 체크포인트',
		'(복습 시 꼭 확인해야 할 질문 또는 포인트 3~5개)',
		'',
		'---',
		'[구간별 추출 메모]',
		notesText,
		'---',
		`주의: 위 메모를 칭찬하거나 평가하지 말고, 오직 "# ${lectureTitle}"로 시작하는 한국어 Markdown 학습 노트 본문만 출력하세요.`,
	].join('\n');
}

function cleanSummaryOutput(raw: string, lectureTitle: string): string {
	let text = raw.trim();
	const fenceMatch = text.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i);
	if (fenceMatch) {
		text = fenceMatch[1].trim();
	}

	const headingIdx = text.search(/^#{1,2}\s+/m);
	if (headingIdx > 0 && headingIdx < 400) {
		text = text.slice(headingIdx).trim();
	}

	if (!text.startsWith('# ')) {
		const h2Idx = text.search(/^##\s+/m);
		if (h2Idx >= 0) {
			text = `# ${lectureTitle}\n\n${text.slice(h2Idx).trim()}`;
		}
	}

	return text;
}

function isValidSummaryMarkdown(text: string): boolean {
	if (!text || text.length < 200) return false;
	const metaPraisePattern =
		/^(정리\s*정말|정말\s*훌륭|훌륭한\s*(정리|노트)|잘\s*정리|좋은\s*(정리|노트)|완벽한\s*노트)/;
	if (metaPraisePattern.test(text.trim())) {
		return false;
	}
	const sectionMatches = text.match(/^##\s+/gm);
	return Boolean(sectionMatches && sectionMatches.length >= 2);
}

function buildFallbackMarkdownFromPartials(
	lectureTitle: string,
	partials: string[],
): string {
	const cleaned = partials
		.map((p) => p.replace(/^\[구간 \d+\]\s*/m, '').trim())
		.filter(Boolean);
	return [
		`# ${lectureTitle}`,
		'',
		'## 1. 한눈에 보는 핵심 요약',
		`강의 "${lectureTitle}"의 구간별 핵심 내용을 정리한 노트입니다.`,
		'',
		'## 2. 주요 개념 및 상세 정리',
		...cleaned.map((section, idx) => `### 구간 ${idx + 1}\n${section}`),
	].join('\n\n');
}

function extractSpeechAudio(
	inputPath: string,
	tempDir: string,
	signal?: AbortSignal,
): Promise<string> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('Aborted'));
			return;
		}

		const outputPath = path.join(tempDir, 'speech.mp3');
		const command = ffmpeg(inputPath)
			.noVideo()
			.audioChannels(1)
			.audioFrequency(16000)
			.audioBitrate('64k')
			.toFormat('mp3')
			.on('end', () => resolve(outputPath))
			.on('error', (err: Error) => {
				if (signal?.aborted || err.message.includes('SIGKILL')) {
					reject(new Error('Aborted'));
				} else {
					reject(new Error(`오디오 추출 실패: ${err.message}`));
				}
			});

		const onAbort = () => command.kill('SIGKILL');
		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}
		command.save(outputPath);
	});
}

function extractSpeechWav(
	inputPath: string,
	tempDir: string,
	signal?: AbortSignal,
): Promise<string> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('Aborted'));
			return;
		}

		const outputPath = path.join(tempDir, 'speech.wav');
		const command = ffmpeg(inputPath)
			.noVideo()
			.audioChannels(1)
			.audioFrequency(16000)
			.audioCodec('pcm_s16le')
			.toFormat('wav')
			.on('end', () => resolve(outputPath))
			.on('error', (err: Error) => {
				if (signal?.aborted || err.message.includes('SIGKILL')) {
					reject(new Error('Aborted'));
				} else {
					reject(new Error(`WAV 오디오 추출 실패: ${err.message}`));
				}
			});

		const onAbort = () => command.kill('SIGKILL');
		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}
		command.save(outputPath);
	});
}

function splitAudioBySize(
	mp3Path: string,
	tempDir: string,
	maxBytes: number,
	segmentSeconds: number,
	prefix: string,
	signal?: AbortSignal,
): Promise<string[]> {
	const stats = fs.statSync(mp3Path);
	if (stats.size <= maxBytes) {
		return Promise.resolve([mp3Path]);
	}

	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('Aborted'));
			return;
		}

		const pattern = path.join(tempDir, `${prefix}_%03d.mp3`);
		const regex = new RegExp(`^${prefix}_\\d+\\.mp3$`);
		const command = ffmpeg(mp3Path)
			.outputOptions([
				'-f',
				'segment',
				'-segment_time',
				String(segmentSeconds),
				'-c',
				'copy',
			])
			.on('end', () => {
				const chunks = fs
					.readdirSync(tempDir)
					.filter((f) => regex.test(f))
					.sort()
					.map((f) => path.join(tempDir, f));
				if (chunks.length === 0) {
					reject(new Error('오디오 분할 결과가 생성되지 않았습니다.'));
				} else {
					resolve(chunks);
				}
			})
			.on('error', (err: Error) => {
				if (signal?.aborted || err.message.includes('SIGKILL')) {
					reject(new Error('Aborted'));
				} else {
					reject(new Error(`오디오 분할 실패: ${err.message}`));
				}
			});

		const onAbort = () => command.kill('SIGKILL');
		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}
		command.save(pattern);
	});
}

function splitAudioForWhisper(
	mp3Path: string,
	tempDir: string,
	signal?: AbortSignal,
): Promise<string[]> {
	return splitAudioBySize(
		mp3Path,
		tempDir,
		WHISPER_MAX_BYTES,
		WHISPER_SEGMENT_SECONDS,
		'chunk',
		signal,
	);
}

function buildMultipartBody(
	fields: Record<string, string>,
	fileFieldName: string,
	fileName: string,
	fileMimeType: string,
	fileBuffer: Buffer,
): { body: Buffer; contentType: string } {
	const boundary = `----KlasSummaryBoundary${Date.now().toString(16)}`;
	const parts: Buffer[] = [];

	for (const [key, value] of Object.entries(fields)) {
		parts.push(
			Buffer.from(
				`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
				'utf-8',
			),
		);
	}

	parts.push(
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="${fileFieldName}"; filename="${fileName}"\r\nContent-Type: ${fileMimeType}\r\n\r\n`,
			'utf-8',
		),
	);
	parts.push(fileBuffer);
	parts.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8'));

	return {
		body: Buffer.concat(parts),
		contentType: `multipart/form-data; boundary=${boundary}`,
	};
}

function findExecutable(name: string): string | null {
	const fileName = process.platform === 'win32' ? `${name}.exe` : name;
	const envDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
	const extraDirs =
		process.platform === 'win32'
			? []
			: [
					'/opt/homebrew/bin',
					'/usr/local/bin',
					path.join(os.homedir(), '.local', 'bin'),
				];

	for (const dir of [...envDirs, ...extraDirs]) {
		const candidate = path.join(dir, fileName);
		if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
			return candidate;
		}
	}
	return null;
}

function findWhisperGgmlModel(
	customPath?: string,
	extraDirs: string[] = [],
): string | null {
	const trimmed = customPath?.trim();
	if (trimmed && fs.existsSync(trimmed) && fs.statSync(trimmed).isFile()) {
		return trimmed;
	}

	const searchDirs = [
		...extraDirs,
		path.join(os.homedir(), 'whisper.cpp', 'models'),
		path.join(os.homedir(), '.cache', 'whisper'),
		'/opt/homebrew/share/whisper-cpp',
		'/usr/local/share/whisper-cpp',
		path.join(process.cwd(), 'models'),
	];

	const candidates: string[] = [];
	for (const dir of searchDirs) {
		if (!fs.existsSync(dir)) continue;
		try {
			const entries = fs.readdirSync(dir, { withFileTypes: true });
			for (const entry of entries) {
				if (
					entry.isFile() &&
					entry.name.startsWith('ggml-') &&
					entry.name.endsWith('.bin')
				) {
					candidates.push(path.join(dir, entry.name));
				}
			}
		} catch {
			// ignore unreadable directories
		}
	}

	if (candidates.length === 0) return null;
	const multilingual = candidates.find((p) => !p.endsWith('.en.bin'));
	return multilingual || candidates[0];
}

function runProcess(
	bin: string,
	args: string[],
	signal?: AbortSignal,
	options?: { cwd?: string; env?: NodeJS.ProcessEnv },
): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('Aborted'));
			return;
		}

		const child = spawn(bin, args, {
			stdio: ['ignore', 'pipe', 'pipe'],
			cwd: options?.cwd,
			env: options?.env,
		});
		let stdout = '';
		let stderr = '';

		child.stdout.on('data', (chunk: Buffer) => {
			stdout += chunk.toString('utf-8');
		});
		child.stderr.on('data', (chunk: Buffer) => {
			stderr += chunk.toString('utf-8');
		});

		const onAbort = () => child.kill('SIGKILL');
		if (signal) {
			signal.addEventListener('abort', onAbort, { once: true });
		}

		child.on('error', (err: Error) => {
			if (signal) signal.removeEventListener('abort', onAbort);
			reject(err);
		});

		child.on('close', (code) => {
			if (signal) signal.removeEventListener('abort', onAbort);
			if (signal?.aborted) {
				reject(new Error('Aborted'));
				return;
			}
			if (code !== 0) {
				reject(
					new Error(
						`${path.basename(bin)} 실행 실패 (code ${code}): ${stderr.slice(-400)}`,
					),
				);
				return;
			}
			resolve({ stdout, stderr });
		});
	});
}

async function transcribeWithOpenAIEndpoint(
	endpointUrl: string,
	apiKey: string,
	audioPath: string,
	tempDir: string,
	onStage: (msg: string, ratio: number) => void,
	signal?: AbortSignal,
): Promise<string> {
	onStage('Whisper 음성 인식을 위해 오디오 준비 중...', 0.3);
	const chunks = await splitAudioForWhisper(audioPath, tempDir, signal);
	const transcripts: string[] = [];

	for (let i = 0; i < chunks.length; i++) {
		throwIfAborted(signal);
		const chunkPath = chunks[i];
		const ratio = 0.35 + ((i + 1) / chunks.length) * 0.35;
		onStage(`Whisper 음성 인식 중 (${i + 1}/${chunks.length})...`, ratio);

		const chunkBuffer = fs.readFileSync(chunkPath);
		const { body, contentType } = buildMultipartBody(
			{
				model: 'whisper-1',
				language: 'ko',
				response_format: 'text',
			},
			'file',
			path.basename(chunkPath),
			'audio/mpeg',
			chunkBuffer,
		);

		const headers: Record<string, string> = {
			'Content-Type': contentType,
		};
		if (apiKey.trim()) {
			headers.Authorization = `Bearer ${apiKey.trim()}`;
		}

		const sttRes = await fetch(endpointUrl, {
			method: 'POST',
			headers,
			body,
			signal,
		});

		const sttText = await sttRes.text();
		if (!sttRes.ok) {
			throw new Error(`Whisper 음성 인식 실패 (${sttRes.status}): ${sttText}`);
		}
		if (sttText.trim()) {
			transcripts.push(sttText.trim());
		}
	}

	const combined = transcripts.join('\n\n');
	if (!combined) {
		throw new Error('강의 오디오에서 인식된 음성이 없습니다.');
	}
	return combined;
}

async function transcribeLocally(
	audioPath: string,
	tempDir: string,
	options: SummaryRequestOptions,
	onStage: (msg: string, ratio: number) => void,
	signal?: AbortSignal,
): Promise<string> {
	const sttMode: LocalSttMode = options.localSttMode || 'auto';

	if (sttMode === 'openai-whisper') {
		if (!options.apiKey?.trim()) {
			throw new Error(
				'OpenAI Whisper 하이브리드 모드에는 OpenAI API 키가 필요합니다.',
			);
		}
		return transcribeWithOpenAIEndpoint(
			'https://api.openai.com/v1/audio/transcriptions',
			options.apiKey,
			audioPath,
			tempDir,
			onStage,
			signal,
		);
	}

	if (sttMode === 'whisper-server') {
		const endpoint = normalizeBaseUrl(
			options.localSttUrl,
			'http://localhost:8000/v1/audio/transcriptions',
		);
		return transcribeWithOpenAIEndpoint(
			endpoint,
			options.apiKey || '',
			audioPath,
			tempDir,
			onStage,
			signal,
		);
	}

	const whisperCliBin =
		options.bundledWhisperCliPath &&
		fs.existsSync(options.bundledWhisperCliPath)
			? options.bundledWhisperCliPath
			: resolveBundledBinary('whisper', 'whisper-cli', options.bundledBinDir) ||
				findExecutable('whisper-cli');
	const ggmlModel = findWhisperGgmlModel(
		options.localWhisperModelPath,
		options.extraWhisperDirs || [],
	);
	if (whisperCliBin && ggmlModel) {
		onStage(
			`로컬 whisper-cli 음성 인식 중 (${path.basename(ggmlModel)})...`,
			0.4,
		);
		const outBase = path.join(tempDir, 'transcript');
		const binDir = path.dirname(whisperCliBin);
		const procEnv =
			process.platform === 'darwin'
				? {
						...process.env,
						DYLD_LIBRARY_PATH: process.env.DYLD_LIBRARY_PATH
							? `${binDir}:${process.env.DYLD_LIBRARY_PATH}`
							: binDir,
					}
				: process.env;
		await runProcess(
			whisperCliBin,
			[
				'-m',
				ggmlModel,
				'-l',
				'ko',
				'-nt',
				'-otxt',
				'-of',
				outBase,
				'-f',
				audioPath,
			],
			signal,
			{ cwd: binDir, env: procEnv },
		);
		const txtPath = `${outBase}.txt`;
		if (!fs.existsSync(txtPath)) {
			throw new Error('whisper-cli 전사 결과 파일이 생성되지 않았습니다.');
		}
		const text = fs.readFileSync(txtPath, 'utf-8').trim();
		if (!text) {
			throw new Error('whisper-cli에서 인식된 음성이 없습니다.');
		}
		return text;
	}

	if (sttMode === 'auto') {
		const mlxBin = findExecutable('mlx_whisper');
		if (mlxBin) {
			onStage('로컬 mlx_whisper 음성 인식 중...', 0.4);
			await runProcess(
				mlxBin,
				[
					audioPath,
					'--language',
					'ko',
					'--output-format',
					'txt',
					'--output-dir',
					tempDir,
				],
				signal,
			);
			const txtFile = fs
				.readdirSync(tempDir)
				.find((f) => f.endsWith('.txt'));
			if (txtFile) {
				const text = fs
					.readFileSync(path.join(tempDir, txtFile), 'utf-8')
					.trim();
				if (text) return text;
			}
		}

		const pyWhisperBin = findExecutable('whisper');
		if (pyWhisperBin) {
			onStage('로컬 whisper 음성 인식 중...', 0.4);
			await runProcess(
				pyWhisperBin,
				[
					audioPath,
					'--language',
					'ko',
					'--output_format',
					'txt',
					'--output_dir',
					tempDir,
				],
				signal,
			);
			const txtFile = fs
				.readdirSync(tempDir)
				.find((f) => f.endsWith('.txt'));
			if (txtFile) {
				const text = fs
					.readFileSync(path.join(tempDir, txtFile), 'utf-8')
					.trim();
				if (text) return text;
			}
		}
	}

	if (whisperCliBin && !ggmlModel) {
		throw new Error(
			'whisper-cli가 설치되어 있으나 GGML 모델(.bin)을 찾지 못했습니다. 로컬 설정에서 Whisper 모델(.bin)을 선택하거나, 로컬 Whisper 서버 / OpenAI Whisper 모드를 사용해주세요.',
		);
	}

	throw new Error(
		'로컬 음성인식(STT) 도구를 찾지 못했습니다. whisper-cli + GGML 모델(.bin)을 지정하거나, 로컬 Whisper 서버 / OpenAI Whisper 모드를 선택하거나, .txt/.srt/.vtt 자막 파일을 직접 선택해주세요.',
	);
}

function extractSuggestedGeminiModel(errorMessage: string): string | null {
	const match = errorMessage.match(/use\s+models\/([a-z0-9.-]+)/i);
	if (match?.[1]) {
		return match[1];
	}
	if (/no longer available|deprecated/i.test(errorMessage)) {
		return 'gemini-3.5-flash-lite';
	}
	return null;
}

async function callGeminiGenerateContent(
	apiKey: string,
	model: string,
	parts: Array<Record<string, unknown>>,
	signal?: AbortSignal,
	onFallback?: (nextModel: string) => void,
): Promise<string> {
	let currentModel = model;
	for (let attempt = 0; attempt < 2; attempt++) {
		const genRes = await fetch(
			`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(currentModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					contents: [{ parts }],
				}),
				signal,
			},
		);

		const genJson = (await genRes.json()) as GeminiGenerateResponse;
		if (!genRes.ok) {
			const errMsg =
				genJson.error?.message || `Gemini 요약 생성 실패 (${genRes.status})`;
			if (attempt === 0) {
				const suggested = extractSuggestedGeminiModel(errMsg);
				if (suggested && suggested !== currentModel) {
					currentModel = suggested;
					if (onFallback) onFallback(currentModel);
					continue;
				}
			}
			const legacyHint =
				currentModel.includes('2.5') ||
				genRes.status === 404 ||
				genRes.status === 400 ||
				genRes.status === 403
					? ' (신규 Gemini API 키는 2.5 모델을 지원하지 않을 수 있습니다. gemini-3.5-flash-lite 등 최신 모델을 선택하거나 [조회] 버튼으로 지원 모델을 확인하세요.)'
					: '';
			throw new Error(`${errMsg}${legacyHint}`);
		}

		const text =
			genJson.candidates?.[0]?.content?.parts
				?.filter((part) => !part.thought)
				.map((part) => part.text || '')
				.join('')
				.trim() || '';

		if (!text) {
			throw new Error('Gemini에서 빈 요약 응답을 반환했습니다.');
		}
		return text;
	}

	throw new Error('Gemini 요약 생성에 실패했습니다.');
}

async function summarizeWithGemini(
	audioPath: string,
	lectureTitle: string,
	apiKey: string,
	model: string,
	onStage: (msg: string, ratio: number) => void,
	signal?: AbortSignal,
): Promise<string> {
	const audioBuffer = fs.readFileSync(audioPath);
	const mimeType = 'audio/mpeg';
	let uploadedFileName: string | undefined;

	try {
		onStage('Gemini에 오디오 업로드 중...', 0.35);
		throwIfAborted(signal);

		const startRes = await fetch(
			`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`,
			{
				method: 'POST',
				headers: {
					'X-Goog-Upload-Protocol': 'resumable',
					'X-Goog-Upload-Command': 'start',
					'X-Goog-Upload-Header-Content-Length': String(audioBuffer.length),
					'X-Goog-Upload-Header-Content-Type': mimeType,
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					file: { display_name: lectureTitle },
				}),
				signal,
			},
		);

		if (!startRes.ok) {
			const errText = await startRes.text();
			throw new Error(`Gemini 업로드 초기화 실패 (${startRes.status}): ${errText}`);
		}

		const uploadUrl = startRes.headers.get('x-goog-upload-url');
		if (!uploadUrl) {
			throw new Error('Gemini 업로드 URL을 받지 못했습니다.');
		}

		const uploadRes = await fetch(uploadUrl, {
			method: 'POST',
			headers: {
				'Content-Length': String(audioBuffer.length),
				'X-Goog-Upload-Offset': '0',
				'X-Goog-Upload-Command': 'upload, finalize',
			},
			body: audioBuffer,
			signal,
		});

		if (!uploadRes.ok) {
			const errText = await uploadRes.text();
			throw new Error(`Gemini 파일 업로드 실패 (${uploadRes.status}): ${errText}`);
		}

		const uploadJson = (await uploadRes.json()) as { file?: GeminiFileResource };
		let fileResource = uploadJson.file;
		if (!fileResource?.name || !fileResource?.uri) {
			throw new Error('Gemini 업로드 응답에 파일 정보가 없습니다.');
		}
		uploadedFileName = fileResource.name;

		onStage('Gemini 오디오 처리 대기 중...', 0.55);
		for (let attempt = 0; attempt < 60; attempt++) {
			if (fileResource.state === 'ACTIVE') break;
			if (fileResource.state === 'FAILED') {
				throw new Error(
					fileResource.error?.message || 'Gemini 오디오 파일 처리에 실패했습니다.',
				);
			}
			await sleepWithAbort(2000, signal);
			const pollRes = await fetch(
				`https://generativelanguage.googleapis.com/v1beta/${fileResource.name}?key=${encodeURIComponent(apiKey)}`,
				{ signal },
			);
			if (!pollRes.ok) {
				const errText = await pollRes.text();
				throw new Error(`Gemini 파일 상태 조회 실패 (${pollRes.status}): ${errText}`);
			}
			fileResource = (await pollRes.json()) as GeminiFileResource;
		}

		if (fileResource.state !== 'ACTIVE') {
			throw new Error('Gemini 오디오 처리 시간이 초과되었습니다.');
		}

		onStage('Gemini로 강의 내용 요약 생성 중...', 0.78);
		throwIfAborted(signal);

		return await callGeminiGenerateContent(
			apiKey,
			model,
			[
				{
					file_data: {
						mime_type: mimeType,
						file_uri: fileResource.uri,
					},
				},
				{
					text: buildSummaryPrompt(lectureTitle),
				},
			],
			signal,
			(nextModel) =>
				onStage(`신규 키 호환 모델로 자동 전환 중: ${nextModel}...`, 0.8),
		);
	} finally {
		if (uploadedFileName) {
			await fetch(
				`https://generativelanguage.googleapis.com/v1beta/${uploadedFileName}?key=${encodeURIComponent(apiKey)}`,
				{ method: 'DELETE' },
			).catch(() => {});
		}
	}
}

async function summarizeTextWithGemini(
	transcript: string,
	lectureTitle: string,
	apiKey: string,
	model: string,
	onStage: (msg: string, ratio: number) => void,
	signal?: AbortSignal,
): Promise<string> {
	onStage('Gemini로 텍스트 요약 생성 중...', 0.65);
	throwIfAborted(signal);

	return callGeminiGenerateContent(
		apiKey,
		model,
		[{ text: buildSummaryPrompt(lectureTitle, transcript) }],
		signal,
		(nextModel) =>
			onStage(`신규 키 호환 모델로 자동 전환 중: ${nextModel}...`, 0.68),
	);
}

async function summarizeTranscriptWithOpenAI(
	transcript: string,
	lectureTitle: string,
	apiKey: string,
	model: string,
	onStage: (msg: string, ratio: number) => void,
	signal?: AbortSignal,
): Promise<string> {
	onStage('GPT로 강의 내용 요약 생성 중...', 0.8);
	throwIfAborted(signal);

	const chatRes = await fetch('https://api.openai.com/v1/chat/completions', {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${apiKey}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			model,
			messages: [
				{
					role: 'system',
					content:
						'당신은 대학 온라인 강의를 학생이 복습하기 좋게 한국어 Markdown 노트로 정리하는 조교입니다.',
				},
				{
					role: 'user',
					content: buildSummaryPrompt(lectureTitle, transcript),
				},
			],
		}),
		signal,
	});

	const chatJson = (await chatRes.json()) as OpenAIChatResponse;
	if (!chatRes.ok) {
		throw new Error(
			chatJson.error?.message || `OpenAI 요약 생성 실패 (${chatRes.status})`,
		);
	}

	const summaryText = chatJson.choices?.[0]?.message?.content?.trim() || '';
	if (!summaryText) {
		throw new Error('OpenAI에서 빈 요약 응답을 반환했습니다.');
	}

	return summaryText;
}

async function callLocalLlm(
	baseUrl: string,
	model: string,
	systemPrompt: string,
	userPrompt: string,
	signal?: AbortSignal,
	genOptions?: { temperature?: number; maxTokens?: number },
): Promise<string> {
	const normalized = normalizeBaseUrl(baseUrl, 'http://localhost:11434');
	const isOpenAiCompat = normalized.endsWith('/v1');
	const temperature = genOptions?.temperature ?? 0.2;
	const maxTokens = genOptions?.maxTokens ?? 2048;

	if (isOpenAiCompat) {
		const res = await fetch(`${normalized}/chat/completions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model,
				temperature,
				max_tokens: maxTokens,
				frequency_penalty: 0.1,
				messages: [
					{ role: 'system', content: systemPrompt },
					{ role: 'user', content: userPrompt },
				],
			}),
			signal,
		});
		const json = (await res.json()) as OpenAIChatResponse;
		if (!res.ok) {
			throw new Error(
				json.error?.message || `로컬 모델 요청 실패 (${res.status})`,
			);
		}
		const content = json.choices?.[0]?.message?.content?.trim() || '';
		if (!content) {
			throw new Error('로컬 모델에서 빈 응답을 반환했습니다.');
		}
		return content;
	}

	const res = await fetch(`${normalized}/api/chat`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			model,
			stream: false,
			options: {
				num_ctx: 16384,
				temperature,
				num_predict: maxTokens,
				repeat_penalty: 1.1,
			},
			messages: [
				{ role: 'system', content: systemPrompt },
				{ role: 'user', content: userPrompt },
			],
		}),
		signal,
	});

	const json = (await res.json()) as OllamaChatResponse;
	if (!res.ok) {
		const errDetail = json.error || `HTTP ${res.status}`;
		if (res.status === 404 || errDetail.toLowerCase().includes('not found')) {
			throw new Error(
				`Ollama에 '${model}' 모델이 없습니다. 터미널에서 'ollama pull ${model}'을 실행해주세요.`,
			);
		}
		throw new Error(`Ollama 요청 실패: ${errDetail}`);
	}

	const content = json.message?.content?.trim() || '';
	if (!content) {
		throw new Error('Ollama에서 빈 응답을 반환했습니다.');
	}
	return content;
}

async function summarizeWithLocalModel(
	transcript: string,
	lectureTitle: string,
	baseUrl: string,
	model: string,
	onStage: (msg: string, ratio: number) => void,
	signal?: AbortSignal,
	chunkChars: number = LOCAL_TRANSCRIPT_CHUNK_CHARS,
): Promise<string> {
	const singleShotLimit = Math.min(chunkChars + 1000, Math.round(chunkChars * 1.2));

	if (transcript.length <= singleShotLimit) {
		onStage(`로컬 모델(${model})로 요약 생성 중...`, 0.78);
		const firstRaw = await callLocalLlm(
			baseUrl,
			model,
			LOCAL_SUMMARY_SYSTEM_PROMPT,
			buildSummaryPrompt(lectureTitle, transcript),
			signal,
			{ temperature: 0.2, maxTokens: 2048 },
		);
		const firstClean = cleanSummaryOutput(firstRaw, lectureTitle);
		if (isValidSummaryMarkdown(firstClean)) {
			return firstClean;
		}
		const retryRaw = await callLocalLlm(
			baseUrl,
			model,
			LOCAL_SUMMARY_SYSTEM_PROMPT,
			buildSummaryPrompt(lectureTitle, transcript),
			signal,
			{ temperature: 0.1, maxTokens: 2048 },
		);
		return cleanSummaryOutput(retryRaw, lectureTitle);
	}

	const chunks: string[] = [];
	for (let pos = 0; pos < transcript.length; pos += chunkChars) {
		chunks.push(transcript.slice(pos, pos + chunkChars));
	}

	const partials: string[] = [];
	for (let i = 0; i < chunks.length; i++) {
		throwIfAborted(signal);
		const ratio = 0.55 + ((i + 1) / (chunks.length + 1)) * 0.25;
		onStage(
			`로컬 모델(${model}) 구간 요약 중 (${i + 1}/${chunks.length})...`,
			ratio,
		);
		const partialRaw = await callLocalLlm(
			baseUrl,
			model,
			LOCAL_SUMMARY_SYSTEM_PROMPT,
			buildChunkExtractPrompt(lectureTitle, i, chunks.length, chunks[i]),
			signal,
			{ temperature: 0.2, maxTokens: 900 },
		);
		const partialClean = partialRaw
			.replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i, '$1')
			.trim();
		partials.push(`[구간 ${i + 1}]\n${partialClean}`);
	}

	let reduceItems = [...partials];
	let round = 1;
	while (reduceItems.join('\n\n').length > 8500 && reduceItems.length > 1) {
		throwIfAborted(signal);
		onStage(
			`로컬 모델(${model}) 구간 메모 압축 중 (${round}단계)...`,
			0.84,
		);
		const batches: string[] = [];
		let currentBatch = '';
		for (const item of reduceItems) {
			if (currentBatch && currentBatch.length + item.length + 2 > 7000) {
				batches.push(currentBatch);
				currentBatch = item;
			} else {
				currentBatch = currentBatch ? `${currentBatch}\n\n${item}` : item;
			}
		}
		if (currentBatch) {
			batches.push(currentBatch);
		}

		const nextItems: string[] = [];
		for (let b = 0; b < batches.length; b++) {
			throwIfAborted(signal);
			const condensed = await callLocalLlm(
				baseUrl,
				model,
				LOCAL_SUMMARY_SYSTEM_PROMPT,
				buildCondensePartialsPrompt(lectureTitle, batches[b]),
				signal,
				{ temperature: 0.2, maxTokens: 1200 },
			);
			nextItems.push(condensed.trim());
		}
		reduceItems = nextItems;
		round += 1;
	}

	const mergedInput = reduceItems.join('\n\n');
	onStage(`로컬 모델(${model})로 최종 노트 통합 중...`, 0.92);
	const mergedRaw = await callLocalLlm(
		baseUrl,
		model,
		LOCAL_SUMMARY_SYSTEM_PROMPT,
		buildMergeSummaryPrompt(lectureTitle, mergedInput),
		signal,
		{ temperature: 0.2, maxTokens: 2048 },
	);
	const mergedClean = cleanSummaryOutput(mergedRaw, lectureTitle);
	if (isValidSummaryMarkdown(mergedClean)) {
		return mergedClean;
	}

	onStage(`로컬 모델(${model})로 최종 노트 형식 보정 중...`, 0.95);
	const retryRaw = await callLocalLlm(
		baseUrl,
		model,
		LOCAL_SUMMARY_SYSTEM_PROMPT,
		buildMergeSummaryPrompt(lectureTitle, mergedInput),
		signal,
		{ temperature: 0.1, maxTokens: 2048 },
	);
	const retryClean = cleanSummaryOutput(retryRaw, lectureTitle);
	if (isValidSummaryMarkdown(retryClean)) {
		return retryClean;
	}

	return buildFallbackMarkdownFromPartials(lectureTitle, partials);
}

export async function pullOllamaModel(
	rawBaseUrl: string,
	modelName: string,
	onProgress?: (progress: ModelDownloadProgressDTO) => void,
	signal?: AbortSignal,
): Promise<ModelDownloadResultDTO> {
	const baseUrl = normalizeBaseUrl(rawBaseUrl, 'http://localhost:11434');
	const trimmedModel = modelName.trim();
	if (!trimmedModel) {
		return {
			success: false,
			kind: 'ollama',
			modelName: '',
			error: '다운로드할 Ollama 모델명을 입력해주세요. (예: gemma3:4b)',
		};
	}

	if (baseUrl.endsWith('/v1')) {
		return {
			success: false,
			kind: 'ollama',
			modelName: trimmedModel,
			error:
				'Ollama 서버(http://localhost:11434)에서만 앱 내 모델 다운로드를 지원합니다. LM Studio 등에서는 해당 앱에서 모델을 받아주세요.',
		};
	}

	try {
		if (onProgress) {
			onProgress({
				kind: 'ollama',
				modelName: trimmedModel,
				status: `Ollama 모델 다운로드 시작: ${trimmedModel}`,
				progress: 0,
			});
		}

		const res = await fetch(`${baseUrl}/api/pull`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name: trimmedModel, stream: true }),
			signal,
		});

		if (!res.ok) {
			const errText = await res.text();
			return {
				success: false,
				kind: 'ollama',
				modelName: trimmedModel,
				error: `Ollama 모델 다운로드 실패 (${res.status}): ${errText}`,
			};
		}

		if (!res.body) {
			return {
				success: false,
				kind: 'ollama',
				modelName: trimmedModel,
				error: 'Ollama 서버에서 스트림 응답을 받지 못했습니다.',
			};
		}

		const reader = res.body.getReader();
		const decoder = new TextDecoder('utf-8');
		let buffer = '';

		let doneReading = false;
		while (!doneReading) {
			throwIfAborted(signal);
			const chunk = await reader.read();
			doneReading = chunk.done;
			if (chunk.value) {
				buffer += decoder.decode(chunk.value, { stream: !doneReading });
			}

			const lines = buffer.split('\n');
			buffer = doneReading ? '' : lines.pop() || '';

			for (const rawLine of lines) {
				const line = rawLine.trim();
				if (!line) continue;
				const parsed = JSON.parse(line) as {
					status?: string;
					total?: number;
					completed?: number;
					error?: string;
				};
				if (parsed.error) {
					return {
						success: false,
						kind: 'ollama',
						modelName: trimmedModel,
						error: `Ollama 오류: ${parsed.error}`,
					};
				}

				const total = parsed.total || 0;
				const completed = parsed.completed || 0;
				const progress =
					total > 0
						? Math.min(100, Math.round((completed / total) * 100))
						: parsed.status === 'success'
							? 100
							: 0;

				if (onProgress) {
					onProgress({
						kind: 'ollama',
						modelName: trimmedModel,
						status: `${trimmedModel}: ${parsed.status || '다운로드 중...'}`,
						progress,
						downloadedMB:
							completed > 0
								? Number((completed / (1024 * 1024)).toFixed(1))
								: undefined,
						totalMB:
							total > 0
								? Number((total / (1024 * 1024)).toFixed(1))
								: undefined,
					});
				}
			}
		}

		if (onProgress) {
			onProgress({
				kind: 'ollama',
				modelName: trimmedModel,
				status: `${trimmedModel} 다운로드 완료`,
				progress: 100,
			});
		}

		return {
			success: true,
			kind: 'ollama',
			modelName: trimmedModel,
		};
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		if (signal?.aborted || msg === 'Aborted' || msg.includes('abort')) {
			return {
				success: false,
				kind: 'ollama',
				modelName: trimmedModel,
				error: '모델 다운로드가 취소되었습니다.',
			};
		}
		return {
			success: false,
			kind: 'ollama',
			modelName: trimmedModel,
			error: `Ollama 서버(${baseUrl})에 연결할 수 없습니다. Ollama(https://ollama.com/download)가 설치·실행 중인지 확인하세요. (${msg})`,
		};
	}
}

export async function listLocalModels(
	rawBaseUrl: string,
): Promise<LocalModelListDTO> {
	const baseUrl = normalizeBaseUrl(rawBaseUrl, 'http://localhost:11434');
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 4000);

	try {
		if (baseUrl.endsWith('/v1')) {
			const res = await fetch(`${baseUrl}/models`, {
				signal: controller.signal,
			});
			if (!res.ok) {
				return {
					models: [],
					serverType: 'openai-compat',
					error: `모델 목록 조회 실패 (${res.status})`,
				};
			}
			const json = (await res.json()) as OpenAIModelsResponse;
			const models = (json.data || [])
				.map((m) => m.id || '')
				.filter(Boolean);
			return { models, serverType: 'openai-compat' };
		}

		const ollamaRes = await fetch(`${baseUrl}/api/tags`, {
			signal: controller.signal,
		});
		if (ollamaRes.ok) {
			const json = (await ollamaRes.json()) as OllamaTagsResponse;
			const models = (json.models || [])
				.map((m) => m.name || m.model || '')
				.filter(Boolean);
			return { models, serverType: 'ollama' };
		}

		if (ollamaRes.status === 404) {
			const v1Res = await fetch(`${baseUrl}/v1/models`, {
				signal: controller.signal,
			});
			if (v1Res.ok) {
				const json = (await v1Res.json()) as OpenAIModelsResponse;
				const models = (json.data || [])
					.map((m) => m.id || '')
					.filter(Boolean);
				return { models, serverType: 'openai-compat' };
			}
		}

		return {
			models: [],
			serverType: 'unknown',
			error: `로컬 서버 응답 오류 (${ollamaRes.status})`,
		};
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return {
			models: [],
			serverType: 'unknown',
			error: `로컬 서버(${baseUrl})에 연결할 수 없습니다. Ollama 또는 로컬 LLM 서버가 실행 중인지 확인하세요. (${msg})`,
		};
	} finally {
		clearTimeout(timer);
	}
}

export function listDownloadedFiles(baseDir: string): SummaryTargetFileDTO[] {
	if (!baseDir || !fs.existsSync(baseDir)) {
		return [];
	}

	const byBaseName = new Map<string, SummaryTargetFileDTO>();
	const searchDirs = [
		path.join(baseDir, 'converted_mp3s'),
		path.join(baseDir, 'downloads'),
	];

	for (const dir of searchDirs) {
		if (!fs.existsSync(dir)) continue;
		const entries = fs.readdirSync(dir, { withFileTypes: true });
		for (const entry of entries) {
			if (!entry.isFile()) continue;
			const ext = path.extname(entry.name).toLowerCase();
			if (!SUPPORTED_MEDIA_EXTENSIONS.has(ext)) continue;

			const fullPath = path.join(dir, entry.name);
			const baseName = path.parse(entry.name).name;
			if (byBaseName.has(baseName)) continue;

			const stats = fs.statSync(fullPath);
			const expectedSummaryPath = getSummaryOutputPath(fullPath, baseDir);
			const hasSummary = fs.existsSync(expectedSummaryPath);

			byBaseName.set(baseName, {
				filePath: fullPath,
				fileName: entry.name,
				sizeMB: Number((stats.size / (1024 * 1024)).toFixed(2)),
				hasSummary,
				summaryPath: hasSummary ? expectedSummaryPath : undefined,
			});
		}
	}

	return Array.from(byBaseName.values()).sort((a, b) =>
		a.fileName.localeCompare(b.fileName, 'ko'),
	);
}

export async function listGeminiModels(
	rawApiKey: string,
): Promise<{ models: string[]; error?: string }> {
	const apiKey = rawApiKey.trim();
	if (!apiKey) {
		return {
			models: [],
			error: '지원 모델을 조회하려면 먼저 Gemini API 키를 입력해주세요.',
		};
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 8000);

	try {
		const res = await fetch(
			`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
			{ signal: controller.signal },
		);
		const json = (await res.json()) as GeminiModelsResponse;
		if (!res.ok) {
			return {
				models: [],
				error:
					json.error?.message ||
					`Gemini 모델 목록 조회 실패 (HTTP ${res.status})`,
			};
		}

		const models = (json.models || [])
			.filter(
				(m) =>
					m.name?.startsWith('models/gemini-') &&
					Array.isArray(m.supportedGenerationMethods) &&
					m.supportedGenerationMethods.includes('generateContent') &&
					!/embedding|aqa|imagen|veo/i.test(m.name),
			)
			.map((m) => (m.name || '').replace(/^models\//, ''))
			.filter(Boolean)
			.sort((a, b) => {
				const score = (id: string): number => {
					if (id === 'gemini-3.5-flash-lite') return 1100;
					if (id === 'gemini-3.5-flash') return 1000;
					if (id.startsWith('gemini-3.8')) return 900;
					if (id.startsWith('gemini-3.5')) return 800;
					if (id.startsWith('gemini-3')) return 700;
					if (id.startsWith('gemini-4')) return 650;
					if (id.startsWith('gemini-2.5')) return 300;
					return 100;
				};
				const diff = score(b) - score(a);
				return diff !== 0 ? diff : a.localeCompare(b);
			});

		return { models };
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return {
			models: [],
			error: `Gemini 모델 목록 조회 중 오류: ${msg}`,
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function summarizeLectures(
	filePaths: string[],
	options: SummaryRequestOptions,
	onProgress?: (progress: SummaryProgressDTO) => void,
	signal?: AbortSignal,
): Promise<SummaryResultDTO[]> {
	const results: SummaryResultDTO[] = [];
	const total = filePaths.length;
	const defaultModel =
		options.provider === 'gemini'
			? 'gemini-3.5-flash-lite'
			: options.provider === 'openai'
				? 'gpt-4o-mini'
				: options.localBackend === 'external'
					? 'gemma3:4b'
					: DEFAULT_EMBEDDED_LLM_ID;
	const model = options.model?.trim() || defaultModel;
	const apiKey = options.apiKey?.trim() || '';
	const isEmbeddedLocal =
		options.provider === 'local' &&
		(options.localBackend || 'embedded') === 'embedded';

	const resolveLocalEndpoint = async (
		onStage: (msg: string, ratio: number) => void,
	): Promise<{ baseUrl: string; modelName: string; chunkChars: number }> => {
		if (!isEmbeddedLocal) {
			return {
				baseUrl: options.localBaseUrl || 'http://localhost:11434',
				modelName: model,
				chunkChars: LOCAL_TRANSCRIPT_CHUNK_CHARS,
			};
		}

		if (!options.userDataDir) {
			throw new Error('내장 로컬 모델 경로(userDataDir)가 설정되지 않았습니다.');
		}
		const embeddedModelId = isEmbeddedLlmModelId(model)
			? model
			: DEFAULT_EMBEDDED_LLM_ID;
		const ggufPath = getEmbeddedLlmPath(embeddedModelId, options.userDataDir);
		if (!fs.existsSync(ggufPath) || fs.statSync(ggufPath).size < 50 * 1024 * 1024) {
			onStage(`기본 로컬 모델(${embeddedModelId}) 자동 설치 중...`, 0.55);
			const dlRes = await downloadEmbeddedLlmModel(
				embeddedModelId,
				options.userDataDir,
				(p) => {
					onStage(
						`기본 로컬 모델 설치 중 (${p.progress}%): ${p.modelName}`,
						0.55 + (p.progress / 100) * 0.15,
					);
				},
				signal,
			);
			if (!dlRes.success) {
				throw new Error(dlRes.error || '기본 로컬 모델 설치 실패');
			}
		}

		const llamaServerBin = resolveBundledBinary(
			'llama',
			'llama-server',
			options.bundledBinDir,
		);
		if (!llamaServerBin) {
			throw new Error(
				'내장 로컬 AI 엔진(llama-server)을 찾을 수 없습니다. 앱을 다시 설치하거나 고급 설정에서 외부 Ollama 서버를 선택해주세요.',
			);
		}

		onStage(`내장 로컬 모델(${embeddedModelId}) 시작 중...`, 0.72);
		const running = await embeddedLlamaManager.ensureRunning(
			ggufPath,
			llamaServerBin,
			signal,
		);
		return {
			baseUrl: running.baseUrl,
			modelName: running.modelName,
			chunkChars: 5000,
		};
	};

	for (let i = 0; i < total; i++) {
		if (signal?.aborted) {
			break;
		}

		const filePath = filePaths[i];
		const fileName = path.basename(filePath);
		const ext = path.extname(filePath).toLowerCase();
		const lectureTitle = path.parse(filePath).name;
		const summaryPath = getSummaryOutputPath(filePath, options.outputDir);
		const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'klas-summary-'));

		const emit = (status: string, fileRatio: number) => {
			if (!onProgress) return;
			const overall = Math.min(
				100,
				Math.round(((i + fileRatio) / Math.max(1, total)) * 100),
			);
			onProgress({
				status,
				progress: overall,
				currentIndex: i + 1,
				totalCount: total,
				fileName,
			});
		};

		try {
			if (!fs.existsSync(filePath)) {
				throw new Error('파일을 찾을 수 없습니다.');
			}

			let summaryMarkdown = '';

			if (SUPPORTED_TEXT_EXTENSIONS.has(ext)) {
				emit(`[${i + 1}/${total}] 텍스트 파일 읽는 중: ${fileName}`, 0.2);
				const transcript = readTranscriptFile(filePath);
				if (!transcript) {
					throw new Error('텍스트 파일 내용이 비어 있습니다.');
				}

				if (options.provider === 'gemini') {
					summaryMarkdown = await summarizeTextWithGemini(
						transcript,
						lectureTitle,
						apiKey,
						model,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
					);
				} else if (options.provider === 'openai') {
					summaryMarkdown = await summarizeTranscriptWithOpenAI(
						transcript,
						lectureTitle,
						apiKey,
						model,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
					);
				} else {
					const localEndpoint = await resolveLocalEndpoint((msg, ratio) =>
						emit(`[${i + 1}/${total}] ${msg}`, ratio),
					);
					summaryMarkdown = await summarizeWithLocalModel(
						transcript,
						lectureTitle,
						localEndpoint.baseUrl,
						localEndpoint.modelName,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
						localEndpoint.chunkChars,
					);
				}
			} else {
				const sttMode: LocalSttMode = options.localSttMode || 'auto';
				const needsLocalWav =
					options.provider === 'local' &&
					(sttMode === 'auto' || sttMode === 'whisper-cli');

				if (
					isEmbeddedLocal &&
					needsLocalWav &&
					options.userDataDir &&
					!findWhisperGgmlModel(
						options.localWhisperModelPath,
						options.extraWhisperDirs || [],
					)
				) {
					emit(`[${i + 1}/${total}] 기본 Whisper 음성인식 모델 설치 중...`, 0.05);
					const whisperDl = await downloadWhisperModel(
						DEFAULT_WHISPER_PRESET,
						getWhisperModelsDir(options.userDataDir),
						(p) => {
							emit(
								`[${i + 1}/${total}] Whisper base 설치 중 (${p.progress}%)`,
								0.05 + (p.progress / 100) * 0.08,
							);
						},
						signal,
					);
					if (!whisperDl.success) {
						throw new Error(whisperDl.error || 'Whisper 모델 설치 실패');
					}
				}

				emit(`[${i + 1}/${total}] 오디오 추출 중: ${fileName}`, 0.14);
				const speechAudioPath = needsLocalWav
					? await extractSpeechWav(filePath, tempDir, signal)
					: await extractSpeechAudio(filePath, tempDir, signal);

				if (options.provider === 'gemini') {
					summaryMarkdown = await summarizeWithGemini(
						speechAudioPath,
						lectureTitle,
						apiKey,
						model,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
					);
				} else if (options.provider === 'openai') {
					const transcript = await transcribeWithOpenAIEndpoint(
						'https://api.openai.com/v1/audio/transcriptions',
						apiKey,
						speechAudioPath,
						tempDir,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
					);
					summaryMarkdown = await summarizeTranscriptWithOpenAI(
						transcript,
						lectureTitle,
						apiKey,
						model,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
					);
				} else {
					const transcript = await transcribeLocally(
						speechAudioPath,
						tempDir,
						options,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
					);
					const localEndpoint = await resolveLocalEndpoint((msg, ratio) =>
						emit(`[${i + 1}/${total}] ${msg}`, ratio),
					);
					summaryMarkdown = await summarizeWithLocalModel(
						transcript,
						lectureTitle,
						localEndpoint.baseUrl,
						localEndpoint.modelName,
						(msg, ratio) => emit(`[${i + 1}/${total}] ${msg}`, ratio),
						signal,
						localEndpoint.chunkChars,
					);
				}
			}

			fs.mkdirSync(path.dirname(summaryPath), { recursive: true });
			fs.writeFileSync(summaryPath, summaryMarkdown, 'utf-8');
			emit(`[${i + 1}/${total}] 요약 저장 완료: ${path.basename(summaryPath)}`, 1);

			results.push({
				filePath,
				fileName,
				summaryPath,
				summaryMarkdown,
				provider: options.provider,
				model,
				success: true,
			});
		} catch (err) {
			const errorMsg = err instanceof Error ? err.message : String(err);
			if (signal?.aborted || errorMsg === 'Aborted') {
				results.push({
					filePath,
					fileName,
					summaryPath,
					summaryMarkdown: '',
					provider: options.provider,
					model,
					success: false,
					error: '사용자에 의해 요약이 취소되었습니다.',
				});
				break;
			}
			emit(`[${i + 1}/${total}] 요약 실패: ${fileName}`, 1);
			results.push({
				filePath,
				fileName,
				summaryPath,
				summaryMarkdown: '',
				provider: options.provider,
				model,
				success: false,
				error: errorMsg,
			});
		} finally {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	}

	return results;
}
