// Isolated qualification script. Checks the same reserve calculation compiled
// for CKB-VM against expected values in the consuming transaction's witness.
#include "ckb_syscalls.h"
#include "fixed_curve.h"
#include "custody_transition.h"

enum { VECTOR_LENGTH = BRANT_FIXED_CURVE_TERMS_LENGTH + 16 + 8, MAX_VECTORS = 32 };
enum { CUSTODY_PROBE_HEADER = 1 + BRANT_CUSTODY_DOMAIN_LENGTH + 2 * BRANT_CUSTODY_CELL_LENGTH };
static uint8_t witness[CUSTODY_PROBE_HEADER + BRANT_CUSTODY_MAX_WITNESS];

static __uint128_t read_le(const uint8_t *data, size_t length) {
  __uint128_t value = 0;
  while (length) value = (value << 8) | data[--length];
  return value;
}

int main(void) {
  uint64_t length = sizeof(witness);
  if (ckb_load_witness(witness, &length, 0, 0, CKB_SOURCE_GROUP_INPUT) ||
      length > sizeof(witness) || !length) return 10;
  if (witness[0] == 2) {
    if (length <= CUSTODY_PROBE_HEADER) return 20;
    brant_custody_transition transition;
    const uint8_t *domain = witness + 1;
    const uint8_t *before = domain + BRANT_CUSTODY_DOMAIN_LENGTH;
    const uint8_t *after = before + BRANT_CUSTODY_CELL_LENGTH;
    const int result = brant_custody_verify(domain, before, after,
      witness + CUSTODY_PROBE_HEADER, length - CUSTODY_PROBE_HEADER, &transition);
    return result ? 20 + result : 0;
  }
  if (length > VECTOR_LENGTH * MAX_VECTORS || length % VECTOR_LENGTH) return 10;

  for (size_t offset = 0; offset < length; offset += VECTOR_LENGTH) {
    const uint8_t *vector = witness + offset;
    brant_fixed_curve terms;
    uint64_t reserve;
    if (brant_fixed_curve_decode(vector, BRANT_FIXED_CURVE_TERMS_LENGTH, &terms) ||
        brant_fixed_curve_reserve(&terms, read_le(vector + BRANT_FIXED_CURVE_TERMS_LENGTH, 16), &reserve)) return 11;
    if (reserve != read_le(vector + BRANT_FIXED_CURVE_TERMS_LENGTH + 16, 8)) return 12;
  }
  return 0;
}
