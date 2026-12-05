import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
	EmbeddedLlmModelId,
	EmbeddedLlmPresetInfo,
	LocalRuntimeStatusDTO,
	ModelDownloadProgressDTO,
	ModelDownloadResultDTO,
	WhisperModelPreset,
} from './models/SummaryDTO';

export const DEFAULT_EMBEDDED_LLM_ID: EmbeddedLlmModelId = 'qwen2.5-1.5b';
export const DEFAULT_WHISPER_PRESET: WhisperModelPreset = 'base';

export interface EmbeddedLlmCatalogEntry extends EmbeddedLlmPresetInfo {
	url: string;
}

export const EMBEDDED_LLM_CATALOG: Record<
	EmbeddedLlmModelId,
	EmbeddedLlmCatalogEntry
> = {
	'qwen2.5-1.5b': {
		id: 'qwen2.5-1.5b',
		label: 'Qwen2.5 1.5B (~1.0GB · 기본 권장)',
		fileName: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
		sizeMB: 1066,
		isDefault: true,
		url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
	},
	'gemma-3-1b': {
		id: 'gemma-3-1b',
		label: 'Gemma 3 1B (~769MB · 초경량)',
		fileName: 'google_gemma-3-1b-it-Q4_K_M.gguf',
		sizeMB: 769,
		url: 'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
	},
	'qwen2.5-3b': {
		id: 'qwen2.5-3b',
		label: 'Qwen2.5 3B (~2.0GB · 균형)',
		fileName: 'qwen2.5-3b-instruct-q4_k_m.gguf',
		sizeMB: 2007,
		url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
	},
	'gemma-3-4b': {
		id: 'gemma-3-4b',
		label: 'Gemma 3 4B (~2.4GB · 고품질)',
		fileName: 'google_gemma-3-4b-it-Q4_K_M.gguf',
		sizeMB: 2374,
		url: 'https://huggingface.co/bartowski/google_gemma-3-4b-it-GGUF/resolve/main/google_gemma-3-4b-it-Q4_K_M.gguf',
	},
	'gemma-3-12b': {
		id: 'gemma-3-12b',
		label: 'Gemma 3 12B (~6.8GB · 최고품질)',
		fileName: 'google_gemma-3-12b-it-Q4_K_M.gguf',
		sizeMB: 6962,
		url: 'https://huggingface.co/bartowski/google_gemma-3-12b-it-GGUF/resolve/main/google_gemma-3-12b-it-Q4_K_M.gguf',
	},
};

export const WHISPER_PRESET_FILES: Record<WhisperModelPreset, string> = {
	tiny: 'ggml-tiny.bin',
	base: 'ggml-base.bin',
	small: 'ggml-small.bin',
	medium: 'ggml-medium.bin',
};

const MIN_VALID_GGUF_BYTES = 50 * 1024 * 1024;
const MIN_VALID_WHISPER_BYTES = 10 * 1024 * 1024;

export function isEmbeddedLlmModelId(
	value: string,
): value is EmbeddedLlmModelId {
	return (
		value === 'qwen2.5-1.5b' ||
		value === 'gemma-3-1b' ||
		value === 'qwen2.5-3b' ||
		value === 'gemma-3-4b' ||
		value === 'gemma-3-12b'
	);
}

export function getLlmModelsDir(userDataDir: string): string {
	return path.join(userDataDir, 'local-models', 'llm');
}

export function getWhisperModelsDir(userDataDir: string): string {
	return path.join(userDataDir, 'whisper-models');
}

export function getEmbeddedLlmPath(
	modelId: EmbeddedLlmModelId,
	userDataDir: string,
): string {
	return path.join(
		getLlmModelsDir(userDataDir),
		EMBEDDED_LLM_CATALOG[modelId].fileName,
	);
}

function throwIfAborted(signal?: AbortSignal): void {
	if (signal?.aborted) {
		throw new Error('Aborted');
	}
}

