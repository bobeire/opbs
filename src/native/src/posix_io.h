#pragma once

#include <cstdint>
#include <string>
#include <vector>

/**
 * Raw block I/O on POSIX systems - the Linux port's counterpart to the
 * Windows DiskReader. Devices are ordinary files there (/dev/sdX), so the
 * same pread/pwrite loops serve both a block device and a regular file, which
 * is also what makes it testable without a real disk.
 *
 * Handles are cached per path and shared across read lanes: pread/pwrite do
 * not use the file offset, so one descriptor is safe for concurrent use.
 */
class PosixDisk {
public:
    static std::vector<char> ReadBlocks(const std::string& devicePath, uint64_t offset, uint64_t length);
    static uint64_t WriteBlocks(const std::string& devicePath, uint64_t offset, const char* data, size_t length);
    static void CloseAllHandles();
};
