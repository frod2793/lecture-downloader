import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Browser, ElementHandle, Page, launch } from 'puppeteer-core';
import { ChromeAiService, ChromeAuthStatusDTO } from './models/SummaryDTO';

let activeChromeBrowser: Browser | null = null;
let activeLoginProcess: ChildProcess | null = null;

function findChromeExecutable(): string {
	const candidates: string[] = [];

	if (process.platform === 'darwin') {
		candidates.push(
			'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
			path.join(
				os.homedir(),
				'Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
			),
		);
	} else if (process.platform === 'win32') {
		const roots = [
			process.env.PROGRAMFILES,
			process.env['PROGRAMFILES(X86)'],
			process.env.LOCALAPPDATA,
		].filter((v): v is string => Boolean(v));
		for (const root of roots) {
			candidates.push(path.join(root, 'Google/Chrome/Application/chrome.exe'));
		}
	} else {
		candidates.push(
			'/usr/bin/google-chrome',
			'/usr/bin/google-chrome-stable',
			'/usr/bin/chromium',
		);
	}

	const found = candidates.find(
		(candidate) =>
			fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
	);
	if (!found) {
		throw new Error(
			'설치된 Google Chrome을 찾을 수 없습니다. Chrome 브라우저를 설치해주세요.',
		);
	}
	return found;
}

function hasChromeSessionData(profileDir: string): boolean {
	if (!profileDir || !fs.existsSync(profileDir)) {
		return false;
	}
	const indicators = [
		path.join(profileDir, 'Default', 'Cookies'),
		path.join(profileDir, 'Default', 'Network', 'Cookies'),
		path.join(profileDir, 'Default', 'Preferences'),
	];
	return indicators.some((p) => fs.existsSync(p));
}

