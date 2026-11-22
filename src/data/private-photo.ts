export function privatePhotoUrl(
  baseUrl: string,
  path: string,
  cacheNonce: string,
) {
  if (!cacheNonce) throw new Error("A private-photo cache nonce is required.");
  const object = path.split("/").map(encodeURIComponent).join("/");
  return (
    baseUrl.replace(/\/$/, "") +
    "/storage/v1/object/authenticated/room-photos/" +
    object +
    "?cacheNonce=" +
    encodeURIComponent(cacheNonce)
  );
}

let nonceSequence = 0;

export function newPrivatePhotoNonce() {
  nonceSequence += 1;
  return `${Date.now().toString(36)}-${nonceSequence.toString(36)}-${Math.random().toString(36).slice(2)}`;
}
