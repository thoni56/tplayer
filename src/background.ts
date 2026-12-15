'use strict';

import { app, protocol, BrowserWindow, ipcMain, dialog, shell } from 'electron';
import { createProtocol } from 'vue-cli-plugin-electron-builder/lib';
import { DiscoveryResult, discoverTunes, isWantedTune, sendTunes } from './tuneFinder';
import datauri from 'file-to-datauri';
import installExtension, { VUEJS_DEVTOOLS } from 'electron-devtools-installer';
import path from 'path';
import fs, { createReadStream } from 'fs';
import { UsedGenres } from './genres';
import { TuneInfo } from './models/TuneInfo';
import { runSync, syncConfig } from './musicSync';

import { autoUpdater } from 'electron-updater';
import log from 'electron-log';

import { readTunesFromCache, writeCoverCache } from './tuneCache';
import { isThumbnailSized, makeThumbnail, readFullCover } from './coverImages';
import { parser } from 'stream-json';
import { streamObject } from 'stream-json/streamers/StreamObject';

// user-settings has no type declarations
// eslint-disable-next-line @typescript-eslint/no-var-requires
const settings = require('user-settings').file('.tplayerrc');

// Older versions also stored the tune list (with covers) in .tplayerrc, which
// made it many MB and slow to read. Drop everything but the settings in use.
const KNOWN_SETTINGS = ['autoload', 'sync'];
Object.keys(settings.get())
    .filter((key) => !KNOWN_SETTINGS.includes(key))
    .forEach((key) => {
        console.log(`Removing obsolete setting '${key}' from .tplayerrc`);
        settings.unset(key);
    });

const autoloadDirectory = settings.get('autoload') ? settings.get('autoload')[0] : undefined;
const userHome = app.getPath('home');
const metadataCache = userHome + '/.tplayer_metadata_cache.json';

// Older versions kept tunes and covers in a single cache file that is no longer read
const legacyCache = userHome + '/.tplayer_cache.json';
if (fs.existsSync(legacyCache)) {
    try {
        fs.unlinkSync(legacyCache);
        console.log('Removed obsolete cache file ' + legacyCache);
    } catch (error) {
        console.error('Could not remove obsolete cache file ' + legacyCache + ':', error);
    }
}
const MARKER_FILE_NAME = '.tplayer_sync_available';
const MARKER_CHECK_INTERVAL = 5000; // Check every 5 seconds

const isDevelopment = process.env.NODE_ENV !== 'production';

// Keep a global reference of the window object, if you don't, the window will
// be closed automatically when the JavaScript object is garbage collected.
let window: BrowserWindow | null;

// Enable auto-updates for open-source apps hosted on GitHub
// Write updater activity to a file so update problems can be diagnosed on
// installed machines: %APPDATA%\tplayer\logs\main.log on Windows
log.transports.file.level = 'info';
autoUpdater.logger = log;

// Standard scheme must be registered before the app is ready
protocol.registerSchemesAsPrivileged([
    {
        scheme: 'app',
        privileges: {
            standard: true,
            secure: true,
        },
    },
]);

const title = 'Tplayer - ' + app.getVersion();

// macOS builds are unsigned, and Squirrel.Mac refuses to install unsigned
// updates. Don't download there; tell the user and link to the release.
if (process.platform === 'darwin') {
    autoUpdater.autoDownload = false;
}

autoUpdater.on('update-available', (info) => {
    log.info('update-available', info);
    if (process.platform === 'darwin') {
        notifyMacUpdate(info.version);
    }
});

async function notifyMacUpdate(version: string) {
    const options = {
        type: 'info' as const,
        title: 'Update available',
        message: `TPlayer ${version} is available`,
        detail: `You are running ${app.getVersion()}. Download the new version and replace the app in Applications.`,
        buttons: ['Download', 'Later'],
        defaultId: 0,
        cancelId: 1,
    };
    const { response } = window
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options);
    if (response === 0) {
        shell.openExternal(`https://github.com/thoni56/tplayer/releases/tag/v${version}`);
    }
}

autoUpdater.on('error', (error) => {
    log.error('Auto-updater error:', error);
});

// Marker file checking functionality
let markerFileCheckInterval: NodeJS.Timeout | null = null;

