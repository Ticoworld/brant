#ifndef BRANT_PHASE2_FIXED_CURVE_H
#define BRANT_PHASE2_FIXED_CURVE_H

#include <stddef.h>
#include <stdint.h>

enum { BRANT_FIXED_CURVE_TERMS_LENGTH = 41 };

typedef struct {
  __uint128_t supply;
  uint64_t linear_reserve;
  uint64_t quadratic_reserve;
  uint64_t capacity_floor;
} brant_fixed_curve;

int brant_fixed_curve_decode(const uint8_t *data, size_t length, brant_fixed_curve *terms);
int brant_fixed_curve_reserve(const brant_fixed_curve *terms, __uint128_t sold, uint64_t *reserve);

#endif
