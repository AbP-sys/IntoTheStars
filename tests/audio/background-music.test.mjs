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

test("ambient playback waits for sustained movement and has a stop grace period", async () => {
  const { player, audios } = createPlayer();
  player.update(0, { speedPercent: 0 });
  player.update(0, { speedPercent: 1 });
  player.update(1499, { speedPercent: 1 });
  assert.equal(audios.reduce((count, audio) => count + audio.playCount, 0), 0);

  player.update(1500, { speedPercent: 1 });
  await Promise.resolve();
  assert.equal(audios.reduce((count, audio) => count + audio.playCount, 0), 1);
  player.update(3300, { speedPercent: 1 });
  assert.equal(audios.find((audio) => !audio.paused).volume, 1);

  player.update(3301, { speedPercent: 0 });
  player.update(7299, { speedPercent: 0 });
  assert.equal(audios.some((audio) => !audio.paused), true);
  player.update(7300, { speedPercent: 0 });
  assert.equal(audios.some((audio) => !audio.paused), true);
  player.update(9100, { speedPercent: 0 });
  assert.equal(audios.some((audio) => !audio.paused), false);
});

test("close approach starts a tagged track immediately and fades into the ambient category", async () => {
  const { player, audios } = createPlayer();
  player.update(0, { inCloseApproach: true });
  await Promise.resolve();
  const closeTrack = audios.find((audio) => !audio.paused);
  assert.match(closeTrack.src, /close-approach\.mp3$/);
  player.update(1800, { inCloseApproach: true });
  assert.equal(closeTrack.volume, 1);

  player.update(1800, { inCloseApproach: true, speedPercent: 1 });
  player.update(3300, { inCloseApproach: true, speedPercent: 1 });
  player.update(3301, { speedPercent: 1 });
  await Promise.resolve();
  const ambientTrack = audios.find((audio) => !audio.paused && audio !== closeTrack);
  assert.match(ambientTrack.src, /ambient\.mp3$/);

  player.update(4201, { speedPercent: 1 });
  assert.ok(closeTrack.volume > 0 && closeTrack.volume < 1);
  assert.ok(ambientTrack.volume > 0 && ambientTrack.volume < 1);
  player.update(5101, { speedPercent: 1 });
  assert.equal(closeTrack.paused, true);
  assert.equal(ambientTrack.volume, 1);
});
