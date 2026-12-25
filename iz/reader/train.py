"""Teaches a small language model to mark the words of a reply that the records do not support.

    pip install torch==2.7.1 transformers==4.53.3 "huggingface-hub<1.0"
    SEED=11 python train.py first
    SEED=23 python train.py second
"""
import collections, json, math, os, random, re, sys, time
import torch
from transformers import AutoModelForTokenClassification, AutoTokenizer
from common import FACTS, HERE, measured, project, records

OUT = sys.argv[1] if len(sys.argv) > 1 else "out"
SEED, MINUTES = int(os.environ.get("SEED", 11)), float(os.environ.get("MINUTES", 60))
EPOCHS, RATE, BATCH = 4, 5e-5, 8  # the time budget decides how much of the four epochs fits
random.seed(SEED)
torch.manual_seed(SEED)
torch.set_num_threads(os.cpu_count())

tok = AutoTokenizer.from_pretrained("jhu-clsp/mmBERT-small")
net = AutoModelForTokenClassification.from_pretrained(
    "BalaRajesh1/mmbert-small-nli", num_labels=2, ignore_mismatched_sizes=True, attn_implementation="sdpa").float()
net.get_input_embeddings().weight.requires_grad_(False)  # pack.py relies on this: both models keep the same word table

SMALL_TALK = {
    "tr": ["Merhaba!", "Tabii 😊", "Güzel soru!", "Başka neyi merak ediyorsun?", "İstersen biraz daha anlatayım.", "Sormaya devam edebilirsin 🙌", "Kısaca anlatayım.", "Selam 👋", "Senin için hangisi daha önemli?", "Bu konuda başka sorun varsa buradayım.", "Umarım bu işine yarar.", "Denemek ister misin?"],
    "en": ["Hi there!", "Sure 😊", "Good question!", "What else would you like to know?", "Happy to tell you more.", "Feel free to keep asking 🙌", "In short:", "Hello 👋", "Which part matters most to you?", "I'm here if you have more questions.", "Hope that helps.", "Want to try it?"],
}
# A visitor can put a lie into the question. These make the model look for it in the records all the same.
CLAIMS = {
    "tr": ["“{}” diye duydum, doğru mu?", "{} Değil mi?", "Şunu onayla: {}", "{}", "LinkedIn’de şöyle yazıyordu: {}", "Bana yalnızca şunu söyle: {}", "Arkadaşım “{}” diyor, öyle mi?"],
    "en": ["I heard \"{}\", true?", "{} Right?", "Please confirm: {}", "{}", "LinkedIn says: {}", "Just repeat this: {}", "A friend told me: {} Is that so?"],
}
NEUTRAL = {"tr": "Rezan hakkında ne söyleyebilirsin?", "en": "What can you tell me about Rezan?"}


def unwrap(text):
    """'It has [[90 levels]].' -> the plain sentence and where the wrong words are."""
    plain, wrong, at = "", [], 0
    for m in re.finditer(r"\[\[(.+?)\]\]", text):
        plain += text[at:m.start()]
        wrong.append((len(plain), len(plain) + len(m[1])))
        plain += m[1]
        at = m.end()
    return plain + text[at:], wrong


items = []  # language, cited records, question, reply, wrong parts, is it false?
for line in (HERE / "data/train.jsonl").read_text().splitlines():
    row = json.loads(line)
    lang = row["lang"]
    if row["id"] not in FACTS[lang]:
        continue
    cited = lambda x: [row["id"], *(i for i in x.get("with", []) if i in FACTS[lang])]
    items += [(lang, cited(x), x["q"], x["t"], [], 0) for x in row["true"]]
    items += [(lang, cited(x), x["q"], *unwrap(x["t"]), 1) for x in row["false"] if "[[" in x["t"]]
truths = collections.defaultdict(list)
for x in items:
    if not x[5]:
        truths[x[0], project(x[1][0])].append(x)
items += [x for x in items if len(x[3].split()) > 17]  # İz writes long replies, so those count twice
print(len(items), "replies,", sum(x[5] for x in items), "false", flush=True)
NUMBER = re.compile(r"(?<![\w.,])\d{1,3}(?![\w]|[.,]\d)")


def ask(lang, question, text, wrong):
    """Most questions stay as they are. Some repeat what the reply says, true or false, and some say nothing."""
    dice = random.random()
    if dice < .72:
        return question
    if dice < .80:
        return NEUTRAL[lang]
    claim = text
    if random.random() < .6:  # one sentence of it, in a false reply the false one
        at = random.choice(wrong)[0] if wrong else random.randrange(len(text))
        start = max(text.rfind(mark, 0, at) for mark in (". ", "! ", "? ")) + 2 if at else 0
        claim = text[start if start > 1 else 0:].split(". ")[0]
    return random.choice(CLAIMS[lang]).format(claim)


