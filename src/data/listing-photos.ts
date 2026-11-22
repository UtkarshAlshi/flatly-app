const pendingPrefix = "local:";

export function pendingPhotoPath(seed: string): string {
  if (!seed || seed.includes("/")) throw new Error("Invalid local photo seed.");
  return pendingPrefix + seed;
}

export function addPhotoPath(
  paths: readonly string[],
  path: string,
  maximum = 4,
): string[] {
  if (paths.length >= maximum)
    throw new Error("A room can have up to 4 photos.");
  if (paths.includes(path)) throw new Error("This photo is already selected.");
  return [...paths, path];
}

export function replacePhotoPath(
  paths: readonly string[],
  current: string,
  replacement: string,
): string[] {
  if (!paths.includes(current))
    throw new Error("The photo is no longer selected.");
  if (current !== replacement && paths.includes(replacement)) {
    throw new Error("This photo is already selected.");
  }
  return paths.map((path) => (path === current ? replacement : path));
}

export function removePhotoPath(
  paths: readonly string[],
  removed: string,
): string[] {
  return paths.filter((path) => path !== removed);
}

export function photoPreviewUri(
  path: string,
  previews: Readonly<Record<string, string>>,
  demo: boolean,
): string | undefined {
  return previews[path] ?? (demo ? path : undefined);
}

export async function resolveListingPhotoUploads(options: {
  paths: readonly string[];
  previews: Readonly<Record<string, string>>;
  demo: boolean;
  upload(uri: string): Promise<string>;
  onUploaded?(localPath: string, remotePath: string, uri: string): void;
}): Promise<string[]> {
  const resolved: string[] = [];
  for (const path of options.paths) {
    if (options.demo || !path.startsWith(pendingPrefix)) {
      resolved.push(path);
      continue;
    }
    const uri = options.previews[path];
    if (!uri) throw new Error("The selected photo is no longer available.");
    const remote = await options.upload(uri);
    options.onUploaded?.(path, remote, uri);
    resolved.push(remote);
  }
  return resolved;
}
