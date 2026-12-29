"""Records the race engineers' radio lines, with the Kokoro speech model (Apache 2.0) on this computer.

    pip install kokoro soundfile av
    python data/radio/record.py          all of them, in about three minutes
    python data/radio/record.py three    only that one

Change what they say in lines.json, then run this again. It writes one sound file for each engineer to
src/sound/radio/, and clips.json, which says where in the file each line is. The voices are made up by
the model and are nobody's real voice. The game adds the crackle of the radio itself.
"""

import json
import os
import re
import sys
import warnings
from pathlib import Path

warnings.filterwarnings('ignore')
HERE = Path(__file__).parent
OUT = HERE.parent.parent / 'src' / 'sound' / 'radio'
RATE = 24_000
# Quiet between two lines in a file, in seconds, and what is kept round each.
GAP, EDGE = 0.25, 0.05

# How each engineer sounds: a blend of the model's voices, the accent ('b' is British, 'a' American) and the pace.
ENGINEERS = {
    'one': ({'am_adam': 1.0}, 'b', 1.12),
    'two': ({'am_adam': 0.72, 'af_bella': 0.28}, 'a', 1.1),
    'three': ({'af_heart': 0.45, 'af_bella': 0.55}, 'a', 1.05),
}
# The first names of the 22 drivers, in the order of the grid list in the game, and how to say the ones that a machine gets wrong.
NAMES = ['George', 'Kimi', 'Charles', 'Lewis', 'Max', 'Isack', 'Lando', 'Oscar', 'Liam', 'Arvid', 'Pierre',
         'Franco', 'Ollie', 'Rafael', 'Nico', 'Gabriel', 'Carlos', 'Alex', 'Fernando', 'Lance', 'Checo', 'Valtteri']
SAY = {'Charles': 'Sharl', 'Isack': 'Eezak', 'Pierre': 'Pee-air', 'Checo': 'Checko', 'Valtteri': 'Valterry', 'Rafael': 'Rafaell', 'Arvid': 'Arvidd'}
NUMBERS = ('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen '
           'seventeen eighteen nineteen twenty twenty-one twenty-two').split()


def script(engineer: int):
    """Every line for one engineer, as (key, words to show, words to say)."""
    for key, takes in json.loads((HERE / 'lines.json').read_text('utf8')).items():
        for words in takes:
            yield key, words, words
    for i, name in enumerate(NAMES):
        if i % len(ENGINEERS) == engineer:
            yield f'name-{i}', f'Okay {name}.', f'Okay {SAY.get(name, name)}.'
    for i, number in enumerate(NUMBERS, 1):
        yield f'place-{i}', f'You are P{i}.', f'You are P {number}.'


def main():
    os.environ.setdefault('HF_HUB_OFFLINE', '1')  # Only what is already on this computer.
    import av
    import numpy as np
    import torch
    from huggingface_hub import hf_hub_download
    from kokoro import KModel, KPipeline

    repo = 'hexgrad/Kokoro-82M'
    model = KModel(repo_id=repo).eval()
    voice = lambda name: torch.load(hf_hub_download(repo, f'voices/{name}.pt'), weights_only=True)

    def trimmed(x):
        """Cuts the silence off both ends, and brings every line to the same loudness."""
        level = np.sqrt(np.convolve(x**2, np.ones(240) / 240, 'same'))
        loud = np.flatnonzero(level > level.max() * 0.03)
        a, b = max(0, loud[0] - int(EDGE * RATE)), min(len(x), loud[-1] + int(EDGE * RATE))
        x = x[a:b].copy()
        fade = int(0.012 * RATE)
        x[:fade] *= np.linspace(0, 1, fade)
        x[-fade:] *= np.linspace(1, 0, fade)
        speech = x[np.abs(x) > 0.02]
        return np.clip(x * 0.16 / np.sqrt((speech**2).mean()), -0.98, 0.98)

    OUT.mkdir(parents=True, exist_ok=True)
    index = OUT / 'clips.json'
    clips = json.loads(index.read_text('utf8')) if index.exists() else {}
    for k, (engineer, (blend, accent, pace)) in enumerate(ENGINEERS.items()):
        if sys.argv[1:] and engineer not in sys.argv[1:]:
            continue
        style = sum(voice(name) * share for name, share in blend.items())
        speak = KPipeline(lang_code=accent, repo_id=repo, model=model)
        track, at, list_ = [np.zeros(int(GAP * RATE))], GAP, {}
        for key, show, say in script(k):
            x = trimmed(np.concatenate([part.audio.numpy() for part in speak(say, voice=style, speed=pace)]))
            list_.setdefault(key, []).append([round(at, 3), round(len(x) / RATE, 3), show])
            track += [x, np.zeros(int(GAP * RATE))]
            at += len(x) / RATE + GAP
        sound = np.concatenate(track).astype(np.float32)
        with av.open(str(OUT / f'{engineer}.mp3'), 'w') as file:
            stream = file.add_stream('libmp3lame', rate=RATE)
            stream.bit_rate, stream.layout = 48_000, 'mono'
            for i in range(0, len(sound), 1152):
                frame = av.AudioFrame.from_ndarray(sound[None, i:i + 1152], format='fltp', layout='mono')
                frame.sample_rate, frame.pts = RATE, i
                file.mux(stream.encode(frame))
            file.mux(stream.encode(None))
        clips[engineer] = list_
        print(f'{engineer}: {sum(map(len, list_.values()))} lines, {at:.0f} s, {(OUT / f"{engineer}.mp3").stat().st_size // 1024} KB')
    text = json.dumps({e: clips[e] for e in ENGINEERS if e in clips}, ensure_ascii=False, indent=1)
    index.write_text(re.sub(r'\[\s+([\d.]+),\s+([\d.]+),\s+(".*?")\s+\]', r'[\1, \2, \3]', text) + '\n', 'utf8')


if __name__ == '__main__':
    sys.exit(main())
