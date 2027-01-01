// CRC-32/ISO-HDLC (reflected polynomial 0xEDB88320) for the native addon.
//
// Two paths:
//   - x86-64 with PCLMULQDQ: 64-byte folding, adapted from Chromium's
//     third_party/zlib/crc32_simd.c (Copyright 2017 The Chromium Authors,
//     BSD-style license, https://chromium.googlesource.com/chromium/src/+/main/third_party/zlib/crc32_simd.c)
//     which implements the Intel white paper "Fast CRC Computation for
//     Generic Polynomials Using PCLMULQDQ Instruction" (Gopal et al., 2009).
//   - Everywhere else (or short/unaligned tails): slice-by-8 table fallback,
//     same polynomial and output as the JS implementation.
#include "crc32.h"

#include <cstring>

#if defined(_M_X64) || defined(__x86_64__)
#define OPBS_CRC32_X86_64 1
#include <emmintrin.h>
#include <wmmintrin.h>
#if defined(_MSC_VER)
#include <intrin.h>
#else
#include <cpuid.h>
#endif
#endif

namespace {

struct SliceTables {
  uint32_t t[8][256];

  SliceTables() {
    for (uint32_t i = 0; i < 256; i++) {
      uint32_t c = i;
      for (int k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320u ^ (c >> 1)) : (c >> 1);
      }
      t[0][i] = c;
    }
    for (uint32_t i = 0; i < 256; i++) {
      uint32_t c = t[0][i];
      for (int k = 1; k < 8; k++) {
        c = t[0][(c & 0xFF)] ^ (c >> 8);
        t[k][i] = c;
      }
    }
  }
};

const SliceTables& sliceTables() {
  static const SliceTables tables;
  return tables;
}

uint32_t crc32Slice8(const uint8_t* data, size_t length, uint32_t seed) {
  const auto& table = sliceTables().t;
  uint32_t crc = seed ^ 0xFFFFFFFFu;
  const uint8_t* p = data;
  while (length >= 8) {
    uint32_t one, two;
    std::memcpy(&one, p, 4);
    std::memcpy(&two, p + 4, 4);
    one ^= crc;
    crc = table[0][(two >> 24) & 0xFF] ^
          table[1][(two >> 16) & 0xFF] ^
          table[2][(two >> 8) & 0xFF] ^
          table[3][two & 0xFF] ^
          table[4][(one >> 24) & 0xFF] ^
          table[5][(one >> 16) & 0xFF] ^
          table[6][(one >> 8) & 0xFF] ^
          table[7][one & 0xFF];
    p += 8;
    length -= 8;
  }
  while (length > 0) {
    crc = table[0][(crc ^ *p) & 0xFF] ^ (crc >> 8);
    p++;
    length--;
  }
  return crc ^ 0xFFFFFFFFu;
}

#if defined(OPBS_CRC32_X86_64)

bool detectPclmul() {
#if defined(_MSC_VER)
  int regs[4] = {0, 0, 0, 0};
  __cpuid(regs, 1);
  return (regs[2] & (1 << 1)) != 0;  // ECX bit 1: PCLMULQDQ
#else
  unsigned int eax = 0, ebx = 0, ecx = 0, edx = 0;
  if (!__get_cpuid(1, &eax, &ebx, &ecx, &edx)) return false;
  return (ecx & (1u << 1)) != 0;
#endif
}

bool havePclmul() {
  static const bool available = detectPclmul();
  return available;
}

