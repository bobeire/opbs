#define FUSE_USE_VERSION 31

#include "fuse_mount.h"

#include <fuse3/fuse.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <fcntl.h>
#include <map>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <sys/stat.h>
#include <thread>
#include <unistd.h>
#include <vector>

namespace {

constexpr uint32_t kAttrDirectory = 0x10;
constexpr uint32_t kStatusObjectNameNotFound = 0xc0000034u;
constexpr uint32_t kStatusNotADirectory = 0xc0000103u;
constexpr uint32_t kStatusIsADirectory = 0xc00000bau;
constexpr uint32_t kStatusAccessDenied = 0xc0000022u;

struct Entry {
    std::string name;
    uint32_t attributes = 0;
    uint64_t size = 0;
};

/** One bridge request: filled by a FUSE thread, completed by the JS thread. */
struct Request {
    std::string op;
    std::string path;
    uint64_t offset = 0;
    uint64_t length = 0;

    int status = 0;  // NTSTATUS as int32
    uint32_t attributes = 0;
    uint64_t size = 0;
    std::string data;
    std::vector<Entry> entries;

    std::mutex mutex;
    std::condition_variable cv;
    bool done = false;
};

struct Mount {
    int id = 0;
    std::string mountPoint;
    Napi::ThreadSafeFunction tsfn;
    struct fuse* fuse = nullptr;
    std::thread loopThread;
    std::atomic<bool> loopDone{false};
    std::mutex doneMutex;
    std::condition_variable doneCv;
};

std::map<int, Mount*> g_mounts;
std::mutex g_mountsMutex;
int g_nextId = 1;

std::string Base64Decode(const std::string& input) {
    static const std::string chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::array<int, 256> table;
    table.fill(-1);
    for (int i = 0; i < 64; i++) table[static_cast<unsigned char>(chars[i])] = i;
    std::string out;
    int value = 0;
    int bits = 0;
    for (const unsigned char c : input) {
        if (c == '=') break;
        const int digit = table[c];
        if (digit < 0) continue;
        value = (value << 6) | digit;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push_back(static_cast<char>((value >> bits) & 0xFF));
        }
    }
    return out;
}

/** FUSE paths are "/dir/file"; the bridge takes NTFS-style "\\dir\\file". */
std::string NormalizePath(const char* path) {
    std::string out(path ? path : "/");
    for (char& c : out) {
        if (c == '/') c = '\\';
    }
    return out;
}

int ErrnoFromStatus(int status) {
    switch (static_cast<uint32_t>(status)) {
        case 0:
            return 0;
        case kStatusObjectNameNotFound:
            return -ENOENT;
        case kStatusAccessDenied:
            return -EACCES;
        case kStatusNotADirectory:
            return -ENOTDIR;
        case kStatusIsADirectory:
            return -EISDIR;
        default:
            return -EIO;
    }
}

void CallJs(Napi::Env env, Napi::Function jsCallback, Request* request) {
    if (env == nullptr || request == nullptr) {
        if (request) {
            {
                std::lock_guard<std::mutex> lock(request->mutex);
                request->status = static_cast<int>(kStatusAccessDenied);
                request->done = true;
            }
            request->cv.notify_all();
        }
        return;
    }
    try {
        Napi::Object req = Napi::Object::New(env);
        req.Set("op", request->op);
        req.Set("path", request->path);
        if (request->op == "read") {
            req.Set("offset", Napi::Number::New(env, static_cast<double>(request->offset)));
            req.Set("length", Napi::Number::New(env, static_cast<double>(request->length)));
        }
        Napi::Value replyValue = jsCallback.Call({req});
        Napi::Object reply = replyValue.As<Napi::Object>();
        if (reply.Has("status")) request->status = reply.Get("status").As<Napi::Number>().Int32Value();
        if (request->status == 0) {
            if (reply.Has("attributes")) {
                request->attributes = reply.Get("attributes").As<Napi::Number>().Uint32Value();
            }
            if (reply.Has("size")) {
                request->size = static_cast<uint64_t>(reply.Get("size").As<Napi::Number>().Int64Value());
            }
            if (reply.Has("data")) {
                request->data = Base64Decode(reply.Get("data").As<Napi::String>().Utf8Value());
            }
            if (reply.Has("entries")) {
                Napi::Array entries = reply.Get("entries").As<Napi::Array>();
                for (uint32_t i = 0; i < entries.Length(); i++) {
                    Napi::Object e = entries.Get(i).As<Napi::Object>();
                    Entry entry;
                    entry.name = e.Has("name") ? e.Get("name").As<Napi::String>().Utf8Value() : "";
                    entry.attributes =
                        e.Has("attributes") ? e.Get("attributes").As<Napi::Number>().Uint32Value() : 0;
                    entry.size = e.Has("size")
                                     ? static_cast<uint64_t>(e.Get("size").As<Napi::Number>().Int64Value())
                                     : 0;
                    request->entries.push_back(std::move(entry));
                }
            }
        }
    } catch (const std::exception&) {
        request->status = static_cast<int>(kStatusAccessDenied);
    }
    {
        std::lock_guard<std::mutex> lock(request->mutex);
        request->done = true;
    }
    request->cv.notify_all();
}

