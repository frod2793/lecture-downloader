import { safeStorage, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import {
	GoogleOAuthConfigDTO,
	GoogleOAuthStatusDTO,
} from './models/SummaryDTO';

interface StoredOAuthData {
	clientId?: string;
	clientSecretEnc?: string;
	clientSecretPlain?: string;
	projectId?: string;
	email?: string;
	accessTokenEnc?: string;
	accessTokenPlain?: string;
	refreshTokenEnc?: string;
	refreshTokenPlain?: string;
	expiresAt?: number;
}

interface TokenEndpointResponse {
	access_token?: string;
	refresh_token?: string;
	expires_in?: number;
	error?: string;
	error_description?: string;
}

interface UserInfoResponse {
	email?: string;
}

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

const OAUTH_SCOPES = [
	'openid',
	'email',
	'https://www.googleapis.com/auth/generative-language',
	'https://www.googleapis.com/auth/cloud-platform',
].join(' ');

function encryptSecret(value: string | undefined): {
	enc?: string;
	plain?: string;
} {
	if (!value) return {};
	try {
		if (safeStorage && safeStorage.isEncryptionAvailable()) {
			return { enc: safeStorage.encryptString(value).toString('base64') };
		}
	} catch {
		// fallback when safeStorage is unavailable (e.g. headless test runner)
	}
	return { plain: value };
}

function decryptSecret(enc?: string, plain?: string): string {
	if (enc) {
		try {
			if (safeStorage && safeStorage.isEncryptionAvailable()) {
				return safeStorage.decryptString(Buffer.from(enc, 'base64'));
			}
		} catch {
			return '';
		}
	}
	return plain || '';
}

function loadOAuthStore(storePath: string): StoredOAuthData {
	if (!storePath || !fs.existsSync(storePath)) {
		return {};
	}
	try {
		return JSON.parse(fs.readFileSync(storePath, 'utf-8')) as StoredOAuthData;
	} catch {
		return {};
	}
}

function saveOAuthStore(storePath: string, data: StoredOAuthData): void {
	fs.mkdirSync(path.dirname(storePath), { recursive: true });
	fs.writeFileSync(storePath, JSON.stringify(data, null, 2), {
		encoding: 'utf-8',
		mode: 0o600,
	});
}

function getFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.listen(0, '127.0.0.1', () => {
			const addr = srv.address();
			if (!addr || typeof addr === 'string') {
				srv.close(() => reject(new Error('포트 할당 실패')));
				return;
			}
			srv.close(() => resolve(addr.port));
		});
		srv.on('error', reject);
	});
}

function base64UrlEncode(buf: Buffer): string {
	return buf
		.toString('base64')
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
}

function buildResultHtml(title: string, body: string, isError = false): string {
	const accent = isError ? '#e43b44' : '#38b764';
	return `<!doctype html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<title>${title}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #262942; color: #181425; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .box { background: #fffaf0; border: 4px solid #181425; box-shadow: 8px 8px 0 #181425; padding: 2rem; max-width: 460px; text-align: center; }
  .badge { display: inline-block; background: ${accent}; color: #fff; padding: 0.35rem 0.85rem; font-weight: 700; border: 3px solid #181425; margin-bottom: 1rem; }
  h1 { font-size: 1.25rem; margin: 0 0 0.75rem 0; }
  p { font-size: 0.95rem; line-height: 1.5; margin: 0; }
</style>
</head>
<body>
  <div class="box">
    <div class="badge">${isError ? 'AUTH FAILED' : 'AUTH COMPLETE'}</div>
    <h1>${title}</h1>
    <p>${body}</p>
  </div>
</body>
</html>`;
}

export function parseGoogleClientSecretFile(
	filePath: string,
): GoogleOAuthConfigDTO {
	if (!filePath || !fs.existsSync(filePath)) {
		throw new Error('선택한 JSON 파일을 찾을 수 없습니다.');
	}
	const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as {
		installed?: {
			client_id?: string;
			client_secret?: string;
			project_id?: string;
		};
		web?: {
			client_id?: string;
			client_secret?: string;
			project_id?: string;
		};
	};
	const block = raw.installed || raw.web;
	if (!block?.client_id) {
		throw new Error(
			'올바른 Google OAuth 클라이언트 JSON(client_secret_*.json)이 아닙니다.',
		);
	}
	return {
		clientId: block.client_id,
		clientSecret: block.client_secret,
		projectId: block.project_id,
	};
}

