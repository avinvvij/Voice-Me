#include "whisper.h"

#include <cstdint>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

namespace {
// Little-endian frames on Apple Silicon. The high bit marks an error response.
void respond(const std::string &message, bool error = false) {
    uint32_t length = static_cast<uint32_t>(message.size());
    if (error) length |= 0x80000000u;
    std::cout.write(reinterpret_cast<const char *>(&length), sizeof(length));
    std::cout.write(message.data(), message.size());
    std::cout.flush();
}
}

int main(int argc, char **argv) {
    if (argc != 2) return 2;

    auto parameters = whisper_context_default_params();
    std::unique_ptr<whisper_context, decltype(&whisper_free)> context(
        whisper_init_from_file_with_params(argv[1], parameters), whisper_free);
    if (!context) {
        respond("Whisper could not load the model.", true);
        return 1;
    }
    respond("ready");

    uint32_t count = 0;
    while (std::cin.read(reinterpret_cast<char *>(&count), sizeof(count))) {
        const int language = std::cin.get();
        if (language < 0 || language > 2 || count == 0 || count > 16000 * 125) return 2;

        std::vector<float> audio(count);
        if (!std::cin.read(reinterpret_cast<char *>(audio.data()), count * sizeof(float))) return 2;

        auto decode = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
        decode.language = language == 1 ? "en" : language == 2 ? "hi" : "auto";
        decode.n_threads = 6;
        decode.no_context = true;
        decode.print_progress = false;
        decode.print_realtime = false;
        decode.print_timestamps = false;
        decode.print_special = false;

        if (whisper_full(context.get(), decode, audio.data(), static_cast<int>(count)) != 0) {
            respond("Whisper could not transcribe the recording.", true);
            continue;
        }
        std::string transcript;
        for (int i = 0; i < whisper_full_n_segments(context.get()); ++i) {
            transcript += whisper_full_get_segment_text(context.get(), i);
        }
        respond(transcript);
    }
}
