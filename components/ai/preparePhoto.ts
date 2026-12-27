import { MIB, PHOTO_BYTES, PHOTO_EDGE } from '@/lib/aiAttachments';

export async function preparePhoto(file:File){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>12*MIB){
    throw Error('Choose a JPEG, PNG or WebP image up to 12 MiB.');
  }
  const local=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=local;
    await image.decode();
    const w=image.naturalWidth,h=image.naturalHeight;
    if(!w||!h||w*h>50000000)throw Error('Choose an image below 50 megapixels.');
    const ratio=Math.min(1,PHOTO_EDGE/Math.max(w,h));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(w*ratio));
    canvas.height=Math.max(1,Math.round(h*ratio));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Image preview is unavailable in this browser.');
    ctx.fillStyle='white';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    // Re-encode just the pixels. Keep the original file and EXIF data local.
    for(const quality of [0.88,0.74,0.58]){
      const data=canvas.toDataURL('image/jpeg',quality);
      if(data.startsWith('data:image/jpeg;base64,')&&data.length<=Math.floor(PHOTO_BYTES*4/3))return data;
    }
    throw Error('Choose a smaller image or crop the area you want to discuss.');
  } finally { URL.revokeObjectURL(local); }
}
