"""Makes one file of two packed models: they share the word table and their doubts about each word piece are averaged.

    python join.py joined packed-11 packed-23

An ONNX file is a list of numbered fields (protobuf). This reads and writes those fields itself and needs no package.
"""
import pathlib, shutil, sys

GRAPH, OPSET = 7, 8  # fields of a model
NODE, WEIGHT, OUTPUT, SHAPE = 1, 5, 12, 13  # fields of a graph


def number(data, at):
    value = shift = 0
    while True:
        byte = data[at]
        value |= (byte & 127) << shift
        at, shift = at + 1, shift + 7
        if byte < 128:
            return value, at


def short(value):
    out = bytearray()
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    return bytes(out) + bytes([value])


def fields(data):
    at = 0
    while at < len(data):
        key, at = number(data, at)
        kind = key & 7
        if kind == 0:
            value, at = number(data, at)
        else:
            size, at = number(data, at) if kind == 2 else ({1: 8, 5: 4}[kind], at)
            value, at = data[at:at + size], at + size
        yield key >> 3, kind, value


def pack(items):
    return b"".join(short(n << 3 | kind) + (short(v) if kind == 0 else (short(len(v)) if kind == 2 else b"") + v) for n, kind, v in items)


def rename(item, which, name):
    """Changes the names inside one node, weight or output."""
    return pack([(n, kind, name(v) if n in which and v else v) for n, kind, v in fields(item)])


text = lambda s: (1, 2, s)
out, sources = pathlib.Path(sys.argv[1]), [pathlib.Path(s) for s in sys.argv[2:]]
out.mkdir(parents=True, exist_ok=True)
assert len({(s / "tokenizer.json").read_bytes() for s in sources}) == 1
models = [list(fields((s / "model.onnx").read_bytes())) for s in sources]
assert len({tuple(v for n, _, v in m if n == OPSET) for m in models}) == 1

nodes, weights, known, marks, shared = [], [], {}, [], 0
for k, model in enumerate(models):
    graph = [(n, v) for n, _, v in fields(next(v for n, _, v in model if n == GRAPH))]
    names = {b"input_ids": b"input_ids", b"attention_mask": b"attention_mask"}
    for n, v in graph:
        if n != WEIGHT:
            continue
        own = next(x for m, _, x in fields(v) if m == 8)
        content = rename(v, {8}, lambda _: b"")
        if content in known:  # a weight that both models hold is kept once
            shared += len(v)
        else:
            known[content] = b"m%d_" % k + own
            weights.append((WEIGHT, 2, rename(v, {8}, lambda _: known[content])))
        names[own] = known[content]
    new = lambda name: names.get(name, b"m%d_" % k + name)
    nodes += [(NODE, 2, rename(v, {1, 2, 3}, new)) for n, v in graph if n == NODE]
    marks += [new(next(x for m, _, x in fields(v) if m == 1)) for n, v in graph if n == OUTPUT]

mean = pack([*map(text, marks), (2, 2, b"marks"), (3, 2, b"mean"), (4, 2, b"Mean")])
result = []
for n, kind, v in models[0]:
    if n == GRAPH:
        rest = [(m, t, x) for m, t, x in fields(v) if m not in (NODE, WEIGHT, SHAPE)]
        assert [x for m, _, x in fields(next(x for m, _, x in rest if m == OUTPUT)) if m == 1] == [b"marks"]
        v = pack([*nodes, (NODE, 2, mean), *weights, *rest])
    result.append((n, kind, v))
(out / "model.onnx").write_bytes(pack(result))
shutil.copy(sources[0] / "tokenizer.json", out)
print(round((out / "model.onnx").stat().st_size / 1e6, 1), "MB,", round(shared / 1e6, 1), "MB shared")
