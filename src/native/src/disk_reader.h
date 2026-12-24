#pragma once

#include <string>
#include <vector>
#include <cstdint>
#include <unordered_map>
#include <mutex>

#ifdef _WIN32
#include <windows.h>
#endif

struct DiskInfo {
    int index;
    std::string model;
    uint64_t size;
    std::string serial;
};

struct PartitionInfo {
    int diskIndex;
    int partitionIndex;
    uint64_t offset;
    uint64_t size;
    uint8_t type;
    /** GPT: this partition's unique GUID and its disk's GUID (text form). */
    std::string guid;
    std::string diskGuid;
    /** MBR: the source disk signature (0 when unavailable). */
    uint32_t mbrDiskSignature = 0;
};

struct UsnRecord {
    uint64_t usn;
    uint64_t fileReference;
    uint32_t reason;
    std::string fileName;
};

struct UsnJournalInfo {
    uint64_t firstUsn;
    uint64_t nextUsn;
    uint64_t lowestValidUsn;
};

class DiskReader {
public:
    static std::vector<DiskInfo> EnumerateDisks();
    static std::vector<PartitionInfo> EnumeratePartitions(int diskIndex);
    static std::string GetPhysicalDrivePath(int diskIndex);
    // `lane` selects a distinct cached handle so several reads can be in flight
    // at once without racing a shared file pointer. Lane 0 is the original
    // single-handle path; callers that do not pass a lane keep that behaviour.
    static std::vector<char> ReadBlocks(const std::string& devicePath, uint64_t offset, uint64_t length, int lane = 0);
    static uint64_t WriteBlocks(const std::string& devicePath, uint64_t offset, const char* data, size_t length);
    static std::string GetVolumePathForOffset(int diskIndex, uint64_t partitionOffset);
    static std::vector<UsnRecord> QueryUsnJournal(const std::string& volumePath, uint64_t startUsn);
    static UsnJournalInfo GetUsnJournalInfo(const std::string& volumePath);
    static uint32_t Crc32(const uint8_t* data, size_t length, uint32_t seed = 0);

    // Lock + dismount a mounted volume and hold the lock handle so raw
    // physical-drive writes are not racing the filesystem cache.
    static bool LockAndDismountVolume(const std::string& volumePath);
    // Why the last LockAndDismountVolume call failed (empty when it did not).
    // Field reports read like "the volume is still in use" for three very
    // different causes; this names the step and the Windows error code.
    static std::string LastLockNote();
    // Unlock/close every volume held by LockAndDismountVolume.
    static void ReleaseLockedVolumes();
    // Ask Windows to re-read the partition table after a raw restore.
    static bool UpdateDiskProperties(const std::string& devicePath);

    // Close all cached device handles. Call before process exit.
    static void CloseAllHandles();

private:
    static std::vector<PartitionInfo> EnumeratePartitionsViaVolumes(int diskIndex);

#ifdef _WIN32
    // Cached device handles keyed by device path. Avoids repeated
    // CreateFileW/CloseHandle per 1MB block during backup/restore.
    static HANDLE GetCachedHandle(const std::string& devicePath, DWORD access, int lane = 0);
    static void InvalidateCachedHandle(const std::string& devicePath, int lane);
    static std::unordered_map<std::string, HANDLE> s_handleCache;
    // Read lanes run on separate libuv threads; the cache itself is shared.
    static std::mutex s_handleCacheMutex;
    static std::vector<HANDLE> s_lockedVolumes;
    static std::string s_lastLockNote;
#endif
};
