/** Played cards use only their explicitly assigned model. Similar body shapes
 * are animation categories, not permission to substitute a different animal. */
export function resolveReefModel(definitions, entry, { allowGeneric = false } = {}) {
  if (!Array.isArray(definitions) || !entry || typeof entry.cardId !== 'string') return null;
  const exact = definitions.find(definition => definition?.url && Array.isArray(definition.cardIds) && definition.cardIds.includes(entry.cardId));
  if (exact) return exact;
  if (!allowGeneric) return null;
  return definitions.find(definition => definition?.url && definition.generic === true
    && (definition.key === entry.species || definition.key === entry.form)) ?? null;
}

export function reefAssetCoverage(snapshot, definitions) {
  const entries = [...(snapshot?.corals ?? []), ...(snapshot?.creatures ?? [])];
  const assigned = [], missing = [];
  for (const entry of entries) {
    const definition = resolveReefModel(definitions, entry);
    (definition ? assigned : missing).push(entry.cardId);
  }
  return { assigned: [...new Set(assigned)].sort(), missing: [...new Set(missing)].sort() };
}
