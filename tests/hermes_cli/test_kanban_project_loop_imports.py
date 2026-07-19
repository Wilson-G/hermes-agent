from __future__ import annotations

import subprocess
import sys

import pytest


@pytest.mark.parametrize(
    "imports",
    [
        "import hermes_cli.kanban_project_loop as project_loop; "
        "import hermes_cli.kanban_db as kanban_db",
        "import hermes_cli.kanban_db as kanban_db; "
        "import hermes_cli.kanban_project_loop as project_loop",
    ],
)
def test_project_loop_modules_support_both_import_orders(imports):
    compatibility_exports = (
        "configure_project_loop",
        "get_project_loop",
        "list_project_loop_round_tasks",
        "reconcile_owner_gate",
        "reconcile_project_loop",
    )
    assertions = "; ".join(
        f"assert kanban_db.{name} is project_loop.{name}"
        for name in compatibility_exports
    )

    subprocess.run(
        [sys.executable, "-c", f"{imports}; {assertions}"],
        check=True,
    )