"""Makes public/assets/audio/ from the Sonniss GameAudioGDC 2026 bundle (royalty free for use in
games, but not to be passed on as raw recordings, so the originals stay out of this repository).

    pip install numpy scipy soundfile        (and ffmpeg)
    python3 tools/gen_audio.py "<folder with the unpacked bundle>" [names...]

Loops are cut so that they join without a click, and every loop is written with PAD seconds of
itself before and after: MP3 decoders shift the start by a few milliseconds, and with the extra
sound around it the loop points in the game (PAD .. PAD + length) fit whatever the shift.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, resample_poly, sosfiltfilt

SR = 44100
PAD = 0.12
OUT = Path(__file__).resolve().parent.parent / 'public/assets/audio'

# short name -> the recording it comes from (a file name pattern, unique in the bundle)
SRC = {
    'mustang': 'VEHCar_Various Driving at Slow Speed*', 'honda_skid': 'VEHSkid_Honda CB500F*',
    'honda_stop': 'VEHMoto_Honda CB500F*', 'kawasaki': 'VEHBy_Kawasaki*', 'gravel': 'VEHSkid_Tire Skids on Gravel*',
    'interior': 'VEHCar_TownDrivingAmbience13*', 'cars': 'AMBTraf_Traffic Multiple*', 'quad': 'AERORadio_Quadcopter, Toy, Flying*',
    'rocket': 'AEROJet_Blast Off*', 'aether': 'magic, energy flow, astonishment*', 'arcup': 'ELECArc_ArcPowerUp*',
    'arcbuzz': 'ELECBuzz_Buzz27*', 'electric': 'ELECMisc_Impact Electric*', 'fire': 'FIREWhsh_*', 'water': 'WATRImpt_*',
    'metal': 'METLImpt_METAL SWING HIT*', 'scrape': 'DSGNTonl_Metal Scrape Low*', 'thuds': 'SWSH_SWING IMPACTS*',
    'lowthud': 'DSGNImpt_Metal Hit Thud*', 'debris': 'Woosh Debris*', 'wood': 'WOODImpt_Hit*', 'servo': 'ROBTMvmt_*',
    'insect': 'CREAInsc_*', 'boom': 'EffectiveTrailer_Booms_Vol2_075*', 'thunder': 'THUN_Interior*', 'rockets': '13 Fireworks*',
    'fireworks': 'SBfa_Fireworks 001*', 'cheer': 'CRWDCheer_*', 'chord': 'Impact Hit Rapid Chord*', 'bass': 'DSGNBass_Bass Drop & Downer Fast*',
    'glass': 'Interface Accept Glassy*', 'pop': 'Interface Pop High*', 'snap': 'Interface Percussion*', 'ping': 'Interface Sci-Fi Ping*',
    'latch': 'MECHLtch_*', 'shimmer': 'DSGNStngr_Power Up*', 'city': 'AMBUrbn_City Nightlife*', 'meadow': 'AMBSwmp_*',
    'jungle': 'AMBTrop_*', 'waves': 'WATRWave_Medium*', 'chimney': 'WINDInt_Chimney*', 'factory': 'AMBRoom_Factory*',
    'crane': 'MACHInd_Crane*', 'whip': 'WINDInt_Loop Weather*', 'sizzle': '42 Campfire*',
}


def read(name, a=0.0, b=None, mono=True):
    """Seconds a..b of a recording at SR, shape (n,) or (n, 2)."""
    cut = ['-ss', str(a)] + ([] if b is None else ['-t', str(b - a)])
    with tempfile.NamedTemporaryFile(suffix='.wav') as t:      # by ffmpeg: it accepts every file of the bundle
        subprocess.run(['ffmpeg', '-v', 'error', '-y', *cut, '-i', find(name), '-c:a', 'pcm_f32le', t.name], check=True)
        x, rate = sf.read(t.name, always_2d=True)
    x = x.mean(1) if mono else (x[:, :2] if x.shape[1] > 1 else np.repeat(x, 2, 1))
    g = np.gcd(SR, rate)
    return resample_poly(x, SR // g, rate // g, axis=0)


def find(name):
    hit = sorted(ROOT.rglob(SRC[name]))
    if not hit:
        raise SystemExit(f'{SRC[name]} not found under {ROOT}')
    return hit[0]


def band(x, lo=None, hi=None, order=2):
    if lo: x = sosfiltfilt(butter(order, lo, 'high', fs=SR, output='sos'), x, axis=0)
    if hi: x = sosfiltfilt(butter(order, hi, 'low', fs=SR, output='sos'), x, axis=0)
    return x


def fade(x, a=0.004, b=0.05):
    x = x.copy()
    n, m = int(a * SR), int(b * SR)
    r = (lambda v: v[:, None]) if x.ndim > 1 else (lambda v: v)
    if n: x[:n] *= r(np.linspace(0, 1, n))
    if m: x[-m:] *= r(np.cos(np.linspace(0, np.pi / 2, m)) ** 2)
    return x


def pitch(x, k):
    """Plays x k times faster (and higher)."""
    n = np.arange(0, len(x) - 1, k)
    return np.interp(n, np.arange(len(x)), x)


def mix(*parts):
    """Adds (sound, start seconds, gain) together."""
    out = np.zeros(max(int(s * SR) + len(x) for x, s, _ in parts))
    for x, s, g in parts: out[int(s * SR):int(s * SR) + len(x)] += x * g
    return out


def unit(x): return x / (np.abs(x).max() + 1e-9)


def level(x, win=0.4):
    """Evens out slow changes in loudness, so a loop does not pump."""
    p = (x ** 2).mean(1) if x.ndim > 1 else x ** 2
    e = np.sqrt(uniform_filter1d(p, int(win * SR), mode='nearest')) + 1e-6
    g = np.sqrt((p.mean())) / e
    return x * (g[:, None] if x.ndim > 1 else g)


def tilt(x, low, high, at):
    """Changes the balance: `low` dB below `at` Hz, `high` dB well above it."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    k = 1 / (1 + (f / at) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * 10 ** ((low * k + high * (1 - k)) / 20), len(x))


