#!/usr/bin/env bash
# Récupère les données nécessaires au moteur dans data/ (ignoré par git) :
#   - data/CardScripts : scripts Lua ProjectIgnis (clone superficiel, mis à jour si déjà présent)
#   - data/cards.cdb   : base principale BabelCDB (textes anglais)
#   - data/cards-fr.raw.json : noms et textes français officiels (YGOPRODeck)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA="$ROOT/data"
mkdir -p "$DATA"

if [ -d "$DATA/CardScripts/.git" ]; then
  echo "→ Mise à jour de CardScripts"
  git -C "$DATA/CardScripts" pull --ff-only --depth 1
else
  echo "→ Clonage de CardScripts"
  git clone --depth 1 https://github.com/ProjectIgnis/CardScripts.git "$DATA/CardScripts"
fi

echo "→ Téléchargement de cards.cdb (BabelCDB)"
curl -fL --retry 3 -o "$DATA/cards.cdb.tmp" \
  https://raw.githubusercontent.com/ProjectIgnis/BabelCDB/master/cards.cdb
mv "$DATA/cards.cdb.tmp" "$DATA/cards.cdb"

echo "→ Textes français officiels (API YGOPRODeck, une seule requête)"
curl -fL --retry 3 -A "ygo-duel-local" -o "$DATA/cards-fr.raw.json.tmp" \
  "https://db.ygoprodeck.com/api/v7/cardinfo.php?language=fr"
mv "$DATA/cards-fr.raw.json.tmp" "$DATA/cards-fr.raw.json"

echo "✓ Données prêtes dans $DATA"
du -sh "$DATA/CardScripts" "$DATA/cards.cdb"
