// Build the demo and judging document.
//   node scripts/make_demo_doc.js
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
  LevelFormat, PageBreak,
} = require('docx')
const fs = require('fs')

const ACCENT = '087F72'
const INK = '172322'
const MUTED = '52615E'
const SOFT = 'E3F3EE'
const CAUTION_BG = 'FFF2DC'

const W = 9360 // usable width in DXA for A4 with 1" margins

const p = (text, opts = {}) => new Paragraph({
  spacing: { after: opts.after ?? 120, before: opts.before ?? 0 },
  alignment: opts.align,
  children: [new TextRun({ text, bold: opts.bold, italics: opts.italics,
    color: opts.color, size: opts.size, font: 'Calibri' })],
})

const rich = (runs, opts = {}) => new Paragraph({
  spacing: { after: opts.after ?? 120, before: opts.before ?? 0 },
  children: runs.map(r => new TextRun({ ...r, font: 'Calibri' })),
})

const bullet = (text, level = 0) => new Paragraph({
  numbering: { reference: 'dots', level },
  spacing: { after: 80 },
  children: [new TextRun({ text, font: 'Calibri' })],
})

const say = (text) => new Paragraph({
  spacing: { after: 140, before: 60 },
  indent: { left: 360 },
  border: { left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT, space: 12 } },
  children: [new TextRun({ text, italics: true, color: INK, font: 'Calibri' })],
})

const note = (text) => new Paragraph({
  spacing: { after: 140, before: 60 },
  shading: { type: ShadingType.CLEAR, fill: CAUTION_BG },
  indent: { left: 180, right: 180 },
  children: [new TextRun({ text, font: 'Calibri', color: INK })],
})

function table(headers, rows, widths) {
  const cell = (text, { head = false, bold = false } = {}, width) => new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: head ? { type: ShadingType.CLEAR, fill: SOFT } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    children: [new Paragraph({
      spacing: { after: 0 },
      children: [new TextRun({ text, bold: head || bold, font: 'Calibri', size: 20 })],
    })],
  })
  return new Table({
    columnWidths: widths,
    width: { size: W, type: WidthType.DXA },
    rows: [
      new TableRow({ tableHeader: true,
        children: headers.map((h, i) => cell(h, { head: true }, widths[i])) }),
      ...rows.map(r => new TableRow({
        children: r.map((c, i) => cell(String(c), { bold: i === 0 && r.length > 2 }, widths[i])),
      })),
    ],
  })
}

const heading = (text, level) => new Paragraph({ text, heading: level })

