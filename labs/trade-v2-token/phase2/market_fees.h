#ifndef BRANT_PHASE2_MARKET_FEES_H
#define BRANT_PHASE2_MARKET_FEES_H

#include "market_cells.h"

enum { FEE_TERMS_LENGTH = 137, FEE_STATE_LENGTH = 36, FEE_SLOTS = 4, RATE_SCALE = 10000, MAX_FEE_BPS = 100 };
typedef struct { const uint8_t *owners[FEE_SLOTS]; uint16_t weights[FEE_SLOTS]; uint16_t rate; } fee_terms;
typedef struct { uint16_t carry, cursor; uint64_t owed[FEE_SLOTS]; } fee_state;

static uint16_t fee_u16(const uint8_t *bytes) { return (uint16_t)bytes[0] | ((uint16_t)bytes[1] << 8); }

static int fee_load_terms(const uint8_t *data, fee_terms *terms) {
  if (data[0] != 1) return 1;
  uint32_t total = 0;
  const uint8_t zero[32] = {0};
  for (size_t i = 0; i < FEE_SLOTS; i++) {
    terms->owners[i] = data + 1 + i * 34;
    const uint16_t weight = fee_u16(terms->owners[i] + 32);
    if ((!weight) != (!memcmp(zero, terms->owners[i], 32))) return 1;
    for (size_t j = 0; weight && j < i; j++) {
      if (!memcmp(terms->owners[i], terms->owners[j], 32)) return 1;
    }
    terms->weights[i] = weight;
    total += weight;
  }
  if (!total || total > MAX_FEE_BPS) return 1;
  terms->rate = (uint16_t)total;
  return 0;
}

static int fee_load_state(const uint8_t *data, const fee_terms *terms, fee_state *state) {
  state->carry = fee_u16(data);
  state->cursor = fee_u16(data + 2);
  if (state->carry >= RATE_SCALE || state->cursor >= terms->rate) return 1;
  for (size_t i = 0; i < FEE_SLOTS; i++) {
    state->owed[i] = rd(data + 4 + 8 * i);
    if (!terms->weights[i] && state->owed[i]) return 1;
  }
  return 0;
}

static __uint128_t fee_total(const fee_state *state) {
  __uint128_t total = 0;
  for (size_t i = 0; i < FEE_SLOTS; i++) total += state->owed[i];
  return total;
}

static uint16_t interval_overlap(uint16_t a, uint16_t b, uint16_t c, uint16_t d) {
  const uint16_t start = a > c ? a : c;
  const uint16_t end = b < d ? b : d;
  return end > start ? end - start : 0;
}

static int fee_accrual_matches(const fee_terms *terms, const fee_state *before, const fee_state *after,
                               uint64_t gross) {
  // Split before multiplying to keep all division native to RV64.
  const uint64_t scaled_remainder = gross % RATE_SCALE * terms->rate + before->carry;
  const uint64_t fee = gross / RATE_SCALE * terms->rate + scaled_remainder / RATE_SCALE;
  const uint16_t end = before->cursor + (uint16_t)(fee % terms->rate);
  if (after->carry != scaled_remainder % RATE_SCALE || after->cursor != end % terms->rate) return 0;
  uint16_t start = 0;
  for (size_t i = 0; i < FEE_SLOTS; i++) {
    const uint16_t next = start + terms->weights[i];
    const uint64_t credit = fee / terms->rate * terms->weights[i] +
      interval_overlap(before->cursor, end, start, next) +
      interval_overlap(before->cursor, end, start + terms->rate, next + terms->rate);
    if (after->owed[i] < before->owed[i] || after->owed[i] - before->owed[i] != credit) return 0;
    start = next;
  }
  return 1;
}

static int fee_claim_matches(const fee_terms *terms, const fee_state *before, const fee_state *after,
                              const uint8_t owner[32]) {
  if (after->carry != before->carry || after->cursor != before->cursor) return 0;
  int claimed = 0;
  for (size_t i = 0; i < FEE_SLOTS; i++) {
    if (terms->weights[i] && !memcmp(terms->owners[i], owner, 32)) {
      if (after->owed[i] >= before->owed[i]) return 0;
      claimed = 1;
    } else if (after->owed[i] != before->owed[i]) return 0;
  }
  return claimed;
}

#endif
