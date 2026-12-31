#ifndef BRANT_COMMUNITY_REGISTRATION_H
#define BRANT_COMMUNITY_REGISTRATION_H

#include "market_cells.h"

enum { COMMUNITY_TYPE_SIZE = 53 + 64 };

static int community_payout_is(const uint8_t code[32], size_t index, const uint8_t payout[32]) {
  uint8_t script[COMMUNITY_TYPE_SIZE], data[32];
  return !field(script, sizeof(script), index, CKB_SOURCE_CELL_DEP, CKB_CELL_FIELD_TYPE) &&
    script[48] == 2 && !memcmp(script + 16, code, 32) &&
    lock_is(index, CKB_SOURCE_CELL_DEP, script + 53) &&
    !bytes(data, sizeof(data), index, CKB_SOURCE_CELL_DEP) && !memcmp(data, payout, sizeof(data));
}

#endif
