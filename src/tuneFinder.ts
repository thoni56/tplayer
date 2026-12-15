import { BrowserWindow, app } from 'electron';
import fs, { Stats } from 'fs';
import walk from 'walkdir';
import * as musicMetaData from 'music-metadata';
import { TuneInfo } from '../src/models/TuneInfo';
import { readTunesFromCache, writeTunesToCache, writeCoverCache } from './tuneCache';
import { getCoverCache, resetCoverCache } from './background';
import { makeThumbnail } from './coverImages';

// Configuration for concurrent file processing
const DEFAULT_CONCURRENCY = 10; // Process 10 files simultaneously by default

// The metadata cache holds every readable audio file, whatever its genre,
// so a rescan only has to read files that are new or have changed
export function isWantedTune(tune: TuneInfo, genres: string[]) {
    return genres.some((g) => tune.genre !== undefined && tune.genre.includes(g));
}

// Tunes are sent without covers: the renderer gives them all one shared
// default cover. Sending the default with each tune made thousands of copies
// of it in the renderer, over a gigabyte, and a rescan ran out of memory.
export function sendTunes(window: BrowserWindow, tunes: TuneInfo[]) {
    // Send tunes in batches to avoid IPC size limits
    const BATCH_SIZE = 100;
    for (let i = 0; i < tunes.length; i += BATCH_SIZE) {
        const batch = tunes.slice(i, i + BATCH_SIZE).map((tune) => ({
            ...tune,
            cover: '',
            coverLoaded: false,
        }));
        window.webContents.send('tunes-available', batch);
    }
}

function isUnchanged(cached: TuneInfo | undefined, stat: Stats) {
    return cached !== undefined && cached.size === stat.size && cached.mtime === stat.mtimeMs;
}

// What a discovery found compared to the cache, counted in audio files
export interface DiscoveryResult {
    added: number;
    changed: number;
    removed: number;
}

export function discoverTunes(
    window: BrowserWindow,
    directory: string,
    genres: string[],
    tuneCache: string,
    concurrency: number = DEFAULT_CONCURRENCY
): Promise<DiscoveryResult> {
    return new Promise((resolve) => {
        const files: { path: string, stat: Stats }[] = [];
        const emitter = walk(directory, { follow_symlinks: true });
        window.webContents.send('discovery-progress', 0);
        window.webContents.send('start-discovery');
        emitter.on('file', (path: string, stat: Stats) => {
            // Extensions are matched case-insensitively (some files end in .MP3)
            if (/\.(aac|m4a|mp3|mpga)$/i.test(path)) {
                files.push({ path, stat });
            }
        });
        emitter.on('end', async () => {
            resolve(await processFiles(window, files, genres, tuneCache, concurrency));
        });
        emitter.on('error', (path: string) => {
            console.log("Error parsing '", path, "'");
        });
    });
}

async function processFiles(
    window: BrowserWindow,
    files: { path: string, stat: Stats }[],
    genres: string[],
    tuneCache: string,
    concurrency: number
): Promise<DiscoveryResult> {
    const startTime = Date.now();
    const cached = await readCachedTunes(tuneCache);

    const reused: TuneInfo[] = [];
    const toRead: { path: string, stat: Stats }[] = [];
    files.forEach((file) => {
        const tune = cached.get(file.path);
        if (isUnchanged(tune, file.stat)) {
            reused.push(tune!);
        } else {
            toRead.push(file);
        }
    });
    const found = new Set(files.map((file) => file.path));
    const removed = [...cached.keys()].filter((path) => !found.has(path));
    const result = {
        added: toRead.filter((file) => !cached.has(file.path)).length,
        changed: toRead.filter((file) => cached.has(file.path)).length,
        removed: removed.length,
    };
    console.log(`Discovery: ${files.length} files, ${result.added} new, ${result.changed} changed, ${result.removed} removed`);

    const { tunes: read, covers } = await readMetadataForAllFiles(window, toRead, concurrency);
    const allTunes = reused.concat(read);
    const processingTime = (Date.now() - startTime) / 1000;
    console.log(`Discovery completed in ${processingTime.toFixed(2)} seconds`);

    const wanted = allTunes.filter((tune) => isWantedTune(tune, genres));
    console.log(`Found ${wanted.length} tunes in the used genres`);
    sendTunes(window, wanted);

    if (toRead.length === 0 && removed.length === 0) {
        return result;
    }

    // Write the metadata cache first so a problem with the covers can
    // never leave a stale tune list behind
    try {
        await writeTunesToCache(allTunes, tuneCache);
    } catch (error) {
        console.log('Error caching tunes:' + error);
    }

    await updateCovers(reused, covers);
    return result;
}

