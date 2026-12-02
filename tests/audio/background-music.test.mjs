import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../../static/audio/background-music.js", import.meta.url), "utf8");
const { createBackgroundMusic } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);

class FakeAudio {
  src = "";
  volume = 0;
  loop = false;
  paused = true;
  listeners = new Map();
  playCount = 0;

  addEventListener(type, callback) {
    this.listeners.set(type, callback);
  }

  load() {}

  play() {
    this.paused = false;
    this.playCount += 1;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  removeAttribute(name) {
    if (name === "src") this.src = "";
  }
}

function createPlayer(random = () => 0) {
  const audios = [];
  const player = createBackgroundMusic({
    audioFactory: () => {
      const audio = new FakeAudio();
      audios.push(audio);
      return audio;
    },
    random
  });
  player.unlock();
  return { player, audios };
}

test("ambient playback starts and continues regardless of ship movement", async () => {
  const { player, audios } = createPlayer();
  player.update(0, { speedPercent: 0 });
  await Promise.resolve();
  const ambientTrack = audios.find((audio) => !audio.paused);
  assert.match(ambientTrack.src, /ambient\.mp3$/);

  player.update(1800, { speedPercent: 0 });
  assert.equal(audios.find((audio) => !audio.paused).volume, 1);
  player.update(6000, { speedPercent: 70 });
  assert.equal(ambientTrack.paused, false);
  assert.equal(audios.reduce((count, audio) => count + audio.playCount, 0), 1);
});

test("close approach overrides ambient, then fades back to ambient", async () => {
  const { player, audios } = createPlayer();
  player.update(0);
  await Promise.resolve();
  const ambientTrack = audios.find((audio) => !audio.paused);
  assert.match(ambientTrack.src, /ambient\.mp3$/);

  player.update(1800);
  assert.equal(ambientTrack.volume, 1);
  player.update(1801, { inCloseApproach: true });
  await Promise.resolve();
  const closeTrack = audios.find((audio) => !audio.paused && audio !== ambientTrack);
  assert.match(closeTrack.src, /close-approach\.mp3$/);

  player.update(2701, { inCloseApproach: true });
  assert.ok(ambientTrack.volume > 0 && ambientTrack.volume < 1);
  assert.ok(closeTrack.volume > 0 && closeTrack.volume < 1);
  player.update(3601, { inCloseApproach: true });
  assert.equal(ambientTrack.paused, true);
  assert.equal(closeTrack.volume, 1);

  player.update(3602);
  await Promise.resolve();
  const resumedAmbientTrack = audios.find((audio) => !audio.paused && audio !== closeTrack);
  assert.match(resumedAmbientTrack.src, /ambient\.mp3$/);
  player.update(4502);
  assert.ok(closeTrack.volume > 0 && closeTrack.volume < 1);
  assert.ok(resumedAmbientTrack.volume > 0 && resumedAmbientTrack.volume < 1);
  player.update(5402);
  assert.equal(closeTrack.paused, true);
  assert.equal(resumedAmbientTrack.volume, 1);
});

test("close approach starts a tagged track when entered before playback is unlocked", async () => {
  const audios = [];
  const player = createBackgroundMusic({
    audioFactory: () => {
      const audio = new FakeAudio();
      audios.push(audio);
      return audio;
    },
    random: () => 0
  });
  player.update(0, { inCloseApproach: true });
  assert.equal(audios.reduce((count, audio) => count + audio.playCount, 0), 0);
  player.unlock();
  await Promise.resolve();
  const closeTrack = audios.find((audio) => !audio.paused);
  assert.match(closeTrack.src, /close-approach\.mp3$/);
});
