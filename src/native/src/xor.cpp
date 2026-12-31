// N-API bulk XOR used by the parity sidecar writer.
//
// The JS byte loop runs at roughly 0.7 GB/s, and parity XOR of every stored
// frame ran synchronously on the event loop between frame writes. Doing the
// same XOR with 64-bit word loads in native code keeps that time negligible
// and leaves the event loop free for reads, compression callbacks and writes.
#include <napi.h>

#include <cstdint>
#include <cstring>

// xorInto(target, source[, length]) -> undefined
// XORs `length` bytes from `source` into `target`. `length` defaults to the
// smaller of the two buffer lengths.
Napi::Value XorInto(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 2 || !info[0].IsBuffer() || !info[1].IsBuffer()) {
        Napi::TypeError::New(env, "xorInto expects two Buffers").ThrowAsJavaScriptException();
        return env.Null();
    }
    Napi::Buffer<uint8_t> target = info[0].As<Napi::Buffer<uint8_t>>();
    Napi::Buffer<uint8_t> source = info[1].As<Napi::Buffer<uint8_t>>();
    size_t maxLen = target.Length() < source.Length() ? target.Length() : source.Length();
    size_t len = maxLen;
    if (info.Length() >= 3 && !info[2].IsUndefined() && !info[2].IsNull()) {
        if (!info[2].IsNumber()) {
            Napi::TypeError::New(env, "xorInto length must be a number").ThrowAsJavaScriptException();
            return env.Null();
        }
        double requested = info[2].As<Napi::Number>().DoubleValue();
        if (requested < 0 || requested > static_cast<double>(maxLen)) {
            Napi::RangeError::New(env, "xorInto length exceeds buffer size").ThrowAsJavaScriptException();
            return env.Null();
        }
        len = static_cast<size_t>(requested);
    }

    uint8_t* dst = target.Data();
    const uint8_t* src = source.Data();
    size_t i = 0;
    // Four independent 64-bit words per iteration: enough to let the compiler
    // coat the loop with SIMD while remaining endian- and alignment-agnostic.
    for (; i + 32 <= len; i += 32) {
        uint64_t d0, d1, d2, d3, s0, s1, s2, s3;
        std::memcpy(&d0, dst + i, 8);
        std::memcpy(&d1, dst + i + 8, 8);
        std::memcpy(&d2, dst + i + 16, 8);
        std::memcpy(&d3, dst + i + 24, 8);
        std::memcpy(&s0, src + i, 8);
        std::memcpy(&s1, src + i + 8, 8);
        std::memcpy(&s2, src + i + 16, 8);
        std::memcpy(&s3, src + i + 24, 8);
        d0 ^= s0;
        d1 ^= s1;
        d2 ^= s2;
        d3 ^= s3;
        std::memcpy(dst + i, &d0, 8);
        std::memcpy(dst + i + 8, &d1, 8);
        std::memcpy(dst + i + 16, &d2, 8);
        std::memcpy(dst + i + 24, &d3, 8);
    }
    for (; i + 8 <= len; i += 8) {
        uint64_t d, s;
        std::memcpy(&d, dst + i, 8);
        std::memcpy(&s, src + i, 8);
        d ^= s;
        std::memcpy(dst + i, &d, 8);
    }
    for (; i < len; i++) {
        dst[i] ^= src[i];
    }
    return env.Undefined();
}

Napi::Object RegisterXor(Napi::Env env, Napi::Object exports) {
    exports.Set("xorInto", Napi::Function::New(env, XorInto));
    return exports;
}