function startMarkerFileChecking() {
    // Only start checking if autoloadDirectory is configured
    if (!autoloadDirectory) {
        return;
    }

    const markerFilePath = path.join(autoloadDirectory, MARKER_FILE_NAME);

    markerFileCheckInterval = setInterval(() => {
        if (fs.existsSync(markerFilePath)) {
            console.log('Marker file detected:', markerFilePath);
            // Notify renderer process
            if (window && window.webContents) {
                window.webContents.send('new-music-available', true);
            }
            // Stop checking once found (will resume after discovery)
            stopMarkerFileChecking();
        }
    }, MARKER_CHECK_INTERVAL);

    console.log('Started marker file checking:', markerFilePath);
}

function stopMarkerFileChecking() {
    if (markerFileCheckInterval) {
        clearInterval(markerFileCheckInterval);
        markerFileCheckInterval = null;
        console.log('Stopped marker file checking');
    }
}

function deleteMarkerFile() {
    if (!autoloadDirectory) {
        return;
    }

    const markerFilePath = path.join(autoloadDirectory, MARKER_FILE_NAME);

    if (fs.existsSync(markerFilePath)) {
        try {
            fs.unlinkSync(markerFilePath);
            console.log('Marker file deleted:', markerFilePath);
        } catch (error) {
            console.error('Error deleting marker file:', error);
        }
    }
}

async function createWindow() {
    // Create the browser window.
    window = new BrowserWindow({
        title: title,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: process.env.ELECTRON_NODE_INTEGRATION as unknown as boolean,
            preload: path.join(__dirname, 'preload.js'),
        },
    });
    console.log('Window created!');
    window.setMenu(null);

    if (process.env.WEBPACK_DEV_SERVER_URL) {
        try {
            autoUpdater.checkForUpdates();
        } catch (error) {
            log.error('Failed to check for updates:', error);
        }
        // Load the url of the dev server if in development mode
        window
            .loadURL(process.env.WEBPACK_DEV_SERVER_URL)
            .then(() => {
                console.log('Dev URL loaded!');
            })
            .catch((err) => console.error('Error loading dev URL', err));
        window.webContents.on('did-finish-load', () => {
            if (!process.env.IS_TEST) {
                window!.webContents.openDevTools();
            }
        });
        // The window has no menu, so provide the usual DevTools shortcuts
        window.webContents.on('before-input-event', (event, input) => {
            const isF12 = input.key === 'F12';
            const isCtrlShiftI = input.control && input.shift && input.key.toLowerCase() === 'i';
            if (input.type === 'keyDown' && (isF12 || isCtrlShiftI)) {
                window!.webContents.toggleDevTools();
                event.preventDefault();
            }
        });
    } else {
        try {
            autoUpdater.checkForUpdatesAndNotify();
        } catch (error) {
            log.error('Failed to check for updates:', error);
        }
        createProtocol('app');
        // Load the index.html when not in development
        window.setFullScreen(true);
        window
            .loadURL('app://./index.html')
            .then(() => {
                console.log('URL loaded!');
            })
            .catch((err) => console.error('Error loading URL', err));
    }

    window.on('closed', () => {
        window = null;
    });

    // Otherwise a crashed renderer only shows up as a blank window
    window.webContents.on('render-process-gone', (event, details) => {
        log.error('Renderer process gone:', details.reason, 'exit code', details.exitCode);
    });

    // Start checking for marker file
    startMarkerFileChecking();
}

