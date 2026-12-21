/**
 * Room photos are fetched through the trusted `room-photo-download` proxy, which
 * re-checks current eligibility at origin on every request and answers with
 * `Cache-Control: private, no-store`. Direct Storage URLs are never built here,
 * because a CDN-cached Storage response could outlive a block. The nonce keeps
 * each request distinct from any intermediary cache key.
 */
export function privatePhotoUrl(
  baseUrl: string,
  path: string,
  cacheNonce: string,
) {
  if (!cacheNonce) throw new Error("A private-photo cache nonce is required.");
  return (
    baseUrl.replace(/\/$/, "") +
    "/functions/v1/room-photo-download?path=" +
    encodeURIComponent(path) +
    "&cacheNonce=" +
    encodeURIComponent(cacheNonce)
  );
}

let nonceSequence = 0;

export function newPrivatePhotoNonce() {
  nonceSequence += 1;
  return `${Date.now().toString(36)}-${nonceSequence.toString(36)}-${Math.random().toString(36).slice(2)}`;
}
