import { summarize, type Observation } from './metrics';
import { conversations, faultCases } from './scenarios';
import { DEMO_AS_OF } from '@/domain/demo-window';

interface Evaluation {
  groups: Record<string, Observation[]>;
  errors: string[];
}

type Summary = ReturnType<typeof summarize>;

function rate({ passed, total }: Summary['firstPass']) {
  return total === 0 ? 'N/A' : `${passed}/${total} (${(100 * passed / total).toFixed(1)}%)`;
}

function mean({ mean, samples }: Summary['tokens']) {
  return mean === null ? 'N/A' : mean.toFixed(2) + ' (n=' + samples + ')';
}

export function report({ groups, errors }: Evaluation, revision: string) {
  const failures = [...errors];
  const header = [
    '# GrowthOS · Agent 离线评估 v1', '',
    `代码版本 \`${revision}\`，演示数据截至 ${DEMO_AS_OF}。当前运行只用替身。历史数据来自已冻结的回放，未调用在线模型。`, '',
    '| 来源 | 轮数 | 场景验收 | 工具序列 | 范围 | 引用 | 首次通过 | 修正成功 | 降级 | 失败 | 平均 token | 平均毫秒 |',
    '|---|---:|---|---|---|---|---|---|---|---|---:|---:|',
  ];
  const questions = new Map([...conversations.flat(), ...faultCases].map(s => [s.id, s.question]));
  const details: string[] = [];
  const scorecard = Object.entries(groups).map(([name, rows]) => {
    const summary = summarize(rows);
    header.push('| ' + [name, summary.turns, rate(summary.scenarios), rate(summary.tools), rate(summary.scope),
      rate(summary.citations), rate(summary.firstPass), rate(summary.repair), rate(summary.fallback), rate(summary.failed),
      mean(summary.tokens), mean(summary.latency)].join(' | ') + ' |');
    details.push('', '## ' + name, '', '| 用例 | 固定问题或回放 | 结果 | 各次校验 | 未通过的检查 |', '|---|---|---|---|---|');
    for (const row of rows) {
      const log = row.validation.map(v => v.issueCodes.join(', ') || '通过').join(' → ') || '未提交';
      details.push('| ' + [row.id, questions.get(row.id) ?? '历史回放', row.status, log, row.errors.join(', ') || '—'].join(' | ') + ' |');
      if (row.errors.length) failures.push(name + '/' + row.id + ' ' + row.errors.join(', '));
    }
    return { name, summary, rows };
  });
  header.push('', 'current 为当前替身，faults 为刻意注入的异常。recorded 为历史记录，仅统计当时的校验、终态和用量。',
    '首次通过、降级与失败以全部轮次为分母。修正成功以首答未通过的轮次为分母。引用按需举证的轮次统计。无样本显示 N/A。',
    '耗时只计编排调用，不含评分与工具复核。平均 token 为有用量记录的每轮输入与输出之和。');
  if (errors.length) details.push('', '## 数据问题', '', ...errors);
  // Keep the comparison file independent of local timing and Git metadata.
  const comparison = scorecard.map(({ name, rows }) => ({
    name, rows: rows.map(row => ({
      id: row.id, model: row.model, status: row.status, checks: row.checks, errors: row.errors,
      validation: row.validation, tokens: row.tokens, scope: row.scope, calls: row.calls,
    })),
  }));
  return {
    comparison: { version: 1, demoAsOf: DEMO_AS_OF, failures, groups: comparison },
    failures,
    markdown: [...header, ...details, ''].join('\n'),
    json: { version: 1, revision, demoAsOf: DEMO_AS_OF, failures, scorecard },
  };
}
