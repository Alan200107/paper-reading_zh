// All formats are decoded locally. The caller must display returned strings as text.
(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const charLimit = 2_000_000;
  const types = new Map(Object.entries({
    txt: 'text', log: 'text', tex: 'text', json: 'text', md: 'md', markdown: 'md',
    csv: 'csv', tsv: 'csv', html: 'web', htm: 'web', docx: 'doc', pdf: 'pdf'
  }));

  class ImportError extends Error {}
  function checkLength(n) {
    if (n > charLimit) throw new ImportError('提取的正文超过 200 万字，请拆分后导入。');
  }

  function decode(bytes) {
    const [a,b] = bytes;
    const bom = a === 255 && b === 254 ? 'utf-16le' : a === 254 && b === 255 ? 'utf-16be' : '';
    for (const encoding of bom ? [bom] : ['utf-8','gb18030']) {
      try {
        const value = new TextDecoder(encoding, { fatal: true }).decode(bytes);
        if (!value.includes('\0')) return value;
      } catch { /* try the next encoding */ }
    }
    throw new ImportError('无法识别文字编码，请将文件另存为 UTF-8 再导入。');
  }

  function htmlText(raw) {
    // HTMLTemplateElement contents are inert. Never attach them to a document.
    const template = document.createElement('template');
    template.innerHTML = raw;
    const tree = template.content;
    const title = tree.querySelector('title')?.textContent.trim().replace(/\s+/g,' ').slice(0,180);
    tree.querySelectorAll('base,title,link,meta,script,style,noscript,template,iframe,object,embed,svg,canvas,nav,form,[hidden],[aria-hidden="true"]').forEach(n => n.remove());
    const root = tree.querySelector('main') || tree;
    root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,div,section,article,blockquote,pre,tr,hr,br,dt,dd').forEach(n => {
      n.before('\n');
      n.after('\n');
    });
    root.querySelectorAll('td,th').forEach(n => n.after('\t'));
    const text = root.textContent.replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n');
    return { title, text };
  }

  // Only unpack word/document.xml. Ignore macros, relationships and embedded media.
  async function docxXml(bytes) {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const u16 = n => data.getUint16(n, true);
    const u32 = n => data.getUint32(n, true);
    const invalid = new ImportError('无法读取 DOCX 正文。请检查文件是否损坏或加密。');
    const max = 16 * MiB;
    const large = new ImportError('DOCX 解压后的正文超过 16 MB，请拆分文档再试。');
    let end = bytes.length - 22;
    for (; end >= Math.max(0, bytes.length - 65557); --end) {
      if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    }
    if (end < Math.max(0, bytes.length - 65557)) throw invalid;
    let p = u32(end + 16);
    const count = u16(end + 10);
    for (let i = 0; i < count && p + 46 <= end; ++i) {
      if (u32(p) !== 0x02014b50) throw invalid;
      const n = u16(p + 28);
      const path = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + n));
      if (path !== 'word/document.xml') {
        p += 46 + n + u16(p + 30) + u16(p + 32);
        continue;
      }
      const method = u16(p + 10);
      const size = u32(p + 20);
      const unpacked = u32(p + 24);
      const head = u32(p + 42);
      if ((u16(p + 8) & 1) || u32(head) !== 0x04034b50) throw invalid;
      if (unpacked > max) throw large;
      const start = head + 30 + u16(head + 26) + u16(head + 28);
      if (start + size > p) throw invalid;
      const packed = bytes.subarray(start, start + size);
      if (method === 0 && size === unpacked) return decode(packed);
      if (method !== 8) throw invalid;
      let unzip;
      try { unzip = new DecompressionStream('deflate-raw'); }
      catch { throw new ImportError('当前浏览器不支持 DOCX 解压，请升级浏览器或导入 TXT。'); }
      const reader = new Blob([packed]).stream().pipeThrough(unzip).getReader();
      const out = new Uint8Array(unpacked);
      let used = 0;
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        if (used + value.length > unpacked) {
          await reader.cancel();
          throw invalid;
        }
        out.set(value, used);
        used += value.length;
      }
      if (used !== unpacked) throw invalid;
      return decode(out);
    }
    throw invalid;
  }

  async function docxText(bytes) {
    const xml = await docxXml(bytes);
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) throw new ImportError('不支持带外部声明的 DOCX 文件。');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.documentElement.localName !== 'document' || doc.querySelector('parsererror')) {
      throw new ImportError('DOCX 正文格式异常，请在 Word 中重新保存后再试。');
    }
    const words = [];
    const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_ELEMENT);
    for (let node; (node = walker.nextNode());) {
      switch (node.localName) {
        case 't': words.push(node.textContent); break;
        case 'tab': words.push('\t'); break;
        case 'p': case 'br': case 'cr': words.push('\n'); break;
      }
    }
    return words.join('').replace(/\n{3,}/g,'\n\n');
  }

  class EmbeddedPdfData {
    async fetch({ kind, filename }) {
      const maps = window.notebookCMaps;
      if (kind !== 'cMapUrl' || !maps || !Object.hasOwn(maps, filename)) throw new Error('Missing embedded PDF resource');
      return Uint8Array.from(atob(maps[filename]), c => c.charCodeAt(0));
    }
  }

  async function pdfPages(task) {
    const pdf = await task.promise;
    if (pdf.numPages > 800) throw new ImportError('PDF 超过 800 页，请按章节拆分后再导入。');
    const pages = [];
    let chars = 0;
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const {items} = await page.getTextContent();
      const parts = [];
      for (const item of items) {
        if (item.str) parts.push(item.str);
        if (item.hasEOL) parts.push('\n');
      }
      const text = parts.join('').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
      if (text) {
        chars += text.length;
        checkLength(chars);
        pages.push('【第 ' + pageNo + ' 页】\n' + text);
      }
      page.cleanup();
    }
    if (!chars) throw new ImportError('PDF 未提取到文字。扫描件请先做 OCR 文字识别。');
    return pages.join('\n\n');
  }

  async function pdfText(bytes) {
    const lib = window.pdfjsLib;
    const src = document.getElementById('pdf-worker')?.textContent;
    if (!lib || !src) throw new ImportError('PDF 解析器未能加载，请用新版浏览器重新打开完整的 HTML。');
    // Chromium blocks module workers on file://. Run this embedded PDF.js build as
    // a classic worker by adapting its two import.meta references and final export.
    const script = src.replaceAll('import.meta.url', 'self.location.href')
      .replace(/export\{WorkerMessageHandler\};\s*$/, '');
    const url = URL.createObjectURL(new Blob(['"use strict";\n', script], { type: 'text/javascript' }));
    let port, worker, task, timeout;
    try {
      port = new Worker(url);
      const failure = new Promise((_, reject) => {
        port.onerror = () => reject(new ImportError('无法启动本地 PDF 解析器，请更新浏览器后重试。'));
        timeout = setTimeout(() => reject(new ImportError('PDF 解析超时，请拆分后再导入。')), 120000);
      });
      worker = new lib.PDFWorker({ port, verbosity:0 });
      task = lib.getDocument({
        data:bytes, worker, verbosity:0, isEvalSupported:false, useWasm:false,
        disableFontFace:true, useSystemFonts:true, useWorkerFetch:false,
        BinaryDataFactory:EmbeddedPdfData
      });
      return await Promise.race([pdfPages(task), failure]);
    } catch (e) {
      if (e?.name === 'PasswordException') throw new ImportError('PDF 已加密，请选择解锁后的副本。');
      throw e;
    } finally {
      clearTimeout(timeout);
      task?.destroy().catch(() => {});
      worker?.destroy();
      port?.terminate();
      URL.revokeObjectURL(url);
    }
  }

  window.readNotebookFile = async function readNotebookFile(file) {
    const name = (file?.name || '').trim();
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
    const type = types.get(ext);
    if (!type) throw new ImportError('请导入 PDF、DOCX、TXT、Markdown、CSV 或 HTML 文件。');
    const limit = type === 'pdf' || type === 'doc' ? 32 : 8;
    if (file.size > limit * MiB) throw new ImportError('单个文件不能超过 ' + limit + ' MB，请拆分后再导入。');
    if (!file.size) throw new ImportError('文件为空，请选择其他文件。');
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      let text, title;
      if (type === 'pdf') text = await pdfText(data);
      else if (type === 'doc') text = await docxText(data);
      else if (type === 'web') ({text, title} = htmlText(decode(data)));
      else text = decode(data);
      text = text.replace(/\r\n?/g,'\n').replace(/\u0000/g,'').trim();
      if (!text) throw new ImportError('未提取到可阅读的正文，请换一个文件或直接粘贴文字。');
      checkLength(text.length);
      return { title:title || name.slice(0, -ext.length - 1).trim() || name, text, type };
    } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError('无法读取 ' + ext.toUpperCase() + ' 文件，请检查格式或重新导出后再试。');
    }
  };
})();
