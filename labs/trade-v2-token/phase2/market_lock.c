#include "market_cells.h"
#include "fixed_curve.h"
#include "market_fees.h"
#include "phase2_codes.h"
#ifdef BRANT_COLLECTOR_FEES
#include "collector_fee_policy.h"
#include "launch_collector_route.h"
#endif

enum {
  MARKET_ARGS_LENGTH = BRANT_FIXED_CURVE_TERMS_LENGTH + 32,
  SCRIPT_HEADER_LENGTH = 53,
  CUSTODY_ARGS_LENGTH = 128,
};

int main(void) {
  uint8_t script[SCRIPT_HEADER_LENGTH + MARKET_ARGS_LENGTH + FEE_TERMS_LENGTH], self[32], asset[32];
  uint64_t size = sizeof(script);
  if (ckb_load_script(script, &size, 0) ||
      (size != sizeof(script) && size != SCRIPT_HEADER_LENGTH + MARKET_ARGS_LENGTH)) return 1;
  const int has_fees = size == sizeof(script);
  size = sizeof(self);
  if (ckb_load_script_hash(self, &size, 0) || size != sizeof(self)) return 1;
  const uint8_t *args = script + SCRIPT_HEADER_LENGTH;
  brant_fixed_curve terms;
  if (brant_fixed_curve_decode(args, BRANT_FIXED_CURVE_TERMS_LENGTH, &terms)) return 2;
  fee_terms fees;
  if (has_fees && fee_load_terms(args + MARKET_ARGS_LENGTH, &fees)) return 2;

#ifdef BRANT_COLLECTOR_FEES
  uint8_t route[LAUNCH_ROUTE_SIZE];
  const int inputs = launch_cell_count(CKB_SOURCE_INPUT), outputs = launch_cell_count(CKB_SOURCE_OUTPUT);
  const int claim = 0, wallet_index = launch_route(inputs, route), change = 4;
  if (has_fees || wallet_index < 0 || outputs < 5) return 3;
#else
  const int inputs = count_cells(CKB_SOURCE_INPUT), outputs = count_cells(CKB_SOURCE_OUTPUT);
  const int claim = has_fees && inputs >= 3 && outputs == 3;
  const int wallet_index = claim ? 2 : 4, change = wallet_index;
  if (!claim && (inputs < 5 || outputs != 5)) return 3;
#endif
  uint8_t owner[32];
  if (!phase2_wallet_group(wallet_index, inputs, change, owner) ||
      !phase2_only_lock_cells(self, CKB_SOURCE_INPUT, inputs, 0, 1) ||
      !phase2_only_lock_cells(self, CKB_SOURCE_OUTPUT, outputs, 0, 1)) return 3;

  uint8_t inventory_in[BRANT_ASSET_STATE_LENGTH + FEE_STATE_LENGTH], inventory_out[BRANT_ASSET_STATE_LENGTH + FEE_STATE_LENGTH];
#ifdef BRANT_COLLECTOR_FEES
  const size_t state_length = BRANT_ASSET_STATE_LENGTH + 4;
  uint64_t old_length = state_length;
  if (ckb_load_cell_data(inventory_in, &old_length, 0, 0, CKB_SOURCE_INPUT) ||
      (old_length != BRANT_ASSET_STATE_LENGTH && old_length != state_length)) return 4;
#else
  const size_t state_length = has_fees ? sizeof(inventory_in) : BRANT_ASSET_STATE_LENGTH;
  const size_t old_length = state_length;
#endif
  if (field(asset, 32, 0, CKB_SOURCE_INPUT, CKB_CELL_FIELD_TYPE_HASH) ||
      !phase2_lineage_cell(0, CKB_SOURCE_INPUT, self, asset, inventory_in, old_length) ||
      !phase2_lineage_cell(0, CKB_SOURCE_OUTPUT, self, asset, inventory_out, state_length) ||
      !phase2_marker(1, self, args + BRANT_FIXED_CURVE_TERMS_LENGTH, asset) ||
      memcmp(inventory_in + 16, inventory_out + 16, 32)) return 4;

  const __uint128_t before = phase2_amount(inventory_in), after = phase2_amount(inventory_out);
  if (before > terms.supply || after > terms.supply) return 7;
  fee_state fee_before = {0}, fee_after = {0};
  if (has_fees &&
      (fee_load_state(inventory_in + BRANT_ASSET_STATE_LENGTH, &fees, &fee_before) ||
       fee_load_state(inventory_out + BRANT_ASSET_STATE_LENGTH, &fees, &fee_after))) return 8;
  uint64_t reserve_before, reserve_after, capacity_before, capacity_after;
  if (brant_fixed_curve_reserve(&terms, terms.supply - before, &reserve_before) ||
      brant_fixed_curve_reserve(&terms, terms.supply - after, &reserve_after) ||
      phase2_capacity(0, CKB_SOURCE_INPUT, &capacity_before) ||
      phase2_capacity(0, CKB_SOURCE_OUTPUT, &capacity_after) ||
      capacity_before != (__uint128_t)terms.capacity_floor + reserve_before + fee_total(&fee_before) ||
      capacity_after != (__uint128_t)terms.capacity_floor + reserve_after + fee_total(&fee_after)) return 8;
  if (claim) return before == after && fee_claim_matches(&fees, &fee_before, &fee_after, owner) ? 0 : 9;
  if (before == after || reserve_before == reserve_after) return 8;
  const uint64_t gross = reserve_before > reserve_after ? reserve_before - reserve_after : reserve_after - reserve_before;
  if (has_fees && !fee_accrual_matches(&fees, &fee_before, &fee_after, gross)) return 9;
#ifdef BRANT_COLLECTOR_FEES
  const uint32_t volume = old_length == state_length ? launch_volume(inventory_in + BRANT_ASSET_STATE_LENGTH) : 0;
  if (volume >= LAUNCH_VOLUME_MOD || launch_volume(inventory_out + BRANT_ASSET_STATE_LENGTH) !=
      (volume + gross % LAUNCH_VOLUME_MOD) % LAUNCH_VOLUME_MOD ||
      !pay_collector_fees(0, route + 4, volume, (__uint128_t)volume + gross)) return 16;
#endif

  uint8_t custody_script[SCRIPT_HEADER_LENGTH + CUSTODY_ARGS_LENGTH], custody_lock[32];
  size = sizeof(custody_script);
  if (ckb_load_cell_by_field(custody_script, &size, 0, 2, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK) ||
      size != sizeof(custody_script) || custody_script[48] != 2 ||
      memcmp(custody_script + 16, BRANT_PHASE2_CUSTODY_CODE, 32)) return 5;
  const uint8_t *custody_domain = custody_script + SCRIPT_HEADER_LENGTH;
  if (memcmp(custody_domain, self, 32) || memcmp(custody_domain + 32, asset, 32) ||
      memcmp(custody_domain + 96, inventory_in + 16, 32) ||
      field(custody_lock, 32, 2, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK_HASH)) return 5;

  uint8_t custody_in[BRANT_ASSET_STATE_LENGTH], custody_out[BRANT_ASSET_STATE_LENGTH];
  if (!phase2_lineage_cell(2, CKB_SOURCE_INPUT, custody_lock, asset, custody_in, sizeof(custody_in)) ||
      !phase2_lineage_cell(2, CKB_SOURCE_OUTPUT, custody_lock, asset, custody_out, sizeof(custody_out)) ||
      !phase2_marker(3, custody_lock, inventory_in + 16, asset) ||
      !phase2_same_capacity(2, CKB_SOURCE_INPUT, 2)) return 6;

  const __uint128_t custody_before = phase2_amount(custody_in), custody_after = phase2_amount(custody_out);
  if (custody_before > terms.supply - before || custody_after > terms.supply - after) return 7;
  if (after < before) {
    if (custody_after < custody_before || custody_after - custody_before != before - after) return 7;
  } else {
    if (custody_after > custody_before || custody_before - custody_after != after - before) return 7;
  }

  return 0;
}
