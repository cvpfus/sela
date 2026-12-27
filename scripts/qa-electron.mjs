#!/usr/bin/env node
/**
 * Headless QA for built Sela Electron app (Linux xvfb / CI).
 * Usage: xvfb-run -a node scripts/qa-electron.mjs
 */
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactsDir = process.env.SELA_QA_ARTIFACTS || '/opt/cursor/artifacts';
fs.mkdirSync(artifactsDir, { recursive: true });

const results = [];
const consoleErrors = [];
const pageErrors = [];
const cspViolations = [];
let userDataDir = '';

function pass(name, detail = '') {
  results.push({ name, ok: true, detail });
}
function fail(name, detail = '') {
  results.push({ name, ok: false, detail });
  console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
}

async function shot(page, filename) {
  const out = path.join(artifactsDir, filename);
  await page.screenshot({ path: out, fullPage: true });
  return out;
}

async function waitMs(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

function assert(cond, name, detail) {
  if (cond) pass(name, detail);
  else fail(name, detail);
}

function visibleRestButton(page) {
  return page.locator('#screen-practice .sela-session-actions [data-action="rest"]');
}

async function main() {
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sela-qa-'));
  const app = await electron.launch({
    executablePath: electronPath,
    args: ['.', `--user-data-dir=${userDataDir}`],
    cwd: repoRoot,
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' },
  });

  const page = await app.firstWindow();
  page.setDefaultTimeout(120_000);
  await page.setViewportSize({ width: 1200, height: 800 });

  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text();
    if (type === 'error') consoleErrors.push(text);
    if (/Content Security Policy|CSP|Refused to/i.test(text)) cspViolations.push(text);
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__cspViolations.push(`${e.violatedDirective}: ${e.blockedURI}`);
    });
  });

  await page.waitForSelector('#screen-consent:not([hidden])', { timeout: 15000 });
  await waitMs(400);

  assert(consoleErrors.length === 0, 'No renderer console errors on launch', consoleErrors.join(' | '));
  assert(pageErrors.length === 0, 'No uncaught page exceptions on launch', pageErrors.join(' | '));

  assert(await page.isVisible('#global-header'), 'Privacy header visible on setup');
  assert(await page.isVisible('[data-action="stop-camera"]'), 'Stop camera in header');
  assert(await page.isVisible('[data-action="open-delete"]'), 'Delete local data in header');

  await page.click('#theme-dark');
  await page.click('#reduce-motion');
  await waitMs(250);
  const setupShot = await shot(page, 'sela-qa-01-setup.png');
  pass('Screenshot: Setup', setupShot);
  await page.click('#theme-dark');
  await page.click('#reduce-motion');

  assert(await page.isDisabled('#start-baseline'), 'Start preparation disabled without consent');
  await page.check('#camera-consent');
  assert(!(await page.isDisabled('#start-baseline')), 'Start preparation enabled after consent');
  await page.fill('#api-key', 'qa-test-key-not-real');
  await page.check('#sim-toggle');
  await page.click('#btn-open-register');
  await waitMs(300);

  await page.click('#start-baseline');
  await page.waitForSelector('#screen-baseline:not([hidden])', { timeout: 10000 });

  const camLabel = await page.textContent('#camera-badge [data-camera-label]');
  assert(camLabel?.includes('Simulated'), 'Simulated mode label (not live Camera on)', camLabel ?? '');
  const baselineShot = await shot(page, 'sela-qa-02-baseline.png');

  const t0 = await page.textContent('#baseline-time');
  await waitMs(2100);
  const t1 = await page.textContent('#baseline-time');
  assert(t0 !== t1, 'Baseline wall-clock timer progresses', `${t0} -> ${t1}`);

  await page.click('#global-header [data-action="stop-camera"]');
  await waitMs(800);
  const offAfterStop = await page.textContent('#camera-badge [data-camera-label]');
  assert(
    offAfterStop?.toLowerCase().includes('off'),
    'Stop mid-baseline turns camera off',
    offAfterStop ?? '',
  );
  assert(await page.isVisible('#screen-baseline:not([hidden])'), 'Baseline screen usable after stop');

  await page.click('#screen-baseline [data-action="manual"]');
  await page.waitForSelector('#screen-practice:not([hidden])', { timeout: 8000 });
  pass('Skip to manual fallback from baseline');

  await page.selectOption('#qset', { index: 1 });
  const qBefore = await page.textContent('#question-text');
  await page.click('#btn-next-question');
  await waitMs(200);
  assert((await page.textContent('#question-text')) !== qBefore, 'Next question navigation');
  await page.click('#btn-prev-question');
  assert((await page.textContent('#question-text')) === qBefore, 'Previous question navigation');

  await page.click('input[name="tempo"][value="steady"]');
  await page.click('#btn-pause');
  await waitMs(200);
  assert(await page.locator('#pause-cue').isVisible(), 'Take a pause shows visible feedback');

  await visibleRestButton(page).click();
  await page.waitForSelector('#screen-rest:not([hidden])', { timeout: 5000 });
  await page.click('#resume-manual');
  await page.waitForSelector('#screen-practice:not([hidden])', { timeout: 5000 });
  pass('Take a break and resume without camera');

  const practiceManualShot = await shot(page, 'sela-qa-03-practice-manual.png');
  pass('Screenshot: Practice (manual)', practiceManualShot);

  await page.click('#finish-session');
  await page.waitForSelector('#screen-summary:not([hidden])', { timeout: 8000 });
  await page.click('#new-session');

  await page.waitForSelector('#screen-consent:not([hidden])', { timeout: 5000 });
  await page.check('#camera-consent');
  await page.check('#sim-toggle');
  await page.click('#start-baseline');
  await page.waitForSelector('#screen-baseline:not([hidden])', { timeout: 10000 });
  await page.waitForSelector('#camera-badge [data-camera-label]:has-text("Simulated")', { timeout: 5000 });
  await waitMs(52_000);
  const prepHint = await page.textContent('#baseline-context-hint');
  assert(
    prepHint?.includes('Preparation complete') || prepHint?.includes('Signal is not clear'),
    'Baseline warm-up reached completion or timeout guidance',
    prepHint ?? '',
  );
  await page.click('#baseline-continue');
  await page.waitForSelector('#screen-practice:not([hidden])', { timeout: 8000 });
  await page.waitForSelector('#simulated-badge:not([hidden])', { timeout: 10_000 });
  pass('Practice simulated badge visible');
  await shot(page, 'sela-qa-03-practice-simulated.png');

  await waitMs(24_000);
  const talkingText = await page.textContent('#talking-badge-text');
  assert(
    talkingText?.includes('Speaking'),
    'TALKING indicator pauses breathing evaluation (simulated)',
    talkingText ?? '',
  );

  await page.click('#btn-pause');
  await waitMs(200);
  assert(await page.locator('#pause-cue').isVisible(), 'Pause cue visible on simulated practice');
  assert(
    (await page.locator('#pause-cue').getAttribute('class'))?.includes('sela-rest'),
    'Pause cue uses calm lavender rest styling (sela-rest)',
  );
  if (await page.locator('#pause-cue').isVisible()) {
    await page.click('#dismiss-cue');
  }

  await page.click('#global-header [data-action="stop-camera"]');
  await waitMs(500);
  assert(
    (await page.textContent('#camera-badge [data-camera-label]'))?.toLowerCase().includes('off'),
    'Header Stop camera works on practice',
  );

  await page.keyboard.press('Control+Shift+K');
  await waitMs(300);
  pass('Ctrl+Shift+K shortcut wired (no throw)');

  await page.click('#finish-session');
  await page.waitForSelector('#screen-summary:not([hidden])', { timeout: 8000 });

  const summaryText = await page.textContent('#screen-summary');
  const forbidden = /\bfluency score\b|\bemotion guess|\bmedical care\b/i.test(summaryText ?? '');
  const hasDisclaimer = /not a diagnosis tool|not medical care/i.test(summaryText ?? '');
  assert(!forbidden && hasDisclaimer, 'Summary is non-judgmental with practice disclaimer');

  await page.fill('#reflection', 'QA reflection note');
  await page.locator('#reflection').blur();
  await waitMs(400);

  const sessionsPath = path.join(userDataDir, 'sela-data', 'sessions.json');
  let reflectionSaved = false;
  if (fs.existsSync(sessionsPath)) {
    const sessions = JSON.parse(fs.readFileSync(sessionsPath, 'utf8'));
    const last = sessions[sessions.length - 1];
    reflectionSaved = last?.reflection === 'QA reflection note';
  }
  assert(reflectionSaved, 'Reflection note saved locally', sessionsPath);

  const summaryShot = await shot(page, 'sela-qa-04-summary.png');
  pass('Screenshot: Summary', summaryShot);

  await page.click('#screen-summary [data-action="open-delete"]');
  await waitMs(200);
  assert(await page.evaluate(() => document.getElementById('delete-dialog')?.open), 'Delete dialog opens');
  const focusedId = await page.evaluate(() => document.activeElement?.id ?? '');
  assert(focusedId === 'delete-cancel', 'Delete dialog focus on Cancel', focusedId);
  const deleteShot = await shot(page, 'sela-qa-05-delete-dialog.png');
  pass('Screenshot: Delete dialog', deleteShot);

  await page.click('#delete-cancel');
  await waitMs(200);
  assert(!(await page.evaluate(() => document.getElementById('delete-dialog')?.open)), 'Cancel closes dialog');

  await page.click('#new-session');
  await page.waitForSelector('#screen-consent:not([hidden])');
  await page.check('#camera-consent');
  await page.locator('#screen-consent #api-key').fill('persist-me');
  await page.click('[data-action="open-delete"]');
  await page.click('#delete-confirm');
  try {
    await page.waitForSelector('#screen-consent:not([hidden])', { timeout: 20_000 });
  } catch {
    const err = await page.textContent('#delete-error');
    const uiErr = await page.textContent('#ui-error');
    fail('Delete confirm returns to setup', err || uiErr || 'unknown');
    throw new Error('Delete failed');
  }
  assert((await page.inputValue('#api-key')) === '', 'Confirm delete clears API key');
  assert(await page.isVisible('#screen-consent:not([hidden])'), 'Confirm delete resets to setup');
  pass('Screenshot: after delete', await shot(page, 'sela-qa-after-delete.png'));

  cspViolations.push(...(await page.evaluate(() => window.__cspViolations ?? [])));
  assert(cspViolations.length === 0, 'No CSP violations', cspViolations.join(' | '));
  pass('Screenshot: Baseline', baselineShot);

  await app.close();

  const failed = results.filter((r) => !r.ok);
  console.log('\n=== QA RESULTS ===');
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}: ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
  }
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed`);
  if (failed.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});