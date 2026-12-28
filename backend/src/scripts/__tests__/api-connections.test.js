// frontend/scripts/api-connections.js: every API call of the screens reaches a mounted route. Runs with the backend
// tests because it loads the Express application; skipped where only the backend is present (its Docker image).
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const script = path.resolve(__dirname, '../../../../frontend/scripts/api-connections.js');
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, APP_ENV: 'test' } });

(fs.existsSync(script) ? describe : describe.skip)('frontend calls and backend routes', () => {
  test('every call of the frontend has a route', () => {
    const result = run();
    expect(result.stdout + result.stderr).toContain('0 without a route, 0 not worked out');
    expect(result.status).toBe(0);
  }, 60000);

  test('a wrong path, a wrong method and a call that cannot be worked out fail with their file and line', () => {
    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'api-connections-'));
    try {
      fs.writeFileSync(path.join(src, 'Wrong.js'), [
        "import { apiFetch } from './services/apiClient';",
        "const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\\/$/, '')}/api`;",
        'export const good = (id) => apiFetch(`${API_URL}/projects/${id}`);',
        'export const wrongPath = () => apiFetch(`${API_URL}/projcts`);',
        "export const wrongMethod = (id) => apiFetch(`${API_URL}/users/${id}/reset-password`, { method: 'PUT' });",
        'export const unknown = () => apiFetch(window.somewhere);',
        '',
      ].join('\n'));
      const result = run('--src', src);
      const out = result.stdout + result.stderr;
      expect(result.status).toBe(1);
      expect(out).toMatch(/Wrong\.js:4\b/);
      expect(out).toMatch(/Wrong\.js:5\b/);
      expect(out).toMatch(/Wrong\.js:6\b/);
      expect(out).not.toMatch(/Wrong\.js:3\b/);
    } finally { fs.rmSync(src, { recursive: true, force: true }); }
  }, 60000);
});
