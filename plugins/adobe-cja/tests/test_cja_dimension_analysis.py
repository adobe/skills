"""Tests for skills/cja-dimension-analysis/scripts/cja_dimension_analysis.py.

Run: PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s plugins/adobe-cja/tests
"""

import json
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import datetime
from io import StringIO
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parent.parent / "skills" / "cja-dimension-analysis" / "scripts"
sys.path.insert(0, str(SCRIPTS))

import cja_dimension_analysis as cda  # noqa: E402

PAYLOAD = "</script><script>alert(1)</script>"


class FixedDatetime(datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(2026, 12, 10, 9, 30, tzinfo=tz)


def raw_input(value=PAYLOAD, skew_label=None):
    dim = {
        "id": "variables/page",
        "name": "Page",
        "cardinality": {"uniqueValueCount": 2},
        "distribution": {"topValues": [{"value": value, "metric": 10}, {"value": "Home", "metric": 5}]},
        "errors": {"missingDataPct": 0},
    }
    if skew_label is not None:
        dim["distribution"] = {"topValues": [], "skewLabel": skew_label}
    return {"analysis_metadata": {"data_view_name": "DV"}, "dimensions": [dim]}


def run_main(argv):
    out = StringIO()
    with mock.patch.object(sys, "argv", ["cja_dimension_analysis.py", *argv]), \
            mock.patch.object(cda, "datetime", FixedDatetime), redirect_stdout(out):
        try:
            code = cda.main()
        except SystemExit as e:
            code = e.code
    return code, out.getvalue()


class GenerateHtmlTest(unittest.TestCase):
    def test_dimension_value_cannot_close_inline_script(self):
        html = cda.generate_html(cda.analyze(raw_input()), "DV", "dv1")
        self.assertNotIn(PAYLOAD, html)
        self.assertNotIn("<script>alert(1)", html)
        self.assertIn("\\u003c/script>\\u003cscript>alert(1)\\u003c/script>", html)

    def test_escaped_labels_still_parse_as_the_original_values(self):
        html = cda.generate_html(cda.analyze(raw_input()), "DV", "dv1")
        line = next(l for l in html.splitlines() if l.strip().startswith("labels:") and "Home" in l)
        labels = json.loads(line.split("labels:", 1)[1].strip().rstrip(","))
        self.assertEqual(labels, [PAYLOAD, "Home"])

    def test_skew_label_from_input_is_escaped(self):
        html = cda.generate_html(cda.analyze(raw_input(skew_label="<img src=x onerror=alert(1)>")), "DV", "dv1")
        self.assertNotIn("<img src=x", html)


class MainTest(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)

    def write_input(self, name):
        path = self.dir / name
        path.write_text(json.dumps(raw_input("Home")))
        return path

    def test_input_file_is_kept(self):
        src = self.write_input("dimension_analysis_input_2026-12-10_09-30.json")
        code, _ = run_main([str(src), "DV", "dv1", str(self.dir)])
        self.assertEqual(code, 0)
        self.assertTrue(src.exists())
        self.assertTrue((self.dir / "dimension_analysis_results_2026-12-10_09-30.json").exists())
        self.assertTrue((self.dir / "dimension_analysis_report_2026-12-10_09-30.html").exists())

    def test_refuses_to_overwrite_input_with_results(self):
        src = self.write_input("dimension_analysis_results_2026-12-10_09-30.json")
        before = src.read_text()
        code, out = run_main([str(src), "DV", "dv1", str(self.dir)])
        self.assertNotEqual(code, 0)
        self.assertTrue(src.exists())
        self.assertEqual(src.read_text(), before)
        self.assertFalse((self.dir / "dimension_analysis_report_2026-12-10_09-30.html").exists())


if __name__ == "__main__":
    unittest.main()