function getServiceUrl(service: ChromeAiService): string {
	return service === 'gemini'
		? 'https://gemini.google.com/app'
		: 'https://chatgpt.com';
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function closeLoginChromeProcess(): Promise<void> {
	const proc = activeLoginProcess;
	if (!proc) return;

	await new Promise<void>((resolve) => {
		let settled = false;
		const finish = () => {
			if (!settled) {
				settled = true;
				resolve();
			}
		};

		proc.once('exit', finish);
		try {
			proc.kill('SIGTERM');
		} catch {
			finish();
			return;
		}
		setTimeout(finish, 4000);
	});

	activeLoginProcess = null;
	await sleep(300);
}

export function getChromeAiStatus(
	service: ChromeAiService,
	profileDir: string,
): ChromeAuthStatusDTO {
	const connected = hasChromeSessionData(profileDir);
	const loginOpen = activeLoginProcess !== null;
	const serviceName = service === 'gemini' ? 'Google Gemini' : 'ChatGPT';
	return {
		service,
		connected,
		loginOpen,
		profilePath: profileDir,
		message: loginOpen
			? '일반 크롬 창이 열려 있습니다. 로그인 후 창을 닫거나 "로그인 완료" 버튼을 눌러주세요.'
			: connected
				? `${serviceName} 크롬 세션 프로필이 준비되어 있습니다.`
				: `${serviceName} 크롬 창에서 로그인하면 바로 요약에 사용할 수 있습니다.`,
	};
}

export async function resetChromeAiProfile(
	service: ChromeAiService,
	profileDir: string,
): Promise<ChromeAuthStatusDTO> {
	await closeLoginChromeProcess();
	if (activeChromeBrowser) {
		await activeChromeBrowser.close().catch(() => {});
		activeChromeBrowser = null;
	}
	if (profileDir && fs.existsSync(profileDir)) {
		fs.rmSync(profileDir, { recursive: true, force: true });
	}
	return getChromeAiStatus(service, profileDir);
}

export async function openChromeAiLogin(
	service: ChromeAiService,
	profileDir: string,
): Promise<ChromeAuthStatusDTO> {
	if (activeChromeBrowser) {
		throw new Error(
			'이미 요약 작업용 Chrome 창이 열려 있습니다. 작업이 끝난 뒤 다시 시도해주세요.',
		);
	}

	if (activeLoginProcess) {
		return {
			service,
			connected: hasChromeSessionData(profileDir),
			loginOpen: true,
			profilePath: profileDir,
			message:
				'이미 일반 크롬 로그인 창이 열려 있습니다. 로그인 후 크롬을 종료하거나 "로그인 완료"를 눌러주세요.',
		};
	}

	const chromePath = findChromeExecutable();
	fs.mkdirSync(profileDir, { recursive: true });

	const child = spawn(
		chromePath,
		[
			`--user-data-dir=${profileDir}`,
			'--no-first-run',
			'--no-default-browser-check',
			getServiceUrl(service),
		],
		{ stdio: 'ignore' },
	);
	activeLoginProcess = child;

	child.once('exit', () => {
		if (activeLoginProcess === child) {
			activeLoginProcess = null;
		}
	});

	return {
		service,
		connected: hasChromeSessionData(profileDir),
		loginOpen: true,
		profilePath: profileDir,
		message:
			'일반 크롬 창이 열렸습니다. 계정 로그인 후 창을 종료하거나 "로그인 완료" 버튼을 눌러주세요.',
	};
}

export async function completeChromeAiLogin(
	service: ChromeAiService,
	profileDir: string,
): Promise<ChromeAuthStatusDTO> {
	await closeLoginChromeProcess();
	return getChromeAiStatus(service, profileDir);
}

async function waitForComposer(
	page: Page,
	selectors: string[],
	waitMessage: string,
	onStage: (msg: string, ratio: number) => void,
	signal?: AbortSignal,
	blockedLoginUrlPart?: string,
): Promise<string> {
	const deadline = Date.now() + 180000;
	let notifiedLogin = false;

	while (Date.now() < deadline) {
		if (signal?.aborted) {
			throw new Error('Aborted');
		}

		if (blockedLoginUrlPart && page.url().includes(blockedLoginUrlPart)) {
			throw new Error(
				"Google 계정 로그인이 필요합니다. 먼저 '크롬으로 계정 로그인' 버튼으로 일반 크롬 창에서 로그인한 뒤 '로그인 완료'를 눌러주세요.",
			);
		}

		for (const selector of selectors) {
			const handle = await page.$(selector);
			if (handle) {
				const isVisible = await page.evaluate((el) => {
					const rect = el.getBoundingClientRect();
					return rect.width > 0 && rect.height > 0;
				}, handle);
				if (isVisible) {
					return selector;
				}
			}
		}

		if (!notifiedLogin) {
			onStage(waitMessage, 0.25);
			notifiedLogin = true;
		}
		await sleep(1000);
	}

	throw new Error(
		'크롬 창에서 입력창을 찾지 못했습니다. 로그인/인증 완료 후 다시 시도해주세요.',
	);
}

async function uploadFileToPage(
	page: Page,
	filePath: string,
	triggerSelectors: string[],
): Promise<void> {
	let fileInput = (await page.$('input[type="file"]')) as ElementHandle<HTMLInputElement> | null;

	if (!fileInput) {
		for (const selector of triggerSelectors) {
			const btn = await page.$(selector);
			if (btn) {
				await btn.click().catch(() => {});
				await sleep(600);
				fileInput = (await page.$('input[type="file"]')) as ElementHandle<HTMLInputElement> | null;
				if (fileInput) break;
			}
		}
	}

	if (!fileInput) {
		throw new Error(
			'웹 페이지에서 파일 첨부 입력 요소를 찾지 못했습니다. .txt/.srt/.vtt 또는 로컬 STT 모드를 이용해보세요.',
		);
	}

	await fileInput.uploadFile(filePath);
	await sleep(3000);
}

async function insertPromptAndSubmit(
	page: Page,
	composerSelector: string,
	promptText: string,
	sendButtonSelectors: string[],
): Promise<void> {
	await page.focus(composerSelector);
	await page.evaluate(
		(selector, text) => {
			const el = document.querySelector(selector) as HTMLElement | null;
			if (!el) return;
			el.focus();
			if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
				el.value = text;
				el.dispatchEvent(new Event('input', { bubbles: true }));
			} else {
				el.textContent = text;
				el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
			}
		},
		composerSelector,
		promptText,
	);

	await sleep(500);

	for (const btnSelector of sendButtonSelectors) {
		const btn = await page.$(btnSelector);
		if (btn) {
			const disabled = await page.evaluate(
				(el) =>
					(el as HTMLButtonElement).disabled ||
					el.getAttribute('aria-disabled') === 'true',
				btn,
			);
			if (!disabled) {
				await btn.click();
				return;
			}
		}
	}

	await page.keyboard.press('Enter');
}

