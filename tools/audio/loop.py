#!/usr/bin/env python3
# Make a seamless music loop from a generated track (needs ffmpeg and numpy).
#   python3 tools/audio/loop.py raw.mp3 public/games/<id>/sound/music.mp3 [start_min start_max end_margin end_min_fraction]
# Finds a start S (after any intro, between start_min and start_max seconds) and an end L (after
# end_min_fraction of the track, at least end_margin seconds before its end) whose preceding 4 s sound
# most alike, weighting rhythm heavily, so the jump lands on the beat. It then refines L to the sample,
# bakes a 250 ms equal-power crossfade of the audio before S into the audio before L, and writes
# track[S:L]. The file loops end to start with no seam. Defaults: 4 14 0.5 0.55. Use a larger end_margin
# when the track fades out, and a later start_min when it fades in.
import os, sys, subprocess, numpy as np
args = sys.argv[1:]
if len(args) < 2: sys.exit(__doc__ or 'usage: loop.py in.mp3 out.mp3 [s_lo s_hi end_margin l_lo]')
src, out = args[0], args[1]
s_lo, s_hi, l_hi_cut, l_lo = [float(v) for v in (args[2:] + ['4', '14', '0.5', '0.55'][len(args) - 2:])][:4]
SR = 44100
raw = subprocess.run(['ffmpeg','-v','error','-i',src,'-ac','2','-ar',str(SR),'-f','f32le','-'], capture_output=True).stdout
x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()
mono = x.mean(1)
dur = len(mono) / SR
HOP, NFFT = 441, 2048                                   # 100 frames per second
nfr = (len(mono) - NFFT) // HOP
win = np.hanning(NFFT).astype(np.float32)
frames = np.lib.stride_tricks.as_strided(mono, shape=(nfr, NFFT), strides=(mono.strides[0]*HOP, mono.strides[0]))
mag = np.abs(np.fft.rfft(frames * win, axis=1))
edges = np.unique(np.geomspace(3, NFFT//2, 33).astype(int))
bands = np.stack([mag[:, a:b].sum(1) for a, b in zip(edges[:-1], edges[1:])], 1)
F = np.log1p(bands * 10)
F = (F - F.mean(0)) / (F.std(0) + 1e-6)
onset = np.maximum(0, np.diff(F, axis=0, prepend=F[:1])).sum(1, keepdims=True)
onset = (onset - onset.mean()) / (onset.std() + 1e-6)
F = np.hstack([F, onset * 3])                          # weight rhythm heavily
W = 400                                                 # compare the 4 s before each point
def windows(lo, hi):
    idx = np.arange(max(lo, W), min(hi, nfr))
    M = np.stack([F[i-W:i].ravel() for i in idx])
    M -= M.mean(1, keepdims=True); M /= np.linalg.norm(M, axis=1, keepdims=True) + 1e-9
    return idx, M
si, SM = windows(int(s_lo*100), int(s_hi*100))
li, LM = windows(int(dur*l_lo*100), int((dur - l_hi_cut)*100))
C = SM @ LM.T
a, b = np.unravel_index(np.argmax(C), C.shape)
S, L = si[a]*HOP, li[b]*HOP
# refine L to the sample so the waveforms line up (+-12 ms)
seg = 2048; R = int(0.012*SR)
ref = mono[S-seg:S]
best = max(range(-R, R+1), key=lambda d: float(np.dot(mono[L+d-seg:L+d], ref)))
L += best
XF = int(0.25*SR)                                       # 250 ms equal-power crossfade
t = np.linspace(0, 1, XF, dtype=np.float32)[:, None]
fade_in, fade_out = np.sin(t*np.pi/2), np.cos(t*np.pi/2)
body = x[S:L].copy()
body[-XF:] = x[L-XF:L]*fade_out + x[S-XF:S]*fade_in   # the end flows straight into what follows S
pk = np.abs(body).max(); body *= min(1.0, 0.891/pk)     # peak <= -1 dBFS
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','libmp3lame','-b:a','128k',out], input=body.astype(np.float32).tobytes(), check=True)
print(f"{src.split('/')[-2]}: S={S/SR:.3f}s L={L/SR:.3f}s loop={(L-S)/SR:.1f}s score={C[a,b]:.3f} refine={best} samples")