/** Post a request to the JS thread and wait for its reply. */
int RunRequest(Mount* mount, Request* request) {
    std::unique_lock<std::mutex> lock(request->mutex);
    mount->tsfn.BlockingCall(request, CallJs);
    request->cv.wait(lock, [request] { return request->done; });
    return request->status;
}

Mount* CurrentMount() {
    return static_cast<Mount*>(fuse_get_context()->private_data);
}

int FuseGetattr(const char* path, struct stat* st, struct fuse_file_info*) {
    Request request;
    request.op = "stat";
    request.path = NormalizePath(path);
    const int status = RunRequest(CurrentMount(), &request);
    if (status != 0) return ErrnoFromStatus(status);

    std::memset(st, 0, sizeof(*st));
    st->st_uid = getuid();
    st->st_gid = getgid();
    if ((request.attributes & kAttrDirectory) != 0) {
        st->st_mode = S_IFDIR | 0555;
        st->st_nlink = 2;
    } else {
        st->st_mode = S_IFREG | 0444;
        st->st_nlink = 1;
        st->st_size = static_cast<off_t>(request.size);
    }
    return 0;
}

int FuseReaddir(
    const char* path,
    void* buf,
    fuse_fill_dir_t filler,
    off_t offset,
    struct fuse_file_info*,
    enum fuse_readdir_flags
) {
    Request request;
    request.op = "readDir";
    request.path = NormalizePath(path);
    const int status = RunRequest(CurrentMount(), &request);
    if (status != 0) return ErrnoFromStatus(status);

    filler(buf, ".", nullptr, 0, static_cast<fuse_fill_dir_flags>(0));
    filler(buf, "..", nullptr, 0, static_cast<fuse_fill_dir_flags>(0));
    for (size_t i = 0; i < request.entries.size(); i++) {
        const off_t nextOffset = static_cast<off_t>(i + 1);
        if (nextOffset <= offset) continue;  // seekdir
        const Entry& entry = request.entries[i];
        struct stat st;
        std::memset(&st, 0, sizeof(st));
        st.st_mode = ((entry.attributes & kAttrDirectory) != 0) ? (S_IFDIR | 0555) : (S_IFREG | 0444);
        st.st_size = static_cast<off_t>(entry.size);
        if (filler(buf, entry.name.c_str(), &st, nextOffset, static_cast<fuse_fill_dir_flags>(0))) {
            break;
        }
    }
    return 0;
}

int FuseOpen(const char* path, struct fuse_file_info* fi) {
    if ((fi->flags & O_ACCMODE) != O_RDONLY) return -EACCES;
    Request request;
    request.op = "stat";
    request.path = NormalizePath(path);
    const int status = RunRequest(CurrentMount(), &request);
    if (status != 0) return ErrnoFromStatus(status);
    if ((request.attributes & kAttrDirectory) != 0) return -EISDIR;
    return 0;
}

