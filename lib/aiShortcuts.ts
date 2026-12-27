// Only link to destinations in the local app. A stored message can never
// supply an arbitrary URL, even if a client writes its own chat metadata.
const destinations=[
  {path:'/music/submit',label:'Submit music',match:/\b(submit|upload|release)\b.*\b(song|track|music|single|album)\b|\bmusic submission\b/,reply:'Open Music submission with a track you own or are authorized to submit. Review the requirements before uploading.'},
  {path:'/music',label:'Music',match:/\b(listen|play|stream)\b.*\b(music|songs?|tracks?)\b/,reply:'Open Music and choose an available track to start listening.'},
  {path:'/membership',label:'Plans and billing',match:/\b(upgrade|billing|membership|pricing|plans?)\b/,reply:'Compare Free, Recommended and Pro in Plans and billing. Check your current membership before choosing an upgrade.'},
  {path:'/jobs',label:'Careers',match:/\b(jobs?|careers?|vacancies|apply for work)\b/,reply:'Open Careers to review the role requirements and prepare your application.'},
  {path:'/growth',label:'Growth services',match:/\b(promote|market|advertise)\b.*\b(music|project|brand|song|business)\b/,reply:'Open Growth services to describe your audience and the channels you want to reach.'},
  {path:'/account',label:'Account',match:/\b(sign in|log in|login|password|my account|create an account)\b/,reply:'Use the Account page to sign in or create your account. Keep passwords and verification codes out of chat.'},
  {path:'/academy',label:'Academy',match:/\b(academy|courses?|training)\b/,reply:'Open the Academy to choose a course and review your progress.'},
  {path:'/research',label:'Research projects',match:/\b(research projects?|my projects?)\b/,reply:'Open Research to work with your projects and notes.'},
] as const;

export function destinationForQuestion(question:string) {
  const q=question.toLowerCase().replace(/\s+/g,' ').trim();
  if(!/^(please )?(where (can i|is|do i|are|to)|how (can i|do i|to)|open|take me to|go to|find|show me)\b/.test(q)||q.length>140)return null;
  return destinations.find(d=>d.match.test(q))??null;
}
export function savedDestination(value:unknown) {
  return destinations.find(d=>d.path===value)??null;
}
