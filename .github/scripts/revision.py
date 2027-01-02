"""Resolve a maintainer's /revise command before starting Copilot."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


class Skip(Exception):
    """The request has no safe work to do."""


def api(repo, path, *flags):
    return json.loads(subprocess.check_output(
        ["gh", "api", f"repos/{repo}/{path}", *flags]
    ))


def verify_publication(repo, pr, comment):
    # A bot login and a copied footer alone do not prove which workflow posted it.
    body = comment["body"].strip()
    match = re.search(r'<!-- gh-aw-execution: (\{[^\n]+\}) -->$', body)
    if not match or comment["created_at"] != comment["updated_at"]:
        raise Skip("Review edited or missing provenance. Run Review draft PR again.")
    meta = json.loads(match[1])
    run = str(meta.get("run_id", ""))
    if (meta.get("repository") != repo or meta.get("aw_workflow_id") != "pr-review"
            or not run.isdecimal()):
        raise Skip("Unexpected review provenance.")
    info = api(repo, f"actions/runs/{run}")
    if (info["path"] != ".github/workflows/pr-review.lock.yml"
            or info["head_branch"] != "main" or info["conclusion"] != "success"):
        raise Skip("Wait for a successful review on main.")
    with tempfile.TemporaryDirectory() as directory:
        subprocess.run(["gh", "run", "download", run, "-R", repo, "-n", "safe-outputs-items",
                        "-D", directory], check=True)
        items = Path(directory, "safe-output-items.jsonl").read_text().splitlines()
        for item in map(json.loads, items):
            if (item.get("type") == "add_comment" and item.get("status") == "success"
                    and item.get("repo") == repo and item.get("number") == pr
                    and item.get("id") == comment["id"]):
                return
    raise Skip("Review publication could not be verified.")


def resolve(repo, pr, head, request):
    command = re.fullmatch(r"/revise(?:\s+(.*))?", request["body"].strip(), re.S)
    if not command:
        raise Skip("Expected /revise or /revise followed by instructions.")
    instructions = (command[1] or "").strip()
    if instructions:
        # Keep old SHA-pinned requests safe when a maintainer reuses one.
        pin = re.fullmatch(r"([0-9a-fA-F]{40})(?:\s+(.*))?", instructions, re.S)
        if pin:
            if pin[1].lower() != head or not pin[2]:
                raise Skip("Stale SHA or missing instructions.")
            instructions = pin[2]
        return instructions

    pages = api(repo, f"issues/{pr}/comments?per_page=100", "--paginate", "--slurp")
    reviews = [c for page in pages for c in page
               if c["id"] < request["id"] and c["user"]["login"] == "github-actions[bot]"
               and f"<!-- gh-aw-workflow-call-id: {repo}/pr-review -->" in c["body"]]
    if not reviews:
        raise Skip("No earlier agent review. Run Review draft PR first.")
    latest = max(reviews, key=lambda c: c["id"])
    verify_publication(repo, pr, latest)
    body = latest["body"].replace("\r\n", "\n")
    match = re.match(
        r"^### Agent / Review draft PR\n+Reviewed snapshot `([a-f0-9]{40})`\.?\n+"
        r"### Requested changes\n(.+?)\n### Checks(?:\n|$)", body, re.S)
    if not match or match[1] != head:
        raise Skip("Stale or unstructured review. Run Review draft PR again.")
    changes = match[2].strip()
    if not changes.startswith("- "):
        raise Skip("No actionable review bullets. Use /revise with explicit instructions if needed.")
    return changes


if __name__ == "__main__":
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    head = json.loads(Path("pr.json").read_text())["head"]["sha"]
    try:
        text = resolve(os.environ["GITHUB_REPOSITORY"], event["issue"]["number"], head, event["comment"])
    except Skip as reason:
        print(f"::notice::{reason}")
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(f"Revision skipped. {reason}\n")
    else:
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            print(f"head={head}", file=out)
            print("feedback=" + json.dumps(text), file=out)