export function findExecutableInPath(name: string): string | null {
	const fileName = process.platform === 'win32' ? `${name}.exe` : name;
	const envDirs = (process.env.PATH || '')
		.split(path.delimiter)
		.filter(Boolean);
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

export function resolveBundledBinary(
	subDir: string,
	name: string,
	baseBinDir?: string,
): string | null {
	const fileName = process.platform === 'win32' ? `${name}.exe` : name;
	const candidateDirs: string[] = [];

	if (baseBinDir) {
		candidateDirs.push(path.join(baseBinDir, subDir));
	}
	if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
		candidateDirs.push(path.join(process.resourcesPath, 'bin', subDir));
	}
	candidateDirs.push(path.join(process.cwd(), 'bin', subDir));

	for (const dir of candidateDirs) {
		const candidate = path.join(dir, fileName);
		if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
			return candidate;
		}
	}

	return findExecutableInPath(name);
}

export function getLocalRuntimeStatus(
	userDataDir: string,
	baseBinDir?: string,
): LocalRuntimeStatusDTO {
	const modelsDir = getLlmModelsDir(userDataDir);
	const whisperDir = getWhisperModelsDir(userDataDir);

	const hasBundledLlama = Boolean(
		resolveBundledBinary('llama', 'llama-server', baseBinDir),
	);
	const hasBundledWhisper = Boolean(
		resolveBundledBinary('whisper', 'whisper-cli', baseBinDir),
	);

	const installedLlmIds: EmbeddedLlmModelId[] = [];
	(Object.keys(EMBEDDED_LLM_CATALOG) as EmbeddedLlmModelId[]).forEach((id) => {
		const filePath = getEmbeddedLlmPath(id, userDataDir);
		if (
			fs.existsSync(filePath) &&
			fs.statSync(filePath).size >= MIN_VALID_GGUF_BYTES
		) {
			installedLlmIds.push(id);
		}
	});

	const installedWhisperPresets: WhisperModelPreset[] = [];
	(Object.keys(WHISPER_PRESET_FILES) as WhisperModelPreset[]).forEach(
		(preset) => {
			const filePath = path.join(whisperDir, WHISPER_PRESET_FILES[preset]);
			if (
				fs.existsSync(filePath) &&
				fs.statSync(filePath).size >= MIN_VALID_WHISPER_BYTES
			) {
				installedWhisperPresets.push(preset);
			}
		},
	);

	const defaultReady =
		installedLlmIds.includes(DEFAULT_EMBEDDED_LLM_ID) &&
		installedWhisperPresets.includes(DEFAULT_WHISPER_PRESET);

	return {
		hasBundledLlama,
		hasBundledWhisper,
		defaultLlmId: DEFAULT_EMBEDDED_LLM_ID,
		defaultWhisperPreset: DEFAULT_WHISPER_PRESET,
		installedLlmIds,
		installedWhisperPresets,
		defaultReady,
		modelsDir,
		whisperDir,
	};
}

