import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	AppUpdateDownloadResultDTO,
	AppUpdateInfoDTO,
	AppUpdateInstallResultDTO,
	AppUpdateProgressDTO,
} from './models/UpdateDTO';

export const GITHUB_OWNER = 'frod2793';
export const GITHUB_REPO = 'lecture-downloader';
export const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

interface GitHubReleaseAsset {
	name: string;
	browser_download_url: string;
	size: number;
}

interface GitHubReleaseResponse {
	tag_name?: string;
	name?: string;
	body?: string;
	html_url?: string;
	published_at?: string;
	assets?: GitHubReleaseAsset[];
}

export function normalizeVersion(raw: string): string {
	return raw.trim().replace(/^[vV]/, '');
}

export function compareSemver(a: string, b: string): number {
	const parse = (v: string): number[] => {
		const core = normalizeVersion(v).split('-')[0] || '0.0.0';
		return core.split('.').map((part) => {
			const num = parseInt(part, 10);
			return Number.isFinite(num) ? num : 0;
		});
	};

	const pa = parse(a);
	const pb = parse(b);
	const len = Math.max(pa.length, pb.length, 3);
	for (let i = 0; i < len; i++) {
		const va = pa[i] || 0;
		const vb = pb[i] || 0;
		if (va > vb) return 1;
		if (va < vb) return -1;
	}
	return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
	return compareSemver(latest, current) > 0;
}

export function selectReleaseAsset(
	assets: GitHubReleaseAsset[],
	platform: NodeJS.Platform = process.platform,
	arch: string = process.arch,
): {
	assetName?: string;
	assetUrl?: string;
	assetSizeMB?: number;
	canAutoInstall: boolean;
} {
	if (!assets || assets.length === 0) {
		return { canAutoInstall: false };
	}

	let chosen: GitHubReleaseAsset | undefined;
	if (platform === 'darwin') {
		if (arch === 'arm64') {
			chosen = assets.find(
				(a) =>
					a.name.toLowerCase().endsWith('.zip') &&
					a.name.toLowerCase().includes('arm64'),
			);
		}
		if (!chosen) {
			chosen = assets.find(
				(a) =>
					a.name.toLowerCase().endsWith('.zip') &&
					a.name.toLowerCase().includes('mac'),
			);
		}
		if (!chosen) {
			chosen = assets.find((a) => a.name.toLowerCase().endsWith('.dmg'));
		}
		if (!chosen) {
			return { canAutoInstall: false };
		}
		return {
			assetName: chosen.name,
			assetUrl: chosen.browser_download_url,
			assetSizeMB: Number((chosen.size / (1024 * 1024)).toFixed(1)),
			canAutoInstall: chosen.name.toLowerCase().endsWith('.zip'),
		};
	}

	if (platform === 'win32') {
		chosen = assets.find(
			(a) =>
				a.name.toLowerCase().endsWith('.exe') &&
				a.name.toLowerCase().includes('setup'),
		);
		if (!chosen) {
			chosen = assets.find((a) => a.name.toLowerCase().endsWith('.exe'));
		}
		if (!chosen) {
			chosen = assets.find(
				(a) =>
					a.name.toLowerCase().endsWith('.zip') &&
					a.name.toLowerCase().includes('win'),
			);
		}
		if (!chosen) {
			return { canAutoInstall: false };
		}
		return {
			assetName: chosen.name,
			assetUrl: chosen.browser_download_url,
			assetSizeMB: Number((chosen.size / (1024 * 1024)).toFixed(1)),
			canAutoInstall: chosen.name.toLowerCase().endsWith('.exe'),
		};
	}

	return { canAutoInstall: false };
}

export function resolveTargetAppBundlePath(execPath: string): string | null {
	let current = path.resolve(execPath);
	for (let i = 0; i < 8; i++) {
		if (current.toLowerCase().endsWith('.app')) {
			return current;
		}
		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}
	return null;
}