const doc = new Document({
  numbering: {
    config: [{
      reference: 'dots',
      levels: [
        { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 360, hanging: 240 } } } },
        { level: 1, format: LevelFormat.BULLET, text: '◦', alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left: 720, hanging: 240 } } } },
      ],
    }],
  },
  styles: {
    default: {
      document: { run: { font: 'Calibri', size: 22, color: INK } },
      title: { run: { font: 'Calibri', size: 52, bold: true, color: INK },
        paragraph: { spacing: { before: 0, after: 120 }, keepNext: true } },
      heading1: { run: { font: 'Calibri', size: 32, bold: true, color: ACCENT },
        paragraph: { spacing: { before: 360, after: 140 }, keepNext: true } },
      heading2: { run: { font: 'Calibri', size: 26, bold: true, color: INK },
        paragraph: { spacing: { before: 240, after: 100 }, keepNext: true } },
      heading3: { run: { font: 'Calibri', size: 23, bold: true, color: MUTED },
        paragraph: { spacing: { before: 180, after: 80 }, keepNext: true } },
    },
  },
  sections: [{
    properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    children: [
      new Paragraph({ text: 'Biosensor Studio', heading: HeadingLevel.TITLE }),
      p('Designing a recognition element, and checking whether it is actually selective.',
        { color: MUTED, size: 24, after: 60 }),
      p('Imperial AI Hackathon, 15 November 2026 · AI for Science · Best Use of Adaption · Best-Designed AI Product',
        { color: MUTED, size: 18, after: 280 }),

      // ---------------------------------------------------------------- story
      heading('1. The story', HeadingLevel.HEADING_1),
      p('A biosensor needs a recognition element: a molecule that sticks to the thing you want to detect. Tools like BoltzGen can now design one from scratch in under an hour. That part is close to solved.'),
      p('The part nobody checks is whether the binder is selective. A gluten sensor that also binds every other wheat protein is not a gluten sensor. The design tool does not test this, because it was never asked to.'),
      rich([
        { text: 'So we built the step that comes after design. ', bold: true },
        { text: 'The system narrows a vague request to one molecule using only official databases, designs binders against it, then scores every design against the target ' },
        { text: 'and', italics: true },
        { text: ' against the things it might confuse it with. The difference between those two numbers is the selectivity margin, and it is the whole product.' },
      ]),

      heading('What we found', HeadingLevel.HEADING_2),
      p('Across five protein targets we designed and scored 23 binders. All 23 passed BoltzGen’s own quality filters.'),
      table(
        ['Target', 'Designs', 'Selective', 'Best margin'],
        [
          ['Bet v 1 (birch pollen)', '5', '3', '+0.468'],
          ['Alpha/beta-gliadin (gluten)', '5', '2', '+0.370'],
          ['Beta-lactoglobulin (milk)', '5', '1', '+0.260'],
          ['Interleukin-6', '5', '0', '−0.037'],
          ['TNF-alpha', '3', '0', '−0.074'],
        ],
        [3400, 1500, 1800, 2660],
      ),
      p('', { after: 120 }),
      rich([
        { text: 'Six of twenty-three are selective. ', bold: true },
        { text: 'Seventeen bind an interferent at least as strongly as the target — and every one of them had already passed the design tool’s filters. For two targets the honest answer is that there is no usable binder, and the app says so rather than ranking five bad ones.' },
      ]),
      p('On gliadin we also ran a second structure predictor. AlphaFold and Boltz-2 agree on the designs they both think are poor, and disagree by 0.51 on the single design worth picking. One confidence number would have hidden that entirely.'),

      heading('The one sentence', HeadingLevel.HEADING_2),
      say('We take a vague request, narrow it to one molecule using only official databases, design binders, and then test whether they are actually selective — which is the step everyone skips, and it fails more often than it works.'),

      new Paragraph({ children: [new PageBreak()] }),

      // ----------------------------------------------------------- demo steps
      heading('2. The demo, step by step', HeadingLevel.HEADING_1),
      p('About five minutes. Check the footer reads “Live backend · Synced” before starting.', { color: MUTED }),

      heading('Step 1 — Projects screen', HeadingLevel.HEADING_2),
      p('Do nothing. Let them read the five project rows.'),
      say('These are five protein targets. For each one we designed binders and tested whether they are selective. Read the second line — two of them produced nothing usable, and the app says so.'),

      heading('Step 2 — Start a new study', HeadingLevel.HEADING_2),
      p('Click New +, then type exactly:'),
      new Paragraph({
        spacing: { after: 140 },
        shading: { type: ShadingType.CLEAR, fill: 'EEF1EF' },
        indent: { left: 180, right: 180 },
        children: [new TextRun({ text: 'I want to detect gluten in bread for a customer with coeliac disease',
          font: 'Consolas', size: 20 })],
      }),
      p('Press Cmd+Enter. It takes about 25 seconds.'),
      say('It is searching UniProt and the protein structure database right now. No web search — only official databases, so every identifier on screen can be checked by anyone in this room.'),

      heading('Step 3 — The identification', HeadingLevel.HEADING_2),
      p('Wait for “Research complete · Worked for 24s · 16 database lookups”. Point at the card: Alpha/beta-gliadin MM1 · P18573 · 2NNA at 2.1 Å.'),
      say('Gluten is not one molecule, it is a mixture. It narrowed that to alpha-gliadin, the family that matters for coeliac disease. It checked ten of them and only this one has a real experimental structure — the other nine were rejected by the tool, not the model, because you cannot design a binder without a structure.'),
      p('If there is time, open “Read full update” and point at the caveats it volunteered:'),
      bullet('That this structure is the gluten peptide bound to an immune receptor, not the free protein.'),
      bullet('That baking changes the protein and which parts are exposed.'),
      bullet('That other gluten proteins will not be detected by this binder.'),
      p('Nobody asked it for any of those.', { italics: true, color: MUTED }),

      heading('Step 4 — Design', HeadingLevel.HEADING_2),
      p('Click “Design binders”, then scroll down. Point at “real Tamarind output” and the ranking.'),
      table(
        ['Design', 'Selectivity margin', 'Reading'],
        [
          ['D001', '+0.37', 'prefers the target'],
          ['D004', '+0.01', 'effectively a tie'],
          ['D002', '−0.04', 'binds the wrong thing harder'],
        ],
        [2000, 3000, 4360],
      ),
      p('', { after: 120 }),
      say('That number is the selectivity margin. Positive means it prefers the target. Negative means it binds the wrong thing harder. Three of these five are negative — and all five passed BoltzGen’s own quality filters first. That gap is what we built.'),

      heading('Step 5 — The comparison that sells it', HeadingLevel.HEADING_2),
      p('Open Bet v 1, select D001, scroll to Evidence.'),
      say('Birch pollen. 73 out of 100 on the target, and 14, 15 and 26 on the three things it might confuse it with. That is a clean result.'),
      p('Go back. Open Interleukin-6, scroll to Evidence.'),
      say('Same pipeline, opposite answer. Every design here binds an interferent harder than the target. BoltzGen made ten and none passed its own filters. The honest answer for this target is “no usable binder”, and the app says that instead of ranking five bad ones.'),
      note('Spend the most time here. One target where the tool found something and one where it did not is the clearest statement of what the pipeline is for.'),

      heading('Step 6 — The lab plan', HeadingLevel.HEADING_2),
      p('Click Prepare in the stage bar. Point at “From DNA to tested protein · 7 stages · 10d 6h planned”.'),
      say('This is our own fine-tuned model, running on this laptop — not an API call. It takes the design and writes the plan to make it and test it, separating hands-on work from waiting.'),

      heading('Step 7 — The experiment', HeadingLevel.HEADING_2),
      p('Click “Start test demo”. Six steps. At each measurement, click “Use example reading”, then “Save & next step”.'),
      table(
        ['Step', 'Channel', 'Value to enter', 'What to say'],
        [
          ['1 Confirm setup', '—', 'nothing', 'Four channels: blank, target, interferent, control.'],
          ['2 Assay buffer', 'A', '0.31', 'The blank. Everything is read against this.'],
          ['3 Target sample', 'B', '1.24', 'The target responding — four times the blank.'],
          ['4 Interferent', 'C', '0.53', 'See below.'],
          ['5 Control', 'D', '0.32', 'Separates a real binder from a sticky surface.'],
          ['6 Review', '—', 'nothing', 'Measured margin against the predicted one.'],
        ],
        [2100, 1100, 1900, 4260],
      ),
      p('', { after: 120 }),
      say('Channel C is the one that matters. It is not a random interferent — it is the one this design scored closest to. If it lit up here, the design would be useless.'),
      note('If the “Use example reading” button is not visible, type the four numbers by hand: 0.31, 1.24, 0.53, 0.32.'),

      heading('Step 8 — Results', HeadingLevel.HEADING_2),
      p('Point at the headline: “Target response is 4.2× the interferent response”. Then, before anyone asks:'),
      say('This screen is simulated — it says so on screen. No experiment has been run. Everything before this screen is real: the database lookups, the designs, the scores.'),
      note('Do not skip that sentence. Volunteering it reads as rigour; being caught does not.'),

      heading('If something goes wrong', HeadingLevel.HEADING_2),
      table(
        ['Problem', 'What to do'],
        [
          ['Prepare says no model plan yet', 'Wait ~70 s — the model is loading onto the GPU — or open another project'],
          ['Candidates look like demo data', 'That project has no run; go back and open one of the five'],
          ['The chat is slow', 'It is doing live database lookups. Say so.'],
          ['Anything else', 'Open Bet v 1 and talk through it — it needs no live calls'],
        ],
        [3600, 5760],
      ),

      new Paragraph({ children: [new PageBreak()] }),

      // ------------------------------------------------------------- adaption
      heading('3. Our use of Adaption', HeadingLevel.HEADING_1),
      p('We used both halves of the platform — Adaptive Data to generate a training set, AutoScientist to fine-tune and evaluate a model on it. The more interesting part is what happened in between.'),

      heading('What the model does', HeadingLevel.HEADING_2),
      p('In: a job specification plus the chosen candidate. Out: a seven-stage laboratory plan — order the gene, transform, express, purify, assay the target, assay each interferent, analyse.'),
      p('It does no biology. Every fact in the product — accessions, structures, iPTM scores, selectivity margins — comes from the databases and from Boltz at runtime. The model does one job: convert a specification into a correctly shaped plan that the interface can render and a person can follow.'),

      heading('Where Adaption sits', HeadingLevel.HEADING_2),
      table(
        ['Step', 'Who', 'What happened'],
        [
          ['Generate data', 'Adaption — Adaptive Data', 'datasets.invent turned 4 hand-written protocols into 1,500 rows'],
          ['Audit and clean', 'us', '0 of 1,500 passed our validator; repaired to 1,010'],
          ['Fine-tune', 'Adaption — AutoScientist', 'LoRA on Qwen3.5-4B, 126 steps, 6 epochs'],
          ['Evaluate', 'Adaption — AutoScientist', 'win rate 0.6957 against the base model'],
          ['Run it', 'us, this laptop', 'Adaption streams a LoRA adapter; it does not host it'],
        ],
        [1900, 2600, 4860],
      ),
      p('', { after: 120 }),
      note('That last row matters and judges may test it: Adaption does not serve your fine-tuned model. You download an adapter and run inference yourself. That is why the lab plan runs on this laptop’s GPU at about 70 seconds, and why “it runs locally” is a real property rather than a slogan.'),

      heading('How we got the dataset', HeadingLevel.HEADING_2),
      p('We wrote four laboratory protocols by hand — for C-reactive protein, cardiac troponin I, interleukin-6 and calprotectin — each with seven stages, equipment, consumables and an observable checkpoint. Those were the seeds.'),
      p('Adaption’s datasets.invent expanded them to 1,500 rows. We then wrote a validator and ran it against that output.'),
      rich([{ text: 'Zero of the 1,500 rows passed.', bold: true, color: 'A93232' }], { after: 100 }),
      table(
        ['Rows', 'Fault'],
        [
          ['1,291', 'safety_notes was a paragraph where the interface expects a list'],
          ['988', 'named binder formats BoltzGen cannot build — scFv 382, affibody 285'],
          ['328', 'the prompt was not valid JSON at all'],
          ['202', 'no real UniProt accession for the target'],
          ['186', 'distinct binder-format strings, some not biology — “biochar_amendment”, “memory_layout_optimizer”'],
        ],
        [1400, 7960],
      ),
      p('', { after: 120 }),
      p('The laboratory content was mostly fine; the structure around it was not. So we repaired rather than regenerated — scFv, affibody, DARPin, monobody and Fab are all small engineered protein scaffolds, so they map onto one real format; VHH and single-domain antibody are nanobodies; aptamers and hydrogels are not proteins and were dropped.'),
      rich([
        { text: 'Result: 1,010 rows, 100% passing the validator, proteins only, in the three binder formats BoltzGen can actually build.', bold: true },
      ]),

      heading('How the fine-tuning went', HeadingLevel.HEADING_2),
      table(
        ['', 'First attempt', 'Second attempt'],
        [
          ['Training data', '1,500 uncleaned rows', '1,010 cleaned rows'],
          ['Epochs', '1', '3 requested, 6 run'],
          ['Augmentation', 'on', 'off'],
          ['Win rate', '0.5733', '0.6957'],
        ],
        [2400, 3480, 3480],
      ),
      p('', { after: 120 }),
      rich([
        { text: 'The gain came from fixing the data, not from changing the model. ', bold: true },
        { text: 'Same base model, same method, same platform. We also turned augmentation off: Adaption’s augmentation step had produced about 94% unrelated rows — ecological risk assessments for snakes and geckos inside a protein dataset — and its own grader scored the enhancement at −2.2%, meaning it rated its own output slightly worse than the input.' },
      ]),

      heading('What 0.6957 actually measures — say this carefully', HeadingLevel.HEADING_2),
      p('An LLM judge compares our fine-tune’s output against the base model’s on held-out prompts. 0.6957 is how often it prefers ours.'),
      note('It is a preference score, not an accuracy figure. The held-out prompts come from the same synthetic distribution the model trained on, so it measures consistency with that data. Both models could be confidently wrong about the same chemistry and this number would not move.'),
      p('If asked directly: “It means our model beats the base model about 70% of the time on held-out prompts, judged by an LLM. It does not mean the protocols are 70% correct — nothing here measures that.”'),

      heading('What we tested, and what we did not', HeadingLevel.HEADING_2),
      p('Tested programmatically on every run:', { bold: true, after: 60 }),
      bullet('Nine top-level fields present, in the required order'),
      bullet('Exactly seven stages, with the required names'),
      bullet('Equipment drawn from a closed fourteen-item list, never invented'),
      bullet('controls and safety_notes are lists, not prose'),
      bullet('The interferent stage names every interferent in the job specification'),
      bullet('1,010 of 1,010 training rows pass that same validator'),
      p('Not tested:', { bold: true, before: 120, after: 60 }),
      bullet('Whether the durations, reagents or volumes are scientifically right'),
      bullet('Whether any protocol would work at a bench'),
      bullet('No wet-lab scientist has reviewed any of it'),

      heading('Awkward questions, and honest answers', HeadingLevel.HEADING_2),
      p('“Why fine-tune — couldn’t a large model do this?”', { bold: true, after: 40 }),
      p('Yes, and with better prose. The fine-tune buys format discipline and runs locally, so no laboratory data leaves the machine and there is no per-call cost. Honestly: at 126 steps it has not fully learned the task, which is why the local path still states the task in the prompt alongside the adapter.'),
      p('“126 steps sounds very small.”', { bold: true, before: 100, after: 40 }),
      p('It is. AutoScientist samples a subset regardless of how much data you supply — 1,010 rows produced 126 steps at batch size 1. That is platform behaviour we did not control and would investigate with more time.'),
      p('“Is the laboratory plan trustworthy?”', { bold: true, before: 100, after: 40 }),
      p('The shape is. The chemistry has not been reviewed by anyone qualified. We would not run it without a supervisor reading it first.'),
      p('“What would you do with another week?”', { bold: true, before: 100, after: 40 }),
      p('Have a wet-lab scientist rewrite the four seed protocols, regenerate from those, and evaluate against published methods rather than against the base model.'),

      new Paragraph({ children: [new PageBreak()] }),

      // ---------------------------------------------------------------- figma
      heading('4. Our use of Figma', HeadingLevel.HEADING_1),
      p('The interface was designed before it was built. Three written design passes produced a visual system, a component inventory and a frame list, and the application implements them.'),

      heading('The design problem', HeadingLevel.HEADING_2),
      p('This product shows numbers that look like measurements and are not. A predicted confidence score rendered in the same style as a laboratory reading invites a scientist to trust it the same way. Most of the design work went into keeping those two things visibly separate.'),
      p('Three rules came out of that, and they drive the whole interface:'),
      bullet('Every number carries its method, its units and its direction. A score never appears bare.'),
      bullet('Missing evidence is stated, not hidden. “Not tested” is a real state with its own styling, not an empty cell.'),
      bullet('Simulated data is labelled wherever it appears, in the same weight as the data itself.'),

      heading('The visual system', HeadingLevel.HEADING_2),
      p('A full token set was specified before any component was drawn — colour, typography, spacing, radii, elevation, icon rules and focus styles.'),
      table(
        ['Token', 'Value', 'Use'],
        [
          ['canvas', '#F5F6F4', 'Main porcelain background'],
          ['surface', '#FFFFFF', 'Evidence pane, candidate table, inputs'],
          ['accent', '#087F72', 'Primary actions and active selection'],
          ['accent-soft', '#E3F3EE', 'Selected row and selection chips'],
          ['stage', '#111918', 'The molecular viewport'],
          ['caution', '#8C4B0D', 'Missing evidence and recoverable warnings'],
          ['focus', '#2563EB', 'Keyboard focus — deliberately not the accent'],
        ],
        [2200, 1900, 5260],
      ),
      p('', { after: 120 }),
      p('Two decisions there are worth pointing at. Focus is a different colour from selection, so a keyboard user can always tell which row is focused and which is chosen — a distinction most interfaces collapse. And small text on the selected-row tint uses a darker variant of the accent, because the base accent does not meet contrast on that background.'),
      p('Colour is never the only signal. Selection also carries an outline and a text label, so the interface works for colour-blind users.'),

      heading('Components and states', HeadingLevel.HEADING_2),
      p('Twelve components were specified with their full variant sets before implementation. The variant lists are long on purpose, because the states that matter in this product are the unhappy ones.'),
      table(
        ['Component', 'Variants that mattered'],
        [
          ['Run strip', 'draft / starting / queued / running / complete / partial / failed / cancelled'],
          ['Metric cell', 'value / pending / unavailable / failed — each with label, unit, direction and source'],
          ['Evidence statement', 'fact / computed / interpretation, with source link and missing-evidence disclosure'],
          ['Molecular stage', 'target only / selected pose / loading / no pose / render failure'],
          ['Target chip', 'resolved / ambiguous / incomplete'],
        ],
        [2600, 6760],
      ),
      p('', { after: 120 }),
      p('The evidence statement component is the clearest example of design driving engineering. Separating “fact” from “computed” from “interpretation” in the design forced the backend to track where each claim came from — which is why the application can now state, per run, what it establishes and what it does not.'),

      heading('From Figma to the build', HeadingLevel.HEADING_2),
      p('The file was organised in eight pages — direction, foundations, components, main flow, states, iteration, compact layouts and prototype notes — with frames built in a fixed order starting from the workspace view, which was the visual benchmark everything else had to match.'),
      p('Thirty-nine design assets were exported and are in the repository. The implemented interface uses the specified tokens directly: the porcelain canvas, the teal accent, the dark molecular stage, the 12 px panel radius and the 44 px primary button height are all as drawn.'),
      note('One instruction in the design brief is worth quoting, because we kept to it: “annotate where the later implementation needs a real molecule renderer; do not invent molecular structures or use decorative generated art as scientific output.” The molecular stage shows real PDB structures and real predicted complexes. The only generated artwork in the product is the small per-candidate sketch in the list, which is drawn from each design’s own amino acid sequence and labelled as a sketch rather than a structure.'),

      heading('What to show a design judge', HeadingLevel.HEADING_2),
      bullet('The candidate evidence panel — every number has a method, a unit and a source, and “not tested” is a designed state'),
      bullet('Interleukin-6 — the interface handling a complete failure without hiding it'),
      bullet('The molecular stage — real structures, with the binder and target in distinct colours'),
      bullet('The results screen — simulated data, labelled as such in the same visual weight as the numbers'),

      new Paragraph({ children: [new PageBreak()] }),

      // --------------------------------------------------------------- honest
      heading('5. What is real and what is not', HeadingLevel.HEADING_1),
      p('Have this straight before you present. Volunteering it is stronger than being caught by it.'),
      table(
        ['Element', 'Status'],
        [
          ['Target identity, structure, resolution', 'Real — UniProt and the RCSB, re-queryable live'],
          ['iPTM scores and selectivity margins', 'Real — BoltzGen and Boltz-2 on Tamarind'],
          ['Boltz-2 against AlphaFold on gliadin', 'Real — and they disagree on the best design'],
          ['Predicted binder–target complexes', 'Real — from the scoring jobs, 20 of 23 designs'],
          ['The seven-stage laboratory plan', 'Written by our fine-tune. Not reviewed by a scientist'],
          ['The six bench steps', 'Derived from the run, deterministic'],
          ['The results screen', 'Simulated, and labelled on screen'],
        ],
        [4000, 5360],
      ),
      p('', { after: 160 }),
      p('The strongest claim in the project is not the model. It is that the win rate moved from 0.5733 to 0.6957 by auditing the data the generator produced before training on it — and that scripts/check_dataset.py reproduces the 0-of-1,500 result in about a minute.',
        { bold: true }),
    ],
  }],
})

Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync('Biosensor-Studio-demo-and-judging.docx', buf)
  console.log('  wrote Biosensor-Studio-demo-and-judging.docx')
})
