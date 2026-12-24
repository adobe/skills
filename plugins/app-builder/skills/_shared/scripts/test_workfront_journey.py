"""Deterministic checks of the Workfront skill instructions, not model outcomes."""

import json
import re
import unittest
from pathlib import Path


SKILLS = Path(__file__).resolve().parents[2]
PLUGIN = SKILLS.parent


def read(skill, relative="SKILL.md"):
    return (SKILLS / skill / relative).read_text(encoding="utf-8")


def section(skill, heading):
    text = read(skill)
    marker = "## " + heading + "\n"
    if marker not in text:
        raise AssertionError(f"{skill}: missing section {heading}")
    return text.split(marker, 1)[1].split("\n## ", 1)[0]


class WorkfrontJourneyTests(unittest.TestCase):
    def contains(self, text, *patterns):
        for pattern in patterns:
            with self.subTest(pattern=pattern):
                self.assertRegex(text, re.compile(pattern, re.I | re.S))

    def test_roadmap_has_ui_agreement_before_action_wiring(self):
        text = section("appbuilder-workfront", "Delivery roadmap → which skill")
        self.assertLess(text.index("Build + agree the UI"), text.index("Connect data + refresh"))
        self.contains(text, "before setup commands", "Current stage", "Next stage", "Extension Manager", "layout template", "stopping point")

    def test_first_conversation_orients_before_any_setup(self):
        text = section("appbuilder-workfront", "First conversation")
        self.contains(text, "just installed", "what should the app do", "Workfront or another Adobe product", "Developer role", "Workfront admin", "do not open with install or login commands", "appbuilder-project-init")
        self.assertEqual(len(re.findall(r'^   - "', text, re.M)), 3)
        head = read("appbuilder-workfront").split("---", 2)[1]
        self.contains(head, "just installed the app-builder skills")
        description = re.search(r'^description: "(.*)"$', head, re.M).group(1)
        self.assertLessEqual(len(description), 1024)
        self.contains((PLUGIN / "README.md").read_text(), "Start here", "Developer role", "Workfront admin")
        cases = json.loads(read("appbuilder-workfront", "evals/evals.json"))["evals"]
        fresh = next(case for case in cases if "just installed" in case["prompt"])
        patterns = [(a["type"], a["pattern"]) for a in fresh["assertions"]]
        self.assertIn(("output_not_contains", "npm install -g"), patterns)
        self.assertIn(("output_not_contains", "aio login"), patterns)

    def test_model_guidance_is_once_and_harness_neutral(self):
        text = section("appbuilder-workfront", "Model selection")
        self.contains(text, "once", "unprompted", "frontier-class", "cannot detect", "without approval")
        self.assertNotRegex(text, r"(?:gpt-|claude-|/model|/models)")

    def test_architecture_defaults_carry_each_consequence(self):
        text = section("appbuilder-workfront", "Decisions for business builders")
        self.contains(text, "Recommended default", "Alternative", "record.*requirement", "technical account", "polling", "audit", "permission")

    def test_coworker_tools_act_as_the_signed_in_user_with_guards(self):
        text = section("appbuilder-workfront", "Coworker tools (optional)")
        self.contains(text, "generator-app-remote-mcp-server-generic", "Add server", "Adobe IMS", "permissions", "IMS org", "confirmed", "could not be inspected", "approval")
        cases = json.loads(read("appbuilder-workfront", "evals/evals.json"))["evals"]
        self.assertTrue(any("Coworker" in case["prompt"] for case in cases))

    def test_tooling_readiness_requires_real_checks_and_consent(self):
        text = section("appbuilder-workfront", "Tooling readiness")
        self.contains(text, "browser", "Workfront", "aio", "missing", "ask before each", "read-only", "tooling.md")
        detail = read("appbuilder-workfront", "references/tooling.md")
        self.contains(detail, "playwright-mcp", "before approval", "npm install -g @adobe/aio-cli", "do not invent", "SSO", "never.*tokens")
        self.assertNotRegex(detail, r"curl[^\n]*\|\s*(?:ba)?sh")
        self.contains(detail, "configure-workfront-mcp-server", r"mcp\.workfront\.adobe\.com/mcp/v1/workfront", "administrator", "read-only check")

    def test_fresh_start_eval_checks_unprompted_tooling_and_model_advice(self):
        cases = json.loads(read("appbuilder-workfront", "evals/evals.json"))["evals"]
        fresh = next(case for case in cases if case["id"] == 4)
        self.assertNotRegex(fresh["prompt"], re.compile(r"\bcheck|connected|which tools|model|browser|MCP|\baio\b", re.I))
        patterns = " ".join(assertion["pattern"] for assertion in fresh["assertions"])
        self.contains(patterns, "Playwright", "MCP", "aio", "frontier", "rework")

    def test_prototype_has_named_regions_mapping_and_confirmation_gate(self):
        text = section("workfront-ui-extension", "Prototype agreement")
        self.contains(text, "HTML/JS", "named regions", "Spectrum", "data", "confirm", "before.*Runtime actions", "cost", "untrusted")

    def test_ui_changes_need_observation_not_only_a_build(self):
        text = section("workfront-ui-extension", "Verify each UI change")
        self.contains(text, "screenshot", "compare", "double", "overflow", "placement", "narrow", "not available", "tooling")

    def test_user_token_default_and_technical_account_exception(self):
        text = section("workfront-actions", "Auth & inputs")
        self.contains(text, "interactive", "signed-in user", "sharedContext", "permission requirement", "README/HANDOFF", "background", "technical account", "not automatically.*admin", "never.*fallback")
        integration = read("workfront-actions", "references/integrations.md")
        self.assertNotIn("- `require-adobe-auth: true` so the token is validated before your code runs.", integration)

    def test_planning_native_features_and_exceptions_are_explicit(self):
        text = section("workfront-actions", "Planning-native data design")
        self.contains(text, "history", "sharing", "taxonomy", "cross-app analytics", "does not hold", "MCP", "limitations")

    def test_dates_carry_the_workfront_format_and_field_contract(self):
        actions = section("workfront-actions", "Date payload contract")
        ui = section("workfront-ui-extension", "Date inputs and display")
        self.contains(actions, r"2025-08-21T17:00:00:000\+0400", "Invalid Date", r"\.000\+04:00", "date-only", "MCP", "read.*back")
        self.contains(ui, "workfront-actions", "beside the field", "read back", "timezone")
        self.contains(read("appbuilder-workfront", "references/troubleshooting.md"), "locale", "date-only")

    def test_live_checklist_covers_write_permission_and_locale_without_unapproved_writes(self):
        text = section("workfront-local-testing", "Live acceptance checklist")
        self.contains(text, "screenshot", "edit", "save", "refresh", "permission", "approval", "not run", "en-GB", "Europe/London", "date-only", "restore")

    def test_handoff_is_offered_after_init_and_never_blindly_stages_secrets(self):
        init = read("appbuilder-project-init")
        self.contains(init, "After.*init", "offer", "references/handoff.md", "ask before each")
        text = read("appbuilder-project-init", "references/handoff.md")
        self.contains(text, "git", "user.chosen", r"\.env", r"\.aio", "console.json", "requirements", "environments", "deploy", "appbuilder-cicd-pipeline", "approval")
        self.assertNotIn("git add -A", text)
        self.assertNotIn("git add -A", (PLUGIN / "USAGE.md").read_text())

    def test_affected_evals_are_valid_and_cover_new_examples(self):
        minima = {"appbuilder-workfront": 13, "appbuilder-project-init": 10,
                  "workfront-actions": 9, "workfront-ui-extension": 8,
                  "workfront-local-testing": 7}
        for skill, minimum in minima.items():
            with self.subTest(skill=skill):
                data = json.loads(read(skill, "evals/evals.json"))
                self.assertEqual(data["skill_name"], skill)
                self.assertGreaterEqual(len(data["evals"]), minimum)
                ids = [case["id"] for case in data["evals"]]
                self.assertEqual(len(ids), len(set(ids)))
                for case in data["evals"]:
                    self.assertTrue(case["prompt"])
                    self.assertTrue(case["expected_output"])
                    self.assertTrue(case["assertions"])
                    for assertion in case["assertions"]:
                        if assertion["type"] in {"output_contains", "file_contains", "file_not_contains"}:
                            re.compile(assertion["pattern"])


if __name__ == "__main__":
    unittest.main()
