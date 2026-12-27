import type { ChatMessage } from './aiModelAccess';

export type InlinePhoto = {mimeType:'image/jpeg';data:string};

// Only accept a bounded JPEG from the local preview. URLs, SVG, text, file
// paths and arbitrary MIME declarations never reach the model provider.
export function readInlinePhoto(raw:unknown,byteLimit:number,edgeLimit:number):InlinePhoto|null {
  if(typeof raw!=='string'||!raw.length||raw.length>Math.ceil(byteLimit/3)*4)return null;
  const data=Buffer.from(raw,'base64');
  if(data.length>byteLimit||data.length<20||data.toString('base64')!==raw
      ||data.readUInt16BE(0)!==0xffd8||data.readUInt16BE(data.length-2)!==0xffd9)return null;
  let position=2,frame=false;
  while(position+4<=data.length-2){
    if(data[position++]!==0xff)return null;
    const marker=data[position++];
    const length=data.readUInt16BE(position);
    if(length<2||position+length>data.length-2)return null;
    if(marker===0xc0||marker===0xc2){
      if(frame||length<11||data[position+2]!==8)return null;
      const height=data.readUInt16BE(position+3),width=data.readUInt16BE(position+5);
      if(!width||!height||width>edgeLimit||height>edgeLimit)return null;
      frame=true;
    }
    if(marker===0xda){
      return frame&&length>=8&&position+length<data.length-2?{mimeType:'image/jpeg',data:raw}:null;
    }
    position+=length;
  }
  return null;
}

export function openAIInput(messages:ChatMessage[],photo:InlinePhoto|null){
  if(!photo)return messages;
  return messages.map((message,index)=>index===messages.length-1&&message.role==='user'
    ?{role:'user',content:[{type:'input_text',text:message.content},
      {type:'input_image',image_url:'data:image/jpeg;base64,'+photo.data}]}
    :message);
}
