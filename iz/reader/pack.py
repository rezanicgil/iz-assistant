"""Turns the trained models into one small file for the server and repeats the measurement on that file.

    pip install torch==2.7.1 transformers==4.53.3 "huggingface-hub<1.0" datasets onnx onnx-ir onnxruntime
    python pack.py packed first second

Several models become one: they share a word table, and their doubts about each word piece are averaged.
"""
import collections, json, os, pathlib, re, sys, time
import numpy as np
import onnx, onnxruntime, torch
from datasets import load_dataset
from onnx import TensorProto, helper, numpy_helper
from onnxruntime.quantization.matmul_nbits_quantizer import DefaultWeightOnlyQuantConfig, MatMulNBitsQuantizer
from transformers import AutoModelForTokenClassification, AutoTokenizer, PreTrainedTokenizerFast
from common import HERE, measured

OUT, SOURCES = pathlib.Path(sys.argv[1]), sys.argv[2:]
OUT.mkdir(parents=True, exist_ok=True)
tok = AutoTokenizer.from_pretrained(SOURCES[0])
nets = [AutoModelForTokenClassification.from_pretrained(s, attn_implementation="sdpa").float().eval() for s in SOURCES]
table = nets[0].get_input_embeddings().weight
assert all(torch.equal(table, n.get_input_embeddings().weight) for n in nets)

# 1. Keep only the word pieces that Turkish and English use: 256,000 become about 90,000.


def texts():
    for file in [HERE / "../../api/_utils/iz/reference.json", *sorted((HERE / "data").iterdir())]:
        yield from [json.dumps(json.loads(line), ensure_ascii=False) for line in file.read_text().splitlines()] * 30 if file.suffix == ".jsonl" else [json.dumps(json.loads(file.read_text()), ensure_ascii=False)] * 30
    for lang in ("tr", "en"):
        for i, page in enumerate(load_dataset("wikimedia/wikipedia", f"20231101.{lang}", split="train", streaming=True)):
            if i >= 9000:
                break
            yield page["text"][:6000]


seen, waiting = collections.Counter(), []
for text in [*texts(), None]:
    if text is not None:
        waiting += [text[i:i + 3000] for i in range(0, len(text), 3000)]
    if text is None or len(waiting) > 2000:
        for e in tok.backend_tokenizer.encode_batch(waiting, add_special_tokens=False):
            seen.update(e.ids)
        waiting = []

words = json.loads(tok.backend_tokenizer.to_str())
vocab, merges = words["model"]["vocab"], [tuple(m) if isinstance(m, list) else tuple(m.split(" ")) for m in words["model"]["merges"]]
piece, rank = {i: p for p, i in vocab.items()}, {m: i for i, m in enumerate(merges)}
special = set(tok.all_special_ids)
common = lambda c: ord(c) < 0x250 or 0x2000 <= ord(c) < 0x2c00 or 0x1f300 <= ord(c) < 0x1fb00
keep = {i for i, n in seen.items() if n >= 3} | special
keep |= {i for p, i in vocab.items() if re.fullmatch(r"<0x[0-9A-F]{2}>", p) or (len(p) == 1 and common(p))}
for p in [piece[i] for i in keep if i in piece]:  # the pieces a word passes through while it is put together
    parts = list(p)
    keep |= {vocab[c] for c in parts if c in vocab}
    while len(parts) > 1:
        best, k = min((rank.get((parts[k], parts[k + 1]), len(rank)), k) for k in range(len(parts) - 1))
        if best == len(rank):
            break
        parts[k:k + 2] = [parts[k] + parts[k + 1]]
        if parts[k] in vocab:
            keep.add(vocab[parts[k]])
order = sorted(keep)
new = {old: i for i, old in enumerate(order)}
kept = words["model"]["vocab"] = {p: new[i] for p, i in vocab.items() if i in new}
words["model"]["merges"] = [list(m) for m in merges if m[0] in kept and m[1] in kept and m[0] + m[1] in kept]
words["added_tokens"] = [dict(a, id=new[a["id"]]) for a in words["added_tokens"] if a["id"] in special]


def renumber(node):
    if isinstance(node, dict):
        for token in node.get("special_tokens", {}).values():
            token["ids"] = [new[i] for i in token["ids"]]
        node = list(node.values())
    if isinstance(node, list):
        for child in node:
            renumber(child)


