import {documentText, documentType, utf8, wordText} from '@/lib/knowledgeDocument';

type Result = {text: string; description: string};
type WorkerMessage = {progress:string} | {error:string} | {xml:string} | {text:string; pages:number; skipped:number};

export async function readDocument(file: File, limit: number, progress:(status:string)=>void): Promise<Result> {
  const type = documentType(file, limit);
  const bytes = await file.arrayBuffer();
  if (type === 'text') return {text:documentText(utf8(bytes),limit),description:'UTF-8 text'};
  const worker = new Worker(new URL('./document.worker.ts', import.meta.url), {type:'module'});
  let timer: number | undefined;
  try {
    return await new Promise<Result>((resolve, reject) => {
      timer = window.setTimeout(() => reject(Error('Reading took too long. Split the document or paste the text.')), 45000);
      worker.onerror = () => reject(Error('Document reader unavailable. Reload the page or paste the text.'));
      worker.onmessage = (event:MessageEvent<{channel:string;result:WorkerMessage}>) => {
        if (event.data?.channel !== 'knowledge') return;
        const data = event.data.result;
        try {
          if ('progress' in data) return progress(data.progress);
          if ('error' in data) return reject(Error(data.error));
          if ('xml' in data) return resolve({text:documentText(wordText(data.xml),limit),description:'Word document body only'});
          const warning = data.skipped ? ' · '+data.skipped+' pages without text skipped. Check for scans.' : '';
          resolve({text:documentText(data.text,limit),description:data.pages+' PDF pages'+warning});
        } catch (error) {
          reject(error);
        }
      };
      worker.postMessage({type,bytes,limit},[bytes]);
    });
  } finally {
    window.clearTimeout(timer);
    worker.terminate();
  }
}
