#!/usr/bin/env bash
set -euo pipefail
mkdir -p public/core
em++ src/character/positronic/PositronicKernel.cpp \
  -O3 -std=c++17 \
  -s WASM=1 -s MODULARIZE=1 -s EXPORT_ES6=1 \
  -s EXPORT_NAME=createPositronicModule \
  -s ENVIRONMENT=web,worker -s ALLOW_MEMORY_GROWTH=1 \
  -s EXPORTED_FUNCTIONS='["_positronic_movement_delta_x","_positronic_movement_delta_z","_positronic_distance_squared","_positronic_within_radius","_alexia_memory_index_reset","_alexia_memory_index_add","_alexia_memory_index_score","_alexia_memory_index_count"]' \
  -o public/core/positronicKernel.js
