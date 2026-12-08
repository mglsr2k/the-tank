# Deploying The Tank to Cloud Run

We follow the course guide "Deploying to Cloud Run from GitHub": Developer Connect links the GitHub repo, a Python buildpack builds it, and every push to `main` deploys a new revision. Two settings differ from the guide's defaults because The Tank keeps sessions in memory (see step 4).

Live service: https://the-tank-349752962523.us-east1.run.app (project `udita-mahi-agenticai-2`, region `us-east1`).

## 0. Check it works locally first

```bash
gcloud auth application-default login
uv sync
uv run app.py            # http://localhost:8000
uv run pytest            # 20 offline tests
```

## 1. One-time GCP setup

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  aiplatform.googleapis.com secretmanager.googleapis.com developerconnect.googleapis.com

# Let the Cloud Run service account call Gemini on Vertex AI
PROJECT_NUMBER=$(gcloud projects describe udita-mahi-agenticai-2 --format='value(projectNumber)')
gcloud projects add-iam-policy-binding udita-mahi-agenticai-2 \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/aiplatform.user"
# If asked for a condition, choose None.
```

## 2. Connect the repo (Cloud Run console)

1. Cloud Run, then **Connect repository**, then **Continuously deploy from a repository**, then **Developer Connect**, then **Set up with Developer Connect**.
2. Repository drop-down, then **Link new repository**, then **GitHub**. Install or reuse the Developer Connect GitHub app and give it access to `the-tank`.
3. Branch `^main$`. Build type: **buildpack**, entrypoint:
   ```
   uvicorn app:app --host 0.0.0.0 --port $PORT
   ```

## 3. Columbia-only access

**Require authentication**, then **Identity-Aware Proxy (IAP)**, then **Edit Policy**, Principal 1: `columbia.edu`.

## 4. Settings that differ from the guide's defaults

| Setting | Value | Why |
| --- | --- | --- |
| Minimum instances | 1 | Sessions live in memory; a warm instance means no cold start for graders |
| Maximum instances | 1 | Every request in a session must reach the same instance |
| Request timeout | 600 s | Research and offers stream while three agents work in parallel |
| Memory | 1 GiB | Headroom for LiteLLM and concurrent sessions |

Optional variables: `TANK_LOCATION=global`, `TANK_DAILY_CAP=400`.

## 5. Check the deployment

Open `https://the-tank-349752962523.us-east1.run.app/api/health` while signed in with a Columbia account. It should show `"mock":false`. `/api/metrics` shows deal rate, extraction attempts, leaks blocked and average cost per session since the last deploy.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| First build fails with `developerconnect.gitRepositoryLinks.fetchReadToken` denied | Permissions still provisioning: wait a minute, Cloud Build, then History, then Rebuild |
| Build missing from Cloud Build history | Check the region selector: builds run in the Developer Connect connection's region |
| 403 or "permission denied" from Vertex AI in the logs | The service account lacks `roles/aiplatform.user` |
| "Session not found" midway through | More than one instance: set maximum instances to 1 |
| Research feed errors after a long wait | Request timeout too short: set 600 s |

The `Dockerfile` and `cloudbuild.yaml` in the repo are an alternative build path (Cloud Build trigger with a Dockerfile). The live service uses the buildpack above.
