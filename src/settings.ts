import { dialog } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';

// User settings in ~/.tplayerrc, a JSON file that is often edited by hand.
//
// If the file can't be read, e.g. because of a typo, settings live in memory
// for the session and nothing is written, so the user's file is left as it is
// for them to fix. Tunes still load from the metadata cache.

const SETTINGS_FILE = path.join(os.homedir(), '.tplayerrc');

// user-settings has no type declarations
// eslint-disable-next-line @typescript-eslint/no-var-requires
const file = require('user-settings').file('.tplayerrc');

let problem: string | undefined;
let inMemory: Record<string, any> = {};
try {
    file.get();
} catch (error: any) {
    problem = describe(error);
    console.error('Could not read ' + SETTINGS_FILE + ': ' + problem);
}

// Turn "... at position 146" into the line and column, and show that line
function describe(error: any): string {
    const position = /at position (\d+)/.exec(error?.message ?? '');
    if (!position) {
        return error?.message ?? String(error);
    }
    let text: string;
    try {
        text = fs.readFileSync(SETTINGS_FILE, 'utf8');
    } catch {
        return error.message;
    }
    const before = text.slice(0, Number(position[1]));
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    const lineText = text.split('\n')[line - 1].trim();
    return `${error.message.replace(/ in JSON at position.*/, '')} on line ${line}, column ${column}:\n\n${lineText}`;
}

export const settings = {
    get(key?: string): any {
        const options = problem ? inMemory : file.get();
        return key ? options[key] : options;
    },
    set(key: string, value: any): void {
        if (problem) {
            inMemory = { ...inMemory, [key]: value };
        } else {
            file.set(key, value);
        }
    },
    unset(key: string): void {
        if (!problem) {
            file.unset(key);
        }
    },
};

// Ask whether to go on without settings. Returns false if the user chose to quit.
export function confirmBrokenSettings(): boolean {
    if (!problem) {
        return true;
    }
    const choice = dialog.showMessageBoxSync({
        type: 'error',
        title: 'Tplayer',
        message: `The settings file ${SETTINGS_FILE} has an error`,
        detail:
            problem +
            '\n\nIf you continue, your music still loads from the cache, but the music folder and sync ' +
            'settings are not available, and nothing is saved to the file. Fix the file and restart Tplayer.',
        buttons: ['Quit', 'Continue without settings'],
        defaultId: 0,
        cancelId: 0,
    });
    return choice === 1;
}
