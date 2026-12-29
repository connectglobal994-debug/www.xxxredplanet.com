// Runs in the administrator's browser. Only editable plain text enters the draft API.
export const DOCUMENT_TYPES = '.pdf,.docx,.txt,.md,.csv,.tsv,.json';
export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 150;

export function documentType(file: Pick<File, 'name' | 'size'>, limit: number) {
  const extension = file.name.match(/\.[^.]+$/)?.[0].toLowerCase();
  if (!extension || !DOCUMENT_TYPES.split(',').includes(extension)) {
    throw Error('Choose a PDF, DOCX, TXT, Markdown, CSV, TSV or JSON file.');
  }
  if (!file.size) throw Error('This file is empty.');
  if (file.size > MAX_DOCUMENT_BYTES) throw Error('The file exceeds 15 MB. Split it into smaller documents.');
  if (extension === '.pdf' || extension === '.docx') return extension;
  if (file.size > limit * 4) throw Error('Split this text file into smaller documents before importing.');
  return 'text';
}

export function documentText(text: string, limit: number) {
  const value = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!value) throw Error('No text found. For scans, run OCR first or paste the text.');
  if (value.length > limit) throw Error('The extracted text is too long. Split the document and try again.');
  if (Array.from(value).some(c => c < ' ' && c !== '\t' && c !== '\n')) {
    throw Error('This file contains unsupported binary data.');
  }
  return value;
}

export function utf8(bytes: ArrayBuffer | Uint8Array) {
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw Error('This text is not valid UTF-8. Re-export it as UTF-8 or paste the text.');
  }
}

// Parse inert XML and only read WordprocessingML paragraphs. Never attach imported nodes to the page.
export function wordText(xml: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Unsupported Word XML. Export as plain text.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const ns = doc.documentElement.namespaceURI;
  if (doc.documentElement.localName !== 'document' || !ns ||
      !['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main'].includes(ns) ||
      doc.querySelector('parsererror')) throw Error('Unable to read this Word document.');
  const content: string[] = [];
  const walk = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_ELEMENT);
  for (let node = walk.nextNode() as Element | null; node; node = walk.nextNode() as Element | null) {
    if (node.namespaceURI !== ns) continue;
    if (node.localName === 't') content.push(node.textContent || '');
    if (node.localName === 'tab') content.push('\t');
    if (['p', 'br', 'cr'].includes(node.localName)) content.push('\n');
  }
  return content.join('');
}
