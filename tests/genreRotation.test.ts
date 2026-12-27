// npx ts-node --files -r tsconfig-paths/register -O '{"module":"commonjs"}' tests/genreRotation.test.ts
import assert from 'assert';
import Vue from 'vue';
import Vuex, { Store } from 'vuex';
import { TuneInfo } from '../src/models/TuneInfo';
import type { RootState } from '../src/store';
import { filteringModule } from '../src/store/modules/filtering';
import { hotkeysModule } from '../src/store/modules/hotkeys';
import { playerModule } from '../src/store/modules/player';
import { tunesModule } from '../src/store/modules/tunes';

Vue.use(Vuex);

function tune(file: string, bpm: number, ...genre: string[]) {
    return Object.assign(new TuneInfo(file), { title: file, bpm, genre });
}

// Exercise the real filters and playback actions, stopping before any audio or IPC.
async function setup(tunes: TuneInfo[], ...genres: string[]) {
    const store = new Store<RootState>({
        modules: {
            filtering: filteringModule,
            hotkeys: hotkeysModule,
            tunes: tunesModule,
            player: {
                ...playerModule,
                actions: {
                    ...playerModule.actions,
                    moveToTune({ commit }, tune: TuneInfo) {
                        commit('tunes/SELECT_TUNE', tune, { root: true });
                        commit('RESET_PLAYBACK_STATE');
                    },
                },
            },
        },
    });
    await store.dispatch('tunes/loadTunes', tunes);
    for (const genre of genres) await store.dispatch('filtering/toggleGenre', genre);
    return store;
}

async function testRotation() {
    const store = await setup([
        tune('a', 120, 'Bugg'), tune('b', 121, 'Bugg'), tune('c', 122, 'Bugg'),
        tune('d', 123, 'Boogie'),
    ], 'Boogie', 'Bugg');
    const { tunes, player } = store.state;

    // The first Play follows selection order, not list order or library proportions.
    await store.dispatch('player/toggleShuffle');
    await store.dispatch('player/play');
    assert.strictEqual(tunes.selectedTune.file, 'd');
    for (const genre of ['Bugg', 'Boogie', 'Bugg']) {
        await store.dispatch('player/nextTune');
        assert.deepStrictEqual(tunes.selectedTune.genre, [genre]);
    }
    const firstBugg = tunes.selectedTune.file;

    // Changing the count in mid-round applies to the next advance.
    store.commit('player/SET_GENRE_COUNT', { genre: 'Bugg', count: 2 });
    await store.dispatch('player/setPlayTimeout', 15);
    store.commit('player/SET_TIME_PLAYED', 15);
    await store.dispatch('player/checkTimeout');
    assert.deepStrictEqual(tunes.selectedTune.genre, ['Bugg']);
    assert.notStrictEqual(tunes.selectedTune.file, firstBugg);
    await store.dispatch('hotkeys/handleKeyPress', { key: 'n', preventDefault() {} });
    assert.strictEqual(tunes.selectedTune.file, 'd');

    // Starting from a hand-picked tune counts it once.
    store.commit('tunes/SELECT_TUNE', tunes.allTunes[0]);
    await store.dispatch('player/loadSelectedTuneAndPlay');
    await store.dispatch('player/nextTune');
    assert.strictEqual(player.genreTurn?.played, 2);
    await store.dispatch('player/nextTune');
    assert.strictEqual(tunes.selectedTune.file, 'd');
}

async function testFilters() {
    const store = await setup([
        tune('slow', 120, 'Bugg'), tune('lesson A', 121, 'Bugg'), tune('lesson fast', 160, 'Bugg'),
        tune('lesson B', 122, 'Boogie'), tune('lesson C', 123, 'Boogie'),
    ], 'Bugg', 'Lindy', 'Boogie');
    const { tunes, player } = store.state;
    await store.dispatch('player/toggleShuffle');
    store.commit('player/SET_GENRE_COUNT', { genre: 'Bugg', count: 2 });

    // A timeout and the outgoing tune ending during filtering advance just once.
    await store.dispatch('filtering/startSearch', 'slow');
    await store.dispatch('player/setPlayTimeout', 15);
    store.commit('player/SET_TIME_PLAYED', 15);
    const search = store.dispatch('filtering/startSearch', 'lesson');
    const timeout = store.dispatch('player/checkTimeout');
    await store.dispatch('player/autoAdvance');
    await Promise.all([search, timeout]);
    assert.strictEqual(player.genreTurn?.played, 1);
    for (let round = 0; round < 2; round++) {
        assert.strictEqual(tunes.selectedTune.file, 'lesson A');
        await store.dispatch('player/nextTune');
        assert.strictEqual(tunes.selectedTune.file, 'lesson A'); // repeat to keep 2:1
        await store.dispatch('player/nextTune');
        assert.deepStrictEqual(tunes.selectedTune.genre, ['Boogie']); // no Lindy tunes
        await store.dispatch('player/nextTune');
    }
    await store.dispatch('filtering/startSearch', 'nothing');
    const before = player.genreTurn;
    await store.dispatch('player/nextTune');
    assert.strictEqual(player.genreTurn, before);
    await store.dispatch('filtering/startSearch', 'lesson C');
    await store.dispatch('player/nextTune');
    assert.strictEqual(tunes.selectedTune.file, 'lesson C');
}

async function testSharedTune() {
    const store = await setup([
        tune('shared', 120, 'Boogie', 'Bugg'), tune('other', 120, 'Lindy'),
    ], 'Bugg', 'Boogie', 'Lindy');
    await store.dispatch('player/toggleShuffle');
    store.commit('player/SET_GENRE_COUNT', { genre: 'Boogie', count: 2 });
    for (const genre of ['Bugg', 'Boogie', 'Boogie', 'Lindy', 'Bugg']) {
        await store.dispatch('player/nextTune');
        assert.strictEqual(store.state.player.genreTurn?.genre, genre);
        assert.strictEqual(store.state.tunes.selectedTune.file, genre === 'Lindy' ? 'other' : 'shared');
    }
}

async function testOtherModes() {
    const store = await setup([
        tune('a', 120, 'Bugg'), tune('b', 121, 'Bugg'),
        tune('c', 123, 'Boogie'), tune('d', 124, 'Bugg'),
    ], 'Bugg', 'Boogie');
    const { tunes } = store.state;
    await store.dispatch('player/nextTune');
    await store.dispatch('player/nextTune');
    assert.strictEqual(tunes.selectedTune.file, 'b');
    await store.dispatch('player/previousTune');
    assert.strictEqual(tunes.selectedTune.file, 'a');

    // The first two BPM partitions contain exactly one tune each.
    await store.dispatch('filtering/toggleGenre', 'Boogie');
    await store.dispatch('player/toggleShuffle');
    await store.dispatch('player/nextTune');
    assert.strictEqual(tunes.selectedTune.file, 'b');
    await store.dispatch('filtering/toggleGenre', 'Bugg');
    await store.dispatch('player/nextTune');
    assert.strictEqual(tunes.selectedTune.file, 'c');
}

async function run() {
    await testRotation();
    await testFilters();
    await testSharedTune();
    await testOtherModes();
    console.log('Genre rotation tests passed');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
