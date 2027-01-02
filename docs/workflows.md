# GitHub workflows

Open [Actions](https://github.com/mwernsen/vitrum/actions) to run a check or inspect its results. Only workflows prefixed **Agent** use Copilot.

## From MCP gap to draft PR

```mermaid
flowchart TD
  A["Agent / Weekly MCP parity"] -->|Tuesday or manual| B{"New verified gap?"}
  B -->|Yes| C["Open an issue"]
  B -->|No| D["Update existing evidence or stop"]
  C --> E{"Maintainer decision"}
  E -->|agent:ignore| F["Skip future follow-ups"]
  E -->|agent:implement| G["Agent / Implement issue"]
  G --> H["Draft PR"]
  H -->|Implementation succeeds| I["Agent / Review draft PR"]
  I --> J["Review comment"]
  H --> M["Agent / Classify PR"]
  M --> N["Risk label and rationale"]
  N --> L
  H --> K["CI / Verify changes"]
  K --> L["Human review and merge decision"]
  J --> L
  L -->|Maintainer requests changes| R["Agent / Revise draft PR"]
  R -->|Push to same branch| H
```

Discovery compares the editor with live and saved-file MCP tools. It opens up to three issues per run. Leave off `agent:implement` to keep an issue in the backlog.

| [Label](https://github.com/mwernsen/vitrum/labels) | Effect                                                                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `agent:implement`                                  | Adding it to an open issue with write access or higher requests a draft. Ignored issues and issues with a linked open PR are skipped. |
| `agent:ignore`                                     | Blocks new implementation runs and discovery follow-ups. An active run continues.                                                     |
| `agent:review`                                     | Makes a matching bot PR eligible for review. Implementation completion triggers the review, not the label.                            |
| `agent:discovered`                                 | Marks an agent finding. No trigger.                                                                                                   |
| `area:mcp`                                         | Groups MCP work. No trigger.                                                                                                          |

**Retry** a failed implementation after checking for an existing PR by removing and reapplying `agent:implement`. To repeat only the review, run **Agent / Review draft PR** on `main` with the PR number. GitHub may require a maintainer to authorize CI on a bot PR. Inspect the diff first. Agents never approve or merge.

## Request a revision

Post a **new PR conversation comment** on an open agent draft with `agent:review`. Write access or higher is required.

- `/revise` uses only the requested changes from the latest verified **Agent / Review draft PR** comment. If it is missing, stale, unstructured or has no actionable bullets, the agent stays idle. Check the Actions summary. Run a fresh review if needed.
- `/revise Preserve redo on empty clears and add a regression test.` uses only your instructions. No review or commit SHA is necessary.

Both forms check the current head before editing. A successful push to the same branch triggers classification and review. Bot replies and edits to old comments do not authorize revisions. Inspect the new commit and check CI before merging.

## PR risk

**Agent / Classify PR** uses Copilot to assess the diff, potential harm, reversibility and test coverage. It runs on PRs targeting `main` when opened, reopened, updated with commits, retargeted or marked ready, and after automated implementation. Automatic runs require a trusted actor with write access or higher. For outside contributions, dispatch it on `main` by PR number. Each run uses Copilot credits.

| Label         | Typical impact                                                | Suggested review                           |
| ------------- | ------------------------------------------------------------- | ------------------------------------------ |
| `risk:low`    | No meaningful behavior change, such as a typo or focused test | Quick check                                |
| `risk:medium` | Bounded, reversible behavior change                           | Standard code review                       |
| `risk:high`   | Data loss, security, broad regressions or incomplete evidence | Maintainer familiar with the affected area |

The [classifier](../.github/workflows/classify.md) reads a snapshot without running PR code. A separate job verifies the revision, updates the risk label and maintains one **Agent / Classify PR** comment with the reason, review focus, commit and run link. **Agent / Review draft PR** posts independent findings separately. Labels are editable and can be stale after a failed run. They never authorize a merge.

## CI Doctor

**Agent / CI Doctor** investigates failed **CI / Verify changes** pushes to `main`. It follows [GitHub's CI Doctor example](https://github.github.com/gh-aw/gallery/ci-failure-investigation/). Successful runs, cancellations and PR checks do not start a diagnosis.

The agent examines failing steps, logs and related changes. It opens a `[CI failure]` issue with evidence and suggested fixes, adds new evidence to an existing report or leaves a duplicate alone. It never reruns CI or edits code. Verify the diagnosis before adding `agent:implement`.

To replay an old failure, run **Agent / CI Doctor** manually on `main` and enter the numeric ID from the failed run URL. Manual runs use Copilot credits but only preview the proposed report in Actions.

## Other workflows

| Workflow                        | When it runs                                                            | Result                                                          |
| ------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| Agent / Weekly dependency audit | Monday or manual                                                        | Production audit in Actions. Clean scheduled runs skip Copilot. |
| CI / Verify changes             | Push to `main` or PR targeting it                                       | Lint, formatting, types, tests and coverage                     |
| CI / Verify public upgrade      | Manual with previous version                                            | Upgrade check                                                   |
| Deploy / Website                | Site, shared design or deployment workflow changes on `main`, or manual | GitHub Pages deployment                                         |
| Release / Desktop               | Push a `v*` tag                                                         | Desktop release builds                                          |

## Maintaining the agents

Edit the [workflow Markdown](../.github/workflows), run `gh aw compile`, and commit the generated `.lock.yml` files alongside it. Keep the review and classifier's `workflow_run` name in sync with the implementation workflow.

The repository uses the `COPILOT_GITHUB_TOKEN` Actions secret and allows Actions to create pull requests. For usage estimates, add the agent and threat detection credits for each run, including retries.
