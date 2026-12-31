#include "market_cells.h"
#if defined(BRANT_COLLECTOR_FEES) && !defined(BRANT_ORDER_HELPERS_ONLY)
#include "collector_fee_policy.h"
#endif

enum {
  SCRIPT_HEADER = 53, OWNER = 2, ASSET = 34, TOTAL = 66, REMAINING = 82,
  PRICE = 98, PARENT = 106, SLOT = 142, ORDER_ARGS = 146,
  RECEIPT_PARENT = 34, RECEIPT_SLOT = 70, RECEIPT_ARGS = 74,
  ASK = 0, BID = 1, RECEIPT = 2, VERSION = 1, COMPACT = 2, COMPACT_ARGS = 34,
};

static const uint8_t xudt_data[] = {
  0x50,0xbd,0x8d,0x66,0x80,0xb8,0xb9,0xcf,0x98,0xb7,0x3f,0x3c,0x08,0xfa,0xf8,0xb2,
  0xa2,0x19,0x14,0x31,0x19,0x54,0x11,0x8a,0xd6,0x60,0x9b,0xe6,0xe7,0x8a,0x1b,0x95,
};
static const uint8_t xudt_pudge[] = {
  0x25,0xc2,0x9d,0xc3,0x17,0x81,0x1a,0x6f,0x6f,0x39,0x85,0xa7,0xa9,0xeb,0xc4,0x83,
  0x8b,0xd3,0x88,0xd1,0x9d,0x0f,0xee,0xcf,0x0b,0xcd,0x60,0xf6,0xc0,0x97,0x5b,0xb5,
};
static const uint8_t sudt_pudge[] = {
  0xc5,0xe5,0xdc,0xf2,0x15,0x92,0x5f,0x7e,0xf4,0xdf,0xaf,0x5f,0x4b,0x4f,0x10,0x5b,
  0xc3,0x21,0xc0,0x27,0x76,0xd6,0xe7,0xd5,0x2a,0x1d,0xb3,0xfc,0xd9,0xd0,0x11,0xa4,
};
static const uint8_t sudt_data[] = {
  0xe1,0xe3,0x54,0xd6,0xd6,0x43,0xad,0x42,0x72,0x4d,0x40,0x96,0x7e,0x33,0x49,0x84,
  0x53,0x4e,0x03,0x67,0x40,0x5c,0x5a,0xe4,0x2a,0x9d,0x7d,0x63,0xd7,0x7d,0xf4,0x19,
};

static uint32_t read_index(const uint8_t *data) {
  uint32_t value;
  memcpy(&value, data, 4);
  return value;
}

static void set_args_length(uint8_t *script, uint32_t length) {
  const uint32_t size = SCRIPT_HEADER + length;
  memcpy(script, &size, 4);
  memcpy(script + 49, &length, 4);
}

static int pinned_type(const uint8_t *type, const uint8_t *data) {
  int found = 0;
  for (size_t i = 0; ; i++) {
    uint8_t hash[32];
    const int status = field(hash, sizeof(hash), i, CKB_SOURCE_CELL_DEP, CKB_CELL_FIELD_TYPE_HASH);
    if (status == CKB_INDEX_OUT_OF_BOUND) return found;
    if (status == CKB_ITEM_MISSING) continue;
    if (status) return 0;
    if (!memcmp(type, hash, 32)) {
      if (field(hash, sizeof(hash), i, CKB_SOURCE_CELL_DEP, CKB_CELL_FIELD_DATA_HASH) || memcmp(hash, data, 32)) return 0;
      found = 1;
    }
  }
}

