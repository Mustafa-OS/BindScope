# Tamarind: what we learned the hard way

Measured on 14 Nov 2026 against our own account. Share this with anyone on the team
who is fighting the API.

## The big one: Boltz jobs with MSA enabled queue for about half an hour

`useMSA` defaults to **True**, with `msaDatabase: uniref`. Those jobs sit at
`In Queue` with `Started = None` for a very long time before they begin.

Measured on our account on 14 Nov:

| Job | Setting | Queue time | Run time |
| --- | --- | --- | --- |
| `crp-boltz-structure-1`, 206 aa | `useMSA: True` (default) | **28 min 37 s** | ~2 min |
| `boltz-nomsa-test-2`, 86 aa | `useMSA: False` | 40 s | ~2 min |

Created 16:13:57, started 16:42:34, then finished normally.

**Correction to an earlier version of this note:** I first recorded these jobs as never
starting, because one had been queued 15 minutes with nothing happening. It did start,
after 28 minutes. The practical advice is unchanged, but the cause is a slow MSA queue,
not a hang — so if you have already submitted one, leave it rather than resubmitting.

**Set `useMSA: False` on every Boltz job** unless you specifically want the alignment.
A ~40x difference in time to start is the whole argument.

MSA does improve the prediction. The 206-residue CRP monomer with MSA came back at
`ptm 0.967` and `complex_plddt 0.962`, which is excellent. We do not need it, because we
fetch target structures from the RCSB PDB rather than predicting them, and designed
nanobodies have no evolutionary history for an alignment to find.

This is also the scientifically right call for our pipeline. A designed nanobody has no
evolutionary history, so an alignment search finds nothing useful for it. We fetch target
structures from the RCSB PDB rather than predicting them, so we do not need an MSA there
either.

## Settings that are off by default and should not be

| Setting | Default | What to use |
| --- | --- | --- |
| `useMSA` | `True` | `False` - see above |
| `predictProteinAffinity` | `False` | needs `useBoltzServer: True` to be set at all |
| `predictAffinity` | `False` | for small-molecule targets |
| `ipsaeInterface` | `False` | `True` plus `targetChains` for a real binder/target score |
| `numSamples` | `5` | 1 while testing, 5 for final runs |

`predictProteinAffinity` cannot be set on its own. The API says:

> boltz field "predictProteinAffinity" can only be set when useBoltzServer equals true.

## Always validate before submitting

`POST /validate-job` costs no compute and catches these problems. A job that fails
because of invalid input **still bills your compute quota**, so never skip it.

```python
check = client.validate("boltz", settings, job_name=name)
if not check["valid"]:
    print(check["error"])      # exact field and reason
```

## API shape, for anyone writing a client

- Base URL `https://app.tamarind.bio/api/`
- Auth header is **`x-api-key`**, not `Authorization: Bearer`
- API key lives at `app.tamarind.bio/app/results`
- Results endpoint is **`/result`**, singular, and returns a presigned S3 URL as plain
  text, not JSON. GET that URL to download a zip.
- `GET /jobs` returns `{"jobs": [...], "statuses": {...}}` and the rows use **capitalised**
  keys: `JobName`, `JobStatus`, `Created`, `Started`, `Type`, `Settings`.
- `JobStatus` is one of `In Queue`, `Running`, `Complete`, `Stopped`.
- `403` means the compute budget is exceeded, not a bad key. Check
  `app.tamarind.bio/compute-report`.
- `app.tamarind.bio/tools.json` lists every tool and its settings, and needs **no API key**.

## Measured timings

| Job | Queue | Run |
| --- | --- | --- |
| AlphaFold, 46 residues, no MSA | 14 s | ~2 min |
| Boltz, 86 residues, no MSA | 40 s | ~2 min |
| BoltzGen nanobody design, 206-residue target, `numDesigns: 4` | 19 s | ~6 min |
| Boltz, 206 residues, MSA on | never started | - |

## BoltzGen defaults produce weak designs

With `numDesigns: 4` and the default `budget: 2`, our first CRP run returned 2 final
designs with `design_to_target_iptm` of 0.23 and 0.22, and `ipSAE` of 0.0. Those are
non-binders.

BoltzGen's published 66-80% success rate comes from testing 15 designs, after generating
and filtering many more. Raise `numDesigns` to at least 15 and increase `budget` before
treating any result as real. Consider setting a binding site rather than designing against
the whole surface.

Useful columns in `final_ranked_designs/final_designs_metrics_*.csv`:

- `designed_chain_sequence` - the full VHH sequence to order
- `design_to_target_iptm` - interface confidence, the main ranking score
- `design_to_target_ipsae`, `ipSAE_AE`, `pDockQ_AE` - interface scores
- `complex_plddt`, `complex_iplddt` - overall and interface confidence
- `liability_score`, `liability_violations_summary` - developability flags
- `pass_filters` - BoltzGen's own verdict
