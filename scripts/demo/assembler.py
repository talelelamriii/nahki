"""
Assemble la vidéo de démonstration à partir de scripts/demo/sortie (créé par video.mjs) :
images de l'écran à leur vrai rythme, narration et voix des pictos au bon moment.

Il faut ffmpeg.   Utilisation, depuis le dossier nahki :   python scripts/demo/assembler.py
Sortie : scripts/demo/sortie/Nahki_demonstration.mp4
"""
import json
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

RACINE = Path(__file__).resolve().parents[2]
SORTIE = RACINE / "scripts" / "demo" / "sortie"
tl = json.loads((SORTIE / "timeline.json").read_text(encoding="utf-8"))

images = tl["images"]
if not images:
    sys.exit("Aucune image enregistrée.")
t0 = images[0]["t"]
fin = tl["fin"]
duree = (fin - t0) / 1000

# 1. Les images, chacune affichée jusqu'à la suivante
liste = SORTIE / "images.txt"
with liste.open("w", encoding="utf-8") as f:
    for i, im in enumerate(images):
        suivante = images[i + 1]["t"] if i + 1 < len(images) else fin
        f.write(f"file 'images/{im['f']}'\nduration {max(suivante - im['t'], 1) / 1000:.3f}\n")
    f.write(f"file 'images/{images[-1]['f']}'\n")

# 2. Les sons : narration + voix des pictos servies par le site (public/...)
clips = []
for n in tl["narrations"]:
    p = SORTIE / n["fichier"]
    if p.exists() and p.stat().st_size > 0:  # un fichier vide = génération ratée
        clips.append((p, n["t"] - t0, 1.0))
for s in tl["sons"]:
    u = urlparse(s["src"])
    if not s["src"].startswith(tl["base"]):
        continue  # son venu d'ailleurs (Supabase) : pas de copie locale
    p = RACINE / "public" / u.path.lstrip("/")
    if p.exists():
        clips.append((p, s["t"] - t0, 0.9))

cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(liste)]
for p, _, _ in clips:
    cmd += ["-i", str(p)]

filtres = ["[0:v]fps=30,format=yuv420p[v]"]
if clips:
    for k, (_, t, vol) in enumerate(clips, 1):
        filtres.append(f"[{k}:a]aresample=48000,adelay=delays={max(int(t), 0)}:all=1,volume={vol}[a{k}]")
    entrees = "".join(f"[a{k}]" for k in range(1, len(clips) + 1))
    filtres.append(f"{entrees}amix=inputs={len(clips)}:normalize=0:dropout_transition=0,apad[a]")
    cmd += ["-filter_complex", ";".join(filtres), "-map", "[v]", "-map", "[a]", "-c:a", "aac", "-b:a", "160k"]
else:
    cmd += ["-filter_complex", filtres[0], "-map", "[v]"]

video = SORTIE / "Nahki_demonstration.mp4"
cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-movflags", "+faststart", "-t", f"{duree:.2f}", str(video)]
subprocess.run(cmd, check=True)
print(f"Vidéo prête : {video}  ({duree:.0f} s, {len(images)} images, {len(clips)} sons)")
