// Build the Adaption-centred explanation of the model, the data and the
// plumbing that connects the laptop's GPU to the app window.
//   node scripts/make_model_doc.js
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
  LevelFormat,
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

const bullet = (text, level = 0) => new Paragraph({
  numbering: { reference: 'dots', level },
  spacing: { after: 80 },
  children: [new TextRun({ text, font: 'Calibri' })],
})

const step = (n, text) => new Paragraph({
  numbering: { reference: 'steps', level: 0 },
  spacing: { after: 100 },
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

const mono = (text, opts = {}) => new Paragraph({
  spacing: { after: opts.after ?? 0, before: opts.before ?? 0 },
  shading: { type: ShadingType.CLEAR, fill: 'F2F4F3' },
  indent: { left: 180, right: 180 },
  children: [new TextRun({ text, font: 'Consolas', size: 18, color: INK })],
})

function table(headers, rows, widths) {
  const cell = (text, { head = false } = {}, width) => new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: head ? { type: ShadingType.CLEAR, fill: SOFT } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    children: [new Paragraph({
      spacing: { after: 0 },
      children: [new TextRun({ text, bold: head, font: 'Calibri', size: 20 })],
    })],
  })
  return new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((h, i) => cell(h, { head: true }, widths[i])),
      }),
      ...rows.map(r => new TableRow({
        children: r.map((c, i) => cell(String(c), {}, widths[i])),
      })),
    ],
  })
}

const heading = (text, level) => new Paragraph({ text, heading: level })
const gap = (after = 160) => new Paragraph({ spacing: { after }, children: [] })

