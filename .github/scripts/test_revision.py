import unittest
from unittest.mock import patch

from revision import Skip, resolve, verify_publication

HEAD = "a" * 40
REPO = "example/app"


def review(number, changes="- Fix undo.", head=HEAD):
    body = f"""### Agent / Review draft PR

Reviewed snapshot `{head}`

### Requested changes

{changes}

### Checks

Optional ideas are not instructions.
<!-- gh-aw-workflow-call-id: {REPO}/pr-review -->
<!-- gh-aw-execution: {{"repository":"{REPO}","aw_workflow_id":"pr-review","run_id":"12"}} -->"""
    return dict(id=number, body=body, user=dict(login="github-actions[bot]"),
                created_at="now", updated_at="now")


def request(body="/revise"):
    return resolve(REPO, 4, HEAD, {"body": body, "id": 10})


class RevisionTest(unittest.TestCase):
    @patch("revision.api")
    def test_explicit_instructions_do_not_read_reviews(self, api):
        self.assertEqual(request("/revise Fix undo.\nAdd tests."), "Fix undo.\nAdd tests.")
        self.assertEqual(request("/revise\nFix undo."), "Fix undo.")
        self.assertEqual(request(f"/revise {HEAD} Fix undo."), "Fix undo.")
        api.assert_not_called()

    def test_invalid_command_or_stale_pin(self):
        for command in ["/revised fix", "/revise " + "b" * 40 + " fix"]:
            with self.assertRaises(Skip):
                request(command)

    @patch("revision.verify_publication")
    @patch("revision.api")
    def test_only_latest_prior_review_bullets(self, api, verify):
        current = review(4)
        fake = review(5)
        fake["user"]["login"] = "other"
        api.return_value = [[review(1)], [current, fake, review(11)]]
        self.assertEqual(request("/revise "), "- Fix undo.")
        verify.assert_called_once_with(REPO, 4, current)

    @patch("revision.verify_publication")
    @patch("revision.api")
    def test_no_fallback_to_older_review(self, api, verify):
        for pages in [[[]], [[review(1), review(2, "None.")]],
                      [[review(1), review(2, head="b" * 40)]]]:
            api.return_value = pages
            with self.assertRaises(Skip):
                request()

    @patch("revision.api")
    def test_untrusted_or_edited_review(self, api):
        api.return_value = dict(path="other.yml")
        with self.assertRaises(Skip):
            verify_publication(REPO, 4, review(4))
        with self.assertRaises(Skip):
            verify_publication(REPO, 4, dict(review(4), updated_at="later"))


if __name__ == "__main__":
    unittest.main()
