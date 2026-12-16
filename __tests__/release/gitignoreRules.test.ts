/**
 * u4-checks（NFR1.1・FR7.3）：`.gitignore` に、4 つの鍵の形（`*.p12`・`*.p8`・`*.jks`・`*.keystore`）と、
 * 仮のリポジトリの置き場（`apps/catcha/.tmp-git/`）が入っている。実際に git が「記録しない」と答えることも、仮のリポジトリで見る。
 */
import * as fs from 'fs';
import * as path from 'path';

import { git, gitOk, makeSandbox, removeSandboxes, repoRoot, writeIn } from './gitSandbox';

const gitignore = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
const lines = gitignore.split('\n').map((l) => l.trim());

afterAll(removeSandboxes);

describe('.gitignore（鍵の形と仮のリポジトリの置き場）', () => {
  test.each(['*.p12', '*.p8', '*.jks', '*.keystore'])('署名の鍵の形「%s」が、1 行である（今の行を消していない）', (shape) => {
    expect(lines.filter((l) => l === shape)).toHaveLength(1);
  });

  test('仮のリポジトリの置き場（apps/catcha/.tmp-git/）が、1 行である', () => {
    expect(lines.filter((l) => l === 'apps/catcha/.tmp-git/')).toHaveLength(1);
  });

  test('git の仕組み（git check-ignore）で、鍵の名前のファイルも、仮のリポジトリの置き場も、記録されない。ふつうのファイルは記録される', () => {
    const sandbox = makeSandbox('ignore');
    writeIn(sandbox, '.gitignore', gitignore); // 本物の .gitignore の写し
    for (const rel of ['x.p12', 'deep/dir/AuthKey_ABC.p12', 'x.p8', 'x.jks', 'x.keystore', 'apps/catcha/.tmp-git/case/file.txt']) {
      const r = git(sandbox, ['check-ignore', '-q', rel]);
      expect({ rel, code: r.code }).toEqual({ rel, code: 0 }); // 0 = 記録されない
    }
    for (const rel of ['x.p12.txt', 'x.txt', 'apps/catcha/scripts/guarded-paths.txt']) {
      const r = git(sandbox, ['check-ignore', '-q', rel]);
      expect({ rel, code: r.code }).toEqual({ rel, code: 1 }); // 1 = 記録される
    }
    // 足して記録しようとしても、鍵の名前のファイルは、足されない
    writeIn(sandbox, 'secret.p12', 'not a real key');
    writeIn(sandbox, 'plain.txt', 'ok');
    gitOk(sandbox, ['add', '-A']);
    const staged = gitOk(sandbox, ['diff', '--cached', '--name-only']).split('\n').filter((l) => l !== '');
    expect(staged).toContain('plain.txt');
    expect(staged).not.toContain('secret.p12');
  });
});
