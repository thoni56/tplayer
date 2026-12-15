# Rewrite Evaluation

Notes from evaluating a reimplementation of TPlayer in another cross-platform
stack (September 2026). **Status: deferred** — seriously considered, but not
started for lack of time. Estimated at a couple of days of work with agent
assistance.

## Why consider a rewrite

The main reason is a more stable environment than Node. The npm ecosystem
had a good point, but has entered the same DLL hell that DLLs had. For an app
in low maintenance, every time you pick it up is an uphill battle.

Picking it up in December 2026 to build for macOS shows what that means. The
app's own code had not changed; the platform had:

- npm 12 stopped running dependency install scripts unless approved, so
  Electron's binary was never downloaded
- Electron 22's installer silently stops halfway through extracting on Node 26
- `vue-cli-plugin-electron-builder` had been building with its own bundled
  electron-builder 22 from 2021, not the version in `package.json`, which
  rejected the config (fixed in 5c93e8e)
- Dependabot updates fail, and GitHub reports over a hundred known
  vulnerabilities in the dependency tree

And most of the stack is out of support:

- Vue 2 reached end of life in December 2023
- Vuetify 2 is out of support
- vue-cli is deprecated
- Electron 22 reached end of life in late 2023

Features are not the reason.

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
guarantee is still nicer than a carefully written loop, but the bugs were
never the main reason, and are no longer a reason at all. The platform is
(see above).

### Keep blocking work off the UI thread

Avalonia, like the browser, has a single UI thread. Scanning tags, loading
the metadata cache (thousands of tunes) and reading covers must run in the
background, with only the results posted to the UI. In FuncUI this falls
out of MVU: the work runs as a `Cmd` that dispatches a message when done,
and `update` stays pure and fast.

Playback needs nothing special: LibVLC gets a file path and streams from
disk on its own threads. The Electron app's data-URI problem (see below)
comes from the split between the sandboxed renderer and the main process,
and does not carry over.

## Rejected alternatives

| Stack       | Reason                                                              |
|-------------|---------------------------------------------------------------------|
| Modernised Electron | Current Electron + Vue 3 + Vite is close to a full UI rewrite anyway (Vuetify 2 → 3 is not an upgrade path), and stays on npm, so the platform churn that is the main reason would return |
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
