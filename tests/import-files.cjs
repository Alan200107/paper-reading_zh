/* Run with Node 20+, Playwright, and Chrome. An optional PDF path exercises a real document. */
const { chromium } = require('playwright');
const { deflateRawSync } = require('node:zlib');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; connect-src 'self'">
<script type="module">${read('vendor/pdf.min.mjs')}</script>
<script type="text/plain" id="pdf-worker">${read('vendor/pdf.worker.min.mjs')}</script>
<script>${read('vendor/pdf.cmaps.js')}</script>
<script>${read('src/import.js')}</script></head><body></body></html>`;

function testDocx() {
  const name = Buffer.from('word/document.xml');
  const xml = Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>标题</w:t></w:r></w:p><w:p><w:r><w:t>示例 &amp; 文字</w:t></w:r></w:p></w:body></w:document>');
  const body = deflateRawSync(xml);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50);
  head.writeUInt16LE(8, 8);
  head.writeUInt32LE(body.length, 18);
  head.writeUInt32LE(xml.length, 22);
  head.writeUInt16LE(name.length, 26);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50);
  head.copy(entry, 6, 4);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(entry.length + name.length, 12);
  end.writeUInt32LE(head.length + name.length + body.length, 16);
  return [...Buffer.concat([head,name,body,entry,name,end])];
}

function testPdf() {
  const stream = 'BT /F1 12 Tf 72 240 Td (Notebook) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  let pdf = '%PDF-1.4\n', xref = 'xref\n0 6\n0000000000 65535 f \n';
  objects.forEach((obj,i) => {
    xref += String(pdf.length).padStart(10,'0') + ' 00000 n \n';
    pdf += `${i+1} 0 obj\n${obj}\nendobj\n`;
  });
  return pdf + xref + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF`;
}

async function run() {
  const fileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notebook-import-'));
  const filename = path.join(fileDir, 'index.html');
  fs.writeFileSync(filename, html);
  let browser;
  try {
    browser = await chromium.launch({channel:'chrome', headless:true});
    for (const url of [pathToFileURL(filename).href, 'http://127.0.0.1:52649/']) {
      const page = await browser.newPage();
      const errors = [], requests = [];
      page.on('pageerror', err => errors.push(err.message));
      page.on('console', msg => {if(msg.type() === 'error') errors.push(msg.text());});
      await page.route('**/*', route => {
        const request = route.request().url();
        if(request.startsWith('file:') || request.startsWith('blob:')) return route.continue();
        if(request === url) return route.fulfill({contentType:'text/html', body:html});
        requests.push(request); return route.abort();
      });
      await page.goto(url);
      const parse = (name, body) => page.evaluate(async ({name, body}) => {
        try { return await window.readNotebookFile(new File([Array.isArray(body) ? new Uint8Array(body) : body],name)); }
        catch (e) { return {error:e.message}; }
      },{name,body});
      assert.deepEqual(await parse('笔记.MD','\ufeff标题\r\n正文'), {title:'笔记',type:'md',text:'标题\n正文'});
      assert.deepEqual(await parse('table.csv','a,b\n1,2'), {title:'table',type:'csv',text:'a,b\n1,2'});
      assert.deepEqual(await parse('text.txt',[0xd6,0xd0,0xce,0xc4]),{title:'text',type:'text',text:'中文'});
      assert.deepEqual(await parse('demo.html','<title>网页</title><h1>标题</h1><img src="https://example.org/pixel" onerror="throw new Error(1)"><script>throw new Error(1)</script><p>正文</p>'),{title:'网页',text:'标题\n\n正文',type:'web'});
      assert.deepEqual(await parse('sample.docx',testDocx()),{title:'sample',text:'标题\n示例 & 文字',type:'doc'});
      assert.deepEqual(await parse('sample.pdf',testPdf()), {title:'sample',text:'【第 1 页】\nNotebook',type:'pdf'});
      assert.match((await parse('broken.pdf','not a pdf')).error,/PDF/);
      assert.match((await parse('broken.docx','not a docx')).error,/DOCX/);
      assert.match((await parse('empty.txt','')).error,/为空/);
      assert.match((await parse('archive.zip','123')).error,/请导入/);
      if (process.argv[2]) {
        const input = await page.evaluateHandle(() => document.createElement('input'));
        await input.evaluate(el => el.type = 'file');
        await input.setInputFiles(process.argv[2]);
        const sample = await input.evaluate(async el => {
          const {text} = await window.readNotebookFile(el.files[0]);
          return {chars:text.length,pages:(text.match(/【第 \d+ 页】/g) || []).length,chineseChars:(text.match(/[\u4e00-\u9fa5]/g)||[]).length};
        });
        assert.ok(sample.pages > 0 && sample.chars > 20);
        console.log('Real PDF', sample);
      }
      await page.close();
      assert.deepEqual(errors,[]);
      assert.deepEqual(requests,[]);
      console.log('Passed',new URL(url).protocol);
    }
  } finally {
    await browser?.close();
    fs.unlinkSync(filename);
    fs.rmdirSync(fileDir);
  }
}
run().catch(e=>{ console.error(e); process.exitCode=1; });
