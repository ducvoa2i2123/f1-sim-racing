import { voiceOf, type Line, type Voice } from './engineer';

const files = import.meta.glob<string>('./radio/*.mp3', { query: '?url', import: 'default', eager: true });

/** Seconds of open radio before the first word, between two lines, and after the last word. */
const LEAD = 0.24;
const GAP = 0.13;
const TAIL = 0.28;
/** How long a message takes from the first beep to the last crackle. */
export const lengthOf = (lines: Line[]) => LEAD + lines.reduce((sum, l) => sum + l.long, 0) + GAP * (lines.length - 1) + TAIL;

/** The team radio: a voice squeezed into the narrow band that a car's radio carries, with a beep and some hiss. */
export function createRadio(context: BaseAudioContext, out: AudioNode) {
  const filter = (type: BiquadFilterType, hz: number, sharp: number, gain = 0) => new BiquadFilterNode(context, { type, frequency: hz, Q: sharp, gain });
  const chain = (...nodes: AudioNode[]) => nodes.reduce((a, b) => a.connect(b));

  const bend = new WaveShaperNode(context, { curve: Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 3.4) / Math.tanh(3.4)), oversample: '2x' });
  const speech = new GainNode(context, { gain: 1.5 });
  const mix = new GainNode(context);
  chain(speech, filter('highpass', 380, 0.8), filter('highpass', 300, 0.7), filter('peaking', 1900, 0.8, 6), bend, filter('lowpass', 3300, 0.8), filter('lowpass', 3600, 0.7), new GainNode(context, { gain: 0.62 }), mix, out);

  const hiss = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const noise = hiss.getChannelData(0);
  for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
  const air = new AudioBufferSourceNode(context, { buffer: hiss, loop: true });
  const open = new GainNode(context, { gain: 0 });
  chain(air, filter('bandpass', 1900, 0.6), open, mix);
  air.start();

  const recordings = new Map<Voice, AudioBuffer | Promise<void>>();
  let playing: AudioScheduledSourceNode[] = [];
  const stop = () => {
    for (const node of playing) node.stop();
    playing = [];
    open.gain.cancelScheduledValues(0);
    open.gain.setTargetAtTime(0, context.currentTime, 0.01);
  };

  return {
    stop,
    /** Fetches the voice of a driver's engineer, so that it is there when it is needed. */
    load(driver: string) {
      const voice = voiceOf(driver);
      if (!recordings.has(voice)) {
        const got = fetch(files[`./radio/${voice}.mp3`])
          .then((r) => r.arrayBuffer())
          .then((data) => context.decodeAudioData(data))
          .then((sound) => void recordings.set(voice, sound));
        got.catch((error) => {
          console.error(error);
          recordings.delete(voice);
        });
        recordings.set(voice, got);
      }
      return Promise.resolve(recordings.get(voice)).then(() => {});
    },
    /** Says something now, instead of whatever was being said. */
    say(driver: string, lines: Line[]) {
      stop();
      const buffer = recordings.get(voiceOf(driver));
      if (!(buffer instanceof AudioBuffer)) return;
      const start = context.currentTime + 0.02;
      const beep = new OscillatorNode(context, { frequency: 1480 });
      const level = new GainNode(context, { gain: 0 });
      level.gain.setValueAtTime(0, start);
      level.gain.linearRampToValueAtTime(0.09, start + 0.006);
      level.gain.setValueAtTime(0.09, start + 0.075);
      level.gain.linearRampToValueAtTime(0, start + 0.085);
      chain(beep, level, mix);
      beep.start(start);
      beep.stop(start + 0.1);
      playing.push(beep);

      open.gain.setTargetAtTime(0.03, start + 0.08, 0.008);
      let at = start + LEAD;
      for (const { at: from, long } of lines) {
        const source = new AudioBufferSourceNode(context, { buffer });
        source.connect(speech);
        source.start(at, from, long);
        playing.push(source);
        at += long + GAP;
      }
      // The noise swells for a moment as the button is let go.
      const end = at - GAP;
      open.gain.setTargetAtTime(0.085, end + 0.04, 0.01);
      open.gain.setTargetAtTime(0, end + TAIL - 0.1, 0.02);
    },
  };
}
export type Radio = ReturnType<typeof createRadio>;
