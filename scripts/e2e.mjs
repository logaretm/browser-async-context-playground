import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = 'http://localhost:5173/';

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox'],
});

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

// Pull the structured result the app already computed, straight off the DOM table,
// plus keep the full ids so we can rebuild the true tree (no truncation guessing).
async function readLatestTree(page) {
  return page.evaluate(() => {
    const container = [...document.querySelectorAll('div')].find(d => d.querySelector('table'));
    if (!container) return null;
    const title = (container.querySelector('div')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const rows = [...container.querySelectorAll('tbody tr')].map(tr => {
      const td = [...tr.querySelectorAll('td')].map(c => c.textContent.trim());
      return { step: td[0], expectedParent: td[1], recordedParent: td[2], ok: td[3].includes('✅') };
    });
    return { title, rows };
  });
}

async function runMode(buttonText, label) {
  const page = await browser.newPage();
  const envelopes = [];
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.url().includes('teley.dev')) envelopes.push(req.postData() ?? '');
    req.continue();
  });
  page.on('pageerror', e => console.log(`  [pageerror] ${e.message}`));

  await page.goto(URL, { waitUntil: 'networkidle0' });
  await clickByText(page, buttonText);
  await clickByText(page, 'traced flow');
  await new Promise(r => setTimeout(r, 2000)); // flow: seq awaits + concurrent branches + generator
  const tree = await readLatestTree(page);

  console.log(`\n=== ${label} ===`);
  console.log(tree.title);
  for (const r of tree.rows) {
    console.log(`  ${r.ok ? '✅' : '❌'}  ${r.step.padEnd(18)} expected=${r.expectedParent.padEnd(28)} recorded=${r.recordedParent}`);
  }

  await new Promise(r => setTimeout(r, 2500)); // let SDK flush
  const txns = envelopes.flatMap(b => [...b.matchAll(/"transaction":"([^"]+)"/g)].map(m => m[1]));
  console.log(`  envelopes=${envelopes.length} transactions=${JSON.stringify(txns)}`);
  await page.close();
  return { tree, envelopeCount: envelopes.length, txns };
}

const asyncRes = await runMode('AsyncContext.Variable', 'AsyncContext.Variable strategy');
const stackRes = await runMode('stack fallback', 'stack fallback (SDK default)');

await browser.close();

console.log('\nVERDICT ' + JSON.stringify({
  asyncHealthy: /tree intact/.test(asyncRes.tree.title),
  asyncCorrect: asyncRes.tree.rows.filter(r => r.ok).length + '/' + asyncRes.tree.rows.length,
  stackHealthy: /tree intact/.test(stackRes.tree.title),
  stackCorrect: stackRes.tree.rows.filter(r => r.ok).length + '/' + stackRes.tree.rows.length,
  asyncEnvelopes: asyncRes.envelopeCount,
  stackEnvelopes: stackRes.envelopeCount,
}));
