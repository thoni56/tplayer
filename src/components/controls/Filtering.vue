<template>
    <v-container fluid class="pb-0">
        <v-layout>
            <v-flex
                shrink
                style="font-size: 3vh; padding-right: 3vh"
                class="col-3 pl-0 pr-0 pb-0 pt-0 text-left"
            >
                <v-btn
                    :color="newMusicAvailable ? 'green' : 'primary'"
                    @click="initiateDiscoveringFiles()"
                >
                    <v-tooltip v-if="newMusicAvailable" bottom>
                        <template v-slot:activator="{ on, attrs }">
                            <span v-bind="attrs" v-on="on">New Music!</span>
                        </template>
                        <span>There is new music available, press to discover it</span>
                    </v-tooltip>
                    <span v-else>Filtered:</span>
                </v-btn>
                {{ currentCount }}({{ totalCount }})
                <v-tooltip v-if="syncAvailable" bottom>
                    <template v-slot:activator="{ on, attrs }">
                        <v-btn
                            small
                            icon
                            v-bind="attrs"
                            v-on="on"
                            :color="syncState === 'failed' ? 'red' : 'primary'"
                            :disabled="syncState === 'running'"
                            @click="syncMusic($event)"
                        >
                            <v-icon small :class="{ 'fa-spin': syncState === 'running' }">fas fa-sync-alt</v-icon>
                        </v-btn>
                    </template>
                    <span>{{ syncMessage || 'Fetch new music' }}</span>
                </v-tooltip>
            </v-flex>
            <v-layout wrap justify-start>
                <v-btn-toggle v-model="genresSelected" multiple dense>
                    <v-btn
                        v-for="genre in genres"
                        :key="genre"
                        color="primary"
                        @click="toggleGenre(genre)"
                        >{{ genre }}</v-btn
                    >
                </v-btn-toggle>
            </v-layout>
            <v-text-field
                ref="searchField"
                dense
                v-model="searchString"
                placeholder="Search"
                clearable
                clear-icon="fa-times"
                dark
                @keyup="keypress($event)"
                hide-details="auto"
                @focus="removeHotKeyListener"
                @blur="installHotKeyListener"
                @click:clear="finishSearch"
            ></v-text-field>
            <v-flex>
                <p class="float-right" style="font-size: 3vh">{{ currentTime }}</p>
            </v-flex>
        </v-layout>
        <v-layout style="margin-top: -2vh; margin-bottom: -2.5vh">
            <v-flex
                id="bpm-label"
                align-self-center
                shrink
                style="font-size: 2vh; padding-right: 0.5vw"
                >BPM:</v-flex
            >
            <v-flex align-self-center grow style="margin-top: 5vh">
                <v-range-slider
                    ref="bpmSlider"
                    strict
                    thumb-label="always"
                    show-ticks="always"
                    v-model="bpmSlider"
                    :max="maxBpm"
                    :min="minBpm"
                    @end="blurSlider"
                    @mouseup="blurSlider"
                />
            </v-flex>
            <v-flex align-self-center shrink>
                <v-btn small color="primary" @click="flipSorting()">
                    <v-icon>{{ sortIcon }}</v-icon>
                </v-btn>
            </v-flex>
        </v-layout>
        <v-layout v-if="genreRotation.length" wrap align-center justify-center class="mt-2">
            <span class="mr-2">Tunes per round:</span>
            <div
                v-for="{ genre, count } in genreRotation"
                :key="genre"
                class="genre-count d-flex align-center ma-1 pl-3"
            >
                <span class="mr-1">{{ genre }}</span>
                <v-btn
                    small
                    icon
                    :disabled="count === 1"
                    :aria-label="'Fewer ' + genre + ' tunes per round'"
                    @click="setGenreCount($event, genre, count - 1)"
                >
                    <v-icon small>fas fa-minus</v-icon>
                </v-btn>
                <strong aria-live="polite">{{ count }}</strong>
                <v-btn
                    small
                    icon
                    :aria-label="'More ' + genre + ' tunes per round'"
                    @click="setGenreCount($event, genre, count + 1)"
                >
                    <v-icon small>fas fa-plus</v-icon>
                </v-btn>
            </div>
        </v-layout>
    </v-container>
</template>

<script lang="ts">
import Vue from 'vue';
import { Component } from 'vue-property-decorator';
import { UsedGenres } from '@/genres';
import { debounce } from 'lodash';
import type { GenreShare } from '@/store/genreRotation';

@Component({})
export default class Filtering extends Vue {
    // Clean, Law of Demeter compliant store access
    get totalCount() {
        return this.$store.getters.totalTunesCount;
    }

    get currentCount() {
        return this.$store.getters.filteredTunesCount;
    }

    get sortingUp() {
        return this.$store.getters.sortingUp;
    }

    get sortIcon() {
        if (this.sortingUp) return 'fas fa-sort-amount-up';
        else return 'fas fa-sort-amount-down';
    }

    get newMusicAvailable() {
        return this.$store.getters.newMusicAvailable;
    }

    get syncAvailable() {
        return this.$store.getters.syncAvailable;
    }

    get syncState() {
        return this.$store.getters.syncState;
    }

    get syncMessage() {
        return this.$store.getters.syncMessage;
    }

    // Text searching
    public searchString = '';

    // Debounced search handler
    private searchDebounce = debounce((searchString: string) => {
        this.$store.dispatch('filtering/startSearch', searchString);
    }, 150);

    public keypress(e: any) {
        this.searchDebounce(this.searchString);
    }

