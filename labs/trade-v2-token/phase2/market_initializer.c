#include "market_cells.h"
#include "fixed_curve.h"
#include "custody_transition.h"
#include "market_fees.h"
#include "phase2_codes.h"

enum {
  SCRIPT_HEADER_LENGTH = 53,
  MARKET_ARGS_LENGTH = BRANT_FIXED_CURVE_TERMS_LENGTH + 32,
  ISSUER_ARGS_LENGTH = 36 + 32,
};
static uint8_t witness[BRANT_CUSTODY_MAX_WITNESS];

static int initial_marker(size_t index, const uint8_t owner[32], const uint8_t asset[32],
                          uint8_t script_hash[32]) {
  static const uint8_t type_id[32] = {
    [25] = 'T', [26] = 'Y', [27] = 'P', [28] = 'E', [29] = '_', [30] = 'I', [31] = 'D',
  };
  uint8_t script[SCRIPT_HEADER_LENGTH + 32], data[BRANT_MARKER_DATA_LENGTH];
  uint64_t length = sizeof(script);
  return !ckb_load_cell_by_field(script, &length, 0, index, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_TYPE) &&
    length == sizeof(script) && script[48] == 1 && !memcmp(script + 16, type_id, 32) &&
    !minted_id(script + SCRIPT_HEADER_LENGTH, index) &&
    !field(script_hash, 32, index, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_TYPE_HASH) &&
    lock_is(index, CKB_SOURCE_OUTPUT, owner) &&
    !bytes(data, sizeof(data), index, CKB_SOURCE_OUTPUT) &&
    !memcmp(data, owner, 32) && !memcmp(data + 32, asset, 32);
}

// The plain xUDT invokes this owner validator in enhanced-owner mode.
// The consumed creator outpoint commits the market identity and the two Type IDs.
__attribute__((visibility("default")))
int validate(int mode, size_t index, const uint8_t *args, size_t args_length) {
  const int inputs = count_cells(CKB_SOURCE_INPUT);
  uint8_t input[44], creator[32], asset[32], market[32], custody[32];
  uint64_t length = sizeof(input);
  if (mode || index || args_length != ISSUER_ARGS_LENGTH || inputs < 1 ||
      count_cells(CKB_SOURCE_OUTPUT) != 5 || !phase2_wallet_group(0, inputs, 4, creator) ||
      ckb_load_input(input, &length, 0, 0, CKB_SOURCE_INPUT) || length != sizeof(input) ||
      memcmp(input + 8, args, 36)) return 1;
  length = sizeof(asset);
  if (ckb_load_script_hash(asset, &length, 0) || length != sizeof(asset) ||
      !type_is(0, CKB_SOURCE_OUTPUT, asset) || !type_is(2, CKB_SOURCE_OUTPUT, asset) ||
      field(market, 32, 0, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_LOCK_HASH) ||
      memcmp(market, args + 36, 32) ||
      field(custody, 32, 2, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_LOCK_HASH)) return 2;

  uint8_t market_script[SCRIPT_HEADER_LENGTH + MARKET_ARGS_LENGTH + FEE_TERMS_LENGTH], market_marker[32], custody_marker[32];
  length = sizeof(market_script);
  if (ckb_load_cell_by_field(market_script, &length, 0, 0, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_LOCK) ||
      (length != sizeof(market_script) && length != SCRIPT_HEADER_LENGTH + MARKET_ARGS_LENGTH) || market_script[48] != 2 ||
      memcmp(market_script + 16, BRANT_PHASE2_MARKET_CODE, 32) ||
      !initial_marker(1, market, asset, market_marker) || !initial_marker(3, custody, asset, custody_marker)) return 3;
  const uint8_t *market_args = market_script + SCRIPT_HEADER_LENGTH;
  const int has_fees = length == sizeof(market_script);
#ifdef BRANT_COLLECTOR_FEES
  if (has_fees) return 3;
#endif
  brant_fixed_curve terms;
  fee_terms fees;
  if (brant_fixed_curve_decode(market_args, BRANT_FIXED_CURVE_TERMS_LENGTH, &terms) ||
      (has_fees && fee_load_terms(market_args + MARKET_ARGS_LENGTH, &fees)) ||
      memcmp(market_args + BRANT_FIXED_CURVE_TERMS_LENGTH, market_marker, 32)) return 3;

  uint8_t custody_script[SCRIPT_HEADER_LENGTH + BRANT_CUSTODY_DOMAIN_LENGTH], header[208], genesis[32];
  length = sizeof(header);
  if (ckb_load_header(header, &length, 0, 0, CKB_SOURCE_HEADER_DEP) ||
      length != sizeof(header) || rd(header + 16)) return 4;
  blake2b_state digest;
  ckb_blake2b_init(&digest, 32);
  blake2b_update(&digest, header, length);
  blake2b_final(&digest, genesis, 32);
  length = sizeof(custody_script);
  if (ckb_load_cell_by_field(custody_script, &length, 0, 2, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_LOCK) ||
      length != sizeof(custody_script) || custody_script[48] != 2 ||
      memcmp(custody_script + 16, BRANT_PHASE2_CUSTODY_CODE, 32)) return 4;
  const uint8_t *domain = custody_script + SCRIPT_HEADER_LENGTH;
  if (memcmp(domain, market, 32) || memcmp(domain + 32, asset, 32) ||
      memcmp(domain + 64, genesis, 32) || memcmp(domain + 96, custody_marker, 32)) return 4;

  uint8_t inventory[BRANT_ASSET_STATE_LENGTH + FEE_STATE_LENGTH], state[BRANT_CUSTODY_CELL_LENGTH];
  if (bytes(inventory, has_fees ? sizeof(inventory) : BRANT_ASSET_STATE_LENGTH, 0, CKB_SOURCE_OUTPUT) ||
      bytes(state, sizeof(state), 2, CKB_SOURCE_OUTPUT) ||
      memcmp(inventory + 16, custody_marker, 32)) return 5;
  const __uint128_t unsold = phase2_amount(inventory), sold = phase2_amount(state);
  if (unsold > terms.supply || terms.supply - unsold != sold) return 5;
  uint64_t reserve, capacity, occupied;
  if (brant_fixed_curve_reserve(&terms, sold, &reserve) || (sold && !reserve)) return 5;
  fee_state initial = {0}, empty_fees = {0};
  if (has_fees &&
      (fee_load_state(inventory + BRANT_ASSET_STATE_LENGTH, &fees, &initial) ||
       !fee_accrual_matches(&fees, &empty_fees, &initial, reserve))) return 5;
  if (
      field(&occupied, 8, 0, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_OCCUPIED_CAPACITY) ||
      terms.capacity_floor < occupied || phase2_capacity(0, CKB_SOURCE_OUTPUT, &capacity) ||
      capacity != (__uint128_t)terms.capacity_floor + reserve + fee_total(&initial)) return 5;

  const uint8_t empty[BRANT_CUSTODY_CELL_LENGTH] = {0};
  if (!sold) return memcmp(state, empty, sizeof(empty)) ? 6 : 0;
  length = sizeof(witness);
  brant_custody_transition transition;
  if (ckb_load_witness(witness, &length, 0, inputs, CKB_SOURCE_INPUT) ||
      brant_custody_verify(domain, empty, state, witness, length, &transition) ||
      transition.operation != 0 || transition.extra_length ||
      memcmp(transition.entries, creator, 32)) return 6;
  return 0;
}

int main(void) { return 7; }
