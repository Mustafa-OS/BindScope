# BindScope

A biosensor needs a part that grabs the molecule you're testing for. Designing one is slow, and the hard part is making sure it doesn't also grab everything else in the sample. BindScope (the app is called Biosensor Studio) designs that part with AI and checks it against the look-alikes before anyone goes near a lab.

Built with Sebastian Khan Hummel and Zaid Haris at the Imperial AI Hackathon, 14–15 November 2026, in the AI for Science track.

Python · FastAPI · React · Electron · Claude API · BoltzGen · Boltz-2 · Qwen3.5 fine-tunes on Adaption

[![Biosensor Studio: reviewing the DNA sequence of a designed binder](docs/img/hero.jpg)](https://github.com/Mustafa-OS/BindScope/releases/download/media/BindScope-demo.mp4)

**[Watch the 35-second screen recording](https://github.com/Mustafa-OS/BindScope/releases/download/media/BindScope-demo.mp4)**

## What it does

- You say what you want to detect. Claude researches the target with web search and names the molecules in that sample most likely to be mistaken for it.
- BoltzGen, run on Tamarind Bio, designs nanobody candidates against the target's structure.
- Boltz-2 scores every candidate against the target and against each look-alike. Candidates are ranked on the gap between the two, which we call the selectivity margin.
- A small model we fine-tuned (Qwen3.5 4B with LoRA, trained on Adaption) turns the chosen candidate into a seven-stage lab plan, from ordering the gene to testing it against each look-alike.
- The app walks you through the plan step by step and compares the readings at the end. Five measured runs are committed, so it opens on real data without any keys.

## Limits

- Scores from a structure predictor filter candidates. They don't prove binding. Ranking on the margin is a comparison of one binder against two things, so most of the predictor's error cancels out.
- The lab steps and example readings in the app are simulated. No experiment has been run.
- Small-molecule targets work poorly, so the demo sticks to protein biomarkers.

## Run it

```bash
cp .env.example .env                      # optional keys: Anthropic, Tamarind, Adaption, Supabase
pip install -r requirements.txt
python scripts/download_model.py --all    # the 181 MB lab-plan adapter
uvicorn backend.app:app --port 8000
cd frontend && npm install && npm run dev # in a second terminal
```

Keys are only needed to design a new target. Without the adapter the lab plan falls back to hosted inference. `python scripts/demo_check.py` tests every link in the chain.

The model table, evaluation, scripts and repository layout are in [docs/DETAILS.md](docs/DETAILS.md).

---

<sub>Built by <b>Mustafa Suleman</b>, MEng Design Engineering, Imperial College London · <a href="https://github.com/Mustafa-OS">More projects</a> · <a href="https://www.linkedin.com/in/mustafaosuleman/">LinkedIn</a></sub>