export function getGoogleOAuthStatus(storePath: string): GoogleOAuthStatusDTO {
	const data = loadOAuthStore(storePath);
	const accessToken = decryptSecret(
		data.accessTokenEnc,
		data.accessTokenPlain,
	);
	const refreshToken = decryptSecret(
		data.refreshTokenEnc,
		data.refreshTokenPlain,
	);
	const clientSecret = decryptSecret(
		data.clientSecretEnc,
		data.clientSecretPlain,
	);
	const connected = Boolean(accessToken || refreshToken);

	return {
		connected,
		email: data.email,
		projectId: data.projectId,
		clientId: data.clientId,
		hasClientSecret: Boolean(clientSecret),
		message: connected
			? `${data.email || 'Google 계정'} 인증 완료 — 앱 내에서 직접 Gemini API 요약을 실행합니다.`
			: 'Google OAuth Client ID를 입력한 뒤 Chrome으로 로그인해주세요.',
	};
}

export async function startGoogleOAuthLogin(
	config: GoogleOAuthConfigDTO,
	storePath: string,
): Promise<GoogleOAuthStatusDTO> {
	const clientId = config.clientId?.trim();
	if (!clientId) {
		throw new Error(
			'Google Cloud OAuth Client ID를 입력하거나 client_secret.json을 불러와주세요.',
		);
	}

	const existing = loadOAuthStore(storePath);
	const clientSecret =
		config.clientSecret?.trim() ||
		decryptSecret(existing.clientSecretEnc, existing.clientSecretPlain);
	const projectId = config.projectId?.trim() || existing.projectId;

	const codeVerifier = base64UrlEncode(crypto.randomBytes(32));
	const codeChallenge = base64UrlEncode(
		crypto.createHash('sha256').update(codeVerifier).digest(),
	);
	const state = base64UrlEncode(crypto.randomBytes(16));
	const port = await getFreePort();
	const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;

	const authCode = await new Promise<string>((resolve, reject) => {
		let timeoutHandle: NodeJS.Timeout | null = null;
		const server = http.createServer((req, res) => {
			if (!req.url) {
				res.writeHead(404);
				res.end();
				return;
			}

			const url = new URL(req.url, `http://127.0.0.1:${port}`);
			if (url.pathname !== '/oauth/callback') {
				res.writeHead(404);
				res.end('Not found');
				return;
			}

			const returnedState = url.searchParams.get('state');
			const error = url.searchParams.get('error');
			const code = url.searchParams.get('code');

			if (error) {
				res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
				res.end(
					buildResultHtml(
						'Google 계정 인증이 취소되었습니다',
						`오류 코드: ${error}. 앱으로 돌아가 다시 시도해주세요.`,
						true,
					),
				);
				cleanup();
				reject(new Error(`Google OAuth 오류: ${error}`));
				return;
			}

			if (!code || returnedState !== state) {
				res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
				res.end(
					buildResultHtml(
						'인증 응답 검증 실패',
						'state 또는 인증 코드가 올바르지 않습니다. 앱으로 돌아가 다시 시도해주세요.',
						true,
					),
				);
				cleanup();
				reject(new Error('Google OAuth state 검증 실패'));
				return;
			}

			res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
			res.end(
				buildResultHtml(
					'Google 계정 인증 완료!',
					'이 브라우저 탭을 닫고 온라인 강의 다운로더 앱으로 돌아가세요.',
					false,
				),
			);
			cleanup();
			resolve(code);
		});

		const cleanup = () => {
			if (timeoutHandle) {
				clearTimeout(timeoutHandle);
				timeoutHandle = null;
			}
			server.close();
		};

		server.listen(port, '127.0.0.1', () => {
			const authUrl = new URL(GOOGLE_AUTH_URL);
			authUrl.searchParams.set('client_id', clientId);
			authUrl.searchParams.set('redirect_uri', redirectUri);
			authUrl.searchParams.set('response_type', 'code');
			authUrl.searchParams.set('scope', OAUTH_SCOPES);
			authUrl.searchParams.set('access_type', 'offline');
			authUrl.searchParams.set('prompt', 'consent');
			authUrl.searchParams.set('code_challenge', codeChallenge);
			authUrl.searchParams.set('code_challenge_method', 'S256');
			authUrl.searchParams.set('state', state);

			shell.openExternal(authUrl.toString()).catch((err) => {
				cleanup();
				reject(err);
			});
		});

		timeoutHandle = setTimeout(() => {
			cleanup();
			reject(
				new Error(
					'Google OAuth 인증 시간이 초과되었습니다(3분). 다시 시도해주세요.',
				),
			);
		}, 180000);
	});

	const tokenBody = new URLSearchParams({
		code: authCode,
		client_id: clientId,
		code_verifier: codeVerifier,
		redirect_uri: redirectUri,
		grant_type: 'authorization_code',
	});
	if (clientSecret) {
		tokenBody.set('client_secret', clientSecret);
	}

	const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: tokenBody.toString(),
	});
	const tokenJson = (await tokenRes.json()) as TokenEndpointResponse;
	if (!tokenRes.ok || !tokenJson.access_token) {
		throw new Error(
			`Google 토큰 교환 실패: ${tokenJson.error_description || tokenJson.error || tokenRes.status}`,
		);
	}

	let email: string | undefined;
	try {
		const userRes = await fetch(GOOGLE_USERINFO_URL, {
			headers: { Authorization: `Bearer ${tokenJson.access_token}` },
		});
		if (userRes.ok) {
			const userJson = (await userRes.json()) as UserInfoResponse;
			email = userJson.email;
		}
	} catch {
		// email lookup is best-effort
	}

	const secretEnc = encryptSecret(clientSecret);
	const accessEnc = encryptSecret(tokenJson.access_token);
	const refreshToken =
		tokenJson.refresh_token ||
		decryptSecret(existing.refreshTokenEnc, existing.refreshTokenPlain);
	const refreshEnc = encryptSecret(refreshToken);

	saveOAuthStore(storePath, {
		clientId,
		clientSecretEnc: secretEnc.enc,
		clientSecretPlain: secretEnc.plain,
		projectId,
		email,
		accessTokenEnc: accessEnc.enc,
		accessTokenPlain: accessEnc.plain,
		refreshTokenEnc: refreshEnc.enc,
		refreshTokenPlain: refreshEnc.plain,
		expiresAt: Date.now() + (tokenJson.expires_in || 3600) * 1000,
	});

	return getGoogleOAuthStatus(storePath);
}

