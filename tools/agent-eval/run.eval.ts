import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findSensitive } from '@/services/agent/replays';
import { report } from './report';
import { evaluate } from './suite';

function revision() {
  try {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return git('rev-parse', 'HEAD') + (git('status', '--porcelain') ? '-dirty' : '');
  } catch {
    return 'unversioned';
  }
}

it('meets the fixed offline Agent scenarios', async () => {
  const result = report(await evaluate(), revision());
  const json = JSON.stringify(result.json, null, 2) + '\n';
  const comparison = JSON.stringify(result.comparison, null, 2) + '\n';
  expect(findSensitive(json + comparison + result.markdown)).toEqual([]);
  mkdirSync('reports/agent-eval', { recursive: true });
  writeFileSync('reports/agent-eval/results.json', json);
  writeFileSync('reports/agent-eval/comparison.json', comparison);
  writeFileSync('reports/agent-eval/summary.md', result.markdown);
  process.stdout.write(result.markdown.split('## ')[0] + '\nFull results: reports/agent-eval/summary.md\n');
  expect(result.failures).toEqual([]);
});
