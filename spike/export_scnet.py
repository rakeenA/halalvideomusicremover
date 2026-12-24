"""Export SCNet's voice part for a shorter window.   python export_scnet.py 216 130 ...

Weights and model code: the authors' own, from ZFTurbo/Music-Source-Separation-Training (MIT).
"""
import sys, types, pathlib, importlib.util, math, torch, torch.nn as nn, yaml
home = pathlib.Path(__file__).parent.parent / ".downloads/live/scnet"
pkg = types.ModuleType("scnet_src"); pkg.__path__ = [str(home)]; sys.modules["scnet_src"] = pkg
def load(name):
    spec = importlib.util.spec_from_file_location(f"scnet_src.{name}", home / f"{name}.py"); m = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = m; spec.loader.exec_module(m); return m
separation, scnet = load("separation"), load("scnet")
config = yaml.safe_load((home / "config_musdb18_scnet.yaml").read_text().split("\ntraining:")[0])["model"]
model = scnet.SCNet(**config).eval()
state = torch.load(home / "scnet_checkpoint_musdb18.ckpt", map_location="cpu", weights_only=True)
model.load_state_dict(state.get("state", state.get("best_state", state)))

class ToBins(nn.Module):  # the network's own Fourier step over time, written as a plain matrix product
    def __init__(self, T):
        super().__init__(); a = 2 * math.pi * torch.arange(T, dtype=torch.float64)[:, None] * torch.arange(T // 2 + 1)[None] / T
        self.register_buffer("c", (a.cos() / math.sqrt(T)).float()); self.register_buffer("s", (-a.sin() / math.sqrt(T)).float())
    def forward(self, x): return torch.cat([x @ self.c, x @ self.s], 1)
class FromBins(nn.Module):
    def __init__(self, T):
        super().__init__(); K = T // 2 + 1; a = 2 * math.pi * torch.arange(K, dtype=torch.float64)[:, None] * torch.arange(T)[None] / T
        w = torch.full((K, 1), 2.0, dtype=torch.float64); w[0] = w[-1] = 1
        self.register_buffer("c", (w * a.cos() / math.sqrt(T)).float()); self.register_buffer("s", (-w * a.sin() / math.sqrt(T)).float())
    def forward(self, x): r, i = x.chunk(2, 1); return r @ self.c + i @ self.s
class Core(nn.Module):
    def __init__(self, T):
        super().__init__(); self.m = model; self.steps = nn.ModuleList([ToBins(T) if i % 2 == 0 else FromBins(T) for i in range(config["num_dplayer"])])
    def forward(self, x):
        saved = []
        for layer in self.m.encoder:
            x, skip, lengths, original = layer(x); saved.append((skip, lengths, original))
        for module, step in zip(self.m.separation_net.dp_modules, self.steps): x = step(module(x))
        for fusion, up in self.m.decoder:
            skip, lengths, original = saved.pop(); x = up(fusion(x, skip), lengths, original)
        return x
last = model.decoder[-1][1]  # of drums, bass, other and voice only the voice is worked out
with torch.no_grad():
    for conv in last.convtrs:
        conv.weight = nn.Parameter(conv.weight[:, 12:16].clone()); conv.bias = nn.Parameter(conv.bias[12:16].clone()); conv.out_channels = 4
out = pathlib.Path(__file__).parent / "ext/vendor"
for T in map(int, sys.argv[1:]):
    core, x = Core(T).eval(), torch.randn(1, 4, 2049, T)
    with torch.no_grad():
        core(x); torch.onnx.export(core, (x,), str(out / f"scnet-{T}.onnx"), input_names=["mix_spec"], output_names=["stems_spec"], opset_version=17, dynamo=False)
    import numpy as np
    print(T, "exported", (out / f"scnet-{T}.onnx").stat().st_size, flush=True)
    np.save(out.parent.parent / "results" / f"check-{T}.npy", np.stack([x.numpy()[0], core(x).detach().numpy()[0]]))
