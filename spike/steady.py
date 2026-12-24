import time, numpy as np, onnxruntime as ort, ctypes, sys
o = ort.SessionOptions(); o.intra_op_num_threads = int(sys.argv[1]); s = ort.InferenceSession("ext/vendor/scnet-88q.onnx", o, providers=["CPUExecutionProvider"]); x = {"mix_spec": np.random.randn(1, 4, 2049, 88).astype("f")}
if len(sys.argv) > 2: import full_speed; print("asked for full speed", full_speed.full())
end = time.time() + 40; r = []
while time.time() < end: t = time.time(); s.run(None, x); r.append(time.time() - t)
print(sys.argv[1], "threads:", " ".join(f"{np.median(c):.2f}" for c in np.array_split(r, 20)))
