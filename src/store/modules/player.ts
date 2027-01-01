import { Module } from 'vuex'
import { TuneInfo } from '@/models/TuneInfo'
import { GenreShare, GenreTurn, pickGenreTune } from '../genreRotation'

// Define the player module state interface
export interface PlayerState {
  // Playback state
  playing: boolean
  timePlayed: number
  timeTotal: number

  // Audio source
  currentAudioSrc: string

  // Playback settings
  shuffle: boolean
  playTimeout: number
  playTimeoutInhibited: boolean

  // Shuffle settings
  currentShufflePartition: number
  shufflePartitionCount: number
  genreCounts: Record<string, number>
  genreTurn: GenreTurn | null

  // Fade settings
  fadeStep: number
  fadeTime: number
}

// Global audio instance managed by this module
let audioInstance: HTMLAudioElement | null = null
let timeUpdateInterval: number | null = null
let timeoutCheckInterval: number | null = null

// Tune changes: at most one runs; rapid presses replace the pending one
let currentMoveOperation: AbortController | null = null
let pendingMoveTune: TuneInfo | null = null
let waitingForFilters: Promise<void> | null = null

// True while a tune change needs silence, whatever the user asked for
let switchingTune = false

// The single running volume loop, if any (see driveVolume)
let volumeDriver: Promise<void> | null = null

// File whose full-size cover is currently being read, to avoid duplicate reads
let coverRequestFile: string | null = null

// Helper functions
function sleep(millis: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, millis))
}

// `state.playing` is what the user last asked for, and what the play/pause
// button shows. This moves the audio towards it, fading in or out. There is
// only ever one loop, and it re-reads the target on every step, so pressing
// play/pause mid-fade turns the fade around instead of starting a competing
// one. Resolves once the audio has settled at full volume or is paused.
function driveVolume(state: PlayerState): Promise<void> {
  if (!volumeDriver) {
    volumeDriver = runVolumeDriver(state)
  }
  return volumeDriver
}

async function runVolumeDriver(state: PlayerState): Promise<void> {
  // Yield first, so volumeDriver is assigned before this can finish
  await Promise.resolve()
  try {
    for (;;) {
      const audio = audioInstance
      if (!audio) return
      if (state.playing && !switchingTune) {
        if (!audio.src) return
        if (audio.paused) {
          await audio.play()
          continue // the target may have changed while play() was pending
        }
        if (audio.volume >= 1 - state.fadeStep) {
          audio.volume = 1
          return
        }
        audio.volume = Math.min(1, audio.volume + state.fadeStep)
      } else {
        if (audio.paused || audio.volume <= state.fadeStep) {
          audio.pause()
          audio.volume = 0
          return
        }
        audio.volume = Math.max(0, audio.volume - state.fadeStep)
      }
      await sleep(state.fadeTime)
    }
  } catch (error) {
    // AbortError: play() was interrupted by a new source being loaded
    if ((error as Error).name !== 'AbortError') {
      console.error('Playback failed:', error)
    }
  } finally {
    volumeDriver = null
  }
}

