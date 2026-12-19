"""
Génère la voix des pictos de base avec une voix neuronale tunisienne (Microsoft, ar-TN).

Lit public/data/pictos.json et crée public/audio/pictos/<id>.mp3 à partir du champ « motVoix »
(le mot arabe écrit avec ses voyelles). Le site joue ensuite ces fichiers : la prononciation
est la même sur Chrome, Edge, Firefox et téléphone, sans dépendre des voix installées.

Installation (une seule fois) :   py -m pip install edge-tts
Utilisation, depuis le dossier nahki :
    py scripts/voix/generer-voix.py                  -> génère les fichiers manquants
    py scripts/voix/generer-voix.py --refaire        -> régénère tout
    py scripts/voix/generer-voix.py nekol khobz      -> régénère seulement ces pictos
    py scripts/voix/generer-voix.py --voix ar-TN-HediNeural   -> voix d'homme
"""
import argparse
import asyncio
import json
import sys
from pathlib import Path

try:
    import edge_tts
except ImportError:
    sys.exit("Il manque edge-tts. Lancez d'abord :  py -m pip install edge-tts")

RACINE = Path(__file__).resolve().parents[2]
PICTOS = RACINE / "public" / "data" / "pictos.json"
SORTIE = RACINE / "public" / "audio" / "pictos"


async def generer(texte: str, voix: str, vitesse: str, fichier: Path) -> None:
    await edge_tts.Communicate(texte, voix, rate=vitesse).save(str(fichier))


async def main() -> None:
    p = argparse.ArgumentParser(description="Génère la voix des pictos de base.")
    p.add_argument("ids", nargs="*", help="identifiants à (re)générer ; par défaut tous")
    p.add_argument("--voix", default="ar-TN-ReemNeural", help="ar-TN-ReemNeural (femme) ou ar-TN-HediNeural (homme)")
    p.add_argument("--vitesse", default="-10%", help="ex. -10%% pour parler un peu plus lentement")
    p.add_argument("--refaire", action="store_true", help="régénère aussi les fichiers existants")
    a = p.parse_args()

    pictos = json.loads(PICTOS.read_text(encoding="utf-8"))
    connus = {x["id"] for x in pictos}
    inconnus = [i for i in a.ids if i not in connus]
    if inconnus:
        sys.exit(f"Identifiants inconnus : {', '.join(inconnus)}")

    SORTIE.mkdir(parents=True, exist_ok=True)
    faits = sautes = erreurs = 0
    for x in pictos:
        if a.ids and x["id"] not in a.ids:
            continue
        texte = x.get("motVoix") or x.get("motAr")
        if not texte:
            continue
        fichier = SORTIE / f"{x['id']}.mp3"
        if fichier.exists() and not (a.refaire or a.ids):
            sautes += 1
            continue
        try:
            await generer(texte, a.voix, a.vitesse, fichier)
            faits += 1
            print(f"  ok  {x['id']:<12} {texte}")
        except Exception as e:  # réseau coupé, voix inconnue…
            erreurs += 1
            print(f"  ERREUR {x['id']} : {e}")

    print(f"\n{faits} fichier(s) créé(s), {sautes} déjà présent(s), {erreurs} erreur(s) -> {SORTIE}")


if __name__ == "__main__":
    asyncio.run(main())
