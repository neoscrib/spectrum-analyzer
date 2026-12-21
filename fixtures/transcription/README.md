# Speech validation fixture

`jfk.wav` is the 16 kHz mono PCM excerpt of John F. Kennedy's January 20,
1961 inaugural address distributed in whisper.cpp's samples directory.
This is an actual human speech recording, not synthesized speech or radio RF.
The speech is a United States federal government work in the public domain.

Copied without audio changes from whisper.cpp v1.9.6, commit
`96ec4d9823e9d0211944172da35f9f29134af990`:
https://github.com/ggml-org/whisper.cpp/blob/96ec4d9823e9d0211944172da35f9f29134af990/samples/jfk.wav

SHA-256: `59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e`

The browser check modulates this speech into generated NFM IQ. That verifies
the demodulator-to-transcription path; it is not evidence of over-the-air
transcription or intelligibility of a particular radio system.