export async function getValidGoogleOAuthToken(
	storePath: string,
	tokenEndpoint = GOOGLE_TOKEN_URL,
): Promise<{ accessToken: string; projectId?: string }> {
	const data = loadOAuthStore(storePath);
	const accessToken = decryptSecret(
		data.accessTokenEnc,
		data.accessTokenPlain,
	);
	const refreshToken = decryptSecret(
		data.refreshTokenEnc,
		data.refreshTokenPlain,
	);
	const clientSecret = decryptSecret(
		data.clientSecretEnc,
		data.clientSecretPlain,
	);

	if (!accessToken && !refreshToken) {
		throw new Error(
			"Google 계정 OAuth 인증이 필요합니다. 'Chrome으로 Google 로그인' 버튼을 눌러 먼저 인증해주세요.",
		);
	}

	const isExpiring =
		!accessToken || !data.expiresAt || data.expiresAt - Date.now() < 60000;

	if (!isExpiring && accessToken) {
		return { accessToken, projectId: data.projectId };
	}

	if (!refreshToken || !data.clientId) {
		if (accessToken) {
			return { accessToken, projectId: data.projectId };
		}
		throw new Error(
			'Google OAuth 토큰이 만료되었습니다. 다시 로그인해주세요.',
		);
	}

	const refreshBody = new URLSearchParams({
		client_id: data.clientId,
		refresh_token: refreshToken,
		grant_type: 'refresh_token',
	});
	if (clientSecret) {
		refreshBody.set('client_secret', clientSecret);
	}

	const res = await fetch(tokenEndpoint, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: refreshBody.toString(),
	});
	const json = (await res.json()) as TokenEndpointResponse;
	if (!res.ok || !json.access_token) {
		throw new Error(
			`Google OAuth 토큰 갱신 실패: ${json.error_description || json.error || res.status}`,
		);
	}

	const newAccessEnc = encryptSecret(json.access_token);
	saveOAuthStore(storePath, {
		...data,
		accessTokenEnc: newAccessEnc.enc,
		accessTokenPlain: newAccessEnc.plain,
		expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
	});

	return { accessToken: json.access_token, projectId: data.projectId };
}

export async function logoutGoogleOAuth(
	storePath: string,
): Promise<GoogleOAuthStatusDTO> {
	const data = loadOAuthStore(storePath);
	const token =
		decryptSecret(data.refreshTokenEnc, data.refreshTokenPlain) ||
		decryptSecret(data.accessTokenEnc, data.accessTokenPlain);

	if (token) {
		await fetch(`${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(token)}`, {
			method: 'POST',
		}).catch(() => {});
	}

	saveOAuthStore(storePath, {
		clientId: data.clientId,
		clientSecretEnc: data.clientSecretEnc,
		clientSecretPlain: data.clientSecretPlain,
		projectId: data.projectId,
	});

	return getGoogleOAuthStatus(storePath);
}
