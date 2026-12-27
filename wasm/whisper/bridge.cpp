#include "whisper.h"
#include <emscripten/heap.h>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <sstream>
#include <string>
#include <vector>

static whisper_context * context = nullptr;
static whisper_vad_context * vad = nullptr;
static int threads = 1;
static std::string result;
static std::string escaped(const char * text) {
    std::string out = "\"";
    for (const unsigned char * p = (const unsigned char *)text; *p; ++p) {
        if (*p == '\\' || *p == '"') { out += '\\'; out += *p; }
        else if (*p < 32) { const char h[] = "0123456789abcdef"; out += "\\u00"; out += h[*p >> 4]; out += h[*p & 15]; }
        else out += *p;
    }
    return out + "\"";
}
extern "C" {
void stt_free() {
    if (context) whisper_free(context);
    if (vad) whisper_vad_free(vad);
    context = nullptr; vad = nullptr; result.clear();
}
const char * stt_result() { return result.c_str(); }
int stt_init(void * bytes, size_t size, void * vad_bytes, size_t vad_size, int count) {
    stt_free();
    threads = std::clamp(count, 1, 8);
    auto params = whisper_context_default_params();
#ifdef SPECTRUM_GPU
    params.use_gpu = true;
#else
    params.use_gpu = false;
#endif
    context = whisper_init_from_buffer_with_params(bytes, size, params);
    if (!context) { result = "Model initialization failed; choose a smaller model or free memory."; return 0; }
    if (vad_size) {
        struct Cursor { const unsigned char * data; size_t size, at; } cursor{(const unsigned char *)vad_bytes, vad_size, 0};
        whisper_model_loader loader;
        loader.context = &cursor;
        loader.read = [](void * opaque, void * out, size_t requested) -> size_t {
            auto * c = (Cursor *)opaque; size_t n = std::min(requested, c->size - c->at);
            memcpy(out, c->data + c->at, n); c->at += n; return n;
        };
        loader.eof = [](void * opaque) -> bool { auto * c = (Cursor *)opaque; return c->at == c->size; };
        loader.close = [](void *) {};
        auto vp = whisper_vad_default_context_params(); vp.use_gpu = false; vp.n_threads = threads;
        vad = whisper_vad_init_with_params(&loader, vp);
        if (!vad) { stt_free(); result = "Silero VAD initialization failed."; return 0; }
    }
    result = "{}"; return 1;
}
int stt_run(const float * pcm, int length, const char * prompt, float vad_threshold) {
    if (!context || length < 1 || length > 480000) { result = "Invalid inference state or audio duration."; return 0; }
    for (int i=0;i<length;i++) if (!std::isfinite(pcm[i])) { result = "Non-finite audio."; return 0; }
    // whisper_full's encoder has significant fixed overhead. Pad sub-second
    // transmissions; do not pretend the encoder cost scales with clip length.
    std::vector<float> padded(std::max(length, 17600), 0.0f);
    std::copy(pcm, pcm + length, padded.begin());
    float max_vad = -1;
    // The internal calibration clip must exercise the encoder even in silence.
    if (vad && vad_threshold >= 0) {
        auto vp = whisper_vad_default_params();
        vp.threshold = vad_threshold; vp.min_speech_duration_ms = 100;
        auto * spans = whisper_vad_segments_from_samples(vad, vp, padded.data(), padded.size());
        if (!spans) { result = "VAD processing failed."; return 0; }
        int speech = whisper_vad_segments_n_segments(spans);
        whisper_vad_free_segments(spans);
        int n = whisper_vad_n_probs(vad); const float * probabilities = whisper_vad_probs(vad);
        for (int i=0;i<n;i++) max_vad = std::max(max_vad, probabilities[i]);
        if (!speech) {
            result = "{\"segments\":[],\"filteredByVad\":true,\"vadMaxProbability\":" + std::to_string(max_vad) +
              ",\"memoryBytes\":" + std::to_string(emscripten_get_heap_size()) + "}"; return 1;
        }
    }
    auto p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.n_threads = threads; p.language = "en"; p.translate = false;
    p.no_context = true; p.temperature = 0.0f; p.temperature_inc = 0.0f;
    p.print_progress = false; p.print_realtime = false; p.print_timestamps = false; p.print_special = false;
    p.suppress_blank = true; p.suppress_nst = true;
    p.initial_prompt = prompt; p.no_speech_thold = 0.6f; p.logprob_thold = -1.0f;
    if (whisper_full(context, p, padded.data(), padded.size())) { result = "Whisper inference failed."; return 0; }
    std::ostringstream json; json << "{\"segments\":[";
    int emitted = 0, tokens = 0; double logp = 0, no_speech = 0;
    for (int i=0;i<whisper_full_n_segments(context);i++) {
        double sum = 0; int count = 0;
        for (int t=0;t<whisper_full_n_tokens(context,i);t++) {
            auto token = whisper_full_get_token_data(context,i,t);
            if (token.id < whisper_token_eot(context) && std::isfinite(token.plog)) { sum += token.plog; count++; }
        }
        const float ns = whisper_full_get_segment_no_speech_prob(context,i);
        if (!std::isfinite(ns) || whisper_full_get_segment_t0(context,i)*10 >= length/16) continue;
        if (count == 0 || (ns > 0.6f && sum / count < -1.0)) continue;
        if (emitted++) json << ',';
        json << "{\"text\":" << escaped(whisper_full_get_segment_text(context,i))
             << ",\"startMs\":" << whisper_full_get_segment_t0(context,i)*10
             << ",\"endMs\":" << std::min<int64_t>(length / 16,whisper_full_get_segment_t1(context,i)*10)
             << ",\"averageLogProbability\":" << sum/count << ",\"noSpeechProbability\":" << ns << '}';
        tokens += count; logp += sum; no_speech += ns;
    }
    json << "],\"memoryBytes\":" << emscripten_get_heap_size();
    if (tokens) json << ",\"averageLogProbability\":" << logp/tokens << ",\"noSpeechProbability\":" << no_speech/emitted;
    if (max_vad >= 0) json << ",\"vadMaxProbability\":" << max_vad;
    json << '}'; result = json.str(); return 1;
}
}
