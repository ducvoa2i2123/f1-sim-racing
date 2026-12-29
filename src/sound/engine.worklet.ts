import { Engine, FIELDS } from './engine';

// The sound thread has its own few names, which TypeScript's page library does not list.
declare const sampleRate: number;
declare const registerProcessor: (name: string, processor: unknown) => void;
declare const AudioWorkletProcessor: { new (options?: unknown): { readonly port: MessagePort } };

/** Plays all the engines that can be heard. The page sends what they should be doing once a frame, one after another in a single list. */
class Engines extends AudioWorkletProcessor {
  private voices: Engine[];

  constructor(options: { processorOptions: { voices: number } }) {
    super(options);
    this.voices = Array.from({ length: options.processorOptions.voices }, (_, i) => new Engine(sampleRate, i + 1));
    this.port.onmessage = ({ data }: MessageEvent<Float32Array>) => this.voices.forEach((v, i) => v.tell(data, i * FIELDS.length));
  }

  /** The first output is what is heard, left and right. The second goes to the echo. */
  process(_in: unknown, [[left, right], [echo]]: Float32Array[][]) {
    for (const v of this.voices) v.render(left, right, echo);
    return true;
  }
}
registerProcessor('engines', Engines);
