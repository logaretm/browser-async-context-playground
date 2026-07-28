import puppeteer from 'puppeteer-core';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
const bodies = [];
await page.setRequestInterception(true);
page.on('request', req => { if (req.url().includes('teley.dev')) bodies.push(req.postData() ?? ''); req.continue(); });
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });
await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('AsyncContext.Variable')).click());
await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('traced flow')).click());
await new Promise(r => setTimeout(r, 3500));
await browser.close();
// envelope = header\n item_header\n payload; the transaction payload is the 3rd line
for (const b of bodies) {
  const lines = b.split('\n');
  const txn = JSON.parse(lines[2]);
  console.log('transaction:', txn.transaction, 'root status:', txn.contexts?.trace?.status);
  for (const s of txn.spans ?? []) {
    console.log('  span', s.description.padEnd(20), 'status=', JSON.stringify(s.status), 'op=', s.op);
  }
}
