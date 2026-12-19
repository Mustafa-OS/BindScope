"""Minimal Tamarind Bio client.

API shape (from https://app.tamarind.bio/api-docs):
  base      https://app.tamarind.bio/api/
  auth      header  x-api-key: <key>
  POST      submit-job    {"jobName":..., "type":..., "settings": {...}}
  POST      submit-batch
  GET       jobs
  POST      results
  PUT       upload
  GET       files

Get your key from the Tamarind app at /app/results.
"""

import os
import time

import httpx

BASE = "https://app.tamarind.bio/api/"


class TamarindError(RuntimeError):
    pass


class Tamarind:
    # 60s was not enough: submitting a scoring batch timed out mid-run and
    # lost an hour of BoltzGen work. Tamarind can be slow to acknowledge a
    # submission when its queue is busy, and a read timeout there is not a
    # failure - the job may well have been accepted.
    def __init__(self, api_key: str | None = None, timeout: float = 180.0):
        self.api_key = api_key or os.environ.get("TAMARIND_API_KEY")
        if not self.api_key:
            raise TamarindError(
                "No API key. Set TAMARIND_API_KEY, or pass api_key=. "
                "Get the key from the Tamarind app at /app/results."
            )
        self._client = httpx.Client(
            base_url=BASE,
            headers={"x-api-key": self.api_key},
            timeout=timeout,
        )

    # --- low level -------------------------------------------------------

    def _check(self, r: httpx.Response) -> httpx.Response:
        if r.status_code == 403:
            raise TamarindError(
                "403 Forbidden. Either the key is wrong, or the organization or team "
                "compute budget is exceeded. Check app.tamarind.bio/compute-report."
            )
        if r.status_code == 400:
            raise TamarindError(f"400 Bad request. Tamarind said: {r.text}")
        if r.status_code >= 500:
            raise TamarindError(f"{r.status_code} server error: {r.text[:500]}")
        r.raise_for_status()
        return r

    # --- endpoints -------------------------------------------------------

    def submit_job(self, job_name: str, tool: str, settings: dict) -> str:
        """Submit one job. Returns Tamarind's plain-text acknowledgement."""
        payload = {"jobName": job_name, "type": tool, "settings": settings}
        r = self._check(self._client.post("submit-job", json=payload))
        return r.text

    def submit_batch(self, jobs: list[dict]) -> str:
        r = self._check(self._client.post("submit-batch", json={"jobs": jobs}))
        return r.text

    def list_jobs(self) -> list | dict:
        r = self._check(self._client.get("jobs"))
        try:
            return r.json()
        except Exception:
            return {"raw": r.text}

    def result_url(self, job_name: str, file_name: str | None = None) -> str:
        """POST /result returns a presigned S3 URL as plain text (note: singular)."""
        payload: dict = {"jobName": job_name}
        if file_name:
            payload["fileName"] = file_name
        r = self._check(self._client.post("result", json=payload))
        return r.text.strip().strip('"')

    def download_results(self, job_name: str, dest: str | None = None) -> str:
        """Download the results zip for a job. Returns the local path."""
        url = self.result_url(job_name)
        if not url.startswith("http"):
            raise TamarindError(f"Expected a URL from /result, got: {url[:200]}")
        dest = dest or f"{job_name}.zip"
        with httpx.stream("GET", url, timeout=300.0, follow_redirects=True) as resp:
            resp.raise_for_status()
            with open(dest, "wb") as fh:
                for chunk in resp.iter_bytes():
                    fh.write(chunk)
        return dest

    def validate(self, tool: str, settings: dict, job_name: str = "validate-check") -> dict:
        """Check settings before spending compute. A failed job still bills you.

        Endpoint is /validate-job (from https://app.tamarind.bio/tools.json).
        """
        r = self._check(
            self._client.post(
                "validate-job",
                json={"jobName": job_name, "type": tool, "settings": settings},
            )
        )
        try:
            return r.json()
        except Exception:
            return {"raw": r.text}

    def upload(self, filename: str, content: bytes) -> str:
        r = self._check(
            self._client.put("upload", params={"fileName": filename}, content=content)
        )
        return r.text

    def list_files(self) -> list | dict:
        r = self._check(self._client.get("files"))
        try:
            return r.json()
        except Exception:
            return {"raw": r.text}

    # --- helpers ---------------------------------------------------------

    # Tamarind returns {"jobs": [...], "statuses": {...}} and the job rows use
    # capitalised keys: JobName, JobStatus, Created, Type, Settings, Started.
    # JobStatus is one of: "In Queue", "Running", "Complete", "Stopped".
    DONE = {"complete"}
    FAILED = {"stopped", "failed", "error"}

    def job_row(self, job_name: str) -> dict | None:
        """Return the listing row for one job, or None if it is not there."""
        payload = self.list_jobs()
        rows = payload.get("jobs", []) if isinstance(payload, dict) else payload
        for row in rows:
            if isinstance(row, dict) and row.get("JobName") == job_name:
                return row
        return None

    def status(self, job_name: str) -> str | None:
        row = self.job_row(job_name)
        return row.get("JobStatus") if row else None

    def wait(self, job_name: str, poll_seconds: int = 20, timeout_seconds: int = 3600):
        """Poll until the named job completes. Returns the finished listing row."""
        started = time.time()
        while True:
            row = self.job_row(job_name)
            if row is not None:
                state = str(row.get("JobStatus", "")).lower()
                if state in self.DONE:
                    return row
                if state in self.FAILED:
                    raise TamarindError(f"Job {job_name} ended as {row.get('JobStatus')}: {row}")
            if time.time() - started > timeout_seconds:
                raise TamarindError(
                    f"Timed out after {timeout_seconds}s waiting for {job_name}"
                )
            time.sleep(poll_seconds)
