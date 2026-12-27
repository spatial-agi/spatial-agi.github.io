const fs = require('fs');
const path = require('path');
const work = 'C:/Users/Administrator/AppData/Local/Temp/site-i18n';
const jobsDir = path.join(work, 'jobs');
const outDir = path.join(work, 'out');
fs.mkdirSync(outDir, { recursive: true });

const manifest = JSON.parse(fs.readFileSync(path.join(work, 'jobs_manifest.json'), 'utf8'));
const only = process.argv.slice(2).filter(x => /^\d+$/.test(x)).map(Number);
const report = { ok: [], failed: {}, missing: [], totalItems: 0, totalErrors: 0 };
const tokensOf = s => {
  const out = [];
  const re = /\{\{(\d+)\}\}/g; let m;
  while ((m = re.exec(s))) out.push(+m[1]);
  // detect malformed markers like {{ 0 }} or unmatched
  const malformed = s.replace(/\{\{\d+\}\}/g, '').match(/\{\{[^}]*\}\}|\{\{[^}]*$|\{\d+\}\}/g);
  return { toks: out, malformed: malformed || [] };
};
for (const m of manifest) {
  if (only.length && !only.includes(m.job)) continue;
  const inPath = path.join(jobsDir, m.file);
  const outPath = path.join(outDir, m.file);
  const inp = JSON.parse(fs.readFileSync(inPath, 'utf8'));
  if (!fs.existsSync(outPath)) { report.missing.push(m.job); continue; }
  let outp;
  try { outp = JSON.parse(fs.readFileSync(outPath, 'utf8')); }
  catch (e) { report.failed[m.job] = [{ index: -1, error: 'JSON parse: ' + e.message }]; continue; }
  if (!Array.isArray(outp)) { report.failed[m.job] = [{ index: -1, error: 'not array' }]; continue; }
  const fails = [];
  const n = Math.min(inp.length, outp.length);
  if (inp.length !== outp.length) fails.push({ index: -1, error: `length ${outp.length} != ${inp.length}` });
  for (let i = 0; i < n; i++) {
    const src = inp[i], dst = outp[i];
    if (typeof dst !== 'string' || !dst.trim()) { fails.push({ index: i, error: 'empty' }); continue; }
    const a = tokensOf(src), b = tokensOf(dst);
    if (b.malformed.length) { fails.push({ index: i, error: 'malformed markers: ' + b.malformed.slice(0, 3).join(',') }); continue; }
    const ea = a.toks.slice().sort((x, y) => x - y), eb = b.toks.slice().sort((x, y) => x - y);
    if (ea.length !== eb.length || ea.some((v, k) => v !== eb[k])) {
      fails.push({ index: i, error: `marker mismatch in=${a.toks.join(',')} out=${b.toks.join(',')}`, preview: src.slice(0, 90) });
      continue;
    }
    // maybe flag no-Chinese for long English strings
    const vis = src.replace(/\{\{\d+\}\}/g, ' ');
    const visNoUrl = vis.replace(/https?:\/\/\S+/g, ' ');
    const lowWords = (visNoUrl.match(/\b[a-z]{2,}\b/g) || []).length;
    if (lowWords >= 4 && /\b(the|and|of|is|are|to|in|for|with|that|be|as)\b/i.test(visNoUrl) && !/[\u4e00-\u9fff]/.test(dst)) fails.push({ index: i, error: 'no Chinese in translation', preview: src.slice(0, 90) });
  }
  report.totalItems += inp.length;
  if (fails.length) { report.failed[m.job] = fails; }
  else report.ok.push(m.job);
  report.totalErrors += fails.length;
}
console.log('ok jobs:', report.ok.length, 'failed jobs:', Object.keys(report.failed).length, 'missing:', report.missing.length, 'totalErrors:', report.totalErrors);
if (report.missing.length) console.log('missing jobs:', report.missing.join(','));
for (const [job, fails] of Object.entries(report.failed)) {
  console.log('job', job, 'errors', fails.length, '| first:', JSON.stringify(fails.slice(0, 3)));
}
fs.writeFileSync(path.join(work, 'validation_report.json'), JSON.stringify(report, null, 2));
