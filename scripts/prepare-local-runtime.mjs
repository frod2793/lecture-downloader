import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LLAMA_TAG = 'b13004';
const WHISPER_WIN_TAG = 'b5907';
const WHISPER_SRC_TAG = 'v1.9.6';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BIN_DIR = path.join(ROOT_DIR, 'bin');
const LLAMA_DIR = path.join(BIN_DIR, 'llama');
const WHISPER_DIR = path.join(BIN_DIR, 'whisper');

function commandExists(cmd) {
	try {
		execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], {
			stdio: 'ignore',
		});
		return true;
	} catch {
		return false;
	}
}

async function downloadFile(url, destPath) {
	console.log(`[prepare-local-runtime] Downloading: ${url}`);
	const res = await fetch(url, { redirect: 'follow' });
	if (!res.ok || !res.body) {
		throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
	}
	const buf = Buffer.from(await res.arrayBuffer());
	fs.writeFileSync(destPath, buf);
	console.log(
		`[prepare-local-runtime] Saved ${(buf.length / (1024 * 1024)).toFixed(1)} MB to ${destPath}`,
	);
}

function resetDir(dirPath) {
	fs.rmSync(dirPath, { recursive: true, force: true });
	fs.mkdirSync(dirPath, { recursive: true });
}

