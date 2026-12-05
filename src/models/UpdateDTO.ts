export interface AppUpdateInfoDTO {
	currentVersion: string;
	latestVersion: string;
	hasUpdate: boolean;
	releaseName: string;
	releaseNotes: string;
	releaseUrl: string;
	publishedAt?: string;
	assetName?: string;
	assetUrl?: string;
	assetSizeMB?: number;
	canAutoInstall: boolean;
	error?: string;
}

export interface AppUpdateProgressDTO {
	status: string;
	progress: number;
	downloadedMB?: number;
	totalMB?: number;
}

export interface AppUpdateDownloadResultDTO {
	success: boolean;
	filePath?: string;
	assetName?: string;
	error?: string;
}

export interface AppUpdateInstallResultDTO {
	success: boolean;
	willRestart?: boolean;
	fallbackOpened?: boolean;
	error?: string;
}
