// Independent call buffers share an absolute 48 kHz source timeline. Advancing
// that timeline even through silence/mute prevents queueing one talker after
// another or replaying old speech when a call is unmuted.
const FRAMES_PER_MS = 48;
// Phase I delivers 180 ms at once, plus up to one 27 ms USB block.
// Phase II and DMR bursts have different cadences. Use the capture clock
// for all, leaving at least 110 ms for delivery jitter on normal LDUs.
const PLAYOUT_DELAY = 320 * FRAMES_PER_MS;
const REFILL = 60 * FRAMES_PER_MS;
const MAX_CAPTURE_LAG = 500 * FRAMES_PER_MS;
class CallMixer {
  constructor(rate, report) {
    this.rate = rate;
    this.report = report;
    this.clock = 0;
    this.capacity = 48000;
    this.streams = new Map();
    this.mix = {muted: [], solo: null, gains: {}, pans: {}};
    this.enabled = null;
    this.dmr = {
      mix: this.mix,
      defaultListen: true,
      listen: {},
      privateCalls: true
    };
    this.reset();
  }
  reset() {
    this.streams.clear();
    this.epoch = null;
    this.latestEnd = 0;
    this.latestCapture = -1;
    this.limiter = 1;
  }
  position() {
    return this.epoch
      ? this.epoch.source +
          ((this.clock - this.epoch.output) * 48000) / this.rate
      : 0;
  }
  issue(kind, data, frames) {
    if (data.dmrSlot !== undefined) {
      return;
    }
    this.report({
      type: "p25-timing",
      kind,
      talkgroup: data.talkgroup,
      time: data.captureFrame / 48000,
      milliseconds: Math.round(frames / FRAMES_PER_MS)
    });
  }
  push(data) {
    const {id, talkgroup, startFrame: start, captureFrame, samples} = data;
    const frames = samples.length / 2;
    const end = start + frames;
    if (
      !Number.isInteger(start) ||
      start < 0 ||
      !Number.isInteger(captureFrame) ||
      captureFrame < this.latestCapture ||
      !Number.isInteger(frames) ||
      frames < 1 ||
      frames > this.capacity
    ) {
      return;
    }
    const read = this.position();
    const lag = captureFrame - read;
    // The SDR and sound card have independent clocks. After silence, do
    // not carry their accumulated drift into the next transmission.
    const idle =
      !this.epoch ||
      (read >= this.latestEnd &&
        captureFrame - this.latestCapture > 500 * FRAMES_PER_MS &&
        !this.streams.has(id));
    if (idle || lag > MAX_CAPTURE_LAG) {
      if (!idle) {
        this.issue("backlog", data, lag - PLAYOUT_DELAY);
      }
      this.reset();
      this.epoch = {source: captureFrame - PLAYOUT_DELAY, output: this.clock};
    } else if (start < read && end > (this.streams.get(id)?.end ?? 0)) {
      this.issue("late", data, read - start);
      // A sustained delay can put every subsequent LDU in the past.
      // Refill once, keeping all talkers aligned. Retire consumed frames
      // first so overlapping calls never replay part of the last packet.
      if (lag < PLAYOUT_DELAY) {
        for (const s of this.streams.values()) {
          s.start = Math.max(s.start, Math.min(s.end, Math.ceil(read)));
        }
        this.epoch = {
          source: Math.max(captureFrame - PLAYOUT_DELAY, start - REFILL),
          output: this.clock
        };
      }
    }
    this.latestCapture = captureFrame;
    if (end <= this.position()) {
      return;
    } // Late data must not replay in the future.
    this.latestEnd = Math.max(this.latestEnd, end);
    let stream = this.streams.get(id);
    if (!stream) {
      if (this.streams.size >= 16) {
        this.streams.delete(this.streams.keys().next().value);
      }
      stream = {
        talkgroup,
        dmrSlot: data.dmrSlot,
        group: data.group,
        start,
        end: start,
        buffer: new Float32Array(this.capacity * 2),
        left: 0,
        right: 0
      };
      this.streams.set(id, stream);
    }
    if (start - stream.end > FRAMES_PER_MS) {
      this.issue("gap", data, start - stream.end);
    }
    if (data.concealedFrames > 0) {
      this.issue(
        "concealment",
        data,
        data.concealedFrames * 20 * FRAMES_PER_MS
      );
    }
    // Clear missing RF intervals, including a lost LDU, rather than closing the gap.
    /* oxlint-disable security/detect-object-injection -- Stereo frame offsets wrap modulo the ring capacity. */
    for (let n = Math.max(stream.end, start - this.capacity); n < start; n++) {
      const at = (n % this.capacity) * 2;
      stream.buffer[at] = stream.buffer[at + 1] = 0;
    }
    for (let n = 0; n < frames; n++) {
      const at = ((start + n) % this.capacity) * 2;
      stream.buffer[at] = Number.isFinite(samples[n * 2]) ? samples[n * 2] : 0;
      stream.buffer[at + 1] = Number.isFinite(samples[n * 2 + 1])
        ? samples[n * 2 + 1]
        : 0;
    }
    /* oxlint-enable security/detect-object-injection */
    stream.end = Math.max(stream.end, end);
    stream.start = Math.max(stream.start, stream.end - this.capacity);
  }
  render(left, right) {
    if (!this.streams.size) {
      this.clock += left.length;
      return;
    }
    const step = 48000 / this.rate;
    const read = this.position();
    const smooth = 1 - Math.exp(-1 / (this.rate * 0.008));
    const release = 1 - Math.exp(-1 / (this.rate * 0.15));
    for (const [id, s] of this.streams) {
      if (read > s.end + 48000) {
        this.streams.delete(id);
      }
      const dmr = s.dmrSlot !== undefined;
      const mix = dmr ? this.dmr.mix : this.mix;
      const key = dmr ? s.dmrSlot : s.talkgroup;
      // A DMR address is 24 bits. Never index the P25 policy bitmap with it.
      let enabled;
      if (dmr) {
        if (s.group) {
          enabled = this.dmr.listen[s.talkgroup] ?? this.dmr.defaultListen;
        } else {
          enabled = this.dmr.privateCalls;
        }
      } else {
        enabled = !this.enabled || this.enabled[s.talkgroup];
      }
      const audible =
        enabled &&
        !mix.muted.includes(key) &&
        (mix.solo === null || mix.solo === key);
      const {[key]: volume = 1} = mix.gains;
      const {[key]: balance = 0} = mix.pans;
      const gain = audible ? Math.max(0, Math.min(1, volume)) : 0;
      const pan = Math.max(-1, Math.min(1, balance));
      s.targetLeft = gain * Math.min(1, 1 - pan);
      s.targetRight = gain * Math.min(1, 1 + pan);
    }
    /* oxlint-disable security/detect-object-injection -- The audio callback indexes PCM by frame and interpolates adjacent ring samples. */
    for (let n = 0; n < left.length; n++) {
      const time = read + n * step;
      const frame = Math.floor(time);
      const fraction = time - frame;
      let l = 0;
      let r = 0;
      for (const s of this.streams.values()) {
        s.left += (s.targetLeft - s.left) * smooth;
        s.right += (s.targetRight - s.right) * smooth;
        if (!this.epoch || time < s.start || frame >= s.end) {
          continue;
        }
        const a = (frame % this.capacity) * 2;
        const b = ((frame + 1) % this.capacity) * 2;
        const nextLeft = frame + 1 < s.end ? s.buffer[b] : 0;
        const nextRight = frame + 1 < s.end ? s.buffer[b + 1] : 0;
        l += (s.buffer[a] + (nextLeft - s.buffer[a]) * fraction) * s.left;
        r +=
          (s.buffer[a + 1] + (nextRight - s.buffer[a + 1]) * fraction) *
          s.right;
      }
      const target = Math.min(
        1,
        0.95 / Math.max(Math.abs(l), Math.abs(r), 1e-12)
      );
      this.limiter =
        target < this.limiter
          ? target
          : this.limiter + (target - this.limiter) * release;
      left[n] += l * this.limiter;
      right[n] += r * this.limiter;
    }
    /* oxlint-enable security/detect-object-injection */
    this.clock += left.length;
  }
}

