# Called by voices.mjs: job file lines are id<TAB>voice<TAB>speed<TAB>text
import sys, numpy as np, soundfile as sf
from kokoro import KPipeline
p = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M", device="cpu")
for line in open(sys.argv[1], encoding="utf-8"):
    k, voice, speed, text = line.rstrip("\n").split("\t")
    sf.write(f"{sys.argv[2]}/{k}.wav", np.concatenate([np.asarray(a) for _, _, a in p(text, voice=voice, speed=float(speed))]), 24000)
    print("done", k, flush=True)
