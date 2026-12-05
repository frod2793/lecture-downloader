import {
	SummaryResultDTO,
	SummaryTargetFileDTO,
} from '../models/SummaryDTO';
import { SummaryViewModel } from '../viewmodels/SummaryViewModel';

export class SummaryView {
	private activeResultIndex = 0;

	constructor(
		private fileListEl: HTMLElement,
		private resultContainerEl: HTMLElement,
		private resultTabsEl: HTMLElement,
		private markdownViewEl: HTMLElement,
		private progressContainerEl: HTMLElement,
		private progressStatusEl: HTMLElement,
		private progressPercentEl: HTMLElement,
		private progressBarEl: HTMLProgressElement,
	) {}

	public renderFileList(
		files: SummaryTargetFileDTO[],
		viewModel: SummaryViewModel,
		onSelectionChange: () => void,
		onViewExistingSummary: (file: SummaryTargetFileDTO) => void,
	): void {
		this.fileListEl.innerHTML = '';

		if (files.length === 0) {
			this.fileListEl.innerHTML =
				'<div class="summary-empty">선택된 강의 파일이 없습니다. 파일 선택 또는 다운로드 폴더 불러오기를 눌러주세요.</div>';
			return;
		}

		files.forEach((file) => {
			const row = document.createElement('div');
			row.className = `summary-file-item ${viewModel.isSelected(file.filePath) ? 'selected' : ''}`;

			const checkWrap = document.createElement('div');
			checkWrap.className = 'lecture-check';
			const checkbox = document.createElement('input');
			checkbox.type = 'checkbox';
			checkbox.checked = viewModel.isSelected(file.filePath);
			checkWrap.appendChild(checkbox);

			const info = document.createElement('div');
			info.className = 'summary-file-info';
			const nameEl = document.createElement('div');
			nameEl.className = 'summary-file-name';
			nameEl.textContent = file.fileName;
			info.appendChild(nameEl);

			if (file.sizeMB > 0) {
				const metaEl = document.createElement('div');
				metaEl.className = 'summary-file-meta';
				metaEl.textContent = `${file.sizeMB} MB`;
				info.appendChild(metaEl);
			}

			row.appendChild(checkWrap);
			row.appendChild(info);

			if (file.hasSummary && file.summaryPath) {
				const badgeBtn = document.createElement('button');
				badgeBtn.type = 'button';
				badgeBtn.className = 'btn btn-secondary small summary-badge';
				badgeBtn.textContent = '요약 보기';
				badgeBtn.onclick = (e) => {
					e.stopPropagation();
					onViewExistingSummary(file);
				};
				row.appendChild(badgeBtn);
			}

			row.onclick = (e) => {
				if ((e.target as HTMLElement).tagName !== 'INPUT') {
					checkbox.checked = !checkbox.checked;
				}
				viewModel.toggleFile(file.filePath);
				row.classList.toggle('selected', viewModel.isSelected(file.filePath));
				onSelectionChange();
			};

			this.fileListEl.appendChild(row);
		});
	}

	public showProgress(status: string, percent: number): void {
		this.progressContainerEl.style.display = 'block';
		this.progressStatusEl.textContent = status;
		const clamped = Math.max(0, Math.min(100, Math.round(percent)));
		this.progressPercentEl.textContent = `${clamped}%`;
		this.progressBarEl.value = clamped;
	}

	public hideProgress(): void {
		this.progressContainerEl.style.display = 'none';
	}

	public renderResults(results: SummaryResultDTO[]): void {
		const successful = results.filter((r) => r.success);
		if (successful.length === 0) {
			if (results.length > 0) {
				this.resultContainerEl.style.display = 'block';
				this.resultTabsEl.innerHTML = '';
				const errors = results
					.filter((r) => !r.success)
					.map((r) => `- ${r.fileName}: ${r.error || '알 수 없는 오류'}`)
					.join('\n');
				this.markdownViewEl.innerHTML = this.renderMarkdownHtml(
					`## 요약 실패\n\n${errors}`,
				);
			}
			return;
		}

		this.activeResultIndex = 0;
		this.resultContainerEl.style.display = 'block';
		this.renderTabs(successful);
		this.showResultItem(successful[0]);
	}

	public getActiveResult(results: SummaryResultDTO[]): SummaryResultDTO | null {
		const successful = results.filter((r) => r.success);
		return successful[this.activeResultIndex] || successful[0] || null;
	}

	private renderTabs(results: SummaryResultDTO[]): void {
		this.resultTabsEl.innerHTML = '';
		if (results.length <= 1) return;

		results.forEach((res, index) => {
			const tab = document.createElement('button');
			tab.type = 'button';
			tab.className = `btn btn-secondary small summary-tab ${index === this.activeResultIndex ? 'active' : ''}`;
			tab.textContent = res.fileName.replace(/\.[^.]+$/, '');
			tab.onclick = () => {
				this.activeResultIndex = index;
				this.renderTabs(results);
				this.showResultItem(res);
			};
			this.resultTabsEl.appendChild(tab);
		});
	}

	private showResultItem(result: SummaryResultDTO): void {
		this.markdownViewEl.innerHTML = this.renderMarkdownHtml(
			result.summaryMarkdown,
		);
	}

	private renderMarkdownHtml(markdown: string): string {
		const lines = markdown.replace(/\r\n/g, '\n').split('\n');
		const htmlParts: string[] = [];
		let inList = false;

		const closeList = () => {
			if (inList) {
				htmlParts.push('</ul>');
				inList = false;
			}
		};

		for (const rawLine of lines) {
			const line = rawLine.trim();
			if (!line) {
				closeList();
				continue;
			}

			if (line.startsWith('### ')) {
				closeList();
				htmlParts.push(`<h3>${this.formatInline(line.slice(4))}</h3>`);
			} else if (line.startsWith('## ')) {
				closeList();
				htmlParts.push(`<h2>${this.formatInline(line.slice(3))}</h2>`);
			} else if (line.startsWith('# ')) {
				closeList();
				htmlParts.push(`<h1>${this.formatInline(line.slice(2))}</h1>`);
			} else if (/^[-*]\s+/.test(line)) {
				if (!inList) {
					htmlParts.push('<ul>');
					inList = true;
				}
				htmlParts.push(
					`<li>${this.formatInline(line.replace(/^[-*]\s+/, ''))}</li>`,
				);
			} else if (/^\d+\.\s+/.test(line)) {
				if (!inList) {
					htmlParts.push('<ul>');
					inList = true;
				}
				htmlParts.push(`<li>${this.formatInline(line)}</li>`);
			} else if (line === '---') {
				closeList();
				htmlParts.push('<hr />');
			} else {
				closeList();
				htmlParts.push(`<p>${this.formatInline(line)}</p>`);
			}
		}

		closeList();
		return htmlParts.join('');
	}

	private formatInline(text: string): string {
		const escaped = this.escapeHtml(text);
		return escaped
			.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
			.replace(/`([^`]+)`/g, '<code>$1</code>');
	}

	private escapeHtml(text: string): string {
		const div = document.createElement('div');
		div.textContent = text;
		return div.innerHTML;
	}
}
