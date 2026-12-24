"""Lighter arithmetic for the processor: 8-bit LSTMs and matrix products.   python quantize.py 130 88"""
import sys, pathlib
from onnxruntime.quantization import quantize_dynamic, QuantType
from onnxruntime.quantization.shape_inference import quant_pre_process
v = pathlib.Path(__file__).parent / "ext/vendor"
for f in sys.argv[1:]:
    for kinds, tag in ((["LSTM", "MatMul"], "q"),):
        quant_pre_process(str(v / f"scnet-{f}.onnx"), str(v / "tmp.onnx"), skip_symbolic_shape=True)
        quantize_dynamic(str(v / "tmp.onnx"), str(v / f"scnet-{f}{tag}.onnx"), op_types_to_quantize=kinds, per_channel=True, weight_type=QuantType.QInt8)
        print(f, tag, (v / f"scnet-{f}{tag}.onnx").stat().st_size)
