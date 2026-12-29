import {unzipSync} from 'fflate';
import {getDocument} from 'unpdf/pdfjs';

// Only expand the document body. Ignore attachments, macros, links, media and external relationships.
export function extractWordXml(bytes: Uint8Array) {
  let found = false;
  const path = 'word/document.xml';
  const files = unzipSync(bytes, {filter(entry) {
    if (entry.name !== path) return false;
    if (found || entry.originalSize > 6 * 1024 * 1024) throw Error('Invalid or oversized Word body.');
    found = true;
    return true;
  }});
  const body = files[path];
  if (!body || body.length > 6 * 1024 * 1024) throw Error('Invalid Word file.');
  return body;
}

export async function extractPdf(bytes: Uint8Array, limit: number, maxPages: number, progress: (page:number, total:number)=>void) {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw Error('This file does not have a PDF header.');
  const task = getDocument({
    data: bytes, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false,
    enableXfa: false, useWasm: false, stopAtErrors: true, disableWorkerRendering: true, verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > maxPages) throw Error('Split this PDF into files of up to ' + maxPages + ' pages.');
    const pages: string[] = [];
    let size = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      progress(n, pdf.numPages);
      const page = await pdf.getPage(n);
      const {items} = await page.getTextContent();
      const text = items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim();
      page.cleanup();
      if (!text) continue;
      size += text.length + (pages.length ? 2 : 0);
      if (size > limit) throw Error('The extracted text is too long. Split the PDF and try again.');
      pages.push(text);
    }
    if (!pages.length) throw Error('This PDF has no selectable text. Run OCR first or paste the text.');
    return {text:pages.join('\n\n'), pages:pdf.numPages, skipped:pdf.numPages - pages.length};
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw Error('Unlock this PDF before importing.');
    if (error instanceof Error && error.constructor === Error) throw error;
    throw Error('Could not extract this PDF. Try exporting it again or pasting the text.');
  } finally {
    await task.destroy();
  }
}