def loop(x, cross, equal=True):
    """Cuts x into a loop: its last `cross` seconds fade into its first."""
    n = int(cross * SR)
    t = np.linspace(0, 1, n)
    a, b = (np.sin(t * np.pi / 2), np.cos(t * np.pi / 2)) if equal else (t, 1 - t)
    if x.ndim > 1: a, b = a[:, None], b[:, None]
    out = x[:-n].copy()
    out[:n] = x[:n] * a + x[-n:] * b
    return out


def steady_engine(x, lo, hi, target, cycles):
    """Follows the engine's pitch from lo..hi Hz, plays every part at `target` Hz and cuts a loop
    of whole cycles where the sound repeats best."""
    win, hop = int(0.2 * SR), int(0.02 * SR)
    c = np.arange(lo, hi, 0.1)
    f = np.fft.rfftfreq(4 * 65536, 1 / SR)
    rows = []
    for i in range(0, len(x) - win, hop):
        X = np.abs(np.fft.rfft(x[i:i + win] * np.hanning(win), 4 * 65536)) ** 0.5
        rows.append(sum(np.interp(c * h, f, X) for h in range(1, 13)) - sum(np.interp(c * (h + 0.5), f, X) for h in range(1, 12)))
    S = np.array(rows)
    S = (S - S.mean(1, keepdims=True)) / S.std(1, keepdims=True)
    # best path through the pitch map, moving at most a few steps each hop
    cost, back, reach = S[0].copy(), [], 6
    for r in S[1:]:
        shifted = np.stack([np.roll(cost, k) - 0.05 * abs(k) for k in range(-reach, reach + 1)])
        k = shifted.argmax(0); back.append(k - reach); cost = shifted.max(0) + r
    j = int(cost.argmax()); path = [j]
    for b in back[::-1]: j = int(np.clip(j - b[j], 0, len(c) - 1)); path.append(j)
    f0 = uniform_filter1d(c[path[::-1]], 7, mode='nearest')
    t = np.arange(len(x))
    speed = np.interp(t, np.arange(len(f0)) * hop + win / 2, f0) / target      # below 1 plays faster
    pos = np.cumsum(speed) / SR
    y = np.interp(np.arange(0, pos[-1], 1 / SR), pos, x)
    y = level(y, 0.25)
    # loop length near `cycles` periods, start where the join matches best
    per, n = SR / target, int(0.12 * SR)
    best = (-2, 0, 0)
    for L in range(int(per * (cycles - 0.6)), int(per * (cycles + 0.6)), 3):
        for s in range(0, max(1, len(y) - L - n), int(per / 2)):
            a, b = y[s:s + n], y[s + L:s + L + n]
            if len(b) == n: best = max(best, (float(a @ b / np.sqrt((a @ a) * (b @ b) + 1e-9)), s, L))
    q, s, L = best
    print(f'   pitch {f0.min():.1f}-{f0.max():.1f} Hz -> {target} Hz, loop {L / SR:.2f} s, join match {q:.2f}')
    return loop(y[s:s + L + n], 0.12, equal=q < 0.5)


# ---- what the game plays: name -> (kind, kbit/s, loudness in dB, how to make it) ----
def thud(i, k=1.0):
    x = read('thuds', i, i + 1.6)
    p = int(np.abs(x).argmax())
    return fade(pitch(x[max(0, p - int(0.02 * SR)):p + int(0.7 * SR)], k), 0.002, 0.3)


