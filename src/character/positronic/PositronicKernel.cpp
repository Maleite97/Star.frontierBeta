#include <cmath>
#include <cstdint>
#include <cstddef>
#include <unordered_set>
#include <emscripten/emscripten.h>

struct MemoryIndexKey {
  uint32_t branch;
  uint32_t record;
  uint32_t token;
  bool operator==(const MemoryIndexKey& other) const {
    return branch == other.branch && record == other.record && token == other.token;
  }
};

struct MemoryIndexHash {
  size_t operator()(const MemoryIndexKey& key) const {
    uint64_t value = (static_cast<uint64_t>(key.branch) << 32) | key.record;
    value ^= static_cast<uint64_t>(key.token) + 0x9e3779b97f4a7c15ULL + (value << 6) + (value >> 2);
    value ^= value >> 30;
    value *= 0xbf58476d1ce4e5b9ULL;
    value ^= value >> 27;
    value *= 0x94d049bb133111ebULL;
    value ^= value >> 31;
    return static_cast<size_t>(value);
  }
};

static std::unordered_set<MemoryIndexKey, MemoryIndexHash> alexia_memory_index;
static constexpr size_t ALEXIA_MEMORY_INDEX_LIMIT = 180000;

extern "C" {
EMSCRIPTEN_KEEPALIVE double positronic_movement_delta_x(double axis_x, double axis_y, double speed, double delta_seconds) {
  if (!std::isfinite(axis_x) || !std::isfinite(axis_y) || !std::isfinite(speed) || !std::isfinite(delta_seconds) || speed < 0.0 || delta_seconds < 0.0) return 0.0;
  const double magnitude = std::hypot(axis_x, axis_y);
  return magnitude <= 1e-12 ? 0.0 : axis_x * speed * delta_seconds / std::fmax(1.0, magnitude);
}

EMSCRIPTEN_KEEPALIVE double positronic_movement_delta_z(double axis_x, double axis_y, double speed, double delta_seconds) {
  if (!std::isfinite(axis_x) || !std::isfinite(axis_y) || !std::isfinite(speed) || !std::isfinite(delta_seconds) || speed < 0.0 || delta_seconds < 0.0) return 0.0;
  const double magnitude = std::hypot(axis_x, axis_y);
  return magnitude <= 1e-12 ? 0.0 : -axis_y * speed * delta_seconds / std::fmax(1.0, magnitude);
}

EMSCRIPTEN_KEEPALIVE double positronic_distance_squared(
  double ax, double ay, double az,
  double bx, double by, double bz
) {
  if (!std::isfinite(ax) || !std::isfinite(ay) || !std::isfinite(az) ||
      !std::isfinite(bx) || !std::isfinite(by) || !std::isfinite(bz)) {
    return -1.0;
  }
  const double dx = ax - bx;
  const double dy = ay - by;
  const double dz = az - bz;
  return dx * dx + dy * dy + dz * dz;
}

EMSCRIPTEN_KEEPALIVE int positronic_within_radius(
  double ax, double ay, double az,
  double bx, double by, double bz,
  double radius
) {
  if (!std::isfinite(radius) || radius < 0.0) return 0;
  const double distance2 = positronic_distance_squared(ax, ay, az, bx, by, bz);
  return distance2 >= 0.0 && distance2 <= radius * radius ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE void alexia_memory_index_reset() {
  alexia_memory_index.clear();
}

EMSCRIPTEN_KEEPALIVE int alexia_memory_index_add(uint32_t branch, uint32_t record, uint32_t token) {
  if (alexia_memory_index.size() >= ALEXIA_MEMORY_INDEX_LIMIT) return 0;
  alexia_memory_index.insert({branch, record, token});
  return 1;
}

EMSCRIPTEN_KEEPALIVE int alexia_memory_index_score(uint32_t branch, uint32_t record, uint32_t token) {
  return alexia_memory_index.find({branch, record, token}) != alexia_memory_index.end() ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE uint32_t alexia_memory_index_count() {
  return static_cast<uint32_t>(alexia_memory_index.size());
}
}
