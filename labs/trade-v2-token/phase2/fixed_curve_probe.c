// Isolated qualification script. Checks the same reserve calculation compiled
// for CKB-VM against expected values in the consuming transaction's witness.
#include "ckb_syscalls.h"
#include "fixed_curve.h"

enum { VECTOR_LENGTH = BRANT_FIXED_CURVE_TERMS_LENGTH + 16 + 8, MAX_VECTORS = 32 };

static __uint128_t read_le(const uint8_t *data, size_t length) {
  __uint128_t value = 0;
  while (length) value = (value << 8) | data[--length];
  return value;
}

int main(void) {
  uint8_t vectors[VECTOR_LENGTH * MAX_VECTORS];
  uint64_t length = sizeof(vectors);
  if (ckb_load_witness(vectors, &length, 0, 0, CKB_SOURCE_GROUP_INPUT) ||
      length > sizeof(vectors) || length == 0 || length % VECTOR_LENGTH) return 10;

  for (size_t offset = 0; offset < length; offset += VECTOR_LENGTH) {
    const uint8_t *vector = vectors + offset;
    brant_fixed_curve terms;
    uint64_t reserve;
    if (brant_fixed_curve_decode(vector, BRANT_FIXED_CURVE_TERMS_LENGTH, &terms) ||
        brant_fixed_curve_reserve(&terms, read_le(vector + BRANT_FIXED_CURVE_TERMS_LENGTH, 16), &reserve)) return 11;
    if (reserve != read_le(vector + BRANT_FIXED_CURVE_TERMS_LENGTH + 16, 8)) return 12;
  }
  return 0;
}
