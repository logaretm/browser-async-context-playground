import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = 'http://localhost:5173/';

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });

async function clickByText(page, text) {
  await page.waitForFunction(
    t => [...document.querySelectorAll('button')].some(b => b.textContent.includes(t) && !b.disabled),
    { timeout: 5000 },
    text,
  );
  await page.evaluate(t => {
    [...document.querySelectorAll('button')].find(b => b.textContent.includes(t) && !b.disabled).click();
  }, text);
}

async function readLatestTree(page) {
  return page.evaluate(() => {
    const container = [...document.querySelectorAll('div')].find(d => d.querySelector('table'));
    if (!container) return null;
    const summary = [...container.querySelectorAll('div')].map(d => d.textContent).join(' | ');
    const rows = [...container.querySelectorAll('tbody tr')].map(tr => {
      const td = [...tr.querySelectorAll('td')].map(c => c.textContent.trim());
      return { step: td[0], expected: td[1], recorded: td[2], result: td[3] };
    });
    return { summary, rows };
  });
}

async function runScenario(buttonText, label) {
  const page = await browser.newPage();
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await clickByText(page, buttonText);
  await clickByText(page, 'traced flow');
  await new Promise(r => setTimeout(r, 2000));
  const tree = await readLatestTree(page);
  console.log(`\n=== ${label} ===`);
  for (const r of tree.rows) {
    console.log(`  ${r.result.padEnd(11)} ${r.step.padEnd(18)} expected=${r.expected}  recorded=${r.recorded}`);
  }
  const count = k => tree.rows.filter(r => r.result.includes(k)).length;
  const summary = { correct: count('correct'), flattened: count('flattened'), misnested: count('mis-nested') };
  console.log(`  -> ${JSON.stringify(summary)}`);
  await page.close();
  return summary;
}

const stack = await runScenario('1 ·', 'Stack (nesting on)');
const flat = await runScenario('2 ·', 'Stack + flatten (Sentry default)');
const acs = await runScenario('3 ·', 'AsyncContext.Variable');

await browser.close();
console.log('\nVERDICT ' + JSON.stringify({ stack, flat, acs }));
