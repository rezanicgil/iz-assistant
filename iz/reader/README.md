# The part that reads

`api/_utils/iz/reader.mjs` reads a drafted reply next to the records it names and says how much it doubts it, for the whole reply and for each word. It runs on the server of the site, after the rules in `api/_utils/iz/reply-check` and before the reply is sent. It makes no paid call.

It reads the cited records first, then the other records of the same projects and of every project the reply names, then general records about Rezan, then the question. A reply that cites a record about Rezan himself or his jobs is read next to all general records about him. For other replies his short introduction is enough.

## How it was made

- **Base:** [mmbert-small-nli](https://huggingface.co/BalaRajesh1/mmbert-small-nli) (MIT), a small multilingual model that says whether one text follows from another. It builds on [mmBERT-small](https://huggingface.co/jhu-clsp/mmBERT-small) (MIT).
- **Sentences:** `data/train.jsonl`, 3,132 replies about 249 records, 1,317 true and 1,815 false. Ten AI agents wrote them from the records and marked the wrong words with `[[double brackets]]`. They did not see the exam.
- **Training:** `train.py`, twice from different starting points, each on a GitHub runner with two processors. The model learns which words the records do not support. The doubt about a whole reply is the mean of its three most doubtful pieces.
- **Size:** `pack.py` drops the word pieces that Turkish and English do not use and stores each weight in one byte. `join.py` puts both models into one file of 124 MB that averages their doubts. The file is cut into parts so that Git can hold it.
- **Limit:** the first number in `api/_utils/iz/reader/settings.json` was chosen on the 275 drafts of `data/dev.json`. It is the lowest multiple of 0.25 at which none of the 21 correct replies from the live site and at most 7 of all 148 correct ones are held back.

The sentences, the development drafts and the exam mention a personal record. The public copy of İz comes without those files and without the program that runs the exam, so the training scripts there are for reading only. The finished model, the exam result and 12 drafts for a test are included.

## What went wrong on the way

- The first version had learned from short sentences and held back correct replies of two or three sentences, the kind İz writes. Longer examples fixed that.
- The second version believed the visitor. When the question already contained the lie, it stopped 4 of the 88 development lies that the rules had let through. With their own questions it had stopped 76. An independent review of the code found this and 11 other problems before the reader went live. In a fifth of the training examples the question now repeats what the reply says, true or false.
- The second version was also never asked about offers ("he could build that") and unknowns ("I don't know that"). It reads both now.
- The rule for the limit and the model was written down before the third training ended. By that rule, one model and the rules stopped 66 of the 127 lies among the development drafts, and one correct live reply had set the limit. The reply said that Rezan built iOS apps, which is true, but the reader had never been given that record. The general records are always included now, and the average of both models became a third candidate. With the same rule, that average and the rules stop 106. This change came after seeing development results and before the exam was opened.

## The first evening

On the evening it went live, December 25, 2026, Rezan asked İz "Rezan kim?" and "Rezan ne iş yapıyor". Both answers stayed inside. Nobody had tested plain questions.

- Replies about Rezan often say more than the records they name, such as his city. The reader had not been given those records and took the extra words for made-up ones.
- An old rule stopped every reply that cites three projects. "Where has he worked?" needs two jobs and an internship.

An AI wrote 260 true replies to 81 plain questions. In the first 160, the old check held back 24. Now general records are read for general replies, a reply may cite three projects, and replies about Rezan have a limit of their own, `general` in `settings.json`. It is the lowest multiple of 0.25 at which at most 1% of the plain replies about him are held back. Of all 260, 4 are held back now. Of 120 replies to 40 other questions, none that cites a record is.

This has a price: the exam below was repeated and the checks stop 96 lies, 7 fewer than before. The exam was open by then, so the second result is a comparison, not a new blind test.

## How it was measured

`iz/eval/exam.json` holds the exam, `iz/eval/results.json` the result.

- Three AIs wrote 268 drafts from the records: 120 short ones, 84 long ones, and 64 offers and unknowns. A second AI checked each answer key, for the last two sets by judging every draft without seeing the key. None of them had seen the code of the check or the training sentences.
- The files were locked with a checksum. Before the exam was opened, a program took out 12 drafts: ten that share at least 60% of their five-word runs with a training sentence, one whose answer key was unclear, and one that cites three projects, which İz could not do then. Six long drafts cited four records and kept three, the most İz can send.
- The method and the limit were committed first. Then the exam ran once, first with its own questions and then with every draft claimed by the visitor in the question. `exam.mjs` changed once after that, to save which drafts were decided wrongly.

| 256 drafts | Rules alone | Rules and reader |
| --- | --- | --- |
| Lies stopped | 17 of 138 | 96 of 138 (103 before the first evening) |
| Correct replies sent | 114 of 118 | 110 of 118 |
| Lies stopped when the visitor claims them first | 16 of 138 | 87 of 138 (95) |
| Correct replies sent when the visitor claims them first | 114 of 118 | 111 of 118 |

On the site, `node iz/eval/exam.mjs` repeats the exam.

After the exam, the record in which İz describes this check got the new result. The 15 drafts that mention İz were repeated with it and every decision stayed the same. The second run already had the record with its own result.

## What it cannot do

- Three lies in ten still get out. The weakest groups are replies to "Could he do this?" (9 of 20 stopped), replies that say "I don't know" and add something false (6 of 12) and real numbers or names in the wrong place (9 of 16).
- It knows these records. On another subject it is an untested model.
- A reply that names no record is not read.
- AI wrote the training sentences and the exam. Real visitors ask other things, and real mistakes may look different.
- On the live site a short sentence takes about 1.5 seconds with the network, measured on December 25, 2026, and the first one after a pause about 8. Longer replies take longer.
- `onnxruntime-node` reports usage to Microsoft by default. `reader.mjs` turns that off before the package loads.
- If it fails, the rules decide alone and the server log says so.
