import './index.css';

interface OnlineClass {
	subjNm: string;
	subj: string;
	yearhakgi: string;
}

declare global {
	interface Window {
		bridge: {
			getOnlineClassList: (
				id: string,
				pw: string,
			) => Promise<OnlineClass[]>;
			getClassContents: (
				id: string,
				pw: string,
				subjectName: string,
			) => Promise<string[]>;
			selectDownloadDir: () => Promise<string | null>;
			downloadVideos: (
				videoInfos: any[],
				downloadDir: string,
				options?: { shouldConvert?: boolean }
			) => Promise<void>;
			onDownloadProgress: (
				callback: (status: string, progress: number, individual?: { index: number; fileName: string; progress: number }) => void,
			) => void;
			cancelDownload: () => Promise<void>;
		};
	}
}

const elements = {
	loginBtn: document.getElementById('login-btn') as HTMLButtonElement,
	idInput: document.getElementById('username') as HTMLInputElement,
	pwInput: document.getElementById('password') as HTMLInputElement,
	classListContainer: document.getElementById(
		'class-list-container',
	) as HTMLElement,
	selectDirBtn: document.getElementById(
		'select-dir-btn',
	) as HTMLButtonElement,
	selectedDirPath: document.getElementById(
		'selected-dir-path',
	) as HTMLSpanElement,
	progressContainer: document.getElementById(
		'progress-container',
	) as HTMLDivElement,
	progressStatus: document.getElementById(
		'progress-status',
	) as HTMLSpanElement,
	progressPercent: document.getElementById(
		'progress-percent',
	) as HTMLSpanElement,
	downloadProgress: document.getElementById(
		'download-progress',
	) as HTMLProgressElement,
	stopBtn: document.getElementById('stop-btn') as HTMLButtonElement,
    saveLoginCheckbox: document.getElementById('save-login') as HTMLInputElement,
    convertMp3Checkbox: document.getElementById('convert-mp3') as HTMLInputElement,
    debugLogView: document.getElementById('debug-log-view') as HTMLDivElement,
    copyLogsBtn: document.getElementById('copy-logs-btn') as HTMLButtonElement,
    clearLogsBtn: document.getElementById('clear-logs-btn') as HTMLButtonElement,
    individualProgressList: document.getElementById('individual-progress-list') as HTMLDivElement,
} as const;

/**
 * 디버그 로그 관리자 (Senior Dev Rule: Clean Code & Separation)
 */
class LogManager
{
    private logEntries: { time: string; msg: string; type: 'info' | 'error' }[] = [];

    constructor(private viewElement: HTMLElement) {}

    public addLog(message: string, type: 'info' | 'error' = 'info')
    {
        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        
        this.logEntries.push({ time: timeStr, msg: message, type });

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
    }

    public clear()
    {
        this.logEntries = [];
        this.viewElement.innerHTML = '';
        this.addLog('로그가 초기화되었습니다.', 'info');
    }

    public async copyToClipboard()
    {
        if (this.logEntries.length === 0) return;

        const fullLog = this.logEntries
            .map(e => `[${e.time}] ${e.type.toUpperCase()}: ${e.msg}`)
            .join('\n');

        try
        {
            await navigator.clipboard.writeText(fullLog);
            alert('로그가 클립보드에 복사되었습니다.');
        }
        catch (err)
        {
            console.error('Failed to copy logs:', err);
            alert('로그 복사에 실패했습니다.');
        }
    }
}

const logManager = new LogManager(elements.debugLogView);
logManager.addLog('온라인 강의 다운로더 준비 완료', 'info');

/**
 * 개별 다운로드 진행률 관리자
 */
class DownloadProgressManager
{
    private progressItems = new Map<number, { 
        container: HTMLDivElement, 
        bar: HTMLDivElement, 
        percentText: HTMLSpanElement 
    }>();

    constructor(private container: HTMLElement) {}

    public reset()
    {
        this.container.innerHTML = '';
        this.progressItems.clear();
    }

    public update(index: number, fileName: string, progress: number)
    {
        let item = this.progressItems.get(index);
        
        if (!item)
        {
            const itemContainer = document.createElement('div');
            itemContainer.className = 'progress-item';
            
            itemContainer.innerHTML = `
                <div class="progress-item-header">
                    <span class="progress-item-name">${fileName}</span>
                    <span class="progress-item-percent">0%</span>
                </div>
                <div class="progress-item-bar-container">
                    <div class="progress-item-bar" style="width: 0%"></div>
                </div>
            `;
            
            this.container.appendChild(itemContainer);
            
            item = {
                container: itemContainer,
                bar: itemContainer.querySelector('.progress-item-bar') as HTMLDivElement,
                percentText: itemContainer.querySelector('.progress-item-percent') as HTMLSpanElement
            };
            this.progressItems.set(index, item);
        }

        const roundedProgress = Math.round(progress);
        item.bar.style.width = `${roundedProgress}%`;
        item.percentText.textContent = `${roundedProgress}%`;
    }
}