    public removeHotKeyListener() {
        this.$emit('remove-hotkey-listener');
    }

    public installHotKeyListener() {
        this.$emit('install-hotkey-listener');
    }

    public finishSearch() {
        this.searchString = '';
        (this.$refs.searchField as HTMLInputElement).blur();
        this.$store.dispatch('filtering/clearSearch');
        this.installHotKeyListener();
    }

    // Sorting
    public flipSorting() {
        this.$store.dispatch('filtering/flipSorting');
    }

    // Clock
    private date = new Date();
    public currentTime = '';

    private tickTime = 333;
    private tick() {
        this.date = new Date();
        this.currentTime =
            ('0' + this.date.getHours()).slice(-2) +
            ':' +
            ('0' + this.date.getMinutes()).slice(-2) +
            ':' +
            ('0' + this.date.getSeconds()).slice(-2);
        setTimeout(() => {
            this.tick();
        }, this.tickTime);
    }

    public mounted() {
        setTimeout(() => {
            this.tick();
        }, this.tickTime);

        // Initialize slider values from store
        this.syncSliderWithStore();

        // Watch for BPM changes from store (e.g., from hotkeys)
        this.$watch(
            () => this.$store.getters.selectedBpm,
            () => this.syncSliderWithStore()
        );
        this.$watch(
            () => this.$store.getters.selectedBpmRange,
            () => this.syncSliderWithStore()
        );
    }

    // Sync slider values with store (for hotkey updates)
    private syncSliderWithStore() {
        const storeBpm = this.$store.getters.selectedBpm;
        const storeBpmRange = this.$store.getters.selectedBpmRange;
        this.bpmSliderValues = [storeBpm, storeBpm + storeBpmRange];
    }

    // Genres
    get genres() {
        return UsedGenres;
    }
    public genresSelected: number[] = []; // Model

    get currentGenres() {
        return this.$store.getters.selectedGenres;
    }

    public async toggleGenre(genre: string) {
        await this.$store.dispatch('filtering/toggleGenre', genre);
    }

    get genreRotation(): GenreShare[] {
        return this.$store.getters.genreRotation;
    }

    public setGenreCount(event: Event, genre: string, count: number) {
        (event.currentTarget as HTMLElement).blur();
        this.$store.commit('player/SET_GENRE_COUNT', { genre, count });
    }

    // Tempo bpm & range
    get minBpm() {
        try {
            const bpmRange = this.$store.getters['tunes/bpmRange'];
            return bpmRange.min || 0;
        } catch (error) {
            console.error('Error calculating minBpm:', error);
            return 0;
        }
    }

    get maxBpm() {
        try {
            const bpmRange = this.$store.getters['tunes/bpmRange'];
            return bpmRange.max || 1000;
        } catch (error) {
            console.error('Error calculating maxBpm:', error);
            return 1000;
        }
    }

    // Slider model
    public bpmSliderValues: number[] = [120, 128];

    get bpmSlider() {
        return this.bpmSliderValues;
    }

    set bpmSlider(val) {
        if (val[0] != this.bpmSliderValues[0]) {
            val[1] += val[0] - this.bpmSliderValues[0];
            this.bpmSliderValues = val;
        } else {
            this.bpmSliderValues[1] = val[1];
        }
        this.bpmRange = this.bpmSliderValues;
    }

    get bpmRange() {
        return [
            this.$store.getters.selectedBpm,
            this.$store.getters.selectedBpm + this.$store.getters.selectedBpmRange,
        ];
    }

    // Debounce BPM changes. Lower bound and range are always sent together so
    // that a change to one can never be swallowed by a change to the other.
    // Afterwards the slider is re-synced so it always shows what the filter uses.
    commitChange = debounce(async (lower: number, upper: number) => {
        await this.$store.dispatch('filtering/changeBpmAndRange', {
            bpm: lower,
            range: upper - lower,
        });
        this.syncSliderWithStore();
    }, 200);

    set bpmRange(val) {
        this.commitChange(val[0], val[1]);
    }

    // Handle FASTER event from user
    public changeBpm(n: number) {
        this.$set(this.bpmSliderValues, 0, this.bpmSliderValues[0] + n);
        this.$set(this.bpmSliderValues, 1, this.bpmSliderValues[1] + n);
        this.commitChange(this.bpmSliderValues[0], this.bpmSliderValues[1]);
    }

    // Discover tunes over IPC
    public initiateDiscoveringFiles() {
        window.api.send('discover-tunes');
    }

    // Fetch new music with FreeFileSync and rescan, see musicSync.ts.
    // Blur the button, or the space hotkey would also press it.
    public syncMusic(event: Event) {
        (event.currentTarget as HTMLElement).blur();
        window.api.send('sync-music');
    }

    // Blur slider after user interaction to prevent PageUp/PageDown from affecting it
    public blurSlider() {
        const slider = this.$refs.bpmSlider as any;
        if (slider && slider.$el) {
            // Blur all focusable elements within the slider
            const focusable = slider.$el.querySelectorAll('input, button, [tabindex]');
            focusable.forEach((el: HTMLElement) => el.blur());
            // Also blur the slider element itself
            (slider.$el as HTMLElement).blur();
        }
    }
}
</script>
<style>
.v-slider--horizontal .v-slider__track-container {
    height: 1.2vh;
}

#bpm-label {
    margin-top: 2.5vh;
}

.genre-count {
    background: rgba(255, 255, 255, 0.1);
    border-radius: 16px;
}

.genre-count strong {
    min-width: 1.5em;
    text-align: center;
}
</style>
