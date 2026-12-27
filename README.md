# CareerPrepHub

The Express API serves the static HTML, CSS and JavaScript in `frontend/`. MongoDB stores accounts, practice questions, submissions, progress, roadmaps and interview sessions.

## Local setup

Use Node.js 22, npm and MongoDB. In PowerShell, start at the repository root.

```powershell
Set-Location backend
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Set `MONGODB_URI` to a development database and set a private, randomly generated `JWT_SECRET`. Run the following from `backend/`.

```powershell
npm run seed
npm run dev
```

Open [CareerPrepHub](http://localhost:5000/pages/home.html). The optional separate frontend server runs with `npm ci` and `npm run dev` in `frontend/` on port 5500. Local frontend requests use port 5000.

Seeding updates matching records and inserts missing aptitude questions, coding questions, resource collections and roadmaps. The coding seed copies source IDs, metadata and hidden tests. Back up a populated database before seeding because matching content is overwritten. Legacy scripts that renumber or remove question IDs are for older datasets and should stay out of normal setup.

## Practice and progress

All aptitude questions, answers and explanations are free. Guests can practice every difficulty. Sign in to save answers to the dashboard. Each correct question counts once, even after retries.

Coding practice shows questions, test inputs and expected outputs. Sign in to mark questions solved or undo a mark. The public practice page does not execute code. See [coding progress](docs/code-submission.md) for the data flow and maintenance tools.

The frontend deployment proxies /api requests to Render through frontend/vercel.json. Check that destination when deploying a separate frontend.

## Accounts and interviews

- For Gmail API delivery configure EMAIL_USER, GOOGLE_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN for the sender. Alternatively configure BREVO_API_KEY and a verified EMAIL_FROM. Keep credentials outside Git.
- Set `GOOGLE_CLIENT_ID` and the matching Google client ID meta tags in the login and signup pages. Register the browser origins in the Google OAuth client. Set `CORS_ORIGINS` for separately hosted clients.
- Voice interviews require microphone permission and browser speech recognition. Leave GEMINI_API_KEY empty to avoid paid generation requests.

## API overview

| Endpoint | Behavior |
| --- | --- |
| GET /api/health | Pings MongoDB and returns 503 if unavailable |
| POST /api/auth/{send-otp,verify-otp,signup,login,google,forgot-password,reset-password} | Authentication and recovery |
| GET /api/aptitude, /api/coding | Paginated questions with topic and difficulty filters |
| GET /api/aptitude/:id, /api/coding/:id | Single question by MongoDB ID |
| GET /api/aptitude/hard | Public hard questions |
| POST /api/dashboard/aptitude-attempts | Check and save a signed-in answer |
| GET or PUT /api/dashboard/coding/:questionId/solved | Read or change a personal mark |
| GET /api/dashboard | Personal progress and activity |
| GET /api/content/:key | Learning resources |
| GET /api/roadmaps, /api/roadmaps/my-progress | Published paths and personal progress |
| GET /api/user/profile, GET or PUT /api/user/resume | Account profile and resume |
| GET or POST /api/interviews | History or a new interview |
| POST /api/interviews/:sessionId/messages, /end | Answer or finish an interview |
| GET /api/interviews/:sessionId/report | Completed report |

## Tests

Run `npm test` from `backend/`. For the full local suite set `TEST_MONGOD` to the absolute path to the mongod executable and `TEST_COMPILERS=1` with python, javac, java and g++ on PATH. Integration tests start a disposable loopback MongoDB instance. They simulate mail, Google identity, Gemini, Redis and Docker. Compiler tests execute only fixed source fixtures. A deployment smoke test still needs real infrastructure and provider credentials.