const doc = new Document({
  numbering: {
    config: [
      {
        reference: 'dots',
        levels: [
          { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 360, hanging: 240 } } } },
        ],
      },
      {
        reference: 'steps',
        levels: [
          { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 420, hanging: 300 } } } },
        ],
      },
    ],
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
      new Paragraph({ text: 'Built on Adaption', heading: HeadingLevel.TITLE }),
      p('The model, the training data, and how a model on your laptop ends up '
        + 'drawing a lab plan in the app window.', { color: MUTED, size: 24, after: 60 }),
      p('Biosensor Studio · Imperial AI Hackathon, 15 November 2026 · Best Use of Adaption',
        { color: MUTED, size: 18, after: 280 }),

      // ---------------------------------------------------------------- premise
      heading('1. Why Adaption is the whole middle of this project', HeadingLevel.HEADING_1),

      p('Our pipeline ends with a number: a predicted score saying a designed protein '
        + 'prefers its target over the things it might be confused with. A number is not '
        + 'something a person can act on. Somebody still has to decide what to order, what '
        + 'to grow, what to measure and in what order.'),

      p('That gap is where Adaption sits. We used it to build a model that turns the '
        + 'chosen design and its scores into a seven-stage lab protocol — the bridge from '
        + 'a prediction to something a person can do at a bench.'),

      p('We used both halves of the platform:'),
      bullet('Adaptive Data to generate a training set from a handful of protocols we '
        + 'wrote ourselves.'),
      bullet('AutoScientist to fine-tune on that set and score the result against the '
        + 'base model.'),

      p('One thing shapes everything after it: Adaption does not host the model for you. '
        + 'It streams you a LoRA adapter — a small patch, 181 MB, that sits on top of an '
        + 'open base model and changes how it behaves. You run it yourself. Which is '
        + 'exactly what section 2 is about.', { after: 200 }),

      // ------------------------------------------------------------- the plumbing
      heading('2. How the model on the laptop reaches the app window', HeadingLevel.HEADING_1),

      p('This is the part that is easy to lose track of, so here it is end to end. '
        + 'Everything below happens on one laptop. Nothing leaves it.'),

      heading('Three separate programs, not one', HeadingLevel.HEADING_2),

      p('The app is not a single thing. It is three programs that happen to be running at '
        + 'the same time and talk to each other:'),

      mono('  YOUR LAPTOP', { before: 80 }),
      mono('  +-------------------------------------------------------+'),
      mono('  |                                                       |'),
      mono('  |   Electron window        what you look at and click   |'),
      mono('  |        |                                              |'),
      mono('  |        |  loads the interface from                    |'),
      mono('  |        v                                              |'),
      mono('  |   Vite, port 5173        serves the React interface   |'),
      mono('  |        |                                              |'),
      mono('  |        |  the interface sends web requests to         |'),
      mono('  |        v                                              |'),
      mono('  |   Backend, port 8000     Python, in a terminal tab    |'),
      mono('  |        |                                              |'),
      mono('  |        |  calls, in the same process                  |'),
      mono('  |        v                                              |'),
      mono('  |   Qwen3.5-4B + our adapter, held on the GPU           |'),
      mono('  |                                                       |'),
      mono('  +-------------------------------------------------------+', { after: 160 }),

      p('The key thing: Electron is just a browser window. There is no model inside it and '
        + 'no Python inside it. It draws the interface and sends requests, exactly like a '
        + 'web page would.'),

      p('The model lives in the backend — the Python program running in the terminal tab. '
        + 'That is the one that holds 4 billion parameters in memory.'),

      heading('What happens when you click "Design binders"', HeadingLevel.HEADING_2),

      step(1, 'The React interface in the Electron window sends an ordinary web request to '
        + 'http://127.0.0.1:8000. 127.0.0.1 means "this same computer", so the request '
        + 'never touches the internet.'),
      step(2, 'The backend starts the pipeline on a background thread and immediately '
        + 'replies with a run id. The interface then asks for that run id over and over, '
        + 'every few seconds, to see how far it has got.'),
      step(3, 'The pipeline does its research, builds the job spec, fetches the designs '
        + 'and the scores. All of that takes about two seconds, because the Tamarind '
        + 'results are already on disk.'),
      step(4, 'At the plan stage the backend calls the fine-tuned model. The model is '
        + 'already sitting in memory on the GPU, so there is nothing to load. It generates '
        + 'the seven-stage protocol in roughly 100 seconds.'),
      step(5, 'The backend writes the finished run, protocol and all, to a JSON file in '
        + 'data/runs/.'),
      step(6, 'The next time the interface asks, the protocol is in the answer. It draws '
        + 'the plan and the chip changes from "Writing plan..." to "Model output".'),

      note('That is why the Prepare screen says "Writing plan..." for about a minute on a '
        + 'new project, and why it fills itself in without you reloading. The interface is '
        + 'asking repeatedly, and the model is busy.'),

      heading('How the adapter got onto the laptop in the first place', HeadingLevel.HEADING_2),

      p('Adaption streams the adapter rather than hosting it. Two things about that cost '
        + 'us real time, and both are worth knowing if you use the platform.'),

      p('The download arrives named .tgz, but it is compressed with Zstandard, not gzip. '
        + 'Python’s tarfile only learned Zstandard in 3.14, so on anything earlier the '
        + 'obvious call raises a read error on a download that is perfectly fine. We sniff '
        + 'the first four magic bytes and decompress accordingly rather than trusting the '
        + 'file extension.'),

      p('The adapter also declares its base model as togethercomputer/Qwen3.5-4B. That '
        + 'repository is not public, so loading it straight off the declared name fails. '
        + 'The weights are Qwen’s, so we map the name back to the public Qwen/Qwen3.5-4B '
        + 'and load that.'),

      mono('python scripts/download_model.py --all', { before: 40, after: 120 }),

      p('That unpacks 181 MB of adapter files into checkpoints/model2/. From then on the '
        + 'backend loads them at start-up, which takes between 11 and 33 seconds, and '
        + 'prints "local model warm in Ns" when it is ready.', { after: 200 }),

      // ------------------------------------------------------- generating data
      heading('3. Making the data with Adaptive Data', HeadingLevel.HEADING_1),

      p('We wrote four lab protocols by hand. Four examples are nowhere near enough to '
        + 'fine-tune on, and this is exactly what Adaptive Data is for: it takes a small '
        + 'number of examples and generates many more in the same shape.'),

      heading('The stall, and the way round it', HeadingLevel.HEADING_2),

      p('Our 1,500-row generations stalled. On 14 November three of them sat running for '
        + 'nearly two hours with no update, while 50-row and 100-row jobs finished in '
        + 'minutes. So we stopped asking for one large set, generated several small ones '
        + 'in parallel and merged them. It turned out faster anyway, because the jobs run '
        + 'concurrently.'),

      // ----------------------------------------------------------- the audit
      heading('4. Checking what came back', HeadingLevel.HEADING_1),

      p('Generated data looks finished. That is the trap. So before training on any of it, '
        + 'we wrote a checker and ran it on the output.'),

      say('Nothing passed. Zero out of the hundred-row sample.'),

      p('The checker uses no model. It asks flat questions: is the prompt valid JSON, does '
        + 'the target have a real UniProt accession, is the binder format one that '
        + 'BoltzGen can actually build, are the list fields lists, is the confidence score '
        + 'a number between 0 and 1.'),

      p('What was wrong with the rows:'),
      bullet('Binder formats the design tool physically cannot build — scFv, DARPin, '
        + 'affibody, Fab. Nearly a quarter of the rows were scFv alone.'),
      bullet('Fields written as sentences where the code needs a list.'),
      bullet('Rows that were not valid JSON at all.'),
      bullet('Targets with no real protein ID.'),
      bullet('Rows that were not biology. "optical lattice trap". "scanning probe tip '
        + 'functionalization". "metamaterial-inspired binder".'),

      p('Twenty-four different invalid format names in a hundred rows. Training on that '
        + 'would have taught the model to confidently propose experiments that cannot be '
        + 'performed.', { after: 200 }),

      // ------------------------------------------------------------ the repair
      heading('5. Repairing it and going back to Adaption', HeadingLevel.HEADING_1),

      p('The lab content underneath was mostly sound. The problem was vocabulary and '
        + 'shape, so we repaired rather than regenerated.'),

      p('Where a row named a format that is really just a small engineered protein — '
        + 'scFv, affibody, DARPin, monobody — we mapped it to mini_protein. VHH and '
        + 'single-domain became nanobody. We dropped only what BoltzGen genuinely cannot '
        + 'make: aptamers, hydrogels, whole-cell sensors, small molecules.'),

      p('1,010 rows left. 651 mini-protein, 324 nanobody, 35 peptide. Proteins only. The '
        + 'checker passes on all of them, and we uploaded that set back to Adaption.',
        { bold: true }),

      table(
        ['', ''],
        [
          ['Dataset uploaded', '2417fbe9-64ab-4dd6-9b64-0f153da58115'],
          ['Training set', 'labplan-v3-train.csv, 1,010 rows'],
          ['Augmentation', 'off — see section 7'],
        ],
        [2600, 6760],
      ),
      gap(),

      // ---------------------------------------------------------- autoscientist
      heading('6. Fine-tuning with AutoScientist', HeadingLevel.HEADING_1),

      p('AutoScientist did the training and the scoring. We ran it twice: once on the '
        + 'generated data as it came, and once on the repaired set.'),

      table(
        ['Run', 'Data', 'Win rate'],
        [
          ['820d0aa7-0c1e-4d71-8ff0-3a9dc56ca5f7', 'generated, unaudited', '0.5733'],
          ['41c276d9-f68f-4e88-bf7d-21e6f2472f2e', '1,010 repaired rows', '0.6957'],
        ],
        [3900, 2730, 2730],
      ),
      gap(),

      say('Same base model. Same method. Same platform. Same settings. The only thing that '
        + 'changed was the data, and the win rate went from 0.5733 to 0.6957.'),

      heading('What AutoScientist produced', HeadingLevel.HEADING_2),

      table(
        ['Setting', 'Value', 'What it means'],
        [
          ['Rank (r)', '32', 'How much room the patch has to learn. Bigger means more capacity and a bigger file.'],
          ['Alpha', '64', 'How strongly the patch is applied. Double the rank is the normal setting.'],
          ['Dropout', '0.05', 'Ignores a little of the patch during training so it does not simply memorise.'],
          ['Modules touched', 'all 7', 'Attention and feed-forward. Most setups touch only attention.'],
          ['Steps / epochs', '126 / 6', 'How long it trained.'],
          ['Loss', '1.26 → 0.06', 'How wrong it was. It started confused and ended confident.'],
        ],
        [1900, 1400, 6060],
      ),
      gap(),

      p('Patching all seven projections rather than just attention was deliberate. '
        + 'Formatting and vocabulary habits live in the feed-forward layers, and '
        + 'formatting was exactly our problem.'),

      heading('We trained two adapters and ship one', HeadingLevel.HEADING_2),

      p('The second was going to turn the chat conversation into the structured order form '
        + 'the design tool needs. It works. It is not in the product, because the intake '
        + 'chatbot moved to Claude with UniProt, PubChem and RCSB tools partway through: '
        + 'by the time a run starts, the target is already resolved and a structure already '
        + 'chosen, so the pipeline copies that into the order form in a few lines of '
        + 'Python. Asking a model to restate it risked landing on a different accession, '
        + 'which had happened before.'),

      p('One local model call per run, and it is the lab plan.', { bold: true, after: 200 }),

      // ----------------------------------------------------------- augmentation
      heading('7. Augmentation: we measured it and turned it off', HeadingLevel.HEADING_1),

      p('Adaption offers to augment a dataset with extra domain rows. We used it on the '
        + 'earlier runs, 1,200 rows at a time, then actually looked at the output. About '
        + '94% of the augmented rows were unrelated to the task, and Adaption’s own '
        + 'grader scored the enhancement at minus 2.2%.'),

      p('So we turned it off for the run that counts. Using every feature a platform '
        + 'offers is not the same as using it well.', { after: 200 }),

      // ------------------------------------------------------------ win rate
      heading('8. What the win rate does and does not say', HeadingLevel.HEADING_1),

      p('0.6957 means another model acted as judge, compared our fine-tune against the '
        + 'plain Qwen on prompts it had not seen, and preferred ours about 70% of the time.'),

      note('It is a preference, not a mark out of 100. The held-out prompts also come from '
        + 'the same synthetic distribution as the training data, so it measures fit to '
        + 'that distribution rather than whether the chemistry is right. Say this before '
        + 'anyone asks.'),

      p('Alongside it we wrote four deterministic checks anyone can re-run: does the reply '
        + 'parse, is the schema complete, are the closed vocabularies valid, does it invent '
        + 'equipment that does not exist. The last one is the real test. We have run them '
        + 'on the base model and have not finished the run on the fine-tune, and we would '
        + 'rather say that than quote a number we have not measured.', { after: 200 }),

      // ------------------------------------------------------------ correction
      heading('9. One correction before you say it', HeadingLevel.HEADING_1),

      p('Our Devpost text says "zero of the 1,500 passed". That is not reproducible, '
        + 'because of the stall in section 3 — 1,500 was what we asked Adaptive Data for, '
        + 'not a file that ever existed and got checked.'),

      p('What can be run in front of someone, in about thirty seconds:'),
      mono('python scripts/check_dataset.py data/generated/labplan-v2-test.csv', { after: 60 }),
      p('Zero of a hundred.'),
      mono('python scripts/check_dataset.py data/generated/labplan-v3-train.csv', { after: 60 }),
      p('PASS — 1,010 rows.', { after: 200 }),

      // ------------------------------------------------------------ quick answers
      heading('10. Quick answers', HeadingLevel.HEADING_1),

      table(
        ['If they ask', 'Say'],
        [
          ['Where does the model actually run?',
            'On this laptop’s GPU, inside the backend process. Electron is just a window; '
            + 'it sends a request to 127.0.0.1:8000, which is this same computer. Nothing '
            + 'goes to the internet.'],
          ['How did you use Adaption?',
            'Both halves. Adaptive Data generated the training set from four protocols we '
            + 'wrote. AutoScientist fine-tuned on it and scored the result. The adapter it '
            + 'produced writes every lab plan in the product.'],
          ['Why does it take a minute?',
            'The model generates about a thousand tokens of structured protocol on a '
            + 'laptop GPU. Loading is already done at start-up; that minute is generation.'],
          ['How did you improve the win rate?',
            'We did not change the model. We audited what Adaptive Data gave us, found '
            + 'none of it passed our checker, repaired it to 1,010 clean rows and '
            + 'retrained. 0.5733 to 0.6957, same settings throughout.'],
          ['Did you use all the platform’s features?',
            'No, deliberately. We measured augmentation and switched it off: 94% of the '
            + 'rows were unrelated and Adaption’s own grader scored it 2.2% worse.'],
          ['Did you hit any problems with it?',
            'Three. 1,500-row generations stalled, so we sharded and merged. The adapter '
            + 'download is named .tgz but ships Zstandard. And it declares a base model '
            + 'repository that is not public, so the name has to be mapped back to Qwen’s.'],
          ['Didn’t you train two models?',
            'Yes, and only one is in the product. The second was going to build the job '
            + 'spec, but the chat had already resolved the target against UniProt, so we '
            + 'do that in Python. We trained it, then found we did not need it.'],
        ],
        [2800, 6560],
      ),
      gap(),

      note('If there is time for only one point about Adaption, make it this: the platform '
        + 'did not need different settings, it needed better input. Same base, same method, '
        + 'same hyperparameters, 0.5733 to 0.6957, and the only thing we changed was the '
        + 'data.'),
    ],
  }],
})

const out = 'Built-on-Adaption.docx'
Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync(out, buf)
  console.log(`wrote ${out} (${Math.round(buf.length / 1024)} KB)`)
})
