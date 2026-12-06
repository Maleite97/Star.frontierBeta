# Preparação de recursos do Star Frontier Beta

Os scripts de extração e preparação são ferramentas independentes. A geração de recursos que dependem de dados externos não é executada automaticamente durante o build básico.

## Scripts npm

| Comando | Função | Requisitos |
|---|---|---|
| `npm run prepare:earth:visual` | Prepara texturas NASA Blue Marble global e regional de Jaú | Python + Pillow; acesso à internet |
| `npm run prepare:earth:etopo` | Gera a grade global compacta NOAA ETOPO 2022 | Python + NumPy + netCDF4; acesso à internet |
| `npm run prepare:jau:osm` | Consulta OpenStreetMap/Overpass e gera `public/data/osm/jau-bt01.json` | Node 22+; acesso à internet |
| `npm run prepare:jau:earth:environment -- --land-cover <arquivo.tif> --dem <arquivo.tif> --output <diretório>` | Gera albedo, máscara de água, roughness, normal, AO e metadados | Instalar `scripts/requirements-earth-environment.txt` e fornecer os dois GeoTIFFs |
| `npm run build:earth:wasm` | Compila o kernel C++ de terreno da Terra | Emscripten; fonte em `src/world/earth/wasm/` |
| `npm run build:ship:wasm` | Compila o kernel orbital da nave | Emscripten; fonte em `src/ships/flight/` |
| `npm run build:gravity:wasm` | Compila o kernel de gravidade | Emscripten |
| `npm run build:runtime:wasm` | Compila o Runtime C++ | Emscripten |
| `npm run build:positronic:wasm` | Compila o kernel positrônico | Emscripten |
| `npm run build:refinery:wasm` | Compila o kernel da refinaria de dilítio | Emscripten; fonte em `src/ships/systems/` |

## Preparação ambiental local

Para usar o gerador ambiental de Jaú:

1. Instale as dependências: `python3 -m pip install -r scripts/requirements-earth-environment.txt`.
2. Obtenha um GeoTIFF de cobertura do solo ESA WorldCover e um DEM com cobertura da região desejada.
3. Execute o comando com os caminhos reais dos dois arquivos e um diretório de saída.
4. Confira a licença, a atribuição, o datum vertical e a cobertura nodata dos dados de origem antes de empacotar os resultados.

Os GeoTIFFs não são inventados nem baixados automaticamente: precisam ser fornecidos pelo operador. O workflow Android prepara somente os recursos NASA/NOAA explicitamente necessários ao build.

## Android

O workflow Android instala as dependências de imagem e geoespaciais, compila os kernels disponíveis, executa a suíte de testes, gera o bundle Vite, sincroniza o projeto Capacitor e compila o APK debug. O ID Android do Beta é `com.mateus.starfrontierbeta`.
