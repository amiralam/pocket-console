#!/usr/bin/env python3
# Clean up a generated sound effect (needs ffmpeg and numpy).
#   python3 tools/audio/sfx.py raw.mp3 public/games/<id>/sound/hit.mp3 [max_seconds] [stereo]
# Cuts the silence before the attack (so hits feel instant) and the dead tail, optionally caps the
# length, fades the end, and levels it: peak at -1 dBFS, but no louder than -12 dBFS RMS over its loud
# part, so a long whistle doesn't come out far louder than a short click. Mono 96 kbps by default;
# pass `stereo` for musical stings (128 kbps).
import os, sys, subprocess, numpy as np
src, out = sys.argv[1], sys.argv[2]
maxlen = float(sys.argv[3]) if len(sys.argv) > 3 else 0
stereo = len(sys.argv) > 4 and sys.argv[4] == 'stereo'
SR, CH = 44100, (2 if stereo else 1)
x = np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',src,'-ac',str(CH),'-ar',str(SR),'-f','f32le','-'], capture_output=True).stdout, dtype=np.float32).reshape(-1, CH).copy()
env = np.abs(x).max(1)
pk = env.max()
lead = np.argmax(env > pk * 10**(-30/20))               # first sample within 30 dB of the peak
start = max(0, lead - int(0.003*SR))                     # keep 3 ms of pre-roll
n = 441; k = len(env)//n
rms = np.sqrt(np.mean((x[:k*n].mean(1)).reshape(k, n)**2, 1) + 1e-12)
alive = np.where(20*np.log10(rms) > 20*np.log10(rms.max()) - 45)[0]
end = min(len(x), (alive[-1]+1)*n + int(0.02*SR))
if maxlen: end = min(end, start + int(maxlen*SR))
y = x[start:end]
fl = min(int(0.06*SR), len(y)//4)
y[-fl:] *= np.linspace(1, 0, fl, dtype=np.float32)[:, None]**2
y[:int(0.002*SR)] *= np.linspace(0, 1, int(0.002*SR), dtype=np.float32)[:, None]
yp = np.abs(y).max()
m = y.mean(1); kk = len(m)//n
r = np.sqrt(np.mean(m[:kk*n].reshape(kk, n)**2, 1)) if kk else np.array([np.sqrt(np.mean(m**2))])
loud = np.sqrt(np.mean(np.sort(r)[-max(1, len(r)//3):]**2))  # RMS of the loudest third
g = min(0.891/yp, 10**(-12/20)/max(loud, 1e-9))
y *= g
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac',str(CH),'-i','-','-c:a','libmp3lame','-b:a',('128k' if stereo else '96k'),out], input=y.astype(np.float32).tobytes(), check=True)
print(f"{out.split('/')[-1]:22s} trim_lead={start/SR*1000:5.0f}ms len={len(y)/SR:4.2f}s gain={20*np.log10(g):+5.1f}dB peak={20*np.log10(np.abs(y).max()):5.1f}")
