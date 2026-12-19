# AI hack 2026 — project and platform context

**Last updated:** 14 November 2026  
**Stage:** Product definition, architecture and UI design; implementation completion is not yet verified.  
**Purpose:** A standalone briefing for collaborators, designers, developers or AI assistants joining the project.

## 1. What we are building

We are aiming to build a **desktop workspace for designing and testing biosensors**, connecting molecular design, laboratory preparation, guided experiments and interpretation in one persistent project.

A user describes what a sensor should recognise, which other substances it should distinguish from, and the intended sample context. The platform helps generate and assess candidate recognition elements, explains their trade-offs, prepares a lab plan around a selected candidate, guides the user through recording an experiment, and interprets the resulting evidence against the original computational predictions where a valid comparison exists.

The central product promise is continuity: the research question, candidate, predictions, protocol, physical sample, measurements and next iteration stay connected. Molecular design is one part of the product; obtaining the candidate, preparing the sensor and collecting physical measurements remain real-world activities supported by the software.

The immediate setting is a **24-hour science hackathon**, so the first version must demonstrate one coherent journey with a polished interface and a tightly bounded scientific example.

## 2. Latest direction and confirmed decisions

The project started as a molecular research assistant: describe a protein and objective, generate 10–20 candidates, compare their strengths and weaknesses, run further evaluation and investigate a shortlist. It has since expanded into a focused **biosensor design-to-test workflow**, including a laboratory assistant and a feedback loop from experimental evidence.

| Area | Current direction |
| --- | --- |
| Product focus | Biosensor recognition design and testing, including target-versus-interferent considerations. |
| Application | A custom **React + Electron desktop app**. |
| Molecular services | Integrate **Boltz and Tamarind**, selecting supported generation and evaluation methods for the chosen scientific scope. |
| Custom models | **Two Adaption-tuned models**: molecular planning/interpretation and laboratory planning/guidance. |
| Candidate generation | The platform should generate the initial **10–20 candidates**; users should not need to supply their own candidate library. |
| Interaction modes | A guided flow with review points and a streamlined flow that performs the agreed generation/evaluation sequence. |
| Laboratory experience | Generate a plan and equipment/materials requirements, guide execution, capture measurements and files, and autosave progress. |
| Results | Explain evidence, pros, cons, uncertainty and potential next steps in understandable language. |
| Data layer | Use the generic label **database backend**. The vendor is intentionally undecided. |
| Design process | Figma layouts based on the written design brief, with annotations explaining intended interactions; animation implementation is not needed for the current Figma pass. |

The earlier small-molecule workflow and BRD4 BD1 example were **proposals**, not a confirmed biosensor use case. Do not silently carry them forward as the final target. The biosensor niche is established; the exact analyte, recognition modality and sensor architecture still need to be selected.

## 3. Intended end-to-end user journey

1. **Define the sensing brief.** Capture the target/analyte, relevant interferents, sample context and desired behaviour. Resolve ambiguity before creating scientific jobs.
2. **Research and prepare a design plan.** The molecular assistant retrieves relevant evidence and converts the goal into reviewable, structured requests supported by the chosen tools.
3. **Generate and assess candidates.** Produce an initial set of 10–20 and collect method-specific computational evidence through Boltz/Tamarind. Exact provider roles depend on the selected modality and validated endpoints.
4. **Inspect and compare.** Show structures where available, original metrics, strengths, trade-offs, missing evidence and off-target concerns. Users can review first or run the agreed follow-on evaluation automatically.
5. **Select a candidate.** Save the selection rationale and preserve the predictions available before physical testing.
6. **Set the laboratory context.** Capture the testing objective, available equipment, materials, reference protocol, sensor setup and readout.
7. **Prepare and review the lab plan.** The laboratory assistant drafts the steps, dependencies, equipment/materials list and required input fields. Resolve gaps and freeze a protocol version before execution.
8. **Obtain or prepare the physical materials.** Acquire or prepare the selected candidate and assemble the supported sensor. The app records these steps and their sample identity.
9. **Follow the experiment.** Present the current step, relevant guidance, timers where useful, typed measurements with units, notes and uploads. Autosave and support pause/resume.
10. **Calculate and compare.** Analysis code checks data quality and computes appropriate metrics. Compare measured and predicted endpoints only where they are compatible; otherwise expose the evidence gap.
11. **Interpret and decide.** The molecular assistant explains calculated findings, separates observations from hypotheses, and helps the user choose a new design round, a revised/repeated experiment, or completion.
12. **Save the complete record.** Retain raw files, calculations, interpretation, candidate identity, protocol version and provenance together.