#if defined(__GNUC__) || defined(__clang__)
__attribute__((target("sse4.2,pclmul")))
#endif
uint32_t crc32PclmulBlock(const uint8_t* buf, size_t len, uint32_t crc) {
  // len >= 64 and len % 16 == 0. `crc` is the complemented running CRC
  // (i.e. ~zlib_crc); the return value is the complemented raw register, so
  // the caller complements it back to a zlib CRC.
  static const uint64_t k1k2[2] = {0x0154442bd4ULL, 0x01c6e41596ULL};
  static const uint64_t k3k4[2] = {0x01751997d0ULL, 0x00ccaa009eULL};
  static const uint64_t k5k0[2] = {0x0163cd6124ULL, 0x0000000000000000ULL};
  static const uint64_t poly[2] = {0x01db710641ULL, 0x01f7011641ULL};

  __m128i x0, x1, x2, x3, x4, x5, x6, x7, x8, y5, y6, y7, y8;

  x1 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x00));
  x2 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x10));
  x3 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x20));
  x4 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x30));

  x1 = _mm_xor_si128(x1, _mm_cvtsi32_si128(static_cast<int>(crc)));

  x0 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(k1k2));
  buf += 64;
  len -= 64;

  while (len >= 64) {
    x5 = _mm_clmulepi64_si128(x1, x0, 0x00);
    x6 = _mm_clmulepi64_si128(x2, x0, 0x00);
    x7 = _mm_clmulepi64_si128(x3, x0, 0x00);
    x8 = _mm_clmulepi64_si128(x4, x0, 0x00);

    x1 = _mm_clmulepi64_si128(x1, x0, 0x11);
    x2 = _mm_clmulepi64_si128(x2, x0, 0x11);
    x3 = _mm_clmulepi64_si128(x3, x0, 0x11);
    x4 = _mm_clmulepi64_si128(x4, x0, 0x11);

    y5 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x00));
    y6 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x10));
    y7 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x20));
    y8 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf + 0x30));

    x1 = _mm_xor_si128(x1, x5);
    x2 = _mm_xor_si128(x2, x6);
    x3 = _mm_xor_si128(x3, x7);
    x4 = _mm_xor_si128(x4, x8);

    x1 = _mm_xor_si128(x1, y5);
    x2 = _mm_xor_si128(x2, y6);
    x3 = _mm_xor_si128(x3, y7);
    x4 = _mm_xor_si128(x4, y8);

    buf += 64;
    len -= 64;
  }

  // Fold the four 128-bit lanes down to one.
  x0 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(k3k4));

  x5 = _mm_clmulepi64_si128(x1, x0, 0x00);
  x1 = _mm_clmulepi64_si128(x1, x0, 0x11);
  x1 = _mm_xor_si128(x1, x2);
  x1 = _mm_xor_si128(x1, x5);

  x5 = _mm_clmulepi64_si128(x1, x0, 0x00);
  x1 = _mm_clmulepi64_si128(x1, x0, 0x11);
  x1 = _mm_xor_si128(x1, x3);
  x1 = _mm_xor_si128(x1, x5);

  x5 = _mm_clmulepi64_si128(x1, x0, 0x00);
  x1 = _mm_clmulepi64_si128(x1, x0, 0x11);
  x1 = _mm_xor_si128(x1, x4);
  x1 = _mm_xor_si128(x1, x5);

  // Single fold blocks of 16, if any.
  while (len >= 16) {
    x2 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(buf));

    x5 = _mm_clmulepi64_si128(x1, x0, 0x00);
    x1 = _mm_clmulepi64_si128(x1, x0, 0x11);
    x1 = _mm_xor_si128(x1, x2);
    x1 = _mm_xor_si128(x1, x5);

    buf += 16;
    len -= 16;
  }

  // Fold 128 bits to 64 bits.
  x2 = _mm_clmulepi64_si128(x1, x0, 0x10);
  x3 = _mm_setr_epi32(~0, 0, ~0, 0);
  x1 = _mm_srli_si128(x1, 8);
  x1 = _mm_xor_si128(x1, x2);

  x0 = _mm_loadl_epi64(reinterpret_cast<const __m128i*>(k5k0));

  x2 = _mm_srli_si128(x1, 4);
  x1 = _mm_and_si128(x1, x3);
  x1 = _mm_clmulepi64_si128(x1, x0, 0x00);
  x1 = _mm_xor_si128(x1, x2);

  // Barrett reduction to 32 bits.
  x0 = _mm_loadu_si128(reinterpret_cast<const __m128i*>(poly));

  x2 = _mm_and_si128(x1, x3);
  x2 = _mm_clmulepi64_si128(x2, x0, 0x10);
  x2 = _mm_and_si128(x2, x3);
  x2 = _mm_clmulepi64_si128(x2, x0, 0x00);
  x1 = _mm_xor_si128(x1, x2);

  // Extract the high 32-bit lane using SSE2 only.
  return static_cast<uint32_t>(_mm_cvtsi128_si32(_mm_srli_si128(x1, 4)));
}

#endif  // OPBS_CRC32_X86_64

}  // namespace

namespace OpbsCrc32 {

bool HasHardware() {
#if defined(OPBS_CRC32_X86_64)
  return havePclmul();
#else
  return false;
#endif
}

uint32_t Compute(const uint8_t* data, size_t length, uint32_t seed) {
#if defined(OPBS_CRC32_X86_64)
  if (length >= 64 && havePclmul()) {
    const size_t chunk = length & ~static_cast<size_t>(15);
    if (chunk >= 64) {
      uint32_t crc = ~crc32PclmulBlock(data, chunk, ~seed);
      if (chunk == length) return crc;
      return crc32Slice8(data + chunk, length - chunk, crc);
    }
  }
#endif
  return crc32Slice8(data, length, seed);
}

}  // namespace OpbsCrc32
