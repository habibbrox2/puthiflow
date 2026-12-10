# PuthiFlow release branch protection

The production workflow is the only intended writer to temporary release/vX.Y.Z
branches. It runs only through a manual workflow_dispatch from main. It creates
the version branch, commits the version bump, creates the tag, builds from that
exact commit, publishes all assets, verifies the release, and deletes only that
temporary branch after verification.

## Active repository rulesets

Two active repository rulesets are configured through the GitHub API:

| Ruleset | ID | Target | Include | Rules |
| --- | --- | --- | --- | --- |
| Workflow-only release branches | 29206568 | Branch | `refs/heads/release/v*` | Block force pushes |
| Immutable PuthiFlow version tags | 29206570 | Tag | `refs/tags/v*` | Restrict updates, Restrict deletions |

Neither ruleset has a bypass actor. That is deliberate, see the limitation
below.

## Why this is narrower than the original design

GitHub only accepts the GitHub Actions integration (ID 15368) as a ruleset
bypass actor for organization-owned repositories. This repository is owned by a
user account, and the API rejects the documented configuration with:

> Actor GitHub Actions integration must be part of the ruleset source or owner
> organization

The stricter design also restricts creation, update, and deletion on release
branches, which the workflow itself needs: it creates its branch, refreshes a
stale recovery branch by deleting and recreating it, and deletes the branch
after publication. Without a bypass actor those rules would block the release
job, not humans.

The enforceable subset therefore keeps the guarantees that matter and that the
workflow never needs to break:

- **Version tags are immutable after creation.** They cannot be moved or
  deleted, so a published v1.0.x tag always points at the commit that was built
  and released.
- **Release branches cannot be force-pushed.** History on a `release/v*` branch
  cannot be rewritten under the workflow's feet.

What is *not* enforced on a user-owned repository: humans can still create a new
`v*` tag or push a fast-forward update to a `release/v*` branch. Treat both as
reserved for the workflow.

## Restoring the stricter model

To get the original guarantee (only GitHub Actions may write these refs):

1. Transfer the repository to an organization (or create one and move it).
2. Open Settings > Rules > Rulesets.
3. Add the GitHub Actions integration, ID 15368, as the only bypass actor on
   both rulesets.
4. Add "Restrict creations", "Restrict updates", and "Restrict deletions" to the
   release branch ruleset, and "Restrict creations" to the tag ruleset.

Do not add administrators, maintainers, or users as bypass actors if humans must
not write these refs.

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
enforce them by itself. The workflow acknowledges them through the
`confirm_protections` dispatch input. Verify the rulesets above are still active
before each production run.
