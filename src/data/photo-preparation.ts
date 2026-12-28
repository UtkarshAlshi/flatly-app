export const TRUSTED_PHOTO_MAX_BYTES = 5_000_000;
export const TRUSTED_PHOTO_MAX_WIDTH = 4_096;
export const TRUSTED_PHOTO_MAX_HEIGHT = 4_096;
export const TRUSTED_PHOTO_MAX_PIXELS = 12_000_000;
// The server accepts more, but photos are never cached, so every view of a room
// downloads them again. This is sharp on any phone at a fraction of the bytes.
export const ROOM_PHOTO_TARGET_EDGE = 1_600;
export const TRUSTED_PHOTO_JPEG_QUALITIES = [0.82, 0.74, 0.66] as const;

export type PhotoDimensions = { width: number; height: number };

export type PhotoPreparationProcessor<T extends PhotoDimensions> = {
  load(uri: string): Promise<T>;
  resize(image: T, dimensions: PhotoDimensions): Promise<T>;
  encodeJpeg(image: T, quality: number): Promise<ArrayBuffer>;
};

export type PhotoPreparationFailure =
  "invalid_dimensions" | "processing" | "too_large";

export class PhotoPreparationError extends Error {
  constructor(readonly failure: PhotoPreparationFailure) {
    super("Room photo preparation failed.");
    this.name = "PhotoPreparationError";
  }
}

function validDimensions({ width, height }: PhotoDimensions) {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0
  );
}

export function photoDimensionsAllowed({ width, height }: PhotoDimensions) {
  return (
    validDimensions({ width, height }) &&
    width <= TRUSTED_PHOTO_MAX_WIDTH &&
    height <= TRUSTED_PHOTO_MAX_HEIGHT &&
    width * height <= TRUSTED_PHOTO_MAX_PIXELS
  );
}

export function fitTrustedPhotoDimensions(
  dimensions: PhotoDimensions,
): PhotoDimensions {
  if (!validDimensions(dimensions)) {
    throw new PhotoPreparationError("invalid_dimensions");
  }
  const { width, height } = dimensions;
  const scale = Math.min(
    1,
    ROOM_PHOTO_TARGET_EDGE / width,
    ROOM_PHOTO_TARGET_EDGE / height,
  );
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

function sameDimensions(left: PhotoDimensions, right: PhotoDimensions) {
  return left.width === right.width && left.height === right.height;
}

function byteLimitDimensions(
  dimensions: PhotoDimensions,
  encodedBytes: number,
): PhotoDimensions {
  // JPEG size is content-dependent. A single bounded resize provides headroom
  // if reasonable compression alone cannot meet the request-body limit.
  const scale = Math.min(
    0.85,
    Math.sqrt((TRUSTED_PHOTO_MAX_BYTES * 0.9) / encodedBytes),
  );
  return {
    width: Math.max(1, Math.floor(dimensions.width * scale)),
    height: Math.max(1, Math.floor(dimensions.height * scale)),
  };
}

async function encodeWithinLimit<T extends PhotoDimensions>(
  image: T,
  processor: PhotoPreparationProcessor<T>,
) {
  let smallestOversized: number | undefined;
  for (const quality of TRUSTED_PHOTO_JPEG_QUALITIES) {
    const bytes = await processor.encodeJpeg(image, quality);
    if (bytes.byteLength > 0 && bytes.byteLength <= TRUSTED_PHOTO_MAX_BYTES) {
      return { bytes, lastSize: bytes.byteLength };
    }
    if (bytes.byteLength > TRUSTED_PHOTO_MAX_BYTES) {
      smallestOversized = Math.min(
        smallestOversized ?? bytes.byteLength,
        bytes.byteLength,
      );
    }
  }
  return { bytes: undefined, lastSize: smallestOversized ?? 0 };
}

export async function prepareTrustedPhoto<T extends PhotoDimensions>(
  uri: string,
  processor: PhotoPreparationProcessor<T>,
): Promise<ArrayBuffer> {
  let image: T;
  try {
    image = await processor.load(uri);
  } catch {
    throw new PhotoPreparationError("processing");
  }

  const fitted = fitTrustedPhotoDimensions(image);
  try {
    if (!sameDimensions(image, fitted)) {
      image = await processor.resize(image, fitted);
    }
    if (!photoDimensionsAllowed(image)) {
      throw new PhotoPreparationError("invalid_dimensions");
    }

    let encoded = await encodeWithinLimit(image, processor);
    if (encoded.bytes) return encoded.bytes;
    if (encoded.lastSize < 1) throw new PhotoPreparationError("processing");

    const reduced = byteLimitDimensions(image, encoded.lastSize);
    image = await processor.resize(image, reduced);
    if (!photoDimensionsAllowed(image)) {
      throw new PhotoPreparationError("invalid_dimensions");
    }
    encoded = await encodeWithinLimit(image, processor);
    if (encoded.bytes) return encoded.bytes;
  } catch (error) {
    if (error instanceof PhotoPreparationError) throw error;
    throw new PhotoPreparationError("processing");
  }
  throw new PhotoPreparationError("too_large");
}

export function photoPreparationMessage(error: unknown): string {
  if (error instanceof PhotoPreparationError) {
    if (error.failure === "invalid_dimensions") {
      return "Choose a photo with valid dimensions and try again.";
    }
    if (error.failure === "too_large") {
      return "This photo is too detailed to upload. Choose a smaller photo and try again.";
    }
  }
  return "Couldn’t process that photo. Choose a standard JPEG, PNG, or WebP image and try again.";
}
