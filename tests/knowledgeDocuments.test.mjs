import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync} from 'fflate';
import {documentType, documentText, utf8, MAX_DOCUMENT_BYTES, wordText} from '../lib/knowledgeDocument.ts';
import {extractPdf, extractWordXml} from '../lib/knowledgeExtract.ts';

const encode = text => new TextEncoder().encode(text);
function fixture(text) {
  // One-page ASCII fixture with a real cross-reference table.
  const stream = text ? 'BT /F1 12 Tf 8 44 Td (' + text + ') Tj ET' : '';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  let xref = 'xref\n0 6\n0000000000 65535 f \n';
  objects.forEach((obj,index) => {
    xref += String(pdf.length).padStart(10,'0')+' 00000 n \n';
    pdf += (index+1)+' 0 obj\n'+obj+'\nendobj\n';
  });
  return encode(pdf+xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF\n');
}

test('PDF extraction reports page count, progress and complete plain text', async()=>{
  const text='Original test statement for the knowledge library.';
  const progress=[];
  const result=await extractPdf(fixture(text),500,10,(n,total)=>progress.push([n,total]));
  assert.deepEqual(result,{text,pages:1,skipped:0});
  assert.deepEqual(progress,[[1,1]]);
});
test('unsupported, textless and oversized PDFs do not produce partial drafts', async()=>{
  const extract=(data,max=100,pages=10)=>extractPdf(data,max,pages,()=>{});
  await assert.rejects(extract(encode('file')),/header/);
  await assert.rejects(extract(fixture('')),/OCR/);
  await assert.rejects(extract(fixture('Longer than limit'),5),/too long/);
  await assert.rejects(extract(fixture('First page'),100,0),/Split/);
});
test('Word parser only expands the main body and refuses XML entities',()=>{
  const xml='<w:document><w:body>Example</w:body></w:document>';
  const bytes=zipSync({'word/document.xml':encode(xml),'word/embeddings/ignored.exe':encode('ignored')});
  assert.equal(utf8(extractWordXml(bytes)),xml);
  assert.throws(()=>extractWordXml(zipSync({'word/other.xml':encode('wrong')})));
  assert.throws(()=>wordText('<!DOCTYPE a>'+xml),/Unsupported/);
});
test('plain text and file limits fail without truncating multibyte text',()=>{
  assert.equal(documentType({name:'example.Docx',size:431},30),'.docx');
  assert.equal(documentType({name:'example.tsv',size:80},30),'text');
  assert.throws(()=>documentType({name:'x.pdf',size:MAX_DOCUMENT_BYTES+1},500));
  assert.throws(()=>documentType({name:'x.exe',size:1},500));
  assert.throws(()=>utf8(new Uint8Array([255])),/UTF-8/);
  assert.throws(()=>documentText('one\0two',100),/binary/);
  assert.throws(()=>documentText('12345',4),/too long/);
  assert.equal(documentText('\uFEFFWelcome\r\n世界 🛰️',100),'Welcome\n世界 🛰️');
});
