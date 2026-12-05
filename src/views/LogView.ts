/**
 * 디버그 로그 뷰 (Senior Dev Rule: View - Only Visualization)
 */
export class LogView {
    private m_logEntries: { time: string; msg: string; type: 'info' | 'error' }[] = [];

    constructor(
        private viewElement: HTMLElement,
        private latestPreviewEl?: HTMLElement | null,
    ) {}

    public addLog(message: string, type: 'info' | 'error' = 'info') {
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        
        this.m_logEntries.push({ time: timeStr, msg: message, type });

        const entryDiv = document.createElement('div');
        entryDiv.className = 'log-entry';
        
        const timeSpan = document.createElement('span');
        timeSpan.className = 'log-time';
        timeSpan.textContent = `[${timeStr}]`;

        const msgSpan = document.createElement('span');
        msgSpan.className = type === 'error' ? 'log-msg-error' : 'log-msg-info';
        msgSpan.textContent = message;

        entryDiv.appendChild(timeSpan);
        entryDiv.appendChild(msgSpan);
        
        this.viewElement.appendChild(entryDiv);
        this.viewElement.scrollTop = this.viewElement.scrollHeight;

        if (this.latestPreviewEl) {
            this.latestPreviewEl.textContent = message;
        }
    }

    public clear() {
        this.m_logEntries = [];
        this.viewElement.innerHTML = '';
        this.addLog('로그가 초기화되었습니다.', 'info');
    }

    public async copyToClipboard() {
        if (this.m_logEntries.length === 0) return;

        const fullLog = this.m_logEntries
            .map(e => `[${e.time}] ${e.type.toUpperCase()}: ${e.msg}`)
            .join('\n');

        try {
            await navigator.clipboard.writeText(fullLog);
            alert('로그가 클립보드에 복사되었습니다.');
        } catch (err) {
            console.error('Failed to copy logs:', err);
            alert('로그 복사에 실패했습니다.');
        }
    }
}
