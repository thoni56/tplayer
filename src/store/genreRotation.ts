import type { TuneInfo } from '@/models/TuneInfo'

export interface GenreShare {
  genre: string
  count: number
}

// Remember which slot a tune filled, even if it has several genre tags.
export interface GenreTurn {
  file: string
  genre: string
  played: number
}

export function pickGenreTune(
  tunes: TuneInfo[],
  rotation: GenreShare[],
  currentFile: string,
  lastTurn: GenreTurn | null
): { tune: TuneInfo, turn: GenreTurn } | null {
  if (!rotation.length || !tunes.length) return null
  const current = tunes.find(tune => tune.file === currentFile)
  const previous = current && lastTurn?.file === current.file && current.genre?.includes(lastTurn.genre)
    ? lastTurn
    : null

  // A tune picked by hand (or already playing when Shuffle was enabled)
  // counts as the first tune of its first matching genre. If it no longer
  // passes the filters, start with the first genre selected.
  let index = rotation.findIndex(slot => slot.genre === previous?.genre)
  let played = previous?.played ?? 1
  if (index === -1) {
    index = rotation.findIndex(slot => current?.genre?.includes(slot.genre))
    played = 1
  }
  if (index === -1 || played >= rotation[index].count) {
    index = (index + 1) % rotation.length
    played = 0
  }

  // Skip only empty genres. Dropping the current file before choosing
  // a genre could silently turn a 2:1 mix into 1:1.
  for (let skipped = 0; skipped < rotation.length; skipped++) {
    const { genre } = rotation[(index + skipped) % rotation.length]
    const matches = tunes.filter(tune => tune.genre?.includes(genre))
    if (matches.length) {
      const others = matches.filter(tune => tune.file !== currentFile)
      const pool = others.length ? others : matches
      const tune = pool[Math.floor(Math.random() * pool.length)]
      return { tune, turn: { file: tune.file, genre, played: played + 1 } }
    }
    played = 0
  }
  return null
}
