#include "posix_io.h"

#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <mutex>
#include <stdexcept>
#include <unordered_map>
#include <unistd.h>

namespace {
std::unordered_map<std::string, int> g_handles;
std::mutex g_handlesMutex;

std::string ErrnoText(const std::string& what) {
    const int code = errno;
    return what + ": " + std::strerror(code) + " (errno " + std::to_string(code) + ")";
}

int GetHandle(const std::string& devicePath, bool forWrite) {
    std::lock_guard<std::mutex> lock(g_handlesMutex);
    const auto it = g_handles.find(devicePath);
    if (it != g_handles.end()) {
        return it->second;
    }
    int fd = ::open(devicePath.c_str(), forWrite ? O_RDWR : O_RDONLY);
    if (fd < 0 && forWrite) {
        // A read-only device (or a mounted one) can still be read.
        fd = ::open(devicePath.c_str(), O_RDONLY);
    }
    if (fd < 0) {
        throw std::runtime_error(ErrnoText("Failed to open " + devicePath));
    }
    g_handles[devicePath] = fd;
    return fd;
}
}  // namespace

std::vector<char> PosixDisk::ReadBlocks(const std::string& devicePath, uint64_t offset, uint64_t length) {
    const int fd = GetHandle(devicePath, false);
    std::vector<char> data(length);
    uint64_t done = 0;
    while (done < length) {
        const ssize_t got = ::pread(fd, data.data() + done, length - done, static_cast<off_t>(offset + done));
        if (got < 0) {
            if (errno == EINTR) continue;
            throw std::runtime_error(ErrnoText("Read failed on " + devicePath));
        }
        if (got == 0) break;  // end of a regular file
        done += static_cast<uint64_t>(got);
    }
    data.resize(done);
    return data;
}

uint64_t PosixDisk::WriteBlocks(const std::string& devicePath, uint64_t offset, const char* data, size_t length) {
    const int fd = GetHandle(devicePath, true);
    uint64_t done = 0;
    while (done < length) {
        const ssize_t put = ::pwrite(fd, data + done, length - done, static_cast<off_t>(offset + done));
        if (put < 0) {
            if (errno == EINTR) continue;
            throw std::runtime_error(ErrnoText("Write failed on " + devicePath));
        }
        done += static_cast<uint64_t>(put);
    }
    return done;
}

void PosixDisk::CloseAllHandles() {
    std::lock_guard<std::mutex> lock(g_handlesMutex);
    for (const auto& entry : g_handles) {
        if (entry.second >= 0) ::close(entry.second);
    }
    g_handles.clear();
}
