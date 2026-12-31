#ifndef BRANT_LAUNCH_COLLECTOR_ROUTE_H
#define BRANT_LAUNCH_COLLECTOR_ROUTE_H

#include "market_cells.h"

enum { LAUNCH_ROUTE_SIZE = 44, LAUNCH_VOLUME_MOD = 100000000 };

static uint32_t launch_volume(const uint8_t *data) {
  uint32_t result;
  memcpy(&result, data, sizeof(result));
  return result;
}

static int launch_cell_count(size_t source) {
  for (int index = 0; ; index++) {
    uint64_t capacity;
    const int result = phase2_capacity(index, source, &capacity);
    if (result == CKB_INDEX_OUT_OF_BOUND) return index;
    if (result) return -1;
  }
}

static int launch_route(int inputs, uint8_t *route) {
  if (inputs < 5) return -1;
  uint64_t length = LAUNCH_ROUTE_SIZE;
  if (ckb_load_witness(route, &length, 0, (size_t)inputs + 1, CKB_SOURCE_INPUT) || length != LAUNCH_ROUTE_SIZE) return -1;
  const uint32_t first = launch_volume(route);
  return first < 4 || first >= (uint32_t)inputs ? -1 : (int)first;
}

#endif
