export const adminCountQueries = {
  knowledgeDrafts: 'rp_ai_knowledge?select=id&status=eq.draft',
  knowledgePublished: 'rp_ai_knowledge?select=id&status=eq.published',
  knowledgeArchived: 'rp_ai_knowledge?select=id&status=eq.archived',
  academyDrafts: 'rp_training_materials?select=id&visibility=eq.team&published=eq.false',
  academyPublished: 'rp_training_materials?select=id&visibility=eq.team&published=eq.true',
} as const;
export type AdminCount = keyof typeof adminCountQueries;
export type AdminCounts = Record<AdminCount, number | null>;
export function parseExactCount(value: string | null): number | null {
  const match = value?.match(/^(?:\*|\d+-\d+)\/(\d+)$/);
  if (!match?.[1]) return null;
  const total = Number(match[1]);
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}
export async function readAdminCounts(read: (path: string) => Promise<number|null>): Promise<AdminCounts> {
  const entries = await Promise.all(Object.entries(adminCountQueries).map(async ([key,path]) => {
    try { return [key, await read(path)] as const; }
    catch { return [key, null] as const; }
  }));
  return Object.fromEntries(entries) as AdminCounts;
}
