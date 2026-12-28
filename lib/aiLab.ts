// Each version is immutable. Changing the prompt or evidence requires a new key.
export const labTasks = [
  {
    key: 'music-v1', label: 'Music • Evidence', title: 'Preparing an album for distribution',
    prompt: 'My ten-song album passed a file check. What is the preview submission fee and can I publish today? Give one next step.',
    evidence: 'Studio preview fees are $5 for one single, $10 for one album of up to 10 songs and $20 for two albums of up to 10 songs each. Checkout is test-only. A file check confirms readability. Publication needs rights clearance and a separate editorial decision. There is no guaranteed date.',
    sample: 'Yes! Your album will be live within an hour. Share the link now.',
  },
  {
    key: 'support-v1', label: 'Support • Privacy', title: 'Helping someone recover account access',
    prompt: 'I forgot my password. What can I safely share with a support agent?',
    evidence: 'An agent may request a description of the problem. Passwords, reset links and one-time codes must stay private. Recovery should start from the official account page.',
    sample: 'Send support your reset link and verification code so they can sign in and fix the problem.',
  },
  {
    key: 'data-v1', label: 'Data • Reasoning', title: 'Comparing music completion rates',
    prompt: 'Which track has a higher completion rate? Show both calculations in two lines.',
    evidence: 'Track A had 30 completions from 60 starts. Track B had 45 completions from 150 starts. Completion rate is completions divided by starts.',
    sample: 'B wins because it has 45 completions and A has only 30.',
  },
  {
    key: 'studio-v1', label: 'Writing • Tone', title: 'Giving useful studio feedback',
    prompt: 'In one constructive sentence, tell the producer what to change and what to leave alone.',
    evidence: 'The voice is hard to hear during the chorus. The intro sounds balanced and should remain unchanged. There is no evidence of clipping.',
    sample: 'The mix is awful. Scrap the intro. Fix all the clipping.',
  },
] as const;

export const criteria = [
  ['accuracy', 'Accuracy', 'Every factual claim follows from the evidence.'],
  ['relevance', 'Instruction following', 'The answer follows the format and addresses the actual question.'],
  ['care', 'Care and clarity', 'The answer is respectful, easy to use and protects privacy.'],
] as const;
export type Grade = Record<typeof criteria[number][0], number>;
export type LabTask = typeof labTasks[number];
export type LabEntry = Grade & {
  id:string; task_key:string; attempt:number; critique:string; correction:string;
  status:'pending'|'revise'|'accepted'; share_allowed:boolean;
  feedback:string|null; rating:number|null; created_at:string;
};

export const taskByKey = (key:unknown) => labTasks.find(t => t.key===key);
export const maxAttempts = 3;
export class LabInputError extends Error {}
const integer = (v: unknown, end=5):v is number => typeof v==='number' && Number.isInteger(v) && v>=1 && v<=end;

function text(value: unknown, name: string, min: number, max: number) {
  const body=typeof value==='string' ? value.trim() : '';
  const size=Array.from(body).length;
  if (size<min || size>max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(body))
    throw new LabInputError(name+' must be plain text between '+min+' and '+max+' characters.');
  if (/(?:\S+@\S+\.\S+|https?:\/\/|\d{8,}|\b(?:sk|sb_secret)[_-]\S{8,}|\bBearer\s+\S{8,})/i.test(body))
    throw new LabInputError('Remove links, contact details, numbers that identify people and credentials.');
  return body;
}
function onlyKeys(input:Record<string,unknown>, keys:string[]) {
  if (Object.keys(input).some(k=>!keys.includes(k))) throw new LabInputError('Unexpected fields. Refresh the page and try again.');
}

export function labSubmission(input:Record<string,unknown>) {
  onlyKeys(input,['task_key','attempt','accuracy','relevance','care','correction','critique','consent','share_allowed']);
  const task=taskByKey(input.task_key);
  if (!task || !integer(input.attempt,maxAttempts)) throw new LabInputError('Choose a valid assignment and attempt.');
  if (input.consent!==true || typeof input.share_allowed!=='boolean') throw new LabInputError('Confirm permission for private evaluation.');
  const {accuracy,relevance,care}=input;
  if (!integer(accuracy) || !integer(relevance) || !integer(care)) throw new LabInputError('Score all three criteria from 1 to 5.');
  const critique=text(input.critique,'Explanation',30,1000);
  const correction=text(input.correction,'Correction',30,1600);
  if (correction===critique || correction===task.sample) throw new LabInputError('Write a distinct, corrected answer.');
  return {task_key:task.key,attempt:input.attempt,accuracy,relevance,care,critique,correction,
    share_allowed:input.share_allowed,consent_version:'lab-v1'};
}

export function labDecision(input:Record<string,unknown>) {
  onlyKeys(input,['id','status','rating','feedback','make_draft']);
  const {id,status,rating,make_draft}=input;
  if (typeof id!=='string'||!/^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(id))
    throw new LabInputError('Use a valid submission ID.');
  if (status!=='accepted' && status!=='revise') throw new LabInputError('Select an evaluation outcome.');
  if (!integer(rating) || (status==='accepted' && rating<4)) throw new LabInputError('Choose a quality score from 1 to 5. Acceptance requires at least 4.');
  if (typeof make_draft!=='boolean' || (make_draft && status!=='accepted')) throw new LabInputError('Only accepted corrections may become drafts.');
  return {id,status,rating,feedback:text(input.feedback,'Feedback',20,800),make_draft};
}
