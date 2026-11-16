import { nativeImage } from 'electron';
import * as musicMetaData from 'music-metadata';

// Covers are shown as 20px avatars in the tune list. 64px leaves room for
// high-DPI screens while keeping each thumbnail at a few KB instead of the
// hundreds of KB a full embedded cover can take.
const THUMBNAIL_WIDTH = 64;
const THUMBNAIL_JPEG_QUALITY = 80;

// Data URIs at or below this size are assumed to already be thumbnails
const THUMBNAIL_MAX_LENGTH = 16 * 1024;

export function isThumbnailSized(dataUri: string): boolean {
    return dataUri.length <= THUMBNAIL_MAX_LENGTH;
}

/**
 * Create a small JPEG thumbnail data URI from image bytes or a data URI.
 * Returns null if the image can't be decoded.
 */
export function makeThumbnail(image: Buffer | string): string | null {
    const img =
        typeof image === 'string'
            ? nativeImage.createFromDataURL(image)
            : nativeImage.createFromBuffer(image);
    if (img.isEmpty()) {
        return null;
    }
    const resized =
        img.getSize().width > THUMBNAIL_WIDTH ? img.resize({ width: THUMBNAIL_WIDTH, quality: 'good' }) : img;
    return 'data:image/jpeg;base64,' + resized.toJPEG(THUMBNAIL_JPEG_QUALITY).toString('base64');
}

/**
 * Read the full-size cover straight from the audio file.
 * Used only for the tune being displayed, so it never needs caching.
 */
export async function readFullCover(filePath: string): Promise<string | null> {
    const metadata = await musicMetaData.parseFile(filePath, { duration: false, skipCovers: false });
    const picture = metadata.common.picture && metadata.common.picture[0];
    if (!picture) {
        return null;
    }
    return 'data:' + picture.format + ';base64,' + picture.data.toString('base64');
}