// Interleaved 48 kHz L/R PCM -> hardware sample rate. Indices/counts are frames.
// A short prebuffer prevents block-arrival jitter from becoming audible gaps.
class SpectrumAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.mixer = new CallMixer(sampleRate, (issue) =>
      this.port.postMessage(issue)
    );
    this.capacity = 48000;
    this.buffer = new Float32Array(this.capacity * 2);
    this.read = 0;
    this.write = 0;
    this.count = 0;
    this.phase = 0;
    this.playing = false;
    this.port.onmessage = ({data}) => {
      if (data === "clear") {
        this.mixer.reset();
        this.read = this.write = this.count = this.phase = 0;
        this.playing = false;
        return;
      }
      if (data.type === "dmr-controls") {
        this.mixer.dmr = data.controls;
        return;
      }
      if (data.type === "p25-audio" || data.type === "dmr-audio") {
        this.mixer.push(data);
        return;
      }
      if (data.type === "p25-mix") {
        this.mixer.mix = data.mix;
        return;
      }
      if (data.type === "p25-policy") {
        this.mixer.enabled = data.enabled;
        return;
      }
      // Trim excessive latency after a suspended/backgrounded tab.
      if (this.count + data.length / 2 > 12000) {
        this.read = this.write = this.count = this.phase = 0;
        this.playing = false;
      }
      for (let i = 0; i + 1 < data.length; i += 2) {
        // oxlint-disable-next-line security/detect-object-injection -- Even offsets in the interleaved PCM block.
        this.buffer[this.write * 2] = data[i];
        this.buffer[this.write * 2 + 1] = data[i + 1];
        this.write = (this.write + 1) % this.capacity;
        this.count++;
      }
      if (this.count >= 2880) {
        this.playing = true;
      }
    };
  }
  process(_inputs, outputs) {
    const left = outputs[0][0];
    const right = outputs[0][1];
    const step = 48000 / sampleRate;
    /* oxlint-disable security/detect-object-injection -- Output frames and modulo ring offsets in the audio callback. */
    for (let i = 0; i < left.length; i++) {
      if (!this.playing || this.count < Math.ceil(step) + 1) {
        left[i] = right[i] = 0;
        if (this.count < 2) {
          this.playing = false;
        }
        continue;
      }
      const a = this.read * 2;
      const b = ((this.read + 1) % this.capacity) * 2;
      left[i] = this.buffer[a] + (this.buffer[b] - this.buffer[a]) * this.phase;
      right[i] =
        this.buffer[a + 1] +
        (this.buffer[b + 1] - this.buffer[a + 1]) * this.phase;
      this.phase += step;
      while (this.phase >= 1 && this.count > 1) {
        this.phase--;
        this.read = (this.read + 1) % this.capacity;
        this.count--;
      }
    }
    /* oxlint-enable security/detect-object-injection */
    this.mixer.render(left, right);
    return true;
  }
}
registerProcessor("spectrum-audio", SpectrumAudio);
