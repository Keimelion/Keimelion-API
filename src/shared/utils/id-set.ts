export function isSameIdSet(
  currentIds: readonly string[],
  requestedIds: readonly string[],
): boolean {
  if (currentIds.length !== requestedIds.length) return false
  const current = new Set(currentIds)
  return requestedIds.every((id) => current.has(id))
}