export const playerModule: Module<PlayerState, any> = {
  namespaced: true,

  state: (): PlayerState => ({
    playing: false,
    timePlayed: 0,
    timeTotal: 0,

    currentAudioSrc: '',

    shuffle: false,
    playTimeout: 0,
    playTimeoutInhibited: false,

    currentShufflePartition: 0,
    shufflePartitionCount: 4,
    genreCounts: {},
    genreTurn: null,

    fadeStep: 0.1,
    fadeTime: 100
  }),

  getters: {
    // Playback status
    isPlaying: (state): boolean => state.playing,

    // Progress percentage for progress bar
    playbackProgress: (state): number => {
      const effectiveTotal = state.playTimeout > 0 ? state.playTimeout : state.timeTotal
      return effectiveTotal > 0 ? (state.timePlayed / effectiveTotal) * 100 : 0
    },

    // Timeout status
    shouldTimeout: (state): boolean => {
      return !state.playTimeoutInhibited &&
             state.playTimeout > 0 &&
             state.timePlayed >= state.playTimeout
    },

    // Shuffle status
    isShuffling: (state): boolean => state.shuffle,

    genreRotation: (state, getters, rootState): GenreShare[] => {
      const genres: string[] = rootState.filtering.selectedGenres
      if (!state.shuffle || genres.length < 2) return []
      return genres.map(genre => ({ genre, count: state.genreCounts[genre] || 1 }))
    },

    // Playback times for display
    currentTime: (state): number => state.timePlayed,
    totalTime: (state): number => state.playTimeout > 0 ? state.playTimeout : state.timeTotal,
    tuneDuration: (state): number => state.timeTotal,
    remainingTime: (state): number => {
      const effectiveTotal = state.playTimeout > 0 ? state.playTimeout : state.timeTotal
      return effectiveTotal - state.timePlayed
    }
  },

  mutations: {
    SET_PLAYING(state, playing: boolean) {
      state.playing = playing
    },

    SET_TIME_PLAYED(state, time: number) {
      state.timePlayed = Math.max(0, time)
    },

    SET_TIME_TOTAL(state, time: number) {
      state.timeTotal = Math.max(0, time)
    },

    SET_AUDIO_SRC(state, src: string) {
      state.currentAudioSrc = src
    },

    SET_SHUFFLE(state, shuffle: boolean) {
      state.shuffle = shuffle
      state.genreTurn = null
    },

    SET_GENRE_COUNT(state, { genre, count }: GenreShare) {
      if (Number.isSafeInteger(count) && count > 0) {
        state.genreCounts = { ...state.genreCounts, [genre]: count }
      }
    },

    SET_GENRE_TURN(state, turn: GenreTurn | null) {
      state.genreTurn = turn
    },

    SET_PLAY_TIMEOUT(state, seconds: number) {
      state.playTimeout = Math.max(0, seconds)
    },

    SET_TIMEOUT_INHIBITED(state, inhibited: boolean) {
      state.playTimeoutInhibited = inhibited
    },

    INCREMENT_SHUFFLE_PARTITION(state) {
      state.currentShufflePartition =
        (state.currentShufflePartition + 1) % state.shufflePartitionCount
    },

    RESET_PLAYBACK_STATE(state) {
      state.timePlayed = 0
      state.playTimeoutInhibited = false
    }
  },

  actions: {
    // Initialize audio and intervals
    async initialize({ commit, dispatch }) {
      if (!audioInstance) {
        audioInstance = new Audio()
        // Start silent, so that the first play fades in like any other
        audioInstance.volume = 0

        // Set up audio event listeners
        audioInstance.addEventListener('playing', () => {
          commit('SET_TIME_TOTAL', audioInstance!.duration)
        })

        audioInstance.addEventListener('ended', async () => {
          await dispatch('autoAdvance')
        })

        audioInstance.addEventListener('loadstart', () => {
          // Don't touch `playing`: it is the user's intent, which survives tune changes
          commit('RESET_PLAYBACK_STATE')
        })
      }

      // Start time tracking
      if (!timeUpdateInterval) {
        timeUpdateInterval = window.setInterval(() => {
          if (audioInstance) {
            commit('SET_TIME_PLAYED', audioInstance.currentTime)
          }
        }, 100)
      }

      // Start timeout checking
      if (!timeoutCheckInterval) {
        timeoutCheckInterval = window.setInterval(() => {
          dispatch('checkTimeout')
        }, 400)
      }
    },

    // Cleanup when component is destroyed
    async cleanup() {
      if (timeUpdateInterval) {
        clearInterval(timeUpdateInterval)
        timeUpdateInterval = null
      }

      if (timeoutCheckInterval) {
        clearInterval(timeoutCheckInterval)
        timeoutCheckInterval = null
      }
    },

    // Load audio source for selected tune
    async loadSelectedTune({ commit, dispatch, rootState }) {
      const selectedTune = rootState.tunes.selectedTune
      if (!selectedTune || !selectedTune.file) {
        return
      }

      await dispatch('initialize')

      // Start loading the full-size cover right away, in parallel with the audio
      dispatch('loadCoverForCurrentTune')

      try {
        // Use the IPC to convert file to URI (as in original code)
        const uri = await window.api.sendSync('convertSongToUri', selectedTune.file)

        if (audioInstance) {
          audioInstance.src = uri
          audioInstance.load()
          commit('SET_AUDIO_SRC', uri)
        }
      } catch (error) {
        console.error('Failed to load audio:', error)
      }
    },

    // Load cover for currently playing tune
    async loadCoverForCurrentTune({ rootState, commit }) {
      const selectedTune = rootState.tunes.selectedTune
      if (!selectedTune || !selectedTune.file || rootState.tunes.displayCover) {
        return
      }
      // Both selecting and loading a tune ask for its cover; only read it once
      if (coverRequestFile === selectedTune.file) {
        return
      }
      coverRequestFile = selectedTune.file

      try {
        console.log('Loading cover for current tune:', selectedTune.file.split('\\').pop())
        const result = await window.api.sendSync('getFullCoverForTune', selectedTune.file)

        if (result && result.cover) {
          // Keep the full-size cover only while this tune is selected
          commit('tunes/SET_DISPLAY_COVER', {
            file: selectedTune.file,
            cover: result.cover
          }, { root: true })

          if (result.isReal) {
            console.log('Real cover loaded for current tune')
          } else {
            console.log('Default cover loaded for current tune')
          }
        }
      } catch (error) {
        console.error('Failed to load cover for current tune:', error)
      } finally {
        if (coverRequestFile === selectedTune.file) {
          coverRequestFile = null
        }
      }
    },

    // Play/pause toggle. Decides from the user's last request, not from the
    // audio, so a second press during a fade reverses it.
    async playOrPause({ state, dispatch }) {
      if (state.playing) {
        await dispatch('pause')
      } else {
        await dispatch('play')
      }
    },

    // Play the currently selected tune, selecting one first if there is none
    async play({ commit, dispatch, state, rootState, rootGetters }) {
      commit('SET_PLAYING', true)
      if (!rootGetters['tunes/hasTuneSelected']) {
        await dispatch('nextTune') // the tune change fades in when done
      } else if (!state.currentAudioSrc) {
        await dispatch('moveToTune', rootState.tunes.selectedTune)
      } else {
        await driveVolume(state)
      }
    },

    // Pause playback
    async pause({ commit, state }) {
      commit('SET_PLAYING', false)
      await driveVolume(state)
    },

    // Skip forward 10 seconds
    async skipForward({ state }) {
      if (audioInstance && state.playing) {
        audioInstance.currentTime = Math.min(audioInstance.currentTime + 10, audioInstance.duration - 10)
      }
    },

    // Skip backward 10 seconds
    async skipBackward({ state }) {
      if (audioInstance && state.playing) {
        audioInstance.currentTime = Math.max(0, audioInstance.currentTime - 10)
      }
    },

    // The outgoing tune can end or time out while Next is waiting for
    // filters or fading out. Only manual presses should advance again.
    async autoAdvance({ dispatch }) {
      if (!waitingForFilters && !switchingTune) await dispatch('nextTune')
    },

    // Move to next tune
    async nextTune({ dispatch }) {
      await dispatch('advanceTune', 1)
    },

    // Move to previous tune
    async previousTune({ dispatch }) {
      await dispatch('advanceTune', -1)
    },

    // Core tune advancement logic
    async advanceTune({ state, dispatch, rootGetters }, direction: number) {
      // Filtering runs in chunks. Don't pair a new genre selection with
      // the previous results if Next (or the end of a tune) comes first.
      if (rootGetters['tunes/isFiltering']) {
        waitingForFilters ??= new Promise<void>(resolve => {
          const unwatch = this.watch((_, getters) => getters['tunes/isFiltering'], () => {
            unwatch()
            waitingForFilters = null
            resolve()
          })
        })
        await waitingForFilters
      }
      const filteredTunes = rootGetters['tunes/filteredTunes']
      if (filteredTunes.length === 0) return

      if (state.shuffle) {
        await dispatch('moveToRandomTune')
      } else {
        await dispatch('moveInDirection', direction)
      }
    },

    // Move in a specific direction (next/previous)
    async moveInDirection({ dispatch, rootGetters }, direction: number) {
      const nextTune = direction > 0
        ? rootGetters['tunes/nextTune']
        : rootGetters['tunes/previousTune']

      if (nextTune) {
        await dispatch('moveToTune', nextTune)
      }
    },

    // Circulate between selected genres, or between BPM partitions for
    // a single genre or no genre selection.
    async moveToRandomTune({ state, getters, commit, dispatch, rootGetters, rootState }) {
      const filteredTunes = rootGetters['tunes/filteredTunes']
      if (filteredTunes.length === 0) return

      if (getters.genreRotation.length) {
        const next = pickGenreTune(filteredTunes, getters.genreRotation,
          rootState.tunes.selectedTune.file, state.genreTurn)
        if (next) {
          commit('SET_GENRE_TURN', next.turn)
          await dispatch('moveToTune', next.tune)
        }
        return
      }
      if (state.genreTurn) commit('SET_GENRE_TURN', null)

      // Increment shuffle partition for round-robin distribution
      commit('INCREMENT_SHUFFLE_PARTITION')

      // Get BPM range for partitioning
      const bpmTunes = filteredTunes.filter((t: TuneInfo) => t.bpm && t.bpm > 0)
      if (bpmTunes.length === 0) {
        // No BPM info, just random selection
        const randomTune = filteredTunes[Math.floor(Math.random() * filteredTunes.length)]
        await dispatch('moveToTune', randomTune)
        return
      }

      const bpmValues = bpmTunes.map((t: TuneInfo) => t.bpm!).sort((a: number, b: number) => a - b)
      const minBpm = bpmValues[0]
      const maxBpm = bpmValues[bpmValues.length - 1]
      const bpmRange = maxBpm - minBpm
      const partitionSize = Math.floor(bpmRange / state.shufflePartitionCount)

      const partitionMin = minBpm + state.currentShufflePartition * partitionSize
      const partitionMax = partitionMin + partitionSize

      // Filter tunes in this BPM partition
      const partitionTunes = filteredTunes.filter(
        (t: TuneInfo) => t.bpm && t.bpm >= partitionMin && t.bpm <= partitionMax
      )

      if (partitionTunes.length > 0) {
        const randomTune = partitionTunes[Math.floor(Math.random() * partitionTunes.length)]
        await dispatch('moveToTune', randomTune)
      } else {
        // Fallback to any random tune
        const randomTune = filteredTunes[Math.floor(Math.random() * filteredTunes.length)]
        await dispatch('moveToTune', randomTune)
      }
    },

    // Change tune: fade out, switch, and fade in again if the user wants to
    // play. Rapid presses abort the running change and only the newest tune
    // is moved to. Whether to play afterwards is read from `state.playing`
    // at the end, so play/pause pressed during a change is honoured.
    async moveToTune({ dispatch, commit, state }, tune: TuneInfo) {
      // Select at once, so the display follows the press and repeated
      // next/previous presses step from here rather than from the old tune
      await dispatch('tunes/selectTune', tune, { root: true })

      if (currentMoveOperation) {
        currentMoveOperation.abort()
        pendingMoveTune = tune
        return
      }

      const controller = new AbortController()
      currentMoveOperation = controller
      const signal = controller.signal

      try {
        switchingTune = true
        await driveVolume(state) // fades out if audible
        if (signal.aborted) return

        await dispatch('loadSelectedTune')
        if (signal.aborted) return

        commit('RESET_PLAYBACK_STATE')

        setTimeout(() => {
          const element = document.getElementById(tune.file)
          if (element) {
            element.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
          }
        }, 100)
      } catch (error: any) {
        console.error('Error in moveToTune:', error)
      } finally {
        if (currentMoveOperation === controller) {
          currentMoveOperation = null
        }

        const next = pendingMoveTune
        pendingMoveTune = null
        if (next) {
          await dispatch('moveToTune', next) // still switching, stay silent
        } else {
          switchingTune = false
          // Not awaited: a fade-in must not hold up the next tune change
          driveVolume(state)
        }
      }
    },

    // Load and play selected tune (for click events)
    async loadSelectedTuneAndPlay({ commit, dispatch, rootState }) {
      commit('SET_GENRE_TURN', null)
      commit('SET_PLAYING', true)
      await dispatch('moveToTune', rootState.tunes.selectedTune)
    },

    // Toggle shuffle mode
    async toggleShuffle({ commit, state }) {
      commit('SET_SHUFFLE', !state.shuffle)
    },

    // Set play timeout
    async setPlayTimeout({ commit }, seconds: number) {
      commit('SET_PLAY_TIMEOUT', seconds)
    },

    // Check if should timeout and advance to next tune
    async checkTimeout({ getters, dispatch, commit }) {
      if (getters.shouldTimeout) {
        commit('SET_TIMEOUT_INHIBITED', true)
        await dispatch('autoAdvance')
      }
    },

    // BPM change actions (for hotkeys)
    async changeBpmFaster({ dispatch }) {
      await dispatch('filtering/adjustBpm', 4, { root: true })
    },

    async changeBpmSlower({ dispatch }) {
      await dispatch('filtering/adjustBpm', -3, { root: true })
    }
  }
}
