// html-to-pdf.mjs <in.html> <out.pdf> [more pairs...]: print local HTML to PDF at its own CSS page size.
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2);
const browser = await chromium.launch();
for (let i = 0; i + 1 < args.length; i += 2) {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(args[i]).href, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
  await page.pdf({ path: args[i + 1], preferCSSPageSize: true, printBackground: true });
  await page.close();
  console.log('wrote', args[i + 1]);
}
await browser.close();