function shellSingleQuote(value: string): string {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function buildMacUpdateScript(params: {
	pid: number;
	targetAppPath: string;
	stagedAppPath: string;
	stageDir: string;
	zipPath: string;
	relaunch?: boolean;
}): string {
	const relaunch = params.relaunch !== false;
	const targetQ = shellSingleQuote(params.targetAppPath);
	const stagedQ = shellSingleQuote(params.stagedAppPath);
	const backupQ = shellSingleQuote(`${params.targetAppPath}.backup-${params.pid}`);
	const stageDirQ = shellSingleQuote(params.stageDir);
	const zipQ = shellSingleQuote(params.zipPath);

	const lines = [
		'#!/bin/sh',
		`PID=${params.pid}`,
		`TARGET=${targetQ}`,
		`STAGED=${stagedQ}`,
		`BACKUP=${backupQ}`,
		`STAGE_DIR=${stageDirQ}`,
		`ZIP_FILE=${zipQ}`,
		'',
		'i=0',
		'while kill -0 "$PID" 2>/dev/null && [ $i -lt 60 ]; do',
		'  sleep 0.5',
		'  i=$((i + 1))',
		'done',
		'',
		'rm -rf "$BACKUP"',
		'if [ -d "$TARGET" ]; then',
		'  if ! mv "$TARGET" "$BACKUP"; then',
		'    exit 1',
		'  fi',
		'fi',
		'',
		'if ! mv "$STAGED" "$TARGET"; then',
		'  if [ -d "$BACKUP" ]; then',
		'    mv "$BACKUP" "$TARGET" >/dev/null 2>&1 || true',
		'  fi',
		'  exit 1',
		'fi',
		'',
		'xattr -cr "$TARGET" >/dev/null 2>&1 || true',
		'rm -rf "$BACKUP" "$STAGE_DIR" "$ZIP_FILE"',
	];

	if (relaunch) {
		lines.push('open -a "$TARGET" >/dev/null 2>&1 || true');
	}
	lines.push('rm -f "$0"', '');
	return lines.join('\n');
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

export async function checkForAppUpdate(
	currentVersion: string,
	platform: NodeJS.Platform = process.platform,
	arch: string = process.arch,
): Promise<AppUpdateInfoDTO> {
	const cleanCurrent = normalizeVersion(currentVersion);
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 10000);

	try {
		const res = await fetch(RELEASES_API_URL, {
			headers: {
				Accept: 'application/vnd.github+json',
				'User-Agent': `online-class-downloader/${cleanCurrent}`,
			},
			signal: controller.signal,
		});

		if (!res.ok) {
			return {
				currentVersion: cleanCurrent,
				latestVersion: cleanCurrent,
				hasUpdate: false,
				releaseName: '',
				releaseNotes: '',
				releaseUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
				canAutoInstall: false,
				error: `업데이트 확인 실패 (HTTP ${res.status})`,
			};
		}

		const data = (await res.json()) as GitHubReleaseResponse;
		const latestVersion = normalizeVersion(data.tag_name || cleanCurrent);
		const hasUpdate = isNewerVersion(latestVersion, cleanCurrent);
		const selected = selectReleaseAsset(data.assets || [], platform, arch);

		return {
			currentVersion: cleanCurrent,
			latestVersion,
			hasUpdate,
			releaseName: data.name || `v${latestVersion}`,
			releaseNotes: (data.body || '').trim(),
			releaseUrl:
				data.html_url ||
				`https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`,
			publishedAt: data.published_at,
			assetName: selected.assetName,
			assetUrl: selected.assetUrl,
			assetSizeMB: selected.assetSizeMB,
			canAutoInstall: selected.canAutoInstall,
		};
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		return {
			currentVersion: cleanCurrent,
			latestVersion: cleanCurrent,
			hasUpdate: false,
			releaseName: '',
			releaseNotes: '',
			releaseUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
			canAutoInstall: false,
			error: `업데이트 확인 중 오류: ${msg}`,
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function downloadAppUpdate(
	assetUrl: string,
	assetName: string,
	updatesDir: string,
	onProgress?: (progress: AppUpdateProgressDTO) => void,
	signal?: AbortSignal,
): Promise<AppUpdateDownloadResultDTO> {
	if (!assetUrl || !assetName) {
		return {
			success: false,
			error: '다운로드할 업데이트 파일 정보가 없습니다.',
		};
	}

	fs.mkdirSync(updatesDir, { recursive: true });
	const finalPath = path.join(updatesDir, assetName);
	const partPath = `${finalPath}.part`;

	if (fs.existsSync(finalPath) && fs.statSync(finalPath).size > 1024 * 1024) {
		if (onProgress) {
			onProgress({
				status: `${assetName} 준비 완료`,
				progress: 100,
			});
		}
		return {
			success: true,
			filePath: finalPath,
			assetName,
		};
	}

	let writeStream: fs.WriteStream | null = null;
	const maxAttempts = 5;

	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			if (signal?.aborted) {
				throw new Error('Aborted');
			}
			const existingBytes = fs.existsSync(partPath)
				? fs.statSync(partPath).size
				: 0;

			if (onProgress && attempt === 1) {
				onProgress({
					status: `업데이트 파일 연결 중: ${assetName}`,
					progress: 0,
				});
			}

			const headers: Record<string, string> = {
				'User-Agent': `online-class-downloader`,
			};
			if (existingBytes > 0) {
				headers.Range = `bytes=${existingBytes}-`;
			}

			const res = await fetch(assetUrl, {
				redirect: 'follow',
				headers,
				signal,
			});
			if (res.status === 416 && existingBytes > 0) {
				fs.rmSync(partPath, { force: true });
				continue;
			}
			if (!res.ok || !res.body) {
				throw new Error(`업데이트 다운로드 실패 (${res.status})`);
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
				if (signal?.aborted) {
					throw new Error('Aborted');
				}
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
							status: `업데이트 다운로드 중: ${assetName}`,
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

			if (fs.statSync(partPath).size <= 1024 * 1024) {
				throw new Error('다운로드된 업데이트 파일이 손상되었습니다.');
			}

			fs.renameSync(partPath, finalPath);
			if (onProgress) {
				onProgress({
					status: `${assetName} 다운로드 완료`,
					progress: 100,
				});
			}

			return {
				success: true,
				filePath: finalPath,
				assetName,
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
					assetName,
					error: '업데이트 다운로드가 취소되었습니다.',
				};
			}
			if (attempt < maxAttempts) {
				if (onProgress) {
					onProgress({
						status: `업데이트 재연결 중 (${attempt}/${maxAttempts})...`,
						progress: 0,
					});
				}
				await sleepWithAbort(2000, signal).catch(() => undefined);
				continue;
			}
			return {
				success: false,
				assetName,
				error: `업데이트 다운로드 오류: ${msg}`,
			};
		}
	}

	return {
		success: false,
		assetName,
		error: '업데이트 다운로드에 실패했습니다.',
	};
}

export async function prepareAndLaunchUpdate(
	downloadedFilePath: string,
	options: {
		isPackaged: boolean;
		execPath: string;
		pid: number;
		platform?: NodeJS.Platform;
		openPath?: (p: string) => Promise<string>;
		showItemInFolder?: (p: string) => void;
	},
): Promise<AppUpdateInstallResultDTO> {
	if (!downloadedFilePath || !fs.existsSync(downloadedFilePath)) {
		return {
			success: false,
			error: '다운로드된 업데이트 파일을 찾을 수 없습니다.',
		};
	}

	const platform = options.platform || process.platform;
	const lower = downloadedFilePath.toLowerCase();

	if (platform === 'darwin') {
		const targetAppPath = options.isPackaged
			? resolveTargetAppBundlePath(options.execPath)
			: null;

		if (!targetAppPath || !lower.endsWith('.zip')) {
			if (options.showItemInFolder) {
				options.showItemInFolder(downloadedFilePath);
			} else if (options.openPath) {
				await options.openPath(path.dirname(downloadedFilePath));
			}
			return {
				success: false,
				fallbackOpened: true,
				error:
					'개발 모드 또는 수동 설치 파일이므로 다운로드 폴더를 열었습니다. 직접 설치해주세요.',
			};
		}

		try {
			fs.accessSync(path.dirname(targetAppPath), fs.constants.W_OK);
		} catch {
			if (options.showItemInFolder) {
				options.showItemInFolder(downloadedFilePath);
			}
			return {
				success: false,
				fallbackOpened: true,
				error:
					'앱 폴더에 쓰기 권한이 없어 자동 교체할 수 없습니다. 다운로드 폴더의 앱을 직접 /Applications로 이동해주세요.',
			};
		}

		const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'klas-update-stage-'));
		try {
			execFileSync('ditto', ['-xk', downloadedFilePath, stageDir], {
				stdio: 'ignore',
			});
			const appEntry = fs
				.readdirSync(stageDir, { withFileTypes: true })
				.find((e) => e.isDirectory() && e.name.toLowerCase().endsWith('.app'));

			if (!appEntry) {
				fs.rmSync(stageDir, { recursive: true, force: true });
				return {
					success: false,
					error: '업데이트 압축 파일에서 .app 번들을 찾지 못했습니다.',
				};
			}

			const stagedAppPath = path.join(stageDir, appEntry.name);
			const scriptPath = path.join(
				os.tmpdir(),
				`klas-apply-update-${options.pid}.sh`,
			);
			const scriptContent = buildMacUpdateScript({
				pid: options.pid,
				targetAppPath,
				stagedAppPath,
				stageDir,
				zipPath: downloadedFilePath,
				relaunch: true,
			});

			fs.writeFileSync(scriptPath, scriptContent, { mode: 0o700 });
			const child = spawn('/bin/sh', [scriptPath], {
				detached: true,
				stdio: 'ignore',
			});
			child.unref();

			return {
				success: true,
				willRestart: true,
			};
		} catch (err) {
			fs.rmSync(stageDir, { recursive: true, force: true });
			const msg = err instanceof Error ? err.message : String(err);
			return {
				success: false,
				error: `macOS 업데이트 준비 실패: ${msg}`,
			};
		}
	}

	if (platform === 'win32') {
		if (lower.endsWith('.exe')) {
			try {
				const child = spawn(downloadedFilePath, [], {
					detached: true,
					stdio: 'ignore',
				});
				child.unref();
				return {
					success: true,
					willRestart: true,
				};
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err);
				return {
					success: false,
					error: `Windows 설치 파일 실행 실패: ${msg}`,
				};
			}
		}

		if (options.showItemInFolder) {
			options.showItemInFolder(downloadedFilePath);
		}
		return {
			success: false,
			fallbackOpened: true,
			error: '포터블 ZIP 파일이므로 다운로드 폴더를 열었습니다.',
		};
	}

	if (options.showItemInFolder) {
		options.showItemInFolder(downloadedFilePath);
	}
	return {
		success: false,
		fallbackOpened: true,
		error: '현재 운영체제에서는 자동 설치를 지원하지 않아 폴더를 열었습니다.',
	};
}
