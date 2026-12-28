#include <assert.h>
#include <stdint.h>
#include <string.h>

/* Exercise policy and serialization with simulated syscall responses.
 * Native signature execution is a separate test. */
#define LIMIT 128
#define CKB_SOURCE_INPUT 1
#define CKB_SOURCE_CELL_DEP 3
#define CKB_CELL_FIELD_DATA_HASH 1
#define CKB_CELL_FIELD_LOCK 2
#define CKB_CELL_FIELD_LOCK_HASH 3
#define CKB_INDEX_OUT_OF_BOUND 1

static uint8_t scripts[2][75], witness[256], deps[6][32], types[6][32];
static size_t deps_count;
static int secp;

static int ckb_load_cell_by_field(void *result, uint64_t *length, size_t offset,
                                  size_t index, size_t source, size_t field_id) {
  assert(!offset);
  if (source == CKB_SOURCE_CELL_DEP) {
    if (index >= deps_count) return CKB_INDEX_OUT_OF_BOUND;
    assert(field_id == CKB_CELL_FIELD_DATA_HASH && *length == 32);
    memcpy(result, deps[index], 32);
  } else {
    assert(source == CKB_SOURCE_INPUT && field_id == CKB_CELL_FIELD_LOCK);
    assert(index < 2 && *length == 75);
    memcpy(result, scripts[index], 75);
  }
  return 0;
}

static int field(void *result, size_t length, size_t index, size_t source, size_t field_id) {
  if (field_id == CKB_CELL_FIELD_LOCK_HASH) {
    memset(result, 1, length);
    return 0;
  }
  uint64_t size = length;
  return ckb_load_cell_by_field(result, &size, 0, index, source, field_id);
}

static int ckb_load_witness(void *result, uint64_t *length, size_t offset,
                            size_t index, size_t source) {
  assert(!offset && source == CKB_SOURCE_INPUT);
  if (index != 0 || *length < sizeof(witness)) return 1;
  *length = sizeof(witness);
  memcpy(result, witness, sizeof(witness));
  return 0;
}

static int type_is(size_t index, size_t source, const uint8_t *type) {
  return source == CKB_SOURCE_CELL_DEP && index < deps_count &&
         !memcmp(type, types[index], 32);
}

static int lock_is(size_t index, size_t source, const uint8_t *hash) {
  return index == 0 && source == CKB_SOURCE_INPUT && hash[0] == 1;
}

static int standard_owner(size_t index, size_t source) {
  return secp && index == 0 && source == CKB_SOURCE_INPUT;
}

#include "owner_profiles.h"

static void setup(const uint8_t dep_types[][32], const uint8_t pins[][32], size_t count,
                  uint8_t first, uint8_t second) {
  memset(scripts, 0, sizeof(scripts));
  memset(types, 0, sizeof(types));
  deps_count = count;
  memcpy(deps, pins, count * 32);
  memcpy(types, dep_types, count * 32);
  memcpy(scripts[1] + 16, dep_types[0], 32);
  scripts[1][48] = 1;
  scripts[1][49] = 22;
  scripts[1][53] = first;
  scripts[1][54] = second;
  memcpy(scripts[0], scripts[1], sizeof(scripts[0]));
}

int main(void) {
  secp = 1;
  assert(qualified_owner(0, CKB_SOURCE_INPUT));
  secp = 0;

  setup(BRANT_JOY_TYPES, joy_deps, sizeof(joy_deps) / 32, 0, 1);
  /* Mode bytes and issuer data only, no synthetic signature success claim. */
  const uint32_t header[] = {sizeof(witness), 16, 244, 244, 224};
  memcpy(witness, header, sizeof(header));
  witness[20] = 1;
  assert(qualified_owner(1, CKB_SOURCE_INPUT));
#ifdef BRANT_PUDGE_JOYID_CANDIDATE
  const uint8_t archived_primary[32] = {0xd2,0xc0,0xf2,0xf6,0x21,0xa3,0x37,0x00,0x7e,0x04,0x6f,0x0e,0xd6,0x5f,0x8f,0xe2,0x91,0x12,0xc3,0x2a,0x00,0xea,0x1e,0x43,0xc2,0xf8,0x05,0x9f,0xd4,0x2c,0xa6,0xd7};
  memcpy(deps[0], archived_primary, 32);
  assert(!qualified_owner(1, CKB_SOURCE_INPUT));
  setup(BRANT_JOY_TYPES, joy_deps, sizeof(joy_deps) / 32, 0, 1);
#endif
#ifdef BRANT_ISOLATED_JOYID
  memcpy(scripts[0]+16, joy_type, 32);
  memcpy(scripts[1]+16, joy_type, 32);
  assert(!qualified_owner(1, CKB_SOURCE_INPUT));
  setup(BRANT_JOY_TYPES, joy_deps, sizeof(joy_deps) / 32, 0, 1);
#endif
  witness[20] = 2;
  assert(!qualified_owner(1, CKB_SOURCE_INPUT));
  witness[20] = 1;
  witness[12] = 245;
  assert(!qualified_owner(1, CKB_SOURCE_INPUT));
  witness[12] = 244;
  deps[1][0] ^= 1;
  assert(!qualified_owner(1, CKB_SOURCE_INPUT));

  setup(omni_dep_types, omni_deps, sizeof(omni_deps) / 32, 0x12, 0);
  assert(qualified_owner(1, CKB_SOURCE_INPUT));
  memcpy(types[deps_count], omni_type, 32);
  memset(deps[deps_count++], 0, 32);
  assert(!qualified_owner(1, CKB_SOURCE_INPUT));
  --deps_count;
  for (int mode = 1; mode < 256; ++mode) {
    scripts[1][74] = (uint8_t)mode;
    assert(!qualified_owner(1, CKB_SOURCE_INPUT));
  }
  scripts[1][74] = 0;
  for (int identity = 0; identity < 256; ++identity) {
    scripts[1][53] = (uint8_t)identity;
    assert(qualified_owner(1, CKB_SOURCE_INPUT) == (identity == 0x12));
  }
  return 0;
}
