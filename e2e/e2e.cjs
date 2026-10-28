// End-to-end browser test (Playwright). Start the backend on :8000 with CORS_ORIGINS=http://localhost:4173 and an EMPTY database,
// build the frontend with VITE_API_BASE_URL=http://localhost:8000 and serve dist/ on :4173, then: node e2e/e2e.cjs http://localhost:4173/
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.argv[2] || 'http://localhost:4173/';
const SHOTS = process.argv[3] || path.join(__dirname, 'output');
fs.mkdirSync(SHOTS, { recursive: true });
const results = []; const consoleErrors = []; const httpErrors = []; const requests = new Set();
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); console.log(cond ? 'PASS' : 'FAIL', '-', name, extra); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.location().url || '')) consoleErrors.push(m.text() + ' @ ' + (m.location().url || '')); });
  page.on('request', r => { if (r.url().includes('/api/')) requests.add(new URL(r.url()).origin); });
  page.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) httpErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  // Fonts are blocked in this sandbox; abort quickly instead of waiting on the proxy
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  const nav = async (label) => { await page.click(`nav >> text="${label}"`); await page.waitForTimeout(250); };
  const h1 = async () => (await page.locator('main h1').first().textContent()).trim();

  // 1. Dashboard (empty server)
  await page.goto(BASE); await page.waitForSelector('text=No scans yet');
  ok('1 dashboard loads with empty state', (await h1()) === 'Dashboard');
  await page.screenshot({ path: `${SHOTS}/01-dashboard-empty.png` });

  // 2. Every section, twice, then back to dashboard
  const sections = ['Scan Product', 'Compliance Results', 'Listing Comparison', 'Scan History', 'Reports', 'Human Review', 'Rule Management', 'Dashboard'];
  let allOk = true;
  for (let i = 0; i < 2; i++) for (const s of sections) { await nav(s); const t = await h1().catch(() => ''); if (!t) allOk = false; }
  ok('2 all 8 sections render (2 rounds), no blank page', allOk && (await h1()) === 'Dashboard');

  // 3. Demo scans
  await page.click('text=Load 3 demo scans'); await page.waitForSelector('text=Recent scans');
  const statVals = await page.locator('.stat b').allTextContents();
  ok('3 demo scans load and populate dashboard', statVals[0] === '3', `stats=${statVals.join(',')}`);
  await page.screenshot({ path: `${SHOTS}/03-dashboard-demo.png` });

  // 11a. Invalid upload is rejected client-side
  await nav('Scan Product');
  await page.setInputFiles('input[type=file]', path.join(__dirname, 'fixtures', 'notes.txt'));
  ok('11 non-image file rejected with message', await page.locator('text=is not a JPG or PNG image').isVisible());
  await page.click('button:has-text("Scan Product")');
  ok('11 submit without file shows validation', await page.locator('text=Choose a JPG or PNG label image first').isVisible());

  // 4. Real OCR upload
  await page.setInputFiles('input[type=file]', path.join(__dirname, 'fixtures', 'label.jpg'));
  await page.fill('label:has-text("Product name") input', 'Golden Rice Crackers');
  await page.fill('label:has-text("Listing MRP") input', '1300');
  await page.fill('label:has-text("Listing net quantity") input', '500');
  await page.click('button:has-text("Scan Product")');
  await page.waitForSelector('main h1:has-text("Golden Rice Crackers")', { timeout: 60000 });
  const body = await page.locator('main').textContent();
  ok('4 real OCR upload returns results', body.includes('Real OCR') && body.includes('1250.00'), body.includes('1250.00') ? 'MRP 1,250.00 read as 1250.00' : '');
  ok('5 results show fields, flagged consumer-care, listing discrepancy', body.includes('Consumer-care contact declared') && body.includes('Flagged') && body.includes('Listing vs label: MRP'));
  const scanUrl = page.url();
  ok('12 result URL is shareable/refreshable', /#results\/[0-9a-f]{10}$/.test(scanUrl), scanUrl);
  await page.click('summary'); await page.screenshot({ path: `${SHOTS}/04-results-real-ocr.png`, fullPage: true });

  // 12. Refresh keeps the scan
  await page.reload(); await page.waitForSelector('main h1:has-text("Golden Rice Crackers")');
  ok('12 browser refresh keeps the open scan', true);

  // 6. History -> open
  await nav('Scan History');
  ok('6 history lists 4 scans', (await page.locator('tbody tr').count()) === 4);
  await page.fill('main input[placeholder="Search product name"]', 'masala');
  ok('6 history search filters', (await page.locator('tbody tr').count()) === 1);
  await page.click('tbody tr >> text=Open'); await page.waitForSelector('main h1:has-text("Demo Masala Mix")');
  ok('6 open scan from history', true);

  // 7. Reports: download CSV
  await nav('Reports');
  await page.selectOption('label:has-text("Report for") select', { label: (await page.locator('label:has-text("Report for") option').allTextContents()).find(t => t.startsWith('Golden')) });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Download CSV")')]);
  const p = await dl.path(); const csv = fs.readFileSync(p, 'utf8');
  fs.copyFileSync(p, `${SHOTS}/report.csv`);
  ok('7 CSV downloads with real content', dl.suggestedFilename().startsWith('metricheck-golden-rice-crackers-') && csv.includes('Golden Rice Crackers') && csv.includes('Listing vs label: MRP') && csv.includes('1300'), dl.suggestedFilename());
  await page.screenshot({ path: `${SHOTS}/07-reports.png`, fullPage: true });

  // 8. Listing comparison on an existing scan
  await nav('Listing Comparison');
  const opt = (await page.locator('label:has-text("Label scan") option').allTextContents()).find(t => t.startsWith('Demo Oat'));
  await page.selectOption('label:has-text("Label scan") select', { label: opt });
  await page.fill('label:has-text("Listing MRP") input', '45');
  await page.fill('label:has-text("Listing net quantity") input', '0.2');
  await page.selectOption('label:has-text("Unit") select', 'kg');
  await page.click('button:has-text("Compare with label")'); await page.waitForSelector('text=Compared and saved');
  const cmp = await page.locator('main').textContent();
  ok('8 comparison: MRP mismatch flagged, 0.2 kg == 200 g not flagged', cmp.includes('Potential discrepancy') && cmp.includes('MRP') && !cmp.includes('Net quantity0.2 kg'));
  await page.screenshot({ path: `${SHOTS}/08-compare.png`, fullPage: true });
  await page.fill('label:has-text("Listing MRP") input', '-3'); await page.click('button:has-text("Compare with label")');
  ok('11 comparison rejects negative MRP', await page.locator('text=Listing MRP must be a positive number').isVisible());

  // 9. Human review
  await page.fill('label:has-text("Listing MRP") input', '45');
  await page.click('button:has-text("Send to Human Review")'); await page.waitForSelector('main h1:has-text("Human Review")');
  await page.selectOption('label:has-text("Decision") select', 'modify');
  await page.click('button:has-text("Save review")');
  ok('9 modify without note is blocked', await page.locator('text=Add a note describing the correction').isVisible());
  await page.fill('label:has-text("Reviewer note") textarea', 'Listing shows old MRP; packaging updated.');
  await page.click('button:has-text("Save review")'); await page.waitForSelector('text=Review saved on the server.');
  ok('9 review saved and shown in history', (await page.locator('main').textContent()).includes('Listing shows old MRP'));
  await page.screenshot({ path: `${SHOTS}/09-review.png`, fullPage: true });

  // 10. Rule management
  await nav('Rule Management'); await page.waitForSelector('text=DEMO-LM-005');
  await page.click('button:has-text("Add rule")');
  await page.selectOption('label:has-text("Field checked") select', 'date_declaration');
  await page.fill('label:has-text("Requirement") input', 'Date declaration present');
  await page.click('button:has-text("Save rule")'); await page.waitForSelector('text=Rule added');
  ok('10 add rule', await page.locator('td:has-text("Date declaration present")').isVisible());
  await page.locator('tr:has-text("Date declaration present") >> text=Edit').click();
  await page.fill('label:has-text("Requirement") input', 'Date declaration (best before) present');
  await page.click('button:has-text("Save rule")'); await page.waitForSelector('text=Rule updated');
  ok('10 edit rule bumps version', await page.locator('tr:has-text("Date declaration (best before) present") >> td:has-text("custom-2")').isVisible());
  await page.locator('[aria-label="Enable DEMO-LM-004"]').click(); await page.waitForSelector('text=DEMO-LM-004 disabled');
  ok('10 disable built-in rule', !(await page.locator('[aria-label="Enable DEMO-LM-004"]').isChecked()));
  ok('10 built-in rules have no delete button', (await page.locator('tr:has-text("DEMO-LM-001") >> button:has-text("Delete")').count()) === 0);
  await page.screenshot({ path: `${SHOTS}/10-rules.png`, fullPage: true });
  // new rule set applies to a new scan
  await nav('Scan Product'); await page.click('text=Demo Masala Mix'); await page.waitForSelector('main h1:has-text("Demo Masala Mix")');
  const r2 = await page.locator('main').textContent();
  ok('10 new scan uses updated rules (custom rule on, DEMO-LM-004 off)', r2.includes('Date declaration (best before) present') && !r2.includes('DEMO-LM-004'));
  await nav('Rule Management'); await page.waitForSelector('text=DEMO-LM-005');
  await page.locator('[aria-label="Enable DEMO-LM-004"]').click(); await page.waitForSelector('text=DEMO-LM-004 enabled');
  await page.locator('tr:has-text("Date declaration (best before) present") >> button:has-text("Delete")').click();
  await page.click('button:has-text("Confirm delete")'); await page.waitForSelector('text=/CUSTOM-[0-9A-F]+ deleted\\./');
  ok('10 delete custom rule (two-step confirm)', (await page.locator('td:has-text("Date declaration (best before) present")').count()) === 0);

  // Bell counter
  const bell = await page.getAttribute('[aria-label^="Notifications"]', 'aria-label');
  ok('notification count excludes reviewed items', /\d+ unreviewed/.test(bell), bell);

  const errorsBeforeOutage = consoleErrors.length;
  // 11b. API failure handling: simulate backend down
  await page.route('**/api/**', r => r.abort());
  await page.goto(BASE + '#history'); await page.reload();
  await page.waitForSelector('text=Could not load scans', { timeout: 15000 });
  ok('11 backend unreachable -> clear error + Retry (not "No scans yet")', await page.locator('text=Cannot reach the API').first().isVisible() && (await page.locator('text=No scans yet').count()) === 0);
  await page.screenshot({ path: `${SHOTS}/11-api-down.png` });
  await page.unroute('**/api/**');
  await page.click('main >> button:has-text("Retry")'); await page.waitForSelector('tbody tr');
  ok('11 retry recovers once backend is back', (await page.locator('tbody tr').count()) === 5);

  // Report
  ok('API requests go to the configured backend origin only', [...requests].every(o => o === 'http://localhost:8000'), [...requests].join(','));
  const unexpected = httpErrors.filter(e => !e.includes('report.csv'));
  ok('no unexpected HTTP errors from API', unexpected.length === 0, unexpected.join(' | '));
  const outage = consoleErrors.splice(errorsBeforeOutage);
  ok('no browser console errors / uncaught exceptions (outside the simulated outage)', consoleErrors.length === 0 && outage.every(e => /ERR_FAILED/.test(e)), consoleErrors.join(' | ') + ` [${outage.length} expected ERR_FAILED during simulated outage]`);
  await browser.close();
  const f = results.filter(r => r[0] === 'FAIL').length;
  console.log(`\n${results.length - f} passed, ${f} failed`);
  fs.writeFileSync(`${SHOTS}/e2e-results.txt`, results.map(r => r.join('  ')).join('\n') + `\n\n${results.length - f} passed, ${f} failed\n`);
  process.exit(f ? 1 : 0);
})().catch(e => { console.error('E2E CRASH', e); process.exit(2); });