def crash(i, k, ring):
    m = pitch(read('metal', 0.36, 2.4), k)
    d = band(read('debris', 0.95, 2.2), 300)
    return mix((unit(thud(i, 0.9)), 0, 1), (unit(fade(m, 0.002, 0.8)), 0.004, ring), (unit(fade(d, 0.01, 0.4)), 0.05, 0.3 * ring))


def firework():
    x = read('rockets', 18.2, 20.2)
    return mix((unit(fade(x, 0.002, 0.8)), 0, 1), (unit(fade(read('boom', 0.25, 2.4), 0.002, 1.2)), 0, 0.7))


ENGINE = {'eng_low': 24.5, 'eng_mid': 39.0, 'eng_high': 105.0}     # Hz of one crank turn at normal speed
MAKE = {
    # the car
    'eng_low': ('loop', 96, -20, lambda: steady_engine(band(read('mustang', 4.8, 8.8), 30), 21, 29, 24.5, 60)),
    'eng_mid': ('loop', 96, -20, lambda: steady_engine(band(read('honda_skid', 5.5, 10.8), 30, 2600), 34, 44, 39, 110)),
    'eng_high': ('loop', 96, -20, lambda: tilt(steady_engine(band(read('kawasaki', 5.7, 7.5), 60), 88, 126, 105, 120), -7, 4, 330)),
    'skid': ('loop', 80, -20, lambda: loop(level(band(read('honda_skid', 3.6, 9.4), 700, None, 4)), 0.8)),
    'gravel': ('loop', 64, -20, lambda: loop(level(band(read('gravel', 24.6, 30.4), 260)), 0.8)),
    'road': ('loop', 64, -20, lambda: loop(level(band(read('interior', 6, 15), 45, 1200)), 1.5)),
    'wind': ('loop', 64, -20, lambda: loop(level(pitch(band(read('rocket', 3.2, 8.35), 260), 1.15), 0.8), 1)),
    'boost': ('loop', 80, -19, lambda: loop(level(read('rocket', 5.4, 8.35)), 0.7)),
    'scrape': ('loop', 64, -20, lambda: loop(level(read('scrape', 0.9, 2.7)) + 0.5 * level(band(read('gravel', 25, 26.8), 1500)), 0.4)),
    # one-offs
    'ignite': ('shot', 80, -2, lambda: mix((unit(band(fade(read('fire', 0.35, 2.0), 0.03, 0.6), 75)), 0, 1), (unit(band(fade(read('arcup', 4.6, 6.0), 0.02, 0.5), 300)), 0.02, 0.5))),
    'hit1': ('shot', 80, -1, lambda: crash(0.0, 1.0, 0.45)),
    'hit2': ('shot', 80, -1, lambda: crash(9.0, 1.12, 0.35)),
    'hit3': ('shot', 80, -1, lambda: crash(21.0, 0.86, 0.6)),
    'land': ('shot', 64, -2, lambda: mix((unit(thud(3.0, 0.75)), 0, 1), (unit(fade(read('servo', 0.45, 0.95), 0.01, 0.2)), 0.06, 0.25))),
    'spin': ('shot', 80, -2, lambda: fade(band(read('honda_stop', 13.6, 15.2), 250), 0.03, 0.35)),
    'pass': ('shot', 64, -3, lambda: fade(band(read('cars', 13.0, 14.6), 120), 0.45, 0.8)),
    'orb': ('shot', 64, -4, lambda: mix((unit(pitch(read('glass'), 1.5)), 0, 1), (unit(pitch(read('glass'), 2.25)), 0.06, 0.8), (unit(band(fade(read('shimmer', 0.2, 1.1), 0.02, 0.5), 2500)), 0.02, 0.25))),
    'click': ('shot', 64, -4, lambda: mix((unit(fade(read('pop'), 0, 0.1)), 0, 0.7), (unit(read('latch')), 0, 0.6))),
    'back': ('shot', 64, -4, lambda: fade(read('snap', 0.15, 0.6), 0.002, 0.1)),
    'count': ('shot', 64, -3, lambda: mix((unit(pitch(read('glass'), 0.75)), 0, 1), (unit(thud(3.0, 1.0)), 0, 0.5))),
    'go': ('shot', 80, -2, lambda: mix((unit(pitch(read('glass'), 1.5)), 0, 0.9), (unit(read('shimmer', 0.05)), 0, 0.7), (unit(fade(read('boom', 0.25, 1.9), 0.002, 0.9)), 0, 0.6))),
    'lap': ('shot', 64, -3, lambda: fade(read('chord', 0.6, 2.9), 0.02, 0.6)),
    'final': ('shot', 80, -2, lambda: mix((unit(fade(read('chord', 0.6, 2.9), 0.02, 0.6)), 0, 1), (unit(read('bass')), 0.2, 0.7))),
    'cheer': ('shot', 80, -3, lambda: fade(read('cheer', 17.0, 25.5, False), 0.3, 2)),
    'warn': ('shot', 64, -4, lambda: mix((unit(read('ping')), 0, 1), (unit(read('ping')), 0.42, 0.7))),
    'bump': ('shot', 80, -1, lambda: mix((unit(crash(15.0, 0.7, 0.7)), 0, 1), (unit(read('wood')), 0, 0.6))),
    # world events
    'blast': ('shot', 80, -1, firework),
    'geyser': ('shot', 80, -1, lambda: mix((unit(fade(read('boom', 0.25, 2.6), 0.002, 1.2)), 0, 0.8), (unit(read('water')), 0.02, 0.9))),
    'log': ('shot', 64, -1, lambda: mix((unit(pitch(read('wood'), 0.7)), 0, 1), (unit(thud(12.0, 0.7)), 0, 0.8))),
    'bolt': ('shot', 80, -1, lambda: mix((unit(read('electric')), 0, 1), (unit(fade(read('thunder', 6.2, 11), 0.01, 2.5)), 0.12, 0.8))),
    'thopters': ('loop', 64, -20, lambda: loop(level(band(read('quad', 7.8, 13.0), 120)), 0.8)),
    'steam': ('loop', 64, -20, lambda: loop(level(band(read('rocket', 4.4, 8.35), 1400)) + 0.6 * level(band(read('sizzle', 0.4, 4.35), 500)), 0.7)),
    'harvester': ('loop', 64, -20, lambda: loop(level(band(read('crane', 14, 23), 60), 1.5), 1)),
    'storm': ('loop', 64, -20, lambda: loop(level(read('whip'), 1.5), 0.8)),
    'scarabs': ('loop', 64, -20, lambda: loop(level(band(read('insect', 0.6, 2.2), 900)), 0.3)),
    'fireworks': ('loop', 64, -24, lambda: loop(read('fireworks', 14, 24), 1)),
    'arc': ('loop', 64, -24, lambda: loop(band(read('arcbuzz', 1, 7), 80), 0.5)),
    # places
    'amb_city': ('loop', 96, -24, lambda: loop(level(read('city', 6, 24, False), 3), 3)),
    'amb_meadow': ('loop', 96, -24, lambda: loop(level(read('meadow', 38, 56, False), 3), 3)),
    'amb_water': ('loop', 96, -24, lambda: loop(level(band(read('waves', 10, 28, False), 60), 4), 3)),
    'amb_jungle': ('loop', 96, -24, lambda: loop(level(read('jungle', 12, 30, False), 3), 3)),
    'amb_desert': ('loop', 64, -24, lambda: loop(level(band(read('chimney', 26, 44, False), 60), 4), 3)),
    'amb_factory': ('loop', 64, -24, lambda: loop(level(read('factory', 6, 22, False), 4), 3)),
    'amb_conduit': ('loop', 96, -24, lambda: loop(level(read('aether', 3, 18, False), 3), 2.5)),
}


