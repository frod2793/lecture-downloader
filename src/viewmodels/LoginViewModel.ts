/**
 * 로그인 및 자격 증명 관리 뷰모델 (Senior Dev Rule: MVVM)
 */
export class LoginViewModel {
    private static readonly STORAGE_KEYS = {
        ID: 'saved-id',
        PW: 'saved-pw', // Base64 인코딩되어 저장됨
        CHECKED: 'is-save-checked',
    };

    public loadSavedCredentials(): { id: string; pw: string; isChecked: boolean } {
        const savedId = localStorage.getItem(LoginViewModel.STORAGE_KEYS.ID) || '';
        const savedPw = localStorage.getItem(LoginViewModel.STORAGE_KEYS.PW) || '';
        const isChecked = localStorage.getItem(LoginViewModel.STORAGE_KEYS.CHECKED) === 'true';

        let pw = '';
        if (isChecked && savedPw) {
            try {
                pw = window.atob(savedPw); // Base64 디코딩
            } catch (e) {
                console.error('Failed to decode saved password');
            }
        }

        return { id: isChecked ? savedId : '', pw, isChecked };
    }

    public saveCredentials(id: string, pw: string, isChecked: boolean): void {
        if (isChecked) {
            localStorage.setItem(LoginViewModel.STORAGE_KEYS.ID, id);
            localStorage.setItem(LoginViewModel.STORAGE_KEYS.PW, window.btoa(pw)); // Base64 인코딩
            localStorage.setItem(LoginViewModel.STORAGE_KEYS.CHECKED, 'true');
        } else {
            localStorage.removeItem(LoginViewModel.STORAGE_KEYS.ID);
            localStorage.removeItem(LoginViewModel.STORAGE_KEYS.PW);
            localStorage.setItem(LoginViewModel.STORAGE_KEYS.CHECKED, 'false');
        }
    }

    public validate(id: string, pw: string): string | null {
        if (!id.trim() || !pw.trim()) {
            return '아이디와 비밀번호를 입력해주세요.';
        }
        return null;
    }

    public getPasswordInputType(isVisible: boolean): 'text' | 'password' {
        return isVisible ? 'text' : 'password';
    }

    public getLoginFailureMessage(error: unknown): string {
        const message = error instanceof Error ? error.message : String(error);
        return /net::ERR|ECONN|ENOTFOUND|ETIMEDOUT/i.test(message)
            ? '네트워크 연결을 확인한 후 다시 시도해주세요.'
            : '아이디와 비밀번호를 확인한 후 다시 시도해주세요.';
    }
}
