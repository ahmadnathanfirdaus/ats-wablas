const cache = new Set<string>();

export function recordChat(id?: string) {
  if (!id) return;
  cache.add(id);
}

export function listCachedChats() {
  return Array.from(cache);
}