async function downloadFileWithProgress(
	url: string,
	finalPath: string,
	minValidBytes: number,
	kind: ModelDownloadProgressDTO['kind'],
	modelName: string,
	statusLabel: string,
	onProgress?: (progress: ModelDownloadProgressDTO) => void,
	signal?: AbortSignal,
): Promise<ModelDownloadResultDTO> {
	fs.mkdirSync(path.dirname(finalPath), { recursive: true });
	const partPath = `${finalPath}.part`;

	if (
		fs.existsSync(finalPath) &&
		fs.statSync(finalPath).size >= minValidBytes
	) {
		if (onProgress) {
			onProgress({
				kind,
				modelName,
				status: `${modelName} 이미 설치됨`,
				progress: 100,
			});
		}
		return {
			success: true,
			kind,
			modelName,
			filePath: finalPath,
		};
	}

	let writeStream: fs.WriteStream | null = null;
	const maxAttempts = 5;

	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			throwIfAborted(signal);
			const existingBytes = fs.existsSync(partPath)
				? fs.statSync(partPath).size
				: 0;

			if (onProgress && attempt === 1) {
				onProgress({
					kind,
					modelName,
					status: `${statusLabel} 연결 중...`,
					progress: 0,
				});
			}

			const headers: Record<string, string> = {
				'User-Agent': 'online-class-downloader/1.5.0',
			};
			if (existingBytes > 0) {
				headers.Range = `bytes=${existingBytes}-`;
			}

			const res = await fetch(url, { redirect: 'follow', headers, signal });
			if (res.status === 416 && existingBytes > 0) {
				fs.rmSync(partPath, { force: true });
				continue;
			}
			if (!res.ok || !res.body) {
				throw new Error(`${modelName} 다운로드 실패 (${res.status})`);
			}

			const isResumed = res.status === 206 && existingBytes > 0;
			if (!isResumed && existingBytes > 0) {
				fs.rmSync(partPath, { force: true });
			}

			const contentLength = Number(res.headers.get('content-length') || '0');
			const totalBytes = isResumed
				? existingBytes + contentLength
				: contentLength;
			let downloadedBytes = isResumed ? existingBytes : 0;
			let lastEmitTime = 0;

			writeStream = fs.createWriteStream(partPath, {
				flags: isResumed ? 'a' : 'w',
			});
			const reader = res.body.getReader();

			let doneReading = false;
			while (!doneReading) {
				throwIfAborted(signal);
				const chunk = await reader.read();
				doneReading = chunk.done;
				if (chunk.value) {
					downloadedBytes += chunk.value.byteLength;
					const canContinue = writeStream.write(Buffer.from(chunk.value));
					if (!canContinue) {
						await new Promise<void>((resolve) => {
							writeStream?.once('drain', () => resolve());
						});
					}

					const now = Date.now();
					if (onProgress && (now - lastEmitTime > 150 || doneReading)) {
						lastEmitTime = now;
						const progress =
							totalBytes > 0
								? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
								: 0;
						onProgress({
							kind,
							modelName,
							status: `${statusLabel} (${modelName})`,
							progress,
							downloadedMB: Number((downloadedBytes / (1024 * 1024)).toFixed(1)),
							totalMB:
								totalBytes > 0
									? Number((totalBytes / (1024 * 1024)).toFixed(1))
									: undefined,
						});
					}
				}
			}

			await new Promise<void>((resolve, reject) => {
				writeStream?.on('error', reject);
				writeStream?.end(() => resolve());
			});
			writeStream = null;

			fs.renameSync(partPath, finalPath);
			if (onProgress) {
				onProgress({
					kind,
					modelName,
					status: `${modelName} 설치 완료`,
					progress: 100,
				});
			}

			return {
				success: true,
				kind,
				modelName,
				filePath: finalPath,
			};
		} catch (err) {
			if (writeStream) {
				writeStream.destroy();
				writeStream = null;
			}
			const msg = err instanceof Error ? err.message : String(err);
			if (signal?.aborted || msg === 'Aborted' || msg.includes('abort')) {
				if (fs.existsSync(partPath)) {
					fs.rmSync(partPath, { force: true });
				}
				return {
					success: false,
					kind,
					modelName,
					error: `${modelName} 다운로드가 취소되었습니다.`,
				};
			}
			if (attempt < maxAttempts) {
				if (onProgress) {
					onProgress({
						kind,
						modelName,
						status: `${modelName} 재연결 중 (${attempt}/${maxAttempts})...`,
						progress: 0,
					});
				}
				await sleepWithAbort(2000, signal).catch(() => undefined);
				continue;
			}
			return {
				success: false,
				kind,
				modelName,
				error: `${modelName} 다운로드 오류: ${msg}`,
			};
		}
	}

	return {
		success: false,
		kind,
		modelName,
		error: `${modelName} 다운로드에 실패했습니다.`,
	};
}

