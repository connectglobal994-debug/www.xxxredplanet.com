import {extractPdf, extractWordXml} from '@/lib/knowledgeExtract';
import {MAX_PDF_PAGES, utf8} from '@/lib/knowledgeDocument';

// PDF.js also emits a 'ready' signal when loaded inside a worker.
const reply = (result:unknown) => self.postMessage({channel:'knowledge',result});
self.onmessage = async ({data}:MessageEvent<{bytes: ArrayBuffer; type: '.pdf' | '.docx'; limit: number}>) => {
  try {
    const bytes = new Uint8Array(data.bytes);
    if (data.type === '.docx') {
      reply({xml:utf8(extractWordXml(bytes))});
      return;
    }
    const result = await extractPdf(bytes, data.limit, MAX_PDF_PAGES,
      (page, total) => reply({progress:'Reading page '+page+' of '+total+'…'}));
    reply(result);
  } catch (error) {
    reply({error: data.type === '.pdf' && error instanceof Error ? error.message :
      'Cannot read the Word file. Use an unlocked DOCX with a text body under 6 MB.'});
  }
};
