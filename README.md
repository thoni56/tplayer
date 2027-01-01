# tplayer

A music player specifically designed for (Swedish) dance classes. It supports

- easy selection of genre(s), bpm and bpm-range
- loading of all tunes in a specified directory tree
- easy switching between play modes
  - in order
  - shuffle, rotating between genres or BPM ranges

This is an evolving project, but can now load tunes from a selected directory,
do fairly advanced filtering and play tunes. It also automatically fades in and
out for smooth listening.

## Usage

1. Tunes from your last visited directory are cached and will be autoloaded on start up.
1. Optionally press "Filtering" to select another directory to load tunes from, recursively. This will scan all music files in the tree to get images, genres, bpm etc.
1. Your files should be properly tagged with title, artist, album, album art, bpm and genre for `tplayer` to shine. NOTE: some audio files have wonky tagging, use Mp3Tag or some similar to fix it.
1. Press the genre button(s) and/ adjust bpm and bpm range for filtering
1. Select how much of a tune to play (all or some part), will automatically advance to next tune.
1. Optionally press Shuffle to rotate between selected genres. With one or no genre selected, Shuffle rotates between tempo ranges instead.
1. Press Play!

With two or more genres selected, Shuffle plays one tune from each in selection
order. Use **Tunes per round** to change the mix: set Bugg to 2 and Boogie to 1
for two Bugg tunes, then one Boogie, and repeat. A tune you pick by hand counts
towards the first matching genre.

Shuffle picks randomly within each genre, respecting the BPM and search filters.
It skips empty genres and avoids immediate repeats unless a genre has just one
matching tune. A tune tagged with several genres can play for any of them but
counts only once per play.

Hotkeys:

- `n`, `right arrow` - next tune
- `p`, `left arrow` - previous tune
- `space`, `enter` - toggle play/pause
- `f`, `page up` - faster tempo
- `s`, `page down` - slower tempo

You can also hook up a remote control to access those functions.

## Release Notes

See [Releases](https://github.com/thoni56/tplayer/releases).

## Building

To use it you need Node with Electron and Vue. Start it with 'npm run electron:serve'.

To debug it in Visual Studio Code the launch configurations should work, try "Electron: All"

## License

MIT, see [LICENSE](LICENSE).