int FuseRead(const char* path, char* buf, size_t size, off_t offset, struct fuse_file_info*) {
    Request request;
    request.op = "read";
    request.path = NormalizePath(path);
    request.offset = static_cast<uint64_t>(offset);
    request.length = size;
    const int status = RunRequest(CurrentMount(), &request);
    if (status != 0) return ErrnoFromStatus(status);
    const size_t count = std::min(size, request.data.size());
    std::memcpy(buf, request.data.data(), count);
    return static_cast<int>(count);
}

}  // namespace

Napi::Value FuseMount(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    try {
        if (info.Length() < 2 || !info[0].IsObject() || !info[1].IsFunction()) {
            throw std::runtime_error("fuseMount expects (options, handler)");
        }
        Napi::Object options = info[0].As<Napi::Object>();
        if (!options.Has("mountPoint")) throw std::runtime_error("fuseMount: mountPoint is required");
        const std::string mountPoint = options.Get("mountPoint").As<Napi::String>().Utf8Value();

        auto mount = std::make_unique<Mount>();
        mount->mountPoint = mountPoint;
        mount->tsfn =
            Napi::ThreadSafeFunction::New(env, info[1].As<Napi::Function>(), "OPBS FUSE", 0, 1);

        fuse_args args = FUSE_ARGS_INIT(0, nullptr);
        fuse_opt_add_arg(&args, "opbs");
        fuse_opt_add_arg(&args, "-o");
        fuse_opt_add_arg(&args, "ro,default_permissions");

        struct fuse_operations ops;
        std::memset(&ops, 0, sizeof(ops));
        ops.getattr = FuseGetattr;
        ops.readdir = FuseReaddir;
        ops.open = FuseOpen;
        ops.read = FuseRead;

        mount->fuse = fuse_new(&args, &ops, sizeof(ops), mount.get());
        fuse_opt_free_args(&args);
        if (mount->fuse == nullptr) throw std::runtime_error("fuse_new failed");
        if (fuse_mount(mount->fuse, mountPoint.c_str()) != 0) {
            fuse_destroy(mount->fuse);
            throw std::runtime_error("fuse_mount failed on " + mountPoint);
        }

        Mount* raw = mount.release();
        raw->loopThread = std::thread([raw]() {
            fuse_loop(raw->fuse);
            {
                std::lock_guard<std::mutex> lock(raw->doneMutex);
                raw->loopDone = true;
            }
            raw->doneCv.notify_all();
        });

        Napi::Object result = Napi::Object::New(env);
        {
            std::lock_guard<std::mutex> lock(g_mountsMutex);
            raw->id = g_nextId++;
            g_mounts[raw->id] = raw;
            result.Set("id", raw->id);
        }
        result.Set("mountPoint", mountPoint);
        return result;
    } catch (const std::exception& e) {
        Napi::TypeError::New(env, e.what()).ThrowAsJavaScriptException();
        return env.Null();
    }
}

Napi::Value FuseUnmount(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    const int id = info.Length() > 0 && info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : -1;
    Mount* mount = nullptr;
    {
        std::lock_guard<std::mutex> lock(g_mountsMutex);
        const auto it = g_mounts.find(id);
        if (it != g_mounts.end()) {
            mount = it->second;
            g_mounts.erase(it);
        }
    }
    if (mount == nullptr) return Napi::Boolean::New(env, false);

    fuse_exit(mount->fuse);
    bool stopped = false;
    if (mount->loopThread.joinable()) {
        std::unique_lock<std::mutex> lock(mount->doneMutex);
        stopped = mount->doneCv.wait_for(lock, std::chrono::seconds(10), [mount] {
            return mount->loopDone.load();
        });
        lock.unlock();
        if (stopped) {
            mount->loopThread.join();
        } else {
            // A request stuck in the loop must never wedge the whole process
            // (the CI job hung twice on exactly that). Leak this mount and
            // let process exit clean it up.
            mount->loopThread.detach();
            return Napi::Boolean::New(env, false);
        }
    }
    fuse_unmount(mount->fuse);
    fuse_destroy(mount->fuse);
    mount->tsfn.Release();
    delete mount;
    return Napi::Boolean::New(env, true);
}

void RegisterFuseMount(Napi::Env env, Napi::Object exports) {
    exports.Set("fuseMount", Napi::Function::New(env, FuseMount));
    exports.Set("fuseUnmount", Napi::Function::New(env, FuseUnmount));
}
