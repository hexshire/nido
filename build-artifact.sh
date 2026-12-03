#!/bin/sh
# Arma la copia para el artifact de claude.ai en dist/:
# - dist/index.html: solo lo que está entre los marcadores ARTIFACT (el artifact pone su propio esqueleto)
# - dist/src/*.js: los módulos con 'three' apuntando directo al CDN (sin import map)
set -e
cd "$(dirname "$0")"
THREE_URL='https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js'
rm -rf dist
mkdir -p dist/src
sed -n '/<!--ARTIFACT-START-->/,/<!--ARTIFACT-END-->/p' index.html | sed '1d;$d' | grep -v 'type="importmap"' > dist/index.html
for f in src/*.js; do
  sed "s#from 'three'#from '$THREE_URL'#" "$f" > "dist/$f"
done
mkdir -p dist/assets/tex
cp assets/tex/*.jpg dist/assets/tex/
echo "listo: dist/"