static int plain_token(size_t index, size_t source) {
  uint8_t script[SCRIPT_HEADER + 36];
  uint64_t size = sizeof(script);
  const uint8_t zero_flags[4] = {0};
  if (ckb_load_cell_by_field(script, &size, 0, index, source, CKB_CELL_FIELD_TYPE) ||
      (size != SCRIPT_HEADER + 32 && size != sizeof(script))) return 0;
  const uint8_t *code = script + 16;
  if ((script[48] == 2 && !memcmp(code, sudt_data, 32)) ||
      (script[48] == 1 && !memcmp(code, sudt_pudge, 32) && pinned_type(sudt_pudge, sudt_data))) {
    return size == SCRIPT_HEADER + 32;
  }
  if (!((script[48] == 2 && !memcmp(code, xudt_data, 32)) ||
      (script[48] == 1 && !memcmp(code, xudt_pudge, 32) && pinned_type(xudt_pudge, xudt_data)))) return 0;
  return size == SCRIPT_HEADER + 32 || !memcmp(script + SCRIPT_HEADER + 32, zero_flags, 4);
}

// The sum of u128 amounts needs more than 128 bits when cells are fragmented.
typedef struct { __uint128_t low; uint64_t carry; } amount_sum;
static int sum_asset(size_t source, const uint8_t *asset, amount_sum *sum) {
  for (size_t index = 0; ; index++) {
    uint8_t type[32], data[16];
    const int status = field(type, sizeof(type), index, source, CKB_CELL_FIELD_TYPE_HASH);
    if (status == CKB_INDEX_OUT_OF_BOUND) return 1;
    if (status == CKB_ITEM_MISSING) continue;
    if (status) return 0;
    if (memcmp(asset, type, sizeof(type))) continue;
    if (bytes(data, sizeof(data), index, source)) return 0;
    const __uint128_t previous = sum->low;
    sum->low += phase2_amount(data);
    sum->carry += sum->low < previous;
  }
}

static int preserves_asset(const uint8_t *asset) {
  amount_sum inputs = {0}, outputs = {0};
  return sum_asset(CKB_SOURCE_INPUT, asset, &inputs) && sum_asset(CKB_SOURCE_OUTPUT, asset, &outputs) &&
    inputs.low == outputs.low && inputs.carry == outputs.carry;
}

// Divide filled * price by total, retaining the remainder without a wide multiply.
// Each iteration extends the prefix of price by one bit. Remainders stay below total.
static uint64_t cumulative(__uint128_t filled, __uint128_t total, uint64_t price, int round_up) {
  if (filled == total) return price;
  __uint128_t remainder = 0;
  uint64_t quotient = 0;
  for (uint64_t bit = (uint64_t)1 << 63; bit; bit >>= 1) {
    quotient <<= 1;
    if (remainder >= total - remainder) {
      remainder -= total - remainder;
      quotient++;
    } else remainder += remainder;
    if (price & bit) {
      if (remainder >= total - filled) {
        remainder -= total - filled;
        quotient++;
      } else remainder += filled;
    }
  }
  return quotient + (round_up && remainder != 0);
}

static int matching_lock(uint32_t output, const uint8_t *expected, uint64_t size) {
  uint8_t lock[SCRIPT_HEADER + ORDER_ARGS];
  return !field(lock, size, output, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_LOCK) && !memcmp(lock, expected, size);
}

static void commitment(const uint8_t *opening, size_t size, uint8_t hash[32]) {
  blake2b_state state;
  blake2b_init(&state, 32);
  blake2b_update(&state, opening, size);
  blake2b_final(&state, hash, 32);
}

static int matching_output(uint32_t output, const uint8_t *script, uint32_t length, int compact) {
  if (!compact) return matching_lock(output, script, SCRIPT_HEADER + length);
  uint8_t encoded[SCRIPT_HEADER + COMPACT_ARGS];
  memcpy(encoded, script, SCRIPT_HEADER + 2);
  set_args_length(encoded, COMPACT_ARGS);
  encoded[SCRIPT_HEADER] = COMPACT;
  commitment(script + SCRIPT_HEADER, length, encoded + SCRIPT_HEADER + 2);
  return matching_lock(output, encoded, sizeof(encoded));
}

static int output_amount(uint32_t index, const uint8_t *asset, __uint128_t amount) {
  uint8_t data[16];
  return type_is(index, CKB_SOURCE_OUTPUT, asset) && !bytes(data, 16, index, CKB_SOURCE_OUTPUT) &&
    phase2_amount(data) == amount;
}

