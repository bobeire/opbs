#pragma once

#include <cstddef>
#include <cstdint>

namespace OpbsCrc32 {

/**
 * CRC-32/ISO-HDLC (reflected polynomial 0xEDB88320), identical to zlib's crc32
 * and the JS fallback in src/main/imaging/crc32.ts. `seed` is the running CRC
 * value (0 for a new stream).
 */
uint32_t Compute(const uint8_t* data, size_t length, uint32_t seed = 0);

/** True when the PCLMULQDQ path will be used for long buffers on this CPU. */
bool HasHardware();

}  // namespace OpbsCrc32
