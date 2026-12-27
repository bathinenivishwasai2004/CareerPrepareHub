# Coding practice and progress

Open a question to compare test inputs with expected outputs. Run code in your own editor. Mark as solved records your own assessment. It does not certify that a program passed the tests.

## Data flow

1. The browser loads the catalogue and question details from GET /api/coding and GET /api/coding/:id.
2. Signed-in users read and change their marks through GET and PUT /api/dashboard/coding/:questionId/solved. The server identifies the account from its token.
3. GET /api/dashboard combines manual marks with historical accepted submissions. A question counts once. Removing a manual mark leaves historical submissions intact.

The current practice interface sends no source code for evaluation. Redis, Docker and a running submission worker are unnecessary for this workflow. Legacy execution code and tests remain in the repository.

## Optional maintenance

These tools are separate from server startup. Run them from backend against a development database first. Without write flags they preview changes. Check the database destination and back up production before applying changes.

- scripts/add-roadmaps.js checks ten definitions in scripts/data/additional-roadmaps.json. It inserts missing roadmaps only with --apply.
- scripts/reconcile-coding-progress.js rebuilds progress from submission history only with both --apply and --confirm-progress-rebuild.
- scripts/cleanup-legacy-runs.js requires a past --before=YYYY-MM-DD cutoff. Deleting matching run records requires both --apply and --confirm-delete-legacy-runs.
