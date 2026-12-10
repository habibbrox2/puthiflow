# PuthiFlow release branch protection

The production workflow is the only intended writer to temporary release/vX.Y.Z
branches. It runs only through a manual workflow_dispatch from main. It creates
the version branch, commits the version bump, creates the tag, builds from that
exact commit, publishes all assets, verifies the release, and deletes only that
temporary branch after verification.

## Required repository rulesets

Create these two active repository rulesets in Settings > Rules > Rulesets.
The GitHub Actions integration is the only bypass actor. Its integration ID is
15368 (GitHub Actions). Do not add administrators, maintainers, or users as
bypass actors if humans must not write these refs.

### 1. Temporary release branches

- Name: Workflow-only release branches
- Enforcement: Active
- Target: Branch
- Include pattern: refs/heads/release/v*
- Bypass: GitHub Actions integration, Always
- Rules: Restrict creations, Restrict updates, Restrict deletions, Block force pushes

This prevents human direct pushes, branch deletion, and PR merges to release
branches. The GitHub Actions integration can create the branch and delete it
only after publication.

### 2. Version tags

- Name: Immutable PuthiFlow version tags
- Enforcement: Active
- Target: Tag
- Include pattern: refs/tags/v*
- Bypass: GitHub Actions integration, Always
- Rules: Restrict creations, Restrict updates, Restrict deletions

This prevents humans from creating, moving, or deleting version tags. The
workflow creates each tag once and refuses to reuse it if it points elsewhere.

## Operational constraints

- Run PuthiFlow Production Release manually with branch set to main.
- Choose the semantic bump type and prerelease flag.
- Do not manually create, push, merge, retarget, or delete release/* branches.
- Do not manually create, move, or delete v* tags.
- If build or publication fails, rerun from main with the same bump input while
  the recovery branch remains. The workflow reuses it only when its parent is
  the current main commit and its version and commit message match.
- The release branch is deleted only after the published release and every
  required asset have been verified.

## Important setup limitation

GitHub repository rulesets are administration settings; workflow YAML cannot
enforce them by itself. Activate both rulesets before the first production run.
The workflow uses the standard GitHub Actions integration token, so that
integration must be the configured bypass actor.
