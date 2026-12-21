#!/bin/sh
# Rebuild everything into ../app, or into ../$OUT
cd "$(dirname "$0")" && node build.mjs && cd ../host && dotnet publish -c Release -o "../${OUT:-app}" -v q --nologo 2>&1 | grep -E 'error|Error' ; exit 0
