// 빌드: index.html을 검사한 뒤 dist/에 복사한다.
// 1) 인라인 <script>가 문법적으로 컴파일되는지
// 2) 스크립트가 $('#id')로 찾는 요소가 페이지(또는 템플릿 문자열)에 정말 있는지
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { Script } from 'node:vm';

const SRC = new URL('../index.html', import.meta.url);
const OUT_DIR = new URL('../dist/', import.meta.url);

const html = readFileSync(SRC, 'utf8');
const errors = [];

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (!scripts.length) errors.push('인라인 <script>를 찾지 못했습니다.');

scripts.forEach((code, i) => {
  try {
    new Script(code, { filename: `index.html <script #${i + 1}>` });
  } catch (e) {
    errors.push(`스크립트 #${i + 1} 컴파일 실패: ${e.message}`);
  }
});

const ids = new Set([...html.matchAll(/\bid="([^"$]+)"/g)].map(m => m[1]));
for (const code of scripts) {
  for (const [, id] of code.matchAll(/\$\('#([\w-]+)'\)/g)) {
    if (!ids.has(id)) errors.push(`스크립트가 찾는 #${id} 요소가 페이지에 없습니다.`);
  }
}

if (errors.length) {
  console.error(`빌드 실패 (${errors.length}건)`);
  for (const e of new Set(errors)) console.error(`  - ${e}`);
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(new URL('index.html', OUT_DIR), html);
console.log(`빌드 완료: dist/index.html (스크립트 ${scripts.length}개, id ${ids.size}개 확인)`);
