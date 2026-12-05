"""Count serialized FP32 ONNX initializers without loading or executing graphs.

This counts exported tensors, including frozen graph constants stored as
initializers, not the exact number of trainable architectural parameters.
"""
from math import prod
import mmap

from prepare import FILES, MODELS


def varint(data, i):
    value = shift = 0
    while True:
        byte = data[i]
        i += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, i
        shift += 7
        if shift > 70:
            raise ValueError("Invalid protobuf varint")


def fields(data, a, b):
    while a < b:
        tag, a = varint(data, a)
        wire = tag % 8
        if wire == 0:
            val, a = varint(data, a)
            yield tag//8, wire, val
        elif wire == 2:
            n, a = varint(data, a)
            yield tag//8, wire, (a, a+n)
            a += n
        elif wire in (1, 5):
            a += 8 if wire == 1 else 4
        else:
            raise ValueError(f"Invalid or unsupported protobuf wire type {wire}")


def count(path):
    with path.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        graph = next(value for tag, wire, value in fields(data, 0, len(data)) if tag == 7 and wire == 2)
        total = 0
        for tag, wire, tensor in fields(data, *graph):
            if tag != 5 or wire != 2:
                continue
            dims, dtype = [], None
            for field, packing, value in fields(data, *tensor):
                if field == 1 and packing == 0:
                    dims.append(value)
                elif field == 1 and packing == 2:
                    i, b = value
                    while i < b:
                        dim, i = varint(data, i)
                        dims.append(dim)
                elif field == 2 and packing == 0:
                    dtype = value
            if dtype == 1:  # FLOAT
                total += prod(dims)
        return total


if __name__ == "__main__":
    for p in [*(MODELS / f for f in FILES),
              MODELS.parent / "sam/encoder.onnx", MODELS.parent / "sam/decoder.onnx",
              MODELS.parent / "sky/skywater_segformer_b2_fp32.onnx"]:
        print(p.name, p.stat().st_size, count(p), flush=True)
