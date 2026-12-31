#include "community_registration.h"

int main(void) {
  uint8_t script[COMMUNITY_TYPE_SIZE];
  uint64_t length = sizeof(script);
  if (ckb_load_script(script, &length, 0) || length != sizeof(script) || script[48] != 2) return 40;
  const uint8_t *owner = script + 53;
  uint64_t capacity;
  const int input = phase2_capacity(0, CKB_SOURCE_GROUP_INPUT, &capacity);
  if (!input) {
    return lock_is(0, CKB_SOURCE_GROUP_INPUT, owner) &&
      phase2_capacity(1, CKB_SOURCE_GROUP_INPUT, &capacity) == CKB_INDEX_OUT_OF_BOUND &&
      phase2_capacity(0, CKB_SOURCE_GROUP_OUTPUT, &capacity) == CKB_INDEX_OUT_OF_BOUND ? 0 : 41;
  }
  uint8_t payout[32], self[32];
  length = sizeof(self);
  if (input != CKB_INDEX_OUT_OF_BOUND || !lock_is(0, CKB_SOURCE_INPUT, owner) ||
      !lock_is(0, CKB_SOURCE_GROUP_OUTPUT, owner) || bytes(payout, sizeof(payout), 0, CKB_SOURCE_GROUP_OUTPUT) ||
      phase2_capacity(1, CKB_SOURCE_GROUP_OUTPUT, &capacity) != CKB_INDEX_OUT_OF_BOUND ||
      ckb_load_script_hash(self, &length, 0) || length != sizeof(self)) return 42;
  uint8_t tag[44], digest[32];
  length = 36;
  if (ckb_load_input_by_field(tag, &length, 0, 0, CKB_SOURCE_INPUT, CKB_INPUT_FIELD_OUT_POINT) || length != 36) return 42;
  for (uint32_t index = 0; ; index++) {
    uint8_t hash[32];
    const int status = field(hash, sizeof(hash), index, CKB_SOURCE_OUTPUT, CKB_CELL_FIELD_TYPE_HASH);
    if (status == CKB_ITEM_MISSING) continue;
    if (status) return 42;
    if (!memcmp(hash, self, sizeof(hash))) {
      const uint64_t output = index;
      memcpy(tag + 36, &output, 8);
      blake2b_state state;
      blake2b_init(&state, 32);
      blake2b_update(&state, tag, sizeof(tag));
      blake2b_final(&state, digest, sizeof(digest));
      return memcmp(digest, owner + 32, sizeof(digest)) ? 42 : 0;
    }
  }
}
