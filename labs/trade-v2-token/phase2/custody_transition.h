#ifndef BRANT_PHASE2_CUSTODY_TRANSITION_H
#define BRANT_PHASE2_CUSTODY_TRANSITION_H

#include "blake2b.h"
#include "ckb_syscalls.h"
#include <string.h>
#include "../gate2/vendor/ckb_smt.h"

enum {
  BRANT_CUSTODY_DOMAIN_LENGTH = 128,
  BRANT_CUSTODY_CELL_LENGTH = 48,
  BRANT_CUSTODY_MAX_WITNESS = 65536,
  BRANT_CUSTODY_MAX_UPDATES = 16,
  BRANT_CUSTODY_HEADER_LENGTH = 12,
  BRANT_CUSTODY_UPDATE_LENGTH = 96,
  BRANT_CUSTODY_MAX_EXTRA = 2048,
};

typedef struct {
  __uint128_t balance;
  uint64_t revision;
  uint8_t status;
} brant_custody_leaf;

typedef struct {
  uint8_t operation;
  uint8_t count;
  const uint8_t *entries;
  const uint8_t *extra;
  size_t extra_length;
} brant_custody_transition;

static __uint128_t brant_custody_le(const uint8_t *bytes, size_t length) {
  __uint128_t result = 0;
  while (length) result = (result << 8) | bytes[--length];
  return result;
}

static int brant_custody_decode_leaf(const uint8_t bytes[32], brant_custody_leaf *leaf) {
  for (size_t i = 25; i < 32; i++) if (bytes[i]) return 1;
  leaf->balance = brant_custody_le(bytes, 16);
  leaf->revision = (uint64_t)brant_custody_le(bytes + 16, 8);
  leaf->status = bytes[24];
  switch (leaf->status) {
    case 0: return leaf->balance != 0 || leaf->revision != 0;
    case 1: return leaf->balance == 0;
    case 2: return leaf->balance != 0 || leaf->revision == 0;
    default: return 1;
  }
}

static int brant_custody_revision_ok(
    const brant_custody_leaf *old, const brant_custody_leaf *next, uint8_t operation) {
  if (operation == 0) return !old->status && next->status == 1 && next->revision == 0;
  if (!old->status) return next->status == 1 && next->revision == 1;
  return next->status && old->revision != UINT64_MAX && next->revision == old->revision + 1;
}

static void brant_custody_key(const uint8_t domain[BRANT_CUSTODY_DOMAIN_LENGTH],
                              const uint8_t owner[32], uint8_t out[32]) {
  static const uint8_t prefix[] = "BRANT-PHASE2-XUDT-OWNER-KEY-v1";
  blake2b_state hash;
  ckb_blake2b_init(&hash, 32);
  blake2b_update(&hash, prefix, sizeof(prefix) - 1);
  blake2b_update(&hash, domain, BRANT_CUSTODY_DOMAIN_LENGTH);
  blake2b_update(&hash, owner, 32);
  blake2b_final(&hash, out, 32);
}

static int brant_custody_key_before(const uint8_t a[32], const uint8_t b[32]) {
  for (size_t i = 32; i > 0; i--) {
    if (a[i - 1] != b[i - 1]) return a[i - 1] < b[i - 1];
  }
  return 0;
}

// Verifies the state encoding, revisions, entitlement total and two roots.
// The caller supplies the canonical input and output cell data and enforces
// each operation's authorization, asset identity and accompanying settlement.
static int brant_custody_verify(
    const uint8_t domain[BRANT_CUSTODY_DOMAIN_LENGTH],
    const uint8_t before[BRANT_CUSTODY_CELL_LENGTH],
    const uint8_t after[BRANT_CUSTODY_CELL_LENGTH],
    const uint8_t *witness, size_t length, brant_custody_transition *transition) {
  if (length < BRANT_CUSTODY_HEADER_LENGTH || length > BRANT_CUSTODY_MAX_WITNESS ||
      memcmp(witness, "B2SM", 4) || witness[4] != 1 || witness[5] > 8 || witness[7]) return 1;
  const uint8_t operation = witness[5];
  const uint8_t count = witness[6];
  if (!count || count > BRANT_CUSTODY_MAX_UPDATES || (!operation && count != 1)) return 1;
  const size_t proof_start = BRANT_CUSTODY_HEADER_LENGTH + count * BRANT_CUSTODY_UPDATE_LENGTH;
  const size_t proof_length = (size_t)brant_custody_le(witness + 8, 4);
  if (proof_start > length || !proof_length || proof_length > length - proof_start ||
      length - proof_start - proof_length > BRANT_CUSTODY_MAX_EXTRA) return 1;

  smt_pair_t old_pairs[BRANT_CUSTODY_MAX_UPDATES], new_pairs[BRANT_CUSTODY_MAX_UPDATES];
  __uint128_t unchanged = brant_custody_le(before, 16), added = 0;
  const __uint128_t limit = ~(__uint128_t)0;
  if (!operation) {
    for (size_t i = 0; i < BRANT_CUSTODY_CELL_LENGTH; i++) if (before[i]) return 2;
  }
  for (size_t i = 0; i < count; i++) {
    const uint8_t *entry = witness + BRANT_CUSTODY_HEADER_LENGTH + i * BRANT_CUSTODY_UPDATE_LENGTH;
    brant_custody_leaf old, next;
    if (brant_custody_decode_leaf(entry + 32, &old) ||
        brant_custody_decode_leaf(entry + 64, &next) ||
        !brant_custody_revision_ok(&old, &next, operation)) return 2;
    if (unchanged < old.balance || limit - added < next.balance) return 3;
    unchanged -= old.balance;
    added += next.balance;
    brant_custody_key(domain, entry, old_pairs[i].key);
    if (i && !brant_custody_key_before(old_pairs[i - 1].key, old_pairs[i].key)) return 4;
    memcpy(new_pairs[i].key, old_pairs[i].key, 32);
    memcpy(old_pairs[i].value, entry + 32, 32);
    memcpy(new_pairs[i].value, entry + 64, 32);
    old_pairs[i].order = new_pairs[i].order = (uint32_t)i;
  }
  if (limit - unchanged < added || unchanged + added != brant_custody_le(after, 16)) return 3;

  const smt_state_t old_state = { .pairs = old_pairs, .len = count, .capacity = count };
  const smt_state_t new_state = { .pairs = new_pairs, .len = count, .capacity = count };
  const uint8_t *proof = witness + proof_start;
  if (smt_verify(before + 16, &old_state, proof, proof_length) ||
      smt_verify(after + 16, &new_state, proof, proof_length)) return 5;

  *transition = (brant_custody_transition) {
    .operation = operation,
    .count = count,
    .entries = witness + BRANT_CUSTODY_HEADER_LENGTH,
    .extra = proof + proof_length,
    .extra_length = length - proof_start - proof_length,
  };
  return 0;
}

#endif
