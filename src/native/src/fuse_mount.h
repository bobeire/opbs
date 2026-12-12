#pragma once

#include <napi.h>

/** Linux counterpart of RegisterWinFspMount: a read-only FUSE filesystem. */
void RegisterFuseMount(Napi::Env env, Napi::Object exports);
