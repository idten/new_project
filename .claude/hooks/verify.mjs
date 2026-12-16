// Claude Code 훅: lint → build → test를 차례로 돌리고, 실패하면 exit 2로 오류를 Claude에게 돌려준다.
//
// - Stop        Claude가 응답을 끝내려 할 때. 마지막 검사 이후 파일이 바뀌었을 때만 돈다.
//               실패하면 Claude가 멈추지 않고 오류를 읽고 고친다 (연속 MAX_STOP_RETRIES번까지).
// - PreToolUse  `git commit` 직전 (settings.json의 if 조건). 실패하면 커밋을 막는다.
// - 직접 실행    `node .claude/hooks/verify.mjs` → 항상 검사하고, 실패하면 exit 1.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const STATE_FILE = path.join(ROOT, '.claude', 'hooks', '.verify-state.json');
const STEPS = ['lint', 'build', 'test'];
const IGNORED = new Set(['node_modules', 'dist', '.git', path.basename(STATE_FILE), 'settings.local.json']);
const MAX_STOP_RETRIES = 3;
const STEP_TIMEOUT_MS = 120_000;
const TAIL_LINES = 40;

function readInput() {
  if (process.stdin.isTTY) return {};
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

// 프로젝트 파일 내용의 지문. 바뀐 게 없으면 검사를 건너뛰는 데 쓴다.
function fingerprint() {
  const hash = createHash('sha256');
  const walk = dir => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      if (IGNORED.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) hash.update(path.relative(ROOT, p)).update('\0').update(readFileSync(p)).update('\0');
    }
  };
  walk(ROOT);
  return hash.digest('hex');
}

const loadState = () => {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
};
const saveState = state => {
  try {
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch {
    // 상태 저장 실패는 다음 번에 검사를 한 번 더 할 뿐이다.
  }
};

function runChecks(log = () => {}) {
  const pkgPath = path.join(ROOT, 'package.json');
  if (!existsSync(pkgPath)) return { ok: true, ran: [] };
  const scripts = JSON.parse(readFileSync(pkgPath, 'utf8')).scripts ?? {};
  const ran = [];
  for (const step of STEPS) {
    if (!scripts[step]) continue;
    log(`▶ npm run ${step}`);
    const r = spawnSync(`npm run ${step}`, {
      cwd: ROOT,
      shell: true,
      encoding: 'utf8',
      timeout: STEP_TIMEOUT_MS,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });
    if (r.status !== 0) {
      const lines = `${r.stdout ?? ''}\n${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}`
        .split(/\r?\n/)
        .filter(l => l.trim() && !/^npm (error|ERR!)/.test(l));
      return { ok: false, ran, step, output: lines.slice(-TAIL_LINES).join('\n') };
    }
    ran.push(step);
  }
  return { ok: true, ran };
}

// settings.json의 if 필터는 복잡한 명령(여러 줄, $(...))이면 일단 훅을 실행시킨다.
// 그래서 여기서도 명령을 &&, ||, ;, |, 줄바꿈으로 나눠 실제 `git ... commit`인지 다시 확인한다.
const GIT_COMMIT = /^\s*(?:\w+=\S*\s+)*git(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+commit\b/;
const isGitCommit = command => String(command ?? '').split(/&&|\|\||[;|\n]/).some(part => GIT_COMMIT.test(part));

function failureReport(result, context) {
  const flow = STEPS.map(s => (result.ran.includes(s) ? `${s} ✅` : s === result.step ? `${s} ❌` : `${s} -`)).join(' → ');
  return [
    `[verify] ${context}: npm run ${result.step} 실패 (${flow})`,
    '오류를 고친 뒤 다시 시도하세요. 직접 확인: npm run verify',
    '',
    `--- 출력 마지막 ${TAIL_LINES}줄 ---`,
    result.output,
  ].join('\n');
}

const input = readInput();
const event = input.hook_event_name;
if (event === 'PreToolUse' && !isGitCommit(input.tool_input?.command)) process.exit(0);
const state = loadState();
const hash = fingerprint();

if (event === 'Stop') {
  if (!input.stop_hook_active) state.stopRetries = 0;
  if (state.hash === hash) process.exit(0); // 마지막 검사 이후 바뀐 파일이 없다

  const result = runChecks();
  Object.assign(state, { hash, ok: result.ok, report: result.ok ? '' : failureReport(result, '응답 종료 전 검사') });
  if (result.ok) {
    state.stopRetries = 0;
    saveState(state);
    console.log(JSON.stringify({ systemMessage: `✅ 린트·빌드·테스트 통과 (${result.ran.join(', ')})` }));
    process.exit(0);
  }
  state.stopRetries = (state.stopRetries ?? 0) + 1;
  saveState(state);
  if (state.stopRetries > MAX_STOP_RETRIES) {
    console.log(JSON.stringify({
      systemMessage: `⚠️ npm run ${result.step} 실패가 ${MAX_STOP_RETRIES}번 연속 해결되지 않아 더 붙잡지 않습니다. npm run verify로 직접 확인해 주세요.`,
    }));
    process.exit(0);
  }
  process.stderr.write(state.report);
  process.exit(2);
}

if (event === 'PreToolUse') {
  let report;
  if (state.hash === hash && typeof state.ok === 'boolean') {
    report = state.ok ? '' : state.report; // 같은 내용으로 이미 검사했다
  } else {
    const result = runChecks();
    report = result.ok ? '' : failureReport(result, '커밋 전 검사');
    Object.assign(state, { hash, ok: result.ok, report });
    saveState(state);
  }
  if (!report) process.exit(0);
  process.stderr.write(`커밋을 막았습니다.\n${report}`);
  process.exit(2);
}

// 직접 실행
const result = runChecks(msg => console.log(msg));
Object.assign(state, { hash, ok: result.ok, report: result.ok ? '' : failureReport(result, '수동 검사') });
saveState(state);
if (result.ok) {
  console.log(`✅ 통과: ${result.ran.join(', ') || '(실행할 스크립트 없음)'}`);
} else {
  console.error(state.report);
  process.exitCode = 1;
}
