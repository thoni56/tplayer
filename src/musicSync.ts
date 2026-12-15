import { spawn } from 'child_process';

// Fetches new music by running a FreeFileSync batch job, configured in
// .tplayerrc:
//
//   "sync": {
//       "batch": "C:\\Users\\me\\LdtMusic.ffs_batch",
//       "freeFileSync": "D:\\Tools\\FreeFileSync\\FreeFileSync.exe"   (optional)
//   }
//
// In the batch job's settings choose "Run minimized" and "Auto-close", so it
// runs without questions. With error handling "Show", FreeFileSync shows its
// errors and TPlayer waits until that window is closed; with "Cancel" it
// stops quietly and the sync button turns red with the result.

export interface SyncConfig {
    batch: string;
    program: string;
}

export interface SyncResult {
    ok: boolean;
    message: string;
}

function defaultProgram() {
    switch (process.platform) {
        case 'win32':
            return 'C:\\Program Files\\FreeFileSync\\FreeFileSync.exe';
        case 'darwin':
            return '/Applications/FreeFileSync.app/Contents/MacOS/FreeFileSync';
        default:
            return 'FreeFileSync';
    }
}

export function syncConfig(setting: any): SyncConfig | undefined {
    if (!setting || typeof setting.batch !== 'string' || setting.batch === '') {
        return undefined;
    }
    return { batch: setting.batch, program: setting.freeFileSync || defaultProgram() };
}

// FreeFileSync's exit codes
const RESULTS: { [code: number]: SyncResult } = {
    0: { ok: true, message: 'Music synced' },
    1: { ok: true, message: 'Music synced, with warnings' },
    2: { ok: false, message: 'Sync finished with errors' },
    3: { ok: false, message: 'Sync was aborted' },
};

export function runSync(config: SyncConfig): Promise<SyncResult> {
    return new Promise((resolve) => {
        console.log(`Syncing music: ${config.program} ${config.batch}`);
        const child = spawn(config.program, [config.batch], { stdio: 'ignore' });
        child.on('error', (error) => {
            console.error('Could not start FreeFileSync:', error);
            resolve({ ok: false, message: `Could not start FreeFileSync (${config.program})` });
        });
        child.on('exit', (code) => {
            console.log(`FreeFileSync exited with code ${code}`);
            resolve(RESULTS[code ?? -1] || { ok: false, message: `FreeFileSync exited with code ${code}` });
        });
    });
}
