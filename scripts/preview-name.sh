#!/usr/bin/env bash
# Nom de la preview Cloudflare d'une branche : minuscules, chiffres et tirets, 40 caractères au plus.
echo "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//' | sed -E 's/^([^a-z])/b-\1/' | cut -c1-40 | sed -E 's/-+$//'
