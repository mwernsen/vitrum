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
  H --> M["Triage / Classify PR"]
  M --> L
  H --> K["CI / Verify changes"]
  K --> L["Human review and merge decision"]
  J --> L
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

## PR risk

**Triage / Classify PR** labels open PRs targeting `main` on opening, reopening, new commits, retargeting or marking ready. It also checks drafts after automated implementation. Run it manually by PR number to refresh a label. The Actions summary records the revision and reasons.

| Label         | Rule                                                                                              | Suggested review                                 |
| ------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `risk:high`   | Sensitive paths, incomplete file list, over 20 files or over 500 lines added and deleted combined | Ask a maintainer familiar with the affected area |
| `risk:low`    | Only additions or edits to Markdown in `docs/`, README or ROADMAP, up to 5 files and 100 lines    | Quick editorial check                            |
| `risk:medium` | Everything else                                                                                   | Standard code review                             |

High risk takes precedence. [The rules](../.github/workflows/classify.yml) check both sides of renames, including automation, MCP, desktop privileges, model, geometry and dependency files. The classifier reads GitHub metadata without running PR code or using Copilot. Labels are advisory and editable. Never use a missing label as clearance to merge.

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