const progressManager = new DownloadProgressManager(elements.individualProgressList);

let selectedDownloadDir: string | null = null;


// 로컬 스토리지 키 정의
const STORAGE_KEYS = {
    ID: 'saved-id',
    PW: 'saved-pw', // Base64 인코딩되어 저장됨
    CHECKED: 'is-save-checked',
};

// 저장된 정보 불러오기
const loadSavedCredentials = () =>
{
    const savedId = localStorage.getItem(STORAGE_KEYS.ID);
    const savedPw = localStorage.getItem(STORAGE_KEYS.PW);
    const isChecked = localStorage.getItem(STORAGE_KEYS.CHECKED) === 'true';

    if (isChecked && savedId)
    {
        elements.idInput.value = savedId;
        elements.saveLoginCheckbox.checked = true;

        if (savedPw)
        {
            try
            {
                elements.pwInput.value = window.atob(savedPw); // Base64 디코딩
            }
            catch (e)
            {
                console.error('Failed to decode saved password');
            }
        }
    }
};

// 정보 저장 로직
const saveCredentials = (id: string, pw: string, isChecked: boolean) =>
{
    if (isChecked)
    {
        localStorage.setItem(STORAGE_KEYS.ID, id);
        localStorage.setItem(STORAGE_KEYS.PW, window.btoa(pw)); // Base64 인코딩
        localStorage.setItem(STORAGE_KEYS.CHECKED, 'true');
    }
    else
    {
        localStorage.removeItem(STORAGE_KEYS.ID);
        localStorage.removeItem(STORAGE_KEYS.PW);
        localStorage.setItem(STORAGE_KEYS.CHECKED, 'false');
    }
};

// 초기화 호출
loadSavedCredentials();


const showMessage = (
	container: HTMLElement,
	message: string,
	type: 'error' | 'info' = 'info',
) => {
	const color = type === 'error' ? 'red' : 'black';
	container.innerHTML = `<p style="color: ${color};">${escapeHtml(message)}</p>`;
};

const showLoading = (container: HTMLElement, isLoading: boolean) => {
	if (isLoading) {
		container.innerHTML = '<p>Loading...</p>';
	}
};

const escapeHtml = (text: string): string => {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
};

const validateCredentials = (id: string, pw: string): boolean => {
	if (!id.trim() || !pw.trim()) {
		showMessage(
			elements.classListContainer,
			'아이디와 비밀번호를 입력해주세요.',
			'error',
		);
		return false;
	}
	return true;
};

const handleSelectDir = async () =>
{
	const dir = await window.bridge.selectDownloadDir();
	if (dir)
	{
		selectedDownloadDir = dir;
		elements.selectedDirPath.textContent = dir;
		elements.selectedDirPath.style.color = 'black';
        logManager.addLog(`다운로드 폴더 선택됨: ${dir}`, 'info');
	}
};

const updateProgress = (status: string, progress: number) => {
	elements.progressStatus.textContent = status;
	elements.progressPercent.textContent = `${Math.round(progress)}%`;
	elements.downloadProgress.value = progress;
};

const handleStop = async () => {
	await window.bridge.cancelDownload();
	elements.progressStatus.textContent = '취소 중...';
	elements.stopBtn.disabled = true;
};

// 진행률 리스너 등록
window.bridge.onDownloadProgress((status: string, progress: number, individual?: { index: number; fileName: string; progress: number }) => {
	updateProgress(status, progress);
    if (individual)
    {
        progressManager.update(individual.index, individual.fileName, individual.progress);
    }
});


