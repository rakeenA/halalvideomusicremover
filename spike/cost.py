import sys, time, numpy as np, onnxruntime as ort
for f in sys.argv[1:]:
    T = int(f.rstrip("q")); r = []
    for threads in (1, 4):
        o = ort.SessionOptions(); o.intra_op_num_threads = threads; s = ort.InferenceSession(f"ext/vendor/scnet-{f}.onnx", o, providers=["CPUExecutionProvider"]); x = {"mix_spec": np.random.randn(1, 4, 2049, T).astype("f")}
        s.run(None, x); t = time.time(); s.run(None, x); s.run(None, x); r.append((time.time() - t) / 2)
    print(f, "seconds per window: 1 thread %.2f, 4 threads %.2f" % tuple(r), "window %.1f s" % ((T-1)*1024/44100))