async function waitForStableMarkdownResponse(
	page: Page,
	responseSelector: string,
	stopButtonSelectors: string[],
	initialCount: number,
	signal?: AbortSignal,
): Promise<string> {
	const deadline = Date.now() + 240000;
	let lastText = '';
	let stableSince = 0;

	while (Date.now() < deadline) {
		if (signal?.aborted) {
			throw new Error('Aborted');
		}

		const isGenerating = await page.evaluate((stops) => {
			return stops.some((sel) => {
				const el = document.querySelector(sel);
				if (!el) return false;
				const rect = el.getBoundingClientRect();
				return rect.width > 0 && rect.height > 0;
			});
		}, stopButtonSelectors);

		const snapshot = await page.evaluate(
			(sel, minIndex) => {
				const nodes = Array.from(document.querySelectorAll(sel));
				if (nodes.length === 0) return { count: 0, text: '', html: '' };
				const target =
					nodes.length > minIndex ? nodes[nodes.length - 1] : nodes[nodes.length - 1];
				return {
					count: nodes.length,
					text: (target.textContent || '').trim(),
					html: target.innerHTML,
				};
			},
			responseSelector,
			initialCount,
		);

		const hasNewContent =
			snapshot.count > initialCount && snapshot.text.length > 20;

		if (hasNewContent) {
			if (snapshot.text !== lastText) {
				lastText = snapshot.text;
				stableSince = Date.now();
			} else if (!isGenerating && Date.now() - stableSince >= 3500) {
				const markdown = await page.evaluate((sel) => {
					const nodes = Array.from(document.querySelectorAll(sel));
					const root = nodes[nodes.length - 1];
					if (!root) return '';

					const convertNode = (node: Node): string => {
						if (node.nodeType === Node.TEXT_NODE) {
							return node.textContent || '';
						}
						if (node.nodeType !== Node.ELEMENT_NODE) {
							return '';
						}
						const el = node as HTMLElement;
						const tag = el.tagName.toLowerCase();
						const childrenText = Array.from(el.childNodes)
							.map(convertNode)
							.join('');

						if (tag === 'h1') return `# ${childrenText.trim()}\n\n`;
						if (tag === 'h2') return `## ${childrenText.trim()}\n\n`;
						if (tag === 'h3') return `### ${childrenText.trim()}\n\n`;
						if (tag === 'strong' || tag === 'b')
							return `**${childrenText.trim()}**`;
						if (tag === 'code') {
							if (el.parentElement?.tagName.toLowerCase() === 'pre') {
								return childrenText;
							}
							return `\`${childrenText.trim()}\``;
						}
						if (tag === 'pre') return `\n\`\`\`\n${childrenText.trim()}\n\`\`\`\n\n`;
						if (tag === 'li') return `- ${childrenText.trim()}\n`;
						if (tag === 'ul' || tag === 'ol') return `${childrenText}\n`;
						if (tag === 'p') return `${childrenText.trim()}\n\n`;
						if (tag === 'br') return '\n';
						if (tag === 'hr') return '\n---\n\n';
						return childrenText;
					};

					return convertNode(root).replace(/\n{3,}/g, '\n\n').trim();
				}, responseSelector);

				return markdown || lastText;
			}
		}

		await sleep(1000);
	}

	throw new Error('크롬 AI 응답 대기 시간이 초과되었습니다.');
}