async function prepareMacOS(tempDir) {
	// 1. Download llama.cpp macOS arm64 prebuilt binaries
	resetDir(LLAMA_DIR);
	const llamaArchive = path.join(tempDir, 'llama-macos-arm64.tar.gz');
	const llamaExtract = path.join(tempDir, 'llama-extract');
	fs.mkdirSync(llamaExtract, { recursive: true });

	const llamaUrl = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/llama-${LLAMA_TAG}-bin-macos-arm64.tar.gz`;
	await downloadFile(llamaUrl, llamaArchive);

	execFileSync('tar', ['-xzf', llamaArchive, '-C', llamaExtract], {
		stdio: 'inherit',
	});

	const entries = fs.readdirSync(llamaExtract, { withFileTypes: true });
	const subDirEntry = entries.find((e) => e.isDirectory());
	const sourceDir = subDirEntry
		? path.join(llamaExtract, subDirEntry.name)
		: llamaExtract;

	for (const entry of fs.readdirSync(sourceDir)) {
		if (entry === 'llama-server' || entry.startsWith('lib') && entry.endsWith('.dylib')) {
			const src = path.join(sourceDir, entry);
			const dst = path.join(LLAMA_DIR, entry);
			execFileSync('cp', ['-a', src, dst], { stdio: 'inherit' });
		}
	}

	const llamaServerPath = path.join(LLAMA_DIR, 'llama-server');
	if (!fs.existsSync(llamaServerPath)) {
		throw new Error('llama-server binary not found after extraction.');
	}
	fs.chmodSync(llamaServerPath, 0o755);
	console.log('[prepare-local-runtime] llama-server prepared:', llamaServerPath);

	// 2. Build static Metal whisper-cli if cmake is available
	if (!commandExists('cmake')) {
		const msg =
			'[prepare-local-runtime] cmake not found; skipping whisper-cli build on local dev machine (system whisper-cli fallback will be used).';
		if (process.env.CI) {
			throw new Error(msg);
		}
		console.warn(msg);
		return;
	}

	resetDir(WHISPER_DIR);
	const whisperSrcDir = path.join(tempDir, 'whisper.cpp');
	const whisperBuildDir = path.join(tempDir, 'whisper-build');

	console.log(
		`[prepare-local-runtime] Cloning whisper.cpp ${WHISPER_SRC_TAG}...`,
	);
	execFileSync(
		'git',
		[
			'clone',
			'--depth',
			'1',
			'--branch',
			WHISPER_SRC_TAG,
			'https://github.com/ggml-org/whisper.cpp.git',
			whisperSrcDir,
		],
		{ stdio: 'inherit' },
	);

	execFileSync(
		'cmake',
		[
			'-S',
			whisperSrcDir,
			'-B',
			whisperBuildDir,
			'-DCMAKE_BUILD_TYPE=Release',
			'-DBUILD_SHARED_LIBS=OFF',
			'-DGGML_METAL=ON',
			'-DGGML_METAL_EMBED_LIBRARY=ON',
			'-DWHISPER_BUILD_EXAMPLES=ON',
			'-DWHISPER_BUILD_TESTS=OFF',
			'-DWHISPER_BUILD_SERVER=OFF',
		],
		{ stdio: 'inherit' },
	);

	execFileSync(
		'cmake',
		['--build', whisperBuildDir, '--target', 'whisper-cli', '-j'],
		{ stdio: 'inherit' },
	);

	const builtWhisperCli = path.join(whisperBuildDir, 'bin', 'whisper-cli');
	if (!fs.existsSync(builtWhisperCli)) {
		throw new Error(`Built whisper-cli not found at ${builtWhisperCli}`);
	}

	const destWhisperCli = path.join(WHISPER_DIR, 'whisper-cli');
	fs.copyFileSync(builtWhisperCli, destWhisperCli);
	fs.chmodSync(destWhisperCli, 0o755);

	const otoolOut = execFileSync('otool', ['-L', destWhisperCli], {
		encoding: 'utf-8',
	});
	console.log('[prepare-local-runtime] whisper-cli otool -L:\n' + otoolOut);
	if (/\/opt\/homebrew|\/usr\/local/.test(otoolOut)) {
		throw new Error(
			'whisper-cli unexpectedly links against /opt/homebrew or /usr/local!',
		);
	}
	console.log('[prepare-local-runtime] whisper-cli prepared:', destWhisperCli);
}

async function prepareWindows(tempDir) {
	// 1. Download llama.cpp Windows CPU x64
	resetDir(LLAMA_DIR);
	const llamaZip = path.join(tempDir, 'llama-win-cpu-x64.zip');
	const llamaExtract = path.join(tempDir, 'llama-extract');
	fs.mkdirSync(llamaExtract, { recursive: true });

	const llamaUrl = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/llama-${LLAMA_TAG}-bin-win-cpu-x64.zip`;
	await downloadFile(llamaUrl, llamaZip);

	execFileSync(
		'powershell',
		[
			'-NoProfile',
			'-Command',
			`Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${llamaZip}', '${llamaExtract}')`,
		],
		{ stdio: 'inherit' },
	);

	for (const entry of fs.readdirSync(llamaExtract)) {
		if (entry === 'llama-server.exe' || entry.toLowerCase().endsWith('.dll')) {
			fs.copyFileSync(
				path.join(llamaExtract, entry),
				path.join(LLAMA_DIR, entry),
			);
		}
	}

	if (!fs.existsSync(path.join(LLAMA_DIR, 'llama-server.exe'))) {
		throw new Error('llama-server.exe not found after extraction.');
	}
	console.log('[prepare-local-runtime] llama-server.exe prepared.');

	// 2. Download whisper.cpp Windows x64
	resetDir(WHISPER_DIR);
	const whisperZip = path.join(tempDir, 'whisper-bin-x64.zip');
	const whisperExtract = path.join(tempDir, 'whisper-extract');
	fs.mkdirSync(whisperExtract, { recursive: true });

	const whisperUrl = `https://github.com/ggml-org/whisper.cpp/releases/download/${WHISPER_WIN_TAG}/whisper-bin-x64.zip`;
	await downloadFile(whisperUrl, whisperZip);

	execFileSync(
		'powershell',
		[
			'-NoProfile',
			'-Command',
			`Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${whisperZip}', '${whisperExtract}')`,
		],
		{ stdio: 'inherit' },
	);

	const releaseDir = fs.existsSync(path.join(whisperExtract, 'Release'))
		? path.join(whisperExtract, 'Release')
		: whisperExtract;

	for (const entry of fs.readdirSync(releaseDir)) {
		if (entry === 'whisper-cli.exe' || entry.toLowerCase().endsWith('.dll')) {
			fs.copyFileSync(
				path.join(releaseDir, entry),
				path.join(WHISPER_DIR, entry),
			);
		}
	}

	if (!fs.existsSync(path.join(WHISPER_DIR, 'whisper-cli.exe'))) {
		throw new Error('whisper-cli.exe not found after extraction.');
	}
	console.log('[prepare-local-runtime] whisper-cli.exe prepared.');
}

async function main() {
	const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'klas-runtime-'));
	try {
		if (process.platform === 'darwin') {
			await prepareMacOS(tempDir);
		} else if (process.platform === 'win32') {
			await prepareWindows(tempDir);
		} else {
			console.log(
				`[prepare-local-runtime] Unsupported platform ${process.platform}; skipping.`,
			);
		}
	} finally {
		fs.rmSync(tempDir, { recursive: true, force: true });
	}
}

main().catch((err) => {
	console.error('[prepare-local-runtime] Error:', err);
	process.exit(1);
});
