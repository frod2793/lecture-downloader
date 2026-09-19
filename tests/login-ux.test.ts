import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { LoginViewModel } from '../src/viewmodels/LoginViewModel.ts';

describe('Login UX', () => {
    const viewModel = new LoginViewModel();

    it('비밀번호 표시 여부에 맞는 input type을 반환한다', () => {
        assert.strictEqual(viewModel.getPasswordInputType(false), 'password');
        assert.strictEqual(viewModel.getPasswordInputType(true), 'text');
    });

    it('네트워크 오류와 그 외 로그인 실패를 구분해 안내한다', () => {
        assert.strictEqual(
            viewModel.getLoginFailureMessage(new Error('net::ERR_NAME_NOT_RESOLVED')),
            '네트워크 연결을 확인한 후 다시 시도해주세요.'
        );
        assert.strictEqual(
            viewModel.getLoginFailureMessage(new Error('Waiting failed: 30000ms exceeded')),
            '아이디와 비밀번호를 확인한 후 다시 시도해주세요.'
        );
    });

    it('비밀번호 표시와 로그인 실패 안내를 렌더러에 연결한다', () => {
        const projectRoot = path.resolve(import.meta.dirname, '..');
        const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
        const renderer = fs.readFileSync(path.join(projectRoot, 'src/renderer.ts'), 'utf8');

        assert.match(html, /id="show-password"/);
        assert.match(renderer, /showPasswordCheckbox\.onchange/);
        assert.match(renderer, /getPasswordInputType/);
        assert.match(renderer, /getLoginFailureMessage/);
        assert.match(renderer, /alert\(userMessage\)/);
    });
});