static int empty_output(uint32_t index) {
  return plain(index, CKB_SOURCE_OUTPUT) && !bytes(NULL, 0, index, CKB_SOURCE_OUTPUT);
}

#ifndef BRANT_ORDER_HELPERS_ONLY
static int spend(uint8_t *script, size_t index) {
  uint8_t *args = script + SCRIPT_HEADER;
  const int compact = args[0] == COMPACT;
  const size_t opening_size = args[1] == RECEIPT ? RECEIPT_ARGS : ORDER_ARGS;
  size_t fill_size = 25;
#ifdef BRANT_COLLECTOR_FEES
  fill_size += FEE_ROUTE_SIZE;
  uint8_t witness_args[20 + 25 + ORDER_ARGS + FEE_ROUTE_SIZE];
#else
  uint8_t witness_args[20 + 25 + ORDER_ARGS];
#endif
  uint64_t size = sizeof(witness_args);
  if (ckb_load_witness(witness_args, &size, 0, index, CKB_SOURCE_INPUT) || size < 20 ||
      size > sizeof(witness_args) || read_index(witness_args) != size || read_index(witness_args + 4) != 16 ||
      read_index(witness_args + 8) != size || read_index(witness_args + 12) != size ||
      read_index(witness_args + 16) != size - 20) return 2;
  const uint8_t *witness = witness_args + 20;
  size -= 20;
  if (compact) {
    if (size != 5 + opening_size && size != fill_size + opening_size) return 14;
    size -= opening_size;
    const uint8_t *opening = witness + (size == 5 ? size : 25);
    uint8_t hash[32];
    commitment(opening, opening_size, hash);
    if (opening[0] != VERSION || opening[1] != args[1] || memcmp(hash, args + 2, 32)) return 14;
    memcpy(args, opening, opening_size);
    set_args_length(script, opening_size);
  }
  // The chosen maker lock runs as a separate input group and authorizes this spend.
  if (size == 5 && witness[0] == 1) {
    const uint32_t authorizer = read_index(witness + 1);
    return authorizer != index && lock_is(authorizer, CKB_SOURCE_INPUT, args + OWNER) ? 0 : 3;
  }
  if (size != fill_size || witness[0] || args[1] == RECEIPT) return 4;

  const int ask = args[1] == ASK;
  const __uint128_t total = phase2_amount(args + TOTAL), remaining = phase2_amount(args + REMAINING);
  const __uint128_t quantity = phase2_amount(witness + 1);
  const uint64_t price = rd(args + PRICE);
  const uint32_t payment = read_index(witness + 17), successor = read_index(witness + 21);
  const int terminal = quantity == remaining;
  const int retain_proceeds = !terminal;
  if (!price || !quantity || quantity > remaining || remaining > total ||
      terminal != (successor == UINT32_MAX) || retain_proceeds != (payment == UINT32_MAX)) return 5;

  uint64_t capacity;
  if (phase2_capacity(index, CKB_SOURCE_INPUT, &capacity)) return 6;
  const uint64_t before = cumulative(total - remaining, total, price, ask);
  const uint64_t after = cumulative(total - remaining + quantity, total, price, ask);
  const uint64_t gross = after - before;
  const uint64_t reserve = ask ? before : price - before;
  if (!gross || (quantity < remaining && after == price) || capacity < reserve) return 7;
#ifdef BRANT_COLLECTOR_FEES
  if (!pay_collector_fees(index, witness + 25 + (compact ? opening_size : 0), before, after)) return 15;
#endif
  const uint64_t deposit = capacity - reserve;
  uint8_t data[16];
  const uint8_t *asset = args + ASSET;
  if (ask) {
    if (!type_is(index, CKB_SOURCE_INPUT, asset) || !plain_token(index, CKB_SOURCE_INPUT) ||
        bytes(data, 16, index, CKB_SOURCE_INPUT) || phase2_amount(data) != remaining ||
        (terminal && !empty_output(payment))) return 8;
  } else {
    const __uint128_t earned = total - remaining;
    if (earned) {
      if (!type_is(index, CKB_SOURCE_INPUT, asset) || bytes(data, 16, index, CKB_SOURCE_INPUT) ||
          phase2_amount(data) != earned) return 8;
    } else if (!plain(index, CKB_SOURCE_INPUT) || bytes(NULL, 0, index, CKB_SOURCE_INPUT)) return 8;
    const uint32_t token_output = terminal ? payment : successor;
    if (!output_amount(token_output, asset, earned + quantity) || !plain_token(token_output, CKB_SOURCE_OUTPUT)) return 8;
  }
  if (!preserves_asset(asset)) return 9;

  uint8_t parent[36];
  size = sizeof(parent);
  if (ckb_load_input_by_field(parent, &size, 0, index, CKB_SOURCE_INPUT, CKB_INPUT_FIELD_OUT_POINT) ||
      size != sizeof(parent)) return 10;
  if (!retain_proceeds) {
    uint8_t receipt[SCRIPT_HEADER + RECEIPT_ARGS];
    memcpy(receipt, script, SCRIPT_HEADER + 34);
    set_args_length(receipt, RECEIPT_ARGS);
    receipt[SCRIPT_HEADER + 1] = RECEIPT;
    memcpy(receipt + SCRIPT_HEADER + RECEIPT_PARENT, parent, sizeof(parent));
    memcpy(receipt + SCRIPT_HEADER + RECEIPT_SLOT, &payment, 4);
    const __uint128_t due = ask ? (__uint128_t)capacity + gross : terminal ? deposit : 0;
    uint64_t payment_capacity;
    if (phase2_capacity(payment, CKB_SOURCE_OUTPUT, &payment_capacity) ||
        payment_capacity < due || !matching_output(payment, receipt, RECEIPT_ARGS, compact)) return 11;
    if (terminal) return 0;
  }

  const __uint128_t next = remaining - quantity;
  memcpy(args + REMAINING, &next, 16);
  memcpy(args + PARENT, parent, sizeof(parent));
  memcpy(args + SLOT, &successor, 4);
  uint64_t successor_capacity;
  if (!matching_output(successor, script, ORDER_ARGS, compact) ||
      phase2_capacity(successor, CKB_SOURCE_OUTPUT, &successor_capacity) ||
      successor_capacity != (ask ? (__uint128_t)capacity + gross : capacity - gross)) return 12;
  return !ask || output_amount(successor, asset, next) ? 0 : 13;
}