// Quit when all windows are closed.
app.on('window-all-closed', () => {
    // On macOS it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('activate', async () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (window === null) {
        await createWindow();
    }
});

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on('ready', async () => {
    if (isDevelopment && !process.env.IS_TEST) {
        // Install Vue Devtools
        try {
            await installExtension(VUEJS_DEVTOOLS);
        } catch (e: any) {
            // tslint:disable-next-line: no-console
            console.error('Vue Devtools failed to install:', e.toString());
        }
    }

    // Intercept app:// file requests to provide fallbacks for bare font URLs
    // Some runtime paths may request app:///fa-... files (missing fonts/),
    // which results in noisy ENOENT. Redirect those to the fonts/ folder.
    try {
        protocol.interceptFileProtocol('app', (request, callback) => {
            try {
                const url = new URL(request.url);
                let pathname = url.pathname || '';
                // Normalize leading slash
                if (pathname.startsWith('/')) pathname = pathname.slice(1);

                // If a bare Font Awesome file is requested without directory, serve from fonts/
                if (/^fa-(brands|regular|solid)-\d{3}\.[a-f0-9]+\.(woff2|woff|ttf|eot)$/i.test(pathname)) {
                    const filePath = path.join(__dirname, 'fonts', pathname);
                    callback({ path: filePath });
                    return;
                }

                // Default mapping: app://./ maps to __dirname
                const normalized = pathname.replace(/^\.\//, '');
                const filePath = path.join(__dirname, normalized);
                callback({ path: filePath });
            } catch (err) {
                console.warn('app protocol intercept error:', err);
                callback({ path: path.join(__dirname, 'index.html') });
            }
        });
    } catch (e) {
        console.warn('Failed to install app protocol fallback:', e);
    }

    await createWindow();
});

// Exit cleanly on request from parent process in development mode.
if (isDevelopment) {
    if (process.platform === 'win32') {
        process.on('message', (data) => {
            if (data === 'graceful-exit') {
                app.quit();
            }
        });
    } else {
        process.on('SIGTERM', () => {
            app.quit();
        });
    }
}
ipcMain.on('renderer-ready', () => {
    console.log('renderer-ready');
    window?.webContents.send('sync-available', syncConfig(settings.get('sync')) !== undefined);
    if (fs.existsSync(metadataCache)) {
        console.time('loadTunesFromCache'); // Start timing
        readTunesFromCache(metadataCache).then((tunesData) => {
            // The cache also holds tunes in other genres, see tuneFinder.ts
            sendTunes(window!, (tunesData as TuneInfo[]).filter((tune) => isWantedTune(tune, UsedGenres)));
            console.timeEnd('loadTunesFromCache'); // End timing
        });
    } else if (autoloadDirectory) {
        discoverTunes(window!, autoloadDirectory, UsedGenres, metadataCache);
    }
});

// Only new and changed files are read, see tuneFinder.ts
function rescan(directory: string): Promise<DiscoveryResult> {
    // Delete marker file if it exists
    deleteMarkerFile();

    // Reset the new music available state
    if (window && window.webContents) {
        window.webContents.send('new-music-available', false);
    }

    window?.webContents.send('clear-tunes', []);
    const discovery = discoverTunes(window!, directory, UsedGenres, metadataCache);

    // Restart marker file checking after discovery
    startMarkerFileChecking();
    return discovery;
}

ipcMain.on('discover-tunes', () => {
    const dir: string[] | undefined = dialog.showOpenDialogSync({
        properties: ['openDirectory'],
    });
    if (dir) {
        settings.set('autoload', dir);
        rescan(dir[0]);
    }
});

// Rescan the current music directory without asking for it
ipcMain.on('rescan-tunes', () => {
    const dir: string[] | undefined = settings.get('autoload');
    if (dir) {
        rescan(dir[0]);
    }
});

// Fetch new music with FreeFileSync, see musicSync.ts, then rescan
let syncing = false;
ipcMain.on('sync-music', async () => {
    const config = syncConfig(settings.get('sync'));
    const dir: string[] | undefined = settings.get('autoload');
    if (syncing || !config || !dir) {
        return;
    }
    syncing = true;
    window?.webContents.send('sync-status', { state: 'running', message: 'Syncing music...' });
    const result = await runSync(config);
    // Even a failed sync may have fetched some files, and a rescan is cheap
    const changes = await rescan(dir[0]);
    syncing = false;
    window?.webContents.send('sync-status', {
        state: result.ok ? 'idle' : 'failed',
        message: `${result.message}: ${describeChanges(changes)}`,
    });
});

// E.g. "12 new, 2 changed, 3 removed" or "no changes"
function describeChanges(changes: DiscoveryResult) {
    const parts = [
        changes.added > 0 ? `${changes.added} new` : '',
        changes.changed > 0 ? `${changes.changed} changed` : '',
        changes.removed > 0 ? `${changes.removed} removed` : '',
    ].filter((part) => part !== '');
    return parts.length > 0 ? parts.join(', ') : 'no changes';
}

function convertToUri(filePath: string) {
    const uri: string = datauri.sync(filePath);
    return uri;
}

// Asynchronous IPC handler to convert file path to URI
ipcMain.handle('convertSongToUri', async (event: any, filePath: string) => {
    const uri: string = convertToUri(filePath);
    return uri;
});

// Cover cache singleton - ensures only one loading operation ever happens
class CoverCacheManager {
    private static instance: CoverCacheManager;
    private cache: { [key: string]: string } | null = null;
    private loadingPromise: Promise<{ [key: string]: string }> | null = null;

    private constructor() {}

    public static getInstance(): CoverCacheManager {
        if (!CoverCacheManager.instance) {
            CoverCacheManager.instance = new CoverCacheManager();
        }
        return CoverCacheManager.instance;
    }

    public async getCache(): Promise<{ [key: string]: string }> {
        // If already loaded, return cached result immediately
        if (this.cache !== null) {
            return this.cache;
        }

        // If currently loading, wait for existing promise
        if (this.loadingPromise !== null) {
            console.log('Cover cache already loading, waiting for completion...');
            return this.loadingPromise;
        }

        // Start loading process - create promise that will be shared by all concurrent requests
        console.log('Starting cover cache loading...');
        this.loadingPromise = this.performLoad();

        return this.loadingPromise;
    }

    private async performLoad(): Promise<{ [key: string]: string }> {
        const coverCachePath = userHome + '/.tplayer_covers_cache.json';

        try {
            if (fs.existsSync(coverCachePath)) {
                console.log('Loading cover cache for on-demand access...');
                const startTime = Date.now();

                // Use streaming JSON parser to avoid V8 string length limits
                const loadedCache = await streamParseJsonObjectUsingStreamJson(coverCachePath);

                const loadTime = (Date.now() - startTime) / 1000;
                const coverCount = Object.keys(loadedCache).length;
                console.log(`Cover cache loaded in ${loadTime.toFixed(2)}s (${coverCount} covers available)`);

                await shrinkLegacyCovers(loadedCache, coverCachePath);
                this.cache = loadedCache;
                return this.cache;
            } else {
                console.log('No cover cache found');
                this.cache = {};
                return this.cache;
            }
        } catch (error) {
            console.error('Error loading cover cache:', error);
            this.cache = {};
            return this.cache;
        } finally {
            // Clear loading promise when done (success or failure)
            this.loadingPromise = null;
        }
    }

    // Forget the loaded cache so the next request reads the file again
    public reset() {
        if (this.loadingPromise === null) {
            this.cache = null;
        }
    }
}

export function resetCoverCache() {
    CoverCacheManager.getInstance().reset();
}

// Caches written by older versions hold full-size covers (hundreds of MB in
// total). Replace them with thumbnails, a few at a time so the main process
// stays responsive, and rewrite the cache file once if anything changed.
async function shrinkLegacyCovers(covers: { [key: string]: string }, coverCachePath: string) {
    const large = Object.keys(covers).filter((file) => !isThumbnailSized(covers[file]));
    if (large.length === 0) {
        return;
    }
    console.log(`Shrinking ${large.length} full-size covers to thumbnails...`);
    const startTime = Date.now();
    const CHUNK = 20;
    for (let i = 0; i < large.length; i += CHUNK) {
        large.slice(i, i + CHUNK).forEach((file) => {
            const thumbnail = makeThumbnail(covers[file]);
            if (thumbnail) {
                covers[file] = thumbnail;
            } else {
                delete covers[file];
            }
        });
        await new Promise((resolve) => setImmediate(resolve));
    }
    console.log(`Covers shrunk in ${((Date.now() - startTime) / 1000).toFixed(2)}s`);
    try {
        await writeCoverCache(new Map(Object.entries(covers)), coverCachePath);
    } catch (error) {
        console.error('Failed to rewrite shrunk cover cache:', error);
    }
}

// Also used by discovery to keep the covers of unchanged tunes
export async function getCoverCache(): Promise<{ [key: string]: string }> {
    return CoverCacheManager.getInstance().getCache();
}

// Helper function to stream parse a JSON object using stream-json library
function streamParseJsonObjectUsingStreamJson(filePath: string): Promise<{ [key: string]: string }> {
    return new Promise((resolve, reject) => {
        const result: { [key: string]: string } = {};
        let isResolved = false;

        try {
            // For JSON objects, use streamObject to parse key-value pairs
            const fileStream = createReadStream(filePath);
            const pipeline = fileStream
                .pipe(parser())
                .pipe(streamObject());

            const cleanup = () => {
                try {
                    if (fileStream && !fileStream.destroyed) {
                        fileStream.destroy();
                    }
                    if (pipeline && !pipeline.destroyed) {
                        pipeline.destroy();
                    }
                } catch (cleanupError) {
                    console.warn('Cleanup error in streamParseJsonObjectUsingStreamJson:', cleanupError);
                }
            };

            pipeline.on('data', (data) => {
                try {
                    // data.key is the object key (file path)
                    // data.value is the cover base64 string
                    if (data.key && typeof data.value === 'string') {
                        result[data.key] = data.value;
                    }
                } catch (dataError) {
                    console.error('Error processing data in stream parser:', dataError);
                }
            });

            pipeline.on('end', () => {
                if (!isResolved) {
                    isResolved = true;
                    cleanup();
                    resolve(result);
                }
            });

            pipeline.on('error', (error) => {
                if (!isResolved) {
                    isResolved = true;
                    cleanup();
                    reject(error);
                }
            });

            fileStream.on('error', (error) => {
                if (!isResolved) {
                    isResolved = true;
                    cleanup();
                    reject(error);
                }
            });
        } catch (error) {
            if (!isResolved) {
                isResolved = true;
                reject(error);
            }
        }
    });
}

// Default cover cache - loaded at startup
let defaultCoverBase64: string | null = null;

// Get default cover as base64 - initialize once, use many times
export function getDefaultCover(): string {
    if (defaultCoverBase64 !== null) {
        return defaultCoverBase64;
    }

    try {
        // In development, assets are in bundled/ subdirectory
        // In production, assets are directly in __dirname
        const vinylPath = isDevelopment
            ? path.join(__dirname, 'bundled', 'vinyl.png')
            : path.join(__dirname, 'vinyl.png');
        if (fs.existsSync(vinylPath)) {
            const imageBuffer = fs.readFileSync(vinylPath);
            defaultCoverBase64 = 'data:image/png;base64,' + imageBuffer.toString('base64');
            console.log(`Default cover loaded: ${Math.round(defaultCoverBase64.length / 1024)}KB`);
        } else {
            console.warn('vinyl.png not found, using fallback');
            defaultCoverBase64 = 'data:image/svg+xml;base64,' + Buffer.from(
                '<svg width="100" height="100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" fill="#ccc"/><text x="50" y="50" text-anchor="middle" dy=".3em">♪</text></svg>'
            ).toString('base64');
        }
        return defaultCoverBase64;
    } catch (error) {
        console.error('Error loading default cover:', error);
        // Fallback SVG if all else fails
        defaultCoverBase64 = 'data:image/svg+xml;base64,' + Buffer.from(
            '<svg width="100" height="100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" fill="#ddd"/><text x="50" y="50" text-anchor="middle" dy=".3em">?</text></svg>'
        ).toString('base64');
        return defaultCoverBase64;
    }
}

// IPC handler to get cover for a specific tune - always returns base64 data
ipcMain.handle('getCoverForTune', async (event: any, filePath: string) => {
    try {
        const covers = await getCoverCache();
        const cover = covers[filePath];

        if (cover) {
            console.log(`Real cover found for: ${filePath.split('\\').pop()}`);
            return { cover: cover, isReal: true };
        } else {
            console.log(`No cover found for: ${filePath.split('\\').pop()}, returning default`);
            return { cover: getDefaultCover(), isReal: false };
        }
    } catch (error) {
        console.error('Error getting cover for tune:', error);
        return { cover: getDefaultCover(), isReal: false };
    }
});

// IPC handler to get the full-size cover for the displayed tune, read from the file
ipcMain.handle('getFullCoverForTune', async (event: any, filePath: string) => {
    try {
        const cover = await readFullCover(filePath);
        if (cover) {
            return { cover: cover, isReal: true };
        }
    } catch (error) {
        console.error('Error reading full cover for tune:', error);
    }
    return { cover: getDefaultCover(), isReal: false };
});

// IPC handler to get default cover
ipcMain.handle('getDefaultCover', async () => {
    return getDefaultCover();
});
