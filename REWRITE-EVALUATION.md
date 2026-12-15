# Rewrite Evaluation

Notes from evaluating a reimplementation of TPlayer in another cross-platform
stack (September 2026). **Status: deferred** — seriously considered, but not
started for lack of time. Estimated at a couple of days of work with agent
assistance.

## Why consider a rewrite

Maintenance, not features. Most of the current stack is out of support:

- Vue 2 reached end of life in December 2023
- Vuetify 2 is out of support
- vue-cli is deprecated (and `vue-cli-plugin-electron-builder` bundles stale
  dependencies, see commit 5c93e8e)
- Electron 22 reached end of life in late 2023, and its installer no longer
  works on current Node/npm

## Chosen stack

**F# + [Avalonia.FuncUI](https://github.com/fsprojects/Avalonia.FuncUI)**, with:

| Concern       | Library                                   |
|---------------|-------------------------------------------|
| UI framework  | Avalonia (independent, MIT licensed)      |
| UI style      | Avalonia.FuncUI (Elm-style MVU in F#)     |
| Theme         | Semi.Avalonia                             |
| Tag reading   | TagLib#                                   |
| Playback      | LibVLCSharp                               |
| Auto-update   | Velopack, from GitHub releases            |

Tooling is the `dotnet` CLI plus Rider or VS Code.

A mockup of the UI in the Semi Design style:
https://claude.ai/artifact/MQXJQ8ByUeX4sPppH148RJ

### Why F# and MVU specifically

The Vuex store is already a reducer: the mutations map one-to-one onto an F#
discriminated union of messages.

The evaluation also leaned on three long-standing player bugs in `TODO`
(player out of sync after quick presses, play needing two presses,
unexpected pauses), reading them as one race between the async fade loops
and a `playing: boolean` that cannot represent "currently fading out". A
state type such as

```fsharp
type PlayerState =
    | Stopped
    | FadingIn of Tune
    | Playing of Tune
    | FadingOut of from: Tune * next: Tune option
```

would make such races unrepresentable. Likewise the `new TuneInfo('')`
sentinel for "no selected tune" would become a `TuneInfo option`.

**Update, December 2026:** that argument turned out weaker than it looked.
All three bugs are now fixed in the existing app (a4a10d2 and 1237aaf in
2025, 03e93d0 in 2026): `playing` became the user's intent and a single
volume loop moves the audio towards it. They were reproduced and verified by
driving the packaged app over the Chrome DevTools Protocol. The type-level
guarantee is still nicer than a carefully written loop, but the bugs are no
longer a reason to rewrite. Maintenance is.

## Rejected alternatives

| Stack       | Reason                                                              |
|-------------|---------------------------------------------------------------------|
| Tauri       | Linux WebKitGTK needs GStreamer plugins for mp3/aac in `<audio>`    |
| Flutter     | Weakest audio tag-reading ecosystem                                 |
| Rust + Iced | No responsive layout queries; UI would be largely hand-built        |
| Go          | Weak tag-reading libraries                                          |

## Fixable without a rewrite

`convertSongToUri` base64-encodes the whole audio file into a data URI before
playback (`src/background.ts`, called from `src/store/modules/player.ts`, via
the `file-to-datauri` dependency). Serving the file through a custom protocol
or a `file://` URL instead would avoid the memory and latency cost. Estimated
at an afternoon in the existing Electron app.

(Two other performance problems found at the same time — covers cached as
base64 in the metadata cache, and slow loading of large libraries — have
since been fixed; see `PERFORMANCE-RESEARCH.md`.)
