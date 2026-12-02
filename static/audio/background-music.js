const TRACKS = {
  ambient: [
    "/assets/bgm/leberch-space-ambient.mp3",
    "/assets/bgm/marmixer-deep-space-journey-ambient.mp3",
    "/assets/bgm/the_mountain-deep-space-ambient.mp3",
    "/assets/bgm/universfield-deep-space-ambient.mp3"
  ],
  closeApproach: [
    "/assets/bgm/atlasaudio-space-space-music-close-approach.mp3",
    "/assets/bgm/luceris-space-close-approach.mp3",
    "/assets/bgm/sub_clair-space-close-approach.mp3"
  ]
};

const FADE_DURATION_MS = 3600;

export function createBackgroundMusic({
  audioFactory = () => new Audio(),
  random = Math.random,
  onError = (error, track) => console.error(`Unable to play background music: ${track}`, error)
} = {}) {
  const decks = [createDeck(), createDeck()];
  let playbackUnlocked = false;
  let activeCategory = null;
  let requestedTrack = null;
  let transition = null;
  let lastUpdateTime = 0;
  const lastTrackByCategory = new Map();

  function createDeck() {
    const audio = audioFactory();
    audio.preload = "none";
    audio.loop = true;
    audio.volume = 0;
    const deck = { audio, track: null, gain: 0, isPlaying: false };
    audio.addEventListener("error", () => {
      if (deck.track) onError(new Error("Audio resource failed to load"), deck.track);
    });
    return deck;
  }

  function unlock() {
    playbackUnlocked = true;
    if (requestedTrack && !decks.some((deck) => deck.track === requestedTrack)) {
      const retryTrack = requestedTrack;
      requestedTrack = null;
      requestTrack(retryTrack, lastUpdateTime);
    }
  }

  function update(timeMs, { inCloseApproach = false } = {}) {
    lastUpdateTime = timeMs;
    advanceTransition(timeMs);

    const category = inCloseApproach ? "closeApproach" : "ambient";
    if (category !== activeCategory) {
      activeCategory = category;
      requestTrack(chooseTrack(category), timeMs);
    }
    advanceTransition(timeMs);
  }

  function chooseTrack(category) {
    const tracks = TRACKS[category];
    const lastTrack = lastTrackByCategory.get(category);
    const options = tracks.length > 1 ? tracks.filter((track) => track !== lastTrack) : tracks;
    const index = Math.min(options.length - 1, Math.floor(Math.max(0, random()) * options.length));
    const track = options[index];
    lastTrackByCategory.set(category, track);
    return track;
  }

  function requestTrack(track, timeMs) {
    requestedTrack = track;
    if (!playbackUnlocked) return;

    let targetIndex = decks.findIndex((deck) => deck.track === track);
    if (targetIndex < 0) {
      targetIndex = decks[0].gain <= decks[1].gain ? 0 : 1;
      const deck = decks[targetIndex];
      stopDeck(deck);
      deck.track = track;
      deck.audio.src = track;
      deck.audio.load();
      let playResult;
      try {
        playResult = deck.audio.play();
      } catch (error) {
        handlePlaybackError(deck, track, error);
        return;
      }
      if (playResult && typeof playResult.then === "function") {
        playResult.then(() => {
          if (deck.track !== track) return;
          deck.isPlaying = true;
          if (requestedTrack === track) beginTransitionToTrack(targetIndex, lastUpdateTime);
        }).catch((error) => handlePlaybackError(deck, track, error));
        return;
      }
      deck.isPlaying = true;
    }

    if (!decks[targetIndex].isPlaying) return;
    beginTransitionToTrack(targetIndex, timeMs);
  }

  function beginTransitionToTrack(targetIndex, timeMs) {
    const fromIndex = 1 - targetIndex;
    transition = {
      startTime: timeMs,
      fromIndex,
      toIndex: targetIndex,
      fromStart: decks[fromIndex].gain,
      toStart: decks[targetIndex].gain
    };
  }

  function handlePlaybackError(deck, track, error) {
    if (deck.track !== track) return;
    onError(error, track);
    deck.audio.pause();
    deck.track = null;
    deck.gain = 0;
    deck.isPlaying = false;
    setDeckVolume(deck);
  }

  function advanceTransition(timeMs) {
    if (!transition) return;
    const progress = Math.min(1, Math.max(0, (timeMs - transition.startTime) / FADE_DURATION_MS));
    decks[transition.fromIndex].gain = transition.fromStart * (1 - progress);
    decks[transition.toIndex].gain =
      transition.toStart + (1 - transition.toStart) * progress;
    decks.forEach(setDeckVolume);

    if (progress < 1) return;
    stopDeck(decks[transition.fromIndex]);
    decks[transition.toIndex].gain = 1;
    setDeckVolume(decks[transition.toIndex]);
    transition = null;
  }

  function stopDeck(deck) {
    deck.audio.pause();
    deck.audio.removeAttribute("src");
    deck.audio.load();
    deck.track = null;
    deck.gain = 0;
    deck.isPlaying = false;
    setDeckVolume(deck);
  }

  function setDeckVolume(deck) {
    deck.audio.volume = Math.min(1, Math.max(0, deck.gain));
  }

  return { unlock, update };
}