Redesigning a molecule and repeating a laboratory test are separate actions. Both preserve the earlier work and link the new round or run to its parent.

## 4. Responsibilities of the two models

| Component | Intended responsibility |
| --- | --- |
| **Model 1 — molecular research and interpretation** | Understand the sensing objective; retrieve scientific context; prepare structured design/evaluation requests; explain candidate evidence; interpret calculated experimental findings; suggest subsequent design objectives. |
| **Model 2 — laboratory planning and guidance** | Use reference protocols and the lab profile to prepare equipment/materials requirements, ordered steps, dependencies and measurement forms; provide contextual guidance during execution. |
| **Ordinary analysis code** | Validate data, handle units and controls, calculate assay-specific metrics and perform supported comparisons. These numerical responsibilities do not require a third tuned model. |
| **Backend coordinator** | Validate model-proposed actions, call permitted services, manage jobs, preserve state and record outputs. |

Two specialised models are the intended architecture, not a claim that two trained models are already deployed. Adaption training, evaluation and inference access still require implementation verification. Each experiment can supply new context to the models; automatic retraining after every round is outside the current plan.

## 5. Proposed technical architecture

| Layer | Role |
| --- | --- |
| React interface | Project workspace, molecular viewer, candidate comparison, lab runner, data entry, plots, evidence and interpretation. |
| Electron shell | Desktop packaging and controlled file access through a narrow preload bridge. |
| Local pending saves | Recoverable drafts/measurement queue with explicit local-versus-synced status. This is not a promise of fully offline scientific computation. |
| Backend API and coordinator | Access, project state, workflow transitions, model calls and progress updates. Provider credentials remain server-side. |
| Request validation | Check schemas, supported scientific parameters and permitted actions before execution. |
| Background jobs and provider adapters | Submit, monitor, retry and collect Boltz/Tamarind results while keeping the interface responsive. |
| Hosted model inference | Serve the two adapted specialisations and return structured outputs or grounded explanations. |
| Reference retrieval | Supply relevant papers, structures, protocols, lab equipment and known constraints. |
| Numerical analysis | Check uploaded/input data, calculate metrics and compare compatible endpoints. |
| Database backend | Persist projects, rounds, candidates, protocols, runs, measurements, status and provenance; vendor remains open. |
| File storage | Preserve molecular structures, source protocols, raw instrument data and exported reports. |

The backend is the persistent source of workflow state. Long-running provider jobs should remain discoverable when the user leaves and returns. A failed evaluation should not erase successful candidate generation or other completed results.

The intended macOS distribution route is a signed and notarised Electron download. Packaging and testing the downloaded application are future delivery tasks, not completed milestones.

## 6. Product and UI direction

The desired experience is modern, minimal and carefully structured, with meaningful 3D elements and strong information hierarchy. It should feel like a research workspace: outputs remain easy to find without reading a long chat transcript.

The written molecular UI brief selects a **light workbench around a dark molecular viewport**: porcelain surfaces, restrained teal accents, compact typography, generous spacing and limited decoration. Actual molecular structures provide the visual focal point.

Core interface behaviours already specified:

- A candidate table for scanning 10–20 results, linked to the molecular viewer and an evidence panel.
- Selecting a candidate updates its identity, structure and evidence together while preserving useful camera and scroll context.
- Evidence is the default contextual panel; the assistant is available in a separate tab with explicit experiment/round/candidate scope.
- Comparison of two or three candidates uses aligned, method-specific metrics and plain-language trade-offs.
- Refinement shows proposed changes before starting a new round and preserves parent results in history.
- Honest queued, running, partial, failed, missing-data and disagreement states; no invented progress percentages or scores.

The expanded biosensor scope also needs laboratory setup, plan review, step execution, measurement capture and results interpretation screens. These are part of the current product direction, but they are not fully covered by the earlier molecular UI specification.