int main(void) {
  uint8_t script[SCRIPT_HEADER + ORDER_ARGS], self[32];
  uint64_t size = sizeof(script);
  if (ckb_load_script(script, &size, 0) || size < SCRIPT_HEADER + 2 || size > sizeof(script) || script[48] != 2) return 1;
  const uint8_t version = script[SCRIPT_HEADER];
  const uint8_t mode = script[SCRIPT_HEADER + 1];
  const size_t length = SCRIPT_HEADER + (version == COMPACT ? COMPACT_ARGS : mode == RECEIPT ? RECEIPT_ARGS : ORDER_ARGS);
  if ((version != VERSION && version != COMPACT) || mode > RECEIPT || size != length) return 1;
  size = sizeof(self);
  if (ckb_load_script_hash(self, &size, 0) || size != sizeof(self)) return 1;
  for (size_t index = 0; ; index++) {
    uint8_t lock[32];
    const int status = field(lock, sizeof(lock), index, CKB_SOURCE_INPUT, CKB_CELL_FIELD_LOCK_HASH);
    if (status == CKB_INDEX_OUT_OF_BOUND) return 0;
    if (status) return 1;
    if (!memcmp(self, lock, sizeof(lock))) {
      uint8_t input_script[sizeof(script)];
      memcpy(input_script, script, length);
      const int error = spend(input_script, index);
      if (error) return error;
    }
  }
}
#endif