export async function downloadWhisperModel(
	preset: WhisperModelPreset,
	targetDir: string,
	onProgress?: (progress: ModelDownloadProgressDTO) => void,
	signal?: AbortSignal,
): Promise<ModelDownloadResultDTO> {
	const fileName = WHISPER_PRESET_FILES[preset];
	if (!fileName) {
		return {
			success: false,
			kind: 'whisper',
			modelName: String(preset),
			error: '지원하지 않는 Whisper 모델 프리셋입니다.',
		};
	}

	const url = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${fileName}`;
	const finalPath = path.join(targetDir, fileName);
	return downloadFileWithProgress(
		url,
		finalPath,
		MIN_VALID_WHISPER_BYTES,
		'whisper',
		fileName,
		'Whisper 다운로드 중',
		onProgress,
		signal,
	);
}

export async function downloadEmbeddedLlmModel(
	modelId: EmbeddedLlmModelId,
	userDataDir: string,
	onProgress?: (progress: ModelDownloadProgressDTO) => void,
	signal?: AbortSignal,
): Promise<ModelDownloadResultDTO> {
	const info = EMBEDDED_LLM_CATALOG[modelId];
	if (!info) {
		return {
			success: false,
			kind: 'embedded-llm',
			modelName: String(modelId),
			error: `지원하지 않는 내장 로컬 모델입니다: ${modelId}`,
		};
	}

	const finalPath = getEmbeddedLlmPath(modelId, userDataDir);
	return downloadFileWithProgress(
		info.url,
		finalPath,
		MIN_VALID_GGUF_BYTES,
		'embedded-llm',
		info.fileName,
		'로컬 요약 모델 다운로드 중',
		onProgress,
		signal,
	);
}

export async function ensureDefaultLocalModels(
	userDataDir: string,
	onProgress?: (progress: ModelDownloadProgressDTO) => void,
	signal?: AbortSignal,
): Promise<ModelDownloadResultDTO> {
	const whisperDir = getWhisperModelsDir(userDataDir);
	const whisperRes = await downloadWhisperModel(
		DEFAULT_WHISPER_PRESET,
		whisperDir,
		(p) => {
			if (onProgress) {
				onProgress({
					...p,
					kind: 'default-bundle',
					status: `[1/2] 기본 음성인식 모델 설치 중: ${p.modelName}`,
				});
			}
		},
		signal,
	);

	if (!whisperRes.success) {
		return {
			success: false,
			kind: 'default-bundle',
			modelName: DEFAULT_EMBEDDED_LLM_ID,
			error: whisperRes.error,
		};
	}

	const llmRes = await downloadEmbeddedLlmModel(
		DEFAULT_EMBEDDED_LLM_ID,
		userDataDir,
		(p) => {
			if (onProgress) {
				onProgress({
					...p,
					kind: 'default-bundle',
					status: `[2/2] 기본 요약 모델 설치 중: ${p.modelName}`,
				});
			}
		},
		signal,
	);

	if (!llmRes.success) {
		return {
			success: false,
			kind: 'default-bundle',
			modelName: DEFAULT_EMBEDDED_LLM_ID,
			error: llmRes.error,
		};
	}

	if (onProgress) {
		onProgress({
			kind: 'default-bundle',
			modelName: DEFAULT_EMBEDDED_LLM_ID,
			status: '기본 로컬 모델(Qwen2.5 1.5B + Whisper base) 설치 완료',
			progress: 100,
		});
	}

	return {
		success: true,
		kind: 'default-bundle',
		modelName: DEFAULT_EMBEDDED_LLM_ID,
		filePath: llmRes.filePath,
	};
}

function findFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.unref();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const addr = server.address();
			if (!addr || typeof addr === 'string') {
				server.close();
				reject(new Error('사용 가능한 로컬 포트를 찾지 못했습니다.'));
				return;
			}
			const port = addr.port;
			server.close(() => resolve(port));
		});
	});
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

export class EmbeddedLlamaManager {
	private child: ChildProcess | null = null;
	private currentModelPath: string | null = null;
	private currentPort: number | null = null;
	private startPromise: Promise<{ baseUrl: string; modelName: string }> | null =
		null;

	public async ensureRunning(
		modelPath: string,
		llamaServerBin: string,
		signal?: AbortSignal,
	): Promise<{ baseUrl: string; modelName: string }> {
		throwIfAborted(signal);

		if (
			this.child &&
			this.child.exitCode === null &&
			this.currentModelPath === modelPath &&
			this.currentPort !== null
		) {
			const baseUrl = `http://127.0.0.1:${this.currentPort}/v1`;
			if (await this.isHealthy(this.currentPort)) {
				return { baseUrl, modelName: path.basename(modelPath) };
			}
		}

		if (this.startPromise) {
			await this.startPromise.catch(() => undefined);
			if (
				this.child &&
				this.child.exitCode === null &&
				this.currentModelPath === modelPath &&
				this.currentPort !== null &&
				(await this.isHealthy(this.currentPort))
			) {
				return {
					baseUrl: `http://127.0.0.1:${this.currentPort}/v1`,
					modelName: path.basename(modelPath),
				};
			}
		}

		this.startPromise = this.startServer(modelPath, llamaServerBin, signal);
		try {
			return await this.startPromise;
		} finally {
			this.startPromise = null;
		}
	}

	private async isHealthy(port: number): Promise<boolean> {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 1500);
		try {
			const res = await fetch(`http://127.0.0.1:${port}/health`, {
				signal: controller.signal,
			});
			return res.ok;
		} catch {
			return false;
		} finally {
			clearTimeout(timer);
		}
	}

	private async startServer(
		modelPath: string,
		llamaServerBin: string,
		signal?: AbortSignal,
	): Promise<{ baseUrl: string; modelName: string }> {
		await this.stop();
		throwIfAborted(signal);

		const port = await findFreePort();
		const binDir = path.dirname(llamaServerBin);
		const threads = String(Math.max(2, Math.min(8, os.cpus().length)));
		const args = [
			'--host',
			'127.0.0.1',
			'--port',
			String(port),
			'--model',
			modelPath,
			'--ctx-size',
			'16384',
			'--flash-attn',
			'on',
			'-ctk',
			'q8_0',
			'-ctv',
			'q8_0',
			'--threads',
			threads,
		];
		if (process.platform === 'darwin') {
			args.push('-ngl', '99');
		}

		const env =
			process.platform === 'darwin'
				? {
						...process.env,
						DYLD_LIBRARY_PATH: process.env.DYLD_LIBRARY_PATH
							? `${binDir}:${process.env.DYLD_LIBRARY_PATH}`
							: binDir,
					}
				: process.env;

		const child = spawn(llamaServerBin, args, {
			cwd: binDir,
			env,
			stdio: ['ignore', 'pipe', 'pipe'],
		});

		this.child = child;
		this.currentModelPath = modelPath;
		this.currentPort = port;

		let stderrTail = '';
		child.stderr?.on('data', (chunk: Buffer) => {
			stderrTail = (stderrTail + chunk.toString('utf-8')).slice(-2000);
		});

		let exitedEarly = false;
		let exitDetail = '';
		child.once('exit', (code, sig) => {
			exitedEarly = true;
			exitDetail = `code=${code}, signal=${sig}`;
			if (this.child === child) {
				this.child = null;
				this.currentModelPath = null;
				this.currentPort = null;
			}
		});

		const deadline = Date.now() + 90_000;
		while (Date.now() < deadline) {
			if (signal?.aborted) {
				await this.stop();
				throw new Error('Aborted');
			}
			if (exitedEarly) {
				throw new Error(
					`내장 로컬 AI 엔진(llama-server) 시작 실패 (${exitDetail}): ${stderrTail.slice(-400)}`,
				);
			}
			if (await this.isHealthy(port)) {
				return {
					baseUrl: `http://127.0.0.1:${port}/v1`,
					modelName: path.basename(modelPath),
				};
			}
			await sleepWithAbort(400, signal);
		}

		await this.stop();
		throw new Error('내장 로컬 AI 엔진(llama-server) 준비 시간이 초과되었습니다.');
	}

	public async stop(): Promise<void> {
		const proc = this.child;
		this.child = null;
		this.currentModelPath = null;
		this.currentPort = null;

		if (!proc || proc.exitCode !== null) {
			return;
		}

		await new Promise<void>((resolve) => {
			const killTimer = setTimeout(() => {
				try {
					proc.kill('SIGKILL');
				} catch {
					// ignore
				}
				resolve();
			}, 2000);

			proc.once('exit', () => {
				clearTimeout(killTimer);
				resolve();
			});

			try {
				proc.kill('SIGTERM');
			} catch {
				clearTimeout(killTimer);
				resolve();
			}
		});
	}
}

export const embeddedLlamaManager = new EmbeddedLlamaManager();
