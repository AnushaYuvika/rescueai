require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { runEval } = require('../src/eval/harness');

(async () => {
  const useLlm = process.argv.includes('--llm');
  let classify;
  if (useLlm) classify = require('../src/agent/llm').classify;
  const report = await runEval({ classify });
  const out = path.join(__dirname, '../eval/report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(`Outcome accuracy: ${(report.accuracy * 100).toFixed(1)}% (${report.passed}/${report.total})  [${report.mode}]`);
  for (const [k, v] of Object.entries(report.byAction)) console.log(`  ${k.padEnd(16)} ${v.passed}/${v.total}`);
  for (const [k, v] of Object.entries(report.byLanguage)) console.log(`  lang ${k.padEnd(10)} ${v.passed}/${v.total}`);
  console.log(`Cost per rescued shipment: ₹${report.cost.perRescuedInr}  (${report.cost.messages} msgs, ${report.cost.llmCalls} LLM calls)`);
  if (report.failures.length) {
    console.log(`\nFailures (${report.failures.length}):`);
    for (const f of report.failures.slice(0, 15)) console.log(`  ${f.id} [${f.action}/${f.language}] ${f.why}`);
  }
  process.exit(report.accuracy >= 0.9 ? 0 : 1);
})();
