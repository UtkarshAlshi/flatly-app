export const PHOTO_INPUT_LIMIT_BYTES = 5_000_000;
export const PHOTO_OUTPUT_LIMIT_BYTES = 5_000_000;
export const PHOTO_MAX_WIDTH = 4_096;
export const PHOTO_MAX_HEIGHT = 4_096;
export const PHOTO_MAX_PIXELS = 12_000_000;
export const PHOTO_JPEG_QUALITY = 82;

export type DecodedImage = {
  width: number;
  height: number;
  data: Uint8Array;
};

export type JpegCodec = {
  decode(input: Uint8Array): DecodedImage;
  encode(image: DecodedImage, quality: number): Uint8Array;
};

export class InvalidPhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPhotoError";
  }
}

const isStartOfFrame = (marker: number) =>
  (marker >= 0xc0 && marker <= 0xc3) ||
  (marker >= 0xc5 && marker <= 0xc7) ||
  (marker >= 0xc9 && marker <= 0xcb) ||
  (marker >= 0xcd && marker <= 0xcf);

const isStandaloneMarker = (marker: number) =>
  marker === 0x01 ||
  marker === 0xd8 ||
  marker === 0xd9 ||
  (marker >= 0xd0 && marker <= 0xd7);

export function inspectJpeg(input: Uint8Array): {
  width: number;
  height: number;
} {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) {
    throw new InvalidPhotoError("Only JPEG photos are supported");
  }

  let offset = 2;
  while (offset < input.length) {
    if (input[offset] !== 0xff) {
      throw new InvalidPhotoError("Malformed JPEG marker stream");
    }
    while (offset < input.length && input[offset] === 0xff) offset += 1;
    if (offset >= input.length) break;

    const marker = input[offset];
    offset += 1;
    if (marker === 0x00) {
      throw new InvalidPhotoError("Malformed JPEG marker stream");
    }
    if (isStandaloneMarker(marker)) {
      if (marker === 0xd9) break;
      continue;
    }
    if (offset + 2 > input.length) {
      throw new InvalidPhotoError("Truncated JPEG segment");
    }

    const segmentLength = (input[offset] << 8) | input[offset + 1];
    if (segmentLength < 2 || offset + segmentLength > input.length) {
      throw new InvalidPhotoError("Invalid JPEG segment length");
    }
    if (isStartOfFrame(marker)) {
      if (segmentLength < 8) {
        throw new InvalidPhotoError("Invalid JPEG frame header");
      }
      const height = (input[offset + 3] << 8) | input[offset + 4];
      const width = (input[offset + 5] << 8) | input[offset + 6];
      if (width === 0 || height === 0) {
        throw new InvalidPhotoError("Invalid JPEG dimensions");
      }
      return { width, height };
    }
    if (marker === 0xda) break;
    offset += segmentLength;
  }

  throw new InvalidPhotoError("JPEG dimensions are missing");
}

const assertDimensions = (width: number, height: number) => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > PHOTO_MAX_WIDTH ||
    height > PHOTO_MAX_HEIGHT ||
    width * height > PHOTO_MAX_PIXELS
  ) {
    throw new InvalidPhotoError(
      `Photo dimensions must not exceed ${PHOTO_MAX_WIDTH}x${PHOTO_MAX_HEIGHT} or ${PHOTO_MAX_PIXELS} pixels`,
    );
  }
};

export function validateAndNormalizeJpeg(
  input: Uint8Array,
  codec: JpegCodec,
): { bytes: Uint8Array; width: number; height: number } {
  if (input.length === 0 || input.length > PHOTO_INPUT_LIMIT_BYTES) {
    throw new InvalidPhotoError(
      `Photo must be at most ${PHOTO_INPUT_LIMIT_BYTES} bytes`,
    );
  }

  const header = inspectJpeg(input);
  assertDimensions(header.width, header.height);

  let decoded: DecodedImage;
  try {
    decoded = codec.decode(input);
  } catch {
    throw new InvalidPhotoError("Photo could not be decoded");
  }
  assertDimensions(decoded.width, decoded.height);
  if (decoded.width !== header.width || decoded.height !== header.height) {
    throw new InvalidPhotoError(
      "Decoded photo dimensions do not match its header",
    );
  }
  if (decoded.data.length !== decoded.width * decoded.height * 4) {
    throw new InvalidPhotoError("Decoded photo pixel data is invalid");
  }

  let bytes: Uint8Array;
  try {
    bytes = codec.encode(decoded, PHOTO_JPEG_QUALITY);
  } catch {
    throw new InvalidPhotoError("Photo could not be normalized");
  }
  if (bytes.length === 0 || bytes.length > PHOTO_OUTPUT_LIMIT_BYTES) {
    throw new InvalidPhotoError("Normalized photo exceeds the storage limit");
  }
  const normalized = inspectJpeg(bytes);
  if (
    normalized.width !== decoded.width ||
    normalized.height !== decoded.height
  ) {
    throw new InvalidPhotoError(
      "Normalized photo dimensions changed unexpectedly",
    );
  }

  return { bytes, width: decoded.width, height: decoded.height };
}

export function createOwnedPhotoPath(owner: string, objectId: string): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      owner,
    ) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      objectId,
    )
  ) {
    throw new InvalidPhotoError("Invalid photo ownership path");
  }
  return `${owner}/${objectId}.jpg`;
}
