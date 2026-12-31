#ifndef BRANT_PHASE2_MARKET_CELLS_H
#define BRANT_PHASE2_MARKET_CELLS_H

#include "../../wo09-open-markets/contracts/common.h"

enum { BRANT_ASSET_STATE_LENGTH = 48, BRANT_MARKER_DATA_LENGTH = 64 };

static int phase2_capacity(size_t index, size_t source, uint64_t *capacity) {
  return field(capacity, 8, index, source, CKB_CELL_FIELD_CAPACITY);
}

static int phase2_same_capacity(size_t index, size_t source, size_t output_index) {
  uint64_t before, after;
  return !phase2_capacity(index, source, &before) &&
    !phase2_capacity(output_index, CKB_SOURCE_OUTPUT, &after) && before == after;
}

static __uint128_t phase2_amount(const uint8_t state[16]) {
  return ((__uint128_t)rd(state + 8) << 64) | rd(state);
}

static int phase2_lineage_cell(size_t index, size_t source, const uint8_t lock[32],
                               const uint8_t type[32], uint8_t *data, size_t length) {
  return lock_is(index, source, lock) && type_is(index, source, type) &&
    !bytes(data, length, index, source);
}

static int phase2_marker(size_t index, const uint8_t lock[32], const uint8_t type[32],
                          const uint8_t asset[32]) {
  uint8_t before[BRANT_MARKER_DATA_LENGTH], after[BRANT_MARKER_DATA_LENGTH];
  return phase2_lineage_cell(index, CKB_SOURCE_INPUT, lock, type, before, sizeof(before)) &&
    phase2_lineage_cell(index, CKB_SOURCE_OUTPUT, lock, type, after, sizeof(after)) &&
    !memcmp(before, after, sizeof(before)) && !memcmp(before, lock, 32) &&
    !memcmp(before + 32, asset, 32) && phase2_same_capacity(index, CKB_SOURCE_INPUT, index);
}

static int phase2_wallet_group(int first, int input_count, int change, uint8_t owner[32]) {
  if (first >= input_count || !BRANT_OWNER(first, CKB_SOURCE_INPUT) ||
      field(owner, 32, first, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK_HASH) ||
      !lock_is(change, CKB_SOURCE_OUTPUT, owner) || !plain(change, CKB_SOURCE_OUTPUT) ||
      bytes(NULL, 0, change, CKB_SOURCE_OUTPUT)) return 0;
  for (int index = first; index < input_count; index++) {
    if (!lock_is(index, CKB_SOURCE_INPUT, owner) || !plain(index, CKB_SOURCE_INPUT) ||
        bytes(NULL, 0, index, CKB_SOURCE_INPUT)) return 0;
  }
  return 1;
}

static int phase2_only_lock_cells(const uint8_t lock[32], size_t source, int total,
                                  int first, int second) {
  for (int index = 0; index < total; index++) {
    if ((index == first || index == second) != lock_is(index, source, lock)) return 0;
  }
  return 1;
}

#endif
