# CampusDrive

## 1. Project overview

- **Project name:** CampusDrive
- **Name:** `<YOUR FULL NAME>`
- **Roll number:** `<YOUR ROLL NUMBER>`
- **Problem chosen:** 3, CampusDrive
- **Summary:** A multi-tenant file vault with quotas, versioning and expiring share links.

## 2. System parameters

All values are set in `backend/src/config.js`.

| Parameter | Value |
|---|---|
| Quota per tenant | 15 MB (15,728,640 bytes) |
| Share-link expiry | 10 minutes |
| Versions kept | 3 (older versions are deleted automatically) |
| Allowed file types | PDF, PNG, JPG, DOCX |

## 3. Technical architecture

```mermaid
flowchart LR
    U[User browser] --> F[React frontend<br/>Vercel]
    F -->|REST + JWT| B[Node.js / Express API<br/>Render]
    U -->|Share link| B
    B --> D[(Postgres<br/>Supabase)]
    B --> S[(Object storage<br/>Supabase Storage)]
```

| Layer | Technology and host | Service model | Why |
|---|---|---|---|
| Frontend | React (Vite) on Vercel | PaaS | Vercel builds and serves the app; we manage only the code |
| Backend | Node.js and Express on Render | PaaS | Render runs the runtime, OS and HTTPS for us |
| Database | Supabase Postgres | PaaS | Managed database with transactions for quota and version updates |
| File storage | Supabase Storage (private bucket) | PaaS | Managed object storage; files survive restarts and redeploys |

CampusDrive itself is **SaaS**: many tenants share one deployment on a public cloud.

**Stateless design:** the API keeps nothing important in memory or on disk. Login state is in a signed token, metadata is in Postgres and files are in object storage.

**Tenant isolation:** the API reads the user from the token, checks membership in the database and filters every file query by tenant ID. Changing an ID in a URL returns 404. The storage bucket is private.

**Quota:** every stored version counts. The check and the update run in one transaction that locks the tenant row (`SELECT ... FOR UPDATE`), so parallel uploads cannot cross the limit.

## 4. Proof of zero cost

| Service | Free plan limits (as listed in the problem statement, 28 Nov 2026) |
|---|---|
| Vercel Hobby | About 100 GB bandwidth a month |
| Render Free | 750 instance hours a month; sleeps after 15 minutes idle |
| Supabase Free | 500 MB Postgres, 1 GB file storage, 5 GB egress |
| GitHub | Public repository |

No credit or debit card was entered and no paid plan or trial was started.

## 5. Scaling to 800 users

**What fails first**

1. **The single free Render instance.** Uploads pass through it, so many at once would use up its CPU and memory. If it has been idle, the first request also waits about a minute.
2. **Storage space.** 1 GB holds only about 68 tenants at a full 15 MB each.
3. **Egress.** 800 users downloading 7 MB each would exceed the 5 GB allowance.
4. **Database connections.** Many parallel requests can exhaust the connection limit.

**How elasticity would handle it**

- Run several API instances behind a load balancer, or move to serverless functions. The stateless design allows this.
- Upload and download directly to storage with short-lived signed URLs, so file data bypasses the API. The API must still check quota and file type.
- Use database connection pooling.
- Cache static frontend files on a CDN.

Extra instances do not raise storage or egress limits, and the free plans used here do not provide all of this scaling.

## 6. Setup and API

### Run locally

You can point `DATABASE_URL` at Supabase Postgres, or start a local Postgres container:

```bash
docker run -d --name campusdrive-pg \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=campusdrive \
  -p 5432:5432 postgres:16-alpine
```

Then start the backend and frontend in separate terminals:

```bash
git clone https://github.com/ShreshthaSrivastava596/Cloud-computing-endsem-aws-project.git
cd Cloud-computing-endsem-aws-project

# Backend (http://localhost:4000)
cd backend
npm install
cp .env.example .env   # leave SUPABASE_* blank in dev to use backend/.local-storage/
npm run dev

# Frontend (http://localhost:5173)
cd frontend
npm install
cp .env.example .env
npm run dev
```

### Environment variables

| File | Name |
|---|---|
| `backend/.env.example` | `PORT`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET`, `JWT_SECRET`, `FRONTEND_URL`, `PUBLIC_API_URL`, `ROLL_NO`, `GIT_COMMIT` |
| `frontend/.env.example` | `VITE_API_URL` |

### API endpoints

Endpoints marked "Token" need the header `Authorization: Bearer <token>`. Workspace-scoped file endpoints also accept `X-Tenant-Id: <tenant-id>`.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Roll number, problem and commit |
| POST | `/api/auth/register` | Public | Create a user account |
| POST | `/api/auth/login` | Public | Log in and get a token |
| GET | `/api/auth/me` | Token | Current user and workspaces |
| POST | `/api/tenants` | Token | Create a tenant and become its owner |
| POST | `/api/tenants/join` | Token | Join with an invite code as a member |
| GET | `/api/tenants/{id}/usage` | Token | Used and remaining space |
| GET | `/api/tenants/{id}/activity` | Token | Activity log with user and time |
| POST | `/api/files` | Token | Upload a file; an existing name creates a new version |
| GET | `/api/files` | Token | List the tenant's files |
| GET | `/api/files/{id}/download` | Token | Download the latest version (or `?versionId=`) |
| GET | `/api/files/{id}/versions` | Token | List stored versions |
| POST | `/api/files/{id}/versions/{versionId}/restore` | Token | Restore an old version |
| DELETE | `/api/files/{id}` | Token | Delete a file and free its space |
| POST | `/api/files/{id}/share` | Token | Create a share link valid for 10 minutes |
| GET | `/s/{token}` | Public | Download by share link; returns 410 after expiry |

Example `/health` response:

```json
{ "roll_no": "<YOUR ROLL NUMBER>", "problem": 3, "commit": "a1b2c3d" }
```

## 7. Important links

- **Live demo:** `<FRONTEND_URL>`
- **Health check:** `<BACKEND_URL>/health`
- **GitHub repository:** https://github.com/ShreshthaSrivastava596/Cloud-computing-endsem-aws-project
- **Demo video:** `<VIDEO_URL>`

## 8. Declaration

This is my own individual work, done within the 48 hours, and I can explain every part of it.

**AI tools used:** Claude (drafting this README). `<ADD ANY OTHER TOOLS AND WHAT YOU USED THEM FOR>`