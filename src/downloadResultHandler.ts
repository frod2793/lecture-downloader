import type { DownloadResultDTO } from './models/DownloadResultDTO';

export interface DownloadResultHandlers {
    onLog: (message: string, type: 'info' | 'error' | 'warning') => void;
    onProgressUpdate: (status: string, progress: number) => void;
    onAlert: (message: string) => void;
    onContainerVisibility?: (visible: boolean) => void;
}

export function handleDownloadResult(
    result: DownloadResultDTO,
    handlers: DownloadResultHandlers
): void {
    if (result.isCanceled || result.canceledCount > 0) {
        handlers.onLog(
            `다운로드 취소됨: 성공 ${result.successCount}건, 취소 ${result.canceledCount}건, 실패 ${result.failureCount}건`,
            'warning'
        );
        handlers.onProgressUpdate(
            `작업 취소됨 (성공: ${result.successCount}, 취소: ${result.canceledCount}, 실패: ${result.failureCount})`,
            100
        );
        handlers.onContainerVisibility?.(true);
    } else if (result.failureCount > 0) {
        handlers.onLog(
            `다운로드 부분 완료: 성공 ${result.successCount}건, 실패 ${result.failureCount}건`,
            'warning'
        );
        if (result.failedItems && result.failedItems.length > 0) {
            const failNames = result.failedItems.map(f => f.title).join(', ');
            handlers.onLog(`실패 항목: ${failNames}`, 'error');
        }
        handlers.onProgressUpdate(
            `일부 실패 (성공: ${result.successCount}건 / 실패: ${result.failureCount}건)`,
            100
        );
        handlers.onContainerVisibility?.(true);
    } else {
        handlers.onLog('모든 다운로드 및 변환 작업 완료', 'info');
        handlers.onProgressUpdate('모든 작업 완료', 100);
        handlers.onAlert('모든 작업이 완료되었습니다.');
        handlers.onContainerVisibility?.(false);
    }
}
