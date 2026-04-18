/**
 * 진행률 표시 뷰 (Senior Dev Rule: View)
 */
export class ProgressView {
    private m_progressItems = new Map<number, { 
        container: HTMLDivElement, 
        bar: HTMLDivElement, 
        percentText: HTMLSpanElement,
        etaText: HTMLSpanElement
    }>();

    constructor(private container: HTMLElement) {}

    public reset() {
        this.container.innerHTML = '';
        this.m_progressItems.clear();
    }

    public update(index: number, fileName: string, progress: number, eta?: number) {
        let item = this.m_progressItems.get(index);
        
        if (!item) {
            const itemContainer = document.createElement('div');
            itemContainer.className = 'progress-item';
            
            itemContainer.innerHTML = `
                <div class="progress-item-header">
                    <span class="progress-item-name">${fileName}</span>
                    <div style="display:flex; gap: 0.5rem; align-items:center;">
                        <span class="progress-item-eta" style="font-size: 0.65rem; color: var(--text-muted);"></span>
                        <span class="progress-item-percent">0%</span>
                    </div>
                </div>
                <div class="progress-item-bar-container">
                    <div class="progress-item-bar" style="width: 0%"></div>
                </div>
            `;
            
            this.container.appendChild(itemContainer);
            
            item = {
                container: itemContainer,
                bar: itemContainer.querySelector('.progress-item-bar') as HTMLDivElement,
                percentText: itemContainer.querySelector('.progress-item-percent') as HTMLSpanElement,
                etaText: itemContainer.querySelector('.progress-item-eta') as HTMLSpanElement
            };
            this.m_progressItems.set(index, item);
        }

        const roundedProgress = Math.round(progress);
        item.bar.style.width = `${roundedProgress}%`;
        item.percentText.textContent = `${roundedProgress}%`;
        
        if (item.etaText && eta !== undefined) {
            item.etaText.textContent = this.formatTime(eta);
        }
    }

    private formatTime(seconds: number): string {
        if (seconds === Infinity || isNaN(seconds)) return '계산 중...';
        if (seconds <= 0) return '완료';
        
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        
        const mDisplay = m < 10 && h > 0 ? `0${m}` : `${m}`;
        const sDisplay = s < 10 ? `0${s}` : `${s}`;
        
        return `남은 시간: ${h > 0 ? h + ':' : ''}${mDisplay}:${sDisplay}`;
    }
}
