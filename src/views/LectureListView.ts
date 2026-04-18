import { OnlineClassDTO } from '../models/OnlineClassDTO';
import { LectureMetadataDTO } from '../models/LectureMetadataDTO';
import { LectureSelectorViewModel } from '../viewmodels/LectureSelectorViewModel';

/**
 * 강의 목록 표시 뷰 (Senior Dev Rule: View - Data Binding)
 */
export class LectureListView {
    constructor(private container: HTMLElement) {}

    public renderClassList(
        classes: OnlineClassDTO[], 
        onClassClick: (subjectName: string) => void
    ) {
        this.container.innerHTML = '';
        classes.forEach((c) => {
            const btn = document.createElement('button');
            btn.className = 'class-item';
            btn.innerHTML = `
                <div class="class-name">${this.escapeHtml(c.subjNm)}</div>
                <div class="class-info">${c.yearhakgi} | ${c.subj}</div>
            `;
            btn.onclick = () => onClassClick(c.subjNm);
            this.container.appendChild(btn);
        });
    }

    public renderLectureList(
        subjectName: string,
        lectures: LectureMetadataDTO[],
        viewModel: LectureSelectorViewModel,
        onDownloadClick: () => void
    ) {
        this.container.innerHTML = `
            <div class="lecture-header">
                <h3>${this.escapeHtml(subjectName)}</h3>
                <div class="lecture-actions">
                    <button id="select-all-btn" class="btn btn-secondary small">전체 선택</button>
                    <button id="select-none-btn" class="btn btn-secondary small">선택 해제</button>
                    <button id="start-download-btn" class="btn btn-primary small" ${viewModel.getSelectionCount() === 0 ? 'disabled' : ''}>
                        ${viewModel.getSelectionCount()}개 다운로드
                    </button>
                </div>
            </div>
            <div id="lecture-items-container"></div>
        `;

        const itemsContainer = this.container.querySelector('#lecture-items-container') as HTMLElement;
        const selectAllBtn = this.container.querySelector('#select-all-btn') as HTMLButtonElement;
        const selectNoneBtn = this.container.querySelector('#select-none-btn') as HTMLButtonElement;
        const downloadBtn = this.container.querySelector('#start-download-btn') as HTMLButtonElement;

        selectAllBtn.onclick = () => {
            viewModel.selectAll();
            this.updateLectureSelection(lectures, viewModel, downloadBtn);
        };
        selectNoneBtn.onclick = () => {
            viewModel.selectNone();
            this.updateLectureSelection(lectures, viewModel, downloadBtn);
        };
        downloadBtn.onclick = onDownloadClick;

        this.renderLectureItems(itemsContainer, lectures, viewModel, downloadBtn);
    }

    private renderLectureItems(
        container: HTMLElement, 
        lectures: LectureMetadataDTO[], 
        viewModel: LectureSelectorViewModel,
        downloadBtn: HTMLButtonElement
    ) {
        container.innerHTML = '';
        lectures.forEach((l) => {
            const item = document.createElement('div');
            item.className = `lecture-item ${viewModel.isSelected(l.index) ? 'selected' : ''}`;
            item.innerHTML = `
                <div class="lecture-check">
                    <input type="checkbox" ${viewModel.isSelected(l.index) ? 'checked' : ''}>
                </div>
                <div class="lecture-info">
                    <div class="lecture-title">${this.escapeHtml(l.title)}</div>
                </div>
            `;
            
            item.onclick = (e) => {
                if ((e.target as HTMLElement).tagName !== 'INPUT') {
                    const checkbox = item.querySelector('input') as HTMLInputElement;
                    checkbox.checked = !checkbox.checked;
                }
                viewModel.toggleSelection(l.index);
                item.classList.toggle('selected', viewModel.isSelected(l.index));
                this.updateDownloadButton(viewModel, downloadBtn);
            };

            container.appendChild(item);
        });
    }

    private updateLectureSelection(
        lectures: LectureMetadataDTO[], 
        viewModel: LectureSelectorViewModel,
        downloadBtn: HTMLButtonElement
    ) {
        const items = this.container.querySelectorAll('.lecture-item');
        items.forEach((item, index) => {
            const isSelected = viewModel.isSelected(lectures[index].index);
            item.classList.toggle('selected', isSelected);
            (item.querySelector('input') as HTMLInputElement).checked = isSelected;
        });
        this.updateDownloadButton(viewModel, downloadBtn);
    }

    private updateDownloadButton(viewModel: LectureSelectorViewModel, btn: HTMLButtonElement) {
        const count = viewModel.getSelectionCount();
        btn.disabled = count === 0;
        btn.textContent = `${count}개 다운로드`;
    }

    private escapeHtml(text: string): string {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    public showMessage(message: string, type: 'error' | 'info' = 'info') {
        const color = type === 'error' ? 'var(--error-color)' : 'var(--text-color)';
        this.container.innerHTML = `<p style="color: ${color}; padding: 1rem; text-align: center;">${this.escapeHtml(message)}</p>`;
    }

    public showLoading() {
        this.container.innerHTML = '<div class="loading-spinner"></div><p style="text-align:center; margin-top:0.5rem;">데이터를 불러오는 중...</p>';
    }
}