The latest design request is to create Figma layouts closely following the design files, with annotations for interactions and no animation work required. Reference research should focus on **actual working biotech/AI platforms**, reflecting the user's correction to the earlier website-focused references.

## 7. Evidence and experiment record

The workspace must preserve a traceable chain from the original question to the final interpretation:

- The sensing brief, target/modality, sources and submitted design configuration.
- Candidate identifiers, structures, original provider outputs, method/model versions and timestamps.
- The selected candidate, rationale and predictions frozen before testing.
- The protocol version, equipment context, sensor setup and physical sample identity.
- Step state, measurements with units, controls, notes and raw files.
- Analysis settings, calculated outputs, interpretation and links to subsequent rounds/runs.

Keep **source facts**, **computed results** and **assistant interpretations** distinguishable. A computational shortlist is not experimental validation. Structure confidence, docking outputs and measured sensor response must retain their actual meanings; they cannot be collapsed into an unexplained universal score.

## 8. Hackathon scope

The working demo proposal is **one biosensor architecture, one well-defined target/interferent scenario, one sourced protocol and a small candidate set** within the intended 10–20-candidate flow.

The experience should demonstrate candidate generation/evaluation, understandable comparison, candidate selection, a lab plan, guided data capture, analysis, interpretation and a preserved experiment record. A new design or revised-test action should show how the loop continues.

Laboratory actions and example readings may be **simulated for the demo and clearly labelled**. Saving/restoring step state, typed inputs, file handling and reporting should still work. Genuine recorded computational results can support a labelled replay when live jobs are too slow; access, latency and output availability remain integration questions.

Broad target coverage, arbitrary biosensor types, unsupported recognition modalities, automated laboratory hardware, procurement/synthesis ordering, multi-user collaboration and continuous model retraining are not established first-demo commitments.

## 9. Current progress and remaining decisions

| Item | Latest evidenced state |
| --- | --- |
| Product direction | Biosensor design-to-test scope and two-assistant approach established. |
| Written molecular UI plan | `plan.md` v0.3 completed, including three design passes, component/state definitions and a Figma handoff. |
| Updated workflow and architecture | `Biosensor_Diagrams.html` created with the expanded lab and interpretation loop. |
| Design references | Reference material collected; further work requested on actual platform interfaces. |
| Figma | Layout creation requested; completion is not established by the reviewed records. |
| Application/backend | Architecture proposed; a working implementation is not established by the reviewed records. |
| Models and scientific integrations | Named and planned; successful training, deployment and end-to-end runs are not established by the reviewed records. |
| Physical experiment | No completed biological experiment is documented. Simulated lab activity is acceptable for the demo. |

The main unresolved choices are the exact analyte/target, interferents, recognition modality, biosensor architecture, source protocol, readout, computational methods, valid prediction-to-measurement mapping, and demo equipment/materials. The database vendor, model deployment details and product name also remain open.

## 10. Recommended next work

1. Lock one coherent biosensor example: analyte, interferents, recognition modality, sensor/readout and source protocol.
2. Validate the corresponding Boltz/Tamarind inputs, capabilities, access and returned evidence using a real response. Do not assume generic structure prediction provides candidate generation or full sensor simulation.
3. Define the two model input/output contracts and their training/evaluation examples, including unsupported requests and missing evidence.
4. Extend the Figma brief to cover the lab runner and results interpretation while retaining the established molecular workspace direction.
5. Build the persistent experiment record and one end-to-end demo route, with explicit live, recorded and simulated states.

## 11. Context for anyone continuing the project

Treat this document as a synthesis of the latest direction, not proof of implementation. Preserve the React + Electron choice, two-model architecture, Boltz/Tamarind integrations, generic database backend, generated initial candidate set and guided laboratory workflow. Keep the earlier small-molecule/BRD4 proposal provisional until it is reconciled with the selected biosensor use case.

Source basis: the latest project discussions, `plan.md` (14 November 2026, 12:56 UTC), and `Biosensor_Diagrams.html` (14 November 2026, 14:21 UTC). The newer biosensor scope takes precedence where the earlier molecular-only plan is narrower. This summary does not independently revalidate provider capabilities or inspect an application repository.