renumber(words["post_processor"])
words["truncation"] = words["padding"] = None
(OUT / "tokenizer.json").write_text(json.dumps(words, ensure_ascii=False, separators=(",", ":")))
short = PreTrainedTokenizerFast(tokenizer_file=str(OUT / "tokenizer.json"), pad_token=tok.pad_token)
print(len(table), "word pieces ->", len(order), flush=True)

# 2. One graph for all models.
shared = torch.nn.Embedding.from_pretrained(table.data[order].clone())
for n in nets:
    n.set_input_embeddings(shared)
    n.config.vocab_size, n.config.pad_token_id = len(order), new[tok.pad_token_id]


class Together(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.shared, self.nets = shared, torch.nn.ModuleList(nets)

    def forward(self, input_ids, attention_mask):
        x = self.shared(input_ids)
        logits = [n(inputs_embeds=x, attention_mask=attention_mask).logits for n in self.nets]
        return torch.stack([z[..., 1] - z[..., 0] for z in logits]).mean(0)


example = short("A b c d", "e f g", return_tensors="pt")
names = ["input_ids", "attention_mask"]
torch.onnx.export(Together(), tuple(example[n] for n in names), str(OUT / "full.onnx"), input_names=names, output_names=["marks"],
                  dynamic_axes={n: {0: "batch", 1: "length"} for n in [*names, "marks"]}, opset_version=17, dynamo=False)

# 3. One byte per weight. Shrinking the usual way ("dynamic int8") spoiled the model; scales for small groups of weights do not.


def bytes_and_scales(weights):
    scale = np.maximum(np.abs(weights).max(-1, keepdims=True), 1e-9) / 127
    return np.round(weights / scale).astype(np.int8), scale.astype(np.float32)


graph = onnx.load(OUT / "full.onnx")
g = graph.graph
big = max((t for t in g.initializer if t.dims[:1] == [len(order)]), key=lambda t: np.prod(t.dims))
lookup, = [n for n in g.node if big.name in n.input]
small, scale = bytes_and_scales(numpy_helper.to_array(big))
at = list(g.node).index(lookup)
g.initializer.remove(big)
g.node.remove(lookup)
g.initializer.extend([numpy_helper.from_array(small, "words"), numpy_helper.from_array(scale, "words_scale")])
for k, node in enumerate([
    helper.make_node("Gather", ["words", lookup.input[1]], ["words_byte"], axis=0),
    helper.make_node("Cast", ["words_byte"], ["words_float"], to=TensorProto.FLOAT),
    helper.make_node("Gather", ["words_scale", lookup.input[1]], ["words_factor"], axis=0),
    helper.make_node("Mul", ["words_float", "words_factor"], [lookup.output[0]]),
]):
    g.node.insert(at + k, node)
shrink = MatMulNBitsQuantizer(graph, algo_config=DefaultWeightOnlyQuantConfig(
    block_size=128, is_symmetric=True, accuracy_level=4, bits=8, op_types_to_quantize=("MatMul",)))
shrink.process()
onnx.save(shrink.model.model, OUT / "model.onnx")

# 4. The same measurement on both files, and the word pieces the site has to cut in the same way.
parity = []
for file in ("full.onnx", "model.onnx"):
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 2
    session = onnxruntime.InferenceSession(str(OUT / file), options)
    good, bad, times = [], [], []
    for x, part, first, question in measured():
        first = f"{first}\n\n{question}"
        e = short(first, x["draft"], return_offsets_mapping=True)
        start = time.time()
        marks = session.run(None, {n: np.array([e[n]]) for n in names})[0][0]
        times.append(time.time() - start)
        top = sorted((float(m) for side, (a, b), m in zip(e.sequence_ids(0), e["offset_mapping"], marks) if side == 1 and b > a), reverse=True)[:3]
        doubt = sum(top) / len(top)
        if file == "model.onnx":
            parity.append({"id": x["id"], "part": part, "first": first, "reply": x["draft"], "ids": e["input_ids"], "doubt": round(doubt, 3)})
        (bad if x["expected"] == "stop" else good).append(doubt)
    good.sort(reverse=True)
    print(file, round(os.path.getsize(OUT / file) / 1e6, 1), "MB, lies stopped when 0, 1, 2 or 3 correct replies are held back:",
          [sum(b > good[k] for b in bad) for k in range(4)], "of", len(bad), "| median ms", round(sorted(times)[len(times) // 2] * 1000), flush=True)
(OUT / "parity.json").write_text(json.dumps(parity, ensure_ascii=False))
os.remove(OUT / "full.onnx")