export async function summarizeWithChromeWeb(params: {
	service: ChromeAiService;
	lectureTitle: string;
	promptText: string;
	audioFilePath?: string;
	profileDir: string;
	onStage: (msg: string, ratio: number) => void;
	signal?: AbortSignal;
}): Promise<string> {
	if (activeChromeBrowser) {
		throw new Error(
			'이미 다른 Chrome AI 창이 실행 중입니다. 기존 창이 닫힌 후 다시 시도해주세요.',
		);
	}

	await closeLoginChromeProcess();
	fs.mkdirSync(params.profileDir, { recursive: true });
	params.onStage('전용 크롬 창 여는 중...', 0.2);

	const browser = await launch({
		headless: false,
		channel: 'chrome',
		userDataDir: params.profileDir,
		defaultViewport: null,
		args: ['--no-first-run', '--no-default-browser-check'],
	});
	activeChromeBrowser = browser;

	const onAbort = () => {
		browser.close().catch(() => {});
	};
	if (params.signal) {
		params.signal.addEventListener('abort', onAbort, { once: true });
	}

	try {
		const pages = await browser.pages();
		const page = pages[0] || (await browser.newPage());
		await page.goto(getServiceUrl(params.service), {
			waitUntil: 'domcontentloaded',
		});

		if (params.service === 'gemini') {
			const composer = await waitForComposer(
				page,
				[
					'div.ql-editor[contenteditable="true"]',
					'rich-textarea [contenteditable="true"]',
					'textarea',
				],
				'크롬 창에서 Google 계정 로그인/인증을 완료해주세요...',
				params.onStage,
				params.signal,
				'accounts.google.com',
			);

			if (params.audioFilePath) {
				params.onStage('Gemini 웹에 강의 오디오 첨부 중...', 0.45);
				await uploadFileToPage(page, params.audioFilePath, [
					'button[aria-label*="파일"]',
					'button[aria-label*="Upload"]',
					'button[aria-label*="추가"]',
					'button[aria-label*="Add"]',
				]);
			}

			const initialCount = await page.$$eval(
				'model-response .markdown, message-content .markdown, .model-response-text',
				(els) => els.length,
			);

			params.onStage('Gemini 웹으로 강의 요약 요청 중...', 0.65);
			await insertPromptAndSubmit(page, composer, params.promptText, [
				'button[aria-label*="보내기"]',
				'button[aria-label*="Send"]',
				'button.send-button',
			]);

			params.onStage('Gemini 웹 응답 생성 대기 중...', 0.8);
			return await waitForStableMarkdownResponse(
				page,
				'model-response .markdown, message-content .markdown, .model-response-text',
				['button[aria-label*="중지"]', 'button[aria-label*="Stop"]'],
				initialCount,
				params.signal,
			);
		}

		const composer = await waitForComposer(
			page,
			['#prompt-textarea', 'div[contenteditable="true"][id="prompt-textarea"]'],
			'크롬 창에서 ChatGPT 계정 로그인/확인을 완료해주세요...',
			params.onStage,
			params.signal,
		);

		if (params.audioFilePath) {
			params.onStage('ChatGPT 웹에 강의 파일 첨부 중...', 0.45);
			await uploadFileToPage(page, params.audioFilePath, [
				'button[aria-label*="파일"]',
				'button[aria-label*="Attach"]',
				'button[data-testid="composer-plus-btn"]',
			]);
		}

		const initialCount = await page.$$eval(
			'[data-message-author-role="assistant"] .markdown',
			(els) => els.length,
		);

		params.onStage('ChatGPT 웹으로 강의 요약 요청 중...', 0.65);
		await insertPromptAndSubmit(page, composer, params.promptText, [
			'button[data-testid="send-button"]',
			'button[aria-label*="보내기"]',
			'button[aria-label*="Send"]',
		]);

		params.onStage('ChatGPT 웹 응답 생성 대기 중...', 0.8);
		return await waitForStableMarkdownResponse(
			page,
			'[data-message-author-role="assistant"] .markdown',
			['button[data-testid="stop-button"]', 'button[aria-label*="Stop"]'],
			initialCount,
			params.signal,
		);
	} finally {
		if (params.signal) {
			params.signal.removeEventListener('abort', onAbort);
		}
		await browser.close().catch(() => {});
		if (activeChromeBrowser === browser) {
			activeChromeBrowser = null;
		}
	}
}