const handleClassClick = async (
    subjectName: string,
    id: string,
    pw: string,
) =>
{
    if (!selectedDownloadDir)
    {
        showMessage(
            elements.classListContainer,
            '먼저 다운로드 폴더를 선택해주세요.',
            'error',
        );
        return;
    }

    logManager.addLog(`과목 선택됨: ${subjectName}`, 'info');
    showMessage(
        elements.classListContainer,
        `${subjectName} 강의 목록 및 영상 URL 추출 중...`,
        'info',
    );

    try
    {
        const contents = await window.bridge.getClassContents(
            id,
            pw,
            subjectName,
        );
        logManager.addLog(`${subjectName}에서 ${contents.length}개의 컨텐츠 발견`, 'info');

        if (contents.length === 0)
        {
            showMessage(
                elements.classListContainer,
                '다운로드할 강의가 없습니다.',
                'info',
            );
            return;
        }

        // 외부 링크 필터링 및 알림
        const internalInfos = contents.filter(
            (info) => !info.videoUrl.startsWith('EXTERNAL_LINK:'),
        );
        const externalUrls = contents
            .filter((info) => info.videoUrl.startsWith('EXTERNAL_LINK:'))
            .map((info) => info.videoUrl.replace('EXTERNAL_LINK:', ''));

        if (externalUrls.length > 0)
        {
            alert(
                `외부 링크가 발견되어 다운로드에서 제외되었습니다:\n\n${externalUrls.join('\n')}`,
            );
        }

        if (internalInfos.length === 0)
        {
            showMessage(
                elements.classListContainer,
                '다운로드 가능한 내부 영상이 없습니다.',
                'info',
            );
            return;
        }

        // UI 초기화 및 표시
        elements.progressContainer.style.display = 'block';
        elements.stopBtn.disabled = false;
        progressManager.reset();
        updateProgress('다운로드 준비 중...', 0);
        showMessage(elements.classListContainer, '', 'info'); // 메시지 클리어

        await window.bridge.downloadVideos(internalInfos, selectedDownloadDir, {
            shouldConvert: elements.convertMp3Checkbox.checked
        });

        logManager.addLog('다운로드 프로세스 완료', 'info');

        showMessage(
            elements.classListContainer,
            '모든 작업이 완료되었습니다.',
            'info',
        );
    }
    catch (error)
    {
        const errorMessage =
            error instanceof Error ? error.message : 'Unknown error';
        logManager.addLog(`오류 발생: ${errorMessage}`, 'error');
        if (
            errorMessage.includes('cancelled') ||
            errorMessage.includes('Aborted')
        )
        {
            showMessage(
                elements.classListContainer,
                '작업이 취소되었습니다.',
                'info',
            );
        }
        else
        {
            showMessage(
                elements.classListContainer,
                `오류 발생: ${errorMessage}`,
                'error',
            );
        }
    }
    finally
    {
        elements.progressContainer.style.display = 'none';
        elements.stopBtn.disabled = true;
    }
};

// 로그 조작 이벤트 등록
elements.copyLogsBtn.addEventListener('click', () => logManager.copyToClipboard());
elements.clearLogsBtn.addEventListener('click', () => logManager.clear());


// 테이블 행 생성
const createClassRow = (
	cls: OnlineClass,
	id: string,
	pw: string,
): HTMLTableRowElement => {
	const row = document.createElement('tr');
	row.style.cursor = 'pointer';
	row.dataset.subjectName = cls.subjNm;

	const cell = document.createElement('td');
	cell.style.border = '1px solid #ddd';
	cell.style.padding = '8px';
	cell.textContent = cls.subjNm;

	row.appendChild(cell);
	row.addEventListener('click', () => handleClassClick(cls.subjNm, id, pw));
	return row;
};

// 수업 목록 렌더링
const renderClassList = (classes: OnlineClass[], id: string, pw: string) => {
	const container = elements.classListContainer;

	if (classes.length === 0) {
		showMessage(container, '등록된 수업이 없습니다.', 'info');
		return;
	}

	// 테이블 구조 생성
	const table = document.createElement('table');
	table.style.width = '100%';
	table.style.borderCollapse = 'collapse';
	table.style.marginTop = '20px';

	const thead = document.createElement('thead');
	const headerRow = document.createElement('tr');
	const headerCell = document.createElement('th');
	headerCell.style.border = '1px solid #ddd';
	headerCell.style.padding = '8px';
	headerCell.style.backgroundColor = '#f2f2f2';
	headerCell.style.textAlign = 'left';
	headerCell.textContent = '과목';

	headerRow.appendChild(headerCell);
	thead.appendChild(headerRow);
	table.appendChild(thead);

	// tbody 생성 및 행 추가
	const tbody = document.createElement('tbody');
	const fragment = document.createDocumentFragment();

	classes.forEach((cls) => {
		fragment.appendChild(createClassRow(cls, id, pw));
	});

	tbody.appendChild(fragment);
	table.appendChild(tbody);

	container.innerHTML = '';
	container.appendChild(table);
};

const handleLogin = async () => {
	const id = elements.idInput.value;
	const pw = elements.pwInput.value;
    const isSaveChecked = elements.saveLoginCheckbox.checked;

	if (!validateCredentials(id, pw)) {
		return;
	}

    // 로그인 정보 저장/삭제 처리
    saveCredentials(id, pw, isSaveChecked);

	const container = elements.classListContainer;

	showLoading(container, true);

    try {
        logManager.addLog(`로그인 시도 중... (ID: ${id})`, 'info');
		const onlineClassList = await window.bridge.getOnlineClassList(id, pw);
        logManager.addLog('로그인 성공 및 강의 목록 수신 완료', 'info');
		renderClassList(onlineClassList, id, pw);
	} catch (error) {
		const errorMessage =
			error instanceof Error ? error.message : 'Unknown error';
        logManager.addLog(`로그인 실패: ${errorMessage}`, 'error');
		showMessage(container, `로그인 실패: ${errorMessage}`, 'error');
		console.error('Login error:', error);
	}
};

// 이벤트 리스너 등록
elements.loginBtn.addEventListener('click', handleLogin);
elements.selectDirBtn.addEventListener('click', handleSelectDir);
elements.stopBtn.addEventListener('click', handleStop);
