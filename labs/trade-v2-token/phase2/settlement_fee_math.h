#ifndef BRANT_SETTLEMENT_FEE_MATH_H
#define BRANT_SETTLEMENT_FEE_MATH_H

#include <stdint.h>

enum { SETTLEMENT_BPS = 10000 };

typedef struct {
  uint64_t platform, community;
  uint16_t fee_carry, community_carry;
} settlement_fee_delta;

static uint64_t apportioned(uint64_t value, uint16_t rate, uint16_t carry, uint16_t *next_carry) {
  const uint64_t remainder = (value % SETTLEMENT_BPS) * rate + carry;
  *next_carry = remainder % SETTLEMENT_BPS;
  return (value / SETTLEMENT_BPS) * rate + remainder / SETTLEMENT_BPS;
}

static int settlement_fee(uint64_t gross, uint16_t rate, uint16_t community_share,
                          uint16_t fee_carry, uint16_t community_carry, settlement_fee_delta *delta) {
  if (!gross || rate > SETTLEMENT_BPS || community_share > SETTLEMENT_BPS || fee_carry >= SETTLEMENT_BPS ||
      community_carry >= SETTLEMENT_BPS || (!rate && fee_carry) || (!community_share && community_carry)) return 1;
  const uint64_t fee = apportioned(gross, rate, fee_carry, &delta->fee_carry);
  delta->community = apportioned(fee, community_share, community_carry, &delta->community_carry);
  delta->platform = fee - delta->community;
  return 0;
}

#endif