def save(name, x, kind, kbps, db):
    if kind == 'loop':
        rms = np.sqrt((x ** 2).mean())
        x = x * min(10 ** (db / 20) / rms, 0.97 / np.abs(x).max())
        n = int(PAD * SR)
        out = np.concatenate([x[-n:], x, x[:n]])
    else:
        out = unit(x) * 10 ** (db / 20)
    with tempfile.NamedTemporaryFile(suffix='.wav') as t:
        sf.write(t.name, out, SR, subtype='PCM_24')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', t.name, '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-map_metadata', '-1', OUT / f'{name}.mp3'], check=True)
    return round(len(x) / SR, 5)


if __name__ == '__main__':
    if len(sys.argv) < 2: raise SystemExit(__doc__)
    ROOT = Path(sys.argv[1])
    only = sys.argv[2:] or list(MAKE)
    OUT.mkdir(parents=True, exist_ok=True)
    listing = Path(__file__).resolve().parent.parent / 'src/sounds.json'
    data = json.loads(listing.read_text()) if listing.exists() else {}
    for name in only:
        kind, kbps, db, make = MAKE[name]
        print(name)
        length = save(name, make(), kind, kbps, db)
        data[name] = {'loop': length} if kind == 'loop' else {}
        if name in ENGINE: data[name]['hz'] = ENGINE[name]
    listing.write_text(json.dumps({'pad': PAD, **{k: data[k] for k in MAKE if k in data}}, indent=1) + '\n')
