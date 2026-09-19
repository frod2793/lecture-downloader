import type { DownloadResultDTO } from '../models/DownloadResultDTO';
import type { LectureMetadataDTO } from '../models/LectureMetadataDTO';

/**
 * 다운로드 프로세스 관리 뷰모델 (Senior Dev Rule: MVVM)
 */
export class DownloadViewModel {
    private m_selectedDownloadDir: string | null = null;
    private m_isDownloading = false;

    public get selectedDownloadDir(): string | null {
        return this.m_selectedDownloadDir;
    }

    public set selectedDownloadDir(value: string | null) {
        this.m_selectedDownloadDir = value;
    }

    public get isDownloading(): boolean {
        return this.m_isDownloading;
    }

    public async selectDirectory(): Promise<string | null> {
        const dir = await window.bridge.selectDownloadDir();
        if (dir) {
            this.m_selectedDownloadDir = dir;
        }
        return dir;
    }

    public async startDownload(
        lectures: LectureMetadataDTO[],
        shouldConvert: boolean,
        id: string,
        pw: string,
        subjectName: string
    ): Promise<DownloadResultDTO> {
        if (!this.m_selectedDownloadDir) {
            throw new Error('다운로드 폴더가 선택되지 않았습니다.');
        }
        if (this.m_isDownloading) {
            throw new Error('이미 다운로드 작업이 진행 중입니다.');
        }

        this.m_isDownloading = true;
        try {
            return await window.bridge.downloadVideos(lectures, this.m_selectedDownloadDir, {
                shouldConvert,
                id,
                pw,
                subjectName
            });
        } finally {
            this.m_isDownloading = false;
        }
    }

    public async cancelDownload(): Promise<void> {
        await window.bridge.cancelDownload();
    }
}
