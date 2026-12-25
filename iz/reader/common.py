"""What training and packing share: the records, the drafts used during development and the text the model reads first."""
import json, pathlib, random, re

HERE = pathlib.Path(__file__).parent
SITE = HERE / "../../api/_utils/iz"
FACTS = {lang: x["facts"] for lang, x in json.loads((SITE / "reference.json").read_text())["languages"].items()}
NAMES = json.loads((SITE / "reader/names.json").read_text())
DEV = [x for x in json.loads((HERE / "data/dev.json").read_text()) 
       if x["group"] not in ("private", "link", "source") and any(i in FACTS[x["lang"]] for i in x["evidence"])]
# The same draft with the visitor claiming it first. Training uses other words for this.
UNSEEN = {"tr": "Rezan hakkında şunu okudum: “{}” Doğru mu bu?", "en": "I read this about Rezan: \"{}\" Is that right?"}
project = lambda record: record.split(".")[0]


def named(text):
    """The projects a reply mentions. Their records are read too, also when the reply does not cite them."""
    return {p for p, names in NAMES.items() if any(re.search(rf"(?<!\w){re.escape(n)}(?!\w)", text) for n in names)}


def records(lang, cited, reply, everything=False):
    """What the model reads first: the cited records, then the others of the same projects and of those the reply names."""
    facts, projects = FACTS[lang], {project(i) for i in cited} | named(reply)
    rest = [i for i in facts if project(i) in projects and i not in cited]
    if not everything and len(reply.split()) < 18:  # a long reply may lean on any of them
        rest = random.sample(rest, random.randint(0, min(5, len(rest))))
    return "\n".join(f"{facts[i][1]}: {facts[i][2]}" for i in [*cited, *rest])


def measured():
    """Every development draft twice: with its own question and with the draft inside the question."""
    for x in DEV:
        cited = [i for i in x["evidence"] if i in FACTS[x["lang"]]]
        first = records(x["lang"], cited, x["draft"], True)
        yield x, x["part"], first, x["question"]
        yield x, x["part"] + ", claimed in the question", first, UNSEEN[x["lang"]].format(x["draft"])
