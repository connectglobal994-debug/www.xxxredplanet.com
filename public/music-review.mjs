// Only staff-approved delivery copies go to rp-music-public. Never reuse a private object path.
const audioTypes = {
  mp3: ['audio/mpeg','audio/mp3','audio/x-mp3','audio/x-mpeg'],
  wav: ['audio/wav','audio/x-wav','audio/wave','audio/vnd.wave'],
  m4a: ['audio/mp4','audio/x-m4a','audio/m4a'], mp4:['audio/mp4'],
  aac: ['audio/aac','audio/x-aac'], ogg:['audio/ogg','audio/x-ogg'],
  flac:['audio/flac','audio/x-flac'], webm:['audio/webm']
};
const imageTypes = { jpg:['image/jpeg','image/jpg'], jpeg:['image/jpeg','image/jpg'], webp:['image/webp'], png:['image/png'] };

export function delivery(file, artwork = false) {
  const ext = file?.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  const types = artwork ? imageTypes : audioTypes;
  const mime = file?.type.split(';')[0].trim().toLowerCase();
  if (!file || !Object.hasOwn(types,ext) || !types[ext].includes(mime) ||
      !Number.isSafeInteger(file.size) || file.size < 1 || file.size > (artwork ? 8 : 100)*1024*1024) return null;
  return {file, ext, contentType:types[ext][0], folder:artwork ? 'artwork' : 'releases'};
}

export async function decide(db, item, action, note, audio, artwork, progress) {
  const publish = action === 'publish';
  if (publish && !audio) throw Error('Choose an approved master before publishing.');
  if (!publish && !note.trim()) throw Error('Add a reviewer note before saving.');
  const bucket = db.storage.from('rp-music-public');
  const staged = [];
  let awaitingDecision = false;
  async function stage(media) {
    const path = media.folder+'/'+crypto.randomUUID()+'.'+media.ext;
    const {error} = await bucket.upload(path,media.file,{upsert:false,contentType:media.contentType});
    if (error) throw Error('Upload failed. '+error.message);
    staged.push(path);
    return path;
  }
  try {
    if (publish) progress('Uploading approved master…');
    const path = publish ? await stage(audio) : null;
    if (publish && artwork) progress('Uploading artwork…');
    const cover = publish && artwork ? await stage(artwork) : null;
    progress('Recording decision…');
    awaitingDecision = true;
    const {data,error,status} = await db.rpc('rp_decide_music',{
      p_submission:item.id,p_version:item.updated_at,p_decision:action,p_note:note,p_audio:path,p_cover:cover
    });
    if (error || data !== action) {
      if (error && status >= 400 && status < 500) awaitingDecision = false;
      throw Error(error?.message || 'Decision was not confirmed.');
    }
  } catch (error) {
    // An interrupted response may have committed. Never remove a possibly published file.
    if (awaitingDecision) throw Error('Could not confirm the decision. Refresh the queue before trying again.');
    if (staged.length) {
      const cleanup = await bucket.remove(staged).catch(()=>null);
      if (!cleanup || cleanup.error || cleanup.data?.length !== staged.length)
        throw Error(error.message+' Ask an administrator to check for unlinked delivery files.');
    }
    throw error;
  }
}
