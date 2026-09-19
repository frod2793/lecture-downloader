export interface DownloadResultItemDTO {
    index: number;
    title: string;
    reason?: string;
}

export interface DownloadResultDTO {
    total: number;
    successCount: number;
    failureCount: number;
    canceledCount: number;
    failedItems: DownloadResultItemDTO[];
    isCanceled: boolean;
}
