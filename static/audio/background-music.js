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

const MOVEMENT_START_BUFFER_MS = 1500;
const MOVEMENT_STOP_BUFFER_MS = 4000;
const FADE_DURATION_MS = 1800;

export function createBackgroundMusic({
  audioFactory = () => new Audio(),
  random = Math.random,
  onError = (error, track) => console.error(`Unable to play background music: ${track}`, error)
} = {}) {
  const decks = [createDeck(), createDeck()];
  let playbackUnlocked = false;
  let movingSince = null;
  let lastMovingAt = null;
  let ambientArmed = false;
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

  function update(timeMs, { inCloseApproach = false, speedPercent = 0 } = {}) {
    lastUpdateTime = timeMs;
    advanceTransition(timeMs);

    const isMoving = Number.isFinite(speedPercent) && speedPercent > 0;
    if (isMoving) {
      if (movingSince === null) movingSince = timeMs;
      lastMovingAt = timeMs;
      if (timeMs - movingSince >= MOVEMENT_START_BUFFER_MS) ambientArmed = true;
    } else {
      movingSince = null;
      if (ambientArmed && lastMovingAt !== null
        && timeMs - lastMovingAt >= MOVEMENT_STOP_BUFFER_MS) {
        ambientArmed = false;
      }
    }

    const category = inCloseApproach
      ? "closeApproach"
      : ambientArmed && (isMoving || (lastMovingAt !== null
        && timeMs - lastMovingAt < MOVEMENT_STOP_BUFFER_MS))
        ? "ambient"
        : null;
    if (category !== activeCategory) {
      activeCategory = category;
      const track = category ? chooseTrack(category) : null;
      requestTrack(track, timeMs);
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
    if (track === null) {
      beginFadeToSilence(timeMs);
      return;
    }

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
      toStart: decks[targetIndex].gain,
      toSilence: false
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

  function beginFadeToSilence(timeMs) {
    if (!decks.some((deck) => deck.gain > 0 || !deck.audio.paused)) {
      transition = null;
      decks.forEach(stopDeck);
      return;
    }
    transition = {
      startTime: timeMs,
      fromIndex: 0,
      toIndex: 1,
      fromStart: decks[0].gain,
      toStart: decks[1].gain,
      toSilence: true
    };
  }

  function advanceTransition(timeMs) {
    if (!transition) return;
    const progress = Math.min(1, Math.max(0, (timeMs - transition.startTime) / FADE_DURATION_MS));
    if (transition.toSilence) {
      decks[0].gain = transition.fromStart * (1 - progress);
      decks[1].gain = transition.toStart * (1 - progress);
    } else {
      decks[transition.fromIndex].gain = transition.fromStart * (1 - progress);
      decks[transition.toIndex].gain =
        transition.toStart + (1 - transition.toStart) * progress;
    }
    decks.forEach(setDeckVolume);

    if (progress < 1) return;
    if (transition.toSilence) {
      decks.forEach(stopDeck);
    } else {
      stopDeck(decks[transition.fromIndex]);
      decks[transition.toIndex].gain = 1;
      setDeckVolume(decks[transition.toIndex]);
    }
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
