#ifndef BRANT_COLLECTOR_FEE_POLICY_H
#define BRANT_COLLECTOR_FEE_POLICY_H

#include "fee_collector.h"
#include "community_registration.h"
#include "settlement_fee_math.h"
#include "fee_candidate_pins.h"

enum { FEE_ROUTE_SIZE = 40 };

static int signed_route(size_t payer, const uint8_t route[FEE_ROUTE_SIZE]) {
  size_t index = 0;
  for (;; index++) {
    uint64_t capacity;
    const int status = phase2_capacity(index, CKB_SOURCE_INPUT, &capacity);
    if (status == CKB_INDEX_OUT_OF_BOUND) break;
    if (status) return 0;
  }
  int found = 0;
  for (;; index++) {
    uint8_t record[8 + FEE_ROUTE_SIZE];
    uint64_t size = sizeof(record);
    const int status = ckb_load_witness(record, &size, 0, index, CKB_SOURCE_INPUT);
    if (status == CKB_INDEX_OUT_OF_BOUND) return found;
    if (status) return 0;
    if (size != sizeof(record) || memcmp(record, "BRF1", 4) || collector_index(record + 4) != payer) continue;
    if (found || memcmp(record + 8, route, FEE_ROUTE_SIZE)) return 0;
    found = 1;
  }
}

static int active_registration(const uint8_t registry[32], const uint8_t beneficiary[32]) {
  for (size_t index = 0; ; index++) {
    uint8_t type[32];
    const int status = field(type, sizeof(type), index, CKB_SOURCE_CELL_DEP, CKB_CELL_FIELD_TYPE_HASH);
    if (status == CKB_ITEM_MISSING) continue;
    if (status) return 0;
    if (!memcmp(registry, type, sizeof(type))) return community_payout_is(COMMUNITY_REGISTRATION_CODE, index, beneficiary);
  }
}

static __uint128_t fee_divide(__uint128_t n, uint32_t divisor, uint32_t *remainder) {
  __uint128_t quotient = 0;
  uint64_t carry = 0;
  uint32_t limbs[4];
  memcpy(limbs, &n, sizeof(limbs));
  for (int limb = 3; limb >= 0; limb--) {
    const uint64_t part = (carry << 32) | limbs[limb];
    quotient = (quotient << 32) | (part / divisor);
    carry = part % divisor;
  }
  *remainder = (uint32_t)carry;
  return quotient;
}

static int pay_collector_fees(size_t payer, const uint8_t *route, __uint128_t gross_before, __uint128_t gross_after) {
  if (!signed_route(payer, route)) return 0;
  uint32_t old_residue, ignored;
  fee_divide(gross_before, SETTLEMENT_BPS * SETTLEMENT_BPS, &old_residue);
  const uint64_t scaled = (uint64_t)old_residue * FEE_RATE;
  const uint64_t community_carry = scaled / SETTLEMENT_BPS * COMMUNITY_SHARE % SETTLEMENT_BPS;
  const __uint128_t fee = fee_divide((gross_after - gross_before) * FEE_RATE + scaled % SETTLEMENT_BPS, SETTLEMENT_BPS, &ignored);
  const __uint128_t community_fee = fee_divide(fee * COMMUNITY_SHARE + community_carry, SETTLEMENT_BPS, &ignored);
  if (fee > UINT64_MAX) return 0;
  uint64_t platform = (uint64_t)(fee - community_fee);
  const uint64_t share = (uint64_t)community_fee;
  const uint32_t platform_input = collector_index(route), community_input = collector_index(route + 4);
  const uint8_t *registration = route + 8;
  const uint8_t zero[32] = {0};
  uint8_t beneficiary[32];
  if (memcmp(registration, zero, sizeof(zero))) {
    if (!share || community_input == UINT32_MAX || !collector_identity(community_input, FEE_COLLECTOR_CODE, beneficiary) ||
        !active_registration(registration, beneficiary) ||
        !collector_credit(community_input, payer, 1, share)) return 0;
  } else {
    if (community_input != UINT32_MAX) return 0;
    platform += share;
  }
  if (!platform) return platform_input == UINT32_MAX;
  return collector_identity(platform_input, FEE_COLLECTOR_CODE, beneficiary) && !memcmp(beneficiary, PLATFORM_BENEFICIARY, 32) &&
    collector_credit(platform_input, payer, 0, platform);
}

#endif