async function readCachedTunes(tuneCache: string) {
    const cached = new Map<string, TuneInfo>();
    if (!fs.existsSync(tuneCache)) {
        return cached;
    }
    try {
        const tunes = await readTunesFromCache(tuneCache) as TuneInfo[];
        tunes.forEach((tune) => cached.set(tune.file, tune));
    } catch (error) {
        console.error('Could not read the metadata cache, reading all files:', error);
    }
    return cached;
}

async function readMetadataForAllFiles(
    window: BrowserWindow,
    files: { path: string, stat: Stats }[],
    concurrency: number = DEFAULT_CONCURRENCY
) {
    const allTunes: TuneInfo[] = [];
    const covers = new Map<string, string>(); // Store covers separately
    let processedCount = 0;
    const totalFiles = files.length;

    // Progress reporting function with throttling to avoid UI spam
    let lastProgressUpdate = 0;
    const updateProgress = () => {
        const now = Date.now();
        if (now - lastProgressUpdate > 50) { // Throttle to max 20 updates per second
            const percent = Math.round((processedCount / totalFiles) * 100);
            window.webContents.send('discovery-progress', percent);
            lastProgressUpdate = now;
        }
    };

    // Process files in chunks to control concurrency
    for (let i = 0; i < files.length; i += concurrency) {
        const chunk = files.slice(i, i + concurrency);

        const promises = chunk.map(async ({ path, stat }) => {
            try {
                const metadata = await musicMetaData.parseFile(path);
                const tuneInfo = new TuneInfo(path);
                tuneInfo.fillFromCommonTags(metadata);
                tuneInfo.size = stat.size;
                tuneInfo.mtime = stat.mtimeMs;

                // Keep only a small thumbnail of the cover; the full-size cover
                // is read from the file when the tune is displayed
                if (metadata.common.picture && metadata.common.picture.length > 0) {
                    const thumbnail = makeThumbnail(metadata.common.picture[0].data);
                    if (thumbnail) {
                        covers.set(path, thumbnail);
                    }
                }
                return tuneInfo;
            } catch (e) {
                // Not cached, so a file caught half-written gets read again next time
                console.log('*** Could not read metadata from ', path);
                return null;
            } finally {
                processedCount++;
                updateProgress();
            }
        });

        const results = await Promise.all(promises);
        results.forEach((result) => {
            if (result !== null) {
                allTunes.push(result);
            }
        });

        // Yield between chunks to keep the main process responsive
        if (i + concurrency < files.length) {
            await new Promise((resolve) => setTimeout(resolve, 1));
        }
    }

    window.webContents.send('discovery-progress', 100);
    console.log(`Read metadata from ${allTunes.length} of ${totalFiles} files, ${covers.size} with covers`);
    return { tunes: allTunes, covers };
}

// Keep the cached covers of unchanged tunes and add the ones just read.
// Covers of removed or changed files are dropped.
async function updateCovers(reused: TuneInfo[], newCovers: Map<string, string>) {
    const covers = new Map<string, string>();
    if (reused.length > 0) {
        const cachedCovers = await getCoverCache();
        reused.forEach((tune) => {
            const cover = cachedCovers[tune.file];
            if (cover) {
                covers.set(tune.file, cover);
            }
        });
    }
    newCovers.forEach((cover, file) => covers.set(file, cover));

    try {
        const coverCachePath = app.getPath('home') + '/.tplayer_covers_cache.json';
        await writeCoverCache(covers, coverCachePath);
        console.log(`Cover cache written: ${covers.size} covers`);
        // Make the next cover request read the new cache instead of the old one
        resetCoverCache();
    } catch (error) {
        console.error('Failed to write cover cache:', error);
        // Continue - cover cache failure shouldn't stop the app
    }
}
