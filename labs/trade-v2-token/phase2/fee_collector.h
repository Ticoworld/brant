#ifndef BRANT_FEE_COLLECTOR_H
#define BRANT_FEE_COLLECTOR_H

#include "market_cells.h"

enum { COLLECTOR_HEADER = 53, COLLECTOR_ARGS = 65, COLLECTOR_SCRIPT = 118,
       COLLECTOR_WITNESS = 25, COLLECTOR_ROW = 13, COLLECTOR_VERSION = 1 };

static uint32_t collector_index(const uint8_t *bytes) {
  uint32_t result;
  memcpy(&result, bytes, sizeof(result));
  return result;
}

static int collector_read(size_t index, size_t offset, uint8_t *dest, size_t length) {
  uint64_t available = length;
  return !ckb_load_witness(dest, &available, offset, index, CKB_SOURCE_INPUT) && available >= length;
}

static int collector_header(size_t index, uint8_t *header, uint64_t *size) {
  *size = COLLECTOR_WITNESS;
  return !ckb_load_witness(header, size, 0, index, CKB_SOURCE_INPUT) &&
    *size >= COLLECTOR_WITNESS && *size == collector_index(header) && collector_index(header + 4) == 16 &&
    collector_index(header + 8) == *size && collector_index(header + 12) == *size && collector_index(header + 16) == *size - 20;
}

static int collector_identity(size_t input, const uint8_t code[32], uint8_t beneficiary[32]) {
  uint8_t script[COLLECTOR_SCRIPT];
  if (field(script, sizeof(script), input, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK) || script[48] != 2 ||
      script[COLLECTOR_HEADER] != COLLECTOR_VERSION || memcmp(script + 16, code, 32)) return 0;
  memcpy(beneficiary, script + COLLECTOR_HEADER + 1, 32);
  return 1;
}

// A fee payer names a collector and proves its own allocation by input index and role.
// The collector's lock separately enforces the exact sum and successor uniqueness.
static int collector_credit(size_t collector, size_t payer, uint8_t role, uint64_t amount) {
  uint8_t header[COLLECTOR_WITNESS];
  uint64_t size;
  if (!collector_header(collector, header, &size) || header[20] != 0 || (size - sizeof(header)) % COLLECTOR_ROW) return 0;
  for (size_t offset = sizeof(header); offset < size; offset += COLLECTOR_ROW) {
    uint8_t row[COLLECTOR_ROW];
    if (!collector_read(collector, offset, row, sizeof(row))) return 0;
    if (collector_index(row) == payer && row[4] == role) return rd(row + 5) == amount;
  }
  return 0;
}

#endif
