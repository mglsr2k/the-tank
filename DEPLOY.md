# Deploying The Tank to Cloud Run

Continuous deployment from GitHub: every push to `main` builds the Dockerfile with Cloud Build and deploys a new revision. This follows the course's "Deploying to Cloud Run from GitHub" guide.

## 0. Check it works locally with real Gemini first

```bash
gcloud auth application-default login
uv sync
uv run app.py
```

Open http://localhost:8000, run the Strong preset end to end, and check the terminal for errors. Things to confirm on your account before deploying (they're the open questions from our brief):

- **Web search** works: the research feed lists sources. If not, the investors fall back to the pitch alone and the feed says so.
- **Thinking summaries** come back: the debrief shows "Gemini's thinking summary" under investor turns. If they never appear, the private notes still carry the debrief; drop "Inspecting reasoning tokens" from the README concept list.
- **Thinking levels**: if a level is refused, `tank/llm.py` logs `thinking level ... refused` and retries without it. If you see that for `medium`, change Vera's `reasoning_effort` in `tank/personas.py` to one the model accepts.

## 1. One-time GCP setup

```bash
PROJECT=$(gcloud config get-value project)
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com aiplatform.googleapis.com

# Cloud Run uses the default compute service account unless you pick another one. Let it call Gemini:
PROJECT_NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
gcloud projects add-iam-policy-binding $PROJECT \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/aiplatform.user"
```

Set a budget alert in Billing > Budgets & alerts (for example $20) so a public URL can't surprise you.

## 2. Connect the repo (console)

1. Push this repo to GitHub (private is fine; add the grader accounts as collaborators).
2. Cloud Run > **Deploy container** > **Service** > **Continuously deploy from a repository**.
3. **Set up with Cloud Build**: connect GitHub, pick the repo, branch `^main$`, build type **Dockerfile**, source location `/Dockerfile`.
4. Service settings:
   - Service name `the-tank`, any region (for example `us-east1`).
   - Authentication: **Allow unauthenticated invocations**.
   - Container port: `8080`.
   - Memory `1 GiB`, CPU `1`.
   - Request timeout: `600` seconds (streams stay open while the three investors work).
   - **Minimum instances `1`, maximum instances `1`.** Sessions live in memory, so every request must reach the same warm instance.
   - Variables (optional): `TANK_LOCATION=global`, `TANK_DAILY_CAP=400`.
5. Create. The first build takes a few minutes.

`cloudbuild.yaml` is the same pipeline as a file, if you'd rather create the trigger with "Cloud Build configuration file".

## 3. Check the deployment

```bash
curl https://YOUR-URL/api/health
# {"ok":true,"mock":false,"model":"vertex_ai/gemini-3.5-flash-lite","sessions":0}
```

`mock` must be `false`. Then run the three README grader tasks on the live URL and put the URL in `README.md` and `submission.json`.

`/api/metrics` shows deal rate, extraction attempts, leaks blocked and average cost per session since the last deploy.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| "Model call failed" / 403 in logs | The service account lacks `roles/aiplatform.user`, or the Vertex AI API isn't enabled |
| "Session not found" mid-run | More than one instance: set max instances to 1 |
| Research feed hangs then errors | Request timeout too short: set 600 s |
| 429 "daily session cap" | Raise `TANK_DAILY_CAP` |