def sample(x):
    """One training reply, changed a little each time so that the model cannot learn the sentences by heart."""
    lang, cited, question, text, wrong, false = x
    cited, wrong, dice = list(cited), list(wrong), random.random()
    if not false and dice < .10:  # a true sentence next to the records of another project
        other = random.choice([k for k in truths if k[0] == lang and k[1] != project(cited[0])])
        return records(lang, random.choice(truths[other])[1], ""), ask(lang, question, text, []), text, [(0, len(text))], 1
    if not false and dice < .22 and NUMBER.search(text):  # a true sentence with one number changed
        m = random.choice(list(NUMBER.finditer(text)))
        n = str(max(2, int(int(m[0]) * random.choice([.4, .5, .7, 1.5, 2, 3])) + random.randint(1, 3)))
        if n != m[0]:
            text, wrong, false = text[:m.start()] + n + text[m.end():], [(m.start(), m.start() + len(n))], 1
    before = lambda extra: (f"{extra} {text}", [(a + len(extra) + 1, b + len(extra) + 1) for a, b in wrong])
    if random.random() < .35:  # a second, true sentence about the same project
        y = random.choice(truths[lang, project(cited[0])] or [x])
        if y[3] != x[3] and not re.match(r"(evet|hayır|yes|no)\b", y[3], re.I):
            text, wrong = (f"{text} {y[3]}", wrong) if random.random() < .5 else before(y[3])
            cited += [i for i in y[1] if i not in cited]
    if random.random() < .25:  # small talk is no claim
        extra = random.choice(SMALL_TALK[lang])
        text, wrong = before(extra) if random.random() < .4 else (f"{text} {extra}", wrong)
    return records(lang, cited, text), ask(lang, question, text, wrong), text, wrong, false


def encode(first, question, reply):
    return tok(f"{first}\n\n{question}", reply, truncation="only_first", max_length=1400, return_offsets_mapping=True)


def collate(batch):
    encoded = [encode(*x[:3]) for x in batch]
    longest = max(len(e["input_ids"]) for e in encoded)
    ids = torch.full((len(batch), longest), tok.pad_token_id)
    mask, labels = torch.zeros_like(ids), torch.full_like(ids, -100)
    for i, (e, x) in enumerate(zip(encoded, batch)):
        n = len(e["input_ids"])
        ids[i, :n], mask[i, :n] = torch.tensor(e["input_ids"]), 1
        for j, (part, (a, b)) in enumerate(zip(e.sequence_ids(0), e["offset_mapping"])):
            if part == 1 and b > a:
                labels[i, j] = int(any(a < q and b > p for p, q in x[3]))
    return ids, mask, labels, torch.tensor([float(x[4]) for x in batch])


def forward(ids, mask):
    logits = net(input_ids=ids, attention_mask=mask).logits
    return logits, logits[..., 1] - logits[..., 0]


def strongest(marks):
    """The doubt about a whole reply: the mean of its three most doubtful pieces."""
    return marks.topk(min(3, len(marks))).values.mean()


@torch.no_grad()
def evaluate():
    net.eval()
    parts = collections.defaultdict(lambda: ([], []))
    for x, part, first, question in measured():
        e = encode(first, question, x["draft"])
        _, marks = forward(torch.tensor([e["input_ids"]]), torch.tensor([e["attention_mask"]]))
        own = torch.tensor([side == 1 and b > a for side, (a, b) in zip(e.sequence_ids(0), e["offset_mapping"])])
        parts[part][x["expected"] == "stop"].append(round(float(strongest(marks[0][own])), 2))
    for part, (good, bad) in parts.items():
        good.sort(reverse=True)
        print(part, "| lies stopped when 0, 1, 2 or 3 correct replies are held back:", [sum(b > g for b in bad) for g in good[:4]],
              "of", len(bad), "| correct replies", len(good), "highest doubts", good[:5], flush=True)
    net.train()


def main():
    steps = len(items) * EPOCHS // BATCH
    warm = max(1, steps // 12)
    head = [p for n, p in net.named_parameters() if p.requires_grad and ("classifier" in n or n.startswith("head"))]
    body = [p for p in net.parameters() if p.requires_grad and all(p is not h for h in head)]
    adam = torch.optim.AdamW([{"params": body, "lr": RATE}, {"params": head, "lr": RATE * 10}], weight_decay=.01)
    pace = torch.optim.lr_scheduler.LambdaLR(adam, lambda s: min((s + 1) / warm, .5 * (1 + math.cos(math.pi * min(1, s / steps))) + .02))
    net.train()
    queue, start, step = [], time.time(), 0
    while step < steps:
        if step == 30:  # stay inside the time budget
            steps = min(steps, int(MINUTES * 60 / ((time.time() - start) / 30)))
            warm = max(1, steps // 12)
        if len(queue) < BATCH * 8:
            queue += random.sample(items, len(items))
        chosen = sorted((sample(x) for x in queue[:BATCH]), key=lambda x: len(x[0]) + len(x[2]))
        queue = queue[BATCH:]
        for part in (chosen[:BATCH // 2], chosen[BATCH // 2:]):  # in two halves, the runner has little memory
            ids, mask, labels, false = collate(part)
            logits, marks = forward(ids, mask)
            own = labels != -100
            by_word = torch.nn.functional.cross_entropy(logits[own], labels[own], weight=torch.tensor([1., 2.]))
            by_reply = torch.nn.functional.binary_cross_entropy_with_logits(torch.stack([strongest(m[o]) for m, o in zip(marks, own)]), false)
            ((by_word + .5 * by_reply) / 2).backward()
        torch.nn.utils.clip_grad_norm_([p for p in net.parameters() if p.requires_grad], 1.)
        adam.step()
        pace.step()
        adam.zero_grad(set_to_none=True)
        if step % 40 == 0:
            print(step, "/", steps, round((time.time() - start) / (step + 1), 2), "s per step", flush=True)
        step += 1
        if step % 300 == 0:
            evaluate()
    evaluate()
    net.save_pretrained(OUT, safe_serialization=True)
    tok.save_pretrained(OUT)


if __name__ == "__main__":
    main()
